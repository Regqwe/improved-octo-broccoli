# Документация проекта ТОЭ

Проект связывает проверку учебных работ с исследованием того, как использование ИИ связано с вниманием студента. Материалы темы, версия вопроса и наблюдения одного прохождения дают проверяемую цепочку от условия до строки датасета и отчёта преподавателя.

В проекте есть работающий локальный кабинет и спецификации дальнейшего развития. Первый сценарий включает одного преподавателя, одну группу и расчёт «Звезда». Учебные блоки уже доступны для самопроверки. Параметры вариантов, эталоны, шкалы и правила исследования требуют методической приёмки. Работа с реальной группой, разметка датасета и развёртывание относятся к следующим этапам.

## С чего начать

- **Локальный выпуск ТОЭ.** [План пилота и внедрения](07-implementation/plan.md), [реестр учебных блоков](07-implementation/register.md), [действующий API и метрики](07-implementation/contracts.md), [запуск кабинета](../prototype/README.md). Ниже сохранены проектные спецификации для дальнейшего развития.

- **Вся команда.** [Замысел и три контура](01-project/concept.md), [словарь](01-project/glossary.md) и [границы прототипа](01-project/prototype-scope.md).
- **Предмет и материалы.** [Предмет, лекция и тема](02-knowledge-base/subject-lecture-topic.md), [структура темы](02-knowledge-base/topic-content.md), [доказательства и источники](02-knowledge-base/evidence-and-sources.md), [расширение](02-knowledge-base/topic-extension.md) и [версии](02-knowledge-base/revision-lifecycle.md).
- **Backend.** [Устройство системы](03-architecture/system.md), [сквозной пайплайн](03-architecture/end-to-end-pipeline.md), [контракты](03-architecture/contracts.md), [ERD](03-architecture/database/erd.md), [таблицы](03-architecture/database/tables-and-constraints.md), [запись и чтение](03-architecture/database/lifecycle-and-queries.md).
- **Интеграции.** [Yandex Object Storage](03-architecture/integrations/yandex-object-storage.md) и [модели Яндекса](03-architecture/integrations/yandex-models.md).
- **Разработчики библиотек.** [Фреймворк тестирования](04-libraries/assessment/README.md) и [обратный бенчмарк](04-libraries/reverse-benchmark/README.md).
- **Исследование.** [Протокол](05-research/protocol.md), [словарь метрик](05-research/metrics-dictionary.md), [датасет](05-research/dataset.md), [отчёт преподавателю](05-research/teacher-report.md), [научные работы](05-research/articles/reading-notes.md), [библиография](05-research/articles/references.bib) и [черновик статьи](05-research/articles/manuscript.md).
- **Коллеги по GUI.** [Задание на кабинет](06-teacher-gui/handoff.md), [экраны и состояния](06-teacher-gui/screens-and-states.md), [контракт API](06-teacher-gui/api-contract.md) и [сценарий «Звезда»](06-teacher-gui/practice-star.md).

## Как поддерживать согласованность

Связи, имена полей и условия корректности описываются в владельце контракта. Сценарии ссылаются на него. Изменение поведения требует обновить контракт, сценарий, [реестр решений](03-architecture/decisions/README.md) и, если затронуты наблюдения, словарь метрик. В научном разделе рядом с выводом указываются версия выборки, метод анализа и ограничения.

Источники замысла — обсуждение проекта, заметка Excalidraw, локальные материалы курса и [исходная карта проекта](../toe-project.svg). Отдельные предложения и вопросы вынесены в [реестр решений](03-architecture/decisions/README.md).
