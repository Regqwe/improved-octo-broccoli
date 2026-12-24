#!/bin/sh
set -eu

alembic -c backend/alembic.ini upgrade head
python -m backend.seed
exec "$@"
