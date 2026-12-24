-- PostgreSQL. Только чтение. Выполнять по одному с разрешённым доступом.
-- В DataLens прямой DashSQL отключён. Эти проверки не запускались в облаке.
-- Для другой группы замените имя представления во всех запросах.
-- 1. Проверить охват версий и отличить сдачи от строк без попыток.
SELECT current_version, kind, status, count(*) AS rows_total,
       count(number) AS attempts, count(DISTINCT student_key) AS students,
       sum(latest_submitted) AS submitted_items
FROM public.toe_attempts_<group_key>
GROUP BY current_version, kind, status
ORDER BY current_version DESC, kind, status;

-- 2. Сверка группового графика и предлагаемых показателей по всем версиям.
-- Для текущего курса добавьте WHERE current_version = 1 перед GROUP BY.
SELECT student_key, sum(latest) AS items, sum(latest_submitted) AS submitted_items,
       round(100.0 * sum(latest_submitted) / nullif(sum(latest), 0), 2) AS coverage_pct,
       round(100.0 * sum(passed) FILTER (WHERE latest_submitted = 1 AND checked > 0)
             / nullif(sum(checked) FILTER (WHERE latest_submitted = 1 AND checked > 0), 0), 2) AS weighted_pct
FROM public.toe_attempts_<group_key>
GROUP BY student_key
ORDER BY submitted_items DESC, student_key;

-- 3. Динамика. Сверьте часовой пояс PostgreSQL и DataLens.
SELECT student_key, date_trunc('minute', submitted_at) AS minute_start,
       sum(first_submitted) AS first_submissions, count(*) AS all_submissions
FROM public.toe_attempts_<group_key>
WHERE status = 'submitted'
GROUP BY student_key, date_trunc('minute', submitted_at)
ORDER BY student_key, minute_start;

-- 4. Для индивидуальной проверки задайте student_key в фильтре до группировки.
SELECT title, sum(visits) AS visits, sum(corrected) AS corrected,
       sum(repeated_error) AS repeated_error
FROM public.toe_attempts_<group_key>
GROUP BY title
ORDER BY title;

-- 5. Проверка исходных значений строк таблицы.
SELECT student_key, title, submitted_at, number, quality_pct,
       calendar_ms / 60000.0 AS calendar_minutes, coverage, active_ms / 60000.0 AS active_minutes
FROM public.toe_attempts_<group_key>
WHERE status = 'submitted'
ORDER BY student_key, submitted_at, title;
