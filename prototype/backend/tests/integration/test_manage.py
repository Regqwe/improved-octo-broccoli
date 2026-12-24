import csv
from io import StringIO

from uuid import UUID

from fastapi.testclient import TestClient
from sqlalchemy import select

from backend.infrastructure.persistence.analytics_queries import PUBLIC
from backend.infrastructure.persistence.models import StudyAttempt, Topic
from backend.seed import seed


def _group_id(teacher) -> str:
    return teacher.get("/api/teacher/home").json()["groups"][0]["id"]


def test_manage_requires_teacher_role(app, login):
    student = login("student01")
    with TestClient(app) as anon:
        assert anon.get("/api/manage/levels").status_code == 401
    for method, url, body in (
        ("get", "/api/manage/levels", None),
        ("post", "/api/manage/levels", {"id": "8", "title": "X", "short": "X", "requires": []}),
        ("get", "/api/manage/chunks", None),
        ("get", "/api/manage/materials", None),
        ("get", "/api/manage/groups", None),
        ("get", "/api/manage/test-versions", None),
    ):
        resp = getattr(student, method)(url, json=body) if body else getattr(student, method)(url)
        assert resp.status_code == 403


def test_levels_chunks_versioning_and_seed_persistence(database, login):
    teacher, student = login("teacher"), login("student01")
    gid = _group_id(teacher)

    # Create custom level + reject cycle
    assert teacher.post("/api/manage/levels", json={
        "id": "8", "title": "Нелинейные цепи", "short": "Нелинейные", "requires": ["3"], "note": "Вводная",
    }).status_code == 201
    assert teacher.put("/api/manage/levels/3", json={
        "title": "Однофазные цепи и мощность", "short": "Переменный ток", "requires": ["1", "2", "8"], "note": "",
    }).status_code == 422

    # Create custom chunk with 0 attempts -> edit in-place keeps revision=1
    chunk_body = {
        "slug": "custom-test-block",
        "level": "8",
        "title": "Пробный блок",
        "summary": "Теория пробного блока",
        "formula": r"U = IR",
        "pages": {"l1": 2},
        "hint": "Умножьте ток на сопротивление.",
        "questions": [
            {"prompt": "I = 2 А, R = 5 Ом. Найдите U.", "answer": "10", "unit": "В", "tolerance": "0", "solution": "2 * 5 = 10 В."},
            {"prompt": "Выберите закон", "answer": "Ома", "unit": "", "choices": ["Ома", "Фарадея"], "tolerance": "0", "solution": "Закон Ома."},
        ],
    }
    created = teacher.post("/api/manage/chunks", json=chunk_body)
    assert created.status_code == 201, created.text
    assert created.json()["revision"] == 1 and not created.json()["has_attempts"]

    inplace = teacher.put("/api/manage/chunks/custom-test-block", json={
        **{k: v for k, v in chunk_body.items() if k != "slug"},
        "title": "Пробный блок обновлённый",
    })
    assert inplace.status_code == 200
    assert inplace.json()["revision"] == 1 and not inplace.json()["new_revision"]

    # Student submits an answer -> next teacher edit auto-bumps revision to 2
    assert student.post(f"/api/study/{gid}/custom-test-block", json={
        "revision": 1, "number": 1, "answer": "10", "hinted": False,
    }).json()["correct"]

    bumped = teacher.put("/api/manage/chunks/custom-test-block", json={
        **{k: v for k, v in chunk_body.items() if k != "slug"},
        "title": "Пробный блок v2",
    })
    assert bumped.status_code == 200
    assert bumped.json()["revision"] == 2 and bumped.json()["new_revision"]

    # seed() must NOT revert or resurrect teacher edits
    with database.begin() as db:
        seed(db, demo=True)
    study_data = student.get(f"/api/study/{gid}").json()
    assert any(l["id"] == "8" for l in study_data["levels"])
    custom = next(c for c in study_data["chunks"] if c["slug"] == "custom-test-block")
    assert custom["revision"] == 2 and custom["title"] == "Пробный блок v2"

    # Cannot delete level with active chunk; after deleting chunk, level can be deleted
    assert teacher.delete("/api/manage/levels/8").status_code == 409
    assert teacher.delete("/api/manage/chunks/custom-test-block").status_code == 204
    assert teacher.delete("/api/manage/levels/8").status_code == 204


def test_materials_pdf_upload_and_lesson_delete(login, tmp_path, monkeypatch):
    from backend.api import manage as manage_api
    monkeypatch.setattr(manage_api, "materials_root", lambda: tmp_path)
    from backend.api import system as system_api
    monkeypatch.setattr(system_api, "materials_root", lambda: tmp_path)

    teacher, student = login("teacher"), login("student01")
    gid = _group_id(teacher)

    mat = teacher.post("/api/manage/materials", json={
        "key": "l9", "code": "Л9", "kind": "lecture", "title": "Операторный метод",
        "summary": "Преобразование Лапласа", "pages": 14, "teacher_only": False,
        "sections": [{"title": "Определение", "body": "Прямое преобразование", "source": "Л9, с. 1"}],
    })
    assert mat.status_code == 201, mat.text

    # Reject non-PDF, accept valid PDF, and serve it
    assert teacher.post("/api/manage/materials/l9/pdf", content=b"not a pdf",
                        headers={"Content-Type": "application/pdf"}).status_code == 422
    pdf_bytes = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n"
    uploaded = teacher.post("/api/manage/materials/l9/pdf", content=pdf_bytes,
                            headers={"Content-Type": "application/pdf"})
    assert uploaded.status_code == 200, uploaded.text
    href = uploaded.json()["href"]
    assert href and student.get(href).content == pdf_bytes

    # Attach to a lesson then delete the lesson
    assert teacher.put(f"/api/lessons/{gid}/5", json={
        "revision": 0, "title": "Операторный метод", "date": "2026-12-20", "start": "09:00", "end": "10:35",
        "lecture": "l9", "practice": "", "blocks": ["char-eq"], "notes": "",
    }).status_code == 200
    assert teacher.delete(f"/api/lessons/{gid}/5").status_code == 204
    assert len(student.get(f"/api/lessons/{gid}").json()["lessons"]) == 4

    # Archive custom material
    assert teacher.delete("/api/manage/materials/l9").status_code == 204
    assert all(d["document"]["key"] != "l9" for d in student.get("/api/student/home").json()["lectures"] if d["document"])


def test_student_analytics_reviews_attempt_edits_and_resets(database, login, start_work):
    teacher, student = login("teacher"), login("student05")
    gid = _group_id(teacher)
    sid = teacher.get(f"/api/analytics/{gid}/students").json()[4]["id"]

    # Student submits two self-check attempts on charge, opens visit 3 in_progress
    assert student.post(f"/api/study/{gid}/charge", json={"revision": 1, "number": 1, "answer": "99", "hinted": False}).status_code == 200
    assert student.post(f"/api/study/{gid}/charge", json={"revision": 1, "number": 2, "answer": "6", "hinted": False}).status_code == 200

    # Student starts calculation test
    run = start_work(student)

    # Teacher sets overall & per-block reviews
    assert teacher.put(f"/api/manage/groups/{gid}/students/{sid}/reviews", json={
        "kind": "overall", "target_key": "overall", "grade": "Зачёт", "comment": "Хорошая динамика",
    }).status_code == 200
    assert teacher.put(f"/api/manage/groups/{gid}/students/{sid}/reviews", json={
        "kind": "study", "target_key": "charge", "grade": "5", "comment": "Разобрано",
    }).status_code == 200

    # Symmetry check: /me == /students/{id} and submitted answers/expected/levels/reviews are populated
    me = student.get(f"/api/analytics/{gid}/me").json()
    t_card = teacher.get(f"/api/analytics/{gid}/students/{sid}").json()
    assert me == t_card
    assert len(me["levels"]) >= 10 and len(me["reviews"]) == 2
    charge_item = next(w for w in me["items"] if w["kind"] == "study" and w["test_key"] == "charge" and w["current_version"] == 1)
    assert charge_item["attempts"][0]["answer"] == "99"
    assert charge_item["attempts"][0]["expected_answer"] == "3"
    assert charge_item["attempts"][0]["solution"]
    assert charge_item["attempts"][1]["answer"] == "6"

    # DataLens CSV stays strictly anonymized (no raw answers or student names)
    csv_resp = teacher.get(f"/api/analytics/{gid}/datalens/attempts.csv")
    rows = list(csv.DictReader(StringIO(csv_resp.content.decode("utf-8-sig")), delimiter=";"))
    assert set(rows[0]) == {"group_key", "student_key", *PUBLIC["attempts"]}
    assert "answer" not in rows[0] and "Студент 05" not in csv_resp.text

    # Teacher patches attempt 1 to correct=True, then deletes attempt 1 and verifies attempt 2 renumbers to 1
    attempt_1_id = charge_item["attempts"][0]["attempt_id"]
    patched = teacher.patch(f"/api/manage/groups/{gid}/students/{sid}/study-attempts/{attempt_1_id}", json={
        "correct": True, "hinted": False, "answer": "3",
    })
    assert patched.status_code == 200 and patched.json()["correct"]

    assert teacher.delete(f"/api/manage/groups/{gid}/students/{sid}/study-attempts/{attempt_1_id}").status_code == 204
    with database.begin() as db:
        topic = db.scalar(select(Topic).where(Topic.slug == "charge", Topic.revision == 1))
        remaining = db.scalars(select(StudyAttempt).where(
            StudyAttempt.group_id == UUID(gid), StudyAttempt.student_id == UUID(sid), StudyAttempt.topic_id == topic.id
        )).all()
        assert len(remaining) == 1 and remaining[0].number == 1 and remaining[0].answer == "6"

    # Reset study topic & reset calculation run
    assert teacher.delete(f"/api/manage/groups/{gid}/students/{sid}/study-topics/charge/attempts?revision=1").status_code == 204
    assert teacher.delete(f"/api/manage/groups/{gid}/runs/{run['id']}").status_code == 204
    after = teacher.get(f"/api/analytics/{gid}/students/{sid}").json()
    charge_after = next(w for w in after["items"] if w["kind"] == "study" and w["test_key"] == "charge" and w["current_version"] == 1)
    assert charge_after["attempts"] == []
    lab_after = next(w for w in after["items"] if w["kind"] == "practice" and w["test_key"] == "lab-11-r1")
    assert lab_after["run_id"] is None and lab_after["attempts"] == []


def test_groups_students_and_test_version_crud(login):
    teacher = login("teacher")
    gid = _group_id(teacher)

    # Create and edit student
    st = teacher.post(f"/api/manage/groups/{gid}/students", json={
        "login": "newstudent21", "display_name": "Иванов И.И.", "roster_number": 21,
    })
    assert st.status_code == 201, st.text
    sid = st.json()["id"]
    upd = teacher.put(f"/api/manage/groups/{gid}/students/{sid}", json={
        "login": "newstudent21", "display_name": "Иванов Иван", "roster_number": 21,
    })
    assert upd.status_code == 200 and upd.json()["display_name"] == "Иванов Иван"
    assert teacher.delete(f"/api/manage/groups/{gid}/students/{sid}").status_code == 204

    # Edit TestVersion metadata
    tvs = teacher.get("/api/manage/test-versions").json()
    assert len(tvs) == 9
    tv = next(t for t in tvs if t["schema"].get("topology") == "star_neutral")
    edited_tv = teacher.put(f"/api/manage/test-versions/{tv['id']}", json={
        "title": tv["title"],
        "intro": tv["schema"]["intro"],
        "steps": [{"key": s["key"], "title": s["title"], "method": s["method"]} for s in tv["schema"]["steps"]],
    })
    assert edited_tv.status_code == 200

    # Create a new group & rename it
    grp = teacher.post("/api/manage/groups", json={"code": "TOE-DEMO-02", "assign_default": True})
    assert grp.status_code == 201, grp.text
    gid2 = grp.json()["id"]
    assert teacher.put(f"/api/manage/groups/{gid2}", json={"code": "TOE-DEMO-03"}).status_code == 200

    # Student transfer & multi-group analytics filter
    st2 = teacher.post(f"/api/manage/groups/{gid}/students", json={
        "login": "transfer22", "display_name": "Петров П.П.", "roster_number": 22,
    }).json()
    assert teacher.post(f"/api/manage/groups/{gid}/students/{st2['id']}/transfer", json={
        "target_group_id": gid2, "move": False,
    }).status_code == 200
    all_students = teacher.get("/api/analytics/students").json()
    assert any(r["group_id"] == gid2 and r["id"] == st2["id"] for r in all_students)
    only_grp2 = teacher.get(f"/api/analytics/students?group_id={gid2}").json()
    assert len(only_grp2) == 1 and only_grp2[0]["group_code"] == "TOE-DEMO-03"
    assert login("student01").get("/api/analytics/students").status_code == 403

    # Toggle group assignment & delete second group (but forbid deleting last group)
    grp2_info = next(g for g in teacher.get("/api/manage/groups").json() if g["id"] == gid2)
    assert len(grp2_info["assignments"]) == 9
    aid = next(a["id"] for a in grp2_info["assignments"] if a["test_version_id"] == tv["id"])
    assert teacher.delete(f"/api/manage/groups/{gid2}/assignments/{aid}").status_code == 204
    assert teacher.post(f"/api/manage/groups/{gid2}/assignments", json={"test_version_id": tv["id"]}).status_code == 201
    assert teacher.delete(f"/api/manage/groups/{gid2}").status_code == 204
    assert teacher.delete(f"/api/manage/groups/{gid}").status_code == 409
    assert teacher.delete(f"/api/manage/groups/{gid}/students/{st2['id']}").status_code == 204


def test_variant_preview_crud_and_preview_grade(login, start_work):
    teacher, student = login("teacher"), login("student06")
    # Self-check live grading preview
    q_num = {"prompt": "U=12 В, R=4 Ом. Найдите I.", "answer": "3", "unit": "А", "tolerance": "0.1", "solution": "12/4=3 А"}
    assert teacher.post("/api/manage/preview-grade", json={"question": q_num, "answer": "3,05"}).json()["correct"]
    assert not teacher.post("/api/manage/preview-grade", json={"question": q_num, "answer": "5"}).json()["correct"]
    assert teacher.post("/api/manage/preview-grade", json={"question": q_num, "answer": "3 А"}).status_code == 422

    # Calculation variants list + 49-field reference + CRUD
    tvs = teacher.get("/api/manage/test-versions").json()
    tv = next(t for t in tvs if t["schema"].get("topology") == "star_neutral")
    listing = teacher.get(f"/api/manage/test-versions/{tv['id']}/variants").json()
    assert len(listing["variants"]) == 24
    assert len(listing["variants"][0]["reference"]) == 49

    run = start_work(student)
    used_num = run["variant"]["number"]
    listing2 = teacher.get(f"/api/manage/test-versions/{tv['id']}/variants").json()
    used_var = next(v for v in listing2["variants"] if v["number"] == used_num)
    assert used_var["in_use"]
    assert teacher.delete(f"/api/manage/variants/{used_var['id']}").status_code == 409

    params = {
        "line_voltage": 380,
        "neutral_resistance": 3,
        "phases": {
            "A": {"r": 19, "xl": 0, "xc": 7},
            "B": {"r": 23, "xl": 0, "xc": 0},
            "C": {"r": 21, "xl": 9, "xc": 0},
        },
    }
    created = teacher.post(f"/api/manage/test-versions/{tv['id']}/variants", json={"number": 25, "parameters": params})
    assert created.status_code == 201, created.text
    vid = created.json()["id"]
    assert len(created.json()["reference"]) == 49
    params["neutral_resistance"] = 5
    updated = teacher.put(f"/api/manage/variants/{vid}", json={"parameters": params})
    assert updated.status_code == 200 and updated.json()["parameters"]["neutral_resistance"] == 5
    assert teacher.delete(f"/api/manage/variants/{vid}").status_code == 204

    # Non-star topology CRUD (p51) + validation + student submission diagnostics (p22)
    tv_p51 = next(t for t in tvs if t["schema"].get("topology") == "transient_first_order")
    p51_list = teacher.get(f"/api/manage/test-versions/{tv_p51['id']}/variants").json()
    assert len(p51_list["variants"]) == 24 and len(p51_list["variants"][0]["reference"]) == 16
    assert teacher.post(f"/api/manage/test-versions/{tv_p51['id']}/variants", json={
        "number": 25, "parameters": {"emf": -10, "r1": 2, "r2": 3, "r3": 6, "l_h": 5},
    }).status_code == 422
    p51_var = teacher.post(f"/api/manage/test-versions/{tv_p51['id']}/variants", json={
        "number": 25, "parameters": {"emf": 500, "r1": 2, "r2": 3, "r3": 6, "l_h": 2.5},
    })
    assert p51_var.status_code == 201 and p51_var.json()["reference"]["i1_0"] == 62.5
    assert teacher.delete(f"/api/manage/variants/{p51_var.json()['id']}").status_code == 204

    # Student starts and submits a non-star assignment (P22) and gets automatic diagnostics
    from libs.assessment.practice_diagnostics import parallel_rlc_reference
    st_home = student.get("/api/student/home").json()
    p22_assign = next(a for a in st_home["groups"][0]["assignments"] if "ПЗ 2.2" in a["title"])
    p22_run = student.post(f"/api/student/assignments/{p22_assign['id']}/start").json()
    assert p22_run["schema"]["topology"] == "parallel_rlc_bridge"
    p22_ans = {k: f"{v:.4f}" for k, v in parallel_rlc_reference(p22_run["variant"]["parameters"]).items()}
    assert student.post(f"/api/student/runs/{p22_run['id']}/submit", json={"revision": 0, "answers": p22_ans}).status_code == 200
    gid = st_home["groups"][0]["id"]
    analytics_p22 = next(
        w for w in student.get(f"/api/analytics/{gid}/me").json()["items"]
        if w["kind"] == "practice" and w["test_key"] == "toe-p22-r1"
    )
    assert analytics_p22["attempts"][0]["passed"] == len(p22_ans)
    assert analytics_p22["attempts"][0]["rule"] == "parallel-rlc-v1"
