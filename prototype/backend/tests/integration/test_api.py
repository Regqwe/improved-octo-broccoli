from contextlib import closing
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import select

from backend.infrastructure.identity import password_hash
from backend.infrastructure.persistence.models import GroupMembership, Material, TeachingGroup, User, Variant
from backend.settings import DEMO_PASSWORD


def test_catalog_and_membership(app, database, login, start_work):
    with closing(TestClient(app)) as anonymous:
        assert anonymous.get("/api/health").json() == {"status": "ok"}
        assert anonymous.get("/api/teacher/home").status_code == 401
    with database.begin() as db:
        assert len(db.scalars(select(Variant)).all()) == 216
        assert len(db.scalars(select(Material)).all()) == 19  # 18 PDFs plus the original teacher link
        foreign = TeachingGroup(code="Другая группа")
        user = User(login="other-teacher", display_name="Другой преподаватель", role="teacher", password_hash=password_hash(DEMO_PASSWORD))
        db.add_all([foreign, user])
        db.flush()
        db.add(GroupMembership(group_id=foreign.id, user_id=user.id))
    teacher = login("teacher")
    home = teacher.get("/api/teacher/home").json()
    assert len(home["lectures"]) == 9
    assert len(home["practices"]) == 9
    group_id = home["groups"][0]["id"]
    lab = next(p for p in home["practices"] if p["document"]["key"] == "lr11")
    pdf = teacher.get(lab["materials"][0]["href"])
    assert pdf.content.startswith(b"%PDF-")
    student = login("student01")
    assert student.get("/api/teacher/home").status_code == 403
    assert teacher.get("/api/student/home").status_code == 403
    run = start_work(student)
    assert [step["number"] for step in run["schema"]["steps"]] == [3, 4, 5, 6, 7]
    assert all("method" not in step for step in run["schema"]["steps"])
    assert student.get(f"/api/student/runs/{run['id']}").json()["schema"] == run["schema"]
    teacher_steps = teacher.get(f"/api/teacher/runs/{run['id']}").json()["schema"]["steps"]
    assert len(teacher_steps) == 9 and all(step["method"] for step in teacher_steps)
    foreign_teacher = login("other-teacher")
    assert foreign_teacher.get(f"/api/teacher/groups/{group_id}").status_code == 404
    assert foreign_teacher.get(f"/api/teacher/runs/{run['id']}").status_code == 404


def test_http_draft_and_submission(login, start_work):
    student, other, teacher = login("student02"), login("student03"), login("teacher")
    run = start_work(student)
    assert start_work(student)["id"] == run["id"]
    assert start_work(other)["variant"]["number"] != run["variant"]["number"]
    path = f"/api/student/runs/{run['id']}"
    assert other.get(path).status_code == 404
    patch = f"{path}/draft"
    rejected = student.patch(patch, json={"revision": 0, "answers": {"u_n_re": "текст"}})
    assert rejected.status_code == 422 and "u_n_re" in rejected.json()["detail"]["fields"]
    rejection = {"event_id": str(uuid4()), "field_key": "u_n_re"}
    assert len(student.post(f"{path}/rejections", json=rejection).json()["events"]) == 1
    assert not student.post(f"{path}/rejections", json=rejection).json()["events"]
    payload = {"revision": 0, "answers": {"u_n_re": "−2,75"}}
    draft = student.patch(patch, json=payload).json()
    assert draft["answers"] == {"u_n_re": "-2.75"} and draft["revision"] == 1
    assert student.patch(patch, json=payload).json() == {**draft, "events": []}
    assert student.patch(patch, json={"revision": 0, "answers": {"u_n_im": "0"}}).status_code == 409
    assert student.get(path).json()["answers"] == draft["answers"]

    submit = f"{path}/submit"
    assert student.post(submit, json={"revision": 1, "answers": draft["answers"]}).status_code == 422
    answers = {field["key"]: "15,5" for step in run["schema"]["steps"] for row in step["rows"] for field in row["fields"]}
    payload = {"revision": 1, "answers": answers}
    result = student.post(submit, json=payload)
    assert result.status_code == 200, result.text
    assert student.post(submit, json=payload).json() == {**result.json(), "events": []}
    assert result.json()["submitted_at"].endswith("+00:00")
    assert student.get(path).json()["submitted_at"] == result.json()["submitted_at"]
    assert student.post(submit, json={**payload, "answers": {**answers, "u_n_re": "20"}}).status_code == 409
    assert student.patch(patch, json={"revision": 2, "answers": {"u_n_re": "0"}}).status_code == 409
    review = teacher.get(f"/api/teacher/runs/{run['id']}").json()
    assert len(review["answers"]) == 49 and set(review["answers"].values()) == {"15.5"}
    assert sum(event["kind"] == "test_submitted" for event in review["events"]) == 1
    assert sum(event["kind"] == "step_completed" for event in review["events"]) == 5
    assert student.post("/api/auth/logout").status_code == 204
    assert student.get(path).status_code == 401
