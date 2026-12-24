from collections import defaultdict
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from .course_queries import load_documents
from .models import Assignment, GroupMembership, Lecture, LectureBlock, Material, Practice, PracticeMaterial, Subject, TeachingGroup, TestRun, TestVersion, User


def material_view(material: Material) -> dict:
    return {"title": material.title, "source": material.source_locator,
            "href": f"/api/materials/{material.id}" if material.storage_key else material.origin_url}


def course(db: Session, *, teacher_view: bool) -> dict:
    docs = load_documents(db)
    documents = {doc.slug: {"key": doc.key, "code": doc.code, "pages": doc.pages, "kind": doc.kind} for doc in docs}
    order = {doc.key: doc.position for doc in docs}
    blocks = defaultdict(list)
    for b in db.scalars(select(LectureBlock).order_by(LectureBlock.position)):
        blocks[b.lecture_id].append({"position": b.position, "title": b.title, "body": b.body, "source": b.source_locator})

    lectures = []
    query = select(Lecture, Subject.title, Material).join(Subject, Subject.id == Lecture.subject_id).join(
        Material, Material.id == Lecture.material_id)
    if not teacher_view:
        query = query.where(Material.teacher_only.is_(False))
    for lecture, subject, material in db.execute(query.order_by(Lecture.title, Lecture.revision.desc())):
        if material.slug not in documents:
            continue
        lectures.append({"id": lecture.id, "title": lecture.title, "subject": subject, "summary": lecture.summary,
                         "revision": lecture.revision, "document": documents.get(material.slug),
                         "material": material_view(material), "blocks": blocks[lecture.id]})

    materials = defaultdict(list)
    files = select(PracticeMaterial.practice_id, Material).join(Material, Material.id == PracticeMaterial.material_id)
    if not teacher_view:
        files = files.where(Material.teacher_only.is_(False))
    for practice_id, material in db.execute(files.order_by(PracticeMaterial.position)):
        materials[practice_id].append(material_view(material))

    tests = defaultdict(list)
    if teacher_view:
        for test in db.scalars(select(TestVersion).order_by(TestVersion.revision.desc())):
            tests[test.practice_id].append({"id": test.id, "title": test.title, "revision": test.revision, "schema": test.schema})

    practices = []
    for practice, subject in db.execute(select(Practice, Subject.title).join(Subject).order_by(Practice.title, Practice.revision.desc())):
        if practice.slug not in documents:
            continue
        practices.append({"id": practice.id, "title": practice.title, "subject": subject, "summary": practice.summary,
                          "revision": practice.revision, "document": documents.get(practice.slug),
                          "sections": practice.content["sections"], "materials": materials[practice.id], "tests": tests[practice.id]})

    def position(item):
        return (order.get(item["document"]["key"], 10**9), item["title"])

    return {"lectures": sorted(lectures, key=position), "practices": sorted(practices, key=position)}


def groups_for(db: Session, user: User) -> list[TeachingGroup]:
    return list(db.scalars(select(TeachingGroup).join(GroupMembership).where(GroupMembership.user_id == user.id).order_by(TeachingGroup.code)))


def group_assignments(db: Session, group_id: UUID):
    return db.execute(select(Assignment, TestVersion).join(TestVersion).where(Assignment.group_id == group_id).order_by(Assignment.created_at.desc())).all()


def student_home(db: Session, user: User) -> dict:
    groups = groups_for(db, user)
    group_views = []
    for group in groups:
        teachers = db.scalars(select(User.display_name).join(GroupMembership).where(GroupMembership.group_id == group.id, User.role == "teacher")).all()
        member = db.get(GroupMembership, (group.id, user.id))
        assignments = []
        for assignment, test in group_assignments(db, group.id):
            run_id = db.scalar(select(TestRun.id).where(TestRun.assignment_id == assignment.id, TestRun.student_id == user.id))
            preview = {
                "topology": test.schema.get("topology"),
                "intro": test.schema.get("intro", ""),
                "steps": [
                    {"number": s["number"], "key": s["key"], "title": s["title"], "method": [], "rows": s.get("rows", [])}
                    for s in test.schema.get("steps", [])
                    if s.get("rows") or s.get("key") == "diagram"
                ],
            }
            assignments.append({"id": assignment.id, "title": test.title, "revision": test.revision,
                                "practice_id": test.practice_id, "run_id": run_id, "preview": preview})
        group_views.append({"id": group.id, "code": group.code, "teachers": teachers, "number": member.roster_number, "assignments": assignments})
    return {"groups": group_views, **(course(db, teacher_view=False) if groups else {"lectures": [], "practices": []})}
