"""Fictional histories for the disposable, loopback-only preview. Never shipped in Docker."""
from datetime import UTC, datetime, timedelta
from uuid import uuid4

from sqlalchemy import select

from libs.assessment import NumericAnswerChecker
from libs.assessment.self_check import Question
from libs.assessment.star_diagnostics import star_reference

from .application.assessment import AssessmentService
from .content.study import BY_SLUG
from .infrastructure.persistence.assessment_store import SqlAssessmentStore
from .infrastructure.persistence.models import (
    Assignment, Attempt, GroupMembership, Practice, ProgressEvent, StudyAttempt, TestRun, TestVersion, Topic, Variant, Visit,
)


def examples(db, group_id):
    students = dict(db.execute(select(GroupMembership.roster_number, GroupMembership.user_id)
                               .where(GroupMembership.group_id == group_id)).all())
    topics = {t.slug: t for t in db.scalars(select(Topic).where(Topic.study.is_not(None)))
              if t.slug in BY_SLUG and t.revision == BY_SLUG[t.slug].revision}
    assignment = db.scalar(
        select(Assignment)
        .join(TestVersion, TestVersion.id == Assignment.test_version_id)
        .join(Practice, Practice.id == TestVersion.practice_id)
        .where(Assignment.group_id == group_id, Practice.slug == "lab-11")
    )
    start = datetime.now(UTC).replace(second=0, microsecond=0) - timedelta(days=1)
    assignment.created_at = start - timedelta(days=2)
    series = (
        ("charge", True, 34), ("impedance", True, 63), ("complex-power", False, 85),
        ("complex-power", True, 49), ("three-emf", True, 30), ("line-phase", False, 73),
        ("line-phase", True, 51), ("star", True, 69), ("neutral", False, 92),
        ("neutral", True, 58), ("delta", True, 38), ("wattmeters", False, 77),
    )
    for person, size in enumerate([12, 8, 4, 11, 7, 10, 9, 3, 5, 9, 6, 2, 7, 1], 1):
        student = students[person]
        numbers = {}
        for i, (slug, right, seconds) in enumerate(series[:size]):
            topic = topics[slug]
            number = numbers[slug] = numbers.get(slug, 0) + 1
            question = Question(**topic.study["questions"][number - 1])
            correct = right if person == 1 else (person + i * 7) % 5 != 1
            hint = (person+i) % 4 == 0
            wrong = next((x for x in question.choices if x != question.answer), "1234")
            value, passed = question.grade(question.answer if correct else wrong)
            opened = start + timedelta(minutes=6*i + person)
            active = 1000 * (seconds + person * 2)
            hidden = 9000 if (person+i) % 3 == 0 else 0
            elapsed = active + hidden + 3000
            sent = opened + timedelta(milliseconds=elapsed)
            scope = dict(group_id=group_id, student_id=student, topic_id=topic.id, number=number)
            db.add(StudyAttempt(**scope, answer=value, correct=passed, hinted=hint, recorded_at=sent))
            db.add(Visit(**scope, id=uuid4(), seq=8, opened_at=opened, updated_at=sent, start_observed=True,
                         elapsed_ms=elapsed, hidden_ms=hidden, active_ms=active, first_input_ms=active // 3,
                         submit_ms=elapsed, edits=1 if question.choices else 4, switches=int(bool(hidden)),
                         hints=int(hint), materials=int(bool(hidden)), rejections=0, submit_clicks=1,
                         step_ms={}, state="submitted"))

    service = AssessmentService(SqlAssessmentStore(db), NumericAnswerChecker())
    for person in (1, 2, 3, 4, 5):
        student = students[person]
        run_id = service.open_work(assignment.id, student)
        run = db.get(TestRun, run_id)
        values = star_reference(db.get(Variant, run.variant_id).parameters)
        answers = {k: f"{v:.3f}" for k, v in values.items()}
        # One completed work with a wrong neutral current and an open draft for the second login.
        if person in (1, 5):
            answers["i_n_abs"] = f"{values['i_n_abs'] + 2:.3f}"
        run.started_at = opened = start + timedelta(hours=3, minutes=person * 4)
        done = person != 2
        if done:
            service.submit(run_id, student, 0, answers)
        else:
            service.save_draft(run_id, student, 0, {k: v for k, v in answers.items() if k.startswith("u_n_")})
        times = dict(neutral_voltage=141000, phase_voltage=214000, phase_current=307000,
                     line_voltage=178000, power=238000) if done else {"neutral_voltage": 141000}
        active = sum(times.values())
        elapsed = active + 92000
        end = opened + timedelta(milliseconds=elapsed)
        if done:
            db.scalar(select(Attempt).where(Attempt.run_id == run_id)).submitted_at = end
        for event in db.scalars(select(ProgressEvent).where(ProgressEvent.run_id == run_id)):
            event.recorded_at = opened if event.kind == "test_opened" else end
        db.add(Visit(group_id=group_id, student_id=student, run_id=run_id, number=1, id=uuid4(),
                     seq=92, opened_at=opened, updated_at=end, start_observed=True, elapsed_ms=elapsed,
                     hidden_ms=54000, active_ms=active, first_input_ms=35000, submit_ms=elapsed if done else None,
                     edits=187 if done else 11, switches=1, hints=0, materials=1, rejections=0, submit_clicks=int(done),
                     step_ms=times, state="submitted" if done else "left"))
