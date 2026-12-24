WITH roster AS (
    SELECT m.group_id, m.user_id AS student_id
    FROM group_memberships m JOIN users u ON u.id=m.user_id
    WHERE u.role='student' AND m.group_id={group} {student}
), sessions AS (
    SELECT a.*,
           ROW_NUMBER() OVER (
               PARTITION BY a.student_id, a.run_id, a.topic_id, a.number ORDER BY a.opened_at, a.id
           ) AS visit_no,
           MAX(a.updated_at) OVER (
               PARTITION BY a.student_id, a.run_id, a.topic_id, a.number
               ORDER BY a.opened_at, a.id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
           ) AS previous_end,
           ROW_NUMBER() OVER (
               PARTITION BY a.student_id, a.run_id, a.topic_id, a.number
               ORDER BY CASE WHEN a.first_input_ms IS NULL THEN 1 ELSE 0 END, a.opened_at, a.id
           ) AS input_rank
    FROM activity_visits a JOIN roster r ON r.group_id=a.group_id AND r.student_id=a.student_id
), observation AS (
    SELECT student_id, topic_id, run_id, number,
           MIN(CASE WHEN visit_no=1 AND start_observed THEN opened_at END) AS opened_at, MAX(updated_at) AS updated_at, COUNT(*) AS visits,
           SUM(CASE WHEN state='open' OR NOT start_observed THEN 1 ELSE 0 END) AS gaps,
           SUM(CASE WHEN state='submitted' THEN 1 ELSE 0 END) AS final_pages,
           MAX(CASE WHEN previous_end > opened_at THEN 1 ELSE 0 END) AS overlap,
           SUM(active_ms) AS active_ms, SUM(hidden_ms) AS hidden_ms,
           SUM(elapsed_ms)-SUM(hidden_ms) AS visible_ms,
           SUM(elapsed_ms)-SUM(hidden_ms)-SUM(active_ms) AS inactive_ms,
           MAX(CASE WHEN input_rank=1 THEN first_input_ms END) AS first_input_ms,
           MAX(CASE WHEN input_rank=1 AND first_input_ms IS NOT NULL THEN visit_no END) AS first_input_visit,
           CASE WHEN COUNT(submit_ms)=1 THEN MAX(submit_ms) END AS submit_ms,
           CASE WHEN COUNT(submit_ms)=1 THEN MAX(CASE WHEN submit_ms IS NOT NULL THEN visit_no END) END AS submit_visit,
           SUM(switches) AS switches, SUM(edits) AS edits,
           SUM(hints) AS hint_views, SUM(materials) AS materials, SUM(rejections) AS rejections,
           SUM(submit_clicks) AS submit_clicks
    FROM sessions GROUP BY student_id, topic_id, run_id, number
)
