from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

from fastapi.testclient import TestClient

from backend.content.study import BY_SLUG


def endpoint(client):
    group_id = client.get("/api/student/home").json()["groups"][0]["id"]
    return f"/api/study/{group_id}"


def chunk(client, path, slug):
    result = client.get(path)
    assert result.status_code == 200, result.text
    return next(item for item in result.json()["chunks"] if item["slug"] == slug)


def submission(answer="3", number=1, hinted=False):
    return {"revision": 1, "number": number, "answer": answer, "hinted": hinted}


def test_study_permissions_and_files(app, login):
    teacher, student = login("teacher"), login("student01")
    path = endpoint(student)
    assert TestClient(app).get(path).status_code == 401
    assert student.get(f"/api/study/{uuid4()}").status_code == 404
    assert teacher.get(f"/api/study/{uuid4()}/charge").status_code == 404
    assert student.post(f"/api/study/{uuid4()}/charge", json=submission()).status_code == 404
    assert student.get(f"{path}/unknown").status_code == 404
    assert teacher.post(f"{path}/charge", json=submission()).status_code == 403
    assert teacher.get(path).json()["total"] == 20
    assert len(teacher.get(f"{path}/charge").json()["preview"]) == 2
    api = student.get(path).json()
    assert len(api["chunks"]) == 74 and api["total"] == 1
    for item in api["chunks"]:
        assert "questions" not in item
    files = set()
    for role, client in (("student", student), ("teacher", teacher)):
        home = client.get(f"/api/{role}/home").json()
        for doc in home["lectures"] + home["practices"]:
            key = doc["document"]["key"]
            if role == "student":
                assert not doc.get("tests")
            if key == "py" and role == "student":
                assert doc["materials"] == []
                continue
            pdf = doc["material"] if "material" in doc else doc["materials"][0]
            href = pdf["href"]
            assert client.get(href).content.startswith(b"%PDF-")
            if key == "py":
                assert student.get(href).status_code == 404
            files.add(href)
    assert len(files) == 18


def test_attempts_belong_to_one_person_version_and_group(login):
    teacher, alice, bob = login("teacher"), login("student02"), login("student03")
    path = endpoint(alice)
    url = f"{path}/charge"
    first = alice.get(url).json()
    assert first["number"] == 1 and "answer" not in first["question"] and "solution" not in first["question"]
    assert alice.post(url, json=submission("1", 2)).status_code == 409
    assert alice.post(url, json={**submission(), "revision": 2}).status_code == 409
    for invalid in [{"answer": "bad"}, {"answer": ""}, {"answer": "3 А"}, {"correct": True}, {"number": 0}]:
        assert alice.post(url, json={**submission(), **invalid}).status_code == 422
    assert chunk(teacher, path, "charge")["stats"] is None
    bad = alice.post(url, json=submission("12", hinted=True)).json()
    assert not bad["correct"] and bad["solution"]
    assert alice.post(url, json=submission("12,00", hinted=True)).json() == bad
    assert alice.post(url, json=submission("3")).status_code == 409
    assert chunk(bob, path, "charge")["stats"] is None
    next_item = alice.get(url).json()
    assert next_item["number"] == 2 and next_item["variant"] == 2
    assert next_item["question"]["prompt"] != first["question"]["prompt"]
    assert alice.post(url, json=submission("6", 2)).json()["correct"]
    assert bob.post(url, json=submission("3,00", hinted=True)).json()["correct"]
    assert [r["answer"] for r in alice.get(url).json()["history"]] == ["6", "12"]
    assert chunk(alice, path, "charge")["stats"]["attempts"] == 2
    assert chunk(bob, path, "charge")["stats"]["attempts"] == 1
    stats = chunk(teacher, path, "charge")["stats"]
    assert stats.pop("last_at")
    assert stats == {"attempts": 3, "participants": 2, "correct": 2, "first_correct": 1, "hints": 2,
                     "latest_correct": 2, "without_hint": 1}


def test_choice_and_double_click(login):
    clients = [login("student04"), login("student04")]
    path = endpoint(clients[0])
    url = f"{path}/meters"
    assert clients[0].post(url, json=submission("0")).status_code == 422
    question = BY_SLUG["meters"].a
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda c: c.post(url, json=submission(question.answer)), clients))
    assert all(response.status_code == 200 and response.json()["correct"] for response in results)
    with ThreadPoolExecutor(max_workers=2) as pool:
        def submit(index):
            return clients[index].post(url, json=submission(BY_SLUG["meters"].b.choices[index], 2))
        conflict = list(pool.map(submit, (0, 1)))
    assert sorted(x.status_code for x in conflict) == [200, 409]
    assert chunk(clients[0], path, "meters")["stats"]["attempts"] == 2
