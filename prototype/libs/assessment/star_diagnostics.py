"""Diagnostic comparison for the published ABC star circuit. Never assigns a grade."""
from math import sqrt

RULE = "star-abc-v1"


def star_reference(parameters: dict) -> dict[str, float]:
    """Return physical quantities in the sheet's units, with no intermediate rounding."""
    phase = parameters["line_voltage"] / sqrt(3)
    e = [phase * k for k in (1, complex(-0.5, -sqrt(3) / 2), complex(-0.5, sqrt(3) / 2))]
    branches = [parameters["phases"][p] for p in "ABC"]
    y = [0j if b.get("open") else 1 / complex(b["r"], b["xl"] - b["xc"]) for b in branches]
    neutral = sum(a * b for a, b in zip(e, y)) / (sum(y) + 1 / parameters["neutral_resistance"])
    u = [emf - neutral for emf in e]
    i = [a * b for a, b in zip(u, y)]
    powers = [a * b.conjugate() for a, b in zip(u, i)]
    values = {}

    def phasor(key, z):
        values[key + "_re"], values[key + "_im"], values[key + "_abs"] = z.real, z.imag, abs(z)

    phasor("u_n", neutral)
    for k, name in enumerate("abc"):
        phasor("u_" + name, u[k])
        phasor("i_" + name, i[k])
        phasor("u_" + ("ab", "bc", "ca")[k], u[k] - u[(k + 1) % 3])
    phasor("i_n", sum(i))
    # The published sheet asks for the sum of load powers, excluding losses in the neutral.
    for name, s in zip(("a", "b", "c", "total"), [*powers, sum(powers)]):
        values["s_" + name + "_re"] = values["p_" + name] = s.real
        values["s_" + name + "_im"] = values["q_" + name] = s.imag
    return values


def within_tolerance(actual: float, reference: float) -> bool:
    return abs(actual - reference) <= max(0.05, 0.01 * abs(reference)) + 1e-10


def diagnose(schema: dict, parameters: dict, answers: dict) -> dict | None:
    """Leave unknown sheets unscored. Only return keys of discrepancies, never the reference."""
    from .practice_diagnostics import diagnose_practice
    return diagnose_practice(schema, parameters, answers)
