# Библиотеки учебной платформы

```text
libs/
├── assessment/
│   ├── schema.py             Поля и шаги формы
│   ├── checking.py           Вход и результат проверки, числовая проверка
│   └── generators/star.py    Версионированный генератор вариантов «Звезды»
└── reverse_benchmark/
    └── contracts.py          Запрос к модели, ответ и интерфейс ModelRunner
```

## `assessment`

`AnswerSheet` выделяет поля из опубликованной формы. `NumericAnswerChecker` принимает `CheckRequest` и возвращает `CheckResult` с нормализованными числами и ошибками по полям. `complete=False` позволяет сохранить черновик с пропусками. С `complete=True` проверяются все обязательные поля. Один и тот же интерфейс используется в [сохранении и сдаче на backend](../backend/application/assessment.py).

Из корня проекта библиотека вызывается обычным Python:

```python
from libs.assessment import AnswerSheet, CheckRequest, NumericAnswerChecker, StepFields

sheet = AnswerSheet((StepFields("example", ("voltage",)),))
request = CheckRequest(sheet, {"voltage": "220,5"}, complete=True)
print(NumericAnswerChecker().check(request).require_valid())  # {'voltage': '220.5'}
```

`generators/star.py` отвечает за подготовку набора параметров. Выдача конкретного номера ученику, переоткрытие работы, транзакции, события и права относятся к backend. Для текущей работы библиотека проверяет формат и заполненность. Состав будущей предметной проверки, правил ветвления и эталонов описан в [спецификации тестирования](../../docs/04-libraries/assessment/classes.md).

## `reverse_benchmark`

Текущая реализация содержит `ModelRequest`, `ModelResponse` и `ModelRunner`. Backend создаёт один `DisabledModelRunner` на процесс. Он возвращает `disabled`. Планирование прогонов, вызов провайдера и оценка ответа описаны в [спецификации обратного бенчмарка](../../docs/04-libraries/reverse-benchmark/README.md) и относятся к следующему этапу.

Для отдельной проверки библиотеки из `prototype` запустите `python -m pytest -q backend/tests/library`. [Границы backend и библиотек](../ARCHITECTURE.md)
