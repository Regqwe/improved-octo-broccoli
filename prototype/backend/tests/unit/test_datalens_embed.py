from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
import jwt
import pytest

from backend.datalens_embed import (
    DATALENS_SERVICE_MARK,
    DEFAULT_EMBED_BASE_URL,
    DEFAULT_EMBED_GROUP_KEY,
    MAX_TTL_SECONDS,
    MIN_TTL_SECONDS,
    build_embed_url,
    load_embed_config,
    sign_embed_token,
)


def _keypair():
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    priv_pem = private_key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    )
    pub_pem = private_key.public_key().public_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    )
    return priv_pem, pub_pem


def test_sign_embed_token_ps256_claims_and_verification(monkeypatch):
    priv_pem, pub_pem = _keypair()
    escaped = priv_pem.decode("utf-8").replace("\n", "\\n")
    monkeypatch.setenv("TOE_DATALENS_EMBED_PRIVATE_KEY", escaped)
    monkeypatch.setenv("TOE_DATALENS_GROUP_EMBED_ID", "grp-embed-1")
    monkeypatch.setenv("TOE_DATALENS_STUDENT_EMBED_ID", "stu-embed-2")
    monkeypatch.setenv("TOE_DATALENS_EMBED_TTL_SECONDS", "300")

    cfg = load_embed_config()
    assert cfg.group_allowed(DEFAULT_EMBED_GROUP_KEY)
    assert not cfg.group_allowed("0000000000000000")
    assert cfg.is_ready("group")
    assert cfg.is_ready("student")

    token, exp = sign_embed_token(
        cfg,
        embed_id=cfg.student_embed_id,
        params={"student_key": "abcdef0123456789"},
        now=1_800_000_000,
    )
    assert exp == 1_800_000_300
    decoded = jwt.decode(
        token,
        pub_pem,
        algorithms=["PS256"],
        options={"verify_exp": False, "verify_iat": False},
    )
    assert decoded == {
        "embedId": "stu-embed-2",
        "dlEmbedService": DATALENS_SERVICE_MARK,
        "iat": 1_800_000_000,
        "exp": 1_800_000_300,
        "params": {"student_key": "abcdef0123456789"},
    }

    url = build_embed_url(DEFAULT_EMBED_BASE_URL, token)
    assert url.startswith("https://datalens.ru/embeds/dash?_theme=light&_lang=ru#dl_embed_token=")
    assert url.endswith(token)


def test_load_private_key_from_file_and_ttl_clamping(monkeypatch, tmp_path):
    priv_pem, pub_pem = _keypair()
    key_path = tmp_path / "embed.pem"
    key_path.write_bytes(priv_pem)
    monkeypatch.delenv("TOE_DATALENS_EMBED_PRIVATE_KEY", raising=False)
    monkeypatch.setenv("TOE_DATALENS_EMBED_PRIVATE_KEY_FILE", str(key_path))
    monkeypatch.setenv("TOE_DATALENS_GROUP_EMBED_ID", "grp-file")
    monkeypatch.setenv("TOE_DATALENS_EMBED_GROUP_KEY", "aaa111, bbb222")
    monkeypatch.setenv("TOE_DATALENS_EMBED_TTL_SECONDS", "999999")

    cfg = load_embed_config()
    assert cfg.ttl_seconds == MAX_TTL_SECONDS
    assert cfg.group_allowed("aaa111") and cfg.group_allowed("bbb222")
    assert not cfg.group_allowed("ccc333")

    token, exp = sign_embed_token(cfg, embed_id="grp-file", now=100)
    assert exp == 100 + MAX_TTL_SECONDS
    decoded = jwt.decode(
        token,
        pub_pem,
        algorithms=["PS256"],
        options={"verify_exp": False, "verify_iat": False},
    )
    assert "params" not in decoded

    monkeypatch.setenv("TOE_DATALENS_EMBED_TTL_SECONDS", "10")
    assert load_embed_config().ttl_seconds == MIN_TTL_SECONDS


def test_sign_embed_token_requires_key_and_embed_id(monkeypatch):
    monkeypatch.delenv("TOE_DATALENS_EMBED_PRIVATE_KEY", raising=False)
    monkeypatch.delenv("TOE_DATALENS_EMBED_PRIVATE_KEY_FILE", raising=False)
    monkeypatch.delenv("TOE_DATALENS_GROUP_EMBED_ID", raising=False)
    cfg = load_embed_config()
    assert not cfg.is_ready("group")
    with pytest.raises(ValueError):
        sign_embed_token(cfg, embed_id="")
