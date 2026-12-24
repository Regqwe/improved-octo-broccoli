from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import secrets
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from ..settings import DEMO_PASSWORD
from .persistence.models import LoginSession, User

COOKIE = "toe_session"
SESSION_SECONDS = 12 * 60 * 60


def password_digest(password: str, salt: str) -> str:
    return hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=16384, r=8, p=2).hex()


def password_hash(password: str) -> str:
    salt = secrets.token_hex(16)
    return f"{salt}:{password_digest(password, salt)}"


def verify_password(password: str, stored: str | None) -> bool:
    salt, expected = stored.split(":", 1) if stored else ("0" * 32, "0" * 128)
    return hmac.compare_digest(password_digest(password, salt), expected) and stored is not None


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def authenticate(db: Session, login: str, password: str, *, demo: bool) -> User | None:
    user = db.scalar(select(User).where(User.login == login.strip().lower()))
    if not verify_password(password, user.password_hash if user else None) or (not demo and password == DEMO_PASSWORD):
        return None
    return user


def new_login(db: Session, user: User, old_token: str | None) -> str:
    db.execute(delete(LoginSession).where(LoginSession.expires_at <= func.now()))
    revoke_login(db, old_token)
    token = secrets.token_urlsafe(32)
    db.add(LoginSession(token_hash=token_hash(token), user_id=user.id, expires_at=datetime.now(timezone.utc) + timedelta(seconds=SESSION_SECONDS)))
    return token


def login_user(db: Session, token: str) -> User | None:
    return db.scalar(select(User).join(LoginSession).where(LoginSession.token_hash == token_hash(token), LoginSession.expires_at > func.now()))


def revoke_login(db: Session, token: str | None) -> None:
    if token:
        db.execute(delete(LoginSession).where(LoginSession.token_hash == token_hash(token)))
