import { TransientPlots } from './TransientPlots';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { X, ZoomIn } from 'lucide-react';
import { api } from './api';
import type { Material, Section, TestSchema, Variant } from './types';

export function useResource<T>(path: string | null, refresh = 0): { data?: T; error?: string } {
  const [state, setState] = useState<{ path: string | null; refresh: number; data?: T; error?: string }>({ path: null, refresh: 0 });
  useEffect(() => {
    if (!path) return;
    let ignore = false;
    api<T>(path).then(
      (data) => { if (!ignore) setState({ path, refresh, data }); },
      (error: Error) => { if (!ignore) setState({ path, refresh, error: error.message }); },
    );
    return () => { ignore = true; };
  }, [path, refresh]);
  return state.path === path && state.refresh === refresh ? state : {};
}

export function Loading({ error }: { error?: string }) {
  return <div className={error ? 'notice error' : 'notice'} role={error ? 'alert' : 'status'}>{error || 'Загрузка данных…'}</div>;
}

export function Heading({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return <header className="page-heading">
    <div>
      <h1>{title}</h1>
      {children && <p>{children}</p>}
    </div>
    {action}
  </header>;
}

// Some original questions use lookalike Unicode letters as indices. Keep stored answers intact.
const indices: Record<string, string> = {'ₐ':'A','ᵦ':'B','꜀':'C','ₗ':'L','ᵣ':'R','ₙ':'N'};
export function Notation({text}: {text:string}) {
  return <>{text.split(/([ₐᵦ꜀ₗᵣₙ]+)/).map((part,i) => i%2
    ? <sub key={i}>{Array.from(part, symbol => indices[symbol]).join('')}</sub> : part)}</>;
}

export function MaterialLink({ material }: { material: Material }) {
  return <a className="material-link" href={material.href} target="_blank" rel="noreferrer">
    <span style={{ fontWeight: 700, fontSize: '0.78rem', background: '#e2e8f0', color: '#1e293b', padding: '0.25rem 0.5rem', borderRadius: '6px' }}>PDF</span>
    <span>
      <strong style={{ fontSize: '0.92rem' }}>{material.title}</strong>
      <small style={{ display: 'block', color: 'var(--text-muted)', marginTop: '0.2rem' }}>{material.source}</small>
    </span>
  </a>;
}

export function Sections({ sections }: { sections: Section[] }) {
  return <div className="topic-pills">
    {sections.map((section, index) => (
      <div className="topic-pill" key={section.title || index}>
        <span className="topic-pill-num">{index + 1}</span>
        <span>
          <strong>{section.title}</strong>
          {section.body && <span style={{ display: 'block', fontSize: '0.84rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>{section.body}</span>}
        </span>
      </div>
    ))}
  </div>;
}

function inferTopology(p: Record<string, any>, explicit?: string): string {
  if (explicit) return explicit;
  if (p?.phases) return 'star_neutral';
  if (p?.branches) return 'delta_load';
  if (p?.z1) return 'parallel_rlc_bridge';
  if ('emf' in (p ?? {})) return 'transient_first_order';
  if ('n_var' in (p ?? {})) return 'lab1_measurements';
  if ('l1_mh' in (p ?? {})) return 'lab8_resonance';
  if ('k_damp' in (p ?? {})) return 'lab14_transients';
  if ('psi_u' in (p ?? {})) return 'harmonic_signal';
  return 'unknown';
}

export const topoInfo: Record<string, { title: string; hint: string }> = {
  star_neutral: {
    title: 'Несимметричная нагрузка «Звезда» (четырёхпроводная с Rₙ)',
    hint: 'Три фазные ветви A, B, C соединены в общую точку n, подключённую к нейтрали источника N через сопротивление Rₙ.',
  },
  delta_load: {
    title: 'Несимметричная нагрузка «Треугольник» (Δ)',
    hint: 'Ветви AB, BC и CA включены прямо на линейные напряжения. Линейные токи находят по 1-му закону Кирхгофа как разность фазных.',
  },
  harmonic_signal: {
    title: 'Гармонические сигналы (однофазный синусоидальный ток)',
    hint: 'Связь мгновенных, действующих и комплексных значений напряжения и тока, угловой частоты и сдвига фаз φ = ψᵤ − ψᵢ.',
  },
  parallel_rlc_bridge: {
    title: 'Разветвлённая цепь AC и вольтметр между ветвями',
    hint: 'Две параллельные ветви (Z₁+Z₂ и Z₃+Z₄) под общим напряжением U̇. Вольтметр включён между средними точками ветвей.',
  },
  transient_first_order: {
    title: 'Переходный процесс в цепи 1-го порядка (классический метод)',
    hint: 'Постоянная ЭДС E через R₁ питает параллельные ветви: R₂ с катушкой L и резистор R₃. Закон коммутации: iₗ(0⁺) = iₗ(0⁻).',
  },
  lab1_measurements: {
    title: 'ЛР 1 · Мост DC и косвенные измерения R, L, C в цепях AC',
    hint: 'Часть 1: DC-схема с R₁..R₄ = N..4N. Часть 2: ветви R₁L и R₂C на разных частотах с учётом влияния Rᵥ вольтметра.',
  },
  lab8_resonance: {
    title: 'ЛР 8 · Последовательный и параллельный резонансные контуры',
    hint: 'Опыт 1 (РН): последовательный R₁–L₁–C₁ контур. Опыт 2 (РТ): реальная катушка R₂L₂ параллельно с ветвью R₃C₂.',
  },
  lab14_transients: {
    title: 'ЛР 14 · Переходные процессы в последовательных RC, RL и RLC цепях',
    hint: 'Исследование постоянной времени τ в RC/RL и колебательного/критического/апериодического режимов в RLC по k = R/Rкр.',
  },
};

const KNOWN_TOPOS = new Set([
  'star_neutral', 'delta_load', 'parallel_rlc_bridge', 'transient_first_order',
  'lab1_measurements', 'lab8_resonance', 'lab14_transients',
]);

function TopologySvg({ topo, className }: { topo: string; className: string }) {
  if (topo === 'star_neutral') {
    return <svg viewBox="0 0 280 120" className={className} role="img" aria-label="Схема несимметричной звезды с нейтралью">
      <line x1="25" y1="22" x2="115" y2="22" stroke="#0664d9" strokeWidth="2"/>
      <line x1="25" y1="60" x2="115" y2="60" stroke="#0664d9" strokeWidth="2"/>
      <line x1="25" y1="98" x2="115" y2="98" stroke="#0664d9" strokeWidth="2"/>
      <rect x="75" y="13" width="38" height="18" rx="3" fill="#eff6ff" stroke="#0664d9"/>
      <rect x="75" y="51" width="38" height="18" rx="3" fill="#eff6ff" stroke="#0664d9"/>
      <rect x="75" y="89" width="38" height="18" rx="3" fill="#eff6ff" stroke="#0664d9"/>
      <text x="94" y="25" fontSize="10" textAnchor="middle" fill="#1e3a8a">Zₐ</text>
      <text x="94" y="63" fontSize="10" textAnchor="middle" fill="#1e3a8a">Zᵦ</text>
      <text x="94" y="101" fontSize="10" textAnchor="middle" fill="#1e3a8a">Z꜀</text>
      <line x1="115" y1="22" x2="165" y2="60" stroke="#334155" strokeWidth="2"/>
      <line x1="115" y1="60" x2="165" y2="60" stroke="#334155" strokeWidth="2"/>
      <line x1="115" y1="98" x2="165" y2="60" stroke="#334155" strokeWidth="2"/>
      <circle cx="165" cy="60" r="4" fill="#c45711"/>
      <text x="169" y="52" fontSize="11" fill="#c45711" fontWeight="600">n</text>
      <line x1="165" y1="60" x2="255" y2="60" stroke="#c45711" strokeWidth="2" strokeDasharray="4 3"/>
      <rect x="192" y="51" width="34" height="18" rx="3" fill="#fff7ed" stroke="#c45711"/>
      <text x="209" y="63" fontSize="10" textAnchor="middle" fill="#9a3412">Rₙ</text>
      <circle cx="255" cy="60" r="4" fill="#223a5a"/>
      <text x="255" y="49" fontSize="11" textAnchor="middle" fill="#223a5a">N</text>
      <text x="14" y="25" fontSize="11" fill="#0664d9">A</text>
      <text x="14" y="63" fontSize="11" fill="#0664d9">B</text>
      <text x="14" y="101" fontSize="11" fill="#0664d9">C</text>
    </svg>;
  }
  if (topo === 'delta_load') {
    return <svg viewBox="0 0 280 120" className={className} role="img" aria-label="Схема соединения треугольником">
      <line x1="25" y1="25" x2="110" y2="25" stroke="#0664d9" strokeWidth="2"/>
      <line x1="25" y1="95" x2="110" y2="95" stroke="#0664d9" strokeWidth="2"/>
      <line x1="25" y1="60" x2="215" y2="60" stroke="#0664d9" strokeWidth="1.5" strokeDasharray="4 3"/>
      <polygon points="110,25 110,95 215,60" fill="none" stroke="#334155" strokeWidth="2"/>
      <rect x="92" y="49" width="36" height="20" rx="3" fill="#eff6ff" stroke="#0664d9"/>
      <text x="110" y="62" fontSize="10" textAnchor="middle" fill="#1e3a8a">Zₐᵦ</text>
      <rect x="146" y="72" width="36" height="18" rx="3" fill="#eff6ff" stroke="#0664d9"/>
      <text x="164" y="84" fontSize="10" textAnchor="middle" fill="#1e3a8a">Zᵦ꜀</text>
      <rect x="146" y="29" width="36" height="18" rx="3" fill="#eff6ff" stroke="#0664d9"/>
      <text x="164" y="41" fontSize="10" textAnchor="middle" fill="#1e3a8a">Z꜀ₐ</text>
      <text x="14" y="28" fontSize="11" fill="#0664d9">A</text>
      <text x="14" y="98" fontSize="11" fill="#0664d9">B</text>
      <text x="14" y="63" fontSize="11" fill="#0664d9">C</text>
    </svg>;
  }
  if (topo === 'parallel_rlc_bridge') {
    return <svg viewBox="0 0 280 120" className={className} role="img" aria-label="Две параллельные ветви с вольтметром между ними">
      <line x1="35" y1="20" x2="240" y2="20" stroke="#0664d9" strokeWidth="2"/>
      <line x1="35" y1="100" x2="240" y2="100" stroke="#0664d9" strokeWidth="2"/>
      <circle cx="35" cy="20" r="3.5" fill="#0664d9"/><circle cx="35" cy="100" r="3.5" fill="#0664d9"/>
      <text x="18" y="64" fontSize="11" fill="#0664d9" fontWeight="600">U̇</text>
      <line x1="95" y1="20" x2="95" y2="100" stroke="#334155" strokeWidth="2"/>
      <line x1="195" y1="20" x2="195" y2="100" stroke="#334155" strokeWidth="2"/>
      <rect x="78" y="29" width="34" height="18" rx="3" fill="#eff6ff" stroke="#0664d9"/>
      <rect x="78" y="73" width="34" height="18" rx="3" fill="#eff6ff" stroke="#0664d9"/>
      <rect x="178" y="29" width="34" height="18" rx="3" fill="#eff6ff" stroke="#0664d9"/>
      <rect x="178" y="73" width="34" height="18" rx="3" fill="#eff6ff" stroke="#0664d9"/>
      <text x="95" y="42" fontSize="10" textAnchor="middle" fill="#1e3a8a">Z₁</text>
      <text x="95" y="86" fontSize="10" textAnchor="middle" fill="#1e3a8a">Z₂</text>
      <text x="195" y="42" fontSize="10" textAnchor="middle" fill="#1e3a8a">Z₃</text>
      <text x="195" y="86" fontSize="10" textAnchor="middle" fill="#1e3a8a">Z₄</text>
      <line x1="95" y1="60" x2="195" y2="60" stroke="#c45711" strokeWidth="1.8" strokeDasharray="3 2"/>
      <circle cx="145" cy="60" r="11" fill="#fff7ed" stroke="#c45711" strokeWidth="1.8"/>
      <text x="145" y="64" fontSize="11" textAnchor="middle" fill="#9a3412" fontWeight="700">V</text>
    </svg>;
  }
  if (topo === 'transient_first_order') {
    return <svg viewBox="0 0 280 120" className={className} role="img" aria-label="Разветвлённая схема RL первого порядка">
      <rect x="25" y="22" width="215" height="76" fill="none" stroke="#334155" strokeWidth="2"/>
      <circle cx="25" cy="60" r="12" fill="#eff6ff" stroke="#0664d9" strokeWidth="2"/>
      <text x="25" y="64" fontSize="11" textAnchor="middle" fill="#0664d9" fontWeight="700">E</text>
      <rect x="65" y="13" width="36" height="18" rx="3" fill="#eff6ff" stroke="#0664d9"/>
      <text x="83" y="25" fontSize="10" textAnchor="middle" fill="#1e3a8a">R₁</text>
      <line x1="150" y1="22" x2="150" y2="98" stroke="#334155" strokeWidth="2"/>
      <rect x="132" y="34" width="36" height="18" rx="3" fill="#eff6ff" stroke="#0664d9"/>
      <text x="150" y="46" fontSize="10" textAnchor="middle" fill="#1e3a8a">R₂</text>
      <rect x="132" y="68" width="36" height="18" rx="3" fill="#fff7ed" stroke="#c45711"/>
      <text x="150" y="80" fontSize="10" textAnchor="middle" fill="#9a3412">L</text>
      <rect x="222" y="51" width="36" height="18" rx="3" fill="#eff6ff" stroke="#0664d9"/>
      <text x="240" y="63" fontSize="10" textAnchor="middle" fill="#1e3a8a">R₃</text>
    </svg>;
  }
  if (topo === 'lab1_measurements') {
    return <svg viewBox="0 0 280 120" className={className} role="img" aria-label="Схема косвенных измерений ЛР 1 (амперметр, ваттметр, вольтметр и ветви R1L / R2C)">
      <rect x="24" y="22" width="232" height="76" fill="none" stroke="#334155" strokeWidth="2"/>
      <circle cx="24" cy="60" r="12" fill="#eff6ff" stroke="#0664d9" strokeWidth="2"/>
      <text x="24" y="64" fontSize="10" textAnchor="middle" fill="#0664d9" fontWeight="700">e</text>
      <circle cx="70" cy="22" r="10" fill="#fff" stroke="#0664d9" strokeWidth="1.8"/>
      <text x="70" y="26" fontSize="9.5" textAnchor="middle" fill="#0664d9" fontWeight="700">A</text>
      <rect x="96" y="13" width="28" height="18" rx="3" fill="#fff7ed" stroke="#c45711"/>
      <text x="110" y="25" fontSize="9.5" textAnchor="middle" fill="#9a3412" fontWeight="700">W</text>
      <line x1="156" y1="22" x2="156" y2="98" stroke="#334155" strokeWidth="1.6" strokeDasharray="3 2"/>
      <circle cx="156" cy="60" r="10" fill="#fff" stroke="#0664d9" strokeWidth="1.8"/>
      <text x="156" y="64" fontSize="9.5" textAnchor="middle" fill="#0664d9" fontWeight="700">V</text>
      <line x1="205" y1="22" x2="205" y2="98" stroke="#334155" strokeWidth="1.8"/>
      <rect x="187" y="31" width="36" height="17" rx="3" fill="#eff6ff" stroke="#0664d9"/>
      <text x="205" y="43" fontSize="9.5" textAnchor="middle" fill="#1e3a8a">R₁+L</text>
      <rect x="187" y="72" width="36" height="17" rx="3" fill="#e9f8f1" stroke="#15803d"/>
      <text x="205" y="84" fontSize="9.5" textAnchor="middle" fill="#166534">R₂+C</text>
      <text x="242" y="63" fontSize="9.5" textAnchor="middle" fill="#64748b">S</text>
    </svg>;
  }
  if (topo === 'lab8_resonance') {
    return <svg viewBox="0 0 280 120" className={className} role="img" aria-label="Последовательный и параллельный резонансные контуры">
      <line x1="15" y1="32" x2="260" y2="32" stroke="#0664d9" strokeWidth="2"/>
      <rect x="35" y="23" width="44" height="18" rx="3" fill="#eff6ff" stroke="#0664d9"/>
      <text x="57" y="35" fontSize="10" textAnchor="middle" fill="#1e3a8a">R₁</text>
      <rect x="108" y="23" width="44" height="18" rx="3" fill="#fff7ed" stroke="#c45711"/>
      <text x="130" y="35" fontSize="10" textAnchor="middle" fill="#9a3412">L₁</text>
      <rect x="181" y="23" width="44" height="18" rx="3" fill="#e9f8f1" stroke="#15803d"/>
      <text x="203" y="35" fontSize="10" textAnchor="middle" fill="#166534">C₁</text>
      <text x="140" y="64" fontSize="10" textAnchor="middle" fill="#64748b">РН (последовательный) и РТ (параллельный контур)</text>
      <line x1="40" y1="88" x2="240" y2="88" stroke="#334155" strokeWidth="1.8"/>
      <rect x="65" y="79" width="60" height="18" rx="3" fill="#fff7ed" stroke="#c45711"/>
      <text x="95" y="91" fontSize="10" textAnchor="middle" fill="#9a3412">R₂ + L₂</text>
      <rect x="155" y="79" width="60" height="18" rx="3" fill="#e9f8f1" stroke="#15803d"/>
      <text x="185" y="91" fontSize="10" textAnchor="middle" fill="#166534">R₃ + C₂</text>
    </svg>;
  }
  if (topo === 'lab14_transients') {
    return <svg viewBox="0 0 280 120" className={className} role="img" aria-label="Последовательная цепь RC, RL, RLC при включении">
      <rect x="24" y="24" width="232" height="72" fill="none" stroke="#334155" strokeWidth="2"/>
      <circle cx="24" cy="60" r="12" fill="#eff6ff" stroke="#0664d9" strokeWidth="2"/>
      <text x="24" y="64" fontSize="10" textAnchor="middle" fill="#0664d9" fontWeight="700">U</text>
      <rect x="66" y="15" width="42" height="18" rx="3" fill="#eff6ff" stroke="#0664d9"/>
      <text x="87" y="27" fontSize="10" textAnchor="middle" fill="#1e3a8a">R</text>
      <rect x="130" y="15" width="42" height="18" rx="3" fill="#fff7ed" stroke="#c45711"/>
      <text x="151" y="27" fontSize="10" textAnchor="middle" fill="#9a3412">L</text>
      <rect x="194" y="15" width="42" height="18" rx="3" fill="#e9f8f1" stroke="#15803d"/>
      <text x="215" y="27" fontSize="10" textAnchor="middle" fill="#166534">C</text>
      <text x="140" y="75" fontSize="10" textAnchor="middle" fill="#64748b">Ключ замыкается при t = 0</text>
    </svg>;
  }
  return null;
}

export function TopologyDiagram({ topo }: { topo: string }) {
  const [zoomed, setZoomed] = useState(false);
  useEffect(() => {
    if (!zoomed) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setZoomed(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [zoomed]);

  if (!KNOWN_TOPOS.has(topo)) return null;
  const title = topoInfo[topo]?.title ?? 'Расчётная схема';

  return <>
    <button
      type="button"
      className="topo-zoom-trigger"
      onClick={() => setZoomed(true)}
      title="Открыть схему крупнее"
      aria-label={`Увеличить схему: ${title}`}
    >
      <TopologySvg topo={topo} className="topo-diagram"/>
      <span className="topo-zoom-badge"><ZoomIn size={13}/> Увеличить</span>
    </button>

    {zoomed && (
      <div
        className="topo-modal-backdrop"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={() => setZoomed(false)}
      >
        <div className="topo-modal-card" onClick={e => e.stopPropagation()}>
          <div className="topo-modal-head">
            <h3>{title}</h3>
            <button type="button" className="button secondary sm" onClick={() => setZoomed(false)} aria-label="Закрыть">
              <X size={15}/> Закрыть
            </button>
          </div>
          {topoInfo[topo]?.hint && <p className="muted small" style={{ margin: 0 }}>{topoInfo[topo].hint}</p>}
          <TopologySvg topo={topo} className="topo-diagram-large"/>
        </div>
      </div>
    )}
  </>;
}

export function VariantCard({ variant, topology }: { variant: Variant; topology?: string }) {
  const p = variant.parameters ?? {};
  const topo = inferTopology(p, topology);

  let body: ReactNode = null;
  if (topo === 'star_neutral' && p.phases) {
    body = <>
      <div style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap', margin: '0.8rem 0', color: 'var(--text-muted)', fontSize: '0.9rem' }}>
        <div>Линейное напряжение U<sub>л</sub>: <strong style={{ color: 'var(--text-main)' }}>{p.line_voltage} В</strong></div>
        <div>Сопротивление нейтрали R<sub>N</sub>: <strong style={{ color: 'var(--text-main)' }}>{p.neutral_resistance} Ом</strong></div>
      </div>
      <div className="table-scroll">
        <table className="table parameters">
          <thead><tr><th>Фаза</th><th>R, Ом</th><th>X<sub>L</sub>, Ом</th><th>X<sub>C</sub>, Ом</th></tr></thead>
          <tbody>
            {Object.entries(p.phases as Record<string, { open?: boolean; r: number; xl: number; xc: number }>).sort().map(([phase, row]) => (
              <tr key={phase}><th scope="row">{phase}</th><td>{row.open ? 'Обрыв' : row.r}</td><td>{row.xl}</td><td>{row.xc}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </>;
  } else if (topo === 'delta_load' && p.branches) {
    body = <>
      <div style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap', margin: '0.8rem 0', color: 'var(--text-muted)', fontSize: '0.9rem' }}>
        <div>Линейное напряжение U<sub>л</sub>: <strong style={{ color: 'var(--text-main)' }}>{p.line_voltage} В</strong></div>
        <div>Схема: <strong style={{ color: 'var(--text-main)' }}>Треугольник (Δ)</strong></div>
      </div>
      <div className="table-scroll">
        <table className="table parameters">
          <thead><tr><th>Ветвь</th><th>R, Ом</th><th>X<sub>L</sub>, Ом</th><th>X<sub>C</sub>, Ом</th></tr></thead>
          <tbody>
            {(['AB', 'BC', 'CA'] as const).map((br) => {
              const row = p.branches[br] ?? { r: 0, xl: 0, xc: 0 };
              return <tr key={br}><th scope="row">{br}</th><td>{row.open ? 'Обрыв' : row.r}</td><td>{row.xl}</td><td>{row.xc}</td></tr>;
            })}
          </tbody>
        </table>
      </div>
    </>;
  } else if (topo === 'series_rlc') {
    body = <div className="stack">
      <div>Источник · {p.um} В, ω = {p.omega} рад/с, ψ = {p.psi}° по синусу</div>
      <strong>R = {p.r} Ом · L = {p.l_uh} мкГн · C = {p.c_pf} пФ</strong>
      <div>Последовательное соединение R — L — C. Для малых значений используйте единицы у полей.</div>
    </div>;
  } else if (topo === 'harmonic_sheet') {
    body = <ol>
      <li>U = {p.u} В, f = {p.f1} кГц, ψ = {p.a1}°</li>
      <li>Iₘ = {p.im2} А, T = {p.t2} мкс, ψ = {p.a2}°</li>
      <li>Iₘ = {p.im3} А, ψ = {p.a3}°, f = {p.f3} кГц</li>
      <li>I = {p.re4} {p.im4 < 0 ? '−' : '+'} j{Math.abs(p.im4)} А, T = {p.t4} мкс</li>
      <li>Iₘ = {p.im5} А, ω = {p.w5} крад/с. Фазу считайте по графику относительно синуса.</li>
      <li>Iₘ = {p.im6} А, f = {p.f6} кГц. Графики и номера рисунков приведены в отчёте.</li>
    </ol>;
  } else if (topo === 'harmonic_signal') {
    body = <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '0.75rem', marginTop: '0.75rem' }}>
      <div className="small">Действующее напряжение U: <strong>{p.u_rms} В</strong></div>
      <div className="small">Частота f: <strong>{p.f_khz} кГц</strong></div>
      <div className="small">Начальная фаза ψ<sub>u</sub>: <strong>{p.psi_u}°</strong></div>
      <div className="small">Комплексный ток İ: <strong>{p.i_re} {Number(p.i_im) >= 0 ? `+ j${p.i_im}` : `− j${Math.abs(Number(p.i_im))}`} А</strong></div>
      <div className="small">Период тока T<sub>i</sub>: <strong>{p.t_us} мкс</strong></div>
    </div>;
  } else if (topo === 'parallel_rlc_bridge') {
    body = <>
      <div style={{ margin: '0.8rem 0', color: 'var(--text-muted)', fontSize: '0.9rem' }}>
        Напряжение на входе U̇: <strong style={{ color: 'var(--text-main)' }}>{Number(Number(p.u_re).toFixed(1))} {Number(p.u_im) >= 0 ? `+ j${p.u_im}` : `− j${Math.abs(Number(p.u_im))}`} В</strong>
      </div>
      <div className="table-scroll">
        <table className="table parameters">
          <thead><tr><th>Участок</th><th>R, Ом</th><th>X<sub>L</sub>, Ом</th><th>X<sub>C</sub>, Ом</th></tr></thead>
          <tbody>
            {(['z1', 'z2', 'z3', 'z4'] as const).map((k) => {
              const row = p[k] ?? { r: 0, xl: 0, xc: 0 };
              return <tr key={k}><th scope="row">{k.toUpperCase()}</th><td>{row.r}</td><td>{row.xl}</td><td>{row.xc}</td></tr>;
            })}
          </tbody>
        </table>
      </div>
    </>;
  } else if (topo === 'rl_switch') {
    body = <div className="stack">
      <div>Таблица 18 · Схема № {p.scheme} · R₁ = {p.r1} Ом, R₂ = {p.r2} Ом, L = {String(p.l_h).replace('.', ',')} Гн</div>
      <div>U = {p.u_dc} В · Uₘ = {p.u_m} В · ω = {p.omega} рад/с · ψ = {p.psi}°</div>
      <div className="muted">{p.scheme === 9
        ? 'На рисунке 58 показан конденсатор без значения C. В PDF приведено решение для произвольной C. Числа ниже рассчитаны для L из строки 9 при шунтировании ветви R₂–L до коммутации.'
        : 'До размыкания ключ шунтирует R₁. В строке 7 также дана C = 30 мкФ, в схеме 11 используется только катушка.'}</div>
    </div>;
  } else if (topo === 'transient_first_order') {
    body = <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.75rem', marginTop: '0.75rem' }}>
      <div className="small">ЭДС источника E: <strong>{p.emf} В</strong></div>
      <div className="small">Сопротивление R<sub>1</sub>: <strong>{p.r1} Ом</strong></div>
      <div className="small">Сопротивление R<sub>2</sub> (с L): <strong>{p.r2} Ом</strong></div>
      <div className="small">Сопротивление R<sub>3</sub>: <strong>{p.r3} Ом</strong></div>
      <div className="small">Индуктивность L: <strong>{p.l_h} Гн</strong></div>
    </div>;
  } else if (topo === 'lab1_measurements') {
    body = <>
      <div style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap', margin: '0.8rem 0', color: 'var(--text-muted)', fontSize: '0.9rem' }}>
        <div>Номер N: <strong style={{ color: 'var(--text-main)' }}>{p.n_var}</strong></div>
        <div>ЭДС DC (R<sub>1..4</sub> = N..4N): <strong style={{ color: 'var(--text-main)' }}>{p.e_dc} В</strong></div>
        <div>Сопротивление вольтметра R<sub>V</sub>: <strong style={{ color: 'var(--text-main)' }}>{p.r_v} Ом</strong></div>
      </div>
      <div className="table-scroll">
        <table className="table parameters">
          <thead><tr><th>Ветвь</th><th>U, В</th><th>I, мА</th><th>P, Вт</th><th>f, кГц</th></tr></thead>
          <tbody>
            <tr><th scope="row">R<sub>1</sub>L</th><td>{p.u_rl}</td><td>{p.i_rl_ma}</td><td>{p.p_rl}</td><td>{p.f_rl_khz}</td></tr>
            <tr><th scope="row">R<sub>2</sub>C</th><td>{p.u_rc}</td><td>{p.i_rc_ma}</td><td>{p.p_rc}</td><td>{p.f_rc_khz}</td></tr>
          </tbody>
        </table>
      </div>
    </>;
  } else if (topo === 'lab8_resonance') {
    body = <>
      <div style={{ margin: '0.8rem 0', color: 'var(--text-muted)', fontSize: '0.9rem' }}>
        Действующее напряжение на входе U: <strong style={{ color: 'var(--text-main)' }}>{p.u_rms} В</strong>
      </div>
      <div className="table-scroll">
        <table className="table parameters">
          <thead><tr><th>Контур</th><th>R<sub>L</sub> / R<sub>1</sub>, Ом</th><th>R<sub>C</sub>, Ом</th><th>L, мГн</th><th>C, мкФ</th></tr></thead>
          <tbody>
            <tr><th scope="row">Последовательный (РН)</th><td>{p.r1}</td><td>—</td><td>{p.l1_mh}</td><td>{p.c1_uf}</td></tr>
            <tr><th scope="row">Параллельный (РТ)</th><td>{p.r2}</td><td>{p.r3}</td><td>{p.l2_mh}</td><td>{p.c2_uf}</td></tr>
          </tbody>
        </table>
      </div>
    </>;
  } else if (topo === 'lab14_transients') {
    body = <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '0.75rem', marginTop: '0.75rem' }}>
      <div className="small">Постоянное напряжение U: <strong>{p.u_dc} В</strong></div>
      <div className="small">Индуктивность L: <strong>{p.l_mh} мГн</strong></div>
      <div className="small">Ёмкость C: <strong>{p.c_uf} мкФ</strong></div>
      <div className="small">Коэффициент R / R<sub>кр</sub> (RLC): <strong>{p.k_damp}</strong></div>
    </div>;
  } else {
    body = <pre className="small muted">{JSON.stringify(p, null, 2)}</pre>;
  }

  return <>
  <section className="card variant">
    <div className="card-heading">
      <h2>Исходные данные</h2>
      <span className="badge">Вариант {variant.number}</span>
    </div>
    <TopologyDiagram topo={topo}/>
    {body}
  </section>
  {topo === 'rl_switch' && <TransientPlots key={variant.number} variant={variant}/>}
  </>;
}

export function TestOutline({ schema }: { schema: TestSchema }) {
  return <div className="outline">
    {schema.steps.map((step) => (
      <div className="outline-step-card" key={step.key}>
        <div className="outline-step-title">{step.number}. {step.title}</div>
        <ul className="formulas">
          {step.method.map((line) => <li key={line}><Notation text={line}/></li>)}
        </ul>
        {step.rows.length > 0 && (
          <p className="small muted" style={{ marginTop: '0.5rem' }}>
            Поля расчёта: {step.rows.map((row) => `${row.label} (${row.fields.map((field) => field.label).join(', ')})`).join(' · ')}
          </p>
        )}
      </div>
    ))}
  </div>;
}
