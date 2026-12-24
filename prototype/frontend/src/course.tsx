import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Heading, Loading, MaterialLink, Sections, useResource } from './components';
import { formatAssignmentLabel } from './study';
import { TeacherCalcSheet, VECTOR_TOPOLOGIES } from './teacher_sheet';
import { RunFilesCard } from './run_files';
import type { AssignmentReport, Group, GroupReport, MemberStatus, Practice, StudentReport } from './types';

export function PracticeMaterials({ practice }: { practice: Practice }) {
  return (
    <section className="card document">
      <div className="card-heading">
        <h2>{practice.title}</h2>
        <span className="badge subtle">Версия {practice.revision}</span>
      </div>
      <p className="muted">{practice.summary}</p>
      <div style={{ display: 'flex', gap: '0.8rem', flexWrap: 'wrap', margin: '0.8rem 0' }}>
        {practice.materials.map((material) => (
          <MaterialLink key={material.href} material={material} />
        ))}
      </div>
      <Sections sections={practice.sections} />
    </section>
  );
}


const statuses: Record<MemberStatus, string> = { not_started: 'Не начато', in_progress: 'В работе', submitted: 'Сдано' };
const events = {
  test_opened: 'Старт теста',
  field_filled: 'Заполнение поля',
  field_changed: 'Изменение поля',
  step_completed: 'Завершение шага',
  input_rejected: 'Отклонение ввода',
  test_submitted: 'Итоговая сдача',
};

const dateTime = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Moscow' });

function ReportBlock({ report, total, groupId }: { report: AssignmentReport; total: number; groupId: string }) {
  const minutes = report.median_seconds === null ? '—' : `${Math.floor(report.median_seconds / 60)} мин ${report.median_seconds % 60} с`;

  return (
    <div className="stack teacher-assignment">
      <section className="card">
        <div className="card-heading">
          <h2>{formatAssignmentLabel(report.title).label}</h2>

        </div>
        <div className="table-scroll">
          <table className="table roster">
            <thead>
              <tr>
                <th>№</th>
                <th>Студент</th>
                <th>Статус</th>
                <th>Вариант</th>
                <th className="metric-extra">Заполнено полей</th>
                <th>Расчёт</th>
              </tr>
            </thead>
            <tbody>
              {report.members.map((member) => (
                <tr key={member.student_id}>
                  <td>{member.number ?? '—'}</td>
                  <th scope="row">
                    <Link to={'/teacher/group/students/' + member.student_id + '?group=' + groupId} title="Все тесты студента">
                      {member.name} →
                    </Link>
                  </th>
                  <td><span className={`status ${member.status}`}>{member.status === 'in_progress' && report.field_count > 0 && member.filled === report.field_count ? 'Черновик заполнен' : statuses[member.status]}</span></td>
                  <td>{member.variant_number ?? '—'}</td>
                  <td className="metric-extra">{member.filled} / {report.field_count}</td>
                  <td>{member.run_id ? <Link to={'/teacher/reports/runs/' + member.run_id + '?group=' + groupId}
                    aria-label={'Ответы и журнал · ' + member.name}>Ответы и журнал</Link> : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <details className="card compact teacher-metrics">
        <summary>Дополнительно · показатели работы</summary>
        <div className="stack">
      <div className="stats">
        <article className="stat"><span>В группе</span><strong>{total}</strong></article>
        <article className="stat"><span>Начали</span><strong>{report.starts}<small> / {total}</small></strong></article>
        <article className="stat"><span>Сдали</span><strong>{report.submissions}<small> / {total}</small></strong></article>
        <article className="stat"><span>Медиана до сдачи</span><strong>{minutes}</strong><small>С учётом перерывов</small></article>
      </div>

      <div className="report-grid">
        <section className="card">
          <h2>Прохождение контрольных шагов</h2>
          <p className="muted small">Число студентов, заполнивших все поля шага хотя бы один раз. Сверка доступна в карточке работы.</p>
          <ul style={{ margin: '1rem 0 0', padding: 0, listStyle: 'none', display: 'grid', gap: '0.75rem' }}>
            {report.steps.map((step) => (
              <li key={step.number} style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '0.3rem 0.75rem', fontSize: '0.88rem' }}>
                <span>{step.number}. {step.title}</span>
                <strong>{step.completed} / {total}</strong>
                <progress
                  value={step.completed}
                  max={total || 1}
                  aria-label={step.title}
                  style={{ gridColumn: '1 / -1', width: '100%', height: '0.5rem', accentColor: 'var(--accent)' }}
                />
              </li>
            ))}
          </ul>
        </section>

        <section className="card">
          <h2>Статистика событий ввода</h2>
          <div style={{ marginTop: '0.75rem' }}>
            {(['field_filled', 'field_changed', 'input_rejected'] as const).map((kind) => (
              <div key={kind} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.65rem 0', borderBottom: '1px solid var(--line)' }}>
                <span className="muted">{events[kind]}</span>
                <strong>{report.event_counts[kind] ?? 0}</strong>
              </div>
            ))}
          </div>
        </section>
      </div>


        </div>
      </details>
    </div>
  );
}

export function TeacherReportsPage({ groups, groupId, setGroupId }: {
  groups: Group[]; groupId: string; setGroupId: (id: string) => void;
}) {
  const [selectedAssignment, setSelectedAssignment] = useState<string>('all');
  const [refresh, setRefresh] = useState(0);
  const { data, error } = useResource<GroupReport>(groupId ? `/teacher/groups/${groupId}` : null, refresh);
  const sortedAssignments = useMemo(() => {
    if (!data) return [];
    return [...data.assignments].sort((a, b) => {
      const ma = formatAssignmentLabel(a.title);
      const mb = formatAssignmentLabel(b.title);
      if (ma.kind !== mb.kind) return ma.kind === 'practice' ? -1 : 1;
      return ma.order - mb.order;
    });
  }, [data]);
  const practiceAssignments = sortedAssignments.filter(a => formatAssignmentLabel(a.title).kind === 'practice');
  const labAssignments = sortedAssignments.filter(a => formatAssignmentLabel(a.title).kind === 'lab');
  const visibleAssignments = selectedAssignment === 'all'
    ? sortedAssignments
    : sortedAssignments.filter((a) => a.id === selectedAssignment);

  return (
    <>
      <Heading
        title="Ведомость сдачи работ"
        action={
          <div style={{ display: 'flex', gap: '0.8rem', alignItems: 'center', flexWrap: 'wrap' }}>
            {groups.length >= 1 && (
              <select
                aria-label="Группа"
                value={groupId}
                onChange={(e) => { setGroupId(e.target.value); setSelectedAssignment('all'); }}
                style={{ width: 'auto', padding: '0.45rem 1rem', borderRadius: 'var(--radius-pill)' }}
              >
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>{g.code}</option>
                ))}
              </select>
            )}
            {sortedAssignments.length > 1 && (
              <select
                aria-label="Работа"
                value={selectedAssignment}
                onChange={(e) => setSelectedAssignment(e.target.value)}
                style={{ width: 'auto', maxWidth: '320px', padding: '0.45rem 1rem', borderRadius: 'var(--radius-pill)' }}
              >
                <option value="all">Все работы ({sortedAssignments.length})</option>
                {practiceAssignments.length > 0 && <optgroup label="Практики">
                  {practiceAssignments.map((a) => (
                    <option key={a.id} value={a.id}>{formatAssignmentLabel(a.title).label}</option>
                  ))}
                </optgroup>}
                {labAssignments.length > 0 && <optgroup label="Лабораторные">
                  {labAssignments.map((a) => (
                    <option key={a.id} value={a.id}>{formatAssignmentLabel(a.title).label}</option>
                  ))}
                </optgroup>}
              </select>
            )}
            <Link className="button secondary sm" to="/teacher/groups">Настройка групп</Link>
            <button className="button secondary sm" onClick={() => setRefresh(refresh + 1)}>
              Обновить
            </button>
          </div>
        }
      >
        Группа {data?.code ?? groups[0]?.code} · Заполнение расчёта и передача преподавателю
      </Heading>

      {!groupId ? (
        <p className="notice">Вам пока не назначена группа.</p>
      ) : !data ? (
        <Loading error={error} />
      ) : !data.assignments.length ? (
        <p className="notice">Группе пока не назначены работы.</p>
      ) : (
        visibleAssignments.map((report) => (
          <ReportBlock key={report.id} report={report} total={data.total_students} groupId={groupId} />
        ))
      )}
    </>
  );
}

function formatDuration(startStr: string, endStr?: string | null) {
  if (!startStr) return '—';
  const start = new Date(startStr).getTime();
  const end = endStr ? new Date(endStr).getTime() : Date.now();
  const sec = Math.max(0, Math.floor((end - start) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m} мин ${s} с`;
}

// ==================== 6. СТРАНИЦА: ДОСЬЕ И СТАТИСТИКА РАБОТЫ СТУДЕНТА ====================
export function TeacherRun({groupId}: {groupId: string}) {
  const { id } = useParams();
  const { data, error } = useResource<StudentReport>(id ? `/teacher/runs/${id}` : null);

  const steps = useMemo(() => {
    if (!data) return [];
    const topology = data.schema.topology || 'star_neutral';
    const rawSteps = data.schema.steps;
    return VECTOR_TOPOLOGIES.has(topology) && !rawSteps.some((s) => s.key === 'diagram')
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
  }, [data]);

  const fields = useMemo(() => {
    return steps.flatMap((s) => s.rows.flatMap((r) => r.fields));
  }, [steps]);

  const filledCount = useMemo(() => {
    if (!data) return 0;
    return fields.filter((f) => data.answers[f.key] !== undefined && data.answers[f.key] !== '').length;
  }, [data, fields]);

  const correctCount = useMemo(() => {
    if (!data) return 0;
    return fields.filter((f) => Boolean(data.evaluation?.[f.key]?.correct)).length;
  }, [data, fields]);

  const percent = Math.round((filledCount / (fields.length || 1)) * 100);

  const rejections = useMemo(() => {
    return data?.events.filter((e) => e.kind === 'input_rejected').length ?? 0;
  }, [data]);

  const changes = useMemo(() => {
    return data?.events.filter((e) => e.kind === 'field_changed').length ?? 0;
  }, [data]);

  const completedSteps = useMemo(() => {
    if (!data) return 0;
    return steps.filter((s) => {
      const stepFields = s.rows.flatMap((r) => r.fields);
      return stepFields.length > 0 && stepFields.every((f) => data.answers[f.key] !== undefined && data.answers[f.key] !== '');
    }).length;
  }, [data, steps]);

  const evalCount = data?.evaluation ? Object.keys(data.evaluation).length : 0;

  return (
    <>
      <div className="button-row" style={{ marginBottom: '1.25rem' }}>
        {data && groupId === data.group_id && (
          <Link className="button secondary sm" to={'/teacher/group/students/' + data.student_id} state={{ run: data.id }}>
            ← К студенту
          </Link>
        )}
        <Link className="button secondary sm" to="/teacher/reports">
          ← К ведомости
        </Link>
      </div>

      {!data ? (
        <Loading error={error} />
      ) : (
        <>
          <Heading title={data.name} action={groupId === data.group_id &&
            <Link className="button secondary sm" to={'/teacher/group/students/' + data.student_id}
              state={{run: data.id}}>Все задания студента →</Link>}>
            {data.title} · Вариант №{data.variant.number}
          </Heading>

          <div className="stack">
            {/* 1. Сводная карточка личной статистики студента */}
            <section className="card">
              <div className="card-heading">
                <div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.6rem', marginBottom: '0.35rem' }}>
                    <span className="badge subject">Студент: {data.name}</span>
                    <span className="badge primary">Вариант {data.variant.number}</span>
                    <span className={`status ${data.submitted_at ? 'submitted' : 'in_progress'}`}>
                      {data.submitted_at ? 'Сдано' : 'В работе (черновик)'}
                    </span>
                  </div>
                  <h2>Проверка работы студента</h2>
                </div>

              </div>

            </section>
            <details className="card compact teacher-metrics">
        <summary>Дополнительно · показатели расчёта</summary>
        <div className="stack">
                <div style={{ textAlign: 'right' }}>
                  <div className="small muted">{data.submitted_at ? 'От выдачи до сдачи' : 'С момента выдачи'}</div>
                  <div className="small muted">С учётом перерывов</div>
                  <strong style={{ fontSize: '1.2rem', color: 'var(--text-main)' }}>
                    {formatDuration(data.started_at, data.submitted_at)}
                  </strong>
                </div>              <div className="stats" style={{ marginTop: '1.25rem' }}>
                <article className="stat">
                  <span>Верно по формулам</span>
                  <strong>
                    {evalCount ? `${correctCount}` : '—'}<small> / {fields.length}</small>
                  </strong>
                </article>
                <article className="stat">
                  <span>Заполнено полей</span>
                  <strong>
                    {filledCount}<small> / {fields.length} ({percent}%)</small>
                  </strong>
                </article>
                <article className="stat">
                  <span>Шагов завершено</span>
                  <strong>
                    {completedSteps}<small> / {steps.filter(step => step.rows.length).length}</small>
                  </strong>
                </article>
                <article className="stat">
                  <span>Правок / Ошибок ввода</span>
                  <strong>
                    {changes}<small> / {rejections}</small>
                  </strong>
                </article>
              </div>

              <div style={{ marginTop: '1.25rem' }}>
                <progress
                  value={filledCount}
                  max={fields.length || 1}
                  style={{ width: '100%', height: '0.6rem', accentColor: '#1d4ed8' }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.75rem', fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                <span>Начало работы: {dateTime.format(new Date(data.started_at))} (МСК)</span>
                <span>
                  {data.submitted_at
                    ? `Сдано: ${dateTime.format(new Date(data.submitted_at))} (МСК)`
                    : `Текущая ревизия черновика: v${data.revision}`}
                </span>
              </div>

        </div>
      </details>

            {/* 2. Исходные параметры и лист расчёта как у студента с формулами и эталонами */}
            <TeacherCalcSheet
              schema={data.schema}
              variant={data.variant}
              answers={data.answers}
              evaluation={data.evaluation}
              diagram={data.diagram}
              runKey={data.id}
            />
            {(data.schema.topology?.startsWith('lab') || /лр|лабораторн/i.test(data.title)) && <RunFilesCard runId={data.id}/>}

            {/* 4. Хронологический журнал событий (свёрнут) */}
            <details className="card compact">
              <summary>Дополнительно · журнал активности</summary>
              <p className="muted small" style={{ marginTop: '0.6rem' }}>
                Фиксация этапов взаимодействия с формой (открытие, ввод значений, исправления, валидация)
              </p>

              <ul style={{ margin: '0.75rem 0 0', padding: 0, listStyle: 'none' }}>
                {data.events.slice(-25).reverse().map((event, index) => (
                  <li
                    key={index}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '0.7rem 0',
                      borderBottom: '1px solid var(--line)',
                    }}
                  >
                    <div>
                      <strong style={{ color: '#0c1e3d' }}>{events[event.kind]}</strong>
                      {event.field_key && (
                        <span className="badge subtle" style={{ marginLeft: '0.5rem', fontSize: '0.72rem' }}>
                          Поле: {event.field_key}
                        </span>
                      )}
                    </div>
                    <time dateTime={event.recorded_at} style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                      {dateTime.format(new Date(event.recorded_at))}
                    </time>
                  </li>
                ))}
              </ul>
            </details>
          </div>
        </>
      )}
    </>
  );
}

// ==================== 7. СТУДЕНЧЕСКИЙ ВИД ГРУППЫ ====================
export function StudentGroup({ groups }: { groups: Group[] }) {
  return (
    <>
      <Heading title="Моя учебная группа">
        Информация об учебном потоке, преподавателях и назначенных работах
      </Heading>
      {!groups.length && <p className="notice">Вы пока не добавлены в группу.</p>}
      {groups.map((group) => (
        <section className="card student-group" key={group.id}>
          <div className="card-heading">
            <h2>Группа {group.code}</h2>
            <span className="badge">Семестровый курс</span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem', margin: '1.25rem 0' }}>
            <div style={{ background: 'rgba(255, 255, 255, 0.8)', padding: '1rem', borderRadius: 'var(--radius-lg)', border: '1px solid var(--line)' }}>
              <div className="muted small">Преподаватель</div>
              <div style={{ fontSize: '1.05rem', fontWeight: 700, marginTop: '0.2rem' }}>
                {group.teachers?.join(', ') || 'Кафедра ТОЭ'}
              </div>
            </div>
            <div style={{ background: 'rgba(255, 255, 255, 0.8)', padding: '1rem', borderRadius: 'var(--radius-lg)', border: '1px solid var(--line)' }}>
              <div className="muted small">Номер в списке (вариант)</div>
              <div style={{ fontSize: '1.05rem', fontWeight: 700, marginTop: '0.2rem' }}>
                № {group.number ?? '—'}
              </div>
            </div>
            <div style={{ background: 'rgba(255, 255, 255, 0.8)', padding: '1rem', borderRadius: 'var(--radius-lg)', border: '1px solid var(--line)' }}>
              <div className="muted small">Назначено работ</div>
              <div style={{ fontSize: '1.05rem', fontWeight: 700, marginTop: '0.2rem' }}>
                {group.assignments?.length ?? 0}
              </div>
            </div>
          </div>

          <div className="button-row">
            <Link className="button primary" to="/student/practices">Практики (ПЗ) →</Link>
            <Link className="button secondary" to="/student/labs">Лабораторные (ЛР) →</Link>
          </div>
        </section>
      ))}
    </>
  );
}
