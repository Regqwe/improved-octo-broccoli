import { lazy, Suspense, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, Check, CheckCircle2, ChevronRight,
  CircleAlert, Download, FileText, Lightbulb, Pencil, Plus, RefreshCw, RotateCcw, Search,
} from 'lucide-react';
import { api, ApiError } from './api';
import { useVisit } from './activity';
import {
  Heading, Loading, MaterialLink, Notation, Sections, TestOutline, useResource,
} from './components';
import { EmbeddedBench } from './lab';
import type { BenchMode } from './lab';
import { TeacherCalcSheet, VECTOR_TOPOLOGIES } from './teacher_sheet';
import { VectorDiagramBuilder } from './vector_builder';
import type { Chunk, FieldEvaluation, Group, Home, ManageVariant, Profile, Question, Result, SelfCheck, Study, Test } from './types';

// A tab opened before deployment may still request the previous KaTeX bundle.
const Formula = lazy(() => import('./formula').catch((error) => {
  console.error('Не удалось загрузить модуль формул', error);
  return {
    default: ({ source }: { source: string }) => (
      <div className="formula">
        <code>{source}</code>
        <div className="small muted">Для отображения формул обновите страницу после сохранения ответов.</div>
      </div>
    ),
  };
}));

type Context = { data: Home; group: Group; groups?: Group[]; onSelectGroup?: (id: string) => void; role: Profile['role']; counter: number | null };
type Course = Context & { study: Study; home: string; path: string; teacher: boolean };
type Page = 'lectures' | 'practices' | 'labs' | 'progress' | 'library' | 'topic-redirect';
export type DocKind = 'lecture' | 'practice' | 'lab';

const localTime = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' });
const timestamp = (iso: string) => localTime.format(new Date(/Z|[+-]\d\d:\d\d$/.test(iso) ? iso : iso + 'Z'));
const norm = (input: string) => input.trim().toLowerCase().replaceAll('ё', 'е');
const rate = (good: number, total: number) => total ? Math.round(good / total * 100) + '%' : '—';
const valueText = (answer: string, unit: string) => (unit ? answer.replace('.', ',') + ' ' + unit : answer);
const done = (item: Chunk) => Boolean(item.stats?.latest_correct);
const repeat = (item: Chunk) => Boolean(item.stats && item.stats.participants > item.stats.latest_correct);
const docTypes: Record<DocKind, string> = { lecture: 'Лекции', practice: 'Практики', lab: 'Лабораторные' };
const kindRoute: Record<DocKind, string> = { lecture: 'lectures', practice: 'practices', lab: 'labs' };
const kindPrefix: Record<DocKind, string> = { lecture: 'Лекция', practice: 'Практика', lab: 'Лабораторная' };

export function openDocLabel(kind: DocKind, ord: string): string {
  const lower = ord.toLowerCase();
  if (kind === 'lecture') return 'Открыть ' + lower.replace(/^лекция/, 'лекцию');
  if (kind === 'practice') return 'Открыть ' + lower.replace(/^практика/, 'практику');
  return 'Открыть ' + lower.replace(/^лабораторная/, 'лабораторную');
}

export const DOC_ORDER: Record<string, { kind: DocKind; num: number; label: string }> = {
  l1: { kind: 'lecture', num: 1, label: 'Лекция 1' },
  l2: { kind: 'lecture', num: 2, label: 'Лекция 2' },
  l3: { kind: 'lecture', num: 3, label: 'Лекция 3' },
  l4: { kind: 'lecture', num: 4, label: 'Лекция 4' },
  l5a: { kind: 'lecture', num: 5, label: 'Лекция 5' },
  l5b: { kind: 'lecture', num: 6, label: 'Лекция 6' },
  l6: { kind: 'lecture', num: 7, label: 'Лекция 7' },
  l7: { kind: 'lecture', num: 8, label: 'Лекция 8' },
  l8: { kind: 'lecture', num: 9, label: 'Лекция 9' },
  p21: { kind: 'practice', num: 1, label: 'Практика 1' },
  p22s: { kind: 'practice', num: 2, label: 'Практика 2' },
  p22: { kind: 'practice', num: 3, label: 'Практика 3' },
  py: { kind: 'practice', num: 4, label: 'Практика 4' },
  pd: { kind: 'practice', num: 5, label: 'Практика 5' },
  p51: { kind: 'practice', num: 6, label: 'Практика 6' },
  lr1: { kind: 'lab', num: 1, label: 'Лабораторная 1' },
  lr8: { kind: 'lab', num: 2, label: 'Лабораторная 2' },
  lr11: { kind: 'lab', num: 3, label: 'Лабораторная 3' },
  lr14: { kind: 'lab', num: 4, label: 'Лабораторная 4' },
};

export function docOrdinalLabel(kind: DocKind, key?: string, fallbackIndex = 0): string {
  if (key && DOC_ORDER[key]) return DOC_ORDER[key].label;
  return `${kindPrefix[kind]} ${fallbackIndex + 1}`;
}

export function formatAssignmentLabel(title: string, topology?: string): { kind: 'practice' | 'lab'; order: number; label: string } {
  if (topology === 'harmonic_signal' || /ПЗ\s*2\.1/i.test(title)) {
    return { kind: 'practice', order: 1, label: 'Практика 1 · Гармонические колебания (ПЗ 2.1)' };
  }
  if (topology === 'series_rlc' || /последовательн.*RLC/i.test(title)) {
    return { kind: 'practice', order: 2, label: 'Практика 2 · Последовательная цепь RLC (ПЗ 2.2)' };
  }
  if (topology === 'parallel_rlc_bridge' || /ПЗ\s*2\.2/i.test(title)) {
    return { kind: 'practice', order: 3, label: 'Практика 3 · Разветвлённые цепи RLC (ПЗ 2.2)' };
  }
  if (/ПЗ\s*Y/i.test(title)) {
    return { kind: 'practice', order: 4, label: 'Практика 4 · Соединение потребителей звездой (ПЗ Y)' };
  }
  if (topology === 'delta_load' || /ПЗ\s*Δ/i.test(title)) {
    return { kind: 'practice', order: 5, label: 'Практика 5 · Трёхфазная цепь «Треугольник» (ПЗ Δ)' };
  }
  if (topology === 'transient_first_order' || /ПЗ\s*5\.1/i.test(title)) {
    return { kind: 'practice', order: 6, label: 'Практика 6 · Переходные процессы 1-го порядка (ПЗ 5.1)' };
  }
  if (topology === 'lab1_measurements' || /ЛР\s*№?\s*1\b/i.test(title)) {
    return { kind: 'lab', order: 1, label: 'Лабораторная 1 · Измерение величин и параметров (ЛР 1)' };
  }
  if (topology === 'lab8_resonance' || /ЛР\s*№?\s*8\b/i.test(title)) {
    return { kind: 'lab', order: 2, label: 'Лабораторная 2 · Резонансы напряжений и токов (ЛР 8)' };
  }
  if (topology === 'star_neutral' || /Звезда/i.test(title) || /ЛР\s*№?\s*11\b/i.test(title)) {
    return { kind: 'lab', order: 3, label: 'Лабораторная 3 · Трёхфазные цепи «Звезда» (ЛР 11)' };
  }
  if (topology === 'lab14_transients' || /ЛР\s*№?\s*14\b/i.test(title)) {
    return { kind: 'lab', order: 4, label: 'Лабораторная 4 · Переходные процессы 1-го и 2-го порядков (ЛР 14)' };
  }
  return { kind: 'practice', order: 99, label: title };
}

export const relatedDocKeys: Record<string, string[]> = {
  l1: ['lr1'],
  l2: ['lr1'],
  l3: ['p21', 'p22s', 'p22', 'lr1'],
  l4: ['lr8'],
  l5a: ['py', 'pd', 'lr11'],
  l5b: ['py', 'pd', 'lr11'],
  l6: ['l8'],
  l7: ['l5a', 'l6'],
  l8: ['l6'],
  p21: ['l3'],
  p22s: ['l3'],
  p22: ['l3'],
  py: ['l5a', 'l5b', 'lr11'],
  pd: ['l5a', 'l5b', 'lr11'],
  p51: ['lr14'],
  lr1: ['l1', 'l2', 'l3'],
  lr8: ['l4'],
  lr11: ['l5a', 'l5b', 'py', 'pd'],
  lr14: ['p51'],
};

export const labModesByDocKey: Record<string, BenchMode> = {
  lr1: 'measurements',
  lr8: 'resonance',
  lr11: 'phases',
  lr14: 'transient',
};

export const vectorTopologyByDocKey: Record<string, string> = {
  p21: 'harmonic_signal',
  p22: 'parallel_rlc_bridge',
  py: 'star_neutral',
  pd: 'delta_load',
  lr8: 'lab8_resonance',
  lr11: 'star_neutral',
};

export function publications(data: Home) {
  return [
    ...data.lectures.map(d => ({ ...d, sections: d.blocks, materials: [d.material], tests: [] })),
    ...data.practices,
  ];
}

export function docUrl(home: string, kind: DocKind, key: string, slug?: string) {
  return `${home}/${kindRoute[kind]}/${encodeURIComponent(key)}${slug ? '#' + encodeURIComponent(slug) : ''}`;
}

export function resolveChunkTarget(chunk: Chunk, data: Home): { kind: DocKind; key: string; code: string; label: string; url: string } | null {
  const docs = publications(data);
  const byKey = new Map(docs.filter(d => d.document).map(d => [d.document!.key, d.document!]));
  const keys = Object.keys(chunk.pages).filter(k => byKey.has(k));
  if (!keys.length) return null;
  const order: Record<DocKind, number> = { lecture: 0, practice: 1, lab: 2 };
  keys.sort((a, b) => order[byKey.get(a)!.kind] - order[byKey.get(b)!.kind]);
  const doc = byKey.get(keys[0])!;
  return {
    kind: doc.kind,
    key: doc.key,
    code: doc.code,
    label: docOrdinalLabel(doc.kind, doc.key),
    url: docUrl('', doc.kind, doc.key, chunk.slug),
  };
}

export function chunksForDoc(study: Study, docKey: string): Chunk[] {
  return [...study.chunks.filter(c => typeof c.pages[docKey] === 'number')]
    .sort((a, b) => (a.pages[docKey] - b.pages[docKey]) || a.title.localeCompare(b.title, 'ru'));
}

export function cleanDocTitle(title: string) {
  return title.replace(/^(ЛР\s*№?\s*\d+|ПЗ\s*(?:[ΔY]|\d+\.\d+))\.\s*/, '');
}

export function StudyPage({ page, ...context }: Context & { page: Page }) {
  const { slug, docKey } = useParams();
  const [refresh, setRefresh] = useState(0);
  const path = '/study/' + context.group.id;
  const { data: study, error } = useResource<Study>(path, refresh);
  const home = '/' + context.role;

  if (!study) return <Loading error={error}/>;
  const course = { ...context, study, home, path, teacher: context.role === 'teacher' };

  if (page === 'topic-redirect') {
    const chunk = slug ? study.chunks.find(c => c.slug === slug) : undefined;
    const target = chunk ? resolveChunkTarget(chunk, context.data) : null;
    return <Navigate to={target ? home + target.url : home + '/lectures'} replace/>;
  }
  if (page === 'progress') return <Progress {...course} refresh={() => setRefresh(n => n + 1)}/>;
  if (page === 'library') return <Library {...course}/>;
  if (page === 'lectures') {
    return docKey ? <LectureDetail {...course} docKey={docKey}/> : <LecturesIndex {...course}/>;
  }
  const targetKind: 'practice' | 'lab' = page === 'labs' ? 'lab' : 'practice';
  return docKey ? <TeacherWorkDetail {...course} kind={targetKind} docKey={docKey}/> : <TeacherWorkIndex {...course} kind={targetKind}/>;
}

export function RelatedDocsPills({ docKey, data, home }: { docKey: string; data: Home; home: string }) {
  const keys = relatedDocKeys[docKey] ?? [];
  if (!keys.length) return null;
  const all = publications(data);
  const items = keys
    .map(k => all.find(d => d.document?.key === k))
    .filter((d): d is NonNullable<typeof d> => Boolean(d?.document));
  if (!items.length) return null;
  return <div className="doc-meta-pills">
    <span className="muted small">Связано по курсу:</span>
    {items.map(d => <Link key={d.document!.key} className={`doc-chip ${d.document!.kind}`}
      to={docUrl(home, d.document!.kind, d.document!.key)}>
      <strong>{docOrdinalLabel(d.document!.kind, d.document!.key)}</strong> ({d.document!.code}) · {cleanDocTitle(d.title)}
    </Link>)}
  </div>;
}

function LecturesIndex({ study, data, home, teacher }: Course) {
  const lectures = data.lectures;
  const totalSolved = study.chunks.filter(c => teacher ? Boolean(c.stats) : done(c)).length;

  return <>
    <Heading title="Лекции" action={<div className="button-row">
      <Link className="button secondary sm" to={home + '/practices'}>Практики</Link>
      <Link className="button secondary sm" to={home + '/labs'}>Лабораторные</Link>
      <Link className="button secondary sm" to={home + '/calendar'}>Учебный план</Link>
      <Link className="button secondary sm" to={home + '/library'}>Все PDF</Link>
      {teacher && <>
        <Link className="button secondary sm" to={home + '/progress'}>Сводка тестов</Link>
        <Link className="button primary sm" to="/teacher/studio?tab=materials"><Plus size={15}/> Редактор</Link>
      </>}
    </div>}>
      {lectures.length} лекций курса ТОЭ · в каждой собраны PDF, единый конспект формул и один тест по теме
    </Heading>

    <section className="card guide-banner" style={{ marginBottom: '1rem' }}>
      <div>
        <strong>Единая структура курса: Лекция 1–9 → Практика 1–6 → Лабораторная 1–4</strong>
        <p className="muted small" style={{ margin: '.25rem 0 0' }}>
          Откройте любую лекцию: внутри всего две вкладки — конспект с PDF и единый тест с последовательным прохождением.
          {!teacher && study.chunks.length > 0 && ` Всего пройдено вопросов по курсу: ${totalSolved} из ${study.chunks.length}.`}
        </p>
      </div>
      <Link className="button secondary sm" to={home + '/progress'}>
        {teacher ? 'Результаты группы →' : 'Мой прогресс →'}
      </Link>
    </section>

    <div className="doc-card-grid">
      {lectures.map((lecture, idx) => {
        const doc = lecture.document;
        if (!doc) return null;
        const ord = docOrdinalLabel('lecture', doc.key, idx);
        const items = chunksForDoc(study, doc.key);
        const solved = items.filter(c => teacher ? Boolean(c.stats) : done(c)).length;
        return <section className="card doc-card" key={lecture.id}>
          <div className="card-heading" style={{ marginBottom: '.4rem' }}>
            <span className="badge lecture">{ord} · {doc.code} · {doc.pages} стр.</span>
            {!teacher && items.length > 0 && <span className="status">Тест · {solved}/{items.length}</span>}
          </div>
          <h2 style={{ fontSize: '1.08rem', margin: '.2rem 0 .75rem' }}>{ord}. {lecture.title}</h2>
          <div className="button-row" style={{ marginTop: 'auto' }}>
            <Link className="button primary sm" to={docUrl(home, 'lecture', doc.key)}>{openDocLabel('lecture', ord)} →</Link>
            {lecture.material?.href && <a className="button subtle sm" href={lecture.material.href} target="_blank" rel="noreferrer">
              <FileText size={14}/> PDF ↗
            </a>}
          </div>
        </section>;
      })}
    </div>
  </>;
}

function LectureDetail({ study, data, path, home, teacher, group, counter, docKey }: Course & { docKey: string }) {
  const { hash } = useLocation();

  const idx = data.lectures.findIndex(l => l.document?.key === docKey);
  const lecture = idx >= 0 ? data.lectures[idx] : undefined;
  if (!lecture || !lecture.document) {
    return <p className="notice">Лекция не найдена. <Link to={home + '/lectures'}>Вернуться к списку лекций</Link></p>;
  }
  const doc = lecture.document;
  const ord = docOrdinalLabel('lecture', doc.key, idx);
  const items = chunksForDoc(study, doc.key);
  const solved = items.filter(c => teacher ? Boolean(c.stats) : done(c)).length;
  const prev = idx > 0 ? data.lectures[idx - 1] : null;
  const next = idx < data.lectures.length - 1 ? data.lectures[idx + 1] : null;

  return <div className="stack">
    <nav className="breadcrumbs" aria-label="Навигация по лекциям">
      <Link to={home + '/lectures'}><ArrowLeft size={16}/> Лекции</Link>
      <ChevronRight size={14}/><span>{ord} · {lecture.title}</span>
    </nav>

    <Heading title={`${ord}. ${lecture.title}`} action={<div className="button-row">
      {lecture.material?.href && <a className="button secondary sm" href={lecture.material.href} target="_blank" rel="noreferrer">
        <FileText size={15}/> PDF ({doc.code}, {doc.pages} стр.) ↗
      </a>}
      {teacher && <Link className="button secondary sm" to={'/teacher/studio?tab=materials&edit=' + encodeURIComponent(doc.key)}>
        <Pencil size={14}/> Редактировать
      </Link>}
    </div>}/>

    {lecture.material?.href ? (
      <section className="card compact stack" aria-label="PDF-конспект лекции">
        <div className="card-heading" style={{ marginBottom: 0 }}>
          <h2>PDF-конспект ({doc.code} · {doc.pages} стр.)</h2>
          <a className="button secondary sm" href={lecture.material.href} target="_blank" rel="noreferrer">
            <FileText size={15}/> Открыть PDF в новой вкладке ↗
          </a>
        </div>
        <iframe className="pdf-frame pdf-frame-tall" src={lecture.material.href} title={lecture.title}/>
      </section>
    ) : (
      <DocumentTheorySection docKey={doc.key} docLabel={ord} docHref={undefined}
        items={items} fallbackSections={lecture.blocks}/>
    )}

    {(lecture.material?.href || items.length > 0) && (
      <details className="card compact" open={Boolean(hash)}>
        <summary>
          Дополнительно: формулы и самопроверка по лекции
          {!teacher && items.length > 0 && <small className="muted" style={{ marginLeft: '.5rem' }}>({solved}/{items.length})</small>}
        </summary>
        <div className="stack" style={{ marginTop: '.85rem' }}>
          {lecture.material?.href && (
            <DocumentTheorySection docKey={doc.key} docLabel={ord} docHref={lecture.material.href}
              items={items} fallbackSections={lecture.blocks}/>
          )}
          {items.length > 0 && (
            <UnifiedTestSection title={`Единый тест · ${ord}`} items={items} path={path}
              group={group} teacher={teacher} counter={counter} totalStudents={study.total}
              defaultMode="all"
              nextDocUrl={next?.document ? docUrl(home, 'lecture', next.document.key) : undefined}
              nextDocLabel={next?.document ? `Перейти к ${docOrdinalLabel('lecture', next.document.key, idx + 1)}` : undefined}/>
          )}
        </div>
      </details>
    )}

    <div className="button-row" style={{ justifyContent: 'space-between' }}>
      {prev?.document ? <Link className="button secondary" to={docUrl(home, 'lecture', prev.document.key)}>
        <ArrowLeft size={16}/> {docOrdinalLabel('lecture', prev.document.key, idx - 1)}. {prev.title}
      </Link> : <span/>}
      {next?.document && <Link className="button primary" to={docUrl(home, 'lecture', next.document.key)}>
        {docOrdinalLabel('lecture', next.document.key, idx + 1)}. {next.title} <ArrowRight size={16}/>
      </Link>}
    </div>
  </div>;
}

function TeacherWorkIndex({ data, home, kind }: Course & { kind: 'practice' | 'lab' }) {
  const isLab = kind === 'lab';
  const list = data.practices.filter(p => p.document?.kind === kind);

  return <>
    <Heading title={isLab ? 'Лабораторные работы' : 'Практические занятия'} action={<div className="button-row">
      <Link className="button secondary sm" to={home + '/lectures'}>Лекции</Link>
      <Link className="button secondary sm" to={home + (isLab ? '/practices' : '/labs')}>
        {isLab ? 'Практики' : 'Лабораторные'}
      </Link>
      <Link className="button secondary sm" to="/teacher/reports">Ведомость работ</Link>
      <Link className="button primary sm" to="/teacher/studio?tab=materials"><Plus size={15}/> Редактор</Link>
    </div>}>
      {isLab ? `${list.length} лабораторные работы · методичка, тест допуска, встроенный стенд и расчёт`
        : `${list.length} практик · методичка, единый тест и индивидуальные расчётные варианты`}
    </Heading>

    <div className="doc-card-grid">
      {list.map((item, idx) => {
        const doc = item.document;
        if (!doc) return null;
        const ord = docOrdinalLabel(kind, doc.key, idx);
        const pdf = item.materials[0];
        return <section className="card doc-card" key={item.id}>
          <div className="card-heading" style={{ marginBottom: '.4rem' }}>
            <span className={`badge ${isLab ? 'lab' : 'practice'}`}>{ord} · {doc.code} · {doc.pages} стр.</span>
          </div>
          <h2 style={{ fontSize: '1.08rem', margin: '.2rem 0 .75rem' }}>{ord}. {cleanDocTitle(item.title)}</h2>
          <div className="button-row" style={{ marginTop: 'auto' }}>
            <Link className="button primary sm" to={docUrl(home, kind, doc.key)}>{openDocLabel(kind, ord)} →</Link>
            {pdf?.href && <a className="button subtle sm" href={pdf.href} target="_blank" rel="noreferrer"><FileText size={14}/> PDF ↗</a>}
          </div>
        </section>;
      })}
    </div>
  </>;
}

function TeacherWorkCalcPreview({ test, docKey, ord }: { test: Test; docKey: string; ord: string }) {
  const { data, error } = useResource<{ variants: ManageVariant[]; formulas?: Record<string, string> }>(
    `/manage/test-versions/${test.id}/variants`,
  );
  const [variantIndex, setVariantIndex] = useState(0);
  const [draftAnswers, setDraftAnswers] = useState<Record<string, string>>({});

  useEffect(() => {
    setVariantIndex(0);
    setDraftAnswers({});
  }, [test.id]);

  if (!data) {
    return (
      <section className="card stack">
        <div className="card-heading" style={{ marginBottom: 0 }}>
          <h2>Лист расчёта · {ord}</h2>
          <span className="badge subtle">Версия {test.revision}</span>
        </div>
        <Loading error={error}/>
      </section>
    );
  }

  const variants = data.variants;
  if (!variants.length) {
    return (
      <section className="card stack">
        <div className="card-heading" style={{ marginBottom: 0 }}>
          <h2>Методика и этапы расчёта · {ord}</h2>
          <span className="badge subtle">Версия {test.revision}</span>
        </div>
        <TestOutline schema={test.schema}/>
      </section>
    );
  }

  const idx = Math.min(variantIndex, variants.length - 1);
  const selectedVariant = variants[idx];
  const evaluation: Record<string, FieldEvaluation> = {};
  const formulas = data.formulas ?? {};
  if (selectedVariant.reference) {
    for (const [key, expected] of Object.entries(selectedVariant.reference)) {
      evaluation[key] = {
        expected,
        formula: formulas[key] ?? '',
        correct: false,
        filled: false,
      };
    }
  }

  return (
    <div className="stack">
      <section className="card compact">
        <div className="card-heading" style={{ marginBottom: 0 }}>
          <div>
            <h2>Лист расчёта · {ord} (вид преподавателя)</h2>
            <p className="muted small" style={{ marginTop: '.2rem' }}>
              Форма совпадает со студенческой; под каждым полем указаны формула и эталонный ответ для выбранного варианта.
            </p>
          </div>
          <div className="button-row" style={{ alignItems: 'center' }}>
            <label className="small muted" htmlFor={`teacher-var-${test.id}`}>Вариант:</label>
            <select
              id={`teacher-var-${test.id}`}
              value={idx}
              onChange={(e) => {
                setVariantIndex(Number(e.target.value));
                setDraftAnswers({});
              }}
              style={{ width: 'auto' }}
            >
              {variants.map((v, i) => (
                <option key={v.id} value={i}>Вариант №{v.number}</option>
              ))}
            </select>
            {Object.values(draftAnswers).some(v => v.trim() !== '') && (
              <button type="button" className="button secondary sm" onClick={() => setDraftAnswers({})}>
                <RotateCcw size={14}/> Сбросить ввод
              </button>
            )}
          </div>
        </div>
      </section>

      <TeacherCalcSheet
        interactive
        schema={test.schema}
        variant={{ number: selectedVariant.number, parameters: selectedVariant.parameters }}
        answers={draftAnswers}
        evaluation={evaluation}
        docKey={docKey}
        runKey={`preview-${test.id}-${selectedVariant.number}`}
        onChangeAnswer={(key, value) => setDraftAnswers(prev => ({ ...prev, [key]: value }))}
      />
    </div>
  );
}

function TeacherWorkDetail({ study, data, path, home, teacher, group, counter, kind, docKey }: Course & { kind: 'practice' | 'lab'; docKey: string }) {
  const [pdfOpen, setPdfOpen] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  useEffect(() => {
    setPdfOpen(false);
    setTestOpen(false);
  }, [docKey]);
  const isLab = kind === 'lab';
  const list = data.practices.filter(p => p.document?.kind === kind);
  const idx = list.findIndex(p => p.document?.key === docKey);
  const item = idx >= 0 ? list[idx] : undefined;
  if (!item || !item.document) {
    return <p className="notice">Материал не найден. <Link to={home + (isLab ? '/labs' : '/practices')}>Вернуться к списку</Link></p>;
  }
  const doc = item.document;
  const ord = docOrdinalLabel(kind, doc.key, idx);
  const pdf = item.materials[0];
  const sim = labModesByDocKey[doc.key];
  const vectorTopo = vectorTopologyByDocKey[doc.key];
  const test = item.tests[0];
  const items = chunksForDoc(study, doc.key);
  const isPilotP21 = doc.key === 'p21';

  return <div className="stack">
    <nav className="breadcrumbs" aria-label="Навигация">
      <Link to={home + (isLab ? '/labs' : '/practices')}><ArrowLeft size={16}/> {isLab ? 'Лабораторные' : 'Практики'}</Link>
      <ChevronRight size={14}/><span>{ord} · {cleanDocTitle(item.title)}</span>
    </nav>

    <Heading title={`${ord}. ${cleanDocTitle(item.title)}`} action={<div className="button-row">
      <Link className="button primary sm" to="/teacher/reports">Ведомость по работе →</Link>
      <Link className="button secondary sm" to={'/teacher/studio?tab=materials&edit=' + encodeURIComponent(doc.key)}>
        <Pencil size={14}/> Редактировать
      </Link>
    </div>}/>

    <section id="pdf" className="stack">
      {item.materials.length > 0 && (
        <details className="card compact" open={pdfOpen} onToggle={e => setPdfOpen(e.currentTarget.open)}>
          <summary>Методические материалы ({doc.code} · {doc.pages} стр.)</summary>
          <div className="stack" style={{ marginTop: '.85rem' }}>
            {pdf?.href && (
              <div className="card-heading" style={{ marginBottom: 0 }}>
                <span className="muted small">Учебное пособие и примеры решения</span>
                <a className="button secondary sm" href={pdf.href} target="_blank" rel="noreferrer"><FileText size={14}/> Открыть PDF ↗</a>
              </div>
            )}
            {item.materials.length > 1 && <div className="button-row">
              {item.materials.map(m => <MaterialLink key={m.href} material={m}/>)}
            </div>}
            {pdfOpen && pdf?.href && <iframe className="pdf-frame" src={pdf.href} title={item.title}/>}
          </div>
        </details>
      )}

      {(items.length > 0 || item.sections.length > 0) && (
        <details className="card compact">
          <summary>
            Опорный конспект и формулы · {ord}
            {!teacher && items.length > 0 && <small className="muted" style={{ marginLeft: '.5rem' }}>({items.length} пунктов)</small>}
          </summary>
          <div style={{ marginTop: '.85rem' }}>
            <DocumentTheorySection embedded docKey={doc.key} docLabel={ord} docHref={pdf?.href}
              items={items} fallbackSections={item.sections}/>
          </div>
        </details>
      )}
    </section>

    {isLab && sim && <section id="bench" className="stack"><EmbeddedBench mode={sim}/></section>}

    {test && <section id="calc" className="stack"><TeacherWorkCalcPreview test={test} docKey={doc.key} ord={ord}/></section>}

    {vectorTopo && (!test || !VECTOR_TOPOLOGIES.has(test.schema.topology || '')) && (
      <section id="diagram" className="card stack">
        <div className="card-heading" style={{ marginBottom: 0 }}>
          <div>
            <h2>Поле для построения векторной диаграммы · {ord}</h2>
            {!isPilotP21 && (
              <p className="muted small" style={{ marginTop: '.2rem' }}>
                Интерактивный чертёжник по условию работы с масштабами m_U, m_I и проверкой.
              </p>
            )}
          </div>
        </div>
        <VectorDiagramBuilder key={`teacher-${doc.key}`} compact minimal={isPilotP21} topology={vectorTopo} docKey={doc.key}/>
      </section>
    )}

    {items.length > 0 && (
      <details id="test" className="card compact" open={testOpen} onToggle={e => setTestOpen(e.currentTarget.open)}>
        <summary>
          {isLab ? 'Тест допуска' : 'Единый тест'} · {ord}
          <small className="muted" style={{ marginLeft: '.5rem' }}>({items.length} вопросов)</small>
        </summary>
        <div style={{ marginTop: '.85rem' }}>
          {testOpen && <UnifiedTestSection embedded title={`${isLab ? 'Тест допуска' : 'Единый тест'} · ${ord}`} items={items} path={path}
            group={group} teacher={teacher} counter={counter} totalStudents={study.total} defaultMode="all"/>}
        </div>
      </details>
    )}
  </div>;
}

export function DocumentTheorySection({ docKey, docLabel, docHref, items, fallbackSections = [], embedded = false }: {
  docKey: string; docLabel: string; docHref?: string; items: Chunk[];
  fallbackSections?: { title: string; body: string; source: string }[];
  embedded?: boolean;
}) {
  if (!items.length && !fallbackSections.length) return null;
  if (!items.length) {
    if (embedded) return <Sections sections={fallbackSections}/>;
    return <section className="card">
      <div className="card-heading"><h2>Основные темы · {docLabel}</h2></div>
      <Sections sections={fallbackSections}/>
    </section>;
  }
  const outline = <div className="doc-outline">
    {items.map((c, i) => {
      const page = c.pages[docKey];
      return <section key={c.slug} id={c.slug} className="doc-section">
        <div className="doc-section-head">
          <h3><span className="row-no">{i + 1}.</span> {c.title}</h3>
          {docHref ? <a className="doc-page-link" href={`${docHref}#page=${page}`} target="_blank" rel="noreferrer">
            <FileText size={13}/> с. {page} ↗
          </a> : <span className="muted small">с. {page}</span>}
        </div>
        <p><Notation text={c.summary}/></p>
        <Suspense fallback={<div className="formula" role="status">Загрузка формулы…</div>}>
          <Formula source={c.formula}/>
        </Suspense>
      </section>;
    })}
  </div>;
  if (embedded) return <div className="lecture-doc">{outline}</div>;
  return <section className="card lecture-doc">
    <div className="card-heading">
      <div>
        <h2>Опорный конспект и формулы · {docLabel}</h2>
        <p className="muted small" style={{ marginTop: '.2rem' }}>
          Все определения и расчётные формулы в порядке страниц материала
        </p>
      </div>
      <span className="badge subtle">{items.length} пунктов</span>
    </div>
    {outline}
  </section>;
}

export function UnifiedTestSection({ title, items, path, group, teacher, counter, totalStudents, nextDocUrl, nextDocLabel, defaultMode = 'single', embedded = false }: {
  title: string; items: Chunk[]; path: string; group: Group; teacher: boolean; counter: number | null;
  totalStudents: number; nextDocUrl?: string; nextDocLabel?: string; defaultMode?: 'single' | 'all';
  embedded?: boolean;
}) {
  const { hash } = useLocation();
  const targetSlug = hash ? decodeURIComponent(hash.slice(1)) : '';
  const initialIdx = targetSlug ? Math.max(0, items.findIndex(c => c.slug === targetSlug)) : 0;
  const [activeIdx, setActiveIdx] = useState(initialIdx);
  const [mode, setMode] = useState<'single' | 'all'>(defaultMode);

  useEffect(() => {
    if (targetSlug) {
      const idx = items.findIndex(c => c.slug === targetSlug);
      if (idx >= 0) setActiveIdx(idx);
    }
  }, [targetSlug, items]);

  if (!items.length) {
    return <p className="notice">В этом разделе тестовых вопросов нет.</p>;
  }

  const solved = items.filter(c => teacher ? Boolean(c.stats) : done(c)).length;
  const activeItem = items[activeIdx] ?? items[0];

  const body = <>
    <div className="card-heading" style={{ marginBottom: 0 }}>
      <div>
        {!embedded && <h2>{title}</h2>}
        <p className="muted small" style={{ marginTop: embedded ? 0 : '.2rem' }}>
          {teacher
            ? `Всего вопросов в тесте: ${items.length}. Показаны эталоны ответов.`
            : `Выполнено ${solved} из ${items.length}. Все вопросы этого раздела объединены в один тест.`}
        </p>
      </div>
      <div className="segmented" aria-label="Режим отображения теста">
        <button type="button" aria-pressed={mode === 'single'} onClick={() => setMode('single')}>По одному</button>
        <button type="button" aria-pressed={mode === 'all'} onClick={() => setMode('all')}>Весь тест ({items.length})</button>
      </div>
    </div>

    {teacher ? <details className="card compact teacher-metrics">
        <summary>Дополнительно · показатели теста</summary>
        <div className="stack">
<p>Вопросов с ответами · {solved} из {items.length}</p>
<progress value={solved} max={items.length} aria-label="Прогресс по тесту"/>
          {mode === 'single' && activeItem.stats && (
            <span className="badge subtle">
              Ответили {activeItem.stats.participants}/{totalStudents} · Верно {rate(activeItem.stats.latest_correct, activeItem.stats.participants)}
            </span>
          )}
        </div>
      </details> : <progress value={solved} max={items.length} aria-label="Прогресс по тесту"/>}

    {mode === 'single' ? <>
      <div className="test-nav-pills" role="tablist" aria-label="Вопросы теста">
        {items.map((c, idx) => {
          const st = teacher ? '' : done(c) ? 'done' : repeat(c) ? 'retry' : '';
          return <button key={c.slug} type="button" role="tab"
            className={`test-pill ${st} ${idx === activeIdx ? 'active' : ''}`}
            aria-selected={idx === activeIdx}
            onClick={() => setActiveIdx(idx)}
            title={c.title}>
            {idx + 1}
          </button>;
        })}
      </div>

      <div className="doc-check-body" style={{ borderRadius: 'var(--radius-md)', border: '1px solid var(--line)' }}>
        <div className="card-heading" style={{ marginBottom: '.65rem' }}>
          <div>
            <span className="eyebrow">Вопрос {activeIdx + 1} из {items.length}</span>
            <h3 style={{ marginTop: '.2rem' }}>{activeItem.title}</h3>
          </div>

        </div>
        <InlineSelfTest key={activeItem.slug} item={activeItem} path={path} group={group} counter={counter}
          onNext={activeIdx < items.length - 1 ? () => setActiveIdx(activeIdx + 1) : undefined}
          nextDocUrl={nextDocUrl} nextDocLabel={nextDocLabel}/>
      </div>

      <div className="button-row" style={{ justifyContent: 'space-between' }}>
        <button type="button" className="button secondary sm" disabled={activeIdx === 0}
          onClick={() => setActiveIdx(i => Math.max(0, i - 1))}>
          <ArrowLeft size={15}/> Предыдущий вопрос
        </button>
        {activeIdx < items.length - 1 ? (
          <button type="button" className="button primary sm" onClick={() => setActiveIdx(i => Math.min(items.length - 1, i + 1))}>
            Следующий вопрос ({activeIdx + 2} из {items.length}) <ArrowRight size={15}/>
          </button>
        ) : nextDocUrl ? (
          <Link className="button primary sm" to={nextDocUrl}>{nextDocLabel ?? 'Далее'} <ArrowRight size={15}/></Link>
        ) : <span className="badge good">Конец теста</span>}
      </div>
    </> : (
      <div className="stack">
        {items.map((c, idx) => <div key={c.slug} id={'q-' + c.slug} className="doc-check-body"
          style={{ borderRadius: 'var(--radius-md)', border: '1px solid var(--line)' }}>
          <div className="card-heading" style={{ marginBottom: '.65rem' }}>
            <div>
              <span className="eyebrow">Вопрос {idx + 1} из {items.length}</span>
              <h3 style={{ marginTop: '.2rem' }}>{c.title}</h3>
            </div>
            {!teacher && done(c) && <span className="unit-status good"><CheckCircle2 size={14}/> Решено</span>}
          </div>
          <InlineSelfTest item={c} path={path} group={group} counter={counter}/>
        </div>)}
      </div>
    )}
  </>;
  return embedded ? <div className="stack">{body}</div> : <section className="card stack">{body}</section>;
}

function InlineSelfTest({ item, path, group, counter, onNext, nextDocUrl, nextDocLabel }: {
  item: Chunk; path: string; group: Group; counter: number | null;
  onNext?: () => void; nextDocUrl?: string; nextDocLabel?: string;
}) {
  const [recheck, setRecheck] = useState(0);
  const [graded, setGraded] = useState<Result>();
  const endpoint = path + '/' + item.slug;
  const { data: check, error } = useResource<SelfCheck>(endpoint, recheck);
  const visit = useVisit(group.id, check && 'number' in check && check.revision === item.revision
    ? { slug: item.slug, revision: check.revision, number: check.number } : null, counter);
  const retry = () => {
    if (graded) visit.record('retry');
    setGraded(undefined);
    setRecheck(n => n + 1);
  };
  if (!check) return <Loading error={error}/>;
  if ('preview' in check) {
    return <div className="stack">
      {check.preview.map((q, i) => <div key={i} className="teacher-question">
        <p className="eyebrow">Вариант {i + 1}</p><p><Notation text={q.prompt}/></p>
        {q.choices.length > 0 && <ul>{q.choices.map(v => <li key={v}>{v}</li>)}</ul>}
        <p className="solution"><strong>{valueText(q.answer, q.unit)}</strong> · <Notation text={q.solution}/></p>
      </div>)}
      <p className="small muted">Подсказка для студента — <Notation text={check.hint}/></p>
    </div>;
  }
  return <SelfTest key={recheck} visit={visit} check={check} path={endpoint} retry={retry}
    result={graded} setResult={setGraded} onNext={onNext} nextDocUrl={nextDocUrl} nextDocLabel={nextDocLabel}/>;
}

type StudentCheck = Extract<SelfCheck, { question: Question }>;
function SelfTest({ check, path, retry, result, setResult, visit, onNext, nextDocUrl, nextDocLabel }: {
  visit: ReturnType<typeof useVisit>;
  check: StudentCheck; path: string; retry: () => void; result?: Result; setResult: (r: Result) => void;
  onNext?: () => void; nextDocUrl?: string; nextDocLabel?: string;
}) {
  const [answer, setAnswer] = useState('');
  const [hinted, setHinted] = useState(check.hinted);
  function change(value: string) {
    visit.record('edit');
    setAnswer(value);
  }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const q = check.question;
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!answer.trim() || busy || result || conflict) return;
    setBusy(true);
    setError('');
    try {
      visit.record('submit');
      const res = await api<Result>(path, 'POST', { number: check.number, revision: check.revision, answer: answer.trim(), hinted });
      setResult(res);
      visit.record('accepted');
    } catch (err) {
      visit.record(err instanceof ApiError && err.status === 422 ? 'reject' : 'failed');
      setError(err instanceof Error ? err.message : 'Не удалось записать ответ.');
      setConflict(err instanceof ApiError && err.status === 409);
    } finally {
      setBusy(false);
    }
  }
  return <section className="self-test ym-hide-content ym-disable-keys">
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '.65rem', flexWrap: 'wrap', gap: '.5rem' }}>
      <span className="badge subtle">Вариант {check.variant} · Попытка {check.number}</span>
      <span className="muted small">Точку и запятую в числах система понимает одинаково</span>
    </div>
    <form onSubmit={submit}>
      <fieldset disabled={busy || Boolean(result) || conflict}>
        <legend><Notation text={q.prompt}/></legend>
        {q.choices.length ? q.choices.map((v, i) => <label key={v} className={'option' + (answer === v ? ' picked' : '')}>
          <input type="radio" name="answer" value={v} checked={answer === v} onChange={() => change(v)}/>
          <span>{'АБВГ'[i]}.</span>{v}
        </label>) :
          <div className="number-field">
            <label><input type="text" inputMode="decimal" lang="ru" maxLength={32} autoComplete="off" placeholder="Ваш ответ" aria-label="Ваш ответ"
              value={answer} onChange={e => change(e.target.value)} aria-describedby="format" aria-invalid={Boolean(error)}/>{q.unit && <span>{q.unit}</span>}</label>
            <small id="format">{q.tolerance === '0' ? 'Введите точное число' : 'Допуск ±' + q.tolerance.replace('.', ',') + ' ' + q.unit}. Дробную часть можно отделить запятой или точкой.</small>
          </div>}
      </fieldset>
      {hinted && <p className="hint"><Lightbulb size={19}/><span><Notation text={check.hint}/></span></p>}
      {error && <p className="field-error" role="alert">{error}</p>}
      {result ? <div aria-live="polite">
        <div className={'feedback ' + (result.correct ? 'correct' : 'wrong')} role="status">
          {result.correct ? <CheckCircle2/> : <CircleAlert/>}
          <div><strong>{result.correct ? 'Верно' : 'Правильный ответ'} · {valueText(result.answer, q.unit)}</strong>
            {!result.correct && <p>Ваш ответ · {valueText(answer.trim(), q.unit)}</p>}
            <p><Notation text={result.solution}/></p></div>
        </div>
        <div className="button-row">
          <button type="button" className={'button ' + (result.correct ? 'secondary' : 'primary')} onClick={retry}><RotateCcw size={16}/> Другой вариант</button>
          {onNext ? (
            <button type="button" className="button primary" onClick={onNext}>Следующий вопрос <ArrowRight size={16}/></button>
          ) : nextDocUrl ? (
            <Link className="button primary" to={nextDocUrl}>{nextDocLabel ?? 'Далее'} <ArrowRight size={16}/></Link>
          ) : null}
        </div>
      </div> : conflict ? <button className="button secondary" type="button" onClick={retry}>Обновить задание</button> :
        <div className="button-row">
          <button className="button primary" disabled={busy || !answer.trim()}>{busy ? 'Проверяем…' : 'Проверить ответ'}<Check size={17}/></button>
          {!hinted && <button className="button subtle" type="button" disabled={busy} onClick={() => { setHinted(true); visit.record('hint'); }}><Lightbulb size={17}/>Подсказка</button>}
        </div>}
    </form>
  </section>;
}

function Progress({ study, data, teacher, home, group, groups, onSelectGroup, refresh }: Course & { refresh: () => void }) {
  const [params, setParams] = useSearchParams();
  const selectedDoc = params.get('doc') ?? '';
  const filter = params.get('filter') ?? '';
  const { chunks, total } = study;
  const docs = publications(data).filter(d => d.document);
  const scope = chunks.filter(c => !selectedDoc || typeof c.pages[selectedDoc] === 'number');
  const attempted = scope.filter(c => c.stats);
  const problems = scope.filter(repeat).sort((a, b) =>
    (b.stats!.participants - b.stats!.latest_correct) - (a.stats!.participants - a.stats!.latest_correct));
  const visible = filter === 'repeat' ? problems : filter === 'started' ? attempted : filter === 'new' ? scope.filter(c => !c.stats) : scope;
  const sum = (key: 'attempts' | 'participants' | 'latest_correct' | 'first_correct' | 'without_hint' | 'correct' | 'hints') =>
    attempted.reduce((n, c) => n + c.stats![key], 0);
  function change(key: string, value: string) {
    const query = new URLSearchParams(params);
    if (value) query.set(key, value); else query.delete(key);
    setParams(query, { replace: true });
  }
  function exportResults() {
    const header = ['Раздел', 'Код', 'Редакция', 'Вопрос', 'Ответили', 'Всего', 'Верно сразу', 'Верно в конце', 'Верно без подсказки в конце', 'Попыток', 'Верных попыток', 'С подсказкой'];
    const rows = visible.map(c => {
      const target = resolveChunkTarget(c, data);
      return [target?.label ?? c.level, c.slug, c.revision, c.title, c.stats?.participants ?? 0, total,
        c.stats?.first_correct ?? '', c.stats?.latest_correct ?? '', c.stats?.without_hint ?? '',
        c.stats?.attempts ?? 0, c.stats?.correct ?? '', c.stats?.hints ?? ''];
    });
    const csv = [header, ...rows].map(row => row.map(v => '"' + String(v).replaceAll('"', '""') + '"').join(';')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'toe-' + (teacher ? 'group' : 'progress') + '.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <>
    <Heading title={teacher ? 'Сводка по тестам курса' : 'Мой прогресс по тестам'} action={<div className="button-row">
      <button className="button secondary sm" onClick={refresh}><RefreshCw size={15}/>Обновить</button>
      <button className="button secondary sm" disabled={!visible.length} onClick={exportResults}><Download size={15}/>CSV</button>
    </div>}>
      {teacher ? <>Тесты по лекциям 1–9, практикам 1–6 и лабораторным 1–4 <Link to="/teacher/group">Результаты студентов →</Link></>
        : <>Здесь собраны результаты всех тестов курса. <Link to="/student/profile">Все задания, оценки и история попыток →</Link></>}
    </Heading>
    <details className={teacher ? "card compact teacher-metrics" : ""} open={teacher ? undefined : true}>
      <summary hidden={!teacher}>Дополнительно · показатели по вопросам</summary>
    <div className="stack">
      <section className="stats">
        <article className="stat"><span>{teacher ? 'Вопросы с ответами' : 'Решено вопросов'}</span><strong>{attempted.length}<small> / {scope.length}</small></strong></article>
        <article className="stat"><span>Верно с первого раза</span><strong>{rate(sum('first_correct'), sum('participants'))}</strong></article>
        <article className="stat"><span>Верно в последний раз</span><strong>{rate(sum('latest_correct'), sum('participants'))}</strong></article>
        <article className="stat"><span>Всего попыток</span><strong>{sum('attempts')}</strong></article>
      </section>
      {problems.length > 0 && (() => {
        const target = resolveChunkTarget(problems[0], data);
        return <div className="review-line">
          <RotateCcw size={20}/><div><h3>{teacher ? 'Разобрать на занятии' : 'Стоит повторить'}</h3>
          <span>{problems[0].title} {teacher ? '· с ошибкой в последней попытке ' + (problems[0].stats!.participants - problems[0].stats!.latest_correct) + ' из ' + problems[0].stats!.participants : ''}</span></div>
          <Link className="button secondary sm" to={target ? home + target.url : home + '/lectures'}>Открыть <ArrowRight size={15}/></Link>
        </div>;
      })()}
      <section className="card data-card">
        <div className="filter-row">
          {teacher && groups && groups.length > 0 && <select aria-label="Группа" value={group.id} onChange={e => onSelectGroup?.(e.target.value)}>
            {groups.map(g => <option key={g.id} value={g.id}>{g.code}</option>)}
          </select>}
          <select aria-label="Лекция, практика или лабораторная" value={selectedDoc} onChange={e => change('doc', e.target.value)}>
            <option value="">Все лекции, практики и лабораторные</option>
            {docs.map(d => <option key={d.document!.key} value={d.document!.key}>
              {docOrdinalLabel(d.document!.kind, d.document!.key)} ({d.document!.code}) · {cleanDocTitle(d.title)}
            </option>)}
          </select>
          <div className="segmented">
            {[['', 'Все'], ['started', 'С ответами'], ['repeat', 'К повторению'], ['new', 'Без попыток']].map(([id, label]) =>
              <button key={id} aria-pressed={filter === id} onClick={() => change('filter', id)}>{label}</button>)}
          </div>
        </div>
        <p className="table-note">{teacher ? 'Каждый студент учитывается один раз на вопрос. Прочерк означает отсутствие данных.'
          : 'Прочерк означает отсутствие попыток.'}</p>
        {visible.length ? <div className="table-scroll"><table className="table analytics">
          <thead><tr>
            <th>Вопрос (Лекция / Практика / Лабораторная)</th>{teacher && <th>Ответили</th>}<th>Сразу</th><th>Последний</th>
            <th>Верно / попыток</th><th>Подсказки</th>{!teacher && <th>Дата, МСК</th>}
          </tr></thead>
          <tbody>{visible.map(c => {
            const s = c.stats;
            const target = resolveChunkTarget(c, data);
            return <tr key={c.slug}>
              <th scope="row"><Link to={target ? home + target.url : home + '/lectures'}>
                <span className="row-no" style={{ width: 'auto', paddingInline: '.35rem' }}>{target?.label ?? c.level}</span>{c.title}
              </Link></th>
              {teacher && <td>{s?.participants ?? 0} / {total}</td>}
              <td>{s ? teacher ? rate(s.first_correct, s.participants) : s.first_correct ? 'Верно' : 'Ошибка' : '—'}</td>
              <td>{s ? teacher ? <span className="score-cell"><progress value={s.latest_correct} max={s.participants}/>{rate(s.latest_correct, s.participants)}</span>
                : s.latest_correct ? (s.without_hint ? 'Верно' : 'С подсказкой') : 'Повторить' : '—'}</td>
              <td>{s ? s.correct + ' / ' + s.attempts : '—'}</td><td>{s ? s.hints : '—'}</td>
              {!teacher && <td>{s ? timestamp(s.last_at) : '—'}</td>}
            </tr>;
          })}</tbody>
        </table></div> : <p className="empty">Вопросов по этому фильтру пока нет.</p>}
      </section>
    </div>
    </details>
  </>;
}

function Library({ data, home, teacher }: Course) {
  const [kind, setKind] = useState<'all' | DocKind>('all');
  const [query, setQuery] = useState('');
  const docs = publications(data);
  const fullPages = docs.reduce((n, d) => n + (d.document?.pages ?? 0), 0);
  const search = norm(query);
  const hits = (text: string) => norm(text).includes(search);
  const filters: [string, string, number][] = [
    ['all', 'Все материалы', docs.length],
    ['lecture', docTypes.lecture, docs.filter(d => d.document?.kind === 'lecture').length],
    ['practice', docTypes.practice, docs.filter(d => d.document?.kind === 'practice').length],
    ['lab', docTypes.lab, docs.filter(d => d.document?.kind === 'lab').length],
  ];
  const visible = docs.filter(d => {
    if (kind !== 'all' && kind !== d.document?.kind) return false;
    const ord = d.document ? docOrdinalLabel(d.document.kind, d.document.key) : '';
    return hits([ord, d.document?.code, d.title, d.summary, ...d.materials.map(m => m.title)].join(' '));
  });
  return <>
    <Heading title="Все учебные материалы (PDF)" action={<div className="button-row">
      <Link className="button secondary sm" to={home + '/lectures'}>Лекции</Link>
      <Link className="button secondary sm" to={home + '/practices'}>Практики</Link>
      <Link className="button secondary sm" to={home + '/labs'}>Лабораторные</Link>
      {teacher && <Link className="button primary sm" to="/teacher/studio?tab=materials&edit=new"><Plus size={15}/> Добавить PDF</Link>}
    </div>}>
      {docs.length} документов · {fullPages} страниц · Лекция 1–9, Практика 1–6, Лабораторная 1–4
    </Heading>
    <section className="card data-card">
      <div className="library-search">
        <label className="search"><Search size={18}/><input type="search" aria-label="Поиск в библиотеке" value={query}
          placeholder="Найти: Лекция 3, Практика 3, Лабораторная 1…" onChange={e => setQuery(e.target.value)}/></label>
      </div>
      <div className="library-tabs">
        {filters.map(([id, label, count]) => <button key={id} aria-pressed={kind === id} onClick={() => setKind(id as 'all' | DocKind)}>{label} <small>{count}</small></button>)}
      </div>
      {visible.map(d => {
        const doc = d.document;
        const pdf = d.materials[0];
        if (!doc) return null;
        const ord = docOrdinalLabel(doc.kind, doc.key);
        return <div key={d.id} className="library-row" style={{ alignItems: 'center', paddingBlock: '.75rem' }}>
          <span className={`badge ${doc.kind}`}>{ord} · {doc.code}</span>
          <div style={{ flex: '1 1 auto', minWidth: 0 }}>
            <Link to={docUrl(home, doc.kind, doc.key)} style={{ fontWeight: 550 }}>{cleanDocTitle(d.title)}</Link>
            <small className="muted" style={{ display: 'block' }}>{doc.pages} стр. · {d.summary}</small>
          </div>
          <div className="button-row">
            <Link className="button secondary sm" to={docUrl(home, doc.kind, doc.key)}>Открыть →</Link>
            {pdf?.href ? <a href={pdf.href} target="_blank" rel="noreferrer" className="button subtle sm"><FileText size={15}/> PDF</a>
              : <span className="restricted">У преподавателя</span>}
          </div>
        </div>;
      })}
      {!visible.length && <p className="empty">Совпадений нет. <button className="link-button" onClick={() => { setQuery(''); setKind('all'); }}>Сбросить</button></p>}
    </section>
  </>;
}
