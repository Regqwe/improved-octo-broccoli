from concurrent.futures import ThreadPoolExecutor
import os
from uuid import UUID

import pytest
from sqlalchemy import select

from backend.infrastructure.persistence.models import Attempt, ProgressEvent
from backend.settings import enabled

pytestmark = pytest.mark.skipif(not (enabled("TOE_TEST_POSTGRES") or os.getenv("TOE_TEST_POSTGRES_URL")), reason="Блокировки PostgreSQL")


def test_concurrent_reservations_keep_one_variant_per_student_and_assignment(login, start_work):
    clients = [login(name) for name in ("student01", "student01", "student02", "student03")]
    with ThreadPoolExecutor(max_workers=4) as pool:
        first, retry, second, third = pool.map(start_work, clients)
    assert first["id"] == retry["id"]
    assert len({run["variant"]["number"] for run in (first, second, third)}) == 3


def test_concurrent_different_submissions_persist_one_snapshot(database, login, start_work):
    first, second = login("student05"), login("student05")
    run = start_work(first)
    path = f"/api/student/runs/{run['id']}/submit"
    fields = [field["key"] for step in run["schema"]["steps"] for row in step["rows"] for field in row["fields"]]

    def submit(client, value):
        return client.post(path, json={"revision": 0, "answers": dict.fromkeys(fields, value)})

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = [action.result() for action in (pool.submit(submit, first, "1"), pool.submit(submit, second, "2"))]
    assert sorted(result.status_code for result in results) == [200, 409]
    with database() as db:
        run_id = UUID(run["id"])
        attempt = db.scalar(select(Attempt).where(Attempt.run_id == run_id))
        accepted = next(result.json() for result in results if result.status_code == 200)
        assert str(attempt.id) == accepted["attempt_id"] and attempt.answers == accepted["answers"]
        events = list(db.scalars(select(ProgressEvent.kind).where(ProgressEvent.run_id == run_id)))
        assert events.count("test_submitted") == 1 and events.count("step_completed") == 5
