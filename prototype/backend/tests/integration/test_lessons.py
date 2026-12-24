from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

from fastapi.testclient import TestClient

from backend.seed import seed


def test_lessons_scoped_and_versioned(app, login, database):
    student, teacher = login("student01"), login("teacher")
    group = student.get("/api/student/home").json()["groups"][0]
    path = "/api/lessons/" + group["id"]
    with TestClient(app) as anonymous:
        assert anonymous.get(path).status_code == 401
    assert student.get(f"/api/lessons/{uuid4()}").status_code == 404
    plan = teacher.get(path).json()
    assert len(plan["lessons"]) == 4
    assert len(plan["blocks"]) == 74
    assert plan["lessons"][2]["blocks"] == ["star", "neutral", "wattmeters"]
    body = dict(title="Подготовка к ЛР 8", date="2026-12-18", start="10:45", end="12:20",
                lecture="l4", practice="lr8", blocks=["impedance", "complex-power"], revision=0)
    url = path + "/5"
    assert student.put(url, json=body).status_code == 403
    assert teacher.put(f"/api/lessons/{uuid4()}/1", json=body).status_code == 404
    assert teacher.put(path + "/6", json=body).status_code == 409
    for invalid in ({"lecture": "lr8"}, {"practice": "l3"}, {"title": " "}, {"start": "12:30"},
                    {"blocks": ["unknown"]}, {"blocks": ["star", "star"]}, {"date": "2026-02-30"},
                    {"end": "27:19"}, {"group_id": str(uuid4())}):
        assert teacher.put(url, json=body | invalid).status_code == 422
    result = teacher.put(url, json=body)
    assert result.status_code == 200, result.text
    assert teacher.put(url, json=body).status_code == 409
    assert student.get(path).json()["lessons"][-1] == result.json()
    edit = {**body, "revision": 1, "notes": "Повторите комплексную мощность."}
    assert teacher.put(url, json=edit).json()["revision"] == 2
    assert teacher.put(url, json=edit | {"title": "Запоздавшее изменение"}).status_code == 409
    with database.begin() as db:
        seed(db, demo=True)
    saved = student.get(path).json()["lessons"]
    assert len(saved) == 5 and saved[-1]["notes"] == edit["notes"]


def test_concurrent_edit_does_not_overwrite(login):
    clients = [login("teacher"), login("teacher")]
    group_id = clients[0].get("/api/teacher/home").json()["groups"][0]["id"]
    path = "/api/lessons/" + group_id
    row = clients[0].get(path).json()["lessons"][0]
    number = row.pop("number")

    def save(index):
        return clients[index].put(f"{path}/{number}", json=row | {"title": f"Тема {index}"})

    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(save, range(2)))
    assert sorted(r.status_code for r in results) == [200, 409]
    assert clients[0].get(path).json()["lessons"][0] == next(r.json() for r in results if r.status_code == 200)
