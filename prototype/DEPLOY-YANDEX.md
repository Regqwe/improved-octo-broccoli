# Развёртывание в Яндекс Cloud и подключение Nginx

Схема на одной виртуальной машине: **Интернет → Nginx на ВМ с HTTPS → Docker Compose на `127.0.0.1:8080` → React и FastAPI → PostgreSQL**. Для первого запуска нужны виртуальная машина, SSH-ключ и домен, указывающий на её публичный IP.

## 1. Подготовьте машину

Создайте Linux-ВМ в Compute Cloud. Для пилота можно начать с Ubuntu, 2 vCPU и 4 ГБ памяти. Добавьте SSH-ключ и публичный IP. В группе безопасности откройте `22/tcp` для своего IP, `80/tcp` и `443/tcp` для посетителей. Контейнерный порт `8080`, API `8000` и PostgreSQL `5432` остаются внутренними. [Создание ВМ](https://yandex.cloud/en/docs/compute/operations/vm-create/create-linux-vm)

Установите Docker Engine с плагинами Buildx и Compose по [инструкции Docker для Ubuntu](https://docs.docker.com/engine/install/ubuntu/). Затем установите Nginx и Certbot:

```sh
sudo apt update
sudo apt install -y nginx certbot python3-certbot-nginx
docker compose version
```

Если Docker доступен только администратору, выполняйте команды Docker с `sudo`.

## 2. Запустите проект

Перенесите на ВМ папку `prototype` без каталогов `.venv`, `frontend/node_modules`, `frontend/dist` и `private`. Перейдите в неё на сервере:

```sh
cp .env.example .env
chmod 600 .env
nano .env
```

Задайте `TOE_DEMO=0`, `TOE_COOKIE_SECURE=1`, `TOE_WEB_BIND=127.0.0.1` и `TOE_WEB_PORT=8080`. Укажите длинные разные значения для `POSTGRES_PASSWORD` и `TOE_TEACHER_PASSWORD`. Для генерации можно дважды запустить `openssl rand -hex 24`. Логин преподавателя задаётся `TOE_TEACHER_LOGIN`. Поле счётчика можно заполнить позже по [инструкции по Метрике](METRICS.md). Для учебной аналитики подготовлены [два представления DataLens с ограничением по группе](DATALENS.md). Их установка и выдача прав выполняются отдельно после согласования доступа.

```sh
docker compose up --build -d --wait
docker compose ps
curl -fsS http://127.0.0.1:8080/api/health
```

Готовый API возвращает `{"status":"ok"}`. При ошибке посмотрите `docker compose logs --tail=100 backend db web`.

## 3. Подключите домен и HTTPS

Создайте у домена запись `A` на публичный IP машины. Укажите свой домен вместо `practicum.example.org` в конфигурации и проверьте, что порт в `proxy_pass` совпадает с `TOE_WEB_PORT`. [Настройка DNS в Яндекс Cloud](https://yandex.cloud/ru/docs/dns/quickstart)

```sh
sudo install -m 644 deploy/nginx/host.conf.example /etc/nginx/sites-available/practicum
sudoedit /etc/nginx/sites-available/practicum
sudo ln -s /etc/nginx/sites-available/practicum /etc/nginx/sites-enabled/practicum
sudo nginx -t
sudo systemctl reload nginx
sudo certbot --nginx -d practicum.example.org
```

В последней команде также замените домен. Откройте `https://ваш-домен/api/health`, затем войдите с логином преподавателя. После включения HTTPS проверьте автоматическое обновление сертификата командой `sudo certbot renew --dry-run`. Контейнерный Nginx внутри Compose сам раздаёт React и проксирует `/api/` к FastAPI.

## 4. Загрузите состав группы и выдайте доступы

Для пилота используется CSV в UTF-8 с заголовком `number,display_name`. Подготовленный список из диапазона `Лист1!A4:B23` по рабочему проекту переносится отдельно по SSH. На сервере держите его в каталоге `private` с ограниченным доступом. Команда связывает ФИО с номерами `1–20`, обновляет псевдонимы и создаёт индивидуальные пароли для новых учеников.

```sh
mkdir -p private
chmod 700 private
# Поместите CSV в private/roster.csv перед запуском импорта.
docker compose run --rm -T --user "$(id -u):$(id -g)" \
  --volume "$(pwd)/private:/private" --entrypoint python backend \
  -m backend.seed --roster /private/roster.csv --credentials /private/student-access.csv
```

Файл доступа содержит номера, логины и пароли только для новых учётных записей. Передайте каждому его собственную строку по принятому в группе каналу. Повторный импорт требует новое имя файла доступа и сохраняет ранее выданные пароли.

## 5. Обновление и резервная копия

Перед обновлением сохраните копию базы в `private`, затем обновите файлы приложения. При запуске backend применяет новые миграции Alembic.

```sh
umask 077
docker compose exec -T db pg_dump -U toe -d toe -Fc > private/practicum-backup.dump
docker compose up --build -d
curl -fsS http://127.0.0.1:8080/api/health
```

`docker compose down` останавливает проект и сохраняет том базы. Команда `docker compose down -v` удаляет том с результатами, поэтому подходит только для намеренного сброса демонстрации. Для будущего переноса на Managed PostgreSQL предусмотрена переменная `DATABASE_URL`. При переходе настройте TLS, перенесите данные и уберите зависимость от локального сервиса `db`. [Подключение к Managed PostgreSQL](https://yandex.cloud/ru/docs/managed-postgresql/operations/connect/index)
