"""Upload, list, download, and delete lab attachments (Multisim circuit files & reports) per TestRun."""
from datetime import UTC, datetime
import json
from pathlib import Path
import re
from typing import Literal
from urllib.parse import unquote
from uuid import UUID

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse

from ..infrastructure.persistence.models import GroupMembership, TestRun
from ..settings import materials_root
from .dependencies import CurrentUser, Db

router = APIRouter(prefix="/runs", tags=["Файлы работ"])

FileKind = Literal["multisim", "report"]
MAX_FILE_BYTES = 25 * 1024 * 1024
ALLOWED_EXT: dict[str, set[str]] = {
    "multisim": {".ms14", ".ms13", ".ms12", ".ms11", ".ms10", ".ms9", ".ewb", ".cir", ".net", ".zip", ".rar", ".7z"},
    "report": {".pdf", ".doc", ".docx", ".odt", ".rtf", ".zip", ".png", ".jpg", ".jpeg"},
}


def _authorize_run(db: Db, run_id: UUID, user: CurrentUser) -> TestRun:
    run = db.get(TestRun, run_id)
    if run is None:
        raise HTTPException(404, "Работа не найдена.")
    if user.role == "student":
        if run.student_id != user.id:
            raise HTTPException(404, "Работа не найдена.")
        return run
    membership = db.get(GroupMembership, (run.group_id, user.id))
    if membership is None:
        raise HTTPException(404, "Работа не найдена.")
    return run


def _run_dir(run_id: UUID) -> Path:
    return (materials_root() / "run_files" / str(run_id)).resolve()


def _meta_path(run_id: UUID) -> Path:
    return _run_dir(run_id) / "meta.json"


def _read_meta(run_id: UUID) -> dict:
    path = _meta_path(run_id)
    if not path.is_file():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _write_meta(run_id: UUID, meta: dict) -> None:
    d = _run_dir(run_id)
    d.mkdir(parents=True, exist_ok=True)
    _meta_path(run_id).write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")


def _safe_filename(raw: str, kind: FileKind) -> str:
    decoded = unquote(raw or "").strip()
    name = Path(decoded.replace("\\", "/")).name
    name = re.sub(r"[^\w.\- ()а-яА-ЯёЁ]", "_", name).strip(" ._")
    if not name:
        name = "circuit.ms14" if kind == "multisim" else "report.pdf"
    return name[:120]


def _public_entry(run_id: UUID, kind: FileKind, entry: dict | None) -> dict | None:
    if not entry:
        return None
    stored = entry.get("stored")
    if not stored or not (_run_dir(run_id) / stored).is_file():
        return None
    return {
        "kind": kind,
        "filename": entry.get("filename", stored),
        "size": entry.get("size", 0),
        "content_type": entry.get("content_type", "application/octet-stream"),
        "uploaded_at": entry.get("uploaded_at"),
        "uploaded_by_role": entry.get("uploaded_by_role"),
        "url": f"/api/runs/{run_id}/files/{kind}",
    }


@router.get("/{run_id}/files")
def list_run_files(run_id: UUID, db: Db, user: CurrentUser):
    _authorize_run(db, run_id, user)
    meta = _read_meta(run_id)
    return {
        "multisim": _public_entry(run_id, "multisim", meta.get("multisim")),
        "report": _public_entry(run_id, "report", meta.get("report")),
    }


@router.post("/{run_id}/files/{kind}")
async def upload_run_file(run_id: UUID, kind: FileKind, request: Request, db: Db, user: CurrentUser):
    _authorize_run(db, run_id, user)
    raw_name = request.headers.get("x-filename") or request.query_params.get("filename") or ""
    filename = _safe_filename(raw_name, kind)
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_EXT[kind]:
        allowed = ", ".join(sorted(ALLOWED_EXT[kind]))
        raise HTTPException(422, f"Недопустимый формат файла ({ext or 'без расширения'}). Разрешены: {allowed}")
    data = await request.body()
    if not data:
        raise HTTPException(422, "Файл пустой.")
    if len(data) > MAX_FILE_BYTES:
        raise HTTPException(413, "Размер файла не должен превышать 25 МБ.")

    meta = _read_meta(run_id)
    old = meta.get(kind)
    d = _run_dir(run_id)
    d.mkdir(parents=True, exist_ok=True)
    if old and old.get("stored"):
        old_path = (d / old["stored"]).resolve()
        if old_path.parent == d and old_path.is_file():
            old_path.unlink(missing_ok=True)

    stored_name = f"{kind}{ext}"
    target = (d / stored_name).resolve()
    if target.parent != d:
        raise HTTPException(400, "Недопустимое имя файла.")
    target.write_bytes(data)

    content_type = request.headers.get("content-type", "").split(";")[0].strip().lower()
    if ext == ".pdf":
        content_type = "application/pdf"
    elif not content_type:
        content_type = "application/octet-stream"

    meta[kind] = {
        "stored": stored_name,
        "filename": filename,
        "size": len(data),
        "content_type": content_type,
        "uploaded_at": datetime.now(UTC).isoformat(),
        "uploaded_by_role": user.role,
    }
    _write_meta(run_id, meta)
    return {
        "multisim": _public_entry(run_id, "multisim", meta.get("multisim")),
        "report": _public_entry(run_id, "report", meta.get("report")),
    }


@router.get("/{run_id}/files/{kind}")
def download_run_file(run_id: UUID, kind: FileKind, db: Db, user: CurrentUser):
    _authorize_run(db, run_id, user)
    meta = _read_meta(run_id)
    entry = meta.get(kind)
    if not entry or not entry.get("stored"):
        raise HTTPException(404, "Файл не прикреплён.")
    d = _run_dir(run_id)
    path = (d / entry["stored"]).resolve()
    if path.parent != d or not path.is_file():
        raise HTTPException(404, "Файл не найден.")
    is_pdf = path.suffix.lower() == ".pdf"
    return FileResponse(
        path,
        media_type=entry.get("content_type") or ("application/pdf" if is_pdf else "application/octet-stream"),
        filename=entry.get("filename") or path.name,
        content_disposition_type="inline" if is_pdf else "attachment",
        headers={"Cache-Control": "private, no-store"},
    )


@router.delete("/{run_id}/files/{kind}", status_code=204)
def delete_run_file(run_id: UUID, kind: FileKind, db: Db, user: CurrentUser):
    _authorize_run(db, run_id, user)
    meta = _read_meta(run_id)
    entry = meta.pop(kind, None)
    if entry and entry.get("stored"):
        d = _run_dir(run_id)
        path = (d / entry["stored"]).resolve()
        if path.parent == d and path.is_file():
            path.unlink(missing_ok=True)
    _write_meta(run_id, meta)
