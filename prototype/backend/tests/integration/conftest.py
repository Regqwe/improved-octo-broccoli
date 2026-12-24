from pathlib import Path
from uuid import uuid4
import os

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine, make_url, text

from backend.infrastructure.persistence.database import create_database, database_url
from backend.main import create_app
from backend.seed import seed
from backend.settings import DEMO_PASSWORD, enabled

POSTGRES = enabled("TOE_TEST_POSTGRES") or bool(os.getenv("TOE_TEST_POSTGRES_URL"))


@pytest.fixture(scope="module")
def database(tmp_path_factory):
    admin = None
    schema = f"practicum_test_{uuid4().hex}"
    if POSTGRES:
        target = make_url(os.getenv("TOE_TEST_POSTGRES_URL") or database_url())
        admin = create_engine(target)
        with admin.begin() as connection:
            connection.execute(text(f"CREATE SCHEMA {schema}"))
        url = target.update_query_dict({"options": f"-c search_path={schema}"}).render_as_string(hide_password=False)
    else:
        url = f"sqlite:///{tmp_path_factory.mktemp('practicum') / 'tests.sqlite3'}"
    with pytest.MonkeyPatch.context() as env:
        env.setenv("DATABASE_URL", url)
        env.setenv("TOE_DEMO", "1")
        env.setenv("TOE_COOKIE_SECURE", "0")
        env.delenv("TOE_METRIKA_COUNTER_ID", raising=False)
        engine, sessions = create_database()
        try:
            command.upgrade(Config(Path(__file__).resolve().parents[2] / "alembic.ini"), "head")
            for _ in range(2):
                with sessions.begin() as db:
                    seed(db, demo=True)
            yield sessions
        finally:
            engine.dispose()
            if admin:
                with admin.begin() as connection:
                    connection.execute(text(f"DROP SCHEMA {schema} CASCADE"))
                admin.dispose()


@pytest.fixture
def app(database):
    application = create_app()
    with TestClient(application):
        yield application


@pytest.fixture
def login(app):
    clients = []

    def sign_in(username):
        client = TestClient(app)
        clients.append(client)
        response = client.post("/api/auth/login", json={"login": username, "password": DEMO_PASSWORD})
        assert response.status_code == 200, response.text
        return client

    yield sign_in
    for client in clients:
        client.close()


@pytest.fixture
def start_work():
    def start(client):
        assignments = client.get("/api/student/home").json()["groups"][0]["assignments"]
        assignment = next(a for a in assignments if "Звезда" in a["title"])["id"]
        response = client.post(f"/api/student/assignments/{assignment}/start")
        assert response.status_code == 200, response.text
        return response.json()
    return start
