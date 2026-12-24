"""Render or install two read-only, group-scoped DataLens views. No network access to Yandex."""
import argparse
from uuid import UUID

from sqlalchemy import select

from .infrastructure.persistence.analytics_queries import PUBLIC, public_key, query
from .infrastructure.persistence.database import create_database
from .infrastructure.persistence.models import TeachingGroup


def view_name(dataset: str, group_id: UUID):
    return f"toe_{dataset}_{public_key(group_id)}"


def view_sql(dataset: str, group_id: UUID) -> str:
    # Only internal constants, validated UUIDs and a fixed column list enter the DDL.
    sql = query(dataset, "postgresql", f"CAST('{group_id}' AS uuid)")
    return f"""CREATE OR REPLACE VIEW {view_name(dataset, group_id)} WITH (security_barrier=true) AS
SELECT '{public_key(group_id)}'::text AS group_key,
       left(encode(sha256(convert_to('{group_id.hex}:' || replace(x.student_id::text,'-',''), 'UTF8')), 'hex'),16)
           AS student_key,
       {', '.join('x.' + k for k in PUBLIC[dataset])}
FROM (
{sql}
) x"""


def main():
    parser = argparse.ArgumentParser(description="Сформировать SQL для отдельной учебной группы.")
    parser.add_argument("--group", required=True, help="Код группы из кабинета")
    parser.add_argument("--apply", action="store_true", help="Создать или обновить все представления в текущей PostgreSQL")
    parser.add_argument("--with-grants", action="store_true", help="Вывести SQL для роли чтения и GRANT SELECT")
    parser.add_argument("--role", default="toe_lens_reader", help="Имя роли PostgreSQL для GRANT SELECT")
    args = parser.parse_args()
    engine, sessions = create_database()
    try:
        with sessions.begin() as db:
            group_id = db.scalar(select(TeachingGroup.id).where(TeachingGroup.code == args.group))
            if not group_id:
                parser.error("Группа не найдена.")
            if args.apply and engine.dialect.name != "postgresql":
                parser.error("Для установки нужна PostgreSQL.")
            created = []
            for dataset in PUBLIC:
                sql = view_sql(dataset, group_id)
                name = view_name(dataset, group_id)
                created.append(name)
                if args.apply:
                    db.connection().exec_driver_sql(sql, execution_options={"no_parameters": True})
                    print(name)
                else:
                    print(sql + ";")
            if args.with_grants:
                role = args.role
                views = ", ".join(f"public.{v}" for v in created)
                print(
                    f"\n-- Права чтения для Яндекс DataLens\n"
                    f"CREATE ROLE {role} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;\n"
                    f"GRANT CONNECT ON DATABASE toe TO {role};\n"
                    f"GRANT USAGE ON SCHEMA public TO {role};\n"
                    f"GRANT SELECT ON {views} TO {role};"
                )
    finally:
        engine.dispose()


if __name__ == "__main__":
    main()
