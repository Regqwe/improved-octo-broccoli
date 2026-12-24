import { useEffect, useId, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { RotateCcw } from 'lucide-react';
import { Signals } from './signals';

const format = (value: number, digits = 2) => value.toLocaleString('ru-RU', { maximumFractionDigits: digits });
const formatInput = (n: number) => (Number.isFinite(n) ? String(Number(n.toFixed(4))) : '');
const exactNumber = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
const partialDecimal = /^[+−-]?\d*(?:[.,]\d*)?$/;

function parseNum(raw: string): number | null {
  const norm = raw.trim().replace('−', '-').replace(',', '.');
  if (!exactNumber.test(norm)) return null;
  const val = Number(norm);
  return Number.isFinite(val) ? val : null;
}

function Slider({ label, unit, value, set, min, max, step = 1 }: {
  label: string; unit: string; value: number; set: (n: number) => void; min: number; max: number; step?: number;
}) {
  const [draft, setDraft] = useState(() => formatInput(value));
  const [editing, setEditing] = useState(false);
  const inputId = useId();

  useEffect(() => {
    if (!editing) setDraft(formatInput(value));
  }, [value, editing]);

  function handleTextChange(raw: string) {
    if (raw.length > 16 || !partialDecimal.test(raw.trim())) return;
    setDraft(raw);
    const parsed = parseNum(raw);
    if (parsed !== null && parsed >= min && parsed <= max) {
      set(parsed);
    }
  }

  function commitDraft() {
    setEditing(false);
    const parsed = parseNum(draft);
    if (parsed !== null) {
      const clamped = Math.min(max, Math.max(min, parsed));
      set(clamped);
      setDraft(formatInput(clamped));
    } else {
      setDraft(formatInput(value));
    }
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      commitDraft();
      e.currentTarget.blur();
    } else if (e.key === 'Escape') {
      setEditing(false);
      setDraft(formatInput(value));
      e.currentTarget.blur();
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const delta = e.key === 'ArrowUp' ? step : -step;
      const next = Math.min(max, Math.max(min, Number((value + delta).toFixed(4))));
      set(next);
      setDraft(formatInput(next));
    }
  }

  return <div className="slider">
    <div className="slider-head">
      <label htmlFor={inputId}>{label}</label>
      <div className="slider-num">
        <input
          id={inputId}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          aria-label={`${label}, ${unit}`}
          title={`Введите точное значение от ${format(min)} до ${format(max)} ${unit}`}
          value={draft}
          onFocus={(e) => { setEditing(true); e.currentTarget.select(); }}
          onChange={(e) => handleTextChange(e.currentTarget.value)}
          onBlur={commitDraft}
          onKeyDown={handleKeyDown}
        />
        <span className="slider-unit">{unit}</span>
      </div>
    </div>
    <input
      type="range"
      aria-label={label}
      min={min}
      max={max}
      step={step}
      value={Math.min(max, Math.max(min, value))}
      aria-valuetext={format(value) + ' ' + unit}
      onChange={e => set(e.currentTarget.valueAsNumber)}
    />
  </div>;
}

function Readings({ values }: { values: [string, string][] }) {
  return <div className="readings" aria-live="polite">
    {values.map(([label, value]) => <div key={label}><small>{label}</small><strong>{value}</strong></div>)}
  </div>;
}

function Curve({ xMax, yMax, yMin = 0, xLabel, yLabel, fn, mark, reference, extraMarks = [], caption }: {
  xMax: number; yMax: number; yMin?: number; xLabel: string; yLabel: string;
  fn: (x: number) => number; mark: number; reference: number | null;
  extraMarks?: number[]; caption: string;
}) {
  const x = (u: number) => 64 + 524 * u / xMax;
  const span = (yMax - yMin) || 1;
  const y = (v: number) => 252 - 208 * (v - yMin) / span;
  const marks = [...(reference !== null ? [reference] : []), mark, ...extraMarks].filter(v => v >= 0 && v <= xMax);
  const points = [...Array.from({ length: 601 }, (_, i) => xMax * i / 600), ...marks].sort((a, b) => a - b);
  const d = points.map((v, i) => (i ? 'L' : 'M') + x(v).toFixed(2) + ' ' + y(fn(v)).toFixed(2)).join('');
  return <svg viewBox="0 0 620 310" className="curve" role="img" aria-label={caption}>
    {Array.from({ length: 6 }, (_, i) => {
      const yVal = yMin + (span * i) / 5;
      return <g key={i}>
        <path d={'M64 ' + y(yVal) + ' H588 M' + x(i * xMax / 5) + ' 44 V252'} stroke="#d9e3ef" fill="none"/>
        <text textAnchor="end" x="53" y={y(yVal) + 5}>{format(yVal, 3)}</text>
        <text textAnchor="middle" x={x(i * xMax / 5)} y="276">{format(i * xMax / 5, 2)}</text>
      </g>;
    })}
    {yMin < 0 && yMax > 0 && <path d={'M64 ' + y(0) + ' H588'} stroke="#94a3b8" strokeDasharray="3 3" fill="none"/>}
    <text x="64" y="24">{yLabel}</text><text x="588" y="302" textAnchor="end">{xLabel}</text>
    <path d="M64 34 V252 H598" stroke="#7990ac" fill="none"/>
    {reference !== null && reference >= 0 && reference <= xMax &&
      <path d={'M' + x(reference) + ' 38V252'} stroke="#617c9b" strokeDasharray="4 5" strokeWidth="1.5"/>}
    {extraMarks.filter(m => m >= 0 && m <= xMax).map((m, i) => (
      <path key={i} d={'M' + x(m) + ' 44V252'} stroke="#94a3b8" strokeDasharray="2 4" strokeWidth="1.2"/>
    ))}
    <path d={d} stroke="#0664d9" fill="none" strokeWidth="3"/>
    <path d={'M64 ' + y(fn(mark)) + ' H' + x(mark) + ' V252'} stroke="#c45711" strokeDasharray="5 3" strokeWidth="1.5" fill="none"/>
    <circle r="6" cx={x(mark)} cy={y(fn(mark))} fill="#c45711" stroke="white" strokeWidth="2"/>
  </svg>;
}

function Measurements() {
  const [branch, setBranch] = useState<'rl' | 'rc'>('rl');
  const [u, setU] = useState(12);
  const [r, setR] = useState(25);
  const [fKhz, setFKhz] = useState(1);
  const [lMh, setLMh] = useState(8);
  const [cUf, setCUf] = useState(5);
  const [realMeters, setRealMeters] = useState(false);

  const w = 2 * Math.PI * fKhz * 1e3;
  const x = branch === 'rl' ? w * (lMh * 1e-3) : 1 / (w * (cUf * 1e-6));
  const zTrue = Math.hypot(r, x);
  const phiRad = branch === 'rl' ? Math.atan2(x, r) : -Math.atan2(x, r);
  const phiDeg = (phiRad * 180) / Math.PI;
  const rv = 1000;
  const ra = 1;
  const iTrue = u / zTrue;
  // Simulate parallel voltmeter leakage and series ammeter drop when toggled on
  const iMeasured = realMeters ? Math.hypot(u / zTrue + (u * r) / (rv * zTrue), (branch === 'rl' ? -1 : 1) * (u * x) / (zTrue ** 2)) : iTrue;
  const uMeasured = realMeters ? Math.max(0.1, u - ra * iMeasured) : u;
  const p = uMeasured * iMeasured * Math.cos(phiRad);
  const zMeas = uMeasured / iMeasured;
  const rCorrected = realMeters ? uMeasured / Math.max(1e-4, iMeasured * Math.cos(phiRad) - uMeasured / rv) : r;

  const uWave = (deg: number) => 115 - 70 * Math.sin((deg * Math.PI) / 180);
  const iWave = (deg: number) => 115 - 52 * Math.sin(((deg - phiDeg) * Math.PI) / 180);
  const buildWave = (fn: (d: number) => number) =>
    Array.from({ length: 145 }, (_, k) => {
      const deg = k * 5;
      return `${k === 0 ? 'M' : 'L'}${(50 + (deg / 720) * 520).toFixed(1)} ${fn(deg).toFixed(1)}`;
    }).join(' ');

  const xZeroU = 50 + (360 / 720) * 520;
  const xZeroI = 50 + ((360 + phiDeg) / 720) * 520;

  return <div className="bench">
    <div className="controls">
      <h2>ЛР 1 · Измерение L, C и φ</h2>
      <p className="muted small">Косвенное измерение параметров по вольтметру, амперметру, ваттметру и осциллограмме (2 периода).</p>
      <div className="segmented">
        <button aria-pressed={branch === 'rl'} onClick={() => { setBranch('rl'); setFKhz(1); }}>Ветвь R₁L</button>
        <button aria-pressed={branch === 'rc'} onClick={() => { setBranch('rc'); setFKhz(4); }}>Ветвь R₂C</button>
      </div>
      <Slider label="Напряжение E" unit="В" min={5} max={30} value={u} set={setU}/>
      <Slider label="Сопротивление R" unit="Ом" min={5} max={100} value={r} set={setR}/>
      <Slider label="Частота f" unit="кГц" min={0.5} max={15} step={0.5} value={fKhz} set={setFKhz}/>
      {branch === 'rl'
        ? <Slider label="Индуктивность L" unit="мГн" min={1} max={50} value={lMh} set={setLMh}/>
        : <Slider label="Ёмкость C" unit="мкФ" min={0.5} max={20} step={0.5} value={cUf} set={setCUf}/>}
      <label className="studio-check-row" style={{ fontSize: '0.88rem' }}>
        <input type="checkbox" checked={realMeters} onChange={e => setRealMeters(e.target.checked)}/>
        <span>Учитывать влияние приборов (Rᵥ = 1 кОм, Rₐ = 1 Ом)</span>
      </label>
      <div className="live-explain">
        <strong>Что сейчас происходит:</strong>
        <p className="muted small" style={{margin: '.25rem 0 0'}}>
          {branch === 'rl'
            ? `Катушка сопротивляется быстрому изменению тока, поэтому кривая i(t) отстаёт от u(t) на угол +${format(phiDeg, 1)}° (${format((Math.abs(phiDeg) / 360) * (1000 / fKhz), 1)} мкс).`
            : `Конденсатор сначала быстро заряжается, поэтому ток i(t) опережает напряжение u(t) на угол ${format(phiDeg, 1)}° (${format((Math.abs(phiDeg) / 360) * (1000 / fKhz), 1)} мкс).`}
          {realMeters && ' Реальные приборы вносят погрешность: часть тока уходит через вольтметр Rᵥ, а амперметр Rₐ чуть снижает напряжение на нагрузке.'}
        </p>
      </div>
    </div>
    <div className="instrument">
      <div className="card-heading">
        <h2>Осциллограмма u(t) и i(t)</h2>
        <span className="badge">{branch === 'rl' ? 'Ток отстаёт (φ > 0)' : 'Ток опережает (φ < 0)'}</span>
      </div>
      <svg viewBox="0 0 600 230" className="curve" role="img" aria-label={`Сдвиг фаз φ = ${format(phiDeg)} градусов`}>
        <path d="M50 20V200H580M50 115H570" stroke="#9eb2cb" fill="none"/>
        <text x="58" y="34" fill="#0664d9" fontSize="12">u(t)</text>
        <text x="95" y="34" fill="#c45711" fontSize="12">i(t)</text>
        <path d={buildWave(uWave)} stroke="#0664d9" strokeWidth="2.8" fill="none"/>
        <path d={buildWave(iWave)} stroke="#c45711" strokeWidth="2.4" strokeDasharray="6 3" fill="none"/>
        <line x1={xZeroU} y1="60" x2={xZeroU} y2="170" stroke="#0664d9" strokeDasharray="3 3"/>
        <line x1={xZeroI} y1="60" x2={xZeroI} y2="170" stroke="#c45711" strokeDasharray="3 3"/>
        <line x1={xZeroU} y1="150" x2={xZeroI} y2="150" stroke="#0f172a" strokeWidth="2"/>
        <text x={(xZeroU + xZeroI) / 2} y="168" textAnchor="middle" fontSize="12" fill="#0f172a">
          Δt = {format((Math.abs(phiDeg) / 360) * (1000 / fKhz), 1)} мкс
        </text>
      </svg>
      <Readings values={[
        ['Ток I', format(iMeasured * 1000, 1) + ' мА'],
        ['Мощность P', format(p, 2) + ' Вт'],
        ['Угол φ', format(phiDeg, 1) + '°'],
        ['cos φ', format(Math.cos(phiRad), 3)],
        [branch === 'rl' ? 'X_L' : 'X_C', format(x, 2) + ' Ом'],
        realMeters ? ['R с поправкой Rᵥ', format(rCorrected, 2) + ' Ом'] : ['Импеданс Z', format(zMeas, 2) + ' Ом'],
      ]}/>
      <p className="observation">
        <b>Опыт.</b> Ваттметр измеряет cos φ без знака. Знак φ определяйте по порядку переходов u(t) и i(t) через ноль снизу вверх на осциллограмме. Включите учёт Rᵥ и Rₐ, чтобы увидеть шунтирующую поправку.
      </p>
    </div>
  </div>;
}

function Resonance() {
  const [mode, setMode] = useState<'series' | 'parallel'>('series');
  const [r, setR] = useState(20);
  const [l, setL] = useState(50);
  const [c, setC] = useState(10);
  const [f, setF] = useState(225);

  const lH = l * 1e-3;
  const cF = c * 1e-6;
  const w0 = 1 / Math.sqrt(lH * cF);
  const f0 = w0 / (2 * Math.PI);
  const rho = Math.sqrt(lH / cF);

  if (mode === 'parallel') {
    const canResonate = r < rho;
    const fPt = canResonate ? f0 * Math.sqrt(1 - (r * r) / (rho * rho)) : f0;
    const adm = (freq: number) => {
      const w = 2 * Math.PI * Math.max(1, freq);
      const g1 = r / (r * r + (w * lH) ** 2);
      const b1 = (w * lH) / (r * r + (w * lH) ** 2);
      const b2 = w * cF;
      return Math.hypot(g1, b2 - b1);
    };
    const currentIn = (freq: number) => 12 * adm(freq);
    const wCur = 2 * Math.PI * f;
    const i1 = 12 / Math.hypot(r, wCur * lH);
    const i2 = 12 * wCur * cF;
    const iIn = currentIn(f);
    const qPt = (wCur * lH) / r;
    const yMax = Math.max(0.5, currentIn(10), currentIn(Math.max(400, f * 1.1)));
    return <div className="bench">
      <div className="controls">
        <h2>Параллельный RLC с потерями</h2>
        <p className="muted small">Катушка R, L параллельна конденсатору C при напряжении 12 В. Резонанс токов возможен только при R &lt; ρ.</p>
        <div className="segmented">
          <button aria-pressed={false} onClick={() => setMode('series')}>Последовательный (РН)</button>
          <button aria-pressed={true} onClick={() => setMode('parallel')}>Параллельный (РТ)</button>
        </div>
        <Slider label="Потери катушки R" unit="Ом" min={1} max={100} value={r} set={setR}/>
        <Slider label="Индуктивность L" unit="мГн" min={20} max={120} value={l} set={setL}/>
        <Slider label="Ёмкость C" unit="мкФ" min={2} max={40} value={c} set={setC}/>
        <Slider label="Частота f" unit="Гц" min={10} max={1200} step={0.5} value={f} set={setF}/>
        {canResonate
          ? <button className="button primary sm" onClick={() => setF(Math.max(10, Math.min(1200, Number(fPt.toFixed(2)))))}>Установить f_РТ ({format(fPt, 1)} Гц)</button>
          : <div className="notice warn" style={{ padding: '0.5rem 0.75rem', fontSize: '0.84rem' }}>R ≥ ρ ({format(rho, 1)} Ом): резонанс токов невозможен!</div>}
      </div>
      <div className="instrument">
        <div className="card-heading"><h2>Входной ток при резонансе токов</h2><span className="badge">{canResonate ? (Math.abs(f - fPt) < 2 ? 'Резонанс токов' : 'Вне резонанса') : 'Нет резонанса'}</span></div>
        <Curve xMax={Math.ceil(Math.max(2 * f0, f * 1.1) / 50) * 50} yMax={yMax} xLabel="f, Гц" yLabel="Iвх, А" fn={currentIn}
          mark={f} reference={canResonate ? fPt : null} caption={'Входной ток ' + format(iIn, 3) + ' А'}/>
        <Readings values={[
          ['Частота f_РТ', canResonate ? format(fPt, 1) + ' Гц' : 'не существует'],
          ['Ток входа Iвх', format(iIn, 3) + ' А'],
          ['Ток катушки I₁', format(i1, 3) + ' А'],
          ['Ток конденсатора I₂', format(i2, 3) + ' А'],
          ['ρ контура', format(rho, 1) + ' Ом'],
          ['Q при текущей f', format(qPt, 2)],
        ]}/>
        <p className="observation"><b>Опыт.</b> При R &lt; ρ частота f_РТ ниже идеальной f₀ = {format(f0, 1)} Гц, входной ток в ней минимален, а токи ветвей I₁ и I₂ могут в Q раз превышать ток источника.</p>
        <div className="live-explain">
          <strong>Пояснение простыми словами:</strong> {canResonate
            ? Math.abs(f - fPt) < 2
              ? 'Сейчас контур настроен на резонанс токов: индуктивный и ёмкостный токи взаимно компенсируют друг друга, и из сети забирается минимальный ток.'
              : f < fPt
                ? 'Частота ниже f_РТ — катушка пропускает больший ток, чем конденсатор (преобладает индуктивный характер).'
                : 'Частота выше f_РТ — конденсатор пропускает больший ток, чем катушка (преобладает ёмкостный характер).'
            : 'Активное сопротивление R больше характеристического ρ: потери гасят резонанс, минимума на кривой нет.'}
        </div>
      </div>
    </div>;
  }

  const reactance = (freq: number) => 2 * Math.PI * freq * lH - 1 / (2 * Math.PI * freq * cF);
  const current = (freq: number) => freq === 0 ? 0 : 12 / Math.hypot(r, reactance(freq));
  const phi = Math.atan2(reactance(f), r) * 180 / Math.PI;
  const qFactor = rho / r;
  const df = f0 / qFactor;
  const f1 = Math.max(10, f0 * (Math.sqrt(1 + 1 / (4 * qFactor * qFactor)) - 1 / (2 * qFactor)));
  const f2 = f0 * (Math.sqrt(1 + 1 / (4 * qFactor * qFactor)) + 1 / (2 * qFactor));
  const state = Math.abs(phi) < 0.05 ? 'Резонанс' : phi > 0 ? 'Индуктивный режим' : 'Ёмкостный режим';
  const curI = current(f);
  const uC = curI / (2 * Math.PI * f * cF);
  return <div className="bench">
    <div className="controls">
      <h2>Последовательный RLC</h2>
      <p className="muted small">Действующее напряжение 12 В. Катушка и конденсатор идеальны.</p>
      <div className="segmented">
        <button aria-pressed={true} onClick={() => setMode('series')}>Последовательный (РН)</button>
        <button aria-pressed={false} onClick={() => setMode('parallel')}>Параллельный (РТ)</button>
      </div>
      <Slider label="Сопротивление R" unit="Ом" min={5} max={100} value={r} set={setR}/>
      <Slider label="Индуктивность L" unit="мГн" min={20} max={120} value={l} set={setL}/>
      <Slider label="Ёмкость C" unit="мкФ" min={2} max={40} value={c} set={setC}/>
      <Slider label="Частота f" unit="Гц" min={10} max={1200} step={0.1} value={f} set={setF}/>
      <button className="button primary sm" onClick={() => setF(Number(f0.toFixed(2)))}>Установить резонанс f₀</button>
    </div>
    <div className="instrument">
      <div className="card-heading"><h2>АЧХ тока и полоса пропускания</h2><span className="badge">{state}</span></div>
      <Curve xMax={Math.ceil(Math.max(2 * f0, f * 1.1) / 50) * 50} yMax={12 / r} xLabel="f, Гц" yLabel="I, А"
        fn={current} mark={f} reference={f0} extraMarks={[f1, f2]}
        caption={'Ток ' + format(curI) + ' А. Резонанс при ' + format(f0) + ' Гц.'}/>
      <Readings values={[
        ['Частота f₀', format(f0, 1) + ' Гц'],
        ['Ток I', format(curI, 3) + ' А'],
        ['Угол φ', format(Math.abs(phi) < 0.05 ? 0 : phi, 1) + '°'],
        ['Добротность Q', format(qFactor, 2)],
        ['Полоса Δf', format(df, 1) + ' Гц'],
        ['Напряжение U_C', format(uC, 1) + ' В'],
      ]}/>
      <p className="observation"><b>Опыт.</b> Тонкие пунктиры отмечают границы полосы пропускания f₁ и f₂ на уровне I₀/√2 (где φ = ±45°). При Q &gt; 1 напряжение U_C превышает входные 12 В.</p>
      <div className="live-explain">
        <strong>Пояснение простыми словами:</strong> {Math.abs(phi) < 0.5
          ? `Точный резонанс при f₀ = ${format(f0, 1)} Гц: реактивные сопротивления Xₗ и X꜀ равны и гасят друг друга, ток максимален (${format(curI, 2)} А).`
          : phi < 0
            ? 'Частота ниже резонансной — сопротивление конденсатора X꜀ больше Xₗ, поэтому ток опережает напряжение.'
            : 'Частота выше резонансной — сопротивление катушки Xₗ больше X꜀, поэтому ток отстаёт от напряжения.'}
        {uC > 12 && ` На конденсаторе напряжение выросло до ${format(uC, 1)} В — выше сетевых 12 В (опасно при пробое изоляции!).`}
      </div>
    </div>
  </div>;
}

function Phases() {
  const [u, setU] = useState(380);
  const [r, setR] = useState(40);
  const [angle, setAngle] = useState(30);
  const [star, setStar] = useState(true);
  const [deltaFault, setDeltaFault] = useState<'normal' | 'open_ca' | 'open_c'>('normal');

  if (star) {
    const phase = u / Math.sqrt(3);
    const current = phase / r;
    return <div className="bench">
      <div className="controls">
        <h2>Симметричная нагрузка (Звезда)</h2>
        <p className="muted small">Три одинаковых резистора. Напряжение сети задано между линейными проводами.</p>
        <div className="segmented">
          <button aria-pressed={true} onClick={() => setStar(true)}>Y · Звезда</button>
          <button aria-pressed={false} onClick={() => setStar(false)}>Δ · Треугольник</button>
        </div>
        <Slider label="Линейное напряжение" unit="В" min={100} max={660} step={5} value={u} set={setU}/>
        <Slider label="Сопротивление фазы" unit="Ом" min={10} max={150} step={5} value={r} set={setR}/>
        <Slider label="Начальная фаза A" unit="°" min={0} max={360} value={angle} set={setAngle}/>
      </div>
      <div className="instrument">
        <div className="card-heading"><h2>Фазные напряжения</h2><span className="badge">Сдвиг 120°</span></div>
        <div className="scope"><Signals angle={angle}/></div>
        <Readings values={[
          ['U фазное', format(phase) + ' В'],
          ['I фазный = I лин.', format(current) + ' А'],
          ['Ток нейтрали I_N', '0 А'],
          ['Мощность P', format((3 * phase * current) / 1000) + ' кВт'],
        ]}/>
        <p className="observation"><b>Опыт.</b> Переключите звезду на треугольник и сравните фазные величины и мощность, а также исследуйте обрыв фазы CA и обрыв линейного провода C (ЛР 11, табл. 11.2).</p>
      </div>
    </div>;
  }

  const iPhaseNom = u / r;
  let iAB = iPhaseNom, iBC = iPhaseNom, iCA = iPhaseNom;
  let iA = iPhaseNom * Math.sqrt(3), iB = iPhaseNom * Math.sqrt(3), iC = iPhaseNom * Math.sqrt(3);
  let pKw = (3 * u * iPhaseNom) / 1000;
  if (deltaFault === 'open_ca') {
    iCA = 0;
    iA = iPhaseNom;
    iC = iPhaseNom;
    pKw = (2 * u * iPhaseNom) / 1000;
  } else if (deltaFault === 'open_c') {
    iBC = iPhaseNom / 2;
    iCA = iPhaseNom / 2;
    iA = 1.5 * iPhaseNom;
    iB = 1.5 * iPhaseNom;
    iC = 0;
    pKw = (1.5 * u * iPhaseNom) / 1000;
  }

  return <div className="bench">
    <div className="controls">
      <h2>Треугольник Δ (норма и обрывы)</h2>
      <p className="muted small">Режимы по заданию 3 ЛР № 11 (табл. 11.2) для симметричных резисторов.</p>
      <div className="segmented">
        <button aria-pressed={false} onClick={() => setStar(true)}>Y · Звезда</button>
        <button aria-pressed={true} onClick={() => setStar(false)}>Δ · Треугольник</button>
      </div>
      <label className="slider">Режим треугольника
        <select value={deltaFault} onChange={e => setDeltaFault(e.target.value as typeof deltaFault)}>
          <option value="normal">Нормальный (все ветви)</option>
          <option value="open_ca">Обрыв ветви CA</option>
          <option value="open_c">Обрыв линейного провода C</option>
        </select>
      </label>
      <Slider label="Линейное напряжение" unit="В" min={100} max={660} step={5} value={u} set={setU}/>
      <Slider label="Сопротивление ветви" unit="Ом" min={10} max={150} step={5} value={r} set={setR}/>
      <Slider label="Начальная фаза A" unit="°" min={0} max={360} value={angle} set={setAngle}/>
    </div>
    <div className="instrument">
      <div className="card-heading">
        <h2>Токи и мощность в треугольнике</h2>
        <span className="badge">{deltaFault === 'normal' ? 'Uф = Uл, Iл = √3 Iф' : deltaFault === 'open_ca' ? 'I_CA = 0, фазы AB и BC независимы' : 'I_C = 0, ветви BC и CA последовательны'}</span>
      </div>
      <div className="scope"><Signals angle={angle}/></div>
      <Readings values={[
        ['Фазные I_AB / I_CA', `${format(iAB)} / ${format(iCA)} А`],
        ['Фазный I_BC', `${format(iBC)} А`],
        ['Линейные I_A / I_B', `${format(iA)} / ${format(iB)} А`],
        ['Линейный I_C', `${format(iC)} А`],
        ['Мощность P', `${format(pKw, 2)} кВт`],
      ]}/>
      <p className="observation"><b>Опыт.</b> При обрыве ветви CA токи в ветвях AB и BC не меняются, а мощность падает на треть. При обрыве провода C ветви BC и CA включаются последовательно на U_AB, и мощность падает вдвое.</p>
    </div>
  </div>;
}

function Neutral() {
  const [resistance, setResistance] = useState([20, 40, 40]);
  const [wire, setWire] = useState<'open' | 'finite' | 'ideal'>('open');
  const [rn, setRn] = useState(5);
  const markerId = useId();
  const phase = 220;
  const [a, b, c] = resistance.map(r => 1 / r);
  const sum = a + b + c + (wire === 'finite' ? 1 / rn : 0);
  const re = phase * (a - (b + c) / 2);
  const im = phase * Math.sqrt(3) * (c - b) / 2;
  const x = wire === 'ideal' ? 0 : re / sum;
  const y = wire === 'ideal' ? 0 : im / sum;
  const shift = Math.hypot(x, y);
  const current = wire === 'ideal' ? Math.hypot(re, im) : wire === 'finite' ? shift / rn : 0;
  const ends = [[phase, 0], [-phase / 2, -phase * Math.sqrt(3) / 2], [-phase / 2, phase * Math.sqrt(3) / 2]];
  const u = ends.map(([dx, dy]) => Math.hypot(dx - x, dy - y));
  const px = (v: number) => 234 + v * 0.71, py = (v: number) => 165 - v * 0.71;
  return <div className="bench">
    <div className="controls">
      <h2>Несимметричная звезда</h2>
      <p className="muted small">Три резистора. Фазное напряжение источника 220 В, порядок фаз ABC.</p>
      {resistance.map((r, i) => <Slider key={i} label={'Фаза ' + 'ABC'[i]} min={10} max={100} unit="Ом" value={r}
        set={v => setResistance(resistance.map((old, j) => j === i ? v : old))}/>)}
      <label className="slider">Нейтральный провод
        <select value={wire} onChange={e => setWire(e.target.value as typeof wire)}>
          <option value="open">Обрыв</option><option value="finite">С сопротивлением</option><option value="ideal">Идеальный</option>
        </select>
      </label>
      {wire === 'finite' && <Slider label="Сопротивление нейтрали" min={1} max={80} unit="Ом" value={rn} set={setRn}/>}
      <button className="button secondary sm" onClick={() => setResistance([40, 40, 40])}>Уравнять нагрузки</button>
    </div>
    <div className="instrument">
      <div className="card-heading"><h2>Смещение нейтрали</h2><span className="badge">I нейтрали · {format(current)} А</span></div>
      <svg className="curve vectors" viewBox="0 0 500 330" role="img" aria-label={'Смещение нейтрали ' + format(shift) + ' В. Векторы из точки n показывают напряжения на нагрузках.'}>
        <defs>
          <marker id={markerId} markerWidth="5" markerHeight="5" refX="4.7" refY="2.5" orient="auto"><path d="M0 0L5 2.5L0 5Z" fill="#075ecd"/></marker>
        </defs>
        <circle cx="234" cy="165" r={phase * 0.71} fill="none" stroke="#c1d5ed" strokeDasharray="5 5"/>
        <path d="M39 165H460M234 12V318" stroke="#d9e1eb"/>
        <text x="461" y="170">Re</text><text x="244" y="19">Im</text>
        {ends.map(([dx, dy], i) => <g key={i}>
          <line x1="234" y1="165" x2={px(dx)} y2={py(dy)} stroke="#728499" strokeDasharray="5 4" strokeWidth="1.6"/>
          <line x1={px(x)} y1={py(y)} x2={px(dx)} y2={py(dy)} stroke="#075ecd" strokeWidth="2.6" markerEnd={`url(#${markerId})`}/>
          <text x={px(dx * 1.12)} y={py(dy * 1.12) + 5} fill="#075ecd" textAnchor="middle">{'ABC'[i]}</text>
        </g>)}
        <line x1="234" y1="165" x2={px(x)} y2={py(y)} stroke="#bf520d" strokeWidth="3.5"/>
        <circle cx="234" cy="165" r="4" fill="#223a5a"/>
        <circle cx={px(x)} cy={py(y)} r="5" fill="#bf520d"/>
        <text x="229" y={y > 0 ? 187 : 151} textAnchor="end">{shift < 0.001 ? 'N = n' : 'N'}</text>
        {shift >= 0.001 && <text x={px(x) + 6} y={py(y) + (y > 0 ? -10 : 21)} fill="#a34d14">n</text>}
      </svg>
      <Readings values={[['Смещение |UnN|', format(shift) + ' В'], ['Фаза A', format(u[0]) + ' В'], ['Фаза B', format(u[1]) + ' В'], ['Фаза C', format(u[2]) + ' В']]}/>
      <p className="observation"><b>Опыт.</b> От точки N отсчитываются напряжения источника, от точки n — напряжения нагрузки. При обрыве измените сопротивление одной фазы. Подключите идеальный провод, затем уравняйте нагрузки. В каком случае исчезает и смещение, и ток нейтрали?</p>
    </div>
  </div>;
}

function Wattmeters() {
  const [angle, setAngle] = useState(75), [current, setCurrent] = useState(5);
  const watts = (degrees: number) => 380 * current * Math.cos(degrees * Math.PI / 180);
  const w1 = watts(angle - 30), w2 = watts(angle + 30);
  const total = w1 + w2;
  const reading = (n: number) => format(Math.abs(n) < 0.005 ? 0 : n) + ' Вт';
  return <div className="bench">
    <div className="controls">
      <h2>Трёхпроводная сеть</h2>
      <p className="muted small">Симметричная нагрузка. Линейное напряжение 380 В. Общий провод цепей напряжения приборов — B.</p>
      <Slider label="Сдвиг фаз φ" min={-90} max={90} unit="°" value={angle} set={setAngle}/>
      <Slider label="Линейный ток" min={1} max={10} unit="А" value={current} set={setCurrent}/>
      <button className="button secondary sm" onClick={() => setAngle(60)}>Показать угол 60°</button>
    </div>
    <div className="instrument">
      <div className="card-heading"><h2>Показания ваттметров</h2><span className="badge">P = W₁ + W₂</span></div>
      <svg className="curve" viewBox="0 0 520 242" role="img" aria-label={'Первый ваттметр ' + reading(w1) + ', второй ' + reading(w2)}>
        <path d="M56 32V208H464V32M260 20V219" stroke="#9eb2cb" fill="none"/>
        <text x="56" y="232" textAnchor="middle">−{380 * current}</text>
        <text x="260" y="232" textAnchor="middle">0</text>
        <text x="464" y="232" textAnchor="middle">{380 * current} Вт</text>
        {[w1, w2].map((power, i) => {
          const dx = power / (380 * current) * 204;
          return <g key={i}>
            <text x="15" y={79 + 86 * i}>{i ? 'W₂' : 'W₁'}</text>
            <rect x={260 + Math.min(0, dx)} y={54 + i * 86} width={Math.abs(dx)} height="38" rx="3" fill={power < -0.005 ? '#b95a12' : '#075ecd'}/>
            <text x="260" textAnchor="middle" y={44 + i * 86}>{i ? 'Uл Iл cos(φ + 30°)' : 'Uл Iл cos(φ − 30°)'}</text>
          </g>;
        })}
      </svg>
      <Readings values={[['W₁ · UCB, IC', reading(w1)], ['W₂ · UAB, IA', reading(w2)], ['Мощность P', reading(total)], ['cos φ', format(Math.cos(angle * Math.PI / 180), 3)]]}/>
      <p className="observation"><b>Опыт.</b> При φ = 60° второй прибор показывает ноль. Увеличьте угол и сравните алгебраическую сумму с суммой модулей. Оба прибора учитывают знак, поэтому при 90° общая активная мощность равна нулю.</p>
    </div>
  </div>;
}

function Transient() {
  const [kind, setKind] = useState<'rc' | 'rl' | 'rlc'>('rc');
  const [r, setR] = useState(5);
  const [lMh, setLMh] = useState(40);
  const [cUf, setCUf] = useState(4);
  const [tFactor, setTFactor] = useState(1);

  function switchKind(next: 'rc' | 'rl' | 'rlc') {
    if (next === 'rlc') {
      setKind('rlc');
      setR(30);
      setLMh(v => Math.min(100, Math.max(10, v)));
      setCUf(v => Math.min(20, Math.max(1, v)));
    } else {
      setKind(next);
      setR(v => Math.min(10, Math.max(1, v)));
    }
  }

  if (kind === 'rlc') {
    const u = 12;
    const lH = lMh * 1e-3;
    const cF = cUf * 1e-6;
    const rKr = 2 * Math.sqrt(lH / cF);
    const rMax = Math.max(400, Math.ceil((rKr * 1.25) / 10) * 10);
    const omega0 = 1 / Math.sqrt(lH * cF);
    const alpha = r / (2 * lH);
    const regime = Math.abs(r - rKr) < 0.5 ? 'Критический' : r < rKr ? 'Колебательный' : 'Апериодический';
    const omegaC = r < rKr ? Math.sqrt(Math.max(0, omega0 * omega0 - alpha * alpha)) : 0;
    const tSvMs = omegaC > 0 ? ((2 * Math.PI) / omegaC) * 1000 : Infinity;
    const theta = omegaC > 0 ? alpha * ((2 * Math.PI) / omegaC) : Infinity;

    const uCap = (tMs: number) => {
      const t = tMs * 1e-3;
      if (t <= 0) return 0;
      if (r < rKr - 0.5) {
        return u * (1 - Math.exp(-alpha * t) * (Math.cos(omegaC * t) + (alpha / omegaC) * Math.sin(omegaC * t)));
      }
      if (Math.abs(r - rKr) <= 0.5) {
        return u * (1 - Math.exp(-alpha * t) * (1 + alpha * t));
      }
      const d = Math.sqrt(alpha * alpha - omega0 * omega0);
      const a1 = alpha - d;
      const a2 = alpha + d;
      return u * (1 - (a2 * Math.exp(-a1 * t) - a1 * Math.exp(-a2 * t)) / (a2 - a1));
    };

    const tMaxMs = Math.max(4 * (1000 / Math.max(alpha, 50)), omegaC > 0 ? 4 * tSvMs : 10);
    const curTime = Math.min(tMaxMs, (tFactor / 5) * tMaxMs);

    return <div className="bench">
      <div className="controls">
        <h2>RLC-цепь 2-го порядка</h2>
        <p className="muted small">Включение последовательной RLC-цепи на 12 В (uC(0⁻) = 0, i(0⁻) = 0).</p>
        <div className="segmented">
          <button aria-pressed={false} onClick={() => switchKind('rc')}>RC</button>
          <button aria-pressed={false} onClick={() => switchKind('rl')}>RL</button>
          <button aria-pressed={true} onClick={() => switchKind('rlc')}>RLC</button>
        </div>
        <Slider label="Сопротивление R" unit="Ом" min={5} max={rMax} step={1} value={r} set={setR}/>
        <Slider label="Индуктивность L" unit="мГн" min={10} max={100} value={lMh} set={setLMh}/>
        <Slider label="Ёмкость C" unit="мкФ" min={1} max={20} value={cUf} set={setCUf}/>
        <Slider label="Отметка времени" unit="× T/5" min={0} max={5} step={0.1} value={tFactor} set={setTFactor}/>
        <button className="button secondary sm" onClick={() => setR(Math.max(5, Math.min(rMax, Math.round(rKr))))}>Установить R = Rкр ({format(rKr, 0)} Ом)</button>
      </div>
      <div className="instrument">
        <div className="card-heading"><h2>Напряжение на конденсаторе uC(t)</h2><span className="badge">{regime}</span></div>
        <Curve xMax={tMaxMs} yMax={r < rKr ? 2 * u : u * 1.1} xLabel="t, мс" yLabel="uC, В"
          fn={uCap} mark={curTime} reference={omegaC > 0 ? tSvMs : null}
          caption={'Напряжение ' + format(uCap(curTime), 2) + ' В при t = ' + format(curTime, 2) + ' мс'}/>
        <Readings values={[
          ['Критич. Rкр', format(rKr, 1) + ' Ом'],
          ['Затухание α', format(alpha, 1) + ' с⁻¹'],
          ['Частота ωс', omegaC > 0 ? format(omegaC, 1) + ' рад/с' : '— (апер.)'],
          ['Период Tсв', Number.isFinite(tSvMs) ? format(tSvMs, 2) + ' мс' : '∞'],
          ['Декремент Θ', Number.isFinite(theta) ? format(theta, 3) : '—'],
          ['uC(t)', format(uCap(curTime), 2) + ' В'],
        ]}/>
        <p className="observation"><b>Опыт.</b> При R &lt; Rкр напряжение на конденсаторе перерегулируется выше установившихся 12 В (до ≈24 В при малом R). Увеличьте R до Rкр, чтобы увидеть границу без перерегулирования.</p>
        <div className="live-explain">
          <strong>Пояснение простыми словами:</strong> {r < rKr
            ? 'Колебательный режим: сопротивление мало, энергия перекачивается между катушкой и конденсатором, напряжение затухающими волнами стремится к 12 В.'
            : Math.abs(r - rKr) < 1
              ? 'Критическая граница: максимально быстрый выход на 12 В без единого колебания и перерегулирования.'
              : 'Апериодический режим: потери велики, конденсатор заряжается плавно без колебаний.'}
        </div>
      </div>
    </div>;
  }

  const rc = kind === 'rc';
  const element = rc ? cUf : lMh;
  const tau = rc ? r * element : element / r;
  const limit = rc ? 12 : 12 / r;
  const fn = (time: number) => limit * (1 - Math.exp(-time / tau));
  const unit = rc ? 'В' : 'А';
  return <div className="bench">
    <div className="controls">
      <h2>Включение цепи 1-го порядка</h2>
      <p className="muted small">В момент t = 0 подаём 12 В. Начальный запас энергии равен нулю.</p>
      <div className="segmented">
        <button aria-pressed={rc} onClick={() => switchKind('rc')}>RC</button>
        <button aria-pressed={!rc} onClick={() => switchKind('rl')}>RL</button>
        <button aria-pressed={false} onClick={() => switchKind('rlc')}>RLC</button>
      </div>
      <Slider label="Сопротивление R" unit={rc ? 'кОм' : 'Ом'} min={1} max={10} value={r} set={setR}/>
      {rc
        ? <Slider label="Ёмкость C" unit="мкФ" min={1} max={100} value={cUf} set={setCUf}/>
        : <Slider label="Индуктивность L" unit="мГн" min={1} max={100} value={lMh} set={setLMh}/>}
      <Slider label="Время после включения" unit="τ" min={0} max={5} step={0.05} value={tFactor} set={setTFactor}/>
      <button className="button secondary sm" onClick={() => setTFactor(1)}>Показать при t = τ</button>
    </div>
    <div className="instrument">
      <div className="card-heading"><h2>{rc ? 'Заряд конденсатора' : 'Нарастание тока катушки'}</h2><span className="badge">{rc ? 'τ = RC' : 'τ = L / R'}</span></div>
      <Curve xMax={5 * tau} yMax={limit} xLabel="t, мс" yLabel={rc ? 'u, В' : 'i, А'} fn={fn} mark={tFactor * tau} reference={tau}
        caption={'За ' + format(tFactor * tau) + ' мс величина достигла ' + format(fn(tFactor * tau)) + ' ' + unit}/>
      <Readings values={[['Время τ', format(tau) + ' мс'], ['Момент t', format(tFactor * tau) + ' мс'], [rc ? 'Напряжение' : 'Ток', format(fn(tFactor * tau)) + ' ' + unit], ['От предела', format(100 * fn(tFactor * tau) / limit, 1) + ' %']]}/>
      <p className="observation"><b>Опыт.</b> Выберите t = τ. В обоих режимах величина достигает 63,2 % предела. Увеличьте сопротивление и сравните время τ по горизонтальной шкале.</p>
    </div>
  </div>;
}

export type BenchMode = 'measurements' | 'resonance' | 'phases' | 'transient';

const modes: { id: BenchMode; title: string; view: () => ReactNode; docPath: string; desc: string }[] = [
  { id: 'measurements', title: 'Лабораторная 1 · Измерения (ЛР 1)', view: Measurements, docPath: 'labs/lr1', desc: 'Косвенное измерение R, L, C и определение знака сдвига фаз φ по осциллограмме.' },
  { id: 'resonance', title: 'Лабораторная 2 · Резонансы (ЛР 8)', view: Resonance, docPath: 'labs/lr8', desc: 'Резонанс напряжений в последовательном контуре и резонанс токов в параллельном.' },
  { id: 'phases', title: 'Лабораторная 3 · Трёхфазные цепи (ЛР 11)', view: ThreePhaseLab, docPath: 'labs/lr11', desc: 'Три опыта по ЛР 11: звезда/треугольник, смещение нейтрали и метод двух ваттметров.' },
  { id: 'transient', title: 'Лабораторная 4 · Переходные процессы (ЛР 14)', view: Transient, docPath: 'labs/lr14', desc: 'Заряд и разряд в цепях 1-го порядка (RC, RL) и режимы затухания в RLC-контуре.' },
];

export function EmbeddedBench({ mode }: { mode: BenchMode }) {
  const [reset, setReset] = useState(0);
  const info = modes.find(m => m.id === mode) ?? modes[0];
  return <section className="card data-card">
    <div className="card-heading" style={{ padding: '1rem 1.35rem .5rem', marginBottom: 0 }}>
      <div>
        <h2>Виртуальный стенд · {info.title}</h2>
        <p className="muted small" style={{ marginTop: '.2rem' }}>{info.desc}</p>
      </div>
      <button type="button" className="button secondary sm" onClick={() => setReset(n => n + 1)}>
        <RotateCcw size={15}/> Сбросить стенд
      </button>
    </div>
    {info.id === 'phases'
      ? <ThreePhaseLab key={reset} initialSub="star_delta"/>
      : <info.view key={reset}/>}
  </section>;
}

function ThreePhaseLab({ initialSub = 'star_delta' }: { initialSub?: 'star_delta' | 'neutral' | 'wattmeters' } = {}) {
  const [sub, setSub] = useState<'star_delta' | 'neutral' | 'wattmeters'>(initialSub);
  return <div>
    <div className="lab-subtabs" role="tablist" aria-label="Опыты лабораторной № 11">
      <button role="tab" aria-selected={sub === 'star_delta'} aria-pressed={sub === 'star_delta'} onClick={() => setSub('star_delta')}>
        Опыт 1 · Звезда Y и треугольник Δ
      </button>
      <button role="tab" aria-selected={sub === 'neutral'} aria-pressed={sub === 'neutral'} onClick={() => setSub('neutral')}>
        Опыт 2 · Смещение нейтрали (несимметрия)
      </button>
      <button role="tab" aria-selected={sub === 'wattmeters'} aria-pressed={sub === 'wattmeters'} onClick={() => setSub('wattmeters')}>
        Опыт 3 · Два ваттметра (мощность)
      </button>
    </div>
    {sub === 'star_delta' ? <Phases/> : sub === 'neutral' ? <Neutral/> : <Wattmeters/>}
  </div>;
}
