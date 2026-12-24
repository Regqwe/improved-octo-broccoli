"""Unified validation, reference solvers, and non-grading diagnostics for all TOE practices and labs."""
from math import acos, atan2, cos, degrees, exp, hypot, pi, radians, sin, sqrt
from typing import Any

from .star_diagnostics import RULE as STAR_RULE, star_reference, within_tolerance as star_within_tolerance

RULES = {
    "harmonic_sheet": "harmonic-sheet-v1",
    "series_rlc": "series-rlc-v1",
    "star_neutral": STAR_RULE,
    "harmonic_signal": "harmonic-v1",
    "parallel_rlc_bridge": "parallel-rlc-v1",
    "delta_load": "delta-abc-v1",
    "rl_switch": "rl-switch-v1",
    "transient_first_order": "transient-1st-v1",
    "lab1_measurements": "lab1-meas-v1",
    "lab8_resonance": "lab8-res-v1",
    "lab14_transients": "lab14-trans-v1",
}


def within_tolerance_general(actual: float, reference: float) -> bool:
    return abs(actual - reference) <= max(0.005, 0.015 * abs(reference)) + 1e-10


def _pos_float(raw: Any, name: str, *, allow_zero: bool = False) -> float:
    if isinstance(raw, bool) or not isinstance(raw, (int, float)):
        raise ValueError(f"Поле «{name}» должно быть числом.")
    val = float(raw)
    if val != val or val in (float("inf"), float("-inf")):
        raise ValueError(f"Поле «{name}» имеет недопустимое значение.")
    if allow_zero:
        if val < 0 or val > 1_000_000:
            raise ValueError(f"Поле «{name}» должно быть в диапазоне [0; 10⁶].")
    else:
        if val <= 0 or val > 1_000_000:
            raise ValueError(f"Поле «{name}» должно быть положительным (≤ 10⁶).")
    return val


def _any_float(raw: Any, name: str, *, lo: float = -1_000_000, hi: float = 1_000_000) -> float:
    if isinstance(raw, bool) or not isinstance(raw, (int, float)):
        raise ValueError(f"Поле «{name}» должно быть числом.")
    val = float(raw)
    if val != val or not (lo <= val <= hi):
        raise ValueError(f"Поле «{name}» должно быть в диапазоне [{lo}; {hi}].")
    return val


def _validate_impedance(raw: Any, label: str) -> dict[str, float]:
    if not isinstance(raw, dict):
        raise ValueError(f"Участок «{label}» должен быть объектом с R, XL, XC.")
    r = _pos_float(raw.get("r"), f"{label}.r", allow_zero=True)
    xl = _pos_float(raw.get("xl"), f"{label}.xl", allow_zero=True)
    xc = _pos_float(raw.get("xc"), f"{label}.xc", allow_zero=True)
    return {"r": r, "xl": xl, "xc": xc}


def validate_parameters(topology: str, raw: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(raw, dict):
        raise ValueError("Параметры варианта должны быть JSON-объектом.")
    if topology == "star_neutral":
        phases_raw = raw.get("phases")
        if not isinstance(phases_raw, dict) or set(phases_raw) != {"A", "B", "C"}:
            raise ValueError("Укажите параметры для всех трёх фаз A, B и C.")
        phases = {}
        for p in ("A", "B", "C"):
            b = _validate_impedance(phases_raw[p], p)
            if phases_raw[p].get("open") is True:
                b = {"open": True, "r": 0, "xl": 0, "xc": 0}
            elif b["r"] <= 0:
                raise ValueError(f"Сопротивление R фазы {p} должно быть положительным.")
            phases[p] = b
        cleaned = {
            "line_voltage": _pos_float(raw.get("line_voltage"), "line_voltage"),
            "neutral_resistance": _pos_float(raw.get("neutral_resistance"), "neutral_resistance"),
            "phases": phases,
        }
        star_reference(cleaned)
        return cleaned

    if topology == "series_rlc":
        series = {key: _pos_float(raw.get(key), key) for key in ("um", "omega", "r", "l_uh", "c_pf")}
        series["psi"] = _any_float(raw.get("psi"), "psi", lo=-180, hi=180)
        return series

    if topology == "harmonic_sheet":
        sheet = {key: _pos_float(raw.get(key), key) for key in
                 ("u", "f1", "im2", "t2", "im3", "f3", "t4", "im5", "w5", "im6", "f6")}
        for key in ("a1", "a2", "a3", "a5", "a6"):
            sheet[key] = _any_float(raw.get(key), key, lo=-360, hi=360)
        for key in ("re4", "im4"):
            sheet[key] = _any_float(raw.get(key), key)
        if not hypot(sheet["re4"], sheet["im4"]):
            raise ValueError("Ток в задаче 4 не может быть нулевым.")
        return sheet

    if topology == "harmonic_signal":
        cleaned = {
            "u_rms": _pos_float(raw.get("u_rms"), "u_rms"),
            "f_khz": _pos_float(raw.get("f_khz"), "f_khz"),
            "psi_u": _any_float(raw.get("psi_u"), "psi_u", lo=-180, hi=180),
            "i_re": _any_float(raw.get("i_re"), "i_re"),
            "i_im": _any_float(raw.get("i_im"), "i_im"),
            "t_us": _pos_float(raw.get("t_us"), "t_us"),
        }
        if hypot(cleaned["i_re"], cleaned["i_im"]) <= 0:
            raise ValueError("Комплексный ток не должен быть нулевым.")
        harmonic_reference(cleaned)
        return cleaned

    if topology == "parallel_rlc_bridge":
        cleaned = {
            "u_re": _any_float(raw.get("u_re"), "u_re"),
            "u_im": _any_float(raw.get("u_im"), "u_im"),
        }
        if hypot(cleaned["u_re"], cleaned["u_im"]) <= 0:
            raise ValueError("Комплексное напряжение источника не должно быть нулевым.")
        for key in ("z1", "z2", "z3", "z4"):
            cleaned[key] = _validate_impedance(raw.get(key), key.upper())
        for a, b in (("z1", "z2"), ("z3", "z4")):
            r_sum = cleaned[a]["r"] + cleaned[b]["r"]
            x_sum = (cleaned[a]["xl"] - cleaned[a]["xc"]) + (cleaned[b]["xl"] - cleaned[b]["xc"])
            if hypot(r_sum, x_sum) <= 0:
                raise ValueError(f"Суммарное сопротивление ветви {a.upper()}+{b.upper()} не может быть нулевым.")
        if raw.get("millisiemens") is True:
            cleaned["millisiemens"] = True
        parallel_rlc_reference(cleaned)
        return cleaned

    if topology == "delta_load":
        branches_raw = raw.get("branches")
        if not isinstance(branches_raw, dict) or set(branches_raw) != {"AB", "BC", "CA"}:
            raise ValueError("Укажите параметры для всех трёх ветвей AB, BC и CA.")
        branches = {}
        for name in ("AB", "BC", "CA"):
            b = _validate_impedance(branches_raw[name], name)
            if branches_raw[name].get("open") is True:
                b = {"open": True, "r": 0, "xl": 0, "xc": 0}
            elif hypot(b["r"], b["xl"] - b["xc"]) <= 0:
                raise ValueError(f"Полное сопротивление ветви {name} не может быть нулевым.")
            branches[name] = b
        cleaned = {
            "line_voltage": _pos_float(raw.get("line_voltage"), "line_voltage"),
            "branches": branches,
        }
        delta_reference(cleaned)
        return cleaned

    if topology == "rl_switch":
        if raw.get("scheme") not in (9, 11):
            raise ValueError("Нужна схема 9 или 11 из таблицы 18.")
        return {**{k: _pos_float(raw.get(k), k) for k in ("r1", "r2", "l_h", "u_dc", "u_m", "omega")},
                "psi": _any_float(raw.get("psi"), "psi"), "scheme": raw["scheme"]}

    if topology == "transient_first_order":
        cleaned = {
            "emf": _pos_float(raw.get("emf"), "emf"),
            "r1": _pos_float(raw.get("r1"), "r1"),
            "r2": _pos_float(raw.get("r2"), "r2"),
            "r3": _pos_float(raw.get("r3"), "r3"),
            "l_h": _pos_float(raw.get("l_h"), "l_h"),
        }
        transient_1st_reference(cleaned)
        return cleaned

    if topology == "lab1_measurements":
        n_raw = raw.get("n_var")
        if isinstance(n_raw, bool) or not isinstance(n_raw, (int, float)) or int(n_raw) != n_raw or not (1 <= int(n_raw) <= 200):
            raise ValueError("Номер варианта N должен быть целым числом от 1 до 200.")
        cleaned = {
            "n_var": int(n_raw),
            "e_dc": _pos_float(raw.get("e_dc"), "e_dc"),
            "r_v": _pos_float(raw.get("r_v"), "r_v"),
            "u_rl": _pos_float(raw.get("u_rl"), "u_rl"),
            "i_rl_ma": _pos_float(raw.get("i_rl_ma"), "i_rl_ma"),
            "p_rl": _pos_float(raw.get("p_rl"), "p_rl"),
            "f_rl_khz": _pos_float(raw.get("f_rl_khz"), "f_rl_khz"),
            "u_rc": _pos_float(raw.get("u_rc"), "u_rc"),
            "i_rc_ma": _pos_float(raw.get("i_rc_ma"), "i_rc_ma"),
            "p_rc": _pos_float(raw.get("p_rc"), "p_rc"),
            "f_rc_khz": _pos_float(raw.get("f_rc_khz"), "f_rc_khz"),
        }
        if cleaned["p_rl"] >= cleaned["u_rl"] * (cleaned["i_rl_ma"] / 1000.0):
            raise ValueError("В ветви R₁L активная мощность P должна быть строго меньше U·I.")
        if cleaned["p_rc"] >= cleaned["u_rc"] * (cleaned["i_rc_ma"] / 1000.0):
            raise ValueError("В ветви R₂C активная мощность P должна быть строго меньше U·I.")
        lab1_reference(cleaned)
        return cleaned

    if topology == "lab8_resonance":
        cleaned = {
            "u_rms": _pos_float(raw.get("u_rms"), "u_rms"),
            "r1": _pos_float(raw.get("r1"), "r1"),
            "l1_mh": _pos_float(raw.get("l1_mh"), "l1_mh"),
            "c1_uf": _pos_float(raw.get("c1_uf"), "c1_uf"),
            "r2": _pos_float(raw.get("r2"), "r2"),
            "r3": _pos_float(raw.get("r3"), "r3"),
            "l2_mh": _pos_float(raw.get("l2_mh"), "l2_mh"),
            "c2_uf": _pos_float(raw.get("c2_uf"), "c2_uf"),
        }
        rho2 = sqrt((cleaned["l2_mh"] * 1e-3) / (cleaned["c2_uf"] * 1e-6))
        if cleaned["r2"] >= rho2 or cleaned["r3"] >= rho2:
            raise ValueError(f"Для резонанса токов необходимо R₂, R₃ < ρ₂ ({rho2:.2f} Ом).")
        lab8_reference(cleaned)
        return cleaned

    if topology == "lab14_transients":
        k_damp = _pos_float(raw.get("k_damp"), "k_damp")
        if k_damp >= 1:
            raise ValueError("Коэффициент R / Rкр должен быть меньше 1 (колебательный режим).")
        cleaned = {
            "u_dc": _pos_float(raw.get("u_dc"), "u_dc"),
            "l_mh": _pos_float(raw.get("l_mh"), "l_mh"),
            "c_uf": _pos_float(raw.get("c_uf"), "c_uf"),
            "k_damp": k_damp,
        }
        lab14_reference(cleaned)
        return cleaned

    raise ValueError(f"Неизвестная топология расчётной работы: {topology}.")


def harmonic_reference(parameters: dict[str, Any]) -> dict[str, float]:
    u_rms = parameters["u_rms"]
    f_khz = parameters["f_khz"]
    psi_u = parameters["psi_u"]
    i_vec = complex(parameters["i_re"], parameters["i_im"])
    t_us = parameters["t_us"]

    omega_krad = 2 * pi * f_khz
    t_u_us = 1000.0 / f_khz
    u_m = sqrt(2.0) * u_rms
    psi_u_rad = radians(psi_u)
    um_re = u_m * cos(psi_u_rad)
    um_im = u_m * sin(psi_u_rad)

    f_i_khz = 1000.0 / t_us
    omega_i_krad = 2 * pi * f_i_khz
    i_rms = abs(i_vec)
    i_m = sqrt(2.0) * i_rms
    psi_i = degrees(atan2(i_vec.imag, i_vec.real))

    phi = psi_u - psi_i
    while phi <= -180.0:
        phi += 360.0
    while phi > 180.0:
        phi -= 360.0
    cos_phi = cos(radians(phi))
    u_zero = um_im

    return {
        "omega_krad": omega_krad,
        "t_u_us": t_u_us,
        "u_m": u_m,
        "um_re": um_re,
        "um_im": um_im,
        "f_i_khz": f_i_khz,
        "omega_i_krad": omega_i_krad,
        "i_rms": i_rms,
        "i_m": i_m,
        "psi_i": psi_i,
        "phi": phi,
        "cos_phi": cos_phi,
        "u_zero": u_zero,
    }


def parallel_rlc_reference(parameters: dict[str, Any]) -> dict[str, float]:
    u = complex(parameters["u_re"], parameters["u_im"])

    def cplx(item: dict[str, float]) -> complex:
        return complex(item["r"], item["xl"] - item["xc"])

    z1, z2, z3, z4 = (cplx(parameters[k]) for k in ("z1", "z2", "z3", "z4"))
    y12 = 1.0 / (z1 + z2)
    y34 = 1.0 / (z3 + z4)
    i1 = u * y12
    i2 = u * y34
    i0 = i1 + i2
    u12 = i1 * z1 - i2 * z3
    s = u * i0.conjugate()
    if parameters.get("millisiemens"):
        y12 *= 1000
        y34 *= 1000

    return {
        "y12_re": y12.real,
        "y12_im": y12.imag,
        "y34_re": y34.real,
        "y34_im": y34.imag,
        "i1_re": i1.real,
        "i1_im": i1.imag,
        "i1_abs": abs(i1),
        "i2_re": i2.real,
        "i2_im": i2.imag,
        "i2_abs": abs(i2),
        "i0_re": i0.real,
        "i0_im": i0.imag,
        "i0_abs": abs(i0),
        "u12_re": u12.real,
        "u12_im": u12.imag,
        "u12_abs": abs(u12),
        "s_re": s.real,
        "s_im": s.imag,
        "p_total": s.real,
        "q_total": s.imag,
        "s_abs": abs(s),
    }


def delta_reference(parameters: dict[str, Any]) -> dict[str, float]:
    u_line = parameters["line_voltage"]
    voltages = [
        u_line * complex(1.0, 0.0),
        u_line * complex(-0.5, -sqrt(3) / 2),
        u_line * complex(-0.5, sqrt(3) / 2),
    ]
    names = ("AB", "BC", "CA")
    z = [complex(parameters["branches"][n]["r"], parameters["branches"][n]["xl"] - parameters["branches"][n]["xc"]) for n in names]
    i_ph = [0j if parameters["branches"][n].get("open") else u / impedance for n, u, impedance in zip(names, voltages, z)]
    i_lin = [i_ph[0] - i_ph[2], i_ph[1] - i_ph[0], i_ph[2] - i_ph[1]]
    powers = [u * cur.conjugate() for u, cur in zip(voltages, i_ph)]

    values: dict[str, float] = {}

    def put_phasor(key: str, val: complex):
        values[f"{key}_re"], values[f"{key}_im"], values[f"{key}_abs"] = val.real, val.imag, abs(val)

    for key, val in zip(("i_ab", "i_bc", "i_ca"), i_ph):
        put_phasor(key, val)
    for key, val in zip(("i_a", "i_b", "i_c"), i_lin):
        put_phasor(key, val)
    for key, s in zip(("ab", "bc", "ca", "total"), [*powers, sum(powers)]):
        values[f"s_{key}_re"] = values[f"p_{key}"] = s.real
        values[f"s_{key}_im"] = values[f"q_{key}"] = s.imag
    return values


def transient_1st_reference(parameters: dict[str, Any]) -> dict[str, float]:
    e = parameters["emf"]
    r1 = parameters["r1"]
    r2 = parameters["r2"]
    r3 = parameters["r3"]
    l_h = parameters["l_h"]

    r23 = (r2 * r3) / (r2 + r3)
    i1_st = e / (r1 + r23)
    i2_st = i1_st * (r3 / (r2 + r3))
    i3_st = i1_st * (r2 / (r2 + r3))

    r_eq = r2 + (r1 * r3) / (r1 + r3)
    p_root = -r_eq / l_h
    tau = l_h / r_eq

    i2_0 = 0.0
    i1_0 = e / (r1 + r3)
    u_l_0 = e - i1_0 * r1

    a1 = i1_0 - i1_st
    a2 = i2_0 - i2_st
    a3 = i1_0 - i3_st

    decay = exp(-1.0)
    i2_tau = i2_st + a2 * decay
    u_l_tau = u_l_0 * decay
    i1_tau = i1_st + a1 * decay

    return {
        "r23": r23,
        "i1_st": i1_st,
        "i2_st": i2_st,
        "i3_st": i3_st,
        "r_eq": r_eq,
        "p_root": p_root,
        "tau": tau,
        "i2_0": i2_0,
        "i1_0": i1_0,
        "u_l_0": u_l_0,
        "a1": a1,
        "a2": a2,
        "a3": a3,
        "i2_tau": i2_tau,
        "u_l_tau": u_l_tau,
        "i1_tau": i1_tau,
    }


def lab1_reference(parameters: dict[str, Any]) -> dict[str, float]:
    n = parameters["n_var"]
    r1, r2, r3, r4 = float(n), float(2 * n), float(3 * n), float(4 * n)
    r13 = (r1 * r3) / (r1 + r3)
    r24 = (r2 * r4) / (r2 + r4)
    r_total = r13 + r24
    i_dc_a = parameters["e_dc"] / r_total
    i_dc_ma = i_dc_a * 1000.0
    u13_v = i_dc_a * r13

    i_rl_a = parameters["i_rl_ma"] / 1000.0
    z_rl = parameters["u_rl"] / i_rl_a
    cos_phi_rl = parameters["p_rl"] / (parameters["u_rl"] * i_rl_a)
    phi_rl_rad = acos(cos_phi_rl)
    phi_rl = degrees(phi_rl_rad)
    r1_calc = z_rl * cos_phi_rl
    xl_calc = z_rl * sin(phi_rl_rad)
    l_mh = xl_calc / (2 * pi * parameters["f_rl_khz"])

    i_rc_a = parameters["i_rc_ma"] / 1000.0
    z_rc = parameters["u_rc"] / i_rc_a
    cos_phi_rc = parameters["p_rc"] / (parameters["u_rc"] * i_rc_a)
    phi_rc_rad = acos(cos_phi_rc)
    phi_rc = -degrees(phi_rc_rad)
    r2_calc = z_rc * cos_phi_rc
    xc_calc = z_rc * sin(phi_rc_rad)
    c_uf = 1000.0 / (2 * pi * parameters["f_rc_khz"] * xc_calc)

    denom = i_dc_a - u13_v / parameters["r_v"]
    if denom <= 0:
        raise ValueError("Сопротивление вольтметра слишком мало для корректной поправки.")
    r_corr = u13_v / denom

    return {
        "r13": r13,
        "r24": r24,
        "r_total": r_total,
        "i_dc_ma": i_dc_ma,
        "u13_v": u13_v,
        "z_rl": z_rl,
        "cos_phi_rl": cos_phi_rl,
        "phi_rl": phi_rl,
        "r1_calc": r1_calc,
        "xl_calc": xl_calc,
        "l_mh": l_mh,
        "z_rc": z_rc,
        "cos_phi_rc": cos_phi_rc,
        "phi_rc": phi_rc,
        "r2_calc": r2_calc,
        "xc_calc": xc_calc,
        "c_uf": c_uf,
        "r_corr": r_corr,
    }


def lab8_reference(parameters: dict[str, Any]) -> dict[str, float]:
    u = parameters["u_rms"]
    l1 = parameters["l1_mh"] * 1e-3
    c1 = parameters["c1_uf"] * 1e-6
    r1 = parameters["r1"]

    omega_rn = 1.0 / sqrt(l1 * c1)
    f_rn = omega_rn / (2 * pi)
    rho_rn = sqrt(l1 / c1)
    q_rn = rho_rn / r1
    i0_rn = u / r1
    u_c_rn = q_rn * u
    df_rn = f_rn / q_rn

    l2 = parameters["l2_mh"] * 1e-3
    c2 = parameters["c2_uf"] * 1e-6
    r2 = parameters["r2"]
    r3 = parameters["r3"]
    rho2 = sqrt(l2 / c2)
    omega_rt = sqrt((1.0 / (l2 * c2)) * ((rho2**2 - r2**2) / (rho2**2 - r3**2)))
    f_rt = omega_rt / (2 * pi)
    xl2 = omega_rt * l2
    xc2 = 1.0 / (omega_rt * c2)
    y1 = 1.0 / complex(r2, xl2)
    y2 = 1.0 / complex(r3, -xc2)
    g_rt = (y1 + y2).real
    g_rt_ms = g_rt * 1000.0
    z_rt = 1.0 / g_rt
    i1_rt = u * abs(y1)
    i2_rt = u * abs(y2)
    phi1_rt = degrees(atan2(xl2, r2))
    phi2_rt = -degrees(atan2(xc2, r3))
    i_in_rt = u * g_rt
    q_rt = abs(y2.imag) / g_rt
    df_rt = f_rt / q_rt

    return {
        "f_rn": f_rn,
        "rho_rn": rho_rn,
        "q_rn": q_rn,
        "i0_rn": i0_rn,
        "u_c_rn": u_c_rn,
        "df_rn": df_rn,
        "f_rt": f_rt,
        "g_rt_ms": g_rt_ms,
        "z_rt": z_rt,
        "i1_rt": i1_rt,
        "i2_rt": i2_rt,
        "phi1_rt": phi1_rt,
        "phi2_rt": phi2_rt,
        "i_in_rt": i_in_rt,
        "q_rt": q_rt,
        "df_rt": df_rt,
    }


def lab14_reference(parameters: dict[str, Any]) -> dict[str, float]:
    u = parameters["u_dc"]
    l_h = parameters["l_mh"] * 1e-3
    c_f = parameters["c_uf"] * 1e-6
    k_damp = parameters["k_damp"]

    r_kr = 2.0 * sqrt(l_h / c_f)
    tau_rl_s = l_h / r_kr
    tau_rl_ms = tau_rl_s * 1000.0
    i_inf_ma = (u / r_kr) * 1000.0
    u_l_tau = u * exp(-1.0)
    u_l_2tau = u * exp(-2.0)
    u_l_3tau = u * exp(-3.0)

    r_osc = k_damp * r_kr
    omega0 = 1.0 / sqrt(l_h * c_f)
    alpha = r_osc / (2.0 * l_h)
    omega_c = sqrt(omega0**2 - alpha**2)
    t_sv_s = 2 * pi / omega_c
    t_sv_ms = t_sv_s * 1000.0
    theta = alpha * t_sv_s

    t_peak_s = atan2(omega_c, alpha) / omega_c
    t_peak_ms = t_peak_s * 1000.0
    i_peak_ma = (u / (omega_c * l_h)) * exp(-alpha * t_peak_s) * sin(omega_c * t_peak_s) * 1000.0
    u_c_inf = u

    return {
        "r_kr": r_kr,
        "tau_rl_ms": tau_rl_ms,
        "i_inf_ma": i_inf_ma,
        "u_l_tau": u_l_tau,
        "u_l_2tau": u_l_2tau,
        "u_l_3tau": u_l_3tau,
        "r_osc": r_osc,
        "omega0": omega0,
        "alpha": alpha,
        "omega_c": omega_c,
        "t_sv_ms": t_sv_ms,
        "theta": theta,
        "t_peak_ms": t_peak_ms,
        "i_peak_ma": i_peak_ma,
        "u_c_inf": u_c_inf,
    }


def rl_switch_reference(p: dict) -> dict[str, float]:
    r, l = p["r1"] + p["r2"], p["l_h"]
    dc, um, psi = p["u_dc"], p["u_m"], radians(p["psi"])
    x = l * p["omega"]
    z, phi = hypot(r, x), atan2(x, r)
    im, alpha = um / z, psi - phi
    # Figure 58, circuit 11 bypasses R1. For row 9 use L from the table
    # in the initially bypassed branch, as explained in the attached report.
    dc0 = ac0 = 0.0
    if p["scheme"] == 11:
        dc0 = dc / p["r2"]
        ac0 = um / hypot(p["r2"], x) * sin(psi - atan2(x, p["r2"]))
    free = ac0 - im * sin(alpha)
    return {"r": r, "root": -r / l, "tau_ms": 1000 * l / r,
            "dc0": dc0, "dc_inf": dc / r, "dc_free": dc0 - dc / r,
            "ul0": dc - r * dc0, "ul_inf": 0,
            "itau": dc / r + (dc0 - dc / r) * exp(-1), "utau": (dc - r * dc0) * exp(-1),
            "xl": x, "z": z, "phi": degrees(phi), "alpha": degrees(alpha),
            "im_ma": im * 1000, "ac0_ma": ac0 * 1000, "free_ma": free * 1000,
            "ulm": x * im, "beta": degrees(alpha) + 90, "ul_free": -r * free,
            "ac_ul0": um * sin(psi) - r * ac0}


def harmonic_sheet_reference(p: dict) -> dict[str, float]:
    # Frequencies in kHz, periods in microseconds, angular frequencies in krad/s.
    from cmath import rect
    u = rect(p["u"] * sqrt(2), radians(p["a1"]))
    i2 = rect(p["im2"] / sqrt(2), radians(p["a2"]))
    i3 = rect(p["im3"] / sqrt(2), radians(p["a3"]))
    i4 = complex(p["re4"], p["im4"])
    i5 = rect(p["im5"] / sqrt(2), radians(p["a5"]))
    return dict(um=abs(u), a1=p["a1"], ur=u.real, ui=u.imag, w1=2*pi*p["f1"], t1=1000/p["f1"],
                f2=1000/p["t2"], w2=2000*pi/p["t2"], i2=abs(i2), a2=p["a2"], r2=i2.real, j2=i2.imag,
                r3=i3.real, j3=i3.imag, w3=2*pi*p["f3"], t3_ns=1e6/p["f3"],
                im4=abs(i4)*sqrt(2), i4=abs(i4), a4=degrees(atan2(i4.imag, i4.real)),
                w4=2000*pi/p["t4"], f4=1000/p["t4"],
                i5=abs(i5), r5=i5.real, j5=i5.imag, a5=p["a5"], f5=p["w5"]/(2*pi), t5=2000*pi/p["w5"],
                im6=p["im6"], w6=2*pi*p["f6"], a6=p["a6"])


def series_rlc_reference(p: dict) -> dict[str, float]:
    from cmath import rect, phase
    um = rect(p["um"], radians(p["psi"]))
    xl = p["omega"] * p["l_uh"] * 1e-6
    xc = 1e12 / (p["omega"] * p["c_pf"])
    z = complex(p["r"], xl - xc)
    u = um / sqrt(2)
    i = u / z
    ur, ul, uc = i*p["r"], i*1j*xl, -i*1j*xc
    s = u*i.conjugate()
    return dict(um_re=um.real, um_im=um.imag, psi=p["psi"], u=abs(u),
                xl=xl, xc=xc, x=z.imag, z=abs(z), phi=degrees(phase(z)),
                ir=i.real*1e6, ii=i.imag*1e6, i=abs(i)*1e3, im=abs(i)*sqrt(2)*1e3, ai=degrees(phase(i)),
                ur_re=ur.real*1e3, ur_im=ur.imag*1e3, ul_re=ul.real*1e6, ul_im=ul.imag*1e6,
                uc_re=uc.real, uc_im=uc.imag, p=s.real*1e6, q=s.imag*1e3, s=abs(s)*1e3,
                pf=1e6*p["r"]/abs(z), quality=sqrt(xl*xc)/p["r"])


SOLVERS = {
    "harmonic_sheet": harmonic_sheet_reference,
    "series_rlc": series_rlc_reference,
    "rl_switch": rl_switch_reference,
    "star_neutral": star_reference,
    "harmonic_signal": harmonic_reference,
    "parallel_rlc_bridge": parallel_rlc_reference,
    "delta_load": delta_reference,
    "transient_first_order": transient_1st_reference,
    "lab1_measurements": lab1_reference,
    "lab8_resonance": lab8_reference,
    "lab14_transients": lab14_reference,
}


def _build_star_formulas() -> dict[str, str]:
    f: dict[str, str] = {
        "u_n_re": "Re(Uₙ), Uₙ = (EₐYₐ + EᵦYᵦ + E꜀Y꜀) / (Yₐ + Yᵦ + Y꜀ + Yₙ)",
        "u_n_im": "Im(Uₙ), Uₙ = (EₐYₐ + EᵦYᵦ + E꜀Y꜀) / (Yₐ + Yᵦ + Y꜀ + Yₙ)",
        "u_n_abs": "|Uₙ| = √(Re(Uₙ)² + Im(Uₙ)²)",
        "i_n_re": "Re(Iₙ), Iₙ = Iₐ + Iᵦ + I꜀",
        "i_n_im": "Im(Iₙ), Iₙ = Iₐ + Iᵦ + I꜀",
        "i_n_abs": "|Iₙ| = √(Re(Iₙ)² + Im(Iₙ)²)",
        "s_total_re": "Re(S) = Re(Sₐ) + Re(Sᵦ) + Re(S꜀)",
        "s_total_im": "Im(S) = Im(Sₐ) + Im(Sᵦ) + Im(S꜀)",
        "p_total": "P = Pₐ + Pᵦ + P꜀",
        "q_total": "Q = Qₐ + Qᵦ + Q꜀",
    }
    for p, sym in (("a", "ₐ"), ("b", "ᵦ"), ("c", "꜀")):
        f[f"u_{p}_re"] = f"Re(U{sym}), U{sym} = E{sym} − Uₙ"
        f[f"u_{p}_im"] = f"Im(U{sym}), U{sym} = E{sym} − Uₙ"
        f[f"u_{p}_abs"] = f"|U{sym}| = √(Re(U{sym})² + Im(U{sym})²)"
        f[f"i_{p}_re"] = f"Re(I{sym}), I{sym} = U{sym} / Z{sym}"
        f[f"i_{p}_im"] = f"Im(I{sym}), I{sym} = U{sym} / Z{sym}"
        f[f"i_{p}_abs"] = f"|I{sym}| = |U{sym}| / |Z{sym}|"
        f[f"s_{p}_re"] = f"Re(S{sym}), S{sym} = U{sym}·conj(I{sym})"
        f[f"s_{p}_im"] = f"Im(S{sym}), S{sym} = U{sym}·conj(I{sym})"
        f[f"p_{p}"] = f"P{sym} = Re(U{sym}·conj(I{sym}))"
        f[f"q_{p}"] = f"Q{sym} = Im(U{sym}·conj(I{sym}))"
    for pair, name, s1, s2 in (("ab", "UAB", "Uₐ", "Uᵦ"), ("bc", "UBC", "Uᵦ", "U꜀"), ("ca", "UCA", "U꜀", "Uₐ")):
        f[f"u_{pair}_re"] = f"Re({name}), {name} = {s1} − {s2}"
        f[f"u_{pair}_im"] = f"Im({name}), {name} = {s1} − {s2}"
        f[f"u_{pair}_abs"] = f"|{name}| = √(Re({name})² + Im({name})²)"
    return f


def _build_delta_formulas() -> dict[str, str]:
    f: dict[str, str] = {
        "s_total_re": "Re(S) = Re(S_AB) + Re(S_BC) + Re(S_CA)",
        "s_total_im": "Im(S) = Im(S_AB) + Im(S_BC) + Im(S_CA)",
        "p_total": "P = P_AB + P_BC + P_CA",
        "q_total": "Q = Q_AB + Q_BC + Q_CA",
    }
    for key, u_name, z_name in (("ab", "U_AB", "Z_AB"), ("bc", "U_BC", "Z_BC"), ("ca", "U_CA", "Z_CA")):
        i_name = f"I_{key.upper()}"
        f[f"i_{key}_re"] = f"Re({i_name}), {i_name} = {u_name} / {z_name}"
        f[f"i_{key}_im"] = f"Im({i_name}), {i_name} = {u_name} / {z_name}"
        f[f"i_{key}_abs"] = f"|{i_name}| = |{u_name}| / |{z_name}|"
        f[f"s_{key}_re"] = f"Re(S_{key.upper()}), S_{key.upper()} = {u_name}·conj({i_name})"
        f[f"s_{key}_im"] = f"Im(S_{key.upper()}), S_{key.upper()} = {u_name}·conj({i_name})"
        f[f"p_{key}"] = f"P_{key.upper()} = Re({u_name}·conj({i_name}))"
        f[f"q_{key}"] = f"Q_{key.upper()} = Im({u_name}·conj({i_name}))"
    for key, name, expr in (("a", "I_A", "I_AB − I_CA"), ("b", "I_B", "I_BC − I_AB"), ("c", "I_C", "I_CA − I_BC")):
        f[f"i_{key}_re"] = f"Re({name}), {name} = {expr}"
        f[f"i_{key}_im"] = f"Im({name}), {name} = {expr}"
        f[f"i_{key}_abs"] = f"|{name}| = √(Re({name})² + Im({name})²)"
    return f


FIELD_FORMULAS: dict[str, dict[str, str]] = {
    "star_neutral": _build_star_formulas(),
    "harmonic_signal": {
        "omega_krad": "ω = 2π·f [крад/с]",
        "t_u_us": "T = 1000 / f [мкс]",
        "u_m": "Uₘ = √2·U",
        "um_re": "Re(U̇ₘ) = Uₘ·cos(ψᵤ)",
        "um_im": "Im(U̇ₘ) = Uₘ·sin(ψᵤ)",
        "f_i_khz": "fᵢ = 1000 / Tᵢ [кГц]",
        "omega_i_krad": "ωᵢ = 2π·fᵢ [крад/с]",
        "i_rms": "I = √(Re(I)² + Im(I)²)",
        "i_m": "Iₘ = √2·I",
        "psi_i": "ψᵢ = atan2(Im(I), Re(I)) [°]",
        "phi": "φ = ψᵤ − ψᵢ ∈ (−180°, 180°]",
        "cos_phi": "cos φ = cos(φ)",
        "u_zero": "u(0) = Uₘ·sin(ψᵤ) = Im(U̇ₘ)",
    },
    "parallel_rlc_bridge": {
        "y12_re": "Re(Y₁₂), Y₁₂ = 1 / (Z₁ + Z₂)",
        "y12_im": "Im(Y₁₂), Y₁₂ = 1 / (Z₁ + Z₂)",
        "y34_re": "Re(Y₃₄), Y₃₄ = 1 / (Z₃ + Z₄)",
        "y34_im": "Im(Y₃₄), Y₃₄ = 1 / (Z₃ + Z₄)",
        "i1_re": "Re(I₁), I₁ = U·Y₁₂",
        "i1_im": "Im(I₁), I₁ = U·Y₁₂",
        "i1_abs": "|I₁| = √(Re(I₁)² + Im(I₁)²)",
        "i2_re": "Re(I₂), I₂ = U·Y₃₄",
        "i2_im": "Im(I₂), I₂ = U·Y₃₄",
        "i2_abs": "|I₂| = √(Re(I₂)² + Im(I₂)²)",
        "i0_re": "Re(I₀), I₀ = I₁ + I₂",
        "i0_im": "Im(I₀), I₀ = I₁ + I₂",
        "i0_abs": "|I₀| = √(Re(I₀)² + Im(I₀)²)",
        "u12_re": "Re(U₁₂), U₁₂ = I₁·Z₁ − I₂·Z₃",
        "u12_im": "Im(U₁₂), U₁₂ = I₁·Z₁ − I₂·Z₃",
        "u12_abs": "|U₁₂| = √(Re(U₁₂)² + Im(U₁₂)²)",
        "s_re": "Re(S), S = U·conj(I₀)",
        "s_im": "Im(S), S = U·conj(I₀)",
        "p_total": "P = Re(U·conj(I₀))",
        "q_total": "Q = Im(U·conj(I₀))",
        "s_abs": "|S| = √(P² + Q²)",
    },
    "delta_load": _build_delta_formulas(),
    "transient_first_order": {
        "r23": "R₂₃ = R₂·R₃ / (R₂ + R₃)",
        "i1_st": "i₁у = E / (R₁ + R₂₃)",
        "i2_st": "i₂у = i₁у·R₃ / (R₂ + R₃)",
        "i3_st": "i₃у = i₁у·R₂ / (R₂ + R₃)",
        "r_eq": "Rэкв = R₂ + R₁·R₃ / (R₁ + R₃)",
        "p_root": "p = −Rэкв / L",
        "tau": "τ = L / Rэкв = 1 / |p|",
        "i2_0": "i₂(0⁺) = i₂(0⁻) = 0",
        "i1_0": "i₁(0⁺) = E / (R₁ + R₃)",
        "u_l_0": "uL(0⁺) = E − i₁(0⁺)·R₁",
        "a1": "A₁ = i₁(0⁺) − i₁у",
        "a2": "A₂ = i₂(0⁺) − i₂у",
        "a3": "A₃ = i₃(0⁺) − i₃у (i₃(0⁺) = i₁(0⁺))",
        "i2_tau": "i₂(τ) = i₂у + A₂·e⁻¹",
        "u_l_tau": "uL(τ) = uL(0⁺)·e⁻¹",
        "i1_tau": "i₁(τ) = i₁у + A₁·e⁻¹",
    },
    "lab1_measurements": {
        "r13": "R₁₃ = R₁·R₃ / (R₁ + R₃), Rₖ = k·N",
        "r24": "R₂₄ = R₂·R₄ / (R₂ + R₄), Rₖ = k·N",
        "r_total": "Rобщ = R₁₃ + R₂₄",
        "i_dc_ma": "I = (E / Rобщ)·1000 [мА]",
        "u13_v": "U₁₃ = (E / Rобщ)·R₁₃",
        "z_rl": "Z = U / I (I в А)",
        "cos_phi_rl": "cos φ = P / (U·I)",
        "phi_rl": "φ = +arccos(cos φ) [°]",
        "r1_calc": "R₁ = Z·cos φ",
        "xl_calc": "XL = Z·sin φ",
        "l_mh": "L = XL / (2π·f [кГц]) [мГн]",
        "z_rc": "Z = U / I (I в А)",
        "cos_phi_rc": "cos φ = P / (U·I)",
        "phi_rc": "φ = −arccos(cos φ) [°]",
        "r2_calc": "R₂ = Z·cos φ",
        "xc_calc": "XC = Z·sin |φ|",
        "c_uf": "C = 1000 / (2π·f [кГц]·XC) [мкФ]",
        "r_corr": "R₁₃,испр = U₁₃ / (I[А] − U₁₃ / Rᵥ)",
    },
    "lab8_resonance": {
        "f_rn": "fРН = 1 / (2π√(L₁·C₁))",
        "rho_rn": "ρ = √(L₁ / C₁)",
        "q_rn": "QРН = ρ / R₁",
        "i0_rn": "I₀ = U / R₁",
        "u_c_rn": "UC = QРН·U",
        "df_rn": "ΔfРН = fРН / QРН",
        "f_rt": "fРТ = ωРТ / (2π), ωРТ = √((1/(L₂C₂))·(ρ₂²−R₂²)/(ρ₂²−R₃²))",
        "g_rt_ms": "gРТ = Re(1/(R₂+jωL₂) + 1/(R₃−j/(ωC₂)))·1000 [мСм]",
        "z_rt": "ZРТ = 1 / gРТ [Ом]",
        "i1_rt": "I₁ = U / √(R₂² + (ωРТ·L₂)²)",
        "i2_rt": "I₂ = U / √(R₃² + 1/(ωРТ·C₂)²)",
        "phi1_rt": "φ₁ = +arctg(ωРТ·L₂ / R₂) [°]",
        "phi2_rt": "φ₂ = −arctg(1 / (ωРТ·C₂·R₃)) [°]",
        "i_in_rt": "Iвх = U·gРТ",
        "q_rt": "QРТ = |bC₂| / gРТ",
        "df_rt": "ΔfРТ = fРТ / QРТ",
    },
    "lab14_transients": {
        "r_kr": "Rкр = 2√(L / C)",
        "tau_rl_ms": "τ = (L / Rкр)·1000 [мс]",
        "i_inf_ma": "I∞ = (U / Rкр)·1000 [мА]",
        "u_l_tau": "uL(τ) = U·e⁻¹",
        "u_l_2tau": "uL(2τ) = U·e⁻²",
        "u_l_3tau": "uL(3τ) = U·e⁻³",
        "r_osc": "Rкол = k·Rкр",
        "omega0": "ω₀ = 1 / √(L·C)",
        "alpha": "α = Rкол / (2L)",
        "omega_c": "ωс = √(ω₀² − α²)",
        "t_sv_ms": "Tсв = (2π / ωс)·1000 [мс]",
        "theta": "Θ = α·Tсв [с]",
        "t_peak_ms": "tпик = arctg(ωс / α) / ωс · 1000 [мс]",
        "i_peak_ma": "iпик = (U / (ωс·L))·e^(−α·tпик)·sin(ωс·tпик)·1000 [мА]",
        "u_c_inf": "uC(∞) = U",
    },
}


def compute_reference(topology: str, parameters: dict[str, Any]) -> dict[str, float] | None:
    solver = SOLVERS.get(topology)
    if solver is None:
        return None
    return solver(parameters)


def evaluate_run_fields(schema: dict, parameters: dict, answers: dict) -> dict[str, dict[str, Any]]:
    """Return per-field reference value, calculation formula, filled flag, and correctness for teacher view."""
    topology = schema.get("topology")
    if not topology:
        return {}
    expected = compute_reference(topology, parameters)
    if expected is None:
        return {}
    tol_fn = star_within_tolerance if topology == "star_neutral" or schema.get("round_digits") == 1 else within_tolerance_general
    formulas = schema.get("formulas") or FIELD_FORMULAS.get(topology, {})
    evaluation: dict[str, dict[str, Any]] = {}
    for key, ref_val in expected.items():
        raw = answers.get(key)
        text = str(raw).strip() if raw is not None else ""
        filled = text != ""
        correct = False
        if filled:
            try:
                parsed = float(text.replace("−", "-").replace(",", "."))
                if parsed == parsed:
                    correct = bool(tol_fn(parsed, ref_val))
            except ValueError:
                correct = False
        evaluation[key] = {
            "expected": ref_val,
            "formula": formulas.get(key, ""),
            "correct": correct,
            "filled": filled,
        }
    return evaluation


def diagnose_practice(schema: dict, parameters: dict, answers: dict) -> dict | None:
    topology = schema.get("topology")
    if schema.get("format_version") != 1 or topology not in SOLVERS:
        return None
    tol_fn = star_within_tolerance if topology == "star_neutral" or schema.get("round_digits") == 1 else within_tolerance_general
    try:
        expected = SOLVERS[topology](parameters)
        fields = [
            (step["key"], field["key"])
            for step in schema["steps"]
            for row in step["rows"]
            for field in row["fields"]
        ]
        if len(fields) != len(expected) or {key for _, key in fields} != expected.keys() or answers.keys() != expected.keys():
            return None
        mistakes = {}
        for step, key in fields:
            if not tol_fn(float(answers[key]), expected[key]):
                mistakes[key] = step
    except (KeyError, TypeError, ValueError, ArithmeticError):
        return None
    return {
        "rule": RULES[topology],
        "checked": len(fields),
        "correct": len(fields) - len(mistakes),
        "first_error": next(iter(mistakes), None),
        "mistakes": mistakes,
    }
