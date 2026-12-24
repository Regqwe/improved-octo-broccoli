"""Schemas and TestVersion specs for all additional TOE practices and laboratory works."""
from .three_phase import STAR_TEST, field, phasor


def power_four(prefix: str, label: str) -> dict:
    return {
        "label": label,
        "fields": [
            field(f"s_{prefix}_re", "Re S", "В·А"),
            field(f"s_{prefix}_im", "Im S", "В·А"),
            field(f"p_{prefix}", "P", "Вт"),
            field(f"q_{prefix}", "Q", "вар"),
        ],
    }


P21_TEST = {
    "format_version": 1,
    "topology": "harmonic_signal",
    "intro": "Определите угловую частоту, период, амплитуду, комплексные и фазовые характеристики гармонических напряжения u(t) и тока i(t) в синусной системе отсчёта.",
    "steps": [
        {
            "number": 1,
            "key": "u_params",
            "title": "Характеристики напряжения u(t)",
            "method": [
                "ω = 2π·f (при f в кГц получаем ω в крад/с); T = 1000 / f [мкс].",
                "Uₘ = √2·U; U̇ₘ = Uₘ·cos(ψᵤ) + j·Uₘ·sin(ψᵤ).",
            ],
            "rows": [
                {"label": "Частота и амплитуда", "fields": [field("omega_krad", "ω", "крад/с"), field("t_u_us", "T", "мкс"), field("u_m", "Uₘ", "В")]},
                {"label": "Комплексная амплитуда Uₘ", "fields": [field("um_re", "Re Uₘ", "В"), field("um_im", "Im Uₘ", "В")]},
            ],
        },
        {
            "number": 2,
            "key": "i_params",
            "title": "Характеристики тока i(t) по комплексу I",
            "method": [
                "fᵢ = 1000 / Tᵢ [кГц]; ωᵢ = 2π·fᵢ [крад/с].",
                "I = √(Re² + Im²); Iₘ = √2·I; ψᵢ = atan2(Im I, Re I) [°].",
            ],
            "rows": [
                {"label": "Частота и действующее/амплитудное значение", "fields": [field("f_i_khz", "fᵢ", "кГц"), field("omega_i_krad", "ωᵢ", "крад/с"), field("i_rms", "I", "А"), field("i_m", "Iₘ", "А"), field("psi_i", "ψᵢ", "°")]},
            ],
        },
        {
            "number": 3,
            "key": "phase_shift",
            "title": "Сдвиг фаз и мгновенное значение",
            "method": [
                "φ = ψᵤ − ψᵢ ∈ (−180°, 180°]; cos φ = cos(φ).",
                "Начальное мгновенное значение u(0) = Uₘ·sin(ψᵤ) = Im U̇ₘ.",
            ],
            "rows": [
                {"label": "Фазовые соотношения", "fields": [field("phi", "φ", "°"), field("cos_phi", "cos φ", ""), field("u_zero", "u(0)", "В")]},
            ],
        },
        {
            "number": 4,
            "key": "diagram",
            "title": "Векторная диаграмма",
            "method": ["Отложите на комплексной плоскости векторы U̇ₘ и İ под углами ψᵤ и ψᵢ."],
            "rows": [],
        },
    ],
}

P22_TEST = {
    "format_version": 1,
    "topology": "parallel_rlc_bridge",
    "intro": "Рассчитайте разветвлённую цепь с двумя параллельными ветвями Z₁+Z₂ и Z₃+Z₄ под комплексным напряжением U, а также показание вольтметра U₁₂ между средними точками ветвей (Пример 1.2).",
    "steps": [
        {
            "number": 1,
            "key": "admittances",
            "title": "Проводимости параллельных ветвей",
            "method": [
                "Z = R + j(XL − XC); Y₁₂ = 1 / (Z₁ + Z₂); Y₃₄ = 1 / (Z₃ + Z₄).",
            ],
            "rows": [
                {"label": "Ветвь 1 (Z₁ + Z₂)", "fields": [field("y12_re", "Re Y₁₂", "См"), field("y12_im", "Im Y₁₂", "См")]},
                {"label": "Ветвь 2 (Z₃ + Z₄)", "fields": [field("y34_re", "Re Y₃₄", "См"), field("y34_im", "Im Y₃₄", "См")]},
            ],
        },
        {
            "number": 2,
            "key": "branch_currents",
            "title": "Токи параллельных ветвей",
            "method": ["I₁ = U·Y₁₂; I₂ = U·Y₃₄."],
            "rows": [phasor("i1", "Ток I₁", "А"), phasor("i2", "Ток I₂", "А")],
        },
        {
            "number": 3,
            "key": "total_current",
            "title": "Ток неразветвлённой части",
            "method": ["По первому закону Кирхгофа I₀ = I₁ + I₂."],
            "rows": [phasor("i0", "Ток I₀", "А")],
        },
        {
            "number": 4,
            "key": "voltmeter",
            "title": "Напряжение между точками 1 и 2",
            "method": ["U₁₂ = I₁·Z₁ − I₂·Z₃; идеальный вольтметр показывает модуль |U₁₂|."],
            "rows": [phasor("u12", "Напряжение U₁₂", "В")],
        },
        {
            "number": 5,
            "key": "power",
            "title": "Мощности всей цепи",
            "method": ["S = U·conj(I₀) = P + jQ; Sполн = |S|."],
            "rows": [
                {
                    "label": "Полная, активная и реактивная мощности",
                    "fields": [
                        field("s_re", "Re S", "В·А"),
                        field("s_im", "Im S", "В·А"),
                        field("p_total", "P", "Вт"),
                        field("q_total", "Q", "вар"),
                        field("s_abs", "|S|", "В·А"),
                    ],
                }
            ],
        },
        {
            "number": 6,
            "key": "diagram",
            "title": "Векторная диаграмма",
            "method": ["Постройте на комплексной плоскости векторы напряжения U̇, токов ветвей İ₁, İ₂, общего тока İ₀ и напряжения U̇₁₂."],
            "rows": [],
        },
    ],
}

PD_TEST = {
    "format_version": 1,
    "topology": "delta_load",
    "intro": "Рассчитайте несимметричную трёхфазную нагрузку, соединённую треугольником. Порядок фаз ABC, за начало отсчёта принято U_AB = Uл∠0°, U_BC = Uл∠−120°, U_CA = Uл∠+120°.",
    "steps": [
        {
            "number": 1,
            "key": "voltages",
            "title": "Линейные (фазные) напряжения",
            "method": ["U_AB = Uл∠0°, U_BC = Uл∠−120°, U_CA = Uл∠+120°."],
            "rows": [],
        },
        {
            "number": 2,
            "key": "phase_currents",
            "title": "Фазные токи треугольника",
            "method": ["I_AB = U_AB / Z_AB; I_BC = U_BC / Z_BC; I_CA = U_CA / Z_CA."],
            "rows": [phasor("i_ab", "I_AB", "А"), phasor("i_bc", "I_BC", "А"), phasor("i_ca", "I_CA", "А")],
        },
        {
            "number": 3,
            "key": "line_currents",
            "title": "Линейные токи по первому закону Кирхгофа",
            "method": ["I_A = I_AB − I_CA; I_B = I_BC − I_AB; I_C = I_CA − I_BC."],
            "rows": [phasor("i_a", "I_A", "А"), phasor("i_b", "I_B", "А"), phasor("i_c", "I_C", "А")],
        },
        {
            "number": 4,
            "key": "power",
            "title": "Мощности фаз и всей цепи",
            "method": ["Для каждой фазы S = U·conj(I); суммарная мощность равна сумме по трём ветвям."],
            "rows": [power_four("ab", "Фаза AB"), power_four("bc", "Фаза BC"), power_four("ca", "Фаза CA"), power_four("total", "Вся цепь")],
        },
        {
            "number": 5,
            "key": "diagram",
            "title": "Векторная диаграмма",
            "method": ["Отложите треугольник линейных напряжений U_AB, U_BC, U_CA, фазные токи и линейные токи по 1-му закону Кирхгофа."],
            "rows": [],
        },
    ],
}

P51_TEST = {
    "format_version": 1,
    "topology": "transient_first_order",
    "intro": "Рассчитайте переходный процесс в разветвлённой цепи 1-го порядка классическим методом (Пример 2 ПЗ 5.1): источник ЭДС E и резистор R₁ питают параллельные ветви (R₂ + L) и R₃; ключ замыкается при нулевом начальном токе катушки i₂(0⁻) = 0.",
    "steps": [
        {
            "number": 1,
            "key": "steady",
            "title": "Установившийся режим (t → ∞)",
            "method": [
                "Катушка в постоянном установившемся режиме закорочена: R₂₃ = R₂·R₃ / (R₂ + R₃).",
                "i₁у = E / (R₁ + R₂₃); i₂у = i₁у·R₃ / (R₂ + R₃); i₃у = i₁у·R₂ / (R₂ + R₃).",
            ],
            "rows": [
                {"label": "Параметры установившегося режима", "fields": [field("r23", "R₂₃", "Ом"), field("i1_st", "i₁у", "А"), field("i2_st", "i₂у", "А"), field("i3_st", "i₃у", "А")]},
            ],
        },
        {
            "number": 2,
            "key": "roots",
            "title": "Характеристическое уравнение и τ",
            "method": [
                "Отключите ЭДС (закоротите). Входное сопротивление со стороны катушки Rэкв = R₂ + R₁·R₃ / (R₁ + R₃).",
                "Из Z(p) = 0 получаем корень p = −Rэкв / L и постоянную времени τ = 1 / |p| = L / Rэкв.",
            ],
            "rows": [
                {"label": "Собственные параметры", "fields": [field("r_eq", "Rэкв", "Ом"), field("p_root", "p", "с⁻¹"), field("tau", "τ", "с")]},
            ],
        },
        {
            "number": 3,
            "key": "initial",
            "title": "Независимые и зависимые начальные условия (t = 0⁺)",
            "method": [
                "По 1-му закону коммутации i₂(0⁺) = i₂(0⁻) = 0.",
                "При t = 0⁺ ток i₁(0⁺) = E / (R₁ + R₃), напряжение uL(0⁺) = E − i₁(0⁺)·R₁.",
            ],
            "rows": [
                {"label": "Момент коммутации", "fields": [field("i2_0", "i₂(0⁺)", "А"), field("i1_0", "i₁(0⁺)", "А"), field("u_l_0", "uL(0⁺)", "В")]},
            ],
        },
        {
            "number": 4,
            "key": "constants",
            "title": "Постоянные интегрирования A₁, A₂, A₃",
            "method": ["Aₖ = iₖ(0⁺) − iₖу для каждой ветви (учтите, что i₃(0⁺) = i₁(0⁺))."],
            "rows": [
                {"label": "Коэффициенты при e^(pt)", "fields": [field("a1", "A₁", "А"), field("a2", "A₂", "А"), field("a3", "A₃", "А")]},
            ],
        },
        {
            "number": 5,
            "key": "at_tau",
            "title": "Контрольные значения в момент t = τ",
            "method": ["iₖ(τ) = iₖу + Aₖ·e⁻¹; uL(τ) = uL(0⁺)·e⁻¹."],
            "rows": [
                {"label": "Отклик при t = τ", "fields": [field("i2_tau", "i₂(τ)", "А"), field("u_l_tau", "uL(τ)", "В"), field("i1_tau", "i₁(τ)", "А")]},
            ],
        },
    ],
}

LR1_TEST = {
    "format_version": 1,
    "topology": "lab1_measurements",
    "intro": "Выполните расчётную часть ЛР № 1 по номеру N в журнале: схема постоянного тока (R₁ = N, R₂ = 2N, R₃ = 3N, R₄ = 4N; пары R₁∥R₃ и R₂∥R₄ соединены последовательно с E), косвенное измерение L и C по показаниям приборов и поправка вольтметра Rᵥ.",
    "steps": [
        {
            "number": 1,
            "key": "dc_circuit",
            "title": "Схема постоянного тока (R₁ = N … R₄ = 4N)",
            "method": [
                "R₁₃ = R₁·R₃ / (R₁ + R₃); R₂₄ = R₂·R₄ / (R₂ + R₄); Rобщ = R₁₃ + R₂₄.",
                "I = (E / Rобщ) · 1000 [мА]; U₁₃ = (E / Rобщ) · R₁₃ [В].",
            ],
            "rows": [
                {"label": "Параметры и режим DC", "fields": [field("r13", "R₁₃", "Ом"), field("r24", "R₂₄", "Ом"), field("r_total", "Rобщ", "Ом"), field("i_dc_ma", "I", "мА"), field("u13_v", "U₁₃", "В")]},
            ],
        },
        {
            "number": 2,
            "key": "rl_indirect",
            "title": "Косвенное определение индуктивности ветви R₁L",
            "method": [
                "Z = U / I (переведите I в амперы); cos φ = P / (U·I); φ = +arccos(cos φ) в градусах.",
                "R₁ = Z·cos φ; XL = Z·sin φ; L [мГн] = XL / (2π·f [кГц]).",
            ],
            "rows": [
                {"label": "Импеданс и сдвиг фаз R₁L", "fields": [field("z_rl", "Z", "Ом"), field("cos_phi_rl", "cos φ", ""), field("phi_rl", "φ", "°")]},
                {"label": "Параметры катушки", "fields": [field("r1_calc", "R₁", "Ом"), field("xl_calc", "XL", "Ом"), field("l_mh", "L", "мГн")]},
            ],
        },
        {
            "number": 3,
            "key": "rc_indirect",
            "title": "Косвенное определение ёмкости ветви R₂C",
            "method": [
                "Z = U / I; cos φ = P / (U·I); для ёмкостной ветви угол отрицателен φ = −arccos(cos φ) [°].",
                "R₂ = Z·cos φ; XC = Z·sin |φ|; C [мкФ] = 1000 / (2π·f [кГц]·XC).",
            ],
            "rows": [
                {"label": "Импеданс и сдвиг фаз R₂C", "fields": [field("z_rc", "Z", "Ом"), field("cos_phi_rc", "cos φ", ""), field("phi_rc", "φ", "°")]},
                {"label": "Параметры конденсатора", "fields": [field("r2_calc", "R₂", "Ом"), field("xc_calc", "XC", "Ом"), field("c_uf", "C", "мкФ")]},
            ],
        },
        {
            "number": 4,
            "key": "voltmeter_corr",
            "title": "Поправка на сопротивление вольтметра",
            "method": ["Для схемы замера U₁₃, I с параллельным вольтметром Rᵥ: R₁₃,испр = U₁₃ / (I[А] − U₁₃ / Rᵥ)."],
            "rows": [
                {"label": "Уточнённое сопротивление", "fields": [field("r_corr", "R₁₃,испр", "Ом")]},
            ],
        },
    ],
}

LR8_TEST = {
    "format_version": 1,
    "topology": "lab8_resonance",
    "intro": "Выполните расчёт ЛР № 8 для последовательного (R₁L₁C₁) и параллельного (ветви R₂ + jωL₂ и R₃ − j/(ωC₂)) колебательных контуров при действующем напряжении U.",
    "steps": [
        {
            "number": 1,
            "key": "series_res",
            "title": "Резонанс напряжений (последовательный R₁L₁C₁)",
            "method": [
                "fРН = 1 / (2π√(L₁C₁)); ρ = √(L₁ / C₁); Q = ρ / R₁.",
                "I₀ = U / R₁; UC = Q·U; Δf = fРН / Q.",
            ],
            "rows": [
                {"label": "Резонансные параметры и полоса пропускания", "fields": [field("f_rn", "fРН", "Гц"), field("rho_rn", "ρ", "Ом"), field("q_rn", "QРН", ""), field("i0_rn", "I₀", "А"), field("u_c_rn", "UC", "В"), field("df_rn", "ΔfРН", "Гц")]},
            ],
        },
        {
            "number": 2,
            "key": "parallel_freq",
            "title": "Резонанс токов: частота и входная проводимость",
            "method": [
                "ωРТ = √((1/(L₂C₂)) · (ρ₂² − R₂²) / (ρ₂² − R₃²)), где ρ₂ = √(L₂/C₂); fРТ = ωРТ / (2π).",
                "gРТ = Re(1/(R₂+jωL₂) + 1/(R₃−j/(ωC₂))) [мСм]; ZРТ = 1 / gРТ.",
            ],
            "rows": [
                {"label": "Резонансный режим параллельного контура", "fields": [field("f_rt", "fРТ", "Гц"), field("g_rt_ms", "gРТ", "мСм"), field("z_rt", "ZРТ", "Ом")]},
            ],
        },
        {
            "number": 3,
            "key": "parallel_currents",
            "title": "Токи ветвей, углы сдвига и входной ток при РТ",
            "method": [
                "I₁ = U / |Z₁|, φ₁ = +arctg(XL₂ / R₂); I₂ = U / |Z₂|, φ₂ = −arctg(XC₂ / R₃).",
                "Iвх = U · gРТ.",
            ],
            "rows": [
                {"label": "Токи и углы ветвей при fРТ", "fields": [field("i1_rt", "I₁", "А"), field("i2_rt", "I₂", "А"), field("phi1_rt", "φ₁", "°"), field("phi2_rt", "φ₂", "°"), field("i_in_rt", "Iвх", "А")]},
            ],
        },
        {
            "number": 4,
            "key": "parallel_q",
            "title": "Добротность и полоса пропускания при РТ",
            "method": ["QРТ = bC₂ / gРТ; ΔfРТ ≈ fРТ / QРТ."],
            "rows": [
                {"label": "Избирательность контура", "fields": [field("q_rt", "QРТ", ""), field("df_rt", "ΔfРТ", "Гц")]},
            ],
        },
        {
            "number": 5,
            "key": "diagram",
            "title": "Векторные диаграммы при резонансе",
            "method": [
                "Последовательный контур (РН): отложите опорный ток I₀ (∠0°), напряжения U_R, U_L (+90°), U_C (−90°) и входное U = U_R.",
                "Параллельный контур (РТ): отложите опорное напряжение U (∠0°), токи ветвей I₁ (отстаёт на φ₁), I₂ (опережает на φ₂) и входной ток I = I₁ + I₂.",
            ],
            "rows": [],
        },
    ],
}

LR14_TEST = {
    "format_version": 1,
    "topology": "lab14_transients",
    "intro": "Выполните расчёт ЛР № 14 при подключении к постоянному напряжению U: сначала RL-цепь 1-го порядка с сопротивлением R = Rкр = 2√(L/C), затем колебательную RLC-цепь 2-го порядка с R = k·Rкр.",
    "steps": [
        {
            "number": 1,
            "key": "rl_first_order",
            "title": "Цепь 1-го порядка RL при R = Rкр",
            "method": [
                "Rкр = 2√(L/C); τ = (L / Rкр)·1000 [мс]; I∞ = (U / Rкр)·1000 [мА].",
                "uL(t) = U·e^(−t/τ) при t = τ, 2τ, 3τ.",
            ],
            "rows": [
                {"label": "Параметры RL", "fields": [field("r_kr", "Rкр", "Ом"), field("tau_rl_ms", "τ", "мс"), field("i_inf_ma", "I∞", "мА")]},
                {"label": "Напряжение на катушке", "fields": [field("u_l_tau", "uL(τ)", "В"), field("u_l_2tau", "uL(2τ)", "В"), field("u_l_3tau", "uL(3τ)", "В")]},
            ],
        },
        {
            "number": 2,
            "key": "rlc_params",
            "title": "Колебательный RLC-контур (R = k·Rкр)",
            "method": [
                "Rкол = k·Rкр; ω₀ = 1 / √(LC); α = Rкол / (2L); ωс = √(ω₀² − α²).",
            ],
            "rows": [
                {"label": "Собственные характеристики", "fields": [field("r_osc", "Rкол", "Ом"), field("omega0", "ω₀", "рад/с"), field("alpha", "α", "с⁻¹"), field("omega_c", "ωс", "рад/с")]},
            ],
        },
        {
            "number": 3,
            "key": "rlc_oscillations",
            "title": "Период и логарифмический декремент затухания",
            "method": ["Tсв = (2π / ωс)·1000 [мс]; Θ = α·Tсв [с]."],
            "rows": [
                {"label": "Период и декремент", "fields": [field("t_sv_ms", "Tсв", "мс"), field("theta", "Θ", "")]},
            ],
        },
        {
            "number": 4,
            "key": "rlc_extremum",
            "title": "Первый максимум тока и установившееся напряжение",
            "method": [
                "Первый максимум тока наступает при tg(ωс·tпик) = ωс / α: tпик = arctg(ωс/α) / ωс.",
                "iпик = (U / (ωс·L))·e^(−α·tпик)·sin(ωс·tпик)·1000 [мА]; uC(∞) = U.",
            ],
            "rows": [
                {"label": "Максимум тока и финал", "fields": [field("t_peak_ms", "tпик", "мс"), field("i_peak_ma", "iпик", "мА"), field("u_c_inf", "uC(∞)", "В")]},
            ],
        },
    ],
}

PY_TEST = {
    **STAR_TEST,
    "intro": "Практическое занятие «Соединение потребителей звездой» (ПЗ Y): выполните полный расчёт несимметричной трёхфазной цепи с нейтральным проводом Rₙ и постройте векторную диаграмму.",
}

ADDITIONAL_PRACTICES = (
    ("toe-p21", "ПЗ 2.1 · Гармонические колебания", P21_TEST),
    ("toe-p22", "ПЗ 2.2 · Разветвлённые цепи RLC", P22_TEST),
    ("toe-py", "ПЗ Y · Соединение потребителей звездой", PY_TEST),
    ("toe-pd", "ПЗ Δ · Трёхфазная цепь «Треугольник»", PD_TEST),
    ("toe-p51", "ПЗ 5.1 · Переходные процессы 1-го порядка", P51_TEST),
    ("toe-lr1", "ЛР № 1 · Измерение величин и параметров", LR1_TEST),
    ("toe-lr8", "ЛР № 8 · Резонансы напряжений и токов", LR8_TEST),
    ("toe-lr14", "ЛР № 14 · Переходные процессы 1-го и 2-го порядков", LR14_TEST),
)
