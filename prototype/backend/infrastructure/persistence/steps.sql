-- One row per numerical step of an issued calculation. Never export field values.
, work AS (
    SELECT r.student_id, r.id AS run_id, p.slug || '-r' || CAST(p.revision AS TEXT) AS test_key,
           t.revision, t.schema, a.submitted_at, COALESCE(a.answers,r.draft) AS sheet, d.mistakes, d.rule
    FROM test_runs r JOIN roster m ON m.group_id=r.group_id AND m.student_id=r.student_id
    JOIN test_versions t ON t.id=r.test_version_id JOIN practices p ON p.id=t.practice_id
    LEFT JOIN attempts a ON a.run_id=r.id LEFT JOIN run_diagnostics d ON d.run_id=r.id
), fields AS (
    SELECT w.student_id, w.run_id, w.test_key, w.revision, w.rule,
           CAST(st.value ->> 'number' AS integer) AS step_number,
           st.value ->> 'title' AS step_title, st.value ->> 'key' AS step_key,
           f.value ->> 'key' AS field_key, (rw.value ->> 'label') || ' · ' || (f.value ->> 'label') AS field_label,
           CASE WHEN (w.sheet ->> (f.value ->> 'key')) IS NOT NULL THEN 1 ELSE 0 END AS filled,
           CASE WHEN (w.mistakes ->> (f.value ->> 'key')) IS NOT NULL THEN 1 ELSE 0 END AS mistake
    FROM work w, {each}(w.schema -> 'steps') AS st, {each}(st.value -> 'rows') AS rw,
         {each}(rw.value -> 'fields') AS f
), steps AS (
    SELECT student_id, run_id, test_key, revision, rule, step_number, step_key, step_title,
           COUNT(*) AS total, SUM(filled) AS filled, CASE WHEN rule IS NOT NULL THEN COUNT(*) END AS checked,
           CASE WHEN rule IS NOT NULL THEN COUNT(*) - SUM(mistake) END AS passed,
           {concatenate}(field_key, ',') FILTER (WHERE mistake=1) AS error_fields,
           {concatenate}(field_label, ' / ') FILTER (WHERE mistake=1) AS error_labels
    FROM fields
    GROUP BY student_id, run_id, test_key, revision, rule, step_number, step_key, step_title
), timing AS (
    SELECT s.run_id, s.step_key, SUM(CAST(v.step_ms ->> s.step_key AS BIGINT)) AS observed_active_ms
    FROM steps s JOIN sessions v ON v.run_id=s.run_id AND v.student_id=s.student_id
    GROUP BY s.run_id, s.step_key
), progress AS (
    SELECT e.run_id, e.step_key,
           COUNT(*) FILTER (WHERE e.kind='field_changed') AS changes,
           COUNT(*) FILTER (WHERE e.kind='input_rejected') AS rejected_inputs,
           MIN(e.recorded_at) FILTER (WHERE e.kind='step_completed') AS completed_at
    FROM progress_events e JOIN work w ON w.run_id=e.run_id GROUP BY e.run_id, e.step_key
), recording AS (
    SELECT w.run_id, {coverage} AS coverage
    FROM work w LEFT JOIN observation o ON o.run_id=w.run_id AND o.student_id=w.student_id
)
SELECT s.*, c.coverage, t.observed_active_ms,
       CASE WHEN c.coverage='complete' THEN t.observed_active_ms END AS active_ms, COALESCE(p.changes,0) AS changes, COALESCE(p.rejected_inputs,0) AS rejected_inputs,
       p.completed_at, CASE WHEN s.checked>0 THEN 100.0*s.passed/s.checked END AS quality_pct
FROM steps s JOIN recording c ON c.run_id=s.run_id LEFT JOIN timing t ON t.run_id=s.run_id AND t.step_key=s.step_key
LEFT JOIN progress p ON p.run_id=s.run_id AND p.step_key=s.step_key
