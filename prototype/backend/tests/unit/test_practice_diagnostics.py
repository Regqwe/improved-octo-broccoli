"""Physical invariant tests for all 8 calculation topologies and 192 variants."""
from math import cos, isclose, pi, radians, sqrt

import pytest

from backend.content.practices import ADDITIONAL_PRACTICES
from backend.content.three_phase import STAR_TEST
from libs.assessment.generators.practices import PRACTICE_GENERATORS
from libs.assessment.generators.star import variants as star_variants
from libs.assessment.practice_diagnostics import (
    FIELD_FORMULAS, RULES, compute_reference, diagnose_practice, evaluate_run_fields, validate_parameters,
)

SCHEMAS_BY_TOPOLOGY = {
    "star_neutral": STAR_TEST,
    **{schema["topology"]: schema for _, _, schema in ADDITIONAL_PRACTICES},
}


def test_all_192_variants_satisfy_schema_and_diagnostics():
    assert len(SCHEMAS_BY_TOPOLOGY) == 8
    total = 0
    for topology, schema in SCHEMAS_BY_TOPOLOGY.items():
        gen = star_variants if topology == "star_neutral" else PRACTICE_GENERATORS[topology]
        items = list(gen())
        assert len(items) == 24
        total += len(items)
        fields = [f["key"] for st in schema["steps"] for rw in st["rows"] for f in rw["fields"]]
        assert len(fields) == len(set(fields))
        assert all(len(k) <= 40 for k in fields)
        for num, _, params in items:
            validated = validate_parameters(topology, params)
            assert validated is not None
            ref = compute_reference(topology, validated)
            assert ref is not None and set(ref) == set(fields), (topology, num)
            answers = {k: f"{v:.4f}" for k, v in ref.items()}
            diag = diagnose_practice(schema, validated, answers)
            assert diag is not None and diag["rule"] == RULES[topology]
            assert diag["correct"] == len(fields) and not diag["mistakes"]
            wrong_key = fields[-1]
            bad = {**answers, wrong_key: f"{ref[wrong_key] + max(100.0, abs(ref[wrong_key]) * 0.5):.4f}"}
            bad_diag = diagnose_practice(schema, validated, bad)
            assert bad_diag["correct"] == len(fields) - 1 and wrong_key in bad_diag["mistakes"]
    assert total == 192


def test_parallel_rlc_and_delta_kirchhoff_invariants():
    for _, _, params in PRACTICE_GENERATORS["parallel_rlc_bridge"]():
        v = compute_reference("parallel_rlc_bridge", params)
        u = complex(params["u_re"], params["u_im"])
        i1 = complex(v["i1_re"], v["i1_im"])
        i2 = complex(v["i2_re"], v["i2_im"])
        i0 = complex(v["i0_re"], v["i0_im"])
        assert abs((i1 + i2) - i0) < 1e-10
        z1 = complex(params["z1"]["r"], params["z1"]["xl"] - params["z1"]["xc"])
        z3 = complex(params["z3"]["r"], params["z3"]["xl"] - params["z3"]["xc"])
        u12 = complex(v["u12_re"], v["u12_im"])
        assert abs((i1 * z1 - i2 * z3) - u12) < 1e-10
        assert abs(u * i0.conjugate() - complex(v["s_re"], v["s_im"])) < 1e-8

    for _, _, params in PRACTICE_GENERATORS["delta_load"]():
        v = compute_reference("delta_load", params)
        ia = complex(v["i_a_re"], v["i_a_im"])
        ib = complex(v["i_b_re"], v["i_b_im"])
        ic = complex(v["i_c_re"], v["i_c_im"])
        assert abs(ia + ib + ic) < 1e-10
        assert isclose(v["p_ab"] + v["p_bc"] + v["p_ca"], v["p_total"], rel_tol=1e-9, abs_tol=1e-9)


def test_transient_and_resonance_invariants():
    for _, _, params in PRACTICE_GENERATORS["transient_first_order"]():
        v = compute_reference("transient_first_order", params)
        # At t = 0+, i2 = 0 so i1(0+) == i3(0+) and KVL holds
        assert v["i2_0"] == 0.0
        assert isclose(v["a1"] + v["i1_st"], v["i1_0"], rel_tol=1e-9, abs_tol=1e-9)
        assert isclose(v["a2"] + v["i2_st"], 0.0, rel_tol=1e-9, abs_tol=1e-9)
        assert isclose(v["a3"] + v["i3_st"], v["i1_0"], rel_tol=1e-9, abs_tol=1e-9)
        assert isclose(v["i1_0"] * params["r1"] + v["u_l_0"], params["emf"], rel_tol=1e-9, abs_tol=1e-9)
        assert isclose(v["p_root"] * v["tau"], -1.0, rel_tol=1e-9, abs_tol=1e-9)

    for _, _, params in PRACTICE_GENERATORS["lab8_resonance"]():
        v = compute_reference("lab8_resonance", params)
        # Parallel resonance condition: imaginary admittances cancel b_L == b_C
        w_rt = 2 * pi * v["f_rt"]
        l2 = params["l2_mh"] * 1e-3
        c2 = params["c2_uf"] * 1e-6
        y1 = 1 / complex(params["r2"], w_rt * l2)
        y2 = 1 / complex(params["r3"], -1 / (w_rt * c2))
        assert abs((y1 + y2).imag) < 1e-9
        assert isclose(v["phi1_rt"] > 0 and v["phi2_rt"] < 0, True)

    for _, _, params in PRACTICE_GENERATORS["lab14_transients"]():
        v = compute_reference("lab14_transients", params)
        assert v["alpha"] < v["omega0"]
        assert isclose(v["alpha"] ** 2 + v["omega_c"] ** 2, v["omega0"] ** 2, rel_tol=1e-9)

    for _, _, params in PRACTICE_GENERATORS["harmonic_signal"]():
        v = compute_reference("harmonic_signal", params)
        assert -180.0 < v["phi"] <= 180.0
        assert isclose(v["cos_phi"], cos(radians(v["phi"])), abs_tol=1e-9)

    for _, _, params in PRACTICE_GENERATORS["lab1_measurements"]():
        v = compute_reference("lab1_measurements", params)
        assert v["phi_rl"] > 0 and v["phi_rc"] < 0 and v["r_corr"] > v["r13"]


def test_parameter_validation_rejects_invalid_inputs():
    with pytest.raises(ValueError):
        validate_parameters("lab8_resonance", {
            "u_rms": 10, "r1": 5, "l1_mh": 50, "c1_uf": 100,
            "r2": 100, "r3": 1, "l2_mh": 20, "c2_uf": 50,  # r2 >= rho2 (20 Ом)
        })
    with pytest.raises(ValueError):
        validate_parameters("lab14_transients", {
            "u_dc": 4, "l_mh": 40, "c_uf": 4, "k_damp": 1.2,  # >= 1
        })


def test_field_formulas_and_evaluate_run_fields():
    for topology, schema in SCHEMAS_BY_TOPOLOGY.items():
        gen = star_variants if topology == "star_neutral" else PRACTICE_GENERATORS[topology]
        _, _, params = next(iter(gen()))
        ref = compute_reference(topology, params)
        assert ref is not None
        assert set(FIELD_FORMULAS[topology]) == set(ref)
        assert all(isinstance(v, str) and v.strip() for v in FIELD_FORMULAS[topology].values())

        keys = list(ref)
        answers = {
            keys[0]: f"{ref[keys[0]]:.4f}".replace(".", ","),
            keys[1]: f"{ref[keys[1]] + max(50.0, abs(ref[keys[1]]) * 0.5):.4f}",
        }
        ev = evaluate_run_fields(schema, params, answers)
        assert set(ev) == set(ref)
        assert ev[keys[0]]["filled"] is True and ev[keys[0]]["correct"] is True
        assert ev[keys[1]]["filled"] is True and ev[keys[1]]["correct"] is False
        assert ev[keys[2]]["filled"] is False and ev[keys[2]]["correct"] is False
        assert ev[keys[0]]["formula"] == FIELD_FORMULAS[topology][keys[0]]
