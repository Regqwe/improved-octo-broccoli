from hashlib import sha256

from backend import course_audit
from backend.content.study import CHUNKS


def test_register_mentions_every_published_check():
    markdown = course_audit.register()
    for c in CHUNKS:
        assert f"`{c.slug}`" in markdown
        assert c.a.prompt in markdown and c.b.prompt in markdown


def test_vault_review_flags_changed_missing_and_new_sources_without_writes(tmp_path, monkeypatch):
    folder = tmp_path / "ТОЭ_справочные_материалы"
    folder.mkdir()
    (folder / "lab.pdf").write_bytes(b"pdf")
    (folder / "lab.md").write_bytes(b"md")
    monkeypatch.setattr(course_audit, "materials_root", lambda: folder)
    monkeypatch.setattr(course_audit, "SOURCES", {"lr11": {
        "code": "ЛР 11", "key": "lab.pdf", "pdf": "lab.pdf", "md": "lab.md",
        "sha256": sha256(b"pdf").hexdigest(), "md_sha256": sha256(b"md").hexdigest(),
    }})
    assert list(course_audit.changes(tmp_path)) == []
    (folder / "lab.md").write_bytes(b"updated")
    (folder / "new.md").touch()
    issues = list(course_audit.changes(tmp_path))
    assert len(issues) == 2
    assert "neutral" in issues[0] and "wattmeters" in issues[0]
    assert (folder / "lab.md").read_bytes() == b"updated" and "new.md" in issues[1]
    (folder / "lab.md").unlink()
    assert "нет файла" in next(course_audit.changes(tmp_path))
