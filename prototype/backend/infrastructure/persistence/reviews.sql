-- Depersonalized teacher review grades per group and student (for DataLens).
WITH roster AS (
    SELECT m.group_id, m.user_id AS student_id
    FROM group_memberships m JOIN users u ON u.id=m.user_id
    WHERE u.role='student' AND m.group_id={group} {student}
)
SELECT m.student_id,
       r.kind,
       r.target_key,
       r.grade,
       CASE WHEN length(trim(COALESCE(r.comment, ''))) > 0 THEN 1 ELSE 0 END AS has_comment,
       r.updated_at
FROM student_reviews r
JOIN roster m ON m.group_id=r.group_id AND m.student_id=r.student_id
