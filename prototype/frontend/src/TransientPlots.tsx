import { useEffect, useMemo, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import type { Variant } from './types';

const number = (x: number) => (Math.abs(x) < 0.05 ? 0 : x).toFixed(1).replace('.', ',');
const ticks = (n: number) => Array.from({length: n + 1}, (_, i) => i);
const width = 460, height = 245, left = 64, right = 438, top = 48, bottom = 207;

// Time in the plot is measured in multiples of τ. Use the original SI parameters, not rounded answers.
export function rlCurves(p: Variant['parameters']) {
  const r = p.r1 + p.r2;
  const tau = p.l_h / r;
  const x = p.omega * p.l_h;
  const psi = p.psi * Math.PI / 180;
  const on = p.scheme === 11;
  const dc0 = on ? p.u_dc / p.r2 : 0;
  const ac = (t: number, resistance: number) =>
    p.u_m / Math.hypot(resistance, x) * Math.sin(p.omega * t + psi - Math.atan2(x, resistance));
  const ac0 = on ? ac(0, p.r2) : 0;
  const free = ac0 - ac(0, r);
  const milli = p.u_m / Math.hypot(r, x) < 1;
  function values(k: number, before = k < 0) {
    const t = k * tau, decay = Math.exp(-k);
    const u = p.u_m * Math.sin(p.omega * t + psi);
    const id = before ? dc0 : p.u_dc / r + (dc0 - p.u_dc / r) * decay;
    const ia = before ? (on ? ac(t, p.r2) : 0) : ac(t, r) + free * decay;
    return [id, ia * (milli ? 1000 : 1), before ? 0 : p.u_dc - r * id,
      before ? (on ? u - p.r2 * ia : 0) : u - r * ia];
  }
  return { tau, values, units: ['А', milli ? 'мА' : 'А', 'В', 'В'] };
}

function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function TransientPlots({variant}: {variant: Variant}) {
  const {parameters: p, number: n} = variant;
  const [end, setEnd] = useState(6);
  const [sampled, setSampled] = useState(false);
  const [cursor, setCursor] = useState(1);
  const panel = useRef<HTMLElement>(null);
  const {tau, values, units} = useMemo(() => rlCurves(p), [p]);
  const titles = ['Ток · постоянный источник', 'Ток · синусоидальный источник',
    'Напряжение · постоянный источник', 'Напряжение · синусоидальный источник'];
  const ms = (k: number) => number(k * tau * 1000);
  const start = -0.5;
  const px = (k: number) => left + (k - start) * (right - left) / (end - start);
  const curves = useMemo(() => {
    const density = Math.min(1000, Math.max(80, Math.ceil(tau * p.omega * 16) || 80));
    const pre = ticks(Math.floor(density / 2)).map(i => start * (1 - i / Math.floor(density / 2)));
    const post = ticks(end * density).map(i => i / density);
    return {pre: pre.map(k => [k, ...values(k, true)]), post: post.map(k => [k, ...values(k)])};
  }, [values, tau, p.omega, end]);
  useEffect(() => {
    if (window.location.hash === '#graphs') panel.current?.scrollIntoView({block: 'start'});
  }, []);
  if (![9, 11].includes(p.scheme) || !Number.isFinite(tau) || tau <= 0) return null;

  function chart(index: number) {
    const color = index < 2 ? '#125cc1' : '#ba3b30';
    const data = [...curves.pre, ...curves.post].map(row => row[index + 1]);
    const low = Math.min(0, ...data), high = Math.max(0, ...data);
    const approx = (high - low || 1) / 5;
    const base = Math.pow(10, Math.floor(Math.log10(approx)));
    const step = base * ([1, 2, 2.5, 5, 10].find(v => v * base >= approx) ?? 10);
    const min = Math.floor(low / step), max = Math.max(min + 1, Math.ceil(high / step));
    const py = (y: number) => bottom - 5 - (y / step - min) * (bottom - top - 10) / (max - min);
    const path = (rows: number[][]) => rows.map(row =>
      px(row[0]).toFixed(2) + ',' + py(row[index + 1]).toFixed(2)).join(' ');
    const points = ticks(end*10).map(i => [i/10, ...values(i/10)]);
    const label = titles[index] + ', ' + units[index];
    const value = values(cursor)[index];
    return <svg key={index} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 460 245"
      role="img" aria-label={label + ' при ' + ms(cursor) + ' мс · ' + number(value) + ' ' + units[index]}
      fontFamily="Arial, sans-serif" fontSize="13" fill="#47607e"
      style={{width:'100%', display:'block', cursor:'crosshair'}}
      onClick={evt => {
        const box = evt.currentTarget.getBoundingClientRect();
        const x = width * (evt.clientX - box.left) / box.width;
        const snap = sampled ? 10 : 100;
        setCursor(Math.min(end, Math.max(0, Math.round((start + (x-left)*(end-start)/(right-left))*snap)/snap)));
      }}>
      <rect x="1" y="1" width="458" height="243" rx="13" fill="#fff" stroke="#d9e3ee"/>
      <text x="16" y="27" fontSize="15" fontWeight="bold" fill="#183454">{titles[index]}</text>
      <text x="440" y="27" fontSize="16" textAnchor="end" fontWeight="bold" fill={color}>{number(value)} {units[index]}</text>
      <rect x={left} y={top} width={px(0)-left} height={bottom-top} fill="#eff4fa"/>
      {ticks(max-min).map(i => {
        const y = (min+i)*step;
        return <g key={i}>
          <line x1={left} x2={right} y1={py(y)} y2={py(y)} stroke={y === 0 ? '#8296ae' : '#e1e9f3'}/>
          <text x={left-7} y={py(y)+4} textAnchor="end">{number(y)}</text>
        </g>;
      })}
      {ticks(end).map(i => <g key={i}>
        <line x1={px(i)} x2={px(i)} y1={top} y2={bottom} stroke={i ? '#dce6f1' : '#8296ae'}/>
        <text x={px(i)} y="226" textAnchor="middle">{ms(i)}</text>
      </g>)}
      <text x="16" y="226">t, мс</text>
      <polyline fill="none" stroke="#6a809d" strokeWidth="1.8" strokeDasharray="4 3" points={path(curves.pre)}/>
      <polyline fill="none" stroke={color} strokeWidth="2.2" strokeLinejoin="round" points={path(sampled ? points : curves.post)}/>
      {sampled && points.map(row => <circle key={row[0]} cx={px(row[0])} cy={py(row[index + 1])} r="2.6" stroke={color} fill="white"/>)}
      <circle cx={px(0)} cy={py(values(0,true)[index])} r="3.4" stroke="#6a809d" fill="white"/>
      <circle cx={px(0)} cy={py(values(0)[index])} r="3" fill={color}/>
      <line x1={px(cursor)} x2={px(cursor)} y1={top} y2={bottom} stroke={color} strokeDasharray="4 4"/>
      <circle cx={px(cursor)} cy={py(value)} r="4.5" stroke="#fff" strokeWidth="1.5" fill={color}/>
    </svg>;
  }
  function exportPlots() {
    const plots = [...panel.current!.querySelectorAll('svg[role="img"]')].map((svg,i) => {
      const copy = svg.cloneNode(true) as SVGSVGElement;
      copy.removeAttribute('style');
      copy.setAttribute('x', String(14 + (i%2)*(width+12)));
      copy.setAttribute('y', String(67 + Math.floor(i/2)*(height+12)));
      copy.setAttribute('width', String(width));
      copy.setAttribute('height', String(height));
      return new XMLSerializer().serializeToString(copy);
    });
    download('TOE-6-v'+n+'.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 586" width="960" height="586">
      <rect width="960" height="586" fill="white"/>
      <g font-family="Arial,sans-serif" fill="#183454">
        <text x="18" y="26" font-size="19" font-weight="bold">Переходные процессы · Вариант ${n} · L = ${number(p.l_h)} Гн</text>
        <text x="18" y="50" font-size="14">τ = ${ms(1)} мс · Указатель t = ${ms(cursor)} мс · Пунктир слева от нуля — до размыкания</text>
      </g>${plots.join('')}</svg>`, 'image/svg+xml;charset=utf-8');
  }
  function exportTable() {
    const rows = ['Вариант;t, мс;Ток 1, А;Ток 2, '+units[1]+';Напряжение 1, В;Напряжение 2, В',
      [n,'0−',...values(0,true).map(number)].join(';'),
      ...ticks(end*10).map(i => [n,ms(i/10),...values(i/10).map(number)].join(';'))];
    download('TOE-6-v'+n+'.csv', '\uFEFF'+rows.join('\r\n'), 'text/csv;charset=utf-8');
  }
  return <section className="card" id="graphs" ref={panel} style={{scrollMarginTop:'5rem'}}>
    <div className="card-heading">
      <h2>Графики переходного процесса</h2>
      <span className="badge">Вариант {n} · τ = {ms(1)} мс</span>
    </div>
    <p className="small muted">Катушка L = {number(p.l_h)} Гн. Пунктир слева от нуля показывает режим до размыкания. Нажмите на график или передвиньте указатель, чтобы сравнить значения.</p>
    <div className="button-row" style={{marginBlock:'1rem'}}>
      <label className="small">Интервал{' '}
        <select value={end} onChange={e => {
          const limit = Number(e.target.value);
          setEnd(limit);
          setCursor(Math.min(cursor,limit));
        }}>
          {[1,2,3,5,6].map(i => <option key={i} value={i}>0–{i}τ · {ms(i)} мс</option>)}
        </select>
      </label>
      <button type="button" className="button secondary sm" aria-pressed={sampled} onClick={() => {setSampled(!sampled);setCursor(Math.round(cursor * 10) / 10);}}>
        {sampled ? 'Скрыть точки' : 'Построить по точкам'}
      </button>
      <button type="button" className="button secondary sm" onClick={exportPlots}><Download size={15}/>Графики SVG</button>
      <button type="button" className="button secondary sm" onClick={exportTable}><Download size={15}/>Таблица CSV</button>
    </div>
    <div style={{display:'flex',alignItems:'center',gap:16,marginBlock:'1rem'}}>
      <strong style={{whiteSpace:'nowrap',fontVariantNumeric:'tabular-nums'}}>t = {ms(cursor)} мс</strong>
      <input type="range" min={0} max={end} step={sampled ? 0.1 : 0.01} value={cursor} aria-label="Время после размыкания"
        aria-valuetext={ms(cursor)+' мс'} onChange={e => setCursor(Number(e.target.value))}/>
    </div>
    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,max(325px,45%)),1fr))',gap:12}} className="rl-plots">
      {[0,1,2,3].map(chart)}
    </div>
    <p className="small muted" style={{marginTop:12}}>i(t) = iуст(t) + [i(0+) − iуст(0)] exp(−t/τ) · uL(t) = u(t) − (R₁ + R₂)i(t). Шаг таблицы 0,1τ.</p>
  </section>;
}

