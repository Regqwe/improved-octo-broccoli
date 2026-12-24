import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, ChevronRight, FileText } from 'lucide-react';
import { ApiError, api } from './api';
import { Heading, Loading, Notation, TestOutline, TopologyDiagram, VariantCard, useResource } from './components';
import { EmbeddedBench } from './lab';
import {
  docOrdinalLabel, openDocLabel, DocumentTheorySection, UnifiedTestSection, chunksForDoc, cleanDocTitle,
  labModesByDocKey, vectorTopologyByDocKey,
} from './study';
import { reportInterface, reportProgress } from './metrika';
import { useVisit } from './activity';
import { VectorDiagramBuilder } from './vector_builder';
import { RunFilesCard } from './run_files';
import { VECTOR_TOPOLOGIES } from './teacher_sheet';
import type { Answers, Assignment, DraftResult, Group, Home, Practice, ProgressEvent, Run, Study, SubmitResult, VectorDiagramData } from './types';

const number = /^[+-]?(?:[0-9]+(?:[.,][0-9]*)?|[.,][0-9]+)$/;
const partialNumber = /^[+−-]?[0-9]*(?:[.,][0-9]*)?$/;
const asNumber = (value: string) => value.length <= 32 && number.test(value.replace('−', '-'));
const numberHelp = 'Введите число. Можно использовать точку или запятую.';

// ==================== ПОШАГОВАЯ ИНТЕРАКТИВНАЯ ФОРМА (WIZARD) ====================
const preparation: Record<string, [string, string]> = {
  // ЛР 11 / ПЗ Y (звезда)
  neutral_voltage: ['neutral', 'Смещение нейтрали'],
  phase_voltage: ['line-phase', 'Линейные и фазные величины'],
  phase_current: ['star', 'Звезда и ток нейтрали'],
  line_voltage: ['line-phase', 'Линейные и фазные величины'],
  power: ['complex-power', 'Комплексная мощность'],
  // ПЗ 2.1
  u_params: ['instant', 'Мгновенное значение синусоиды'],
  i_params: ['cos-and-complex', 'Переход между cos/sin и комплексами'],
  phase_shift: ['phase', 'Начальная фаза и сдвиг фаз'],
  // ПЗ 2.2
  admittances: ['impedance', 'Комплексное сопротивление и проводимость'],
  branch_currents: ['ac-branches', 'Расчёт разветвлённой цепи'],
  total_current: ['parallel-rlc', 'Параллельная цепь RLC'],
  voltmeter: ['ac-bridge-voltmeter', 'Проводимость и напряжение между точками'],
  // ПЗ Δ
  phase_currents: ['delta', 'Треугольник и линейные токи'],
  line_currents: ['delta', 'Треугольник и линейные токи'],
  // ПЗ 5.1
  steady: ['decay', 'Свободная и установившаяся составляющие'],
  roots: ['char-eq', 'Характеристическое уравнение Z(p) = 0'],
  initial: ['switching', 'Два закона коммутации'],
  constants: ['classical-init', 'Постоянная интегрирования и начальные условия'],
  at_tau: ['tau', 'Постоянная времени RL и RC'],
  // ЛР 1
  dc_circuit: ['equivalence', 'Эквивалентные преобразования'],
  rl_indirect: ['indirect-rlc', 'Косвенное измерение параметров L и C'],
  rc_indirect: ['indirect-rlc', 'Косвенное измерение параметров L и C'],
  voltmeter_corr: ['measurement-methods', 'Виды измерений и поправки приборов'],
  // ЛР 8
  series_res: ['series-resonance', 'Ток и напряжения при резонансе'],
  parallel_freq: ['parallel-resonance', 'Резонанс токов'],
  parallel_currents: ['parallel-resonance', 'Резонанс токов'],
  parallel_q: ['bandwidth', 'Резонансная кривая и полоса пропускания'],
  // ЛР 14
  rl_first_order: ['tau', 'Постоянная времени RL и RC'],
  rlc_params: ['critical', 'Характеристическое уравнение RLC'],
  rlc_oscillations: ['oscillatory-decrement', 'Свободные колебания и декремент затухания'],
  rlc_extremum: ['damping', 'Режимы затухания'],
};

function PreparationLink({step, onOpen}: {step: string; onOpen: () => void}) {
  const block = preparation[step];
  return block && <Link onClick={onOpen} className="small" to={'/student/course/' + block[0]} target="_blank" rel="noreferrer">
    Повторить теорию · {block[1]} ↗
  </Link>;
}

export function Exercise({ initial, counter, groupId, docKey }: { initial: Run; counter: number | null; groupId: string; docKey?: string }) {
  const [answers, setAnswers] = useState<Answers>(initial.answers);
  const [diagram, setDiagram] = useState<VectorDiagramData | null>(initial.diagram ?? null);
  const [diagramRev, setDiagramRev] = useState(0);
  const [errors, setErrors] = useState<Answers>({});
  const [message, setMessage] = useState(initial.submitted_at ? 'Ответы доступны для просмотра.' : 'Черновик сохраняется автоматически.');
  const [failure, setFailure] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(initial.submitted_at);

  // Режим: пошаговый мастер (по одной части) или полная форма
  const [viewMode, setViewMode] = useState<'wizard' | 'all'>('all');
  const [activeStepIndex, setActiveStepIndex] = useState(0);

  const revision = useRef(initial.revision);
  const saved = useRef(initial.answers);
  const savedDiagram = useRef(JSON.stringify(initial.diagram ?? null));
  const queue = useRef(Promise.resolve());
  const path = `/student/runs/${initial.id}`;

  const exerciseTag = initial.schema.topology || 'star_neutral';
  const rawSteps = initial.schema.steps;
  const steps = VECTOR_TOPOLOGIES.has(exerciseTag) && !rawSteps.some((s) => s.key === 'diagram')
    ? [
        ...rawSteps,
        {
          number: rawSteps.length + 1,
          key: 'diagram',
          title: 'Векторная диаграмма',
          method: ['Постройте векторную диаграмму по параметрам вашего варианта и проверьте её по законам Кирхгофа.'],
          rows: [],
        },
      ]
    : rawSteps;
  const currentStep = steps[activeStepIndex] || steps[0];
  const fields = steps.flatMap((step) => step.rows.flatMap((row) => row.fields));
  const filled = fields.filter((field) => asNumber(answers[field.key] ?? '')).length;

  const visit = useVisit(groupId, submitted ? null : {run_id: initial.id, number: 1, revision: initial.version},
    counter, viewMode === 'wizard' ? currentStep.key : '');

  function emit(events: ProgressEvent[]) {
    if (counter) reportProgress(counter, events, exerciseTag);
  }

  function showError(error: unknown, fallback: string) {
    setFailure(true);
    setMessage(error instanceof Error ? error.message : fallback);
    if (error instanceof ApiError) {
      if (Object.keys(error.fields).length) setErrors(error.fields);
      if (error.status === 409) setConflict(true);
    }
  }

  function reject(key: string) {
    visit.record('reject');
    setErrors((current) => ({ ...current, [key]: numberHelp }));
    const eventId = window.crypto?.randomUUID?.();
    if (eventId) {
      api<{ events: ProgressEvent[] }>(`${path}/rejections`, 'POST', { event_id: eventId, field_key: key })
        .then((result) => emit(result.events))
        .catch(() => undefined);
    }
  }

  function change(key: string, raw: string) {
    const value = raw.trim();
    if (value.length > 32 || !partialNumber.test(value)) {
      reject(key);
      return;
    }
    visit.record('edit');
    setAnswers((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: '' }));
  }

  function enqueue(task: () => Promise<void>) {
    const pending = queue.current.then(task);
    queue.current = pending.catch(() => undefined);
    return pending;
  }

  function save(key: string, value: string) {
    if (submitted || conflict || (value !== '' && !asNumber(value))) return;
    void enqueue(async () => {
      if ((saved.current[key] ?? '') === value) return;
      setSaving(true);
      try {
        const result = await api<DraftResult>(`${path}/draft`, 'PATCH', {
          revision: revision.current,
          answers: { [key]: value },
        });
        revision.current = result.revision;
        saved.current = result.answers;
        emit(result.events);
        setFailure(false);
        setMessage('Черновик сохранён.');
      } catch (error) {
        showError(error, 'Черновик пока не сохранён. Проверьте соединение.');
      } finally {
        setSaving(false);
      }
    });
  }

  function saveDiagram(next: VectorDiagramData) {
    setDiagram(next);
    setErrors((current) => ({ ...current, diagram: '' }));
    if (submitted || conflict) return;
    const serialized = JSON.stringify(next);
    void enqueue(async () => {
      if (savedDiagram.current === serialized) return;
      setSaving(true);
      try {
        const result = await api<DraftResult>(`${path}/draft`, 'PATCH', {
          revision: revision.current,
          answers: {},
          diagram: next,
        });
        revision.current = result.revision;
        saved.current = result.answers;
        savedDiagram.current = JSON.stringify(result.diagram ?? next);
        emit(result.events);
        setFailure(false);
        setMessage('Черновик сохранён.');
      } catch (error) {
        showError(error, 'Черновик пока не сохранён. Проверьте соединение.');
      } finally {
        setSaving(false);
      }
    });
  }

  async function reload() {
    try {
      await queue.current;
      const result = await api<Run>(path);
      revision.current = result.revision;
      saved.current = result.answers;
      savedDiagram.current = JSON.stringify(result.diagram ?? null);
      setAnswers(result.answers);
      setDiagram(result.diagram ?? null);
      setDiagramRev((r) => r + 1);
      setSubmitted(result.submitted_at);
      setErrors({});
      setConflict(false);
      setFailure(false);
      setMessage('Открыт сохранённый черновик.');
    } catch (error) {
      showError(error, 'Не удалось открыть черновик.');
    }
  }

  // Переход к следующему шагу мастера
  function nextStep() {
    // Сохраняем текущие поля шага
    currentStep.rows.forEach((r) =>
      r.fields.forEach((f) => {
        const val = answers[f.key] ?? '';
        if (asNumber(val)) save(f.key, val);
      })
    );

    // The server reports step completion once, with the draft transaction.
    if (activeStepIndex < steps.length - 1) {
      setActiveStepIndex(activeStepIndex + 1);
    }
  }

  function prevStep() {
    if (activeStepIndex > 0) {
      setActiveStepIndex(activeStepIndex - 1);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (conflict || submitting || submitted) return;
    visit.record('submit');
    const hasDiagramStep = steps.some((s) => s.key === 'diagram');
    const missing: Answers = {};
    for (const field of fields) {
      const value = answers[field.key] ?? '';
      if (!asNumber(value)) missing[field.key] = value ? numberHelp : 'Заполните поле.';
    }
    if (hasDiagramStep && (!diagram || diagram.vectors.length === 0)) {
      missing.diagram = 'Постройте векторную диаграмму перед сдачей.';
    }
    if (Object.keys(missing).length) {
      visit.record('reject');
      setErrors(missing);
      setFailure(true);
      setMessage(missing.diagram && Object.keys(missing).length === 1
        ? missing.diagram
        : 'Заполните все обязательные поля и диаграмму перед сдачей.');
      // Находим первый шаг с ошибкой и переключаемся на него
      for (let i = 0; i < steps.length; i++) {
        const stepHasError =
          (steps[i].key === 'diagram' && Boolean(missing.diagram)) ||
          steps[i].rows.some((r) => r.fields.some((f) => missing[f.key]));
        if (stepHasError) {
          setActiveStepIndex(i);
          break;
        }
      }
      return;
    }

    setSubmitting(true);
    try {
      await enqueue(async () => {
        const result = await api<SubmitResult>(`${path}/submit`, 'POST', {
          revision: revision.current,
          answers,
          ...(hasDiagramStep ? { diagram } : {}),
        });
        visit.record('accepted');
        setSubmitted(result.submitted_at);
        setAnswers(result.answers);
        if (result.diagram !== undefined) {
          setDiagram(result.diagram ?? null);
          savedDiagram.current = JSON.stringify(result.diagram ?? null);
        }
        emit(result.events);
        setErrors({});
        setFailure(false);
        setMessage('Работа успешно сдана и передана преподавателю.');
      });
    } catch (error) {
      visit.record('failed');
      showError(error, 'Не удалось сдать работу. Попробуйте ещё раз.');
    } finally {
      setSubmitting(false);
    }
  }

  const progressPercent = Math.round((filled / (fields.length || 1)) * 100);

  return (
    <div className="stack ym-hide-content ym-disable-keys">
      {/* Исходные данные варианта */}
      <VariantCard variant={initial.variant} topology={initial.schema.topology} />
      {initial.variant.parameters.report_pdf && <div className="button-row">
        <a className="button secondary" href={`/api/student/runs/${initial.id}/report.pdf`} target="_blank" rel="noreferrer">
          <FileText size={16}/> Открыть PDF · Вариант {initial.variant.number}
        </a>
      </div>}

      {/* Верхняя панель управления и переключения режима */}
      <section className="card">
        <div className="card-heading">
          <div>
            <h2>Лист расчёта</h2>
            <p className="muted small" style={{ marginTop: '0.2rem' }}>
              Заполнено {filled} из {fields.length} полей ({progressPercent} %). В числах точку и запятую можно вводить как угодно, черновик сохраняется сам.
            </p>
          </div>

          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            <button
              type="button"
              className={`filter-chip ${viewMode === 'wizard' ? 'active' : ''}`}
              onClick={() => { if (viewMode !== 'wizard') visit.record('mode'); setViewMode('wizard'); }}
            >
              По шагам
            </button>
            <button
              type="button"
              className={`filter-chip ${viewMode === 'all' ? 'active' : ''}`}
              onClick={() => { if (viewMode !== 'all') visit.record('mode'); setViewMode('all'); }}
            >
              Полная форма
            </button>
          </div>
        </div>

        {/* Шкала общего прогресса */}
        <div style={{ marginTop: '1rem' }}>
          <progress
            value={filled}
            max={fields.length || 1}
            aria-label="Заполнено полей"
            style={{ width: '100%', height: '0.55rem', accentColor: '#1d4ed8' }}
          />
        </div>
      </section>

      {submitted && (
        <div className="notice success" role="status">
          Работа сдана. <Link to="/student/profile" state={{run:initial.id}}>Открыть сверку по шагам →</Link>
        </div>
      )}

      {/* 1. РЕЖИМ ПОШАГОВОГО МАСТЕРА (WIZARD) */}
      {viewMode === 'wizard' ? (
        <form onSubmit={submit} noValidate>
          <div className="wizard-card">
            {/* Навигатор шагов (Step Tracker) */}
            <div className="step-tracker">
              {steps.map((step, idx) => {
                const stepFields = step.rows.flatMap((r) => r.fields);
                const isStepFilled = step.key === 'diagram'
                  ? Boolean(diagram && diagram.vectors.length > 0)
                  : stepFields.every((f) => asNumber(answers[f.key] ?? ''));
                const isActive = idx === activeStepIndex;

                return (
                  <button
                    key={step.key}
                    type="button"
                    className={`step-indicator-pill ${isActive ? 'active' : isStepFilled ? 'completed' : ''}`}
                    onClick={() => setActiveStepIndex(idx)}
                  >
                    <span>Шаг {step.number}</span>
                    <span>{step.title}</span>
                    {isStepFilled && !isActive && <span style={{ fontSize: '0.75rem' }}>✓</span>}
                  </button>
                );
              })}
            </div>

            {/* Активный шаг */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="badge primary">
                  Этап {activeStepIndex + 1} из {steps.length}
                </span>
                <span className="muted small">
                  {currentStep.key === 'diagram'
                    ? `Векторов: ${diagram?.vectors.length ?? 0}`
                    : `${currentStep.rows.flatMap((r) => r.fields).filter((f) => asNumber(answers[f.key] ?? '')).length} / ${currentStep.rows.flatMap((r) => r.fields).length} заполнено`}
                </span>
              </div>
              <h2 style={{ marginTop: '0.5rem', fontSize: '1.4rem' }}>{currentStep.title}</h2>
              <PreparationLink step={currentStep.key} onOpen={() => visit.record('material')}/>
            </div>

            {/* Расчётные формулы текущего шага */}
            {currentStep.method && currentStep.method.length > 0 && (
              <div style={{ background: '#f8fafc', border: '1px solid var(--line)', borderRadius: 'var(--radius-lg)', padding: '1rem 1.25rem' }}>
                <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '0.4rem' }}>
                  Формулы для расчёта текущего шага:
                </div>
                <ul className="formulas">
                  {currentStep.method.map((line: string, i: number) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Поля ввода или интерактивный конструктор диаграмм */}
            {currentStep.key === 'diagram' ? (
              <div className="stack">
                <VectorDiagramBuilder
                  key={`${initial.id}-${docKey ?? exerciseTag}-${diagramRev}`}
                  minimal={docKey === 'p21'}
                  readOnly={Boolean(submitted)}
                  initialDiagram={diagram}
                  onChangeDiagram={saveDiagram}
                  studentAnswers={answers}
                  topology={initial.schema.topology}
                  docKey={docKey}
                  variant={initial.variant}
                  onInteract={() => reportInterface(counter, 'vector', undefined, exerciseTag)}
                />
                {errors.diagram && <small className="field-error">{errors.diagram}</small>}
              </div>
            ) : (
              <div style={{ display: 'grid', gap: '1rem' }}>
                {currentStep.rows.map((row) => (
                  <div key={row.label} className="wizard-field-box">
                    <div className="wizard-field-title"><Notation text={row.label}/></div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: '1rem' }}>
                      {row.fields.map((field) => (
                        <div key={field.key} style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                          <label htmlFor={`wizard-answer-${field.key}`} style={{ fontSize: '0.86rem', fontWeight: 650, color: '#334155' }}>
                            {field.label}
                          </label>
                          <div className="wizard-field-input-row">
                            <input
                              type="text"
                              id={`wizard-answer-${field.key}`}
                              className="wizard-field-input"
                              inputMode="decimal"
                              autoComplete="off"
                              spellCheck={false}
                              placeholder="0.00"
                              aria-invalid={Boolean(errors[field.key])}
                              value={answers[field.key] ?? ''}
                              readOnly={Boolean(submitted)}
                              disabled={submitting}
                              onChange={(event) => change(field.key, event.target.value)}
                              onBlur={(event) => save(field.key, event.currentTarget.value)}
                              onPaste={(event) => {
                                if (!submitted && !asNumber(event.clipboardData.getData('text').trim())) {
                                  event.preventDefault();
                                  reject(field.key);
                                }
                              }}
                            />
                            {field.unit && <span className="wizard-unit-badge">{field.unit}</span>}
                          </div>
                          {errors[field.key] && (
                            <small className="field-error">{errors[field.key]}</small>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Навигация шагов и сохранение */}
            <div className="wizard-nav-bar">
              <div style={{ display: 'flex', gap: '0.6rem' }}>
                <button
                  type="button"
                  className="button secondary sm"
                  onClick={prevStep}
                  disabled={activeStepIndex === 0}
                >
                  ← Предыдущий шаг
                </button>
                {activeStepIndex < steps.length - 1 && (
                  <button type="button" className="button primary sm" onClick={nextStep}>
                    Следующий шаг →
                  </button>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                <span className={`small ${failure ? 'field-error' : 'muted'}`}>
                  {saving ? 'Сохранение черновика…' : message}
                </span>

                {!submitted && (
                  <>
                    {conflict ? (
                      <button type="button" className="button secondary sm" onClick={reload}>
                        Открыть сохранённое
                      </button>
                    ) : (
                      <button type="submit" className="button primary sm" disabled={submitting}>
                        {submitting ? 'Отправляем…' : 'Сдать работу на проверку'}
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        </form>
      ) : (
        /* 2. РЕЖИМ ПОЛНОЙ ФОРМЫ */
        <form onSubmit={submit} noValidate>
          <div className="stack">
            {steps.map((step) => (
              <section className="card" key={step.key} id={step.key === 'diagram' ? 'diagram' : undefined}>
                <div className="card-heading">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                    <span className="badge primary">Шаг {step.number}</span>
                    <h2>{step.title}</h2>
                  </div>
                  <PreparationLink step={step.key} onOpen={() => visit.record('material')}/>
                </div>

                {step.method && step.method.length > 0 && (
                  <ul className="formulas" style={{ marginTop: '0.5rem' }}>
                    {step.method.map((line: string, i: number) => (
                      <li key={i}>{line}</li>
                    ))}
                  </ul>
                )}

                {step.key === 'diagram' ? (
                  <div className="stack" style={{ marginTop: '1rem' }}>
                    <VectorDiagramBuilder
                      key={`${initial.id}-${docKey ?? exerciseTag}-${diagramRev}`}
                      compact
                      minimal={docKey === 'p21'}
                      readOnly={Boolean(submitted)}
                      initialDiagram={diagram}
                      onChangeDiagram={saveDiagram}
                      studentAnswers={answers}
                      topology={initial.schema.topology}
                      docKey={docKey}
                      variant={initial.variant}
                      onInteract={() => reportInterface(counter, 'vector', undefined, exerciseTag)}
                    />
                    {errors.diagram && <small className="field-error">{errors.diagram}</small>}
                  </div>
                ) : (
                  <div style={{ marginTop: '1rem', display: 'grid', gap: '1rem' }}>
                    {step.rows.map((row) => (
                    <fieldset key={row.label} style={{ border: '1px solid var(--line)', borderRadius: 'var(--radius-lg)', padding: '1rem 1.25rem', background: '#ffffff' }}>
                      <legend style={{ fontWeight: 700, padding: '0 0.5rem', color: '#1e293b' }}><Notation text={row.label}/></legend>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', marginTop: '0.5rem' }}>
                        {row.fields.map((field) => (
                          <div key={field.key} style={{ flex: '1 1 180px', minWidth: '150px' }}>
                            <label htmlFor={`answer-${field.key}`} style={{ fontSize: '0.84rem', fontWeight: 650, color: 'var(--text-secondary)' }}>
                              {field.label} {field.unit && <span className="muted">· {field.unit}</span>}
                            </label>
                            <input
                              type="text"
                              id={`answer-${field.key}`}
                              onFocus={() => visit.focus(step.key)}
                              inputMode="decimal"
                              autoComplete="off"
                              spellCheck={false}
                              aria-invalid={Boolean(errors[field.key])}
                              value={answers[field.key] ?? ''}
                              readOnly={Boolean(submitted)}
                              disabled={submitting}
                              onChange={(event) => change(field.key, event.target.value)}
                              onBlur={(event) => save(field.key, event.currentTarget.value)}
                              onPaste={(event) => {
                                if (!submitted && !asNumber(event.clipboardData.getData('text').trim())) {
                                  event.preventDefault();
                                  reject(field.key);
                                }
                              }}
                              style={{ marginTop: '0.25rem' }}
                            />
                            {errors[field.key] && (
                              <small className="field-error">{errors[field.key]}</small>
                            )}
                          </div>
                        ))}
                      </div>
                    </fieldset>
                  ))}
                  </div>
                )}
              </section>
            ))}

            {!submitted && (
              <div className="submit-bar">
                <div>
                  <strong>{filled} / {fields.length} полей</strong>
                  <span role="status" className={`small ${failure ? 'field-error' : 'muted'}`} style={{ display: 'block', marginTop: '0.2rem' }}>
                    {saving ? 'Сохраняем черновик…' : message}
                  </span>
                </div>
                {conflict ? (
                  <button type="button" className="button secondary" onClick={reload}>
                    Открыть сохранённое
                  </button>
                ) : (
                  <button type="submit" className="button primary" disabled={submitting}>
                    {submitting ? 'Отправляем…' : 'Сдать работу на проверку'}
                  </button>
                )}
              </div>
            )}
          </div>
        </form>
      )}
    </div>
  );
}

// ==================== ПРАКТИКИ (1–5) И ЛАБОРАТОРНЫЕ (1–4) СТУДЕНТА ====================
export function StudentWorkHub({
  kind,
  assignments,
  data,
  group,
  practices,
  counter,
  onStart,
}: {
  kind: 'practice' | 'lab';
  group: Group;
  data: Home;
  onStart: (assignmentId: string, runId: string) => void;
  assignments: Assignment[];
  practices: Practice[];
  counter: number | null;
}) {
  const { docKey } = useParams();
  const location = useLocation();
  const isLab = kind === 'lab';
  const baseRoute = isLab ? '/student/labs' : '/student/practices';

  const items = practices
    .filter(p => p.document?.kind === kind)
    .map((p, idx) => ({
      p,
      doc: p.document!,
      ord: docOrdinalLabel(kind, p.document!.key, idx),
      assignment: assignments.find(a => a.practice_id === p.id),
    }));

  const [newRun, setNewRun] = useState<Run>();
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [opening, setOpening] = useState(false);
  const [pdfOpen, setPdfOpen] = useState(false);
  const [testOpen, setTestOpen] = useState(location.hash === '#test');

  const selectedEntry = docKey ? items.find(i => i.doc.key === docKey) : undefined;
  const { data: study } = useResource<Study>('/study/' + group.id);
  const requested = useResource<Run>(activeRunId && activeRunId !== newRun?.id ? `/student/runs/${activeRunId}` : null);
  const activeRun = newRun?.id === activeRunId ? newRun : requested.data;

  useEffect(() => {
    setError('');
    setPdfOpen(false);
    setTestOpen(location.hash === '#test');
    if (selectedEntry?.assignment?.run_id) {
      setActiveRunId(selectedEntry.assignment.run_id);
    } else {
      setActiveRunId(null);
      setNewRun(undefined);
    }
    const state = location.state as { openExercise?: boolean } | null;
    if (state?.openExercise) {
      document.getElementById('calc')?.scrollIntoView({ behavior: 'smooth' });
    } else if (location.hash) {
      const id = decodeURIComponent(location.hash.slice(1));
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docKey]);

  async function openAssignment(assignment: Assignment) {
    if (assignment.run_id) {
      setActiveRunId(assignment.run_id);
      document.getElementById('calc')?.scrollIntoView({ behavior: 'smooth' });
      return;
    }
    setOpening(true);
    setError('');
    try {
      const run = await api<Run>(`/student/assignments/${assignment.id}/start`, 'POST');
      onStart(assignment.id, run.id);
      setNewRun(run);
      setActiveRunId(run.id);
      document.getElementById('calc')?.scrollIntoView({ behavior: 'smooth' });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Не удалось открыть работу.');
    } finally {
      setOpening(false);
    }
  }

  // 1. Обзорный список: Практика 1..5 или Лабораторная 1..4
  if (!docKey) {
    return <>
      <Heading title={isLab ? 'Лабораторные работы' : 'Практические занятия'} action={<div className="button-row">
        <Link className="button secondary sm" to="/student/lectures">Лекции</Link>
        <Link className="button secondary sm" to={isLab ? '/student/practices' : '/student/labs'}>
          {isLab ? 'Практики' : 'Лабораторные'}
        </Link>
        <Link className="button secondary sm" to="/student/profile">Мои результаты →</Link>
      </div>}>
        {isLab
          ? `${items.length} лабораторные работы · внутри каждой методичка, тест допуска, виртуальный стенд и отчёт`
          : `${items.length} практических занятий · внутри каждого методичка, единый тест и расчётный вариант`}
      </Heading>

      <section className="card guide-banner" style={{ marginBottom: '1rem' }}>
        <div>
          <strong>{isLab ? 'Внутри каждой лабораторной — одна прокручиваемая страница:' : 'Внутри каждой практики — одна прокручиваемая страница:'}</strong>
          <p className="muted small" style={{ margin: '.25rem 0 0' }}>
            {isLab
              ? 'Виртуальный стенд схемы · расчётный отчёт (и чертёжник, где требуется) · методичка · тест допуска.'
              : 'Индивидуальный расчёт (и чертёжник диаграмм, где требуется по условию) · методичка с формулами · тест.'}
          </p>
        </div>
      </section>

      <div className="doc-card-grid">
        {items.map(({ p, doc, ord, assignment }) => {
          const pdf = p.materials[0];
          return <section className="card doc-card" key={p.id}>
            <div className="card-heading" style={{ marginBottom: '.4rem' }}>
              <span className={`badge ${isLab ? 'lab' : 'practice'}`}>{ord} · {doc.code} · {doc.pages} стр.</span>
              {assignment && <span className={`status ${assignment.run_id ? 'progress' : ''}`}>
                {assignment.run_id ? 'Расчёт начат / сдан' : 'Расчёт не начат'}
              </span>}
            </div>
            <h2 style={{ fontSize: '1.08rem', margin: '.2rem 0 .75rem' }}>{ord}. {cleanDocTitle(p.title)}</h2>
            <div className="button-row" style={{ marginTop: 'auto' }}>
              <Link className="button primary sm" to={`${baseRoute}/${doc.key}`}>
                {openDocLabel(kind, ord)} →
              </Link>
              {pdf?.href && <a className="button subtle sm" href={pdf.href} target="_blank" rel="noreferrer">
                <FileText size={14}/> PDF ↗
              </a>}
            </div>
          </section>;
        })}
      </div>

      {!items.length && <p className="notice">В этом разделе пока нет работ.</p>}
    </>;
  }

  // 2. Единое рабочее пространство одной Практики K или Лабораторной K
  if (!selectedEntry) {
    return <p className="notice">Работа не найдена. <Link to={baseRoute}>Вернуться к списку</Link></p>;
  }
  const { p, doc, ord, assignment } = selectedEntry;
  const pdf = p.materials[0];
  const labMode = labModesByDocKey[doc.key];
  const vectorTopo = vectorTopologyByDocKey[doc.key];
  const qItems = study ? chunksForDoc(study, doc.key) : [];
  const qSolved = qItems.filter(c => Boolean(c.stats?.latest_correct)).length;
  const nextEntry = items[items.indexOf(selectedEntry) + 1];
  const isPilotP21 = doc.key === 'p21';
  const hashMatchesChunk = Boolean(location.hash && qItems.some(c => '#' + encodeURIComponent(c.slug) === location.hash || '#' + c.slug === location.hash));

  return <div className="stack">
    <nav className="breadcrumbs" aria-label="Навигация">
      <Link to={baseRoute}><ArrowLeft size={16}/> {isLab ? 'Лабораторные' : 'Практики'}</Link>
      <ChevronRight size={14}/><span>{ord} · {cleanDocTitle(p.title)}</span>
    </nav>

    <Heading title={`${ord}. ${cleanDocTitle(p.title)}`} action={<div className="button-row">
      {pdf?.href && <a className="button secondary sm" href={pdf.href} target="_blank" rel="noreferrer">
        <FileText size={15}/> PDF ({doc.code}) ↗
      </a>}
      {assignment && !activeRunId && <button type="button" className="button primary sm" disabled={opening} onClick={() => openAssignment(assignment)}>
        {opening ? 'Запуск…' : 'Получить вариант и начать →'}
      </button>}
    </div>}/>

    {error && <div className="notice error" role="alert">{error}</div>}

    <details id="pdf" className="card compact" open={pdfOpen} onToggle={e => setPdfOpen(e.currentTarget.open)}>
      <summary>
        Методичка к {ord} ({doc.code} · {doc.pages} стр.)
      </summary>
      <div className="stack" style={{ marginTop: '.85rem' }}>
        <div className="card-heading" style={{ marginBottom: 0 }}>
          <span className="muted small">Учебное пособие и примеры решения</span>
          {pdf?.href ? (
            <a className="button secondary sm" href={pdf.href} target="_blank" rel="noreferrer"><FileText size={14}/> Открыть PDF в новой вкладке ↗</a>
          ) : <span className="restricted">Разбор с решением у преподавателя</span>}
        </div>
        {!pdf?.href && <p className="muted small" style={{ margin: 0 }}>
          Файл с подробным примером решения по {doc.code} открыт только преподавателю; формулы и расчётное задание приведены ниже на странице.
        </p>}
        {pdfOpen && pdf?.href && <iframe className="pdf-frame" src={pdf.href} title={p.title}/>}
      </div>
    </details>

    {isLab && labMode && <section id="bench" className="stack"><EmbeddedBench mode={labMode}/></section>}

    {assignment && (
      <section id="calc" className="stack">
        {activeRunId ? (
          activeRun ? (
            <div className="stack">
              <Exercise initial={activeRun} counter={counter} key={activeRun.id} groupId={group.id} docKey={doc.key}/>
              {isLab && <RunFilesCard runId={activeRun.id}/>}
            </div>
          ) : <Loading error={requested.error}/>
        ) : (
          <div className="card stack">
            <div className="card-heading" style={{ marginBottom: 0 }}>
              <div>
                <h2>{isLab ? `Отчёт и расчёт · ${ord}` : `Индивидуальный расчёт · ${ord}`}</h2>
                <p className="muted small" style={{ marginTop: '.2rem' }}>
                  Нажмите кнопку справа, чтобы получить свой индивидуальный вариант и заполнить расчётную таблицу.
                </p>
              </div>
              <button type="button" className="button primary" disabled={opening} onClick={() => openAssignment(assignment)}>
                {opening ? 'Запуск…' : 'Получить вариант и начать →'}
              </button>
            </div>

            {assignment.preview && (
              <div className="stack">
                {assignment.preview.topology && <TopologyDiagram topo={assignment.preview.topology}/>}
                <TestOutline schema={assignment.preview}/>
              </div>
            )}
          </div>
        )}
      </section>
    )}

    {vectorTopo && !activeRunId && !isPilotP21 && (
      <section id="diagram" className="card stack">
        <div className="card-heading" style={{ marginBottom: 0 }}>
          <div>
            <h2>Поле для построения векторной диаграммы · {ord}</h2>
            <p className="muted small" style={{ marginTop: '.2rem' }}>
              Запустите расчётный вариант выше, чтобы диаграмма автоматически подстроилась под ваш вариант, или тренируйтесь на типовой задаче.
            </p>
          </div>
        </div>
        <VectorDiagramBuilder
          key={`preview-${doc.key}`}
          compact
          topology={vectorTopo}
          docKey={doc.key}
          onInteract={() => reportInterface(counter, 'vector', undefined, vectorTopo)}
        />
      </section>
    )}

    <section id="theory" className="stack">

      {study && (qItems.length > 0 || p.sections.length > 0) && (
        <details className="card compact" open={hashMatchesChunk}>
          <summary>
            Опорный конспект и формулы · {ord}
            {qItems.length > 0 && <small className="muted" style={{ marginLeft: '.5rem' }}>({qItems.length} пунктов)</small>}
          </summary>
          <div style={{ marginTop: '.85rem' }}>
            <DocumentTheorySection embedded docKey={doc.key} docLabel={ord} docHref={pdf?.href}
              items={qItems} fallbackSections={p.sections}/>
          </div>
        </details>
      )}
    </section>

    {qItems.length > 0 && (
      <details id="test" className="card compact" open={testOpen} onToggle={e => setTestOpen(e.currentTarget.open)}>
        <summary>
          {isLab ? 'Тест допуска' : 'Единый тест'} · {ord}
          <small className="muted" style={{ marginLeft: '.5rem' }}>({qSolved}/{qItems.length})</small>
        </summary>
        <div style={{ marginTop: '.85rem' }}>
          {testOpen && (study ? <UnifiedTestSection embedded title={`${isLab ? 'Тест допуска' : 'Единый тест'} · ${ord}`} items={qItems}
            path={'/study/' + group.id} group={group} teacher={false} counter={counter} totalStudents={study.total}
            defaultMode="all"
            nextDocUrl={nextEntry ? `${baseRoute}/${nextEntry.doc.key}` : undefined}
            nextDocLabel={nextEntry ? `Перейти к ${nextEntry.ord}` : undefined}/>
            : <Loading/>)}
        </div>
      </details>
    )}
  </div>;
}
