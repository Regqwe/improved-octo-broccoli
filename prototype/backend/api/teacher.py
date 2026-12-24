from uuid import UUID

from fastapi import APIRouter, HTTPException

from ..infrastructure.persistence.catalog_queries import course, groups_for
from ..infrastructure.persistence.report_queries import group_report, run_report
from .dependencies import Db, Teacher

router = APIRouter(prefix="/teacher", tags=["Преподаватель"])


@router.get("/home")
def teacher_home(db: Db, user: Teacher):
    groups = groups_for(db, user)
    return {"groups": [{"id": group.id, "code": group.code} for group in groups],
            **(course(db, teacher_view=True) if groups else {"lectures": [], "practices": []})}


@router.get("/groups/{group_id}")
def teacher_group(group_id: UUID, db: Db, user: Teacher):
    report = group_report(db, group_id, user.id)
    if report is None:
        raise HTTPException(404, "Группа или работа недоступна.")
    return report


@router.get("/runs/{run_id}")
def teacher_run(run_id: UUID, db: Db, user: Teacher):
    report = run_report(db, run_id, user.id)
    if report is None:
        raise HTTPException(404, "Прохождение не найдено.")
    return report
