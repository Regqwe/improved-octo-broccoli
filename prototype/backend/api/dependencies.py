from typing import Annotated
from uuid import UUID

from fastapi import Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..infrastructure.identity import COOKIE, login_user
from ..infrastructure.persistence.models import GroupMembership, User


def get_db(request: Request):
    with request.app.state.sessions() as db:
        yield db


Db = Annotated[Session, Depends(get_db)]


def current_user(request: Request, db: Db) -> User:
    token = request.cookies.get(COOKIE)
    if not token:
        raise HTTPException(401, "Войдите в кабинет.")
    user = login_user(db, token)
    if user is None:
        raise HTTPException(401, "Срок входа истёк. Войдите снова.")
    return user


CurrentUser = Annotated[User, Depends(current_user)]


def require_membership(db: Db, group_id: UUID, user_id: UUID, *, lock: bool = False):
    query = select(GroupMembership).where(GroupMembership.group_id == group_id, GroupMembership.user_id == user_id)
    if db.scalar(query.with_for_update() if lock else query) is None:
        raise HTTPException(404, "Группа недоступна.")


def teacher(user: CurrentUser) -> User:
    if user.role != "teacher":
        raise HTTPException(403, "Раздел доступен преподавателю.")
    return user


def student(user: CurrentUser) -> User:
    if user.role != "student":
        raise HTTPException(403, "Раздел доступен ученику.")
    return user


Teacher = Annotated[User, Depends(teacher)]
Student = Annotated[User, Depends(student)]
