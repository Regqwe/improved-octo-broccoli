"""Run the compiled frontend and an isolated demo database on this computer only."""
import argparse
import os
from pathlib import Path
from tempfile import TemporaryDirectory

from alembic import command
from alembic.config import Config
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware
import uvicorn

from .infrastructure.persistence.database import create_database
from .main import create_app
from .seed import seed

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "frontend" / "dist"


def preview(database: Path, *, examples: bool = False):
    if examples and database.exists():
        raise ValueError("Для примеров нужна новая временная база.")
    # Never migrate or seed an inherited DATABASE_URL or use production credentials here.
    database.parent.mkdir(exist_ok=True, parents=True)
    os.environ.update(DATABASE_URL=f"sqlite:///{database.as_posix()}", TOE_DEMO="1", TOE_COOKIE_SECURE="0",
                      TOE_METRIKA_COUNTER_ID="", TOE_MATERIALS_DIR=str(ROOT / "materials"))
    command.upgrade(Config(ROOT / "backend" / "alembic.ini"), "head")
    engine, sessions = create_database()
    try:
        with sessions.begin() as db:
            group = seed(db, demo=True)
            if examples:
                from .preview_examples import examples as add_examples
                add_examples(db, group.id)
    finally:
        engine.dispose()

    app = create_app()
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])
    app.mount("/assets", StaticFiles(directory=DIST / "assets"))

    @app.get("/", include_in_schema=False)
    @app.get("/teacher/{page:path}", include_in_schema=False)
    @app.get("/student/{page:path}", include_in_schema=False)
    def frontend():
        if examples:
            html = (DIST / "index.html").read_text("utf-8")
            banner = ('<div style="font:14px/1.4 Segoe UI,sans-serif;text-align:center;padding:8px;'
                      'background:#ffefcf;color:#664208">Учебный пример · Вымышленные результаты · '
                      'Изменения действуют до перезапуска</div>')
            return HTMLResponse(html.replace("<body>", "<body>" + banner))
        return FileResponse(DIST / "index.html")

    return app


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Локальный предпросмотр ТОЭ")
    parser.add_argument("--examples", action="store_true", help="Временная база с учебными примерами")
    parser.add_argument("--port", type=int, default=None, help="Порт локального сервера")
    args = parser.parse_args()
    if args.examples:
        with TemporaryDirectory(prefix="toe-examples-") as directory:
            app = preview(Path(directory) / "examples.sqlite3", examples=True)
            uvicorn.run(app, host="127.0.0.1", port=args.port or 8766, access_log=False, proxy_headers=False)
    else:
        uvicorn.run(preview(ROOT / "private" / "preview.sqlite3"), host="127.0.0.1", port=args.port or 8765,
                    access_log=False, proxy_headers=False)
