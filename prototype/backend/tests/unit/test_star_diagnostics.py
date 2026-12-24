from math import isclose, sqrt

from backend.content.three_phase import STAR_TEST
from libs.assessment.generators.star import variants
from libs.assessment.star_diagnostics import diagnose, star_reference, within_tolerance


def test_star_reference_for_all_variants():
    fields = {f["key"] for step in STAR_TEST["steps"] for row in step["rows"] for f in row["fields"]}
    assert len(fields) == 49
    for _, _, params in variants():
        values = star_reference(params)
        assert values.keys() == fields

        def phasor(key):
            z = complex(values[key + "_re"], values[key + "_im"])
            assert isclose(abs(z), values[key + "_abs"], abs_tol=1e-10)
            return z

        # Independent Kirchhoff, phase sequence, line voltage and complex power checks.
        neutral = phasor("u_n")
        line = params["line_voltage"]
        assert abs(neutral - params["neutral_resistance"] * phasor("i_n")) < 1e-10
        source_power = load_power = 0j
        for k, phase in enumerate("abc"):
            v, i = phasor("u_" + phase), phasor("i_" + phase)
            source = v + neutral
            assert isclose(abs(source), line / sqrt(3), abs_tol=1e-10)
            assert abs(source.imag - [0, -line / 2, line / 2][k]) < 1e-10
            assert isclose(abs(phasor("u_" + ["ab", "bc", "ca"][k])), line)
            b = params["phases"][phase.upper()]
            z = complex(b["r"], b["xl"] - b["xc"])
            assert abs(i * z - v) < 1e-10
            power = abs(i) ** 2 * z
            assert abs(complex(values["p_" + phase], values["q_" + phase]) - power) < 1e-8
            load_power += power
            source_power += source * i.conjugate()
        assert abs(source_power - load_power - abs(phasor("i_n")) ** 2 * params["neutral_resistance"]) < 1e-8
        assert abs(load_power - complex(values["s_total_re"], values["s_total_im"])) < 1e-8
        answers = {k: f"{v:.2f}" for k, v in values.items()}
        assert diagnose(STAR_TEST, params, answers)["correct"] == 49
        answers["u_c_abs"] = "0"
        result = diagnose(STAR_TEST, params, answers)
        assert result["correct"] == 48 and result["mistakes"] == {"u_c_abs": "phase_voltage"}
        assert result["first_error"] == "u_c_abs"
        assert diagnose({}, params, answers) is None
        assert diagnose(STAR_TEST, params, {}) is None


def test_boundaries():
    assert within_tolerance(0.05, 0)
    assert not within_tolerance(0.0501, 0)
    assert within_tolerance(-101, -100)
    assert not within_tolerance(-101.001, -100)
