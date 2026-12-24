from collections import Counter
from graphlib import TopologicalSorter
from hashlib import sha256

import pytest

from backend.content.study import BY_SLUG, CHUNKS, LEVELS, SOURCES
from backend.settings import materials_root
from libs.assessment.self_check import Question


def test_course_dependencies_and_provenance():
    dependencies = {level.id: level.requires for level in LEVELS}
    assert len(dependencies) == len(LEVELS) == 10
    assert sum(map(len, dependencies.values())) == 13
    assert set(TopologicalSorter(dependencies).static_order()) == set(dependencies)
    assert set(dependencies["7Б"]) == {"6", "7А"}
    assert set(dependencies["5Б"]) == {"1", "2"}
    assert len(BY_SLUG) == len(CHUNKS) == 74
    assert {c.level for c in CHUNKS} == set(dependencies)
    assert {key for c in CHUNKS for key in c.pages} == set(SOURCES)
    assert Counter(s["kind"] for s in SOURCES.values()) == {"lecture": 9, "practice": 5, "lab": 4}
    assert len({s["sha256"] for s in SOURCES.values()}) == 18
    assert sum(s["pages"] for s in SOURCES.values()) == 290
    for s in SOURCES.values():
        assert sha256((materials_root() / s["key"]).read_bytes()).hexdigest() == s["sha256"]
    # Source names are crossed in the vault. Match the circuit on page 1.
    assert SOURCES["py"]["sha256"].startswith("b4ec1af6c577")
    assert SOURCES["pd"]["sha256"].startswith("0d0668aa0bd2")
    assert SOURCES["p51"]["sha256"].startswith("38ead5b3ae4c")
    assert set(BY_SLUG["neutral"].pages) >= {"py", "lr11", "l3"}
    assert set(BY_SLUG["wattmeters"].pages) >= {"l5b", "lr11", "l3"}
    for slug in ("tau", "decay"):
        assert BY_SLUG[slug].revision == 2
        assert "p51" in BY_SLUG[slug].pages
    for slug in ("switching", "dc-power", "compensation"):
        assert BY_SLUG[slug].revision == 3
    assert "p51" in BY_SLUG["switching"].pages
    for slug in ("ohm", "resistance", "equivalence", "kirchhoff", "thevenin",
                 "instant", "rms", "phasor", "impedance", "parallel-rlc", "ac-branches", "ac-balance",
                 "series-resonance", "parallel-resonance", "quality", "bandwidth",
                 "linked-loops", "measure-m", "line-phase", "star", "neutral", "delta", "wattmeters",
                 "turns", "referred", "transformer-modes", "torque", "efficiency", "speed-control"):
        assert BY_SLUG[slug].revision == 2
    for slug in ("char-eq", "classical-init"):
        assert BY_SLUG[slug].revision == 1
        assert "p51" in BY_SLUG[slug].pages


@pytest.mark.parametrize("chunk", CHUNKS, ids=lambda c: c.slug)
def test_two_distinct_checks_per_chunk(chunk):
    assert chunk.pages and chunk.hint and chunk.summary and chunk.formula
    assert all(1 <= page <= SOURCES[key]["pages"] for key, page in chunk.pages.items())
    assert chunk.a.prompt != chunk.b.prompt
    for data in chunk.content()["questions"]:
        q = Question(**data)
        assert q.solution and q.grade(q.answer)[1]
        assert "answer" not in q.public() and "solution" not in q.public()
        if q.choices:
            assert len(q.choices) == len(set(q.choices)) == 3
            assert [q.grade(v)[1] for v in q.choices].count(True) == 1
        else:
            assert not q.grade("10000000")[1]
        with pytest.raises(ValueError):
            q.grade("NaN")


def test_rounding_is_explicit_and_units_are_separate():
    check = BY_SLUG["line-phase"].a
    assert check.grade("381,051") == ("381.051", True)
    assert check.grade("381.06")[1]
    assert not check.grade("381.061")[1]
    assert BY_SLUG["phase"].b.grade("−60,00") == ("-60", True)
    with pytest.raises(ValueError):
        check.grade("381 В")
