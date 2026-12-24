"""User-scoped reports. External datasets contain group-specific pseudonyms, never names or answers."""
import csv
from datetime import UTC, datetime
from io import StringIO
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Response

from ..datalens_embed import build_embed_url, load_embed_config, sign_embed_token
from ..infrastructure.persistence.analytics_queries import PUBLIC, card, members, public_key, roster, rows
from ..infrastructure.persistence.catalog_queries import groups_for
from .dependencies import CurrentUser, Db, Student, Teacher, require_membership

router = APIRouter(prefix="/analytics", tags=["Результаты студентов"])


@router.get("/students")
def all_group_students(db: Db, user: Teacher, group_id: UUID | None = None):
    teacher_groups = groups_for(db, user)
    if group_id is not None:
        target = [g for g in teacher_groups if g.id == group_id]
        if not target:
            raise HTTPException(404, "Группа недоступна.")
        teacher_groups = target
    merged = []
    for g in teacher_groups:
        for row in roster(db, g.id):
            merged.append({**row, "group_id": g.id, "group_code": g.code})
    merged.sort(key=lambda r: (r["group_code"], r["number"] is None, r["number"] or 0, r["name"]))
    return merged


@router.get("/{group_id}/me")
def my_results(group_id: UUID, db: Db, user: Student):
    require_membership(db, group_id, user.id)
    return card(db, group_id, members(db, group_id, user.id)[0])


@router.get("/{group_id}/students")
def students(group_id: UUID, db: Db, user: Teacher):
    require_membership(db, group_id, user.id)
    return roster(db, group_id)


@router.get("/{group_id}/students/{student_id}")
def student_results(group_id: UUID, student_id: UUID, db: Db, user: Teacher):
    require_membership(db, group_id, user.id)
    found = members(db, group_id, student_id)
    if not found:
        raise HTTPException(404, "Студент не найден в группе.")
    return card(db, group_id, found[0])


def csv_cell(value):
    if isinstance(value, datetime):
        return value.astimezone(UTC).isoformat(timespec="milliseconds")
    if isinstance(value, str) and value.lstrip().startswith(("=", "@", "-", "+")):
        return "'" + value
    return value


@router.get("/{group_id}/datalens/{dataset}.csv")
def export(group_id: UUID, dataset: Literal["attempts", "steps", "reviews"], db: Db, user: Teacher):
    require_membership(db, group_id, user.id)
    group_key = public_key(group_id)
    content = StringIO(newline="")
    writer = csv.writer(content, delimiter=";")
    writer.writerow(["group_key", "student_key", *PUBLIC[dataset]])
    for row in rows(db, dataset, group_id):
        writer.writerow([group_key, public_key(group_id, row["student_id"]),
                         *(csv_cell(row[k]) for k in PUBLIC[dataset])])
    return Response("\ufeff" + content.getvalue(), media_type="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="toe-{dataset}-{group_key}.csv"'})


def _issue_embed(group_id: UUID, scope: Literal["group", "student"], *, student_id: UUID | None = None):
    group_key = public_key(group_id)
    cfg = load_embed_config()
    if not cfg.group_allowed(group_key):
        raise HTTPException(404, "Витрина DataLens не подключена для этой группы.")
    if not cfg.is_ready(scope):
        raise HTTPException(503, "Приватное встраивание DataLens не настроено на сервере.")
    embed_id = cfg.embed_id_for(scope)
    params: dict[str, str] | None = None
    student_key: str | None = None
    if scope == "student":
        if student_id is None:
            raise HTTPException(400, "Не указан студент для встраивания.")
        student_key = public_key(group_id, student_id)
        params = {"student_key": student_key}
    try:
        token, expires_at = sign_embed_token(cfg, embed_id=embed_id, params=params)
    except Exception as exc:
        raise HTTPException(503, "Ошибка подписи токена DataLens: проверьте приватный ключ на сервере.") from exc
    payload = {
        "embed_url": build_embed_url(cfg.base_url, token),
        "expires_at": expires_at,
        "ttl_seconds": cfg.ttl_seconds,
        "group_key": group_key,
        "scope": scope,
    }
    if student_key is not None:
        payload["student_key"] = student_key
    return payload


@router.get("/{group_id}/datalens/status")
def datalens_status(group_id: UUID, db: Db, user: CurrentUser):
    require_membership(db, group_id, user.id)
    group_key = public_key(group_id)
    cfg = load_embed_config()
    connected = cfg.group_allowed(group_key)
    return {
        "group_key": group_key,
        "group_connected": connected,
        "group_embed_ready": connected and user.role == "teacher" and cfg.is_ready("group"),
        "student_embed_ready": connected and cfg.is_ready("student"),
        "configured": bool(cfg.private_key) and bool(cfg.group_embed_id or cfg.student_embed_id),
    }


@router.get("/{group_id}/datalens/embed/group")
def datalens_group_embed(group_id: UUID, db: Db, user: Teacher):
    require_membership(db, group_id, user.id)
    return _issue_embed(group_id, "group")


@router.get("/{group_id}/datalens/embed/me")
def datalens_my_embed(group_id: UUID, db: Db, user: Student):
    require_membership(db, group_id, user.id)
    return _issue_embed(group_id, "student", student_id=user.id)


@router.get("/{group_id}/datalens/embed/students/{student_id}")
def datalens_student_embed(group_id: UUID, student_id: UUID, db: Db, user: Teacher):
    require_membership(db, group_id, user.id)
    if not members(db, group_id, student_id):
        raise HTTPException(404, "Студент не найден в группе.")
    return _issue_embed(group_id, "student", student_id=student_id)
