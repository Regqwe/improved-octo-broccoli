import { useId } from 'react';
import { Notation, VariantCard } from './components';
import { VectorDiagramBuilder } from './vector_builder';
import type { Answers, FieldEvaluation, Step, Variant, VectorDiagramData } from './types';

export const VECTOR_TOPOLOGIES = new Set([
  'series_rlc',
  'harmonic_sheet',
  'star_neutral',
  'delta_load',
  'parallel_rlc_bridge',
  'harmonic_signal',
  'lab8_resonance',
]);

export function formatExpected(value: number) {
  if (!Number.isFinite(value)) return '—';
  if (Math.abs(value) < 1e-9) return '0';
  if (Math.abs(value) < 0.1) return value.toLocaleString('ru-RU', { maximumSignificantDigits: 4 });
  return value.toLocaleString('ru-RU', { maximumFractionDigits: 3 });
}

export function isWithinTolerance(topology: string | undefined, actual: number, reference: number) {
  const tol = topology === 'star_neutral'
    ? Math.max(0.05, 0.01 * Math.abs(reference))
    : Math.max(0.005, 0.015 * Math.abs(reference));
  return Math.abs(actual - reference) <= tol + 1e-10;
}

type SheetSchema = { topology?: string; intro: string; steps: Step[] };

export function TeacherCalcSheet({
  schema,
  variant,
  answers,
  evaluation,
  diagram,
  docKey,
  runKey,
  interactive = false,
  onChangeAnswer,
}: {
  schema: SheetSchema;
  variant: Variant;
  answers: Answers;
  evaluation?: Record<string, FieldEvaluation>;
  diagram?: VectorDiagramData | null;
  docKey?: string;
  runKey?: string;
  interactive?: boolean;
  onChangeAnswer?: (fieldKey: string, value: string) => void;
}) {
  const baseId = useId();
  const topology = schema.topology || 'star_neutral';
  const filtered = schema.steps.filter((s) => s.rows.length > 0 || s.key === 'diagram');
  const steps: Step[] = VECTOR_TOPOLOGIES.has(topology) && !filtered.some((s) => s.key === 'diagram')
    ? [
        ...filtered,
        {
          number: filtered.length + 1,
          key: 'diagram',
          title: 'Векторная диаграмма',
          method: ['Постройте векторную диаграмму по параметрам варианта и проверьте её по законам Кирхгофа.'],
          rows: [],
        },
      ]
    : filtered;

  return (
    <div className="stack">
      <VariantCard variant={variant} topology={schema.topology} />

      {steps.map((step) => {
        const stepFields = step.rows.flatMap((r) => r.fields);
        const stepCorrect = evaluation
          ? stepFields.filter((f) => Boolean(evaluation[f.key]?.correct)).length
          : 0;
        const allStepCorrect = stepFields.length > 0 && stepCorrect === stepFields.length;

        return (
          <section className="card" key={step.key}>
            <div className="card-heading">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                <span className="badge primary">Шаг {step.number}</span>
                <h2>{step.title}</h2>
              </div>
              {!interactive && stepFields.length > 0 && evaluation && (
                <details className="teacher-step-count"><summary>Дополнительно</summary><span className={`badge ${allStepCorrect ? 'success' : 'subtle'}`}>
                  Верно {stepCorrect} / {stepFields.length}
                </span></details>
              )}
            </div>

            {step.key === 'diagram' ? (
              <div className="stack" style={{ marginTop: '1rem' }}>
                {interactive ? (
                  <VectorDiagramBuilder
                    key={runKey ?? `preview-${docKey ?? topology}-${variant.number}`}
                    compact
                    minimal={schema.topology === 'harmonic_signal' || docKey === 'p21'}
                    topology={schema.topology}
                    docKey={docKey}
                    variant={variant}
                    studentAnswers={answers}
                  />
                ) : diagram && diagram.vectors.length > 0 ? (
                  <VectorDiagramBuilder
                    key={runKey ?? `run-${variant.number}`}
                    compact
                    minimal={schema.topology === 'harmonic_signal' || docKey === 'p21'}
                    readOnly
                    topology={schema.topology}
                    docKey={docKey}
                    variant={variant}
                    initialDiagram={diagram}
                    studentAnswers={answers}
                  />
                ) : (
                  <p className="muted small" style={{ margin: 0 }}>Векторная диаграмма студентом пока не построена.</p>
                )}
              </div>
            ) : (
              <div style={{ marginTop: '1rem', display: 'grid', gap: '1rem' }}>
                {step.rows.map((row) => (
                  <fieldset key={row.label} className="teacher-step-fieldset">
                    <legend><Notation text={row.label}/></legend>
                    <div className="teacher-field-grid">
                      {row.fields.map((field) => {
                        const raw = answers[field.key] ?? '';
                        const trimmed = raw.trim();
                        const hasVal = trimmed !== '';
                        const ev = evaluation?.[field.key];
                        let verdict: 'ok' | 'bad' | null = null;
                        if (ev) {
                          if (!interactive) {
                            verdict = ev.correct ? 'ok' : 'bad';
                          } else if (hasVal) {
                            const parsed = Number(trimmed.replace('−', '-').replace(',', '.'));
                            verdict = Number.isFinite(parsed) && isWithinTolerance(schema.topology, parsed, ev.expected)
                              ? 'ok'
                              : 'bad';
                          }
                        }
                        const stateClass = verdict === 'ok' ? 'is-correct' : verdict === 'bad' ? 'is-wrong' : '';
                        const inputId = `${baseId}-${field.key}`;

                        return (
                          <div className={`teacher-field-card ${stateClass}`} key={field.key}>
                            <div className="teacher-answer-head">
                              <label htmlFor={inputId}>
                                {field.label} {field.unit && <span className="muted">· {field.unit}</span>}
                              </label>
                              {verdict && (
                                <span className={`teacher-verdict ${verdict}`}>
                                  {verdict === 'ok' ? '✓ Верно' : '✕ Неверно'}
                                </span>
                              )}
                            </div>

                            <div className="teacher-answer-input-wrap">
                              <input
                                id={inputId}
                                type="text"
                                inputMode="decimal"
                                autoComplete="off"
                                spellCheck={false}
                                readOnly={!interactive}
                                value={raw}
                                placeholder={interactive ? 'Введите ответ…' : 'Не заполнено'}
                                aria-label={field.label}
                                onChange={interactive && onChangeAnswer
                                  ? (e) => onChangeAnswer(field.key, e.target.value)
                                  : undefined}
                              />
                            </div>

                            {ev && (
                              <div className="teacher-field-meta">
                                <div className="teacher-ref-answer">
                                  <span className="muted">Ответ:</span>{' '}
                                  <strong>
                                    {formatExpected(ev.expected)}{field.unit ? ' ' + field.unit : ''}
                                  </strong>
                                </div>
                                {ev.formula && (
                                  <div className="teacher-ref-formula">
                                    <span className="muted">Формула:</span>{' '}
                                    <code><Notation text={ev.formula}/></code>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </fieldset>
                ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
