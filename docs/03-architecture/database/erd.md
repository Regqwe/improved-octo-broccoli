# Сущности и связи

В базе предлагается хранить версии учебных объектов, связи, задания, результаты и исследовательские записи. Файлы материалов и снимки экрана адресуются по ключам Yandex Object Storage. [Хранилище материалов](../integrations/yandex-object-storage.md)

## Учебный контент

```mermaid
erDiagram
    SUBJECT ||--o{ TOPIC : owns
    TOPIC o|--o{ TOPIC : parent
    TOPIC ||--o{ TOPIC_VERSION : revisions
    TOPIC_VERSION ||--o{ TOPIC_ITEM : contains
    TOPIC_ITEM ||--o{ SOURCE_REF : provenance
    MATERIAL ||--o{ MATERIAL_VERSION : revisions
    MATERIAL_VERSION o|--o{ SOURCE_REF : locates
    SUBJECT ||--o{ LECTURE : owns
    LECTURE ||--o{ LECTURE_VERSION : revisions
    LECTURE_VERSION ||--o{ LECTURE_TOPIC_BLOCK : contains
    TOPIC_VERSION ||--o{ LECTURE_TOPIC_BLOCK : used_in
    TOPIC_VERSION ||--o{ TOPIC_EXTENSION_VERSION : source
    TOPIC_EXTENSION_VERSION ||--o{ EXTENSION_ITEM_VIEW : selects
    TOPIC_ITEM ||--o{ EXTENSION_ITEM_VIEW : included
```

Лекция имеет упорядоченные блоки. Один блок ссылается на одну версию темы. Связь темы с предметом существует независимо от лекции. Подборка в расширении содержит элементы этой версии и их правила видимости. Источник может указывать на опубликованный файл или зафиксированное авторство. [Жизненный цикл темы](../../02-knowledge-base/revision-lifecycle.md)

## Выдача, проверка и исследование

```mermaid
erDiagram
    SUBJECT ||--o{ PRACTICE : owns
    PRACTICE ||--o{ PRACTICE_VERSION : revisions
    PRACTICE ||--o{ ASSESSMENT : provides
    ASSESSMENT ||--o{ TEST_VERSION : publications
    PRACTICE_VERSION ||--o{ TEST_VERSION : pinned_to
    TEST_VERSION ||--o{ TEST_QUESTION : contains
    QUESTION_VERSION ||--o{ TEST_QUESTION : used_in
    QUESTION_VERSION ||--o{ VARIANT : inputs
    TOPIC_EXTENSION_VERSION ||--o{ QUESTION_VERSION : contextualizes
    TEACHING_GROUP ||--o{ ASSIGNMENT : receives
    TEST_VERSION ||--o{ ASSIGNMENT : serves
    ASSIGNMENT ||--o{ SESSION : contains
    SESSION ||--o{ QUESTION_VISIT : contains
    VARIANT ||--o{ QUESTION_VISIT : displayed
    QUESTION_VISIT ||--o{ ATTEMPT : submitted
    ATTEMPT ||--o{ CHECK_RESULT : evaluated
    SESSION ||--o{ EVENT : emits
    QUESTION_VISIT o|--o{ EVENT : context
    VARIANT ||--o{ BENCHMARK_CASE_VERSION : tested_by
    BENCHMARK_CASE_VERSION ||--o{ BENCHMARK_RUN : repeated
    SESSION ||--o{ LABEL : annotated
```

Если версия вопроса применяется в нескольких тестах, `TestQuestion` хранит порядок, обязательность и разрешённые варианты для конкретного теста. Публикация фиксирует привязку к версии практики. `Assignment` связывает эту версию с группой. Прогоны ИИ привязываются к варианту и условиям эксперимента, а агрегируются отдельно перед соединением с предъявлениями студентов.

Правила ключей и состав записей подробнее описаны в [спецификации таблиц](tables-and-constraints.md) и [жизненном цикле](lifecycle-and-queries.md).
