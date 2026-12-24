"""Yandex DataLens private embedding (JWT PS256) helpers. No database changes."""
from dataclasses import dataclass
import os
from pathlib import Path
import time
from typing import Literal
from urllib.parse import urlencode

import jwt

DATALENS_SERVICE_MARK = "YC_DATALENS_EMBEDDING_SERVICE_MARK"
DEFAULT_EMBED_BASE_URL = "https://datalens.ru/embeds/dash"
DEFAULT_EMBED_GROUP_KEY = "1111111111111111"
MIN_TTL_SECONDS = 60
MAX_TTL_SECONDS = 36000
DEFAULT_TTL_SECONDS = 600


@dataclass(frozen=True)
class DataLensEmbedConfig:
    private_key: bytes | None
    group_embed_id: str
    student_embed_id: str
    allowed_group_keys: frozenset[str]
    base_url: str = DEFAULT_EMBED_BASE_URL
    ttl_seconds: int = DEFAULT_TTL_SECONDS

    def group_allowed(self, group_key: str) -> bool:
        return "*" in self.allowed_group_keys or group_key in self.allowed_group_keys

    def embed_id_for(self, scope: Literal["group", "student"]) -> str:
        return self.group_embed_id if scope == "group" else self.student_embed_id

    def is_ready(self, scope: Literal["group", "student"]) -> bool:
        return bool(self.private_key) and bool(self.embed_id_for(scope))


def _load_private_key() -> bytes | None:
    raw = os.getenv("TOE_DATALENS_EMBED_PRIVATE_KEY", "").strip()
    if raw:
        return raw.replace("\\n", "\n").encode("utf-8")
    key_file = os.getenv("TOE_DATALENS_EMBED_PRIVATE_KEY_FILE", "").strip()
    if key_file:
        path = Path(key_file)
        if path.is_file():
            content = path.read_bytes().strip()
            return content or None
    return None


def _parse_ttl() -> int:
    raw = os.getenv("TOE_DATALENS_EMBED_TTL_SECONDS", "").strip()
    if not raw:
        return DEFAULT_TTL_SECONDS
    try:
        value = int(raw)
    except ValueError:
        return DEFAULT_TTL_SECONDS
    return max(MIN_TTL_SECONDS, min(MAX_TTL_SECONDS, value))


def _parse_group_keys() -> frozenset[str]:
    raw = os.getenv("TOE_DATALENS_EMBED_GROUP_KEY", DEFAULT_EMBED_GROUP_KEY).strip()
    if not raw:
        return frozenset({DEFAULT_EMBED_GROUP_KEY})
    keys = frozenset(part.strip() for part in raw.split(",") if part.strip())
    return keys or frozenset({DEFAULT_EMBED_GROUP_KEY})


def load_embed_config() -> DataLensEmbedConfig:
    base_url = os.getenv("TOE_DATALENS_EMBED_BASE_URL", DEFAULT_EMBED_BASE_URL).strip().rstrip("/")
    return DataLensEmbedConfig(
        private_key=_load_private_key(),
        group_embed_id=os.getenv("TOE_DATALENS_GROUP_EMBED_ID", "").strip(),
        student_embed_id=os.getenv("TOE_DATALENS_STUDENT_EMBED_ID", "").strip(),
        allowed_group_keys=_parse_group_keys(),
        base_url=base_url or DEFAULT_EMBED_BASE_URL,
        ttl_seconds=_parse_ttl(),
    )


def sign_embed_token(
    config: DataLensEmbedConfig,
    *,
    embed_id: str,
    params: dict[str, str] | None = None,
    now: int | None = None,
) -> tuple[str, int]:
    if not config.private_key or not embed_id:
        raise ValueError("DataLens embedding private key and embedId are required.")
    issued_at = int(time.time()) if now is None else int(now)
    expires_at = issued_at + config.ttl_seconds
    payload: dict[str, object] = {
        "embedId": embed_id,
        "dlEmbedService": DATALENS_SERVICE_MARK,
        "iat": issued_at,
        "exp": expires_at,
    }
    if params:
        payload["params"] = dict(params)
    token = jwt.encode(payload, config.private_key, algorithm="PS256")
    return token, expires_at


def build_embed_url(
    base_url: str,
    token: str,
    *,
    theme: str = "light",
    lang: str = "ru",
    no_tabs: bool = False,
) -> str:
    query_params = {"_theme": theme, "_lang": lang}
    if no_tabs:
        query_params["_no_tabs"] = "1"
    return f"{base_url.rstrip('/')}?{urlencode(query_params)}#dl_embed_token={token}"
