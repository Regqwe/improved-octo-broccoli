from uuid import UUID, uuid4

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
import jwt

from backend.datalens_embed import DATALENS_SERVICE_MARK
from backend.infrastructure.persistence.analytics_queries import public_key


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


def _group_id(client):
    return client.get("/api/student/home").json()["groups"][0]["id"]


def _extract_token(embed_url: str) -> str:
    prefix = "#dl_embed_token="
    assert prefix in embed_url
    return embed_url.split(prefix, 1)[1]


def test_datalens_embed_requires_auth(app):
    from fastapi.testclient import TestClient

    anon = TestClient(app)
    gid = str(uuid4())
    for suffix in ("status", "embed/group", "embed/me", f"embed/students/{uuid4()}"):
        assert anon.get(f"/api/analytics/{gid}/datalens/{suffix}").status_code == 401


def test_datalens_embed_role_isolation_and_signed_claims(login, monkeypatch):
    student = login("student01")
    teacher = login("teacher")
    group_id = _group_id(student)
    group_key = public_key(UUID(group_id))
    roster = teacher.get(f"/api/analytics/{group_id}/students").json()
    alice = roster[0]
    bob = roster[1]
    assert alice["student_key"] != bob["student_key"]

    priv_pem, pub_pem = _keypair()
    monkeypatch.setenv("TOE_DATALENS_EMBED_PRIVATE_KEY", priv_pem.decode("utf-8"))
    monkeypatch.setenv("TOE_DATALENS_EMBED_GROUP_KEY", group_key)
    monkeypatch.setenv("TOE_DATALENS_GROUP_EMBED_ID", "embed-group-id")
    monkeypatch.setenv("TOE_DATALENS_STUDENT_EMBED_ID", "embed-student-id")
    monkeypatch.setenv("TOE_DATALENS_EMBED_TTL_SECONDS", "600")

    # Status differs by role: student never sees group_embed_ready.
    st_status = student.get(f"/api/analytics/{group_id}/datalens/status").json()
    assert st_status["group_connected"] is True
    assert st_status["group_embed_ready"] is False
    assert st_status["student_embed_ready"] is True

    tr_status = teacher.get(f"/api/analytics/{group_id}/datalens/status").json()
    assert tr_status["group_connected"] is True
    assert tr_status["group_embed_ready"] is True
    assert tr_status["student_embed_ready"] is True

    # Student cannot access group embed or another student's embed.
    assert student.get(f"/api/analytics/{group_id}/datalens/embed/group").status_code == 403
    assert student.get(f"/api/analytics/{group_id}/datalens/embed/students/{bob['id']}").status_code == 403

    # Student /embed/me binds strictly to session student_key.
    me_resp = student.get(f"/api/analytics/{group_id}/datalens/embed/me")
    assert me_resp.status_code == 200, me_resp.text
    me_data = me_resp.json()
    assert me_data["student_key"] == alice["student_key"]
    me_claims = jwt.decode(_extract_token(me_data["embed_url"]), pub_pem, algorithms=["PS256"])
    assert me_claims["embedId"] == "embed-student-id"
    assert me_claims["dlEmbedService"] == DATALENS_SERVICE_MARK
    assert me_claims["params"] == {"student_key": alice["student_key"]}

    # Teacher /embed/group has no student_key.
    grp_resp = teacher.get(f"/api/analytics/{group_id}/datalens/embed/group")
    assert grp_resp.status_code == 200, grp_resp.text
    grp_data = grp_resp.json()
    grp_claims = jwt.decode(_extract_token(grp_data["embed_url"]), pub_pem, algorithms=["PS256"])
    assert grp_claims["embedId"] == "embed-group-id"
    assert "params" not in grp_claims

    # Teacher can embed a specific student; unknown student returns 404.
    stu_resp = teacher.get(f"/api/analytics/{group_id}/datalens/embed/students/{bob['id']}")
    assert stu_resp.status_code == 200, stu_resp.text
    stu_data = stu_resp.json()
    stu_claims = jwt.decode(_extract_token(stu_data["embed_url"]), pub_pem, algorithms=["PS256"])
    assert stu_claims["embedId"] == "embed-student-id"
    assert stu_claims["params"] == {"student_key": bob["student_key"]}
    assert teacher.get(f"/api/analytics/{group_id}/datalens/embed/students/{uuid4()}").status_code == 404


def test_datalens_embed_unconnected_group_and_unconfigured_env(login, monkeypatch):
    student = login("student01")
    teacher = login("teacher")
    group_id = _group_id(student)
    group_key = public_key(UUID(group_id))

    priv_pem, _ = _keypair()
    monkeypatch.setenv("TOE_DATALENS_EMBED_PRIVATE_KEY", priv_pem.decode("utf-8"))
    monkeypatch.setenv("TOE_DATALENS_GROUP_EMBED_ID", "embed-group-id")
    monkeypatch.setenv("TOE_DATALENS_STUDENT_EMBED_ID", "embed-student-id")
    monkeypatch.setenv("TOE_DATALENS_EMBED_GROUP_KEY", "0000000000000000")

    status = teacher.get(f"/api/analytics/{group_id}/datalens/status").json()
    assert status["group_connected"] is False
    assert status["group_embed_ready"] is False
    assert status["student_embed_ready"] is False
    assert teacher.get(f"/api/analytics/{group_id}/datalens/embed/group").status_code == 404
    assert student.get(f"/api/analytics/{group_id}/datalens/embed/me").status_code == 404

    # Connected group but missing private key & embed IDs -> 503.
    monkeypatch.setenv("TOE_DATALENS_EMBED_GROUP_KEY", group_key)
    monkeypatch.delenv("TOE_DATALENS_EMBED_PRIVATE_KEY", raising=False)
    monkeypatch.delenv("TOE_DATALENS_EMBED_PRIVATE_KEY_FILE", raising=False)
    monkeypatch.delenv("TOE_DATALENS_GROUP_EMBED_ID", raising=False)
    monkeypatch.delenv("TOE_DATALENS_STUDENT_EMBED_ID", raising=False)

    status = teacher.get(f"/api/analytics/{group_id}/datalens/status").json()
    assert status["group_connected"] is True
    assert status["group_embed_ready"] is False
    assert status["student_embed_ready"] is False
    assert status["configured"] is False
    assert teacher.get(f"/api/analytics/{group_id}/datalens/embed/group").status_code == 503
    assert student.get(f"/api/analytics/{group_id}/datalens/embed/me").status_code == 503
