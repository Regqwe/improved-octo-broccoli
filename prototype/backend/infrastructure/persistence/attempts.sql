-- Grain: group, student, published item, attempt number. An untouched item has one placeholder.
-- Aggregate each one-to-many source *before* joining it to submissions.
, published AS (
    SELECT a.slug, a.revision, a.position
    FROM active_topics a JOIN subjects s ON s.id=a.subject_id
    WHERE s.slug='toe'
), topics_in_course AS (
    SELECT t.id, t.slug, t.revision, t.title, r.position, {level} AS level, {question_count} AS variants
    FROM topics t JOIN subjects s ON s.id=t.subject_id
    LEFT JOIN published r ON r.slug=t.slug AND r.revision=t.revision
    WHERE s.slug='toe' AND t.study IS NOT NULL
), answers AS (
    SELECT a.student_id, a.topic_id, a.number, a.recorded_at, a.correct, a.hinted
    FROM study_attempts a JOIN roster r ON r.group_id=a.group_id AND r.student_id=a.student_id
), numbers AS (
    SELECT student_id, topic_id, number FROM answers
    UNION
    SELECT student_id, topic_id, number FROM observation WHERE topic_id IS NOT NULL
), study AS (
    SELECT r.student_id, 'study' AS kind, 'study' AS topology, 'study' AS doc_kind,
           t.slug AS test_key, t.revision, t.title,
           t.level, t.position, CASE WHEN t.position IS NULL THEN 0 ELSE 1 END AS current_version,
           CAST(NULL AS uuid) AS assignment_id, CAST(NULL AS uuid) AS run_id, t.id AS topic_id, n.number,
           1 + ((n.number - 1) % t.variants) AS variant, CAST(NULL AS timestamptz) AS assigned_at,
           CAST(NULL AS timestamptz) AS issued_at, a.recorded_at AS submitted_at,
           1 AS total, CASE WHEN a.number IS NULL THEN 0 ELSE 1 END AS filled,
           CASE WHEN a.number IS NOT NULL THEN 1 END AS checked, CAST(a.correct AS INTEGER) AS passed,
           CAST(a.hinted AS INTEGER) AS hinted, CASE WHEN a.number IS NOT NULL THEN 'self-v1' END AS rule,
           CASE WHEN NOT a.correct THEN 'answer' END AS first_error,
           CAST(NULL AS integer) AS fills, CAST(NULL AS integer) AS changes, CAST(NULL AS integer) AS rejected_inputs, CAST(NULL AS integer) AS completed_steps, CAST(NULL AS timestamptz) AS saved_at
    FROM roster r CROSS JOIN topics_in_course t
    LEFT JOIN numbers n ON n.topic_id=t.id AND n.student_id=r.student_id
    LEFT JOIN answers a ON a.topic_id=n.topic_id AND a.student_id=n.student_id AND a.number=n.number
    WHERE t.position IS NOT NULL OR n.number IS NOT NULL
), progress AS (
    SELECT e.run_id,
           COUNT(*) FILTER (WHERE e.kind='field_filled') AS fills,
           COUNT(*) FILTER (WHERE e.kind='field_changed') AS changes,
           COUNT(*) FILTER (WHERE e.kind='input_rejected') AS rejected_inputs,
           COUNT(*) FILTER (WHERE e.kind='step_completed') AS completed_steps,
           MAX(e.recorded_at) AS saved_at
    FROM progress_events e JOIN test_runs r ON r.id=e.run_id
    JOIN roster m ON m.group_id=r.group_id AND m.student_id=r.student_id
    GROUP BY e.run_id
), assignments_in_course AS (
    SELECT a.id, a.group_id, a.created_at, t.revision, t.title,
           COALESCE(t.schema ->> 'topology', 'star_neutral') AS topology,
           CASE WHEN p.slug LIKE '%lr%' OR p.slug LIKE 'lab-%' THEN 'lab' ELSE 'practice' END AS doc_kind,
           p.slug || '-r' || CAST(p.revision AS TEXT) AS test_key, {field_count} AS total
    FROM assignments a JOIN test_versions t ON a.test_version_id=t.id
    JOIN practices p ON p.id=t.practice_id WHERE a.group_id={group}
), practice AS (
    SELECT m.student_id, 'practice' AS kind, a.topology, a.doc_kind,
           a.test_key, a.revision, a.title,
           NULL AS level, 0 AS position, 1 AS current_version,
           a.id AS assignment_id, r.id AS run_id, CAST(NULL AS uuid) AS topic_id,
           CASE WHEN r.id IS NOT NULL THEN 1 END AS number, v.number AS variant,
           a.created_at AS assigned_at, r.started_at AS issued_at, s.submitted_at,
           a.total, CASE WHEN r.id IS NULL THEN 0 ELSE {filled} END AS filled,
           d.checked, d.correct AS passed, CAST(NULL AS integer) AS hinted, d.rule, d.first_error,
           p.fills, p.changes, p.rejected_inputs, p.completed_steps, p.saved_at
    FROM roster m JOIN assignments_in_course a ON a.group_id=m.group_id
    LEFT JOIN test_runs r ON r.assignment_id=a.id AND r.student_id=m.student_id
    LEFT JOIN variants v ON v.id=r.variant_id
    LEFT JOIN attempts s ON s.run_id=r.id
    LEFT JOIN run_diagnostics d ON d.run_id=r.id
    LEFT JOIN progress p ON p.run_id=r.id
), work AS (
    SELECT * FROM practice UNION ALL SELECT * FROM study
), facts AS (
    SELECT w.*, COALESCE(w.issued_at, o.opened_at) AS started_at,
           o.updated_at AS last_seen_at, o.visits, o.active_ms AS observed_active_ms, o.visible_ms, o.hidden_ms, o.inactive_ms,
           o.first_input_ms, o.first_input_visit, o.submit_ms, o.submit_visit, o.switches, o.edits, o.hint_views, o.materials, o.rejections, o.submit_clicks,
           CASE WHEN w.submitted_at IS NOT NULL THEN 'submitted' WHEN w.number IS NULL THEN 'not_started'
                ELSE 'in_progress' END AS status,
           {coverage} AS coverage,
           MAX(w.number) FILTER (WHERE w.submitted_at IS NOT NULL) OVER by_test AS last_submission,
           MAX(w.number) OVER by_test AS last_number,
           LAG(w.passed) OVER (PARTITION BY w.student_id,w.kind,w.test_key,w.revision ORDER BY w.number) AS previous_passed
    FROM work w LEFT JOIN observation o ON o.student_id=w.student_id AND o.number=w.number
                                      AND (o.run_id=w.run_id OR o.topic_id=w.topic_id)
    WINDOW by_test AS (PARTITION BY w.student_id,w.kind,w.test_key,w.revision)
)
SELECT f.*,
       CASE WHEN f.coverage='complete' THEN f.observed_active_ms END AS active_ms,
       CASE WHEN f.submitted_at >= f.started_at THEN {calendar_ms} END AS calendar_ms,
       CASE WHEN f.number IS NULL OR f.number=f.last_number THEN 1 ELSE 0 END AS latest,
       CASE WHEN f.number=f.last_submission THEN 1 ELSE 0 END AS latest_submitted,
       CASE WHEN f.number=1 AND f.submitted_at IS NOT NULL THEN 1 ELSE 0 END AS first_submitted,
       CASE WHEN f.previous_passed=0 AND f.passed=1 THEN 1 ELSE 0 END AS corrected,
       CASE WHEN f.previous_passed=0 AND f.passed=0 THEN 1 ELSE 0 END AS repeated_error,
       CASE WHEN f.checked>0 THEN 100.0*f.passed/f.checked END AS quality_pct,
       CASE WHEN f.coverage='complete' AND f.observed_active_ms>0 AND f.filled>0 THEN 60000.0*f.filled/f.observed_active_ms END AS units_per_min
FROM facts f
