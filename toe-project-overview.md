# Практикум ТОЭ — актуальная архитектура, настройка Yandex Cloud и карта изменений

[Единая SVG-схема](toe-project-overview.svg) · Исходный проектный разбор (16.11.2026): [toe-project-analysis.md](toe-project-analysis.md) и [toe-project.svg](toe-project.svg)

![Архитектура практикума ТОЭ, контур Yandex Cloud и карта изменений](toe-project-overview.svg)

---

## 1. Состояние репозитория и веток Git

По состоянию локального репозитория на `main` (`092d847`, 14.12.2026) интеграция с **Yandex Cloud**, **Yandex DataLens** и **Яндекс Метрикой** уже находится в основной ветке:

| Ветка / ссылка | Коммит и дата | Состояние |
|---|---|---|
| `main` (`origin/main`, `HEAD`) | `092d847` (14.12.2026) | Актуальная полная версия: 10 разделов курса, 74 блока, 9 расчётных/лабораторных работ, 18 PDF, редактор курса (`studio.tsx`), 3 витрины DataLens, 14 целей Метрики, `YANDEX-MIGRATION-GUIDE.md`. |
| `origin/feat/teacher-and-student-gui` | `428a96a` (28.11.2026) | Устаревшее ответвление от `282cb28` с альтернативной структурой кабинета преподавателя (`src/teacher/*`). Не содержит курса на 74 блока, миграций `0002`–`0005`, `api/manage.py`, `datalens.py`, стенда `lab.tsx` и руководств переноса в Yandex Cloud. Прямое слияние в `main` конфликтует с новым дизайном и удалило бы текущую функциональность. |
| `282cb28` (историческая база) | `282cb28` (16.11.2026) | Слияние первого прототипа (`19c1b97`) и исходной проектной документации (`fbd2b9a` — `toe-project-analysis.md` + `toe-project.svg`). |

### Количественный срез текущей ветки `main` (`092d847`)

- **Учебный курс ([study.py](prototype/backend/content/study.py)):** 10 разделов (`0`–`7Б`), **74 блока** самопроверки (по 2 вопроса в каждом), **18 PDF-документов** ([materials.json](prototype/backend/content/materials.json): 9 лекций, 5 практик, 4 лабораторные; `py.pdf` закрыт флагом `teacher_only`).
- **Расчётные и лабораторные работы ([three_phase.py](prototype/backend/content/three_phase.py), [practices.py](prototype/backend/content/practices.py)):** **9 работ** (`star_neutral`, `toe-p21`, `toe-p22`, `toe-py`, `toe-pd`, `toe-p51`, `toe-lr1`, `toe-lr8`, `toe-lr14`) по **24 детерминированных варианта** в каждой + предметная сверка по всем 9 топологиям.
- **Backend и БД:** 9 API-роутеров FastAPI (включая 35 эндпоинтов в [manage.py](prototype/backend/api/manage.py)), **25 таблиц** SQLAlchemy ([models.py](prototype/backend/infrastructure/persistence/models.py)), **5 миграций Alembic** (`0001`–`0005`).
- **Тесты и аналитика:** **45 автотестов** (`tests/unit`, `tests/library`, `tests/integration`), **3 SQL-витрины** DataLens, **14 целей** Яндекс Метрики.

---

## 2. Что и где изменилось (16.11.2026 → 14.12.2026)

Развитие `main` от базового прототипа `282cb28` прошло через два крупных коммита:

1. **`3b2f3a1` (12.12.2026)** — *«Redesign the TOE practicum and add course blocks, student analytics and DataLens exports»* (`+7 501 / -457` строк, 85 изменённых файлов): визуальный редизайн + KaTeX, карта курса на 10 разделов и 64 блока, 17 PDF, стенд схем, календарь занятий, миграции `0002`–`0004`, браузерная телеметрия `activity_visits`, сверка `star-abc-v1`, карточка студента, `backend/datalens.py` (2 витрины), `DATALENS.md`, `Start-Preview.ps1`.
2. **`092d847` (14.12.2026)** — *«Add full TOE labs/practices, chapter reader, vector diagram builder, authoring studio, and Yandex Cloud/DataLens integration»* (`+8 224 / -724` строк, 57 изменённых файлов): расширение курса до 74 блоков и 18 PDF (`+p51.pdf`), добавление 8 новых расчётных/лабораторных работ и диагностики по ним, конструктор векторных диаграмм (`vector_builder.tsx`), редактор курса (`studio.tsx` + `api/manage.py`), миграция `0005`, 3-я витрина `reviews`, флаг `--with-grants` в `datalens.py`, 14-я цель Метрики и сквозной гайд [YANDEX-MIGRATION-GUIDE.md](prototype/YANDEX-MIGRATION-GUIDE.md).

### Сводная таблица изменений

| Область | Было (`282cb28`, 16.11.2026) | Стало (`092d847`, 14.12.2026) | Где в коде |
|---|---|---|---|
| **Курс и самопроверка** | Только концепция в `docs/`; в коде 1 топик `star-neutral` | 10 разделов с зависимостями, **74 блока** самопроверки (по 2 вопроса с формулами KaTeX, подсказкой и ссылками на страницы PDF) | [study.py](prototype/backend/content/study.py), [self_check.py](prototype/libs/assessment/self_check.py), [api/study.py](prototype/backend/api/study.py), [study.tsx](prototype/frontend/src/study.tsx) |
| **Расчётные и лабораторные работы** | 1 работа («Звезда», 49 полей, 24 варианта), без предметной сверки | **9 работ × 24 варианта**: добавлены ПЗ 2.1, ПЗ 2.2, ПЗ Y, ПЗ Δ, ПЗ 5.1, ЛР 1, ЛР 8, ЛР 14 + автоматическая сверка по всем 9 топологиям | [practices.py](prototype/backend/content/practices.py), [generators/practices.py](prototype/libs/assessment/generators/practices.py), [star_diagnostics.py](prototype/libs/assessment/star_diagnostics.py), [practice_diagnostics.py](prototype/libs/assessment/practice_diagnostics.py) |
| **Материалы (PDF)** | 2 файла (`lecture-three-phase.pdf`, `lab-11.pdf`) | **18 PDF-файлов** с проверкой SHA-256 и привязкой номеров страниц к блокам; аудит изменений через `course_audit.py` | [materials.json](prototype/backend/content/materials.json), [course_audit.py](prototype/backend/course_audit.py), [prototype/materials/course/](prototype/materials/course/l1.pdf) |
| **Стенд и визуализация** | Только статичный SVG `Signals` на странице входа | **5 режимов стенда схем** (ЛР 1, ЛР 8, 3 опыта ЛР 11, ЛР 14, конструктор векторных диаграмм с экспортом SVG) | [lab.tsx](prototype/frontend/src/lab.tsx), [vector_builder.tsx](prototype/frontend/src/vector_builder.tsx), [signals.tsx](prototype/frontend/src/signals.tsx) |
| **Кабинет преподавателя и authoring** | Просмотр групп и сдач «Звезды» | Календарь занятий, карточка студента, сводка по 74 блокам, **редактор курса** (разделы, блоки, PDF, группы, студенты, варианты, оценки/комментарии) | [studio.tsx](prototype/frontend/src/studio.tsx), [calendar.tsx](prototype/frontend/src/calendar.tsx), [analytics.tsx](prototype/frontend/src/analytics.tsx), [api/manage.py](prototype/backend/api/manage.py), [api/lessons.py](prototype/backend/api/lessons.py) |
| **Наблюдение и аналитика** | Базовые `progress_events` при сдаче расчёта | Снимки открытой вкладки (`activity_visits`, каждые 15 с, пауза 60 с), метрика полноты `coverage`, темп `units_per_min`, 2 CSV-выгрузки | [activity.ts](prototype/frontend/src/activity.ts), [api/activity.py](prototype/backend/api/activity.py), [api/analytics.py](prototype/backend/api/analytics.py), [observations.sql](prototype/backend/infrastructure/persistence/observations.sql), [attempts.sql](prototype/backend/infrastructure/persistence/attempts.sql), [steps.sql](prototype/backend/infrastructure/persistence/steps.sql) |
| **База данных (Alembic)** | Миграция `0001` (17 таблиц) | Миграции `0001`–`0005` (**25 таблиц**): добавлены `study_attempts`, `lessons`, `activity_visits`, `run_diagnostics`, `course_levels`, `course_documents`, `active_topics`, `student_reviews` | [0001](prototype/backend/migrations/versions/0001_initial_toe_schema.py), [0002](prototype/backend/migrations/versions/0002_study_attempts.py), [0003](prototype/backend/migrations/versions/0003_group_lessons.py), [0004](prototype/backend/migrations/versions/0004_activity.py), [0005](prototype/backend/migrations/versions/0005_authoring_and_grades.py) |
| **Yandex Cloud, DataLens и Метрика** | Базовый [DEPLOY-YANDEX.md](prototype/DEPLOY-YANDEX.md) и черновик `METRICS.md` | Сквозной гайд переноса, генератор **3 SQL-витрин DataLens** с `security_barrier` и `--with-grants`, **14 целей Метрики** (с `toe_vector_diagram_used`) | [YANDEX-MIGRATION-GUIDE.md](prototype/YANDEX-MIGRATION-GUIDE.md), [DATALENS.md](prototype/DATALENS.md), [METRICS.md](prototype/METRICS.md), [datalens.py](prototype/backend/datalens.py), [metrika.ts](prototype/frontend/src/metrika.ts) |
| **Локальный запуск и тесты** | Только Docker Compose (`Start-Practicum.ps1`), 7 тестовых файлов | Локальный запуск на SQLite без Docker (`Start-Preview.ps1` и режим `-Examples`), **14 тестовых файлов / 45 тестов** | [Start-Preview.ps1](prototype/Start-Preview.ps1), [preview.py](prototype/backend/preview.py), [preview_examples.py](prototype/backend/preview_examples.py), [prototype/backend/tests/](prototype/backend/tests/integration/conftest.py) |

### Детализация по слоям

#### Библиотеки (`prototype/libs/`)
- [schema.py](prototype/libs/assessment/schema.py) и [checking.py](prototype/libs/assessment/checking.py) — структура шагов/полей (`AnswerSheet`) и проверка числовых ответов (`NumericAnswerChecker`) без привязки к HTTP.
- [self_check.py](prototype/libs/assessment/self_check.py) — модель вопроса самопроверки (`Question`, `choice`, `number`).
- [generators/star.py](prototype/libs/assessment/generators/star.py) и [generators/practices.py](prototype/libs/assessment/generators/practices.py) — детерминированные генераторы по 24 варианта для каждой из 9 работ.
- [star_diagnostics.py](prototype/libs/assessment/star_diagnostics.py) (`star-abc-v1`) и [practice_diagnostics.py](prototype/libs/assessment/practice_diagnostics.py) (`harmonic-v1`, `parallel-rlc-v1`, `delta-abc-v1`, `transient-1st-v1`, `lab1-meas-v1`, `lab8-res-v1`, `lab14-trans-v1`) — неблокирующая справочная сверка сданных расчётов.
- [reverse_benchmark/contracts.py](prototype/libs/reverse_benchmark/contracts.py) — интерфейс `ModelRunner` / `ModelRequest` / `ModelResponse` (в приложении подключён только [DisabledModelRunner](prototype/backend/infrastructure/model_client.py)).

#### Backend (`prototype/backend/`)
- **Слой приложения и домена:** [application/assessment.py](prototype/backend/application/assessment.py) (`AssessmentService`), [domain/assessment.py](prototype/backend/domain/assessment.py) (`Draft` с ревизиями `409 Conflict`), [infrastructure/persistence/assessment_store.py](prototype/backend/infrastructure/persistence/assessment_store.py) (`SqlAssessmentStore` с блокировкой строк в PostgreSQL).
- **9 API-роутеров под `/api` ([main.py](prototype/backend/main.py#L69-L72)):**
  - `system.py` — `/api/health`, `/api/config`, `/api/materials/{material_id}`;
  - `sessions.py` — `/api/auth/login`, `/api/auth/me`, `/api/auth/logout`;
  - `student.py` — `/api/student/home`, выдача варианта, `draft`, `submit`, `rejections`;
  - `teacher.py` — `/api/teacher/home`, `/api/teacher/groups/{group_id}`, `/api/teacher/runs/{run_id}`;
  - `study.py` — список блоков, выдача пары вопросов и проверка ответа;
  - `lessons.py` — расписание занятий группы и привязка блоков/документов;
  - `activity.py` — приём накопительных снимков браузерной сессии `PUT /api/analytics/{group_id}/visits/{visit_id}`;
  - `analytics.py` — карточка студента, сводка группы и CSV-экспорт `attempts.csv` / `steps.csv`;
  - `manage.py` — 35 эндпоинтов управления курсом: разделы (`levels`), блоки (`chunks`), материалы и загрузка PDF (`materials`), группы и назначения (`groups`, `assignments`), студенты и перевод между группами (`students`, `transfer`), предпросмотр оценок (`preview-grade`), варианты и версии тестов (`variants`, `test-versions`), оценки/комментарии (`reviews`), сброс попыток.
- **Слой БД ([models.py](prototype/backend/infrastructure/persistence/models.py)):** 25 таблиц — базовые 17 из `0001` (`subjects`, `teaching_groups`, `users`, `group_memberships`, `login_sessions`, `materials`, `topics`, `lectures`, `practices`, `lecture_blocks`, `practice_materials`, `test_versions`, `assignments`, `variants`, `test_runs`, `attempts`, `progress_events`) + `study_attempts` (`0002`), `lessons` (`0003`), `activity_visits` и `run_diagnostics` (`0004`), `course_levels`, `course_documents`, `active_topics`, `student_reviews` (`0005`).

#### Frontend (`prototype/frontend/src/`)
- [main.tsx](prototype/frontend/src/main.tsx) — маршрутизация кабинетов `/student/*` и `/teacher/*`, форма входа с опциональной демо-панелью (`data?.demo`), переключение групп.
- [study.tsx](prototype/frontend/src/study.tsx) и [formula.tsx](prototype/frontend/src/formula.tsx) — карта разделов, чтение глав, самопроверка с рендером KaTeX.
- [student.tsx](prototype/frontend/src/student.tsx) и [course.tsx](prototype/frontend/src/course.tsx) — прохождение 9 расчётных работ, справочные таблицы расхождений, ведомость преподавателя.
- [lab.tsx](prototype/frontend/src/lab.tsx) и [vector_builder.tsx](prototype/frontend/src/vector_builder.tsx) — виртуальная лаборатория (ЛР 1, ЛР 8, ЛР 11, ЛР 14) и конструктор векторных диаграмм с выгрузкой SVG.
- [studio.tsx](prototype/frontend/src/studio.tsx) — редактор курса, загрузка PDF, управление группами и оценивание.
- [analytics.tsx](prototype/frontend/src/analytics.tsx) — личные результаты студента, сводка по группе, карточка студента и выгрузка CSV.

---

## 3. Полная карта настройки Yandex Cloud

Целевая схема продакшена на Yandex Cloud (подробный регламент в [YANDEX-MIGRATION-GUIDE.md](prototype/YANDEX-MIGRATION-GUIDE.md) и [DEPLOY-YANDEX.md](prototype/DEPLOY-YANDEX.md)):

```text
Браузер (студенты / преподаватель)
   │ HTTPS (443/tcp, Let's Encrypt)
   ▼
Nginx на ВМ Compute Cloud (/etc/nginx/sites-available/practicum)
   │ proxy_pass http://127.0.0.1:8080
   ▼
Docker Compose: web (Nginx SPA + /api/) → backend (FastAPI :8000)
   │ SQL + TLS (6432/5432)                   ▲ read-only SQL views (security_barrier)
   ▼                                         │
Managed Service for PostgreSQL  ◄──────  Yandex DataLens (3 датасета, роль toe_lens_reader)
(или контейнер db на пилоте)
```

### Все переменные окружения

Настраиваются в файле `prototype/.env` (на основе [prototype/.env.example](prototype/.env.example)) и передаются в контейнеры через [prototype/compose.yaml](prototype/compose.yaml):

| Переменная | По умолчанию | Значение для Yandex Cloud | Где читается в коде |
|---|---|---|---|
| `TOE_DEMO` | `1` | **`0`** (отключает демо-кнопки входа и пароль `demo-toe`) | [compose.yaml](prototype/compose.yaml#L28), [main.py](prototype/backend/main.py#L28), [seed.py](prototype/backend/seed.py#L264), [identity.py](prototype/backend/infrastructure/identity.py#L35) |
| `TOE_COOKIE_SECURE` | `0` | **`1`** (передача session cookie только по HTTPS) | [compose.yaml](prototype/compose.yaml#L29), [main.py](prototype/backend/main.py#L29), [sessions.py](prototype/backend/api/sessions.py#L28) |
| `TOE_WEB_BIND` | `127.0.0.1` | **`127.0.0.1`** (контейнер слушает только localhost за внешним Nginx) | [compose.yaml](prototype/compose.yaml#L48) |
| `TOE_WEB_PORT` | `8080` | **`8080`** (должен совпадать с `proxy_pass` на ВМ) | [compose.yaml](prototype/compose.yaml#L48), [host.conf.example](prototype/deploy/nginx/host.conf.example#L7) |
| `POSTGRES_PASSWORD` | `toe-local-only` | Длинный случайный пароль (`openssl rand -hex 24`) | [compose.yaml](prototype/compose.yaml#L7), [database.py](prototype/backend/infrastructure/persistence/database.py#L15) |
| `POSTGRES_USER` / `POSTGRES_DB` / `POSTGRES_HOST` / `POSTGRES_PORT` | `toe` / `toe` / `db` (`localhost`) / `5432` | Используются при работе с контейнером `db` | [compose.yaml](prototype/compose.yaml#L23-L25), [database.py](prototype/backend/infrastructure/persistence/database.py#L14-L18) |
| `DATABASE_URL` | пусто | Строка подключения к **Managed PostgreSQL**, например `postgresql+psycopg://toe:<пароль>@<fqdn>:6432/toe?sslmode=require` (имеет приоритет над `POSTGRES_*`) | [compose.yaml](prototype/compose.yaml#L27), [database.py](prototype/backend/infrastructure/persistence/database.py#L8-L11) |
| `TOE_TEACHER_LOGIN` | `teacher` | Логин преподавателя (1–80 символов) | [compose.yaml](prototype/compose.yaml#L30), [seed.py](prototype/backend/seed.py#L254) |
| `TOE_TEACHER_PASSWORD` | пусто | Пароль преподавателя длиной 12–200 символов | [compose.yaml](prototype/compose.yaml#L31), [seed.py](prototype/backend/seed.py#L255-L259) |
| `TOE_METRIKA_COUNTER_ID` | пусто | Целочисленный ID счётчика (1–15 цифр), отдаётся только студентам | [compose.yaml](prototype/compose.yaml#L32), [main.py](prototype/backend/main.py#L21-L30), [sessions.py](prototype/backend/api/sessions.py#L18) |
| `TOE_MATERIALS_DIR` | `prototype/materials` | Путь к каталогу PDF-файлов на backend | [settings.py](prototype/backend/settings.py#L11-L12), [system.py](prototype/backend/api/system.py#L31) |

### Настройка по каждому узлу

1. **Compute Cloud (ВМ), Docker Compose и инициализация БД**
   - В [compose.yaml](prototype/compose.yaml) поднимаются сервисы `db` (Postgres 16), `backend` (FastAPI) и `web` (Nginx + собранный React).
   - При каждом старте `backend` скрипт [entrypoint.sh](prototype/backend/entrypoint.sh) запускает `alembic -c backend/alembic.ini upgrade head` и `python -m backend.seed`.
   - Списки реальных групп загружаются вне git через CSV (`number,display_name`) командой `python -m backend.seed --roster /private/roster.csv --credentials /private/student-access.csv` ([seed.py](prototype/backend/seed.py#L218-L276)).
   - **Нюанс `compose.yaml`:** у `backend` указано `depends_on: db: condition: service_healthy` ([compose.yaml](prototype/compose.yaml#L33-L35)). При переключении на внешний Managed PostgreSQL через `DATABASE_URL` локальный сервис `db` всё равно будет запускаться (или потребует убрать `depends_on: db`).

2. **DNS, внешний Nginx и HTTPS (Certbot)**
   - Внешний Nginx на ВМ настраивается по шаблону [host.conf.example](prototype/deploy/nginx/host.conf.example): заменяется `server_name` на реальный домен с DNS A-записью на публичный IP ВМ, проксируется на `http://127.0.0.1:8080`, затем `certbot --nginx` выпускает сертификат Let's Encrypt.
   - Внутренний Nginx в контейнере `web` ([default.conf](prototype/deploy/nginx/default.conf)) раздаёт статику React, проксирует `/api/` на `http://backend:8000` и ограничивает `/api/auth/login` (`rate=6r/s burst=24`).
   - В [main.py](prototype/backend/main.py#L37-L48) middleware `origin_and_cache` для всех изменяющих запросов (`POST`/`PUT`/`PATCH`/`DELETE`) сверяет заголовок `Origin` с `Host`, поэтому внешний Nginx обязан передавать `Host $http_host` (уже прописано в `host.conf.example`).

3. **Yandex Managed Service for PostgreSQL**
   - Подключение переключается одной переменной `DATABASE_URL` в [database.py](prototype/backend/infrastructure/persistence/database.py#L8-L11) с `?sslmode=require` (для `sslmode=verify-full` примонтировать корневой сертификат `~/.postgresql/root.crt`).
   - В консоли Yandex Cloud у кластера должна быть включена опция **«Доступ из DataLens»**.

4. **Yandex DataLens (3 защищённые витрины без ПДн)**
   - Генератор [datalens.py](prototype/backend/datalens.py) строит и применяет 3 SQL-представления `WITH (security_barrier=true)` поверх единых запросов [observations.sql](prototype/backend/infrastructure/persistence/observations.sql), [attempts.sql](prototype/backend/infrastructure/persistence/attempts.sql), [steps.sql](prototype/backend/infrastructure/persistence/steps.sql) и [reviews.sql](prototype/backend/infrastructure/persistence/reviews.sql):
     - `toe_attempts_<group_key>` — попытки по 74 блокам теории и 9 работам;
     - `toe_steps_<group_key>` — детализация по шагам расчётов (в DataLens **не соединять JOIN** с `attempts`, чтобы не умножать строки);
     - `toe_reviews_<group_key>` — оценки преподавателя и флаг `has_comment` без текста комментариев.
   - Команда создания представлений и SQL-прав для отдельной группы (подробности в [DATALENS.md](prototype/DATALENS.md)):
     ```sh
     docker compose exec backend python -m backend.datalens --group "TOE-DEMO-01" --apply --with-grants
     ```
   - `group_key` и `student_key` вычисляются как первые 16 hex-символов SHA-256 ([datalens.py](prototype/backend/datalens.py#L20-L22)); ФИО, логины, UUID, ответы и эталоны наружу не выходят.

5. **Яндекс Метрика (14 целей интерфейса)**
   - При непустом `TOE_METRIKA_COUNTER_ID` backend передаёт номер счётчика в `/api/auth/me` и `/api/auth/login` **только для роли `student`** ([sessions.py](prototype/backend/api/sessions.py#L16-L18)).
   - Клиентский модуль [metrika.ts](prototype/frontend/src/metrika.ts) динамически грузит `https://mc.yandex.ru/metrika/tag.js` с `defer: true`, `clickmap: false`, `trackLinks: false`, `webvisor: false` и отправляет 14 целей `reachGoal`:
     - расчёты (6): `toe_test_opened`, `toe_field_filled`, `toe_field_changed`, `toe_step_completed`, `toe_input_rejected`, `toe_test_submitted`;
     - теория и интерфейс (8): `toe_study_opened`, `toe_study_checked`, `toe_study_hint`, `toe_study_retry`, `toe_study_invalid`, `toe_material_opened`, `toe_form_mode_changed`, `toe_vector_diagram_used`.
   - Подробные правила параметров (`exercise`, `topic`, `step`, `field`) описаны в [METRICS.md](prototype/METRICS.md).

### Матрица готовности сервисов Яндекса

| Сервис Яндекса | Статус в `main` | Реализация / точка входа |
|---|---|---|
| **Yandex Compute Cloud (VM + Docker + Nginx)** | Реализовано | [compose.yaml](prototype/compose.yaml), [host.conf.example](prototype/deploy/nginx/host.conf.example), [DEPLOY-YANDEX.md](prototype/DEPLOY-YANDEX.md), [YANDEX-MIGRATION-GUIDE.md](prototype/YANDEX-MIGRATION-GUIDE.md) |
| **Yandex Managed Service for PostgreSQL** | Поддерживается через `DATABASE_URL` | [database.py](prototype/backend/infrastructure/persistence/database.py), миграции `0001`–`0005` |
| **Yandex DataLens** | Реализовано (CLI + SQL views + CSV) | [datalens.py](prototype/backend/datalens.py), [analytics_queries.py](prototype/backend/infrastructure/persistence/analytics_queries.py), [DATALENS.md](prototype/DATALENS.md) |
| **Яндекс Метрика** | Реализовано (14 целей, опционально) | [metrika.ts](prototype/frontend/src/metrika.ts), [sessions.py](prototype/backend/api/sessions.py), [METRICS.md](prototype/METRICS.md) |
| **Yandex AI Studio** | Заглушка (в коде выключено) | [DisabledModelRunner](prototype/backend/infrastructure/model_client.py) в [main.py](prototype/backend/main.py#L26-L27); спецификация: [yandex-models.md](docs/03-architecture/integrations/yandex-models.md) |
| **Yandex Object Storage** | Не подключено (локальные PDF) | [material_file()](prototype/backend/api/system.py#L25-L35) отдаёт файлы с диска через `FileResponse`; спецификация: [yandex-object-storage.md](docs/03-architecture/integrations/yandex-object-storage.md) |
| **Яндекс ID (OAuth)** | Не подключено | Локальные логин/пароль `scrypt` и cookie-сессии в [identity.py](prototype/backend/infrastructure/identity.py) |

---

## 4. Локальный запуск и тесты

- **Быстрый предпросмотр без Docker (SQLite):** [Start-Preview.ps1](prototype/Start-Preview.ps1) поднимает виртуальное окружение `private/preview-venv`, собирает фронтенд и запускает [preview.py](prototype/backend/preview.py) на `http://127.0.0.1:8765/`. Флаг `-Examples` запускает стенд с синтетическими результатами ([preview_examples.py](prototype/backend/preview_examples.py)) на `http://localhost:8766/`. В обоих режимах внешний счётчик Метрики отключён.
- **Локальный Docker Compose:** [Start-Practicum.ps1](prototype/Start-Practicum.ps1) проверяет Docker Desktop, поднимает `db`/`backend`/`web` и проверяет `/api/health`.
- **Автотесты (45 тестов в 14 файлах):**
  - `tests/unit/` (15 тестов): аудит курса, контент, ревизии черновиков, диагностика «Звезды» и 8 новых работ, самопроверка;
  - `tests/library/` (4 теста): числовой чекер и генератор вариантов «Звезды»;
  - `tests/integration/` (26 тестов): API-маршруты, самопроверка, уроки, аналитика/DataLens, CRUD `manage.py`, конкурентная выдача и сдача на PostgreSQL 16 (профиль `tests` в `compose.yaml` с `TOE_TEST_POSTGRES=1`).

---

## 5. Операционный чек-лист переноса в Yandex Cloud

1. **Переменная БД и `compose.yaml`:** при использовании Managed PostgreSQL задайте `DATABASE_URL` с `?sslmode=require` и уберите (или переопределите) `depends_on: db` в [compose.yaml](prototype/compose.yaml#L33-L35), чтобы не поднимать неиспользуемый контейнер `db`.
2. **Боевые флаги безопасности:** установите `TOE_DEMO=0`, `TOE_COOKIE_SECURE=1`, сгенерируйте длинные пароли для `POSTGRES_PASSWORD` и `TOE_TEACHER_PASSWORD` (12–200 символов). Убедитесь, что `py.pdf` остаётся под `teacher_only=True`.
3. **Сетевая изоляция и Nginx:** в VPC Security Groups откройте только `22/tcp` (с вашего IP), `80/tcp` и `443/tcp` (`0.0.0.0/0`); порты `8080`, `8000`, `5432` оставьте закрытыми. Проверьте `sudo certbot renew --dry-run`.
4. **Проверка прав `toe_lens_reader`:** после выполнения `backend.datalens --apply --with-grants` убедитесь под ролью `toe_lens_reader`, что доступны только три представления `toe_*_<group_key>`, а таблицы `users`, `login_sessions`, `attempts`, `test_runs`, `study_attempts` и `activity_visits` недоступны на чтение.
5. **Обслуживание и бэкапы:** списки студентов (`private/roster.csv`) и файлы выданных паролей держите вне git с правами `700`/`600`. Перед каждым обновлением снимайте дамп `pg_dump -Fc`, а после изменения состава блоков/работ повторно прогоняйте `python -m backend.datalens --group <код> --apply` для каждой группы.
