import argparse
import csv
from hashlib import sha256
import os
from pathlib import Path
import secrets

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from libs.assessment.generators.practices import GENERATOR_VERSION as PRACTICE_GEN_VERSION, PRACTICE_GENERATORS
from libs.assessment.generators.star import GENERATOR_VERSION, variants
from libs.assessment.star_diagnostics import diagnose

from .content.lessons import DEMO_LESSONS
from .content.practices import ADDITIONAL_PRACTICES
from .content.study import CHUNKS, LEVELS, SOURCES
from .content.three_phase import GROUP_CODE, LAB_ORIGIN, LAB_SECTIONS, LECTURE_BLOCKS, LECTURE_ORIGIN, STAR_ORIGIN, STAR_TEST
from .infrastructure.identity import password_hash, verify_password
from .infrastructure.persistence.database import create_database
from .infrastructure.persistence.models import (
    ActiveTopic, Assignment, Attempt, CourseDocument, CourseLevel, GroupMembership, Lecture, LectureBlock,
    Lesson, Material, Practice, PracticeMaterial, RunDiagnostic, Subject, TeachingGroup, TestRun, TestVersion,
    Topic, User, Variant,
)
from .settings import DEMO_PASSWORD, enabled, materials_root


def ensure(db: Session, model, keys: dict, **values):
    record = db.scalar(select(model).filter_by(**keys))
    if record is None:
        record = model(**keys, **values)
        db.add(record)
        db.flush()
    return record


def seed_study(db: Session, subject: Subject) -> None:
    if db.scalar(select(CourseLevel.id).where(CourseLevel.subject_id == subject.id).limit(1)) is None:
        for position, level in enumerate(LEVELS, 1):
            db.add(CourseLevel(subject_id=subject.id, id=level.id, position=position,
                               title=level.title, short=level.short, requires=list(level.requires), note=level.note))

    has_active = db.scalar(select(ActiveTopic.slug).where(ActiveTopic.subject_id == subject.id).limit(1)) is not None
    next_pos = (db.scalar(select(func.max(ActiveTopic.position)).where(ActiveTopic.subject_id == subject.id)) or 0) + 1
    topics = {}
    for position, chunk in enumerate(CHUNKS, 1):
        content = chunk.content()
        if has_active:
            active = db.get(ActiveTopic, (subject.id, chunk.slug))
            existing = db.scalar(select(Topic).where(Topic.subject_id == subject.id, Topic.slug == chunk.slug).limit(1))
            if existing is None:
                topic = Topic(subject_id=subject.id, slug=chunk.slug, revision=chunk.revision,
                              title=chunk.title, summary=chunk.summary, study=content)
                db.add(topic)
                db.flush()
                db.add(ActiveTopic(subject_id=subject.id, slug=chunk.slug, revision=chunk.revision, position=next_pos))
                next_pos += 1
                topics[chunk.slug] = topic
            elif active is not None and active.revision < chunk.revision and db.scalar(
                select(Topic.id).where(Topic.subject_id == subject.id, Topic.slug == chunk.slug, Topic.revision == chunk.revision)
            ) is None:
                topic = Topic(subject_id=subject.id, slug=chunk.slug, revision=chunk.revision,
                              title=chunk.title, summary=chunk.summary, study=content)
                db.add(topic)
                db.flush()
                active.revision = chunk.revision
                topics[chunk.slug] = topic
            else:
                topics[chunk.slug] = existing
        else:
            topic = ensure(db, Topic, {"subject_id": subject.id, "slug": chunk.slug, "revision": chunk.revision},
                           title=chunk.title, summary=chunk.summary, study=content)
            if (topic.title, topic.summary, topic.study) != (chunk.title, chunk.summary, content):
                raise ValueError(f"Опубликованный блок {chunk.slug} изменён. Создайте новую редакцию.")
            db.add(ActiveTopic(subject_id=subject.id, slug=chunk.slug, revision=chunk.revision, position=position))
            topics[chunk.slug] = topic

    for position, (key, source) in enumerate(SOURCES.items(), 1):
        if db.get(CourseDocument, (subject.id, key)) is not None:
            continue
        digest = sha256((materials_root() / source["key"]).read_bytes()).hexdigest()
        if digest != source["sha256"]:
            raise ValueError(f"Контрольная сумма {source['code']} не совпадает с каталогом.")
        # The worked star example has the same access policy as the original star-method.
        material = ensure(db, Material, {"subject_id": subject.id, "slug": source["slug"], "revision": 1},
                          title=source["title"], origin_url=f"urn:sha256:{digest}",
                          storage_key=source["key"], source_locator=f"{source['code']} · {source['pages']} стр.",
                          sha256=digest, media_type="application/pdf", teacher_only=key == "py")
        if (material.sha256, material.storage_key, material.teacher_only) != (digest, source["key"], key == "py"):
            raise ValueError(f"Изменилась версия или область доступа к {source['code']}.")
        db.add(CourseDocument(subject_id=subject.id, key=key, position=position, code=source["code"],
                              kind=source["kind"], slug=source["slug"], pages=source["pages"], archived=False))
        if key in {"l5b", "lr11"}:
            continue  # Already published with the original lecture, lab and assigned test.
        linked = sorted((c for c in CHUNKS if key in c.pages), key=lambda c: c.pages[key])
        keys = {"subject_id": subject.id, "slug": source["slug"], "revision": 1}
        summary = " · ".join(c.title for c in linked)
        if source["kind"] == "lecture":
            lecture = ensure(db, Lecture, keys, title=source["title"], summary=summary, material_id=material.id)
            for pos, chunk in enumerate(linked, 1):
                ensure(db, LectureBlock, {"lecture_id": lecture.id, "position": pos},
                       topic_id=topics[chunk.slug].id, title=chunk.title, body=chunk.summary,
                       source_locator=f"{source['code']}, с. {chunk.pages[key]}")
        else:
            sections = [{"title": c.title, "body": c.summary, "source": f"{source['code']}, с. {c.pages[key]}"}
                        for c in linked]
            practice = ensure(db, Practice, keys, title=f"{source['code']}. {source['title']}", summary=summary,
                              topic_id=topics[linked[0].slug].id, content={"sections": sections})
            ensure(db, PracticeMaterial, {"practice_id": practice.id, "material_id": material.id}, position=1)


def seed_practices(db: Session, subject: Subject, group: TeachingGroup) -> None:
    for slug, test_title, schema in ADDITIONAL_PRACTICES:
        practice = db.scalar(
            select(Practice)
            .where(Practice.subject_id == subject.id, Practice.slug == slug)
            .order_by(Practice.revision.desc())
            .limit(1)
        )
        if practice is None:
            continue
        tv = db.scalar(select(TestVersion).where(TestVersion.practice_id == practice.id, TestVersion.revision == 1))
        if tv is None:
            tv = TestVersion(practice_id=practice.id, revision=1, title=test_title, schema=schema)
            db.add(tv)
            db.flush()
            gen = PRACTICE_GENERATORS[schema["topology"]]
            for number, fingerprint, parameters in gen():
                db.add(Variant(
                    test_version_id=tv.id,
                    number=number,
                    generator_version=PRACTICE_GEN_VERSION,
                    fingerprint=fingerprint,
                    parameters=parameters,
                ))
            ensure(db, Assignment, {"group_id": group.id, "test_version_id": tv.id})


def backfill_diagnostics(db: Session):
    """Only compare previously unscored submissions. Never change an existing rule or grade."""
    missing = select(Attempt.run_id, TestVersion.schema, Variant.parameters, Attempt.answers).select_from(Attempt).join(
        TestRun, TestRun.id == Attempt.run_id).join(TestVersion, TestVersion.id == TestRun.test_version_id).join(
        Variant, Variant.id == TestRun.variant_id).outerjoin(
        RunDiagnostic, RunDiagnostic.run_id == Attempt.run_id).where(RunDiagnostic.run_id.is_(None))
    if db.get_bind().dialect.name == "postgresql":
        from sqlalchemy.dialects.postgresql import insert
    else:
        from sqlalchemy.dialects.sqlite import insert
    for run_id, schema, parameters, answers in db.execute(missing):
        comparison = diagnose(schema, parameters, answers)
        if comparison is not None:
            db.execute(insert(RunDiagnostic).values(run_id=run_id, **comparison).on_conflict_do_nothing())


def seed(db: Session, *, demo: bool, teacher_login: str = "teacher", teacher_password: str | None = None):
    group = ensure(db, TeachingGroup, {"code": GROUP_CODE})
    owner = ensure(db, User, {"login": teacher_login}, role="teacher", display_name="Преподаватель")
    if owner.role != "teacher":
        raise ValueError("Логин преподавателя уже занят учеником.")
    if owner.display_name == "Преподаватель ТОЭ":
        owner.display_name = "Преподаватель"
    if teacher_password and not verify_password(teacher_password, owner.password_hash):
        owner.password_hash = password_hash(teacher_password)
    if demo and owner.password_hash is None:
        owner.password_hash = password_hash(DEMO_PASSWORD)
    ensure(db, GroupMembership, {"group_id": group.id, "user_id": owner.id})
    for number in range(1, 21):
        member = ensure(db, User, {"login": f"student{number:02}"}, role="student", display_name=f"Студент {number:02}")
        if demo and member.password_hash is None:
            member.password_hash = password_hash(DEMO_PASSWORD)
        ensure(db, GroupMembership, {"group_id": group.id, "user_id": member.id}, roster_number=number)

    subject = ensure(db, Subject, {"slug": "toe"}, title="Теоретические основы электротехники")
    topic = ensure(db, Topic, {"subject_id": subject.id, "slug": "star-neutral", "revision": 1},
                   title="Соединение звездой с нейтральным проводом", summary="Несимметричная нагрузка и конечное сопротивление нейтрали.")
    material_specs = [
        ("three-phase-lecture", "Лекционный материал по трёхфазным цепям", LECTURE_ORIGIN, "Лекции 5–6", "lecture-three-phase.pdf", False),
        ("lab-11", "ЛР № 11. Трёхфазные цепи", LAB_ORIGIN, "Оригинал методички", "lab-11.pdf", False),
        ("star-method", "Соединение звездой. Учебный пример", STAR_ORIGIN, "§ 2.1, пример 2.1", None, True),
    ]
    materials = []
    for slug, title, origin, locator, key, restricted in material_specs:
        digest = sha256((materials_root() / key).read_bytes()).hexdigest() if key else None
        material = ensure(db, Material, {"subject_id": subject.id, "slug": slug, "revision": 1},
                          title=title, origin_url=origin, source_locator=locator, storage_key=key, sha256=digest,
                          media_type="application/pdf" if key else None, teacher_only=restricted)
        if material.sha256 != digest:
            raise ValueError(f"Копия {key} отличается от зафиксированной версии материала.")
        materials.append(material)
    lecture = ensure(db, Lecture, {"subject_id": subject.id, "slug": "three-phase", "revision": 1},
                     material_id=materials[0].id, title="Трёхфазные цепи синусоидального тока",
                     summary="Источник и нагрузка, схемы звезды и треугольника, фазные величины и мощность.")
    for index, (title, body, locator) in enumerate(LECTURE_BLOCKS, start=1):
        ensure(db, LectureBlock, {"lecture_id": lecture.id, "position": index},
               topic_id=topic.id if index == 3 else None, title=title, body=body, source_locator=locator)
    practice = ensure(db, Practice, {"subject_id": subject.id, "slug": "lab-11", "revision": 1},
                      topic_id=topic.id, title="ЛР № 11. Трёхфазные цепи",
                      summary="Лабораторная по схемам звезды и треугольника. Первое задание посвящено звезде с нейтральным проводом.",
                      content={"sections": LAB_SECTIONS})
    for position, material in enumerate(materials[1:], start=1):
        ensure(db, PracticeMaterial, {"practice_id": practice.id, "material_id": material.id}, position=position)
    test = ensure(db, TestVersion, {"practice_id": practice.id, "revision": 1},
                  title="Расчёт трёхфазной цепи «Звезда»", schema=STAR_TEST)
    for number, fingerprint, parameters in variants():
        ensure(db, Variant, {"test_version_id": test.id, "number": number},
               generator_version=GENERATOR_VERSION, fingerprint=fingerprint, parameters=parameters)
    ensure(db, Assignment, {"group_id": group.id, "test_version_id": test.id})
    seed_study(db, subject)
    seed_practices(db, subject, group)
    backfill_diagnostics(db)
    if demo and db.scalar(select(Lesson.number).filter_by(group_id=group.id).limit(1)) is None:
        for number, lesson in enumerate(DEMO_LESSONS, 1):
            db.add(Lesson(group_id=group.id, number=number, revision=1, content=lesson.model_dump(mode="json")))
    return group


def read_roster(path: Path) -> dict[int, str]:
    with path.open(encoding="utf-8-sig", newline="") as roster:
        rows = list(csv.DictReader(roster))
    names = {int(row["number"]): " ".join(row["display_name"].split()) for row in rows}
    if len(rows) != 20 or set(names) != set(range(1, 21)) or any(not 1 <= len(name) <= 200 for name in names.values()):
        raise ValueError("Список группы должен содержать номера 1–20 и отображаемые имена.")
    return names


def import_roster(db: Session, group: TeachingGroup, path: Path) -> list[dict]:
    names = read_roster(path)
    records = db.execute(select(User, GroupMembership.roster_number).join(GroupMembership).where(
        GroupMembership.group_id == group.id, User.role == "student"
    )).all()
    credentials = []
    for user, number in records:
        name = names[number]
        if user.display_name not in {f"Студент {number:02}", name}:
            raise ValueError(f"Запись № {number} отличается от ранее импортированной.")
        user.display_name = name
        if user.password_hash is None or verify_password(DEMO_PASSWORD, user.password_hash):
            password = secrets.token_urlsafe(15)
            user.password_hash = password_hash(password)
            credentials.append({"number": number, "login": user.login, "password": password})
    return credentials


def main():
    parser = argparse.ArgumentParser(description="Начальное наполнение учебного кабинета")
    parser.add_argument("--roster", type=Path)
    parser.add_argument("--credentials", type=Path)
    args = parser.parse_args()
    if bool(args.roster) != bool(args.credentials):
        parser.error("Укажите оба параметра: --roster и --credentials.")
    if args.credentials and args.credentials.exists():
        parser.error("Файл доступа уже существует. Укажите новый путь.")
    teacher_login = os.getenv("TOE_TEACHER_LOGIN", "teacher").strip().lower()
    teacher_password = os.getenv("TOE_TEACHER_PASSWORD")
    if not teacher_login or len(teacher_login) > 80:
        parser.error("TOE_TEACHER_LOGIN должен содержать от 1 до 80 символов.")
    if teacher_password and not 12 <= len(teacher_password) <= 200:
        parser.error("TOE_TEACHER_PASSWORD должен содержать от 12 до 200 символов.")
    engine, sessions = create_database()
    written = False
    try:
        with sessions.begin() as db:
            group = seed(db, demo=enabled("TOE_DEMO"), teacher_login=teacher_login, teacher_password=teacher_password)
            if args.roster:
                credentials = import_roster(db, group, args.roster)
                descriptor = os.open(args.credentials, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
                written = True
                with os.fdopen(descriptor, "w", encoding="utf-8", newline="") as output:
                    writer = csv.DictWriter(output, fieldnames=["number", "login", "password"])
                    writer.writeheader()
                    writer.writerows(credentials)
    except Exception:
        if written:
            args.credentials.unlink(missing_ok=True)
        raise
    finally:
        engine.dispose()


if __name__ == "__main__":
    main()
