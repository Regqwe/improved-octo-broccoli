import { useId } from 'react';

// Points on the three rotating vectors project onto the instantaneous EMF traces.
export function Signals({ angle = 32 }: { angle?: number }) {
  const id = useId().replace(/[^a-z0-9]/gi, '');
  const phases = [0, -120, 120];
  const colors = ['#ffffff', '#6ee3fe', '#ffbb69'];
  const rad = (degrees: number) => degrees * Math.PI / 180;
  const y = (degrees: number) => 124 - 86 * Math.sin(rad(degrees));
  return <svg viewBox="0 0 652 252" className="signals" role="img" aria-label="Векторы и синусоиды трёх фаз. Сдвиг между соседними фазами 120 градусов.">
    <defs>
      <pattern id={id + 'grid'} x="18" y="14" width="22" height="22" patternUnits="userSpaceOnUse">
        <path d="M22 0H0V22" fill="none" stroke="currentColor" opacity=".15"/>
      </pattern>
      {colors.map((color, i) => <marker key={i} id={id + i} markerWidth="6" markerHeight="6" refX="5.5" refY="3" orient="auto">
        <path d="M0 0 6 3 0 6 1.4 3Z" fill={color}/>
      </marker>)}
    </defs>
    <rect width="616" height="220" x="18" y="14" fill={'url(#' + id + 'grid)'}/>
    <g stroke="currentColor" opacity=".5" fill="none">
      <path d="M9 124H644M106 10V238M260 10V238M638 120L644 124L638 128M102 16L106 10L110 16"/>
      <circle cx="106" cy="124" r="86" strokeDasharray="4 4"/>
      <path d="M348 14V234M436 14V234M524 14V234M612 14V234" strokeDasharray="3 5"/>
    </g>
    {phases.map((phase, i) => {
      const a = phase + angle;
      const x = 106 + 86 * Math.cos(rad(a));
      const path = Array.from({length: 177}, (_, j) => (j ? 'L' : 'M') + (260 + j * 2) + ',' + y(a + 360 * j / 176).toFixed(2)).join('');
      return <g key={phase} fill={colors[i]} stroke={colors[i]}>
        <path d={'M106 124L' + x + ' ' + y(a)} strokeWidth="2.4" markerEnd={'url(#' + id + i + ')'}/>
        <text x={106 + 101 * Math.cos(rad(a))} y={129 - 101 * Math.sin(rad(a))} textAnchor="middle" fontSize="14" stroke="none">{'ABC'[i]}</text>
        <path d={'M' + x + ' ' + y(a) + 'H260'} strokeDasharray="4 4" opacity=".7"/>
        <circle cx="260" cy={y(a)} r="4"/>
        <path d={path} fill="none" strokeWidth="2.5"/>
      </g>;
    })}
    <circle cx="106" cy="124" r="3" fill="currentColor"/>
    <g fontSize="13" fill="currentColor" textAnchor="middle">
      <text x="260" y="250">0</text><text x="348" y="250">π/2</text>
      <text x="436" y="250">π</text><text x="524" y="250">3π/2</text>
      <text x="612" y="250">2π</text><text x="640" y="111">ωt</text>
    </g>
  </svg>;
}
