# Приватное встраивание Яндекс DataLens (JWT PS256)

Интеграция встроена в сайт без изменения PostgreSQL и существующих представлений (`toe_attempts_<group_key>`, `toe_steps_<group_key>`, `toe_reviews_<group_key>`) для основной группы **TOE-DEMO-01** (`group_key = <group_key>`).

## Как работает защита и лимиты

- Бэкенд подписывает короткоживущий JWT алгоритмом **PS256** (`PyJWT` + `cryptography`) с payload:
  `{"embedId": "...", "dlEmbedService": "YC_DATALENS_EMBEDDING_SERVICE_MARK", "iat": ..., "exp": ..., "params": ...}`.
- Токен передаётся во фрагменте URL (`https://datalens.ru/embeds/dash?_theme=light&_lang=ru#dl_embed_token=<JWT>`), чтобы он не попадал в логи прокси-сервера.
- Разграничение прав выполняется на бэкенде:
  - `GET /api/analytics/{group_id}/datalens/embed/group` — только для преподавателя.
  - `GET /api/analytics/{group_id}/datalens/embed/students/{student_id}` — только для преподавателя.
  - `GET /api/analytics/{group_id}/datalens/embed/me` — для студента, параметр `student_key` вычисляется на сервере из текущей сессии и фиксируется подписью JWT.
- Дашборды на сайте **не загружаются автоматически** при открытии страницы — только по нажатию кнопки «Открыть дашборд DataLens». Это экономит бесплатный лимит (2 000 запросов в месяц на 1 рабочее место).

## Шаг 1. Настройка ключей и embeds в DataLens

Откройте воркбук [toe](https://datalens.ru/workbooks/<workbook-id>) от имени администратора воркбука:

1. Перейдите в настройки **Embedding** (встраивание) воркбука и создайте пару ключей (получите **приватный ключ** в формате PEM).
2. Создайте первый embed для дашборда **«Обзор группы»** (`https://datalens.ru/<group-dashboard-id>`):
   - приватные параметры не требуются;
   - скопируйте выданный `embedId` → `TOE_DATALENS_GROUP_EMBED_ID`.
3. Создайте второй embed для дашборда **«Прогресс студента»** (`https://datalens.ru/<student-dashboard-id>`):
   - в разделе **Приватные параметры** (`privateParams`) обязательно добавьте `student_key`;
   - без этого студент смог бы переключиться на другого одногруппника;
   - скопируйте выданный `embedId` → `TOE_DATALENS_STUDENT_EMBED_ID`.

## Шаг 2. Переменные окружения на сервере

В `<project-dir>/prototype/.env` (права `chmod 600 .env`, не коммитить в git) задайте:

```env
TOE_DATALENS_EMBED_GROUP_KEY=<group_key>
TOE_DATALENS_GROUP_EMBED_ID=<embedId-обзора-группы>
TOE_DATALENS_STUDENT_EMBED_ID=<embedId-прогресса-студента>
TOE_DATALENS_EMBED_BASE_URL=https://datalens.ru/embeds/dash
TOE_DATALENS_EMBED_TTL_SECONDS=600

# Выберите ОДИН вариант передачи приватного ключа:
# 1) В одну строку с экранированными \n
TOE_DATALENS_EMBED_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----"
# 2) Или путь к примонтированному в контейнер файлу ключа
# TOE_DATALENS_EMBED_PRIVATE_KEY_FILE=/run/secrets/datalens_embed.pem
```

После сохранения перезапустите backend:

```sh
docker compose up --build -d backend
```

## Шаг 3. Проверка

1. Преподаватель → раздел **«Аналитика DataLens»** (`/teacher/datalens`): нажмите «Открыть дашборд DataLens» у блока «Обзор группы», затем выберите студента и откройте «Прогресс студента».
2. Карточка студента (`/teacher/group/students/:id`) и личный кабинет студента (`/student/profile`): блок «Аналитика DataLens · Прогресс студента» подставляет `student_key` автоматически (у студента при ненастроенных ключах или в неподключённой группе блок скрыт).
