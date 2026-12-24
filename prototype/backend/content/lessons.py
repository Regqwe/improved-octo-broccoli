"""The timetable links to the current course edition by stable document and block keys."""
from datetime import date as Date

from pydantic import BaseModel, ConfigDict, Field, model_validator


class LessonContent(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    title: str = Field(min_length=1, max_length=200)
    date: Date
    start: str = Field(pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")
    end: str = Field(pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")
    lecture: str = Field(default="", max_length=40)
    practice: str = Field(default="", max_length=40)
    blocks: list[str] = Field(default_factory=list, max_length=500)
    notes: str = Field(default="", max_length=2000)

    @model_validator(mode="after")
    def check_plan(self):
        if self.start >= self.end:
            raise ValueError("Время окончания должно быть позже начала занятия.")
        if len(self.blocks) != len(set(self.blocks)):
            raise ValueError("Блоки должны быть опубликованы и не должны повторяться.")
        return self


DEMO_LESSONS = (
    LessonContent(title="Введение в трёхфазные цепи. Схемы генератора и потребителей",
                  date=Date(2026, 11, 10), start="09:00", end="10:35", lecture="l5a",
                  blocks=["three-emf", "line-phase"],
                  notes="Рассмотрите соотношение между фазными и линейными напряжениями."),
    LessonContent(title="Симметричный режим трёхфазной цепи при соединении звездой",
                  date=Date(2026, 11, 17), start="09:00", end="10:35", lecture="l5b",
                  blocks=["complex-power", "star"], notes="Подготовка к лабораторной работе № 11."),
    LessonContent(title="Несимметричная нагрузка. Лабораторная работа № 11. Звезда",
                  date=Date(2026, 11, 24), start="10:45", end="12:20", lecture="l5b", practice="lr11",
                  blocks=["star", "neutral", "wattmeters"],
                  notes="Сравните режимы с нейтральным проводом и без него. Выполните расчёт своего варианта."),
    LessonContent(title="Соединение нагрузок треугольником. Расчёт и защита работы",
                  date=Date(2026, 12, 1), start="09:00", end="10:35", lecture="l5a", practice="pd",
                  blocks=["delta", "wattmeters"], notes="Сравните режимы звезды и треугольника."),
)
