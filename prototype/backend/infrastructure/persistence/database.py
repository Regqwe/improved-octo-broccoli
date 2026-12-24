import os

from sqlalchemy import URL, create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker


def database_url() -> URL | str:
    explicit_url = os.getenv("DATABASE_URL")
    if explicit_url:
        return explicit_url
    return URL.create(
        "postgresql+psycopg",
        username=os.getenv("POSTGRES_USER", "toe"),
        password=os.getenv("POSTGRES_PASSWORD", "toe-local-only"),
        host=os.getenv("POSTGRES_HOST", "localhost"),
        port=int(os.getenv("POSTGRES_PORT", "5432")),
        database=os.getenv("POSTGRES_DB", "toe"),
    )


def create_database() -> tuple[Engine, sessionmaker[Session]]:
    engine = create_engine(database_url(), pool_pre_ping=True)
    if engine.dialect.name == "sqlite":
        event.listen(engine, "connect", enable_foreign_keys)
    return engine, sessionmaker(engine, expire_on_commit=False)


def enable_foreign_keys(connection, _record) -> None:
    connection.execute("PRAGMA foreign_keys=ON")
