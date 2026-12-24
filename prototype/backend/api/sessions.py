from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field

from ..infrastructure.identity import COOKIE, SESSION_SECONDS, authenticate, new_login, revoke_login
from ..infrastructure.persistence.models import User
from .dependencies import CurrentUser, Db

router = APIRouter(prefix="/auth", tags=["Сессия"])


class Login(BaseModel):
    login: str = Field(max_length=80)
    password: str = Field(max_length=200)


def profile(user: User, request: Request) -> dict:
    return {"role": user.role, "name": user.display_name,
            "metrika_counter": request.app.state.metrika_counter if user.role == "student" else None}


@router.post("/login")
def login(body: Login, request: Request, response: Response, db: Db):
    user = authenticate(db, body.login, body.password, demo=request.app.state.demo)
    if user is None:
        raise HTTPException(401, "Проверьте логин и пароль.")
    token = new_login(db, user, request.cookies.get(COOKIE))
    db.commit()
    response.set_cookie(COOKIE, token, httponly=True, secure=request.app.state.secure_cookie, samesite="strict", max_age=SESSION_SECONDS)
    return profile(user, request)


@router.get("/me")
def me(request: Request, user: CurrentUser):
    return profile(user, request)


@router.post("/logout", status_code=204)
def logout(request: Request, response: Response, db: Db):
    revoke_login(db, request.cookies.get(COOKIE))
    db.commit()
    response.delete_cookie(COOKIE, secure=request.app.state.secure_cookie, httponly=True, samesite="strict")
