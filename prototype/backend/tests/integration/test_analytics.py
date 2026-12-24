import csv
from io import StringIO
from uuid import UUID, uuid4

import pytest
from sqlalchemy import select, text

from backend.datalens import view_name, view_sql
from backend.infrastructure.persistence.analytics_queries import PUBLIC, public_key
from backend.infrastructure.persistence.models import (
    GroupMembership, StudyAttempt, TeachingGroup, Topic, User,
)
from libs.assessment.star_diagnostics import star_reference


def endpoint(student):
    return "/api/analytics/" + student.get("/api/student/home").json()["groups"][0]["id"]


def fetch(client, url):
    response = client.get(url)
    assert response.status_code == 200, response.text
    return response.json()


def item(client, path, key):
    return next(x for x in fetch(client, path + "/me")["items"] if x["test_key"] == key)


def snapshot(**values):
    return {"slug": "charge", "revision": 1, "number": 1, "seq": 1, "state": "open", "elapsed_ms": 0,
            "hidden_ms": 0, "active_ms": 0, "first_input_ms": None, "submit_ms": None, "switches": 0,
            "edits": 0, "hints": 0, "materials": 0, "rejections": 0, "submit_clicks": 0, "step_ms": {}, **values}


def send(client, path, body, code=204):
    response = client.put(path, json=body)
    assert response.status_code == code, response.text


def exported(client, path, dataset):
    result = client.get(f"{path}/datalens/{dataset}.csv")
    assert result.status_code == 200, result.text
    return list(csv.DictReader(StringIO(result.content.decode("utf-8-sig")), delimiter=";"))


def test_all_students_and_unopened_items(login):
    student, teacher = login("student01"), login("teacher")
    path = endpoint(student)
    students = fetch(teacher, path + "/students")
    assert len(students) == 20
    alice = students[0]
    report = fetch(teacher, "/api/teacher/groups/" + path.rsplit("/", 1)[1])
    members = report["assignments"][0]["members"]
    assert {person["student_id"] for person in members} == {s["id"] for s in students}
    assert alice["study"] == 74 and alice["practice"] == 9 and alice["pending"] == 0
    result = fetch(student, path + "/me")
    assert result == fetch(teacher, path + "/students/" + alice["id"])
    assert len(result["items"]) == 83
    assert not any(i["attempts"] for i in result["items"])
    assert next(x for x in result["items"] if x["test_key"] == "lab-11-r1")["total"] == 49
    assert student.get(path + "/students").status_code == 403
    assert student.get(path + "/students/" + students[1]["id"]).status_code == 403
    assert teacher.get(path + "/me").status_code == 403
    assert teacher.get(path + "/students/" + str(uuid4())).status_code == 404
    assert teacher.get(f"/api/analytics/{uuid4()}/students").status_code == 404
    assert student.get(path + "/datalens/attempts.csv").status_code == 403
    assert student.get(path + "/datalens/steps.csv").status_code == 403
    assert student.get(path + "/datalens/reviews.csv").status_code == 403
    data = exported(teacher, path, "attempts")
    assert len(data) == 20 * 83
    assert set(data[0]) == {"group_key", "student_key", *PUBLIC["attempts"]}
    assert any(r["student_key"] == alice["student_key"] for r in data)
    assert all(r["status"] == "not_started" and not r["active_ms"] and not r["passed"] for r in data)
    assert any(r["doc_kind"] == "lab" and r["topology"] == "lab1_measurements" for r in data)
    assert any(r["doc_kind"] == "practice" and r["topology"] == "delta_load" for r in data)


def test_study_history_retries_and_coverage(login):
    student, teacher = login("student02"), login("teacher")
    path = endpoint(student)
    target = path.replace("analytics", "study") + "/charge"
    visit = path + "/visits/" + str(uuid4())
    send(student, visit, snapshot())
    send(student, visit, snapshot(seq=2, elapsed_ms=1000, active_ms=750, hints=1, state="left"))
    assert fetch(student, target)["hinted"]
    opened = item(student, path, "charge")["attempts"]
    assert len(opened) == 1 and opened[0]["status"] == "in_progress" and opened[0]["checked"] is None
    visit = path + "/visits/" + str(uuid4())
    send(student, visit, snapshot())
    progress = snapshot(seq=4, elapsed_ms=3500, active_ms=2300, hidden_ms=500, switches=1, first_input_ms=2200,
                        edits=2, materials=2, rejections=1)
    send(student, visit, progress)
    send(student, visit, progress)
    send(student, visit, snapshot(seq=3))
    send(student, visit, snapshot(seq=5), 422)
    first = {"number": 1, "revision": 1, "answer": "12", "hinted": False}
    response = student.post(target, json=first)
    assert response.json()["hinted"] and not response.json()["correct"]
    assert student.post(target, json=first).json() == response.json()
    end = dict(progress, seq=5, state="submitted", submit_clicks=1, submit_ms=4400, elapsed_ms=4500, active_ms=3250)
    send(student, visit, end)
    send(student, visit, end)
    send(student, visit, dict(end, seq=7, edits=999))
    assert student.post(target, json=dict(first, number=2, answer="6")).json()["correct"]
    attempts = item(student, path, "charge")["attempts"]
    assert len(attempts) == 2
    a, b = attempts
    assert a["active_ms"] == 4000 and a["visits"] == 2 and a["edits"] == 2
    assert a["visible_ms"] == 5000 and a["inactive_ms"] == 1000 and a["hidden_ms"] == 500
    assert a["coverage"] == "complete" and a["units_per_min"] == 15
    assert a["first_input_ms"] == 2200 and a["submit_ms"] == 4400 and a["switches"] == 1
    assert a["hinted"] == 1 and a["first_submitted"] == 1 and a["passed"] == 0
    assert b["passed"] == 1 and b["corrected"] == 1 and b["latest_submitted"] == 1
    assert b["coverage"] == "missing" and b["active_ms"] is None and b["calendar_ms"] is None
    send(student, path + "/visits/" + str(uuid4()), snapshot(number=3))
    rows = item(student, path, "charge")["attempts"]
    assert rows[-1]["status"] == "in_progress" and rows[1]["latest_submitted"] and rows[-1]["latest"]
    stats = fetch(teacher, path + "/students")[1]
    assert stats["answered"] == stats["correct"] == stats["pending"] == 1
    assert stats["measured"] == 1 and stats["median_ms"] == 4000


def test_visit_boundary_and_ownership(login, start_work):
    student, other, teacher = login("student03"), login("student04"), login("teacher")
    path = endpoint(student)
    visit = path + "/visits/" + str(uuid4())
    for bad in [dict(number=2), dict(revision=100), dict(state="submitted", submit_ms=0, submit_clicks=1)]:
        send(student, visit, snapshot(**bad), 409)
    for bad in [dict(slug=None), dict(active_ms=1), dict(hints=2), dict(edits=1), dict(first_input_ms=1),
                dict(number=True), dict(answer="5"), dict(grade=1), dict(hidden_ms=-1), dict(elapsed_ms=65000),
                dict(student_id=str(uuid4())), dict(step_ms={"x": 0}), dict(run_id=str(uuid4()))]:
        send(student, visit, snapshot(**bad), 422)
    send(teacher, visit, snapshot(), 403)
    send(student, f"/api/analytics/{uuid4()}/visits/{uuid4()}", snapshot(), 404)
    send(student, visit, snapshot())
    send(other, visit, snapshot(), 409)
    send(student, visit, snapshot(slug="meters"), 409)
    run = start_work(student)
    body = snapshot(slug=None, run_id=run["id"])
    address = path + "/visits/" + str(uuid4())
    send(other, address, body, 404)
    send(student, address, dict(body, step_ms={"wrong_step": 0}), 422)
    send(student, address, body)
    assert item(student, path, "lab-11-r1")["attempts"][0]["coverage"] == "partial"


def test_practice_diagnostics_and_step_aggregation(login, start_work):
    student, teacher = login("student05"), login("teacher")
    path = endpoint(student)
    run = start_work(student)
    route = "/api/student/runs/" + run["id"]
    visit = path + "/visits/" + str(uuid4())
    body = snapshot(slug=None, run_id=run["id"])
    send(student, visit, body)
    answers = {k: f"{x:.3f}" for k, x in star_reference(run["variant"]["parameters"]).items()}
    answers["i_n_abs"] = "500"
    assert student.patch(route + "/draft", json={"revision": 0, "answers": {"u_n_re": "800"}}).is_success
    report = fetch(teacher, "/api/teacher/runs/" + run["id"])
    assert report["student_id"] == fetch(student, path + "/me")["student"]["id"]
    assert report["group_id"] == path.rsplit("/", 1)[1]
    current = item(student, path, "lab-11-r1")
    assert current["attempts"][0]["filled"] == 1 and current["attempts"][0]["passed"] is None
    assert all(s["passed"] is None for s in current["steps"])
    payload = {"revision": 1, "answers": answers}
    for _ in range(2):
        assert student.post(route + "/submit", json=payload).is_success
    send(student, visit, dict(body, seq=2, state="submitted", first_input_ms=550, edits=90, submit_clicks=1,
                              submit_ms=10000, active_ms=10000, elapsed_ms=10100, step_ms={"phase_current": 8000}))
    results = item(student, path, "lab-11-r1")
    assert len(results["attempts"]) == 1 and len(results["steps"]) == 5
    a = results["attempts"][0]
    assert a["passed"] == 48 and a["checked"] == 49 and a["first_error"] == "i_n_abs"
    assert a["changes"] == 1 and a["fills"] == 49 and a["completed_steps"] == 5
    assert a["quality_pct"] == pytest.approx(4800 / 49)
    assert a["units_per_min"] == 294 and a["coverage"] == "complete"
    step = results["steps"][2]
    assert step["passed"] == 11 and step["total"] == 12 and step["active_ms"] == 8000
    assert step["error_fields"] == "i_n_abs" and "Модуль" in step["error_labels"]
    assert sum(s["passed"] for s in results["steps"]) == 48
    data = exported(teacher, path, "steps")
    key = fetch(student, path + "/me")["student"]["student_key"]
    assert sum(int(x["passed"]) for x in data if x["student_key"] == key) == 48


def test_datalens_views_match_export_and_exclude_other_groups(database, login):
    teacher = login("teacher")
    path = endpoint(login("student07"))
    group = UUID(path.rsplit("/", 1)[1])
    with database.begin() as db:
        foreign = TeachingGroup(code="Другая")
        db.add(foreign)
        db.flush()
        sid = db.scalar(select(User.id).where(User.login == "student07"))
        db.add(GroupMembership(group_id=foreign.id, user_id=sid))
        db.flush()
        db.add(StudyAttempt(group_id=foreign.id, topic_id=db.scalar(select(Topic.id).where(Topic.slug=="charge")),
                            student_id=sid, number=1, correct=True, answer="3", hinted=False))
        foreign_id = foreign.id
    assert teacher.get(f"/api/analytics/{foreign_id}/students/{sid}").status_code == 404
    assert teacher.get(f"/api/analytics/{foreign_id}/datalens/attempts.csv").status_code == 404
    for name in PUBLIC:
        data = exported(teacher, path, name)
        assert all(r["group_key"] == public_key(group) for r in data)
        assert all(r["student_key"] != public_key(foreign_id, sid) for r in data)
        assert not any("@" in str(r) or "student07" in str(r) or str(sid) in str(r) for r in data)
        with database.begin() as db:
            if db.get_bind().dialect.name != "postgresql":
                continue
            for _ in range(2):
                db.connection().exec_driver_sql(view_sql(name, group), execution_options={"no_parameters": True})
            view = view_name(name, group)
            actual = list(db.execute(text(f"SELECT * FROM {view}")).mappings())
            assert len(actual) == len(data)
            key = "number" if name == "attempts" else ("step_number" if name == "steps" else "target_key")
            check_cols = ("student_key", "test_key", "revision", key, "passed", "active_ms", "filled") if name != "reviews" else (
                "student_key", "kind", "target_key", "grade", "has_comment"
            )
            def signature(row):
                return tuple(str(row[k] if row[k] is not None else "") for k in check_cols)
            assert sorted(map(signature, actual)) == sorted(map(signature, data))
            assert all(set(row) == {"group_key", "student_key", *PUBLIC[name]} for row in actual)


@pytest.mark.parametrize("student_no,mode,expected", [
    ("08", "parallel", "overlap"), ("09", "reload", "complete"),
    ("10", "lost", "partial"), ("11", "legacy", "missing"),
])
def test_timing_across_pages(database, login, start_work, student_no, mode, expected):
    student, teacher = login("student" + student_no), login("teacher")
    path = endpoint(student)
    group_id = UUID(path.split("/")[-1])
    key = fetch(student, path + "/me")["student"]["student_key"]
    run = start_work(student)
    url = path + "/visits/"
    one, two = url + str(uuid4()), url + str(uuid4())
    opened = snapshot(slug=None, run_id=run["id"])
    first = dict(opened, seq=2, elapsed_ms=3300, active_ms=3000, first_input_ms=1400, edits=2,
                 step_ms={"phase_current": 2800}, state="left")
    if mode != "legacy":
        send(student, one, opened)
        if mode == "parallel":
            send(student, two, opened)
        if mode != "lost":
            send(student, one, first)
        if mode != "parallel":
            send(student, two, opened)
    answers = {k: f"{x:.4f}" for k, x in star_reference(run["variant"]["parameters"]).items()}
    assert student.post("/api/student/runs/" + run["id"] + "/submit", json={"revision": 0, "answers": answers}).is_success
    if mode != "legacy":
        send(student, two, dict(opened, seq=3, elapsed_ms=7300, active_ms=7000, edits=80, first_input_ms=1200,
                                step_ms={"phase_current": 4000}, state="submitted", submit_clicks=1, submit_ms=7150))
    work = item(student, path, "lab-11-r1")
    a = work["attempts"][0]
    assert a["coverage"] == expected
    assert len(work["steps"]) == 5 and all(s["coverage"] == expected for s in work["steps"])
    if expected == "complete":
        assert a["active_ms"] == 10000 and work["steps"][2]["active_ms"] == 6800
        assert a["first_input_visit"] == 1 and a["first_input_ms"] == 1400
        assert a["submit_visit"] == 2 and a["submit_ms"] == 7150
        assert work["steps"][0]["active_ms"] is None
    else:
        assert a["active_ms"] is None and a["units_per_min"] is None
        assert all(s["active_ms"] is None for s in work["steps"])
    if mode == "legacy":
        assert a["calendar_ms"] is not None and a["observed_active_ms"] is None
        assert all(s["observed_active_ms"] is None for s in work["steps"])
    for name in ("attempts", "steps"):
        check = [v for v in exported(teacher, path, name) if v["student_key"] == key and v["test_key"] == "lab-11-r1"]
        assert len(check) == (1 if name == "attempts" else 5)
        assert all(v["coverage"] == expected for v in check)
        if mode != "reload":
            assert all(v["active_ms"] == "" for v in check)
        with database.begin() as db:
            if db.get_bind().dialect.name != "postgresql":
                continue
            db.connection().exec_driver_sql(view_sql(name, group_id), execution_options={"no_parameters": True})
            view = view_name(name, group_id)
            q = text(f"SELECT * FROM {view} WHERE student_key=:key AND test_key='lab-11-r1'")
            actual = db.execute(q, dict(key=key)).mappings().all()
            fields = ("coverage", "active_ms", "observed_active_ms")
            fields += ("first_input_visit", "submit_visit") if name == "attempts" else ("step_number",)
            def signature(rows):
                return sorted(tuple("" if r[k] is None else str(r[k]) for k in fields) for r in rows)
            assert signature(actual) == signature(check)


def test_archived_version_and_group_without_assignments(database, login):
    student = login("student12")
    teacher = login("teacher")
    path = endpoint(student)
    gid = UUID(path.split("/")[-1])
    with database.begin() as db:
        sid = db.scalar(select(User.id).where(User.login == "student12"))
        tid = db.scalar(select(User.id).where(User.login == "teacher"))
        new_group = TeachingGroup(code="Учебная без работ")
        current = db.scalar(select(Topic).where(Topic.slug == "charge", Topic.revision == 1))
        archived = Topic(subject_id=current.subject_id, slug=current.slug, revision=2, title="Архив",
                         summary=current.summary, study=current.study)
        db.add_all([new_group, archived])
        db.flush()
        new_group_id = new_group.id
        db.add_all([GroupMembership(group_id=new_group_id, user_id=sid, roster_number=1),
                    GroupMembership(group_id=new_group_id, user_id=tid),
                    StudyAttempt(group_id=gid, student_id=sid, topic_id=archived.id, number=1,
                                 correct=False, hinted=False, answer="10")])
    charge = [x for x in fetch(student, path + "/me")["items"] if x["test_key"] == "charge"]
    assert [x["current_version"] for x in charge] == [1, 0]
    assert charge[0]["attempts"] == [] and charge[1]["attempts"][0]["passed"] == 0
    assert len(fetch(teacher, f"/api/analytics/{new_group_id}/students")) == 1
    card = fetch(teacher, f"/api/analytics/{new_group_id}/students/{sid}")
    assert len(card["items"]) == 74 and not any(w["attempts"] for w in card["items"])
    assert card["student"]["student_key"] != public_key(gid, sid)


def test_unobserved_draft_and_backfill(login, database, start_work):
    from backend.infrastructure.persistence.models import Attempt, RunDiagnostic
    from backend.seed import backfill_diagnostics

    student = login("student14")
    path = endpoint(student)
    run = start_work(student)
    route = "/api/student/runs/" + run["id"]
    answers = {k: f"{v:.2f}" for k, v in star_reference(run["variant"]["parameters"]).items()}
    assert student.patch(route + "/draft", json={"revision": 0, "answers": {"i_n_abs": "1"}}).is_success
    visit = path + "/visits/" + str(uuid4())
    opened = snapshot(slug=None, run_id=run["id"])
    send(student, visit, opened)
    assert student.post(route + "/submit", json={"revision": 1, "answers": answers}).is_success
    send(student, visit, dict(opened, seq=2, state="submitted", elapsed_ms=5000, active_ms=4400, submit_ms=5000,
                              step_ms={"phase_current": 3000}, submit_clicks=1))
    result = item(student, path, "lab-11-r1")
    assert result["attempts"][0]["coverage"] == "partial"
    assert result["attempts"][0]["active_ms"] is None and result["steps"][2]["active_ms"] is None
    rid = UUID(run["id"])
    with database.begin() as db:
        old = db.scalar(select(Attempt).where(Attempt.run_id == rid))
        original = (old.id, old.submitted_at, old.answers)
        # Simulate an existing submission from the prior schema.
        db.delete(db.get(RunDiagnostic, rid))
        db.flush()
        backfill_diagnostics(db)
        backfill_diagnostics(db)
        db.expire_all()
        assert db.get(RunDiagnostic, rid).correct == 49
        assert original == (old.id, old.submitted_at, old.answers)


def test_concurrent_heartbeats_and_late_hint(login):
    from concurrent.futures import ThreadPoolExecutor

    a,b = login("student15"), login("student15")
    path = endpoint(a)
    url = path + "/visits/" + str(uuid4())
    other = path + "/visits/" + str(uuid4())
    send(a, url, snapshot())
    send(b, other, snapshot())
    def publish(client, seq):
        send(client, url, snapshot(seq=seq, elapsed_ms=seq * 1000, active_ms=seq * 700))
    with ThreadPoolExecutor(2) as pool:
        list(pool.map(publish, (a,b), (2,3)))
    attempts = item(a, path, "charge")["attempts"]
    assert len(attempts) == 1 and attempts[0]["observed_active_ms"] == 2100
    post = path.replace("analytics", "study") + "/charge"
    answer = dict(answer="3", number=1, revision=1, hinted=False)
    first = a.post(post, json=answer)
    assert first.is_success and not first.json()["hinted"]
    send(b, other, snapshot(seq=2, state="left", hints=1))
    assert a.post(post, json=answer).json() == first.json()
    assert a.post(post, json=dict(answer, hinted=True)).status_code == 409
    assert a.post(post, json=dict(answer, answer="2")).status_code == 409
    assert item(a, path, "charge")["attempts"][0]["hinted"] == 0


def test_repeated_errors_and_opening_without_first_packet(login):
    student = login("student16")
    path = endpoint(student)
    target = path.replace("analytics", "study") + "/charge"
    for n in range(1, 7):
        assert student.post(target, json=dict(number=n, answer="150", revision=1, hinted=False)).is_success
    visit = path + "/visits/" + str(uuid4())
    send(student, visit, snapshot(number=7, seq=3, state="left", elapsed_ms=45000, active_ms=20000))
    records = item(student, path, "charge")["attempts"]
    assert len(records) == 7 and sum(r["repeated_error"] for r in records) == 5
    assert records[-2]["latest_submitted"] == 1 and records[-1]["latest"] == 1
    assert records[-1]["coverage"] == "partial" and records[-1]["started_at"] is None


def test_another_assignment(login, database):
    from backend.infrastructure.persistence.models import Assignment, TestVersion as Version, Variant

    student = login("student17")
    path = endpoint(student)
    gid = UUID(path.split("/")[-1])
    with database.begin() as db:
        first = db.scalar(select(Version).where(Version.revision == 1, Version.title.contains("Звезда")))
        old_variant = db.scalar(select(Variant).where(Variant.test_version_id == first.id).limit(1))
        extra = Version(practice_id=first.practice_id, revision=2, title=first.title, schema=first.schema)
        db.add(extra)
        db.flush()
        db.add(Variant(test_version_id=extra.id, generator_version=old_variant.generator_version,
                       parameters=old_variant.parameters, fingerprint=old_variant.fingerprint, number=1))
        db.add(Assignment(group_id=gid, test_version_id=extra.id))
    assignments = [r for r in fetch(student, path + "/me")["items"] if r["kind"] == "practice"]
    assert len(assignments) == 10
    star_assignments = [r for r in assignments if r["test_key"] == "lab-11-r1"]
    assert len(star_assignments) == 2 and {r["revision"] for r in star_assignments} == {1, 2}
    for w in star_assignments:
        started = student.post("/api/student/assignments/" + w["assignment_id"] + "/start").json()
        assert started["version"] == w["revision"]
    labs = [r for r in fetch(student, path + "/me")["items"] if r["kind"] == "practice" and r["test_key"] == "lab-11-r1"]
    assert len({w["run_id"] for w in labs}) == 2 and all(len(w["steps"]) == 5 for w in labs)
