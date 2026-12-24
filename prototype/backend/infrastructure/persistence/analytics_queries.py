"""The cabinet, CSV and scoped PostgreSQL views share the same two queries."""
from collections import defaultdict
from hashlib import sha256
from pathlib import Path
from statistics import median
from uuid import UUID

from sqlalchemy import Uuid, bindparam, select, text
from sqlalchemy.orm import Session

from .course_queries import load_levels
from .models import GroupMembership, StudentReview, StudyAttempt, Topic, UTCDateTime, User

ROOT = Path(__file__).parent
TIMING = (ROOT / "observations.sql").read_text("utf-8")
SOURCES = {
    **{name: TIMING + "\n" + (ROOT / f"{name}.sql").read_text("utf-8") for name in ("attempts", "steps")},
    "reviews": (ROOT / "reviews.sql").read_text("utf-8"),
}
COVERAGE = """CASE WHEN o.visits IS NULL THEN 'missing' WHEN o.overlap=1 OR o.final_pages>1 THEN 'overlap'
                WHEN o.gaps>0 OR (w.submitted_at IS NOT NULL AND o.final_pages<>1) THEN 'partial'
                WHEN w.submitted_at IS NULL THEN 'unfinished' ELSE 'complete' END"""
# Explicit allowlists. Internal joins, display names, account IDs and raw answers never leave the cabinet.
PUBLIC = {
    "attempts": """kind topology doc_kind test_key revision title level current_version number variant status assigned_at started_at
        submitted_at last_seen_at saved_at latest first_submitted latest_submitted corrected repeated_error
        total filled checked passed rule first_error hinted quality_pct calendar_ms active_ms observed_active_ms visible_ms
        hidden_ms inactive_ms first_input_ms first_input_visit submit_ms submit_visit units_per_min coverage visits switches edits hint_views
        materials rejections submit_clicks fills changes rejected_inputs completed_steps""".split(),
    "steps": """test_key revision step_number step_key step_title total filled checked passed quality_pct
        rule error_fields active_ms observed_active_ms coverage changes rejected_inputs completed_at""".split(),
    "reviews": """kind target_key grade has_comment updated_at""".split(),
}
DIALECTS = {
    "postgresql": dict(
        each="jsonb_array_elements", concatenate="string_agg",
        question_count="jsonb_array_length(t.study -> 'questions')",
        field_count="""(SELECT COUNT(*) FROM jsonb_array_elements(t.schema -> 'steps') AS st,
                       jsonb_array_elements(st.value -> 'rows') AS rw, jsonb_array_elements(rw.value -> 'fields'))""",
        filled="(SELECT count(*) FROM jsonb_object_keys(COALESCE(s.answers,r.draft)))",
        calendar_ms="CAST(ROUND(EXTRACT(EPOCH FROM (f.submitted_at-f.started_at))*1000) AS BIGINT)",
    ),
    "sqlite": dict(
        each="json_each", concatenate="group_concat",
        question_count="json_array_length(t.study, '$.questions')",
        field_count="""(SELECT COUNT(*) FROM json_each(t.schema, '$.steps') st,
                       json_each(st.value, '$.rows') rw, json_each(rw.value, '$.fields'))""",
        filled="(SELECT count(*) FROM json_each(COALESCE(s.answers,r.draft)))",
        calendar_ms="CAST(ROUND((julianday(f.submitted_at)-julianday(f.started_at))*86400000) AS BIGINT)",
    ),
}


def query(name: str, dialect: str, group: str, *, personal: bool = False) -> str:
    # The release is the exact one exposed by /study, including rollbacks and removed topics.
    return SOURCES[name].format(**DIALECTS[dialect], group=group, level="t.study ->> 'level'",
                                student="AND m.user_id=:student_id" if personal else "", coverage=COVERAGE)


def rows(db: Session, name: str, group_id: UUID, student_id: UUID | None = None) -> list[dict]:
    sql = query(name, db.get_bind().dialect.name, ":group_id", personal=student_id is not None)
    params = {"group_id": group_id}
    if student_id is not None:
        params["student_id"] = student_id
    stmt = text(sql).bindparams(*(bindparam(k, v, type_=Uuid()) for k, v in params.items()))
    uuid_cols = ["student_id", "run_id", "topic_id", "assignment_id"] if name == "attempts" else (
        ["student_id", "run_id"] if name == "steps" else ["student_id"]
    )
    typed = {k: Uuid() for k in uuid_cols}
    typed.update({k: UTCDateTime() for k in PUBLIC[name] if k.endswith("_at")})
    result = [dict(item) for item in db.execute(stmt.columns(**typed)).mappings()]
    if name == "steps":
        return sorted(result, key=lambda r: r["step_number"])
    if name == "reviews":
        return sorted(result, key=lambda r: (r["kind"], r["target_key"]))
    return sorted(result, key=lambda r: (r["position"] is None, r["position"], r["title"], r["revision"], r["number"] or 0))


def public_key(group_id: UUID, student_id: UUID | None = None) -> str:
    key = group_id.hex + (":" + student_id.hex if student_id else "")
    return sha256(key.encode("ascii")).hexdigest()[:16]


def members(db: Session, group_id: UUID, student_id: UUID | None = None):
    stmt = select(User.id, User.display_name, GroupMembership.roster_number).join(GroupMembership).where(
        GroupMembership.group_id == group_id, User.role == "student")
    if student_id:
        stmt = stmt.where(User.id == student_id)
    return [{"id": user, "name": name, "number": n, "student_key": public_key(group_id, user)}
            for user, name, n in db.execute(stmt.order_by(GroupMembership.roster_number, User.display_name))]


def roster(db: Session, group_id: UUID):
    students = members(db, group_id)
    times = {s["id"]: [] for s in students}
    totals = {s["id"]: dict(study=0, answered=0, correct=0, practice=0, submitted=0, pending=0,
                            last_at=None) for s in students}
    for r in rows(db, "attempts", group_id):
        if not r["current_version"]:
            continue
        stats = totals[r["student_id"]]
        if r["latest"]:
            stats[r["kind"]] += 1
            stats["pending"] += int(r["status"] == "in_progress")
        if r["kind"] == "study" and r["active_ms"] is not None:
            times[r["student_id"]].append(r["active_ms"])
        if r["latest_submitted"]:
            if r["kind"] == "study":
                stats["answered"] += 1
                stats["correct"] += r["passed"]
            else:
                stats["submitted"] += 1
        for field in ("submitted_at", "saved_at", "started_at", "last_seen_at"):
            moment = r[field]
            if moment and (stats["last_at"] is None or moment > stats["last_at"]):
                stats["last_at"] = moment
    return [{**s, **totals[s["id"]], "measured": len(times[s["id"]]),
             "median_ms": median(times[s["id"]]) if times[s["id"]] else None} for s in students]


def card(db: Session, group_id: UUID, member: dict):
    attempt_rows = list(rows(db, "attempts", group_id, member["id"]))
    topic_ids = {r["topic_id"] for r in attempt_rows if r["topic_id"] is not None}
    topics_by_id = {
        t.id: t for t in db.scalars(select(Topic).where(Topic.id.in_(topic_ids)))
    } if topic_ids else {}
    study_answers = {
        (sa.topic_id, sa.number): sa
        for sa in db.scalars(
            select(StudyAttempt).where(
                StudyAttempt.group_id == group_id,
                StudyAttempt.student_id == member["id"],
            )
        )
    }

    items = {}
    for r in attempt_rows:
        key = (r["kind"], r["test_key"], r["revision"])
        if key not in items:
            item = {k: r[k] for k in ("kind", "test_key", "revision", "title", "level", "current_version",
                                      "assignment_id", "run_id", "total", "assigned_at")}
            items[key] = {**item, "attempts": [], "steps": []}
        if r["number"] is not None:
            entry = {k: r[k] for k in PUBLIC["attempts"] if k not in items[key]}
            if r["kind"] == "study" and r["topic_id"] is not None:
                topic = topics_by_id.get(r["topic_id"])
                questions = (topic.study or {}).get("questions", []) if topic else []
                question = questions[(r["number"] - 1) % len(questions)] if questions else None
                sa = study_answers.get((r["topic_id"], r["number"]))
                submitted = r["status"] == "submitted" and sa is not None
                entry["attempt_id"] = str(sa.id) if submitted else None
                entry["answer"] = sa.answer if submitted else None
                entry["question_prompt"] = question["prompt"] if question else None
                entry["question_unit"] = question.get("unit", "") if question else ""
                entry["question_choices"] = list(question.get("choices", [])) if question else []
                entry["expected_answer"] = question["answer"] if (submitted and question) else None
                entry["solution"] = question["solution"] if (submitted and question) else None
            items[key]["attempts"].append(entry)
    for r in rows(db, "steps", group_id, member["id"]):
        item = items.get(("practice", r["test_key"], r["revision"]))
        if item and item["run_id"] == r["run_id"]:
            item["steps"].append({k: r[k] for k in [*PUBLIC["steps"], "error_labels"]})

    by_level = defaultdict(list)
    for item in items.values():
        if item["kind"] == "study" and item["current_version"] and item["level"]:
            by_level[item["level"]].append(item)

    levels = []
    for lvl in load_levels(db):
        lvl_items = by_level.get(lvl["id"], [])
        attempted = [w for w in lvl_items if any(a["latest_submitted"] for a in w["attempts"])]
        submitted = [a for w in lvl_items for a in w["attempts"] if a["status"] == "submitted"]
        times = [a["active_ms"] for a in submitted if a["coverage"] == "complete" and a["active_ms"] is not None]
        levels.append({
            "id": lvl["id"],
            "title": lvl["title"],
            "short": lvl["short"],
            "total_blocks": len(lvl_items),
            "attempted_blocks": len(attempted),
            "first_correct": sum(1 for w in attempted if any(a["first_submitted"] and a["passed"] == 1 for a in w["attempts"])),
            "latest_correct": sum(1 for w in attempted if any(a["latest_submitted"] and a["passed"] == 1 for a in w["attempts"])),
            "attempts": len(submitted),
            "correct_attempts": sum(1 for a in submitted if a["passed"] == 1),
            "hinted_attempts": sum(1 for a in submitted if a["hinted"] == 1),
            "median_ms": median(times) if times else None,
        })

    reviews = [
        {"kind": rv.kind, "target_key": rv.target_key, "grade": rv.grade,
         "comment": rv.comment, "updated_at": rv.updated_at}
        for rv in db.scalars(
            select(StudentReview)
            .where(StudentReview.group_id == group_id, StudentReview.student_id == member["id"])
            .order_by(StudentReview.kind, StudentReview.target_key)
        )
    ]
    return {"student": member, "items": list(items.values()), "levels": levels, "reviews": reviews}
