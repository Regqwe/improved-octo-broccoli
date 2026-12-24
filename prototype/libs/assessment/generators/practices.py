"""Deterministic 24-variant generators for all 7 additional TOE practices and labs."""
from hashlib import sha256
import json
from math import cos, hypot, pi, radians, sin, sqrt
from random import Random

from .star import variants as star_variants

GENERATOR_VERSION = 1


def _digest(parameters: dict) -> str:
    return sha256(json.dumps(parameters, sort_keys=True).encode()).hexdigest()


def harmonic_variants():
    rng = Random(20261121)
    seen = set()
    while len(seen) < 24:
        i_mag = rng.choice([2.0, 4.0, 5.0, 6.0, 8.0, 10.0])
        psi_i = rng.choice([-60, -45, -30, 0, 30, 45, 60])
        i_re = round(i_mag * cos(radians(psi_i)), 3)
        i_im = round(i_mag * sin(radians(psi_i)), 3)
        if i_re == 0:
            i_re = 0.0
        if i_im == 0:
            i_im = 0.0
        parameters = {
            "u_rms": rng.choice([2.0, 4.0, 10.0, 12.0, 20.0, 50.0, 100.0]),
            "f_khz": rng.choice([1.0, 2.0, 5.0, 10.0, 20.0, 25.0, 50.0, 100.0]),
            "psi_u": rng.choice([-60, -30, 0, 30, 45, 60, 90]),
            "i_re": i_re,
            "i_im": i_im,
            "t_us": rng.choice([10.0, 20.0, 25.0, 40.0, 50.0, 100.0, 200.0, 500.0]),
        }
        d = _digest(parameters)
        if d not in seen:
            seen.add(d)
            yield len(seen), d, parameters


def parallel_rlc_variants():
    rng = Random(20261122)
    seen = set()
    while len(seen) < 24:
        u_re, u_im = rng.choice([(100, 0), (120, 0), (80, 60), (60, -80), (100, 100), (200, 0)])
        r1 = rng.choice([0, 3, 4, 6])
        xl1 = rng.choice([6, 8, 12])
        r2 = rng.choice([8, 12, 16])
        r3 = rng.choice([6, 8, 12])
        r4 = rng.choice([0, 4, 6])
        xc4 = rng.choice([6, 8, 12, 16])
        parameters = {
            "u_re": float(u_re),
            "u_im": float(u_im),
            "z1": {"r": float(r1), "xl": float(xl1), "xc": 0.0},
            "z2": {"r": float(r2), "xl": 0.0, "xc": 0.0},
            "z3": {"r": float(r3), "xl": 0.0, "xc": 0.0},
            "z4": {"r": float(r4), "xl": 0.0, "xc": float(xc4)},
        }
        d = _digest(parameters)
        if d not in seen:
            seen.add(d)
            yield len(seen), d, parameters


def delta_variants():
    rng = Random(20261123)
    seen = set()
    while len(seen) < 24:
        parameters = {
            "line_voltage": rng.choice([220, 380]),
            "branches": {
                "AB": {"r": float(rng.randrange(10, 26, 2)), "xl": 0.0, "xc": float(rng.randrange(4, 14, 2))},
                "BC": {"r": float(rng.randrange(12, 28, 2)), "xl": float(rng.randrange(4, 12, 2)), "xc": 0.0},
                "CA": {"r": float(rng.randrange(14, 30, 2)), "xl": float(rng.randrange(6, 16, 2)), "xc": float(rng.randrange(0, 6, 2))},
            },
        }
        d = _digest(parameters)
        if d not in seen:
            seen.add(d)
            yield len(seen), d, parameters


def transient_1st_variants():
    rng = Random(20261124)
    seen = set()
    while len(seen) < 24:
        parameters = {
            "emf": float(rng.choice([120, 180, 240, 360, 480, 600, 1000])),
            "r1": float(rng.choice([2, 3, 4, 6, 8])),
            "r2": float(rng.choice([3, 4, 6, 8, 12])),
            "r3": float(rng.choice([4, 6, 8, 12, 16])),
            "l_h": float(rng.choice([0.5, 1.0, 2.0, 4.0, 5.0])),
        }
        d = _digest(parameters)
        if d not in seen:
            seen.add(d)
            yield len(seen), d, parameters


def lab1_variants():
    # Generate 24 variants grounded in Lab 1 (R1=N..R4=4N, E=5+N, RL & RC measurement bench)
    seen = set()
    f_rl_list = [1.0, 1.5, 2.0, 2.5]
    f_rc_list = [5.0, 8.0, 10.0, 12.0]
    for n in range(1, 25):
        e_dc = float(5 + n)
        r_v = float(1000 * (2 + (n % 4)))
        f_rl_khz = f_rl_list[n % len(f_rl_list)]
        f_rc_khz = f_rc_list[n % len(f_rc_list)]
        r1_true = 15.0 + (n % 5) * 5.0
        l_true_mh = 5.0 + (n // 5)
        r2_true = 10.0 + (n % 4) * 5.0
        c_true_uf = 1.0 + (n // 10) * 0.5

        u_rl = round(10.0 + 0.5 * n, 2)
        xl_true = 2 * pi * f_rl_khz * l_true_mh
        z_rl = hypot(r1_true, xl_true)
        i_rl_a = u_rl / z_rl
        i_rl_ma = round(i_rl_a * 1000.0, 2)
        p_rl = round((i_rl_ma / 1000.0) ** 2 * r1_true, 3)

        u_rc = round(12.0 + 0.5 * n, 2)
        xc_true = 1000.0 / (2 * pi * f_rc_khz * c_true_uf)
        z_rc = hypot(r2_true, xc_true)
        i_rc_a = u_rc / z_rc
        i_rc_ma = round(i_rc_a * 1000.0, 2)
        p_rc = round((i_rc_ma / 1000.0) ** 2 * r2_true, 3)

        parameters = {
            "n_var": n,
            "e_dc": e_dc,
            "r_v": r_v,
            "u_rl": u_rl,
            "i_rl_ma": i_rl_ma,
            "p_rl": p_rl,
            "f_rl_khz": f_rl_khz,
            "u_rc": u_rc,
            "i_rc_ma": i_rc_ma,
            "p_rc": p_rc,
            "f_rc_khz": f_rc_khz,
        }
        d = _digest(parameters)
        seen.add(d)
        yield n, d, parameters


def lab8_variants():
    rng = Random(20261125)
    seen = set()
    while len(seen) < 24:
        l2_mh = float(rng.choice([12.0, 16.0, 20.0, 25.0]))
        c2_uf = float(rng.choice([25.0, 40.0, 50.0, 100.0]))
        rho2 = sqrt((l2_mh * 1e-3) / (c2_uf * 1e-6))
        r2 = float(rng.choice([1.0, 2.0, 3.0, 4.0]))
        r3 = float(rng.choice([0.5, 1.0, 1.5, 2.0]))
        if r2 >= 0.6 * rho2 or r3 >= 0.6 * rho2:
            continue
        parameters = {
            "u_rms": float(rng.choice([6.0, 8.0, 10.0, 12.0])),
            "r1": float(rng.choice([4.0, 5.0, 8.0, 10.0])),
            "l1_mh": float(rng.choice([40.0, 50.0, 80.0, 100.0])),
            "c1_uf": float(rng.choice([100.0, 150.0, 200.0, 250.0])),
            "r2": r2,
            "r3": r3,
            "l2_mh": l2_mh,
            "c2_uf": c2_uf,
        }
        d = _digest(parameters)
        if d not in seen:
            seen.add(d)
            yield len(seen), d, parameters


def lab14_variants():
    rng = Random(20261126)
    seen = set()
    while len(seen) < 24:
        parameters = {
            "u_dc": float(rng.choice([4.0, 6.0, 8.0, 10.0, 12.0])),
            "l_mh": float(rng.choice([10.0, 20.0, 40.0, 50.0, 80.0, 100.0])),
            "c_uf": float(rng.choice([1.0, 2.0, 4.0, 5.0, 10.0])),
            "k_damp": float(rng.choice([0.10, 0.12, 0.15, 0.18, 0.20, 0.25])),
        }
        d = _digest(parameters)
        if d not in seen:
            seen.add(d)
            yield len(seen), d, parameters


PRACTICE_GENERATORS = {
    "star_neutral": star_variants,
    "harmonic_signal": harmonic_variants,
    "parallel_rlc_bridge": parallel_rlc_variants,
    "delta_load": delta_variants,
    "transient_first_order": transient_1st_variants,
    "lab1_measurements": lab1_variants,
    "lab8_resonance": lab8_variants,
    "lab14_transients": lab14_variants,
}
