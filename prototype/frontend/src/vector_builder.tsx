import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import { Check, Download, Trash2, Undo2 } from 'lucide-react';
import type { Answers, Variant, VectorDiagramData } from './types';

export type DiagramVector = {
  id: string;
  label: string;
  kind: 'U' | 'I';
  /** Координаты начала и конца на листе в делениях сетки (Re = +x, Im = +y) */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  color: string;
  startNodeId?: string;
  endNodeId?: string;
};

type TopoNode = {
  id: string;
  name: string;
  x: number;
  y: number;
  pinned?: boolean;
};

type SheetSnapshot = {
  nodes: TopoNode[];
  vectors: DiagramVector[];
};

type ModeKey = 'series_rlc' | 'harmonic' | 'parallel_rlc' | 'star' | 'delta' | 'resonance_u' | 'resonance_i';

type SuggestedQuantity = {
  label: string;
  kind: 'U' | 'I';
  desc: string;
};

type WorkMode = {
  key: ModeKey;
  title: string;
  brief: string;
  defaultScaleU: number;
  defaultScaleI: number;
  expectedVectors: SuggestedQuantity[];
};

const SCALE_U_OPTIONS = [0.5, 1, 2, 5, 10, 20, 25, 40, 50, 100];
const SCALE_I_OPTIONS = [0.00005, 0.00025, 0.1, 0.25, 0.5, 1, 2, 5, 10, 20];

const DEFAULT_VECTOR_COLOR = '#1d4ed8';
const VECTOR_COLORS = [
  { hex: '#1d4ed8', label: 'Синий' },
  { hex: '#dc2626', label: 'Красный' },
  { hex: '#059669', label: 'Зелёный' },
  { hex: '#d97706', label: 'Оранжевый' },
  { hex: '#7c3aed', label: 'Фиолетовый' },
  { hex: '#0f172a', label: 'Чёрный' },
];

const POINT_SUGGESTIONS = ['A', 'B', 'C', 'n', '1', '2', '3', 'P'];
const POINT_CHIPS = ['A', 'B', 'C', 'n', '1', '2'];

const W = 640;
const H = 560;
const CX = W / 2;
const CY = H / 2;
const PX_PER_DIV = 20;
const MAX_DIV_X = 16;
const MAX_DIV_Y = 14;
const POINT_SNAP_DIV = 0.5;

const deg2rad = (deg: number) => (deg * Math.PI) / 180;
const rad2deg = (rad: number) => (rad * 180) / Math.PI;
const hypot = (x: number, y: number) => Math.hypot(x, y);
const angleDegOf = (dx: number, dy: number) => {
  const deg = rad2deg(Math.atan2(dy, dx));
  return deg <= -180 ? deg + 360 : deg;
};
const normLabel = (s: string) => s.trim().toUpperCase().replace(/[^A-ZА-Я0-9]/g, '');
const markerIdForColor = (c: string) => `vd-arrow-${c.replace(/[^a-zA-Z0-9]/g, '')}`;

const toSvgX = (divX: number) => CX + divX * PX_PER_DIV;
const toSvgY = (divY: number) => CY - divY * PX_PER_DIV;
const fromSvgX = (px: number) => (px - CX) / PX_PER_DIV;
const fromSvgY = (py: number) => (CY - py) / PX_PER_DIV;
const clampDivX = (x: number) => Math.max(-MAX_DIV_X, Math.min(MAX_DIV_X, x));
const clampDivY = (y: number) => Math.max(-MAX_DIV_Y, Math.min(MAX_DIV_Y, y));

function uid(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
}

type Cplx = { re: number; im: number };
const cAdd = (a: Cplx, b: Cplx): Cplx => ({ re: a.re + b.re, im: a.im + b.im });
const cSub = (a: Cplx, b: Cplx): Cplx => ({ re: a.re - b.re, im: a.im - b.im });
const cMul = (a: Cplx, b: Cplx): Cplx => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re });
const cDiv = (a: Cplx, b: Cplx): Cplx => {
  const d = b.re * b.re + b.im * b.im || 1e-12;
  return { re: (a.re * b.re + a.im * b.im) / d, im: (a.im * b.re - a.re * b.im) / d };
};
const cInv = (a: Cplx): Cplx => cDiv({ re: 1, im: 0 }, a);
const cPolar = (mag: number, deg: number): Cplx => ({ re: mag * Math.cos(deg2rad(deg)), im: mag * Math.sin(deg2rad(deg)) });
const fmtC = (z: Cplx, digits = 1) => `${z.re.toFixed(digits)} ${z.im >= 0 ? '+' : '−'} j${Math.abs(z.im).toFixed(digits)}`;
const fmtZ = (r: number, xl: number, xc: number) => fmtC({ re: r, im: xl - xc }, 1);

function pickScale(maxMag: number, options: number[]): number {
  if (!Number.isFinite(maxMag) || maxMag <= 0) return options[Math.floor(options.length / 2)];
  for (const opt of options) {
    if (maxMag / opt <= 10.5) return opt;
  }
  return options[options.length - 1];
}

function buildHarmonicMode(variant?: Variant): WorkMode {
  const p = (variant?.parameters ?? {}) as Record<string, any>;
  const hasVar = typeof p.u_rms === 'number' && typeof p.psi_u === 'number' && typeof p.i_re === 'number' && typeof p.i_im === 'number';
  const uRms = hasVar ? Number(p.u_rms) : 100;
  const psiU = hasVar ? Number(p.psi_u) : 30;
  const iVec: Cplx = hasVar ? { re: Number(p.i_re), im: Number(p.i_im) } : { re: 4, im: -3 };
  const uM = Math.SQRT2 * uRms;
  return {
    key: 'harmonic',
    title: 'Векторная диаграмма Uₘ и I',
    brief: `U = ${uRms} В (U_m = ${uM.toFixed(1)} В, ψ_u = ${psiU}°), I = ${fmtC(iVec, 2)} А.`,
    defaultScaleU: pickScale(uM, SCALE_U_OPTIONS),
    defaultScaleI: pickScale(hypot(iVec.re, iVec.im), SCALE_I_OPTIONS),
    expectedVectors: [
      { label: 'U_m', kind: 'U', desc: 'Комплексная амплитуда напряжения U_m' },
      { label: 'I', kind: 'I', desc: 'Действующий ток I' },
    ],
  };
}

function buildParallelRlcMode(variant?: Variant): WorkMode {
  const p = (variant?.parameters ?? {}) as Record<string, any>;
  const hasVar = typeof p.u_re === 'number' && typeof p.u_im === 'number' && p.z1 && p.z2 && p.z3 && p.z4;
  const u: Cplx = hasVar ? { re: Number(p.u_re), im: Number(p.u_im) } : { re: 100, im: 0 };
  const z1: Cplx = hasVar ? { re: p.z1.r, im: p.z1.xl - p.z1.xc } : { re: 4, im: 8 };
  const z2: Cplx = hasVar ? { re: p.z2.r, im: p.z2.xl - p.z2.xc } : { re: 12, im: 0 };
  const z3: Cplx = hasVar ? { re: p.z3.r, im: p.z3.xl - p.z3.xc } : { re: 8, im: 0 };
  const z4: Cplx = hasVar ? { re: p.z4.r, im: p.z4.xl - p.z4.xc } : { re: 4, im: -12 };

  const i1 = cDiv(u, cAdd(z1, z2));
  const i2 = cDiv(u, cAdd(z3, z4));
  const i0 = cAdd(i1, i2);
  const u12 = cSub(cMul(i1, z1), cMul(i2, z3));

  const maxU = Math.max(hypot(u.re, u.im), hypot(u12.re, u12.im));
  const maxI = Math.max(hypot(i1.re, i1.im), hypot(i2.re, i2.im), hypot(i0.re, i0.im));

  return {
    key: 'parallel_rlc',
    title: 'Разветвлённая цепь RLC',
    brief: `U = ${fmtC(u)} В, ветвь 1: Z₁ = ${fmtC(z1)} Ом, Z₂ = ${fmtC(z2)} Ом; ветвь 2: Z₃ = ${fmtC(z3)} Ом, Z₄ = ${fmtC(z4)} Ом.`,
    defaultScaleU: pickScale(maxU, SCALE_U_OPTIONS),
    defaultScaleI: pickScale(maxI, SCALE_I_OPTIONS),
    expectedVectors: [
      { label: 'U', kind: 'U', desc: 'Входное напряжение U' },
      { label: 'I_1', kind: 'I', desc: 'Ток ветви 1' },
      { label: 'I_2', kind: 'I', desc: 'Ток ветви 2' },
      { label: 'I_0', kind: 'I', desc: 'Общий ток I_0 = I_1 + I_2' },
      { label: 'U_12', kind: 'U', desc: 'Напряжение U_12' },
    ],
  };
}

function buildStarMode(variant?: Variant): WorkMode {
  const p = (variant?.parameters ?? {}) as Record<string, any>;
  const hasVar = typeof p.line_voltage === 'number' && typeof p.neutral_resistance === 'number' && p.phases?.A && p.phases?.B && p.phases?.C;
  const uLine = hasVar ? Number(p.line_voltage) : 380;
  const rN = hasVar ? Number(p.neutral_resistance) : 10;
  const phA = hasVar ? p.phases.A : { r: 20, xl: 0, xc: 0 };
  const phB = hasVar ? p.phases.B : { r: 20, xl: 20, xc: 0 };
  const phC = hasVar ? p.phases.C : { r: 20, xl: 0, xc: 20 };

  const ePh = uLine / Math.sqrt(3);
  const eA = cPolar(ePh, 0);
  const eB = cPolar(ePh, -120);
  const eC = cPolar(ePh, 120);

  const yA = phA.open ? { re: 0, im: 0 } : cInv({ re: phA.r, im: phA.xl - phA.xc });
  const yB = phB.open ? { re: 0, im: 0 } : cInv({ re: phB.r, im: phB.xl - phB.xc });
  const yC = phC.open ? { re: 0, im: 0 } : cInv({ re: phC.r, im: phC.xl - phC.xc });
  const yN: Cplx = { re: 1 / rN, im: 0 };

  const uN = cDiv(
    cAdd(cMul(eA, yA), cAdd(cMul(eB, yB), cMul(eC, yC))),
    cAdd(yA, cAdd(yB, cAdd(yC, yN))),
  );
  const uA = cSub(eA, uN);
  const uB = cSub(eB, uN);
  const uC = cSub(eC, uN);
  const iA = cMul(uA, yA);
  const iB = cMul(uB, yB);
  const iC = cMul(uC, yC);
  const iN = cAdd(iA, cAdd(iB, iC));

  const maxU = Math.max(ePh, hypot(uA.re, uA.im), hypot(uB.re, uB.im), hypot(uC.re, uC.im));
  const maxI = Math.max(hypot(iA.re, iA.im), hypot(iB.re, iB.im), hypot(iC.re, iC.im), hypot(iN.re, iN.im));

  return {
    key: 'star',
    title: 'Несимметричная звезда',
    brief: `U_л = ${uLine} В, R_N = ${rN} Ом; Z_A = ${phA.open ? 'обрыв' : fmtZ(phA.r, phA.xl, phA.xc)} Ом, Z_B = ${phB.open ? 'обрыв' : fmtZ(phB.r, phB.xl, phB.xc)} Ом, Z_C = ${phC.open ? 'обрыв' : fmtZ(phC.r, phC.xl, phC.xc)} Ом.`,
    defaultScaleU: pickScale(maxU, SCALE_U_OPTIONS),
    defaultScaleI: pickScale(maxI, SCALE_I_OPTIONS),
    expectedVectors: [
      { label: 'U_N', kind: 'U', desc: 'Напряжение смещения нейтрали' },
      { label: 'U_A', kind: 'U', desc: 'Фазное напряжение U_A' },
      { label: 'U_B', kind: 'U', desc: 'Фазное напряжение U_B' },
      { label: 'U_C', kind: 'U', desc: 'Фазное напряжение U_C' },
      { label: 'I_A', kind: 'I', desc: 'Ток фазы A' },
      { label: 'I_B', kind: 'I', desc: 'Ток фазы B' },
      { label: 'I_C', kind: 'I', desc: 'Ток фазы C' },
      { label: 'I_N', kind: 'I', desc: 'Ток нейтрали I_N' },
    ],
  };
}

function buildDeltaMode(variant?: Variant): WorkMode {
  const p = (variant?.parameters ?? {}) as Record<string, any>;
  const hasVar = typeof p.line_voltage === 'number' && p.branches?.AB && p.branches?.BC && p.branches?.CA;
  const uLine = hasVar ? Number(p.line_voltage) : 200;
  const bAB = hasVar ? p.branches.AB : { r: 40, xl: 0, xc: 0 };
  const bBC = hasVar ? p.branches.BC : { r: 20, xl: 34.64, xc: 0 };
  const bCA = hasVar ? p.branches.CA : { r: 0, xl: 0, xc: 40 };

  const uAB = cPolar(uLine, 0);
  const uBC = cPolar(uLine, -120);
  const uCA = cPolar(uLine, 120);
  const iAB = bAB.open ? { re: 0, im: 0 } : cDiv(uAB, { re: bAB.r, im: bAB.xl - bAB.xc });
  const iBC = bBC.open ? { re: 0, im: 0 } : cDiv(uBC, { re: bBC.r, im: bBC.xl - bBC.xc });
  const iCA = bCA.open ? { re: 0, im: 0 } : cDiv(uCA, { re: bCA.r, im: bCA.xl - bCA.xc });
  const iA = cSub(iAB, iCA);
  const iB = cSub(iBC, iAB);
  const iC = cSub(iCA, iBC);

  const maxI = Math.max(
    hypot(iAB.re, iAB.im), hypot(iBC.re, iBC.im), hypot(iCA.re, iCA.im),
    hypot(iA.re, iA.im), hypot(iB.re, iB.im), hypot(iC.re, iC.im),
  );

  return {
    key: 'delta',
    title: 'Треугольник нагрузок (Δ)',
    brief: `U_л = ${uLine} В; Z_AB = ${bAB.open ? 'обрыв' : fmtZ(bAB.r, bAB.xl, bAB.xc)} Ом, Z_BC = ${bBC.open ? 'обрыв' : fmtZ(bBC.r, bBC.xl, bBC.xc)} Ом, Z_CA = ${bCA.open ? 'обрыв' : fmtZ(bCA.r, bCA.xl, bCA.xc)} Ом.`,
    defaultScaleU: pickScale(uLine, SCALE_U_OPTIONS),
    defaultScaleI: pickScale(maxI, SCALE_I_OPTIONS),
    expectedVectors: [
      { label: 'U_AB', kind: 'U', desc: 'Линейное напряжение U_AB' },
      { label: 'U_BC', kind: 'U', desc: 'Линейное напряжение U_BC' },
      { label: 'U_CA', kind: 'U', desc: 'Линейное напряжение U_CA' },
      { label: 'I_AB', kind: 'I', desc: 'Фазный ток I_AB' },
      { label: 'I_BC', kind: 'I', desc: 'Фазный ток I_BC' },
      { label: 'I_CA', kind: 'I', desc: 'Фазный ток I_CA' },
      { label: 'I_A', kind: 'I', desc: 'Линейный ток I_A' },
      { label: 'I_B', kind: 'I', desc: 'Линейный ток I_B' },
      { label: 'I_C', kind: 'I', desc: 'Линейный ток I_C' },
    ],
  };
}

function buildLab8ResonanceUMode(variant?: Variant): WorkMode {
  const p = (variant?.parameters ?? {}) as Record<string, any>;
  const hasVar = typeof p.u_rms === 'number' && typeof p.r1 === 'number' && typeof p.l1_mh === 'number' && typeof p.c1_uf === 'number';
  const u = hasVar ? Number(p.u_rms) : 10;
  const r1 = hasVar ? Number(p.r1) : 5;
  const l1 = (hasVar ? Number(p.l1_mh) : 40) * 1e-3;
  const c1 = (hasVar ? Number(p.c1_uf) : 100) * 1e-6;
  const i0 = u / r1;
  const uReactive = i0 * Math.sqrt(l1 / c1);

  return {
    key: 'resonance_u',
    title: 'Резонанс напряжений (РН)',
    brief: `U = ${u} В, R₁ = ${r1} Ом, L₁ = ${(l1 * 1e3).toFixed(0)} мГн, C₁ = ${(c1 * 1e6).toFixed(0)} мкФ (I_0 = ${i0.toFixed(2)} А).`,
    defaultScaleU: pickScale(Math.max(u, uReactive), SCALE_U_OPTIONS),
    defaultScaleI: pickScale(i0, SCALE_I_OPTIONS),
    expectedVectors: [
      { label: 'I_0', kind: 'I', desc: 'Опорный ток I_0' },
      { label: 'U_R', kind: 'U', desc: 'Напряжение U_R' },
      { label: 'U_L', kind: 'U', desc: 'Напряжение U_L' },
      { label: 'U_C', kind: 'U', desc: 'Напряжение U_C' },
      { label: 'U', kind: 'U', desc: 'Входное напряжение U' },
    ],
  };
}

function buildLab8ResonanceIMode(variant?: Variant): WorkMode {
  const p = (variant?.parameters ?? {}) as Record<string, any>;
  const hasVar = typeof p.u_rms === 'number' && typeof p.r2 === 'number' && typeof p.r3 === 'number' && typeof p.l2_mh === 'number' && typeof p.c2_uf === 'number';
  const u = hasVar ? Number(p.u_rms) : 100;
  let i1: Cplx = { re: 3, im: -4 };
  let i2: Cplx = { re: 0, im: 4 };
  let brief = 'U = 100∠0° В, R₂ = 12 Ом, X_L2 = 16 Ом, резонанс токов.';

  if (hasVar) {
    const r2 = Number(p.r2);
    const r3 = Number(p.r3);
    const l2 = Number(p.l2_mh) * 1e-3;
    const c2 = Number(p.c2_uf) * 1e-6;
    const rho2 = Math.sqrt(l2 / c2);
    const wRt = Math.sqrt((1 / (l2 * c2)) * ((rho2 ** 2 - r2 ** 2) / (rho2 ** 2 - r3 ** 2)));
    i1 = cMul({ re: u, im: 0 }, cInv({ re: r2, im: wRt * l2 }));
    i2 = cMul({ re: u, im: 0 }, cInv({ re: r3, im: -1 / (wRt * c2) }));
    brief = `U = ${u}∠0° В, R₂ = ${r2} Ом, L₂ = ${p.l2_mh} мГн; R₃ = ${r3} Ом, C₂ = ${p.c2_uf} мкФ.`;
  }

  const iSum = cAdd(i1, i2);
  return {
    key: 'resonance_i',
    title: 'Резонанс токов (РТ)',
    brief,
    defaultScaleU: pickScale(u, SCALE_U_OPTIONS),
    defaultScaleI: pickScale(Math.max(hypot(i1.re, i1.im), hypot(i2.re, i2.im), hypot(iSum.re, iSum.im)), SCALE_I_OPTIONS),
    expectedVectors: [
      { label: 'U', kind: 'U', desc: 'Напряжение питания U' },
      { label: 'I_1', kind: 'I', desc: 'Ток ветви с катушкой I_1' },
      { label: 'I_2', kind: 'I', desc: 'Ток ветви с конденсатором I_2' },
      { label: 'I', kind: 'I', desc: 'Суммарный ток I = I_1 + I_2' },
    ],
  };
}

function buildModesForWork(topology?: string, docKey?: string, variant?: Variant): WorkMode[] {
  switch (topology) {
    case 'harmonic_sheet':
      return [{ key: 'harmonic', title: 'Векторы тока в задачах 3, 4 и 5',
        brief: 'Каждый вектор соответствует отдельному сигналу. Фазы отсчитываются от положительной вещественной оси.',
        defaultScaleU: 1, defaultScaleI: 2,
        expectedVectors: [3, 4, 5].map(n => ({ label: 'I_' + n, kind: 'I' as const, desc: 'Задача ' + n })) }];
    case 'series_rlc':
      return [{ key: 'series_rlc', title: 'Последовательная цепь RLC',
        brief: 'U = U_R + U_L + U_C. При малых L и C вектор U_C почти совпадает с U.',
        defaultScaleU: 25, defaultScaleI: 0.00025,
        expectedVectors: ['U', 'I', 'U_R', 'U_L', 'U_C'].map(label => ({
          label, kind: label === 'I' ? 'I' as const : 'U' as const, desc: label })) }];
    case 'harmonic_signal':
      return [buildHarmonicMode(variant)];
    case 'parallel_rlc_bridge':
      return [buildParallelRlcMode(variant)];
    case 'star_neutral':
      return docKey === 'lr11' ? [buildStarMode(variant), buildDeltaMode(undefined)] : [buildStarMode(variant)];
    case 'delta_load':
      return [buildDeltaMode(variant)];
    case 'lab8_resonance':
      return [buildLab8ResonanceUMode(variant), buildLab8ResonanceIMode(variant)];
    default:
      return [buildStarMode(variant)];
  }
}

function defaultNodes(): TopoNode[] {
  return [{ id: 'node-origin', name: '0', x: 0, y: 0, pinned: true }];
}

function sanitizeInitialNodes(raw?: VectorDiagramData | null): TopoNode[] {
  if (!raw?.nodes?.length) return defaultNodes();
  return raw.nodes.map(n => ({
    id: n.id,
    name: n.name,
    x: clampDivX(n.x),
    y: clampDivY(n.y),
    ...(n.pinned ? { pinned: true } : {}),
  }));
}

function snapPoint(
  rawX: number,
  rawY: number,
  nodes: TopoNode[],
  vectors: DiagramVector[],
  stepDiv: number,
  excludeVecEnd?: { vecId: string; end: 'start' | 'end' },
  excludeNodeId?: string,
): { x: number; y: number; snapLabel?: string } {
  for (const n of nodes) {
    if (excludeNodeId && n.id === excludeNodeId) continue;
    if (hypot(rawX - n.x, rawY - n.y) <= POINT_SNAP_DIV) {
      return { x: n.x, y: n.y, snapLabel: n.name === '0' || n.name === 'N' ? 'Начало (0, 0)' : `Точка ${n.name}` };
    }
  }
  for (const v of vectors) {
    if (!(excludeVecEnd?.vecId === v.id && excludeVecEnd.end === 'end') && hypot(rawX - v.x1, rawY - v.y1) <= POINT_SNAP_DIV * 0.9) {
      return { x: v.x1, y: v.y1, snapLabel: `Конец ${v.label}` };
    }
    if (!(excludeVecEnd?.vecId === v.id && excludeVecEnd.end === 'start') && hypot(rawX - v.x0, rawY - v.y0) <= POINT_SNAP_DIV * 0.9) {
      return { x: v.x0, y: v.y0, snapLabel: `Начало ${v.label}` };
    }
  }
  if (stepDiv > 0) {
    return {
      x: clampDivX(Math.round(rawX / stepDiv) * stepDiv),
      y: clampDivY(Math.round(rawY / stepDiv) * stepDiv),
    };
  }
  return { x: clampDivX(rawX), y: clampDivY(rawY) };
}

function inferKindFromLabel(label: string): 'U' | 'I' | null {
  const ch = label.trim().charAt(0).toUpperCase();
  if (ch === 'I') return 'I';
  if (ch === 'U' || ch === 'E') return 'U';
  return null;
}

function formatPhysicalValue(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  kind: 'U' | 'I',
  scaleU: number,
  scaleI: number,
) {
  const scale = kind === 'U' ? scaleU : scaleI;
  const unit = kind === 'U' ? 'В' : 'А';
  const dx = x1 - x0;
  const dy = y1 - y0;
  const re = dx * scale;
  const im = dy * scale;
  const mag = hypot(re, im);
  const deg = angleDegOf(re, im);
  const divLen = hypot(dx, dy);
  return {
    unit,
    re,
    im,
    mag,
    deg,
    divLen,
    polar: `${mag.toFixed(2)} ${unit} ∠${deg.toFixed(1)}°`,
    complex: `${re.toFixed(1)} ${im >= 0 ? '+' : '−'} j${Math.abs(im).toFixed(1)} ${unit}`,
  };
}

function formatPointValue(x: number, y: number, scaleU: number) {
  const reU = x * scaleU;
  const imU = y * scaleU;
  const magU = hypot(reU, imU);
  const deg = angleDegOf(x, y);
  return {
    polar: `${reU.toFixed(1)} ${imU >= 0 ? '+' : '−'} j${Math.abs(imU).toFixed(1)} В`,
    sub: `${magU.toFixed(1)} В ∠${hypot(x, y) < 1e-4 ? '0.0' : deg.toFixed(1)}° · (${x.toFixed(1)}; ${y.toFixed(1)}) дел.`,
  };
}

type DragTarget =
  | { kind: 'vector'; vecId: string; end: 'start' | 'end' }
  | {
      kind: 'vector-body';
      vecId: string;
      originX: number;
      originY: number;
      startX0: number;
      startY0: number;
      startX1: number;
      startY1: number;
    }
  | { kind: 'point'; nodeId: string };

export function VectorDiagramBuilder({
  studentAnswers,
  topology,
  docKey,
  variant,
  initialDiagram,
  onChangeDiagram,
  onInteract,
  compact = false,
  minimal = false,
  readOnly = false,
}: {
  studentAnswers?: Answers;
  topology?: string;
  docKey?: string;
  variant?: Variant;
  initialDiagram?: VectorDiagramData | null;
  onChangeDiagram?: (data: VectorDiagramData) => void;
  onInteract?: () => void;
  compact?: boolean;
  minimal?: boolean;
  readOnly?: boolean;
}) {
  void studentAnswers;
  const svgUid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const colorMarkerId = (hex: string) => `${svgUid}-${markerIdForColor(hex)}`;
  const previewMarkerId = `${svgUid}-arrow-preview`;
  const modes = useMemo(
    () => buildModesForWork(topology, docKey, variant),
    [topology, docKey, variant],
  );
  const svgRef = useRef<SVGSVGElement | null>(null);

  const initialModeKey: ModeKey = useMemo(() => {
    const savedMode = initialDiagram?.mode;
    if (savedMode && modes.some(m => m.key === savedMode)) return savedMode as ModeKey;
    return modes[0].key;
  }, [modes, initialDiagram?.mode]);

  const [modeKey, setModeKey] = useState<ModeKey>(initialModeKey);
  const mode = modes.find(m => m.key === modeKey) ?? modes[0];

  const [scaleU, setScaleU] = useState<number>(initialDiagram?.scaleU ?? mode.defaultScaleU);
  const [scaleI, setScaleI] = useState<number>(initialDiagram?.scaleI ?? mode.defaultScaleI);
  const [snapStepDiv, setSnapStepDiv] = useState<number>(0.5);
  const [polarGrid, setPolarGrid] = useState<boolean>(false);

  const [sheet, setSheet] = useState<SheetSnapshot>(() => ({
    nodes: sanitizeInitialNodes(initialDiagram),
    vectors: (initialDiagram?.vectors ?? []).map(v => ({
      ...v,
      x0: clampDivX(v.x0),
      y0: clampDivY(v.y0),
      x1: clampDivX(v.x1),
      y1: clampDivY(v.y1),
    })),
  }));
  const sheetRef = useRef<SheetSnapshot>(sheet);
  sheetRef.current = sheet;
  const [history, setHistory] = useState<SheetSnapshot[]>([]);

  const firstUnbuilt = mode.expectedVectors.find(
    spec => !(initialDiagram?.vectors ?? []).some(v => normLabel(v.label) === normLabel(spec.label)),
  ) ?? mode.expectedVectors[0];

  const [buildItemMode, setBuildItemMode] = useState<'vector' | 'point' | 'move'>('vector');
  const [drawLabel, setDrawLabel] = useState<string>(firstUnbuilt?.label ?? 'U_1');
  const [drawKind, setDrawKind] = useState<'U' | 'I'>(firstUnbuilt?.kind ?? 'U');
  const [drawColor, setDrawColor] = useState<string>(DEFAULT_VECTOR_COLOR);
  const [pointName, setPointName] = useState<string>('A');

  const [selectedVecId, setSelectedVecId] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [pendingStart, setPendingStart] = useState<{ x: number; y: number } | null>(null);
  const [cursor, setCursor] = useState<{ x: number; y: number; snapLabel?: string } | null>(null);
  const [dragState, setDragState] = useState<DragTarget | null>(null);
  const dragSnapshotRef = useRef<SheetSnapshot | null>(null);
  const dragMovedRef = useRef<boolean>(false);
  const suppressNextClickRef = useRef<boolean>(false);

  useEffect(() => {
    if (!pendingStart) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setPendingStart(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingStart]);

  function emitDiagram(nextSheet: SheetSnapshot, nextMode: ModeKey, nextScaleU: number, nextScaleI: number) {
    onChangeDiagram?.({
      mode: nextMode,
      scaleU: nextScaleU,
      scaleI: nextScaleI,
      nodes: nextSheet.nodes.map(n => ({
        id: n.id,
        name: n.name,
        x: n.x,
        y: n.y,
        ...(n.pinned ? { pinned: true } : {}),
      })),
      vectors: nextSheet.vectors.map(v => ({
        id: v.id,
        label: v.label,
        kind: v.kind,
        x0: v.x0,
        y0: v.y0,
        x1: v.x1,
        y1: v.y1,
        color: v.color,
      })),
    });
  }

  function commitSheet(next: SheetSnapshot) {
    if (readOnly) return;
    setHistory(h => [...h.slice(-24), sheet]);
    sheetRef.current = next;
    setSheet(next);
    emitDiagram(next, mode.key, scaleU, scaleI);
    onInteract?.();
  }

  function undo() {
    if (readOnly || !history.length) return;
    const prev = history[history.length - 1];
    setHistory(h => h.slice(0, -1));
    sheetRef.current = prev;
    setSheet(prev);
    setPendingStart(null);
    emitDiagram(prev, mode.key, scaleU, scaleI);
  }

  function clearAll() {
    if (readOnly) return;
    const fresh: SheetSnapshot = { nodes: defaultNodes(), vectors: [] };
    commitSheet(fresh);
    setSelectedVecId(null);
    setSelectedNodeId(null);
    setPendingStart(null);
    setPointName('A');
    if (mode.expectedVectors[0]) {
      setDrawLabel(mode.expectedVectors[0].label);
      setDrawKind(mode.expectedVectors[0].kind);
    }
  }

  function switchMode(nextKey: ModeKey) {
    if (readOnly || nextKey === mode.key) return;
    const target = modes.find(m => m.key === nextKey) ?? modes[0];
    const fresh: SheetSnapshot = { nodes: defaultNodes(), vectors: [] };
    setModeKey(target.key);
    setScaleU(target.defaultScaleU);
    setScaleI(target.defaultScaleI);
    setHistory([]);
    sheetRef.current = fresh;
    setSheet(fresh);
    setSelectedVecId(null);
    setSelectedNodeId(null);
    setPendingStart(null);
    setDrawLabel(target.expectedVectors[0]?.label ?? 'U_1');
    setDrawKind(target.expectedVectors[0]?.kind ?? 'U');
    setPointName('A');
    emitDiagram(fresh, target.key, target.defaultScaleU, target.defaultScaleI);
  }

  function changeScaleU(nextScaleU: number) {
    if (readOnly) return;
    setScaleU(nextScaleU);
    emitDiagram(sheet, mode.key, nextScaleU, scaleI);
    onInteract?.();
  }

  function changeScaleI(nextScaleI: number) {
    if (readOnly) return;
    setScaleI(nextScaleI);
    emitDiagram(sheet, mode.key, scaleU, nextScaleI);
    onInteract?.();
  }

  function nextUnbuiltQuantity(vectors: DiagramVector[], kind: 'U' | 'I'): { label: string; kind: 'U' | 'I' } {
    const used = new Set(vectors.map(v => normLabel(v.label)));
    const nextSpec = mode.expectedVectors.find(spec => !used.has(normLabel(spec.label)));
    if (nextSpec) return { label: nextSpec.label, kind: nextSpec.kind };
    let idx = vectors.filter(v => v.kind === kind).length + 1;
    while (used.has(normLabel(`${kind}_${idx}`))) idx += 1;
    return { label: `${kind}_${idx}`, kind };
  }

  function nextAvailablePointName(nodes: TopoNode[]): string {
    const used = new Set(nodes.map(n => normLabel(n.name)));
    for (const n of POINT_SUGGESTIONS) {
      if (!used.has(normLabel(n))) return n;
    }
    return `P${nodes.length}`;
  }

  function eventToRawDiv(e: MouseEvent<SVGSVGElement>): { x: number; y: number } {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    const py = ((e.clientY - rect.top) / rect.height) * H;
    return { x: fromSvgX(px), y: fromSvgY(py) };
  }

  function clientToDiv(e: MouseEvent<SVGSVGElement>, drag?: DragTarget) {
    const raw = eventToRawDiv(e);
    return snapPoint(
      raw.x,
      raw.y,
      sheet.nodes,
      sheet.vectors,
      snapStepDiv,
      drag?.kind === 'vector' ? { vecId: drag.vecId, end: drag.end } : undefined,
      drag?.kind === 'point' ? drag.nodeId : undefined,
    );
  }

  function hitTestVectorId(rawX: number, rawY: number): string | null {
    let bestId: string | null = null;
    let bestDist = 0.65;
    for (const v of sheet.vectors) {
      const vx = v.x1 - v.x0;
      const vy = v.y1 - v.y0;
      const len2 = vx * vx + vy * vy;
      const t = len2 > 1e-6 ? Math.max(0, Math.min(1, ((rawX - v.x0) * vx + (rawY - v.y0) * vy) / len2)) : 0;
      const d = hypot(rawX - (v.x0 + t * vx), rawY - (v.y0 + t * vy));
      if (d <= bestDist) {
        bestDist = d;
        bestId = v.id;
      }
    }
    return bestId;
  }

  function handleLabelInput(value: string) {
    setDrawLabel(value);
    const inferred = inferKindFromLabel(value);
    if (inferred) setDrawKind(inferred);
    if (buildItemMode === 'move' && selectedVecId) {
      const trimmed = value.trim();
      const target = sheet.vectors.find(v => v.id === selectedVecId);
      if (trimmed && target && target.label !== trimmed) {
        commitSheet({
          ...sheet,
          vectors: sheet.vectors.map(v => (v.id === target.id ? { ...v, label: trimmed } : v)),
        });
      }
      return;
    }
    if (buildItemMode !== 'vector') {
      setBuildItemMode('vector');
      setPendingStart(null);
    }
    const existing = sheet.vectors.find(v => normLabel(v.label) === normLabel(value));
    setSelectedVecId(existing ? existing.id : null);
    if (existing) setDrawColor(existing.color);
  }

  function handleKindPick(nextKind: 'U' | 'I') {
    setDrawKind(nextKind);
    if (!readOnly && buildItemMode === 'move' && selectedVecId) {
      const target = sheet.vectors.find(v => v.id === selectedVecId);
      if (target && target.kind !== nextKind) {
        commitSheet({
          ...sheet,
          vectors: sheet.vectors.map(v => (v.id === target.id ? { ...v, kind: nextKind } : v)),
        });
      }
    }
  }

  function handlePointInput(value: string) {
    setPointName(value);
    const existing = sheet.nodes.find(n => !n.pinned && normLabel(n.name) === normLabel(value));
    setSelectedNodeId(existing ? existing.id : null);
  }

  function handleColorPick(colorHex: string) {
    if (readOnly) return;
    setDrawColor(colorHex);
    const target = sheet.vectors.find(v => v.id === selectedVecId)
      ?? (drawLabel.trim() ? sheet.vectors.find(v => normLabel(v.label) === normLabel(drawLabel)) : undefined);
    if (target && target.color !== colorHex) {
      commitSheet({
        ...sheet,
        vectors: sheet.vectors.map(v => (v.id === target.id ? { ...v, color: colorHex } : v)),
      });
    }
  }

  function pickQuantityChip(spec: SuggestedQuantity) {
    if (readOnly) return;
    setBuildItemMode('vector');
    setDrawLabel(spec.label);
    setDrawKind(spec.kind);
    setPendingStart(null);
    setSelectedNodeId(null);
    const existing = sheet.vectors.find(v => normLabel(v.label) === normLabel(spec.label));
    setSelectedVecId(existing ? existing.id : null);
    if (existing) setDrawColor(existing.color);
  }

  function pickPointChip(name: string) {
    if (readOnly) return;
    setBuildItemMode('point');
    setPointName(name);
    setPendingStart(null);
    setSelectedVecId(null);
    const existing = sheet.nodes.find(n => !n.pinned && normLabel(n.name) === normLabel(name));
    setSelectedNodeId(existing ? existing.id : null);
  }

  function selectBuiltVector(v: DiagramVector) {
    setSelectedVecId(v.id);
    setSelectedNodeId(null);
    if (!readOnly) {
      setBuildItemMode('move');
      setDrawLabel(v.label);
      setDrawKind(v.kind);
      setDrawColor(v.color);
      setPendingStart(null);
    }
  }

  function selectBuiltNode(n: TopoNode) {
    setSelectedNodeId(n.id);
    setSelectedVecId(null);
    if (!readOnly) {
      setBuildItemMode('move');
      setPointName(n.name);
      setPendingStart(null);
    }
  }

  function deleteVector(id: string) {
    if (readOnly) return;
    commitSheet({ ...sheet, vectors: sheet.vectors.filter(v => v.id !== id) });
    if (selectedVecId === id) setSelectedVecId(null);
  }

  function deleteNode(id: string) {
    if (readOnly) return;
    commitSheet({ ...sheet, nodes: sheet.nodes.filter(n => n.id !== id || n.pinned) });
    if (selectedNodeId === id) setSelectedNodeId(null);
  }

  function startDrag(target: DragTarget) {
    dragSnapshotRef.current = sheetRef.current;
    dragMovedRef.current = false;
    setDragState(target);
  }

  function handleSvgMouseMove(e: MouseEvent<SVGSVGElement>) {
    if (readOnly) return;
    const raw = eventToRawDiv(e);
    if (dragState?.kind === 'vector-body') {
      const rawDx = raw.x - dragState.originX;
      const rawDy = raw.y - dragState.originY;
      const stepDx = snapStepDiv > 0 ? Math.round(rawDx / snapStepDiv) * snapStepDiv : rawDx;
      const stepDy = snapStepDiv > 0 ? Math.round(rawDy / snapStepDiv) * snapStepDiv : rawDy;
      const minDx = Math.max(-MAX_DIV_X - dragState.startX0, -MAX_DIV_X - dragState.startX1);
      const maxDx = Math.min(MAX_DIV_X - dragState.startX0, MAX_DIV_X - dragState.startX1);
      const minDy = Math.max(-MAX_DIV_Y - dragState.startY0, -MAX_DIV_Y - dragState.startY1);
      const maxDy = Math.min(MAX_DIV_Y - dragState.startY0, MAX_DIV_Y - dragState.startY1);
      const dx = Math.max(minDx, Math.min(maxDx, stepDx));
      const dy = Math.max(minDy, Math.min(maxDy, stepDy));
      if (Math.abs(dx) > 1e-4 || Math.abs(dy) > 1e-4) dragMovedRef.current = true;
      setCursor({ x: clampDivX(dragState.startX1 + dx), y: clampDivY(dragState.startY1 + dy) });
      setSheet(prev => {
        const next: SheetSnapshot = {
          ...prev,
          vectors: prev.vectors.map(v => (
            v.id === dragState.vecId
              ? {
                  ...v,
                  x0: dragState.startX0 + dx,
                  y0: dragState.startY0 + dy,
                  x1: dragState.startX1 + dx,
                  y1: dragState.startY1 + dy,
                }
              : v
          )),
        };
        sheetRef.current = next;
        return next;
      });
      return;
    }

    const pt = clientToDiv(e, dragState ?? undefined);
    setCursor(pt);
    if (!dragState) return;
    if (dragState.kind === 'vector') {
      dragMovedRef.current = true;
      setSheet(prev => {
        const next: SheetSnapshot = {
          ...prev,
          vectors: prev.vectors.map(v => {
            if (v.id !== dragState.vecId) return v;
            return dragState.end === 'start'
              ? { ...v, x0: pt.x, y0: pt.y }
              : { ...v, x1: pt.x, y1: pt.y };
          }),
        };
        sheetRef.current = next;
        return next;
      });
    } else {
      dragMovedRef.current = true;
      setSheet(prev => {
        const next: SheetSnapshot = {
          ...prev,
          nodes: prev.nodes.map(n => (n.id === dragState.nodeId && !n.pinned ? { ...n, x: pt.x, y: pt.y } : n)),
        };
        sheetRef.current = next;
        return next;
      });
    }
  }

  function handleSvgMouseUp(fromLeave = false) {
    if (readOnly || !dragState) return;
    const snapshot = dragSnapshotRef.current;
    const moved = dragMovedRef.current;
    dragSnapshotRef.current = null;
    dragMovedRef.current = false;
    suppressNextClickRef.current = !fromLeave && moved;
    setDragState(null);
    if (moved && snapshot) {
      setHistory(h => [...h.slice(-24), snapshot]);
      emitDiagram(sheetRef.current, mode.key, scaleU, scaleI);
      onInteract?.();
    }
  }

  function handleSvgClick(e: MouseEvent<SVGSVGElement>) {
    if (readOnly || dragState) return;
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }

    if (buildItemMode === 'move') {
      const raw = eventToRawDiv(e);
      const hitNode = sheet.nodes.find(n => !n.pinned && hypot(raw.x - n.x, raw.y - n.y) <= POINT_SNAP_DIV);
      if (hitNode) {
        selectBuiltNode(hitNode);
        return;
      }
      const hitVecId = hitTestVectorId(raw.x, raw.y);
      if (hitVecId) {
        const found = sheet.vectors.find(v => v.id === hitVecId);
        if (found) selectBuiltVector(found);
      } else {
        setSelectedVecId(null);
        setSelectedNodeId(null);
      }
      return;
    }

    const pt = clientToDiv(e);

    if (buildItemMode === 'point') {
      const name = pointName.trim() || nextAvailablePointName(sheet.nodes);
      const existingIdx = sheet.nodes.findIndex(n => normLabel(n.name) === normLabel(name));
      if (existingIdx >= 0 && sheet.nodes[existingIdx].pinned) return;

      let savedId: string;
      let nextNodes: TopoNode[];
      if (existingIdx >= 0) {
        savedId = sheet.nodes[existingIdx].id;
        nextNodes = sheet.nodes.map((n, i) => (i === existingIdx ? { ...n, name, x: pt.x, y: pt.y } : n));
      } else {
        savedId = uid('pt');
        nextNodes = [...sheet.nodes, { id: savedId, name, x: pt.x, y: pt.y }];
      }
      commitSheet({ ...sheet, nodes: nextNodes });
      setSelectedNodeId(savedId);
      setSelectedVecId(null);
      setPointName(nextAvailablePointName(nextNodes));
      return;
    }

    if (!pendingStart) {
      setPendingStart({ x: pt.x, y: pt.y });
      return;
    }
    if (hypot(pt.x - pendingStart.x, pt.y - pendingStart.y) < 0.2) {
      setPendingStart(null);
      return;
    }

    const fallback = nextUnbuiltQuantity(sheet.vectors, drawKind);
    const label = drawLabel.trim() || fallback.label;
    const savedId = uid('vec');
    const nextVectors: DiagramVector[] = [
      ...sheet.vectors,
      {
        id: savedId,
        label,
        kind: drawKind,
        x0: pendingStart.x,
        y0: pendingStart.y,
        x1: pt.x,
        y1: pt.y,
        color: drawColor,
      },
    ];

    commitSheet({ ...sheet, vectors: nextVectors });
    setPendingStart(null);
    setSelectedVecId(savedId);
    setSelectedNodeId(null);

    const nextQ = nextUnbuiltQuantity(nextVectors, drawKind);
    setDrawLabel(nextQ.label);
    setDrawKind(nextQ.kind);
  }

  function downloadSvg() {
    const svg = svgRef.current;
    if (!svg) return;
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.querySelectorAll('[data-transient="true"]').forEach(el => el.remove());

    const blob = new Blob([clone.outerHTML], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `toe-diagram-${mode.key}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const allMarkerColors = useMemo(
    () => Array.from(new Set([...VECTOR_COLORS.map(c => c.hex), ...sheet.vectors.map(v => v.color)])),
    [sheet.vectors],
  );

  const customNodes = sheet.nodes.filter(n => !n.pinned);
  const draggedVec = (dragState?.kind === 'vector' || dragState?.kind === 'vector-body')
    ? sheet.vectors.find(v => v.id === dragState.vecId) ?? null
    : null;
  const draggedNode = dragState?.kind === 'point' ? sheet.nodes.find(n => n.id === dragState.nodeId) ?? null : null;
  const matchingVec = drawLabel.trim()
    ? sheet.vectors.find(v => normLabel(v.label) === normLabel(drawLabel)) ?? null
    : null;
  const matchingNode = pointName.trim()
    ? sheet.nodes.find(n => !n.pinned && normLabel(n.name) === normLabel(pointName)) ?? null
    : null;
  const selectedVec = sheet.vectors.find(v => v.id === selectedVecId) ?? null;
  const selectedNode = sheet.nodes.find(n => n.id === selectedNodeId && !n.pinned) ?? null;

  // Значение для поля «Значение при построении» рядом с полем ввода
  const liveReadout = useMemo(() => {
    if (draggedVec) {
      return {
        label: draggedVec.label,
        main: formatPhysicalValue(draggedVec.x0, draggedVec.y0, draggedVec.x1, draggedVec.y1, draggedVec.kind, scaleU, scaleI).polar,
        sub: (() => {
          const info = formatPhysicalValue(draggedVec.x0, draggedVec.y0, draggedVec.x1, draggedVec.y1, draggedVec.kind, scaleU, scaleI);
          return `${info.complex} · ${info.divLen.toFixed(1)} дел.`;
        })(),
      };
    }
    if (draggedNode) {
      const info = formatPointValue(draggedNode.x, draggedNode.y, scaleU);
      return { label: `Точка ${draggedNode.name}`, main: info.polar, sub: info.sub };
    }
    if (buildItemMode === 'point') {
      if (cursor) {
        const info = formatPointValue(cursor.x, cursor.y, scaleU);
        return { label: `Точка ${pointName.trim() || nextAvailablePointName(sheet.nodes)}`, main: info.polar, sub: info.sub };
      }
      const targetNode = matchingNode ?? selectedNode;
      if (targetNode) {
        const info = formatPointValue(targetNode.x, targetNode.y, scaleU);
        return { label: `Точка ${targetNode.name}`, main: info.polar, sub: info.sub };
      }
      return null;
    }
    if (pendingStart && cursor) {
      const info = formatPhysicalValue(pendingStart.x, pendingStart.y, cursor.x, cursor.y, drawKind, scaleU, scaleI);
      return {
        label: drawLabel.trim() || nextUnbuiltQuantity(sheet.vectors, drawKind).label,
        main: info.polar,
        sub: `${info.complex} · ${info.divLen.toFixed(1)} дел.`,
      };
    }
    const targetVec = matchingVec ?? selectedVec;
    if (targetVec) {
      const info = formatPhysicalValue(targetVec.x0, targetVec.y0, targetVec.x1, targetVec.y1, targetVec.kind, scaleU, scaleI);
      return {
        label: targetVec.label,
        main: info.polar,
        sub: `${info.complex} · ${info.divLen.toFixed(1)} дел.`,
      };
    }
    return null;
  }, [draggedVec, draggedNode, buildItemMode, cursor, pointName, matchingNode, selectedNode, pendingStart, drawKind, drawLabel, matchingVec, selectedVec, sheet.nodes, sheet.vectors, scaleU, scaleI]);

  const floatingCanvasBadge = useMemo(() => {
    if (draggedVec && dragState?.kind === 'vector') {
      const info = formatPhysicalValue(draggedVec.x0, draggedVec.y0, draggedVec.x1, draggedVec.y1, draggedVec.kind, scaleU, scaleI);
      const ax = toSvgX(dragState.end === 'start' ? draggedVec.x0 : draggedVec.x1);
      const ay = toSvgY(dragState.end === 'start' ? draggedVec.y0 : draggedVec.y1);
      return { x: ax, y: ay, text: `${draggedVec.label}: ${info.polar}` };
    }
    if (draggedVec && dragState?.kind === 'vector-body') {
      const info = formatPhysicalValue(draggedVec.x0, draggedVec.y0, draggedVec.x1, draggedVec.y1, draggedVec.kind, scaleU, scaleI);
      return { x: toSvgX(draggedVec.x1), y: toSvgY(draggedVec.y1), text: `${draggedVec.label}: ${info.polar}` };
    }
    if (draggedNode) {
      const info = formatPointValue(draggedNode.x, draggedNode.y, scaleU);
      return { x: toSvgX(draggedNode.x), y: toSvgY(draggedNode.y), text: `${draggedNode.name}: ${info.polar}` };
    }
    if (buildItemMode === 'vector' && pendingStart && cursor && hypot(cursor.x - pendingStart.x, cursor.y - pendingStart.y) >= 0.2) {
      const info = formatPhysicalValue(pendingStart.x, pendingStart.y, cursor.x, cursor.y, drawKind, scaleU, scaleI);
      return { x: toSvgX(cursor.x), y: toSvgY(cursor.y), text: `${drawLabel.trim() || drawKind}: ${info.polar}` };
    }
    return null;
  }, [draggedVec, draggedNode, dragState, buildItemMode, pendingStart, cursor, drawKind, drawLabel, scaleU, scaleI]);

  const axisTicksX = [-14, -12, -10, -8, -6, -4, -2, 2, 4, 6, 8, 10, 12, 14];
  const axisTicksY = [-12, -10, -8, -6, -4, -2, 2, 4, 6, 8, 10, 12];

  return (
    <div className={`vd-studio${compact ? ' compact' : ''}`}>
      {readOnly ? (
        <div className="vd-readonly-bar">
          <span className="badge success">Диаграмма сдана (только чтение)</span>
          <span className="muted small">
            m<sub>U</sub> = {scaleU} В/дел · m<sub>I</sub> = {scaleI} А/дел · векторов: {sheet.vectors.length}
            {customNodes.length > 0 ? ` · точек: ${customNodes.length}` : ''}
          </span>
          <button type="button" className="button secondary sm" style={{ marginLeft: 'auto' }} onClick={downloadSvg}>
            <Download size={14}/> SVG
          </button>
        </div>
      ) : (
        <>
          {modes.length > 1 && (
            <div className="vd-mode-tabs" role="tablist" aria-label="Режим векторной диаграммы">
              {modes.map(m => (
                <button
                  key={m.key}
                  type="button"
                  role="tab"
                  aria-selected={mode.key === m.key}
                  className={`vd-mode-pill${mode.key === m.key ? ' active' : ''}`}
                  onClick={() => switchMode(m.key)}
                >
                  {m.title}
                </button>
              ))}
            </div>
          )}

          {!minimal && (
            <details className="vd-brief-details">
              <summary>Параметры схемы · {mode.title}</summary>
              <p>{mode.brief}</p>
            </details>
          )}

          {/* Главная панель: слева ввод величины или точки и цвета, справа вывод значения при построении */}
          <div className="vd-input-bar">
            <div className="vd-input-col">
              <div className="vd-input-row">
                <div className="vd-field">
                  <span className="vd-field-label">Режим</span>
                  <div className="segmented" role="group" aria-label="Режим работы">
                    <button
                      type="button"
                      aria-pressed={buildItemMode === 'vector'}
                      onClick={() => { setBuildItemMode('vector'); setPendingStart(null); }}
                    >
                      Вектор
                    </button>
                    <button
                      type="button"
                      aria-pressed={buildItemMode === 'point'}
                      onClick={() => { setBuildItemMode('point'); setPendingStart(null); }}
                    >
                      Точка
                    </button>
                    <button
                      type="button"
                      aria-pressed={buildItemMode === 'move'}
                      onClick={() => { setBuildItemMode('move'); setPendingStart(null); }}
                    >
                      Двигать
                    </button>
                  </div>
                </div>

                {buildItemMode === 'point' ? (
                  <label className="vd-field">
                    <span className="vd-field-label">Имя точки</span>
                    <input
                      type="text"
                      maxLength={12}
                      value={pointName}
                      onChange={e => handlePointInput(e.target.value)}
                      placeholder="Например: A, B, n"
                      style={{ width: '8.5rem' }}
                    />
                  </label>
                ) : (
                  <>
                    <label className="vd-field">
                      <span className="vd-field-label">
                        {buildItemMode === 'move' && selectedVec ? 'Выбранный вектор' : 'Строимая величина'}
                      </span>
                      <input
                        type="text"
                        maxLength={24}
                        value={drawLabel}
                        onChange={e => handleLabelInput(e.target.value)}
                        placeholder="Например: U_m, I, U_A"
                      />
                    </label>

                    <div className="vd-field">
                      <span className="vd-field-label">Тип</span>
                      <div className="segmented" role="group" aria-label="Тип величины">
                        <button type="button" aria-pressed={drawKind === 'U'} onClick={() => handleKindPick('U')}>
                          U (В)
                        </button>
                        <button type="button" aria-pressed={drawKind === 'I'} onClick={() => handleKindPick('I')}>
                          I (А)
                        </button>
                      </div>
                    </div>

                    <div className="vd-field">
                      <span className="vd-field-label">Цвет</span>
                      <div className="vd-color-swatches" role="group" aria-label="Цвет вектора">
                        {VECTOR_COLORS.map(c => (
                          <button
                            key={c.hex}
                            type="button"
                            className={`vd-color-btn${drawColor === c.hex ? ' active' : ''}`}
                            style={{ background: c.hex }}
                            title={c.label}
                            aria-label={c.label}
                            aria-pressed={drawColor === c.hex}
                            onClick={() => handleColorPick(c.hex)}
                          />
                        ))}
                      </div>
                    </div>
                  </>
                )}
              </div>

              {buildItemMode === 'point' ? (
                <div className="vd-chips" aria-label="Имена точек">
                  {POINT_CHIPS.map(name => {
                    const built = sheet.nodes.some(n => !n.pinned && normLabel(n.name) === normLabel(name));
                    const active = normLabel(pointName) === normLabel(name);
                    return (
                      <button
                        key={name}
                        type="button"
                        className={`vd-chip${active ? ' active' : ''}${built ? ' built' : ''}`}
                        onClick={() => pickPointChip(name)}
                      >
                        {built && <Check size={12}/>}
                        <span>{name}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                mode.expectedVectors.length > 0 && (
                  <div className="vd-chips" aria-label="Рекомендуемые величины">
                    {mode.expectedVectors.map(spec => {
                      const built = sheet.vectors.some(v => normLabel(v.label) === normLabel(spec.label));
                      const active = normLabel(drawLabel) === normLabel(spec.label);
                      return (
                        <button
                          key={spec.label}
                          type="button"
                          title={spec.desc}
                          className={`vd-chip${active ? ' active' : ''}${built ? ' built' : ''}`}
                          onClick={() => pickQuantityChip(spec)}
                        >
                          {built && <Check size={12}/>}
                          <span>{spec.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )
              )}
            </div>

            <div className="vd-readout" aria-live="polite">
              <span className="vd-field-label">
                Значение при построении {liveReadout ? `· ${liveReadout.label}` : ''}
              </span>
              {liveReadout ? (
                <div className="vd-readout-box">
                  <strong className="vd-readout-main">{liveReadout.main}</strong>
                  <span className="vd-readout-sub">{liveReadout.sub}</span>
                </div>
              ) : (
                <div className="vd-readout-box empty">
                  {buildItemMode === 'point'
                    ? 'Кликните на сетке, чтобы поставить точку.'
                    : buildItemMode === 'move'
                      ? 'Выберите вектор или точку и перетащите их по сетке.'
                      : pendingStart
                        ? 'Кликните точку конца вектора на сетке (Esc — отмена).'
                        : 'Кликните начало и конец вектора на сетке.'}
                </div>
              )}
            </div>
          </div>

          {/* Вторая компактная строка: масштабы, шаг сетки и базовые действия */}
          <div className="vd-controls-bar">
            <label className="vd-scale-field">
              <span>m<sub>U</sub></span>
              <select value={scaleU} onChange={e => changeScaleU(Number(e.target.value))}>
                {SCALE_U_OPTIONS.map(v => <option key={v} value={v}>{v} В/дел</option>)}
              </select>
            </label>
            <label className="vd-scale-field">
              <span>m<sub>I</sub></span>
              <select value={scaleI} onChange={e => changeScaleI(Number(e.target.value))}>
                {SCALE_I_OPTIONS.map(v => <option key={v} value={v}>{v} А/дел</option>)}
              </select>
            </label>
            <label className="vd-scale-field">
              <span>Привязка</span>
              <select value={snapStepDiv} onChange={e => setSnapStepDiv(Number(e.target.value))}>
                <option value={0.5}>0,5 дел</option>
                <option value={0.25}>0,25 дел</option>
                <option value={1}>1 дел</option>
                <option value={0}>Свободно</option>
              </select>
            </label>
            <label className="vd-check">
              <input type="checkbox" checked={polarGrid} onChange={e => setPolarGrid(e.target.checked)}/>
              <span>Полярная сетка</span>
            </label>

            <div className="button-row" style={{ marginLeft: 'auto' }}>
              <button type="button" className="button secondary sm" disabled={!history.length} onClick={undo}>
                <Undo2 size={14}/> Отменить
              </button>
              <button type="button" className="button secondary sm" disabled={!sheet.vectors.length && !customNodes.length} onClick={clearAll}>
                <Trash2 size={14}/> Очистить
              </button>
              <button type="button" className="button secondary sm" onClick={downloadSvg}>
                <Download size={14}/> SVG
              </button>
            </div>
          </div>
        </>
      )}

      {/* Сетка + список построенных векторов и точек */}
      <div className="vd-workspace">
        <div className="vd-canvas-wrap">
          <svg
            ref={svgRef}
            className="vd-canvas"
            viewBox={`0 0 ${W} ${H}`}
            style={readOnly ? { cursor: 'default' } : undefined}
            onMouseMove={handleSvgMouseMove}
            onMouseUp={() => handleSvgMouseUp(false)}
            onMouseLeave={() => { setCursor(null); handleSvgMouseUp(true); }}
            onClick={handleSvgClick}
          >
            <defs>
              {allMarkerColors.map(c => (
                <marker key={c} id={colorMarkerId(c)} markerWidth="9" markerHeight="9" refX="7.5" refY="3.5" orient="auto">
                  <path d="M0,0.5 L8,3.5 L0,6.5 z" fill={c}/>
                </marker>
              ))}
              <marker id={previewMarkerId} markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto">
                <path d="M0,0.5 L7.5,3 L0,5.5 z" fill="#475569"/>
              </marker>
            </defs>

            <rect width={W} height={H} fill="#fcfcfd"/>

            {Array.from({ length: MAX_DIV_X * 2 + 1 }, (_, i) => i - MAX_DIV_X).map(dx => (
              <line
                key={`gx-${dx}`}
                x1={toSvgX(dx)}
                y1={0}
                x2={toSvgX(dx)}
                y2={H}
                stroke={dx === 0 ? '#64748b' : dx % 2 === 0 ? '#cbd5e1' : '#eef2f6'}
                strokeWidth={dx === 0 ? 1.4 : 1}
              />
            ))}
            {Array.from({ length: MAX_DIV_Y * 2 + 1 }, (_, i) => i - MAX_DIV_Y).map(dy => (
              <line
                key={`gy-${dy}`}
                x1={0}
                y1={toSvgY(dy)}
                x2={W}
                y2={toSvgY(dy)}
                stroke={dy === 0 ? '#64748b' : dy % 2 === 0 ? '#cbd5e1' : '#eef2f6'}
                strokeWidth={dy === 0 ? 1.4 : 1}
              />
            ))}

            {polarGrid && (
              <g opacity={0.55}>
                {[2, 4, 6, 8, 10, 12, 14].map(r => (
                  <circle key={`pr-${r}`} cx={CX} cy={CY} r={r * PX_PER_DIV} fill="none" stroke="#94a3b8" strokeDasharray="3 4"/>
                ))}
                {Array.from({ length: 12 }, (_, i) => i * 30).map(deg => (
                  <line
                    key={`pa-${deg}`}
                    x1={CX}
                    y1={CY}
                    x2={CX + Math.cos(deg2rad(deg)) * 340}
                    y2={CY - Math.sin(deg2rad(deg)) * 340}
                    stroke="#cbd5e1"
                    strokeDasharray="2 4"
                  />
                ))}
              </g>
            )}

            {axisTicksX.map(tx => (
              <text key={`tx-${tx}`} x={toSvgX(tx)} y={CY + 13} textAnchor="middle" fontSize="9.5" fill="#64748b">
                {tx}
              </text>
            ))}
            {axisTicksY.map(ty => (
              <text key={`ty-${ty}`} x={CX - 5} y={toSvgY(ty) + 3.5} textAnchor="end" fontSize="9.5" fill="#64748b">
                {ty}
              </text>
            ))}

            <text x={W - 44} y={CY - 8} fontSize="11.5" fontWeight="600" fill="#475569">+1 (Re)</text>
            <text x={CX + 8} y={16} fontSize="11.5" fontWeight="600" fill="#475569">+j (Im)</text>
            <text x={8} y={H - 10} fontSize="10.5" fill="#64748b">
              1 дел = {scaleU} В (U) / {scaleI} А (I)
            </text>

            {/* Построенные векторы (в режиме Вектор / Точка не перехватывают клики) */}
            {sheet.vectors.map(v => {
              const sx0 = toSvgX(v.x0);
              const sy0 = toSvgY(v.y0);
              const sx1 = toSvgX(v.x1);
              const sy1 = toSvgY(v.y1);
              const mx = (sx0 + sx1) / 2;
              const my = (sy0 + sy1) / 2;
              const isSel = v.id === selectedVecId;
              const isMoveMode = !readOnly && buildItemMode === 'move';
              return (
                <g key={v.id} style={isMoveMode ? undefined : { pointerEvents: 'none' }}>
                  {isSel && (
                    <line
                      x1={sx0}
                      y1={sy0}
                      x2={sx1}
                      y2={sy1}
                      stroke="#f59e0b"
                      strokeWidth="6"
                      strokeOpacity="0.35"
                    />
                  )}
                  <line
                    x1={sx0}
                    y1={sy0}
                    x2={sx1}
                    y2={sy1}
                    stroke={v.color}
                    strokeWidth={v.kind === 'U' ? 2.6 : 2.3}
                    markerEnd={`url(#${colorMarkerId(v.color)})`}
                  />
                  {isMoveMode && (
                    <line
                      x1={sx0}
                      y1={sy0}
                      x2={sx1}
                      y2={sy1}
                      stroke="transparent"
                      strokeWidth="12"
                      style={{ cursor: 'grab' }}
                      onMouseDown={ev => {
                        ev.stopPropagation();
                        selectBuiltVector(v);
                        const raw = eventToRawDiv(ev as unknown as MouseEvent<SVGSVGElement>);
                        startDrag({
                          kind: 'vector-body',
                          vecId: v.id,
                          originX: raw.x,
                          originY: raw.y,
                          startX0: v.x0,
                          startY0: v.y0,
                          startX1: v.x1,
                          startY1: v.y1,
                        });
                      }}
                    />
                  )}
                  <rect
                    x={mx - 14}
                    y={my - 18}
                    width={Math.max(28, v.label.length * 7.5 + 10)}
                    height="17"
                    rx="3"
                    fill="#ffffff"
                    fillOpacity="0.9"
                    style={{ pointerEvents: 'none' }}
                  />
                  <text x={mx - 10} y={my - 6} fontSize="12" fontWeight="700" fill={v.color} style={{ pointerEvents: 'none' }}>
                    {v.label}
                  </text>
                </g>
              );
            })}

            {/* Начало координат и отмеченные точки (в режиме Двигать не мешают ручкам выбранного вектора) */}
            {sheet.nodes.map(n => {
              const isSel = n.id === selectedNodeId;
              const nx = toSvgX(n.x);
              const ny = toSvgY(n.y);
              const canDragNode = !readOnly && buildItemMode === 'move' && !n.pinned;
              return (
                <g key={n.id} style={canDragNode ? undefined : { pointerEvents: 'none' }}>
                  {isSel && (
                    <circle cx={nx} cy={ny} r={8.5} fill="#f59e0b" fillOpacity="0.28"/>
                  )}
                  <circle
                    cx={nx}
                    cy={ny}
                    r={n.pinned ? 4.5 : 5}
                    fill={n.pinned ? '#0f172a' : '#ffffff'}
                    stroke={isSel ? '#d97706' : '#0f172a'}
                    strokeWidth="1.8"
                    style={canDragNode ? { cursor: 'grab' } : undefined}
                    onMouseDown={canDragNode ? ev => {
                      ev.stopPropagation();
                      selectBuiltNode(n);
                      startDrag({ kind: 'point', nodeId: n.id });
                    } : undefined}
                  />
                  <text x={nx + 7} y={ny - 6} fontSize="11.5" fontWeight="700" fill="#0f172a" style={{ pointerEvents: 'none' }}>
                    {n.name}
                  </text>
                </g>
              );
            })}

            {/* Ручки перетаскивания ТОЛЬКО для выбранного вектора в режиме «Двигать» поверх всех слоёв */}
            {!readOnly && buildItemMode === 'move' && selectedVec && (() => {
              const sx0 = toSvgX(selectedVec.x0);
              const sy0 = toSvgY(selectedVec.y0);
              const sx1 = toSvgX(selectedVec.x1);
              const sy1 = toSvgY(selectedVec.y1);
              return (
                <g>
                  <circle
                    cx={sx0}
                    cy={sy0}
                    r={6}
                    fill="#ffffff"
                    stroke={selectedVec.color}
                    strokeWidth="2"
                    style={{ cursor: 'grab' }}
                    onMouseDown={ev => {
                      ev.stopPropagation();
                      startDrag({ kind: 'vector', vecId: selectedVec.id, end: 'start' });
                    }}
                  />
                  <circle
                    cx={sx1}
                    cy={sy1}
                    r={6.5}
                    fill={selectedVec.color}
                    fillOpacity="0.38"
                    stroke={selectedVec.color}
                    strokeWidth="2"
                    style={{ cursor: 'grab' }}
                    onMouseDown={ev => {
                      ev.stopPropagation();
                      startDrag({ kind: 'vector', vecId: selectedVec.id, end: 'end' });
                    }}
                  />
                </g>
              );
            })()}

            {/* Превью строящегося вектора */}
            {!readOnly && buildItemMode === 'vector' && pendingStart && cursor && (
              <g data-transient="true">
                <circle cx={toSvgX(pendingStart.x)} cy={toSvgY(pendingStart.y)} r="4.5" fill="#0f172a" />
                <line
                  x1={toSvgX(pendingStart.x)}
                  y1={toSvgY(pendingStart.y)}
                  x2={toSvgX(cursor.x)}
                  y2={toSvgY(cursor.y)}
                  stroke={drawColor}
                  strokeWidth="1.8"
                  strokeDasharray="4 3"
                  markerEnd={`url(#${previewMarkerId})`}
                />
              </g>
            )}

            {/* Живая подсказка рядом с курсором */}
            {!readOnly && floatingCanvasBadge && (() => {
              const bx = Math.min(W - 185, Math.max(8, floatingCanvasBadge.x + 12));
              const by = Math.max(24, Math.min(H - 12, floatingCanvasBadge.y - 12));
              const w = Math.min(180, Math.max(96, floatingCanvasBadge.text.length * 6.5 + 14));
              return (
                <g data-transient="true">
                  <rect x={bx} y={by - 17} width={w} height="22" rx="4" fill="#0f172a" fillOpacity="0.88" />
                  <text x={bx + 7} y={by - 2} fontSize="10.5" fontWeight="600" fill="#ffffff">
                    {floatingCanvasBadge.text}
                  </text>
                </g>
              );
            })()}

            {/* Прицел привязки */}
            {!readOnly && cursor && (
              <g data-transient="true">
                <circle
                  cx={toSvgX(cursor.x)}
                  cy={toSvgY(cursor.y)}
                  r={cursor.snapLabel ? 6 : 3.5}
                  fill="none"
                  stroke={cursor.snapLabel ? '#d97706' : '#64748b'}
                  strokeWidth="1.5"
                />
                {cursor.snapLabel && !floatingCanvasBadge && (
                  <text x={toSvgX(cursor.x) + 9} y={toSvgY(cursor.y) + 14} fontSize="10.5" fontWeight="600" fill="#b45309">
                    {cursor.snapLabel}
                  </text>
                )}
              </g>
            )}
          </svg>
        </div>

        {/* Боковая таблица построенных векторов и отмеченных точек */}
        <aside className="vd-panel">
          <h3>Построенные векторы ({sheet.vectors.length})</h3>
          {sheet.vectors.length > 0 ? (
            <div className="vd-list">
              {sheet.vectors.map(v => {
                const info = formatPhysicalValue(v.x0, v.y0, v.x1, v.y1, v.kind, scaleU, scaleI);
                const isSel = v.id === selectedVecId;
                return (
                  <div key={v.id} className={`vd-row${isSel ? ' active' : ''}`}>
                    <button
                      type="button"
                      className="vd-row-main"
                      onClick={() => selectBuiltVector(v)}
                    >
                      <span className="vd-row-head">
                        <span className="vd-dot" style={{ background: v.color }}/>
                        <strong>{v.label}</strong>
                        <span className="badge subtle">{v.kind}</span>
                        <strong className="vd-row-val">{info.polar}</strong>
                      </span>
                      <span className="muted small vd-row-sub">
                        {info.complex} · {info.divLen.toFixed(1)} дел.
                      </span>
                    </button>
                    {!readOnly && (
                      <button
                        type="button"
                        className="button subtle sm"
                        onClick={() => deleteVector(v.id)}
                        title={`Удалить ${v.label}`}
                      >
                        <Trash2 size={14}/>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="muted small" style={{ margin: 0 }}>
              {readOnly
                ? 'Векторы не построены.'
                : 'Введите или выберите величину слева сверху, затем кликните начало и конец вектора на сетке.'}
            </p>
          )}

          {(customNodes.length > 0 || buildItemMode === 'point') && (
            <div className="vd-points-section">
              <h3>Отмеченные точки ({customNodes.length})</h3>
              {customNodes.length > 0 ? (
                <div className="vd-list">
                  {customNodes.map(n => {
                    const info = formatPointValue(n.x, n.y, scaleU);
                    const isSel = n.id === selectedNodeId;
                    return (
                      <div key={n.id} className={`vd-row${isSel ? ' active' : ''}`}>
                        <button
                          type="button"
                          className="vd-row-main"
                          onClick={() => selectBuiltNode(n)}
                        >
                          <span className="vd-row-head">
                            <span className="vd-point-dot"/>
                            <strong>{n.name}</strong>
                            <strong className="vd-row-val">{info.polar}</strong>
                          </span>
                          <span className="muted small vd-row-sub">{info.sub}</span>
                        </button>
                        {!readOnly && (
                          <button
                            type="button"
                            className="button subtle sm"
                            onClick={() => deleteNode(n.id)}
                            title={`Удалить точку ${n.name}`}
                          >
                            <Trash2 size={14}/>
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="muted small" style={{ margin: 0 }}>
                  Кликните на сетке, чтобы поставить именованную точку.
                </p>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
