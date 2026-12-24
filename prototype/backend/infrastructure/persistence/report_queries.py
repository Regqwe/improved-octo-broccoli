from statistics import median
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from libs.assessment.practice_diagnostics import evaluate_run_fields

from .assessment_store import run_view
from .catalog_queries import group_assignments
from .models import Attempt, GroupMembership, ProgressEvent, TeachingGroup, TestRun, User, Variant


def group_report(db: Session, group_id: UUID, teacher_id: UUID) -> dict | None:
    if db.get(GroupMembership, (group_id, teacher_id)) is None:
        return None
    group = db.get(TeachingGroup, group_id)
    students = db.execute(select(User, GroupMembership.roster_number).join(GroupMembership).where(
        GroupMembership.group_id == group.id, User.role == "student"
    ).order_by(GroupMembership.roster_number)).all()
    reports = []
    for assignment, test in group_assignments(db, group.id):
        sessions = db.execute(select(TestRun, Attempt, Variant.number).join(Variant, Variant.id == TestRun.variant_id)
                              .outerjoin(Attempt, Attempt.run_id == TestRun.id).where(TestRun.assignment_id == assignment.id)).all()
        by_student = {run.student_id: (run, attempt, variant_number) for run, attempt, variant_number in sessions}
        events = list(db.scalars(select(ProgressEvent).join(TestRun, TestRun.id == ProgressEvent.run_id)
                                 .where(TestRun.assignment_id == assignment.id)))
        lengths = [(attempt.submitted_at - run.started_at).total_seconds() for run, attempt, _ in sessions if attempt]
        counts = {}
        for event in events:
            counts[event.kind] = counts.get(event.kind, 0) + 1
        steps = [{"number": step["number"], "title": step["title"],
                  "completed": sum(event.kind == "step_completed" and event.step_key == step["key"] for event in events)}
                 for step in test.schema["steps"] if step["rows"]]
        field_count = sum(len(row["fields"]) for step in test.schema["steps"] for row in step["rows"])
        members = []
        for user, number in students:
            run, attempt, variant_number = by_student.get(user.id, (None, None, None))
            members.append({"student_id": user.id, "name": user.display_name, "number": number, "run_id": run.id if run else None,
                            "variant_number": variant_number, "status": "submitted" if attempt else "in_progress" if run else "not_started",
                            "filled": len(attempt.answers if attempt else run.draft) if run else 0,
                            "submitted_at": attempt.submitted_at if attempt else None})
        reports.append({"id": assignment.id, "title": test.title, "field_count": field_count, "starts": len(sessions),
                        "submissions": len(lengths), "median_seconds": round(median(lengths)) if lengths else None,
                        "event_counts": counts, "steps": steps, "members": members})
    return {"id": group.id, "code": group.code, "total_students": len(students), "assignments": reports}


def run_report(db: Session, run_id: UUID, teacher_id: UUID) -> dict | None:
    run = db.scalar(select(TestRun).join(GroupMembership, GroupMembership.group_id == TestRun.group_id).where(
        TestRun.id == run_id, GroupMembership.user_id == teacher_id
    ))
    if run is None:
        return None
    user = db.get(User, run.student_id)
    events = db.scalars(select(ProgressEvent).where(ProgressEvent.run_id == run.id)
                        .order_by(ProgressEvent.recorded_at, ProgressEvent.revision, ProgressEvent.event_key)).all()
    view = run_view(db, run, include_methods=True)
    return {**view, "name": user.display_name,
            "student_id": user.id, "group_id": run.group_id, "started_at": run.started_at,
            "evaluation": evaluate_run_fields(view["schema"], view["variant"]["parameters"], view["answers"]),
            "events": [{"kind": event.kind, "step_key": event.step_key, "field_key": event.field_key, "recorded_at": event.recorded_at}
                       for event in events]}
