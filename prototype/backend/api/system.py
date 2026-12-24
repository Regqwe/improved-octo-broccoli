from uuid import UUID

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse
from sqlalchemy import select

from ..infrastructure.persistence.models import GroupMembership, Material
from ..settings import materials_root
from .dependencies import CurrentUser, Db

router = APIRouter(tags=["Сервис"])


@router.get("/health")
def health(db: Db):
    db.execute(select(1))
    return {"status": "ok"}


@router.get("/config")
def config(request: Request):
    return {"demo": request.app.state.demo}


@router.get("/materials/{material_id}")
def material_file(material_id: UUID, db: Db, user: CurrentUser):
    has_group = db.scalar(select(GroupMembership.group_id).where(GroupMembership.user_id == user.id).limit(1))
    material = db.get(Material, material_id)
    if not has_group or not material or not material.storage_key or (material.teacher_only and user.role != "teacher"):
        raise HTTPException(404, "Материал недоступен.")
    root = materials_root().resolve()
    path = (root / material.storage_key).resolve()
    if not path.is_relative_to(root) or not path.is_file():
        raise HTTPException(404, "Файл материала недоступен.")
    return FileResponse(path, media_type=material.media_type)
