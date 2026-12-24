"""Compare the selected Obsidian course folder and generate the methodical review register."""
import argparse
from hashlib import sha256
from pathlib import Path

from .content.study import CHUNKS, LEVELS, SOURCES
from .settings import materials_root


def changes(vault: Path | None):
    folder = vault / "ТОЭ_справочные_материалы" if vault else None
    known = set()
    for key, doc in SOURCES.items():
        files = [(materials_root() / doc["key"], doc["sha256"], "проект")]
        if folder:
            pdf = folder / doc["pdf"]
            md = pdf.with_name(doc["md"])
            files.extend([(pdf, doc["sha256"], "Lumana"), (md, doc["md_sha256"], "Lumana")])
            known.update((pdf, md))
        for file, digest, origin in files:
            issue = ""
            if not file.is_file():
                issue = "нет файла"
            elif sha256(file.read_bytes()).hexdigest() != digest:
                issue = "изменился"
            if issue:
                linked = ", ".join(c.slug for c in CHUNKS if key in c.pages)
                yield f"{origin} · {doc['code']} · {file.name} · {issue} → {linked}"
    if folder:
        for path in sorted(folder.rglob("*")):
            if path.suffix.lower() in {".pdf", ".md"} and path.is_file() and path not in known:
                yield f"Lumana · новый файл вне каталога · {path.relative_to(folder)}"


def plural(n: int, one: str, few: str, many: str) -> str:
    rem100 = n % 100
    rem10 = n % 10
    if 11 <= rem100 <= 14:
        return many
    if rem10 == 1:
        return one
    if 2 <= rem10 <= 4:
        return few
    return many


def register():
    questions = [q for c in CHUNKS for q in (c.a, c.b)]
    choices = sum(bool(q.choices) for q in questions)
    lines = [
        "# Реестр учебных блоков ТОЭ",
        "",
        f"В выпуске {len(CHUNKS)} {plural(len(CHUNKS), 'блок', 'блока', 'блоков')} и {len(questions)} {plural(len(questions), 'задание', 'задания', 'заданий')}. Числовой ответ нужен в {len(questions)-choices} заданиях, выбор одного варианта — в {choices}.",
        "Номер страницы отсчитывается от начала PDF. Проверяйте знак, единицу, допуск, соответствие рисунку и то, что обе задачи измеряют один навык. Ключи и разборы доступны в кабинете преподавателя.",
        "",
        "Для замечания укажите код, редакцию, номер вопроса, страницу и предлагаемое исправление. Реестр формируется из кода курса. Решения о допуске ведите отдельно, чтобы сохранить их при пересборке.",
        "",
        "[План внедрения](plan.md) · [Содержание блоков](../../prototype/backend/content/study.py) · [Каталог источников](../../prototype/backend/content/materials.json)",
        "",
        "## Источники",
        "",
        "| Код | Документ | Страниц | Блоков | Доступ к PDF |",
        "|---|---|---:|---:|---|",
    ]
    for key, doc in SOURCES.items():
        access = "Преподаватель" if key == "py" else "Группа"
        count = sum(key in c.pages for c in CHUNKS)
        lines.append(f"| {doc['code']} | {doc['title']} | {doc['pages']} | {count} | {access} |")
    lines += ["", "Один блок может встречаться в нескольких документах. ПЗ Y и ПЗ Δ определены по схеме и параграфу на первой странице. В хранилище их имена перепутаны."]
    for level in LEVELS:
        lines += ["", f"## {level.id} · {level.title}", "",
                  "Предыдущие разделы — " + (", ".join(level.requires) if level.requires else "начало курса") + "."]
        if level.note:
            lines += ["", level.note]
        for c in CHUNKS:
            if c.level != level.id:
                continue
            refs = " · ".join(f"{SOURCES[key]['code']}, с. {page}" for key, page in c.pages.items())
            lines += ["", f"### {c.title}", "", f"`{c.slug}` · редакция {c.revision} · {refs}", ""]
            for i, q in enumerate((c.a, c.b), 1):
                check = "выбор" if q.choices else "число"
                if q.unit:
                    check += f", {q.unit}"
                if q.tolerance != "0":
                    check += " ±" + q.tolerance.replace(".", ",")
                lines.append(f"{i}. {q.prompt} *({check})*")
    return "\n".join(lines) + "\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--vault", type=Path, help="Корень хранилища Lumana, только для чтения")
    parser.add_argument("--write-register", action="store_true", help="Обновить реестр в docs/07-implementation")
    args = parser.parse_args()
    problems = list(changes(args.vault))
    if problems:
        print("\n".join(problems))
        raise SystemExit(1)
    print(f"PDF проекта: {len(SOURCES)}. Блоков: {len(CHUNKS)}. Расхождений нет.")
    if args.vault:
        print(f"В хранилище проверено {len(SOURCES)} пар PDF и Markdown.")
    if args.write_register:
        target = Path(__file__).resolve().parents[2] / "docs" / "07-implementation" / "register.md"
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(register(), encoding="utf-8", newline="\n")
        print(target)


if __name__ == "__main__":
    main()
