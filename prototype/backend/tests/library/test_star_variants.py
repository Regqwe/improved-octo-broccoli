from libs.assessment.generators.star import variants


def test_star_parameters_are_reproducible_and_unique():
    first = list(variants())
    assert first == list(variants())
    assert [number for number, _, _ in first] == list(range(1, 25))
    assert len({digest for _, digest, _ in first}) == 24
    for _, _, parameters in first:
        assert parameters["line_voltage"] in {220, 380}
        assert parameters["neutral_resistance"] in {1, 2, 4}
        a, b, c = (parameters["phases"][phase] for phase in "ABC")
        assert a["xl"] == b["xl"] == b["xc"] == c["xc"] == 0
        assert a["xc"] > 0 and c["xl"] > 0
        assert all(16 <= phase["r"] <= 28 for phase in (a, b, c))
