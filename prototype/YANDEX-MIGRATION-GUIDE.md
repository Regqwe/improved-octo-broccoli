# Перенос практикума ТОЭ в инфраструктуру Яндекс Cloud

Единый сквозной гайд переноса локального проекта `prototype` на **Yandex Compute Cloud**, **Managed Service for PostgreSQL**, **Nginx + HTTPS**, **Yandex DataLens** и **Яндекс Метрику**.

Связанные инструкции: [DataLens и витрины](DATALENS.md) · [События Метрики](METRICS.md) · [Базовое развёртывание](DEPLOY-YANDEX.md)

---

## Архитектура в облаке

```text
Браузер (студенты / преподаватель)
   │  HTTPS (443/tcp, Let's Encrypt)
   ▼
Nginx на ВМ Compute Cloud
   │  proxy_pass 127.0.0.1:8080
   ▼
Docker Compose (web Nginx + React dist → backend FastAPI :8000)
   │  SQL / TLS (5432 / 6432)                 ▲  read-only SQL views (security_barrier)
   ▼                                          │
Managed Service for PostgreSQL  ◄──────  Yandex DataLens (3 датасета)
(или контейнер `db` на пилоте)
```

---

## Шаг 1. Подготовка ВМ и Docker в Yandex Cloud

1. Создайте виртуальную машину в **Yandex Compute Cloud** (Ubuntu 24.04/22.04 LTS, от 2 vCPU / 4 ГБ RAM, публичный IPv4, ваш SSH-ключ).
2. В группе безопасности (**VPC Security Groups**) откройте:
   - входящие `22/tcp` — только с вашего IP;
   - входящие `80/tcp`, `443/tcp` — `0.0.0.0/0` для посетителей и Certbot.
   - порты `8080`, `8000`, `5432` **не открывайте** наружу.
3. Установите на ВМ Docker Engine, Compose, Nginx и Certbot:
   ```sh
   sudo apt update
   sudo apt install -y nginx certbot python3-certbot-nginx
   ```
   (Docker и `docker compose` — по официальному пакету `docker-ce docker-ce-cli containerd.io docker-compose-plugin`).

---

## Шаг 2. Перенос кода и конфигурация окружения

1. С локальной машины перенесите каталог `prototype/` на ВМ (без временных каталогов `private/`, `private/preview-venv/`, `frontend/node_modules/`, `frontend/dist/`), например через `rsync` или `scp`.
2. Перейдите в `prototype/` на сервере и создайте `.env`:
   ```sh
   cp .env.example .env
   chmod 600 .env
   ```
3. Задайте боевые переменные в `.env` (сгенерируйте пароли через `openssl rand -hex 24`):
   ```env
   TOE_DEMO=0
   TOE_COOKIE_SECURE=1
   TOE_WEB_BIND=127.0.0.1
   TOE_WEB_PORT=8080
   POSTGRES_PASSWORD=<длинный-случайный-пароль>
   TOE_TEACHER_LOGIN=teacher
   TOE_TEACHER_PASSWORD=<пароль-от-12-до-200-символов>
   TOE_METRIKA_COUNTER_ID=
   # Для Managed Service for PostgreSQL укажите строку подключения с SSL:
   # DATABASE_URL=postgresql+psycopg://toe:<пароль>@<fqdn-хоста-mdb>:6432/toe?sslmode=require
   ```

> **Важно про PDF и Yandex Object Storage:** все 18 PDF-материалов (`materials/course/*.pdf`, `materials/*.pdf`) уже включены в образ backend и раздаются с контролем доступа (`teacher_only` для `py.pdf`, сессионная проверка через `/api/materials/{id}`). Если позже вынесете крупные файлы в бакет **Yandex Object Storage**, отдавайте их через подписанные ссылки только из API после проверки прав, сохраняя `py.pdf` закрытым от студентов.

---

## Шаг 3. База данных (Managed PostgreSQL или Compose `db`)

### Вариант А · Старт на Compose (`db` внутри ВМ)
```sh
docker compose up --build -d --wait
curl -fsS http://127.0.0.1:8080/api/health
```
При старте `backend/entrypoint.sh` автоматически прогоняет миграции Alembic, заполняет **74 блока самопроверки** (`study.py`), **18 PDF-материалов** и **9 расчётных работ × 24 варианта** (`star_neutral`, `toe-p21`, `toe-p22`, `toe-py`, `toe-pd`, `toe-p51`, `toe-lr1`, `toe-lr8`, `toe-lr14`).

### Вариант Б · Переход на Yandex Managed Service for PostgreSQL (для DataLens)
1. Создайте кластер PostgreSQL 16 в **Yandex Managed Service for PostgreSQL** с включённой опцией **«Доступ из DataLens»**.
2. Создайте базу данных `toe` и владельца `toe`.
3. Передайте `DATABASE_URL` в `.env` (`sslmode=require`, при необходимости примонтируйте корневой сертификат `~/.postgresql/root.crt` для `sslmode=verify-full`) и запустите `docker compose up --build -d backend web` (без сервиса `db` или оставив `DATABASE_URL` приоритетной переменной в `compose.yaml`).

---

## Шаг 4. Домен, Nginx и HTTPS

1. Добавьте A-запись DNS домена (например, `practicum.example.org`) на публичный IP вашей ВМ.
2. Установите конфиг сайта из репозитория:
   ```sh
   sudo install -m 644 deploy/nginx/host.conf.example /etc/nginx/sites-available/practicum
   sudo nano /etc/nginx/sites-available/practicum   # замените server_name на свой домен
   sudo ln -s /etc/nginx/sites-available/practicum /etc/nginx/sites-enabled/practicum
   sudo nginx -t && sudo systemctl reload nginx
   sudo certbot --nginx -d practicum.example.org
   ```
3. Проверьте `https://<ваш-домен>/api/health` → `{"status":"ok"}`.

---

## Шаг 5. Импорт реальной группы и выдача паролей

Список студентов хранится вне git в CSV UTF-8 формата `number,display_name` (номера `1..20`, реальные ФИО). Скопируйте файл на ВМ в защищённый каталог `private/`:
```sh
mkdir -p private && chmod 700 private
docker compose run --rm -T --user "$(id -u):$(id -g)" \
  --volume "$(pwd)/private:/private" --entrypoint python backend \
  -m backend.seed --roster /private/roster.csv --credentials /private/student-access.csv
```
Дополнительные группы и их расписание/назначения удобно создавать прямо в интерфейсе преподавателя (`/teacher/groups`, `/teacher/studio`).

---

## Шаг 6. Подключение Яндекс DataLens (3 витрины без ПДн)

Для каждой учебной группы (например `TOE-DEMO-01`) сгенерируйте и примените 3 защищённых SQL-представления (`WITH (security_barrier=true)`) и права чтения для роли `toe_lens_reader`:

```sh
docker compose exec backend python -m backend.datalens --group "TOE-DEMO-01" --apply --with-grants
```

Команда создаст/обновит 3 представления:
1. `toe_attempts_<group_key>` — попытки по всем **74 блокам теории** и **9 расчётным работам** (`kind`, `topology`, `doc_kind`, `test_key`, `revision`, `passed`, `checked`, `quality_pct`, `active_ms`, `coverage`, `first_error` и т.д.).
2. `toe_steps_<group_key>` — детализация по каждому шагу расчётных работ (`step_number`, `step_key`, `step_title`, `checked`, `passed`, `error_fields`, `active_ms`, `coverage`).
3. `toe_reviews_<group_key>` — итоговые и поэлементные оценки преподавателя (`kind`, `target_key`, `grade`, `has_comment`, `updated_at`) без текста комментариев и без ФИО.

Далее скопируйте выведенный блок `CREATE ROLE toe_lens_reader ...; GRANT SELECT ON ...` и выполните в вашей PostgreSQL. Затем в **Yandex DataLens** создайте:
- подключение к Managed PostgreSQL под пользователем `toe_lens_reader` (с TLS);
- **3 отдельных датасета** (по одному на представление; **не делайте JOIN** `attempts` и `steps`, чтобы не размножить строки);
- 4 вкладки дашборда: **Группа (теория)**, **Расчёты и лабы (`doc_kind` / `topology`)**, **Студент**, **Оценки (`reviews`)**. Подробные формулы вычисляемых полей см. в [DATALENS.md](DATALENS.md).

---

## Шаг 7. Подключение Яндекс Метрики

1. Создайте отдельный счётчик в Яндекс Метрике (без Вебвизора, карты кликов и автоцелей).
2. Создайте **14 целей** типа «Целевое событие» по таблице из [METRICS.md](METRICS.md) (включая `toe_vector_diagram_used` для конструктора векторных диаграмм и `exercise` с реальным кодом схемы — `study`, `star_neutral`, `harmonic_signal`, `parallel_rlc_bridge`, `delta_load`, `transient_first_order`, `lab1_measurements`, `lab8_resonance`, `lab14_transients`).
3. Пропишите номер счётчика в `.env`:
   ```env
   TOE_METRIKA_COUNTER_ID=<ваш_id>
   ```
   и перезапустите backend: `docker compose up -d backend`.

---

## Шаг 8. Резервное копирование и обновление курса

Перед каждым обновлением контента или кода снимайте бинарный дамп базы:
```sh
umask 077
docker compose exec -T db pg_dump -U toe -d toe -Fc > "private/backup-$(date +%F-%H%M).dump"
docker compose up --build -d --wait
```
Если в курсе появились новые блоки самопроверки или новые работы, переустановите представления DataLens для каждой группы:
```sh
docker compose exec backend python -m backend.datalens --group "TOE-DEMO-01" --apply
```
