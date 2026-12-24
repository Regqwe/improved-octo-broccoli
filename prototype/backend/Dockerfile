FROM python:3.14-slim-bookworm AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 TOE_MATERIALS_DIR=/app/materials
WORKDIR /app
COPY backend/requirements.txt ./backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt \
    && useradd --system --uid 10001 --no-create-home app
COPY backend/__init__.py backend/main.py backend/settings.py backend/seed.py backend/datalens.py backend/datalens_embed.py backend/course_audit.py backend/alembic.ini backend/entrypoint.sh ./backend/
COPY backend/api ./backend/api
COPY backend/application ./backend/application
COPY backend/domain ./backend/domain
COPY backend/infrastructure ./backend/infrastructure
COPY backend/content ./backend/content
COPY backend/migrations ./backend/migrations
COPY libs ./libs
COPY materials /app/materials

USER app
EXPOSE 8000
ENTRYPOINT ["/bin/sh", "/app/backend/entrypoint.sh"]
CMD ["uvicorn", "backend.main:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log"]

FROM runtime AS tests
USER root
COPY backend/requirements-dev.txt ./backend/requirements-dev.txt
RUN pip install --no-cache-dir -r backend/requirements-dev.txt
COPY backend/pytest.ini ./backend/pytest.ini
COPY backend/tests ./backend/tests
USER app
ENTRYPOINT ["python", "-m", "pytest"]
CMD ["-q", "-p", "no:cacheprovider", "backend/tests"]

FROM runtime AS app
