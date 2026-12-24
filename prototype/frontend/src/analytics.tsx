import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, ChevronDown, Download, RefreshCw, RotateCcw, Save, Search, Settings, Trash2 } from 'lucide-react';
import { api } from './api';
import { Heading, Loading, Notation, useResource } from './components';
import { formatAssignmentLabel } from './study';
import { TeacherCalcSheet } from './teacher_sheet';
import { DataLensEmbedCard } from './datalens_embed';
import { RunFilesCard } from './run_files';
import type { Group, LevelProgress, Profile, StudentReport, StudentReview } from './types';

type Student = { id: string; name: string; number: number | null; student_key: string };
type Member = Student & {
  study: number; answered: number; correct: number; practice: number; submitted: number;
  pending: number; last_at: string | null; median_ms: Count; measured: number;
  group_id?: string; group_code?: string;
};
type Count = number | null;
type Attempt = {
  number: number; variant: number; status: 'submitted' | 'in_progress';
  started_at: string | null; submitted_at: string | null; last_seen_at: string | null; saved_at: string | null;
  filled: number; checked: Count; passed: Count; hinted: Count; corrected: number; repeated_error: number;
  first_error: string | null; quality_pct: Count; latest_submitted: number; rule: string | null;
  coverage: 'missing' | 'partial' | 'overlap' | 'unfinished' | 'complete';
  calendar_ms: Count; active_ms: Count; observed_active_ms: Count; inactive_ms: Count; hidden_ms: Count; visible_ms: Count;
  first_input_ms: Count; first_input_visit: Count; submit_ms: Count; submit_visit: Count; units_per_min: Count; visits: Count; edits: Count;
  switches: Count; rejections: Count; submit_clicks: Count; materials: Count; hint_views: Count;
  fills: Count; changes: Count; completed_steps: Count; rejected_inputs: Count;
  attempt_id?: string | null; answer?: string | null; question_prompt?: string | null;
  question_unit?: string; question_choices?: string[]; expected_answer?: string | null; solution?: string | null;
};
type Step = {
  step_key: string; step_number: number; step_title: string; filled: number; total: number; passed: Count;
  changes: number; rejected_inputs: number; active_ms: Count; coverage: Attempt['coverage']; error_labels: string | null; completed_at: string | null;
};
type Work = {
  kind: 'study' | 'practice'; test_key: string; title: string; revision: number; current_version: number;
  level: string | null; total: number; assigned_at: string | null; assignment_id: string | null; run_id: string | null;
  attempts: Attempt[]; steps: Step[];
};
type Results = { student: Student; items: Work[]; levels?: LevelProgress[]; reviews?: StudentReview[] };
const coverage = {
  missing: 'Нет замеров', partial: 'Неполная запись', overlap: 'Пересечение сеансов',
  unfinished: 'Попытка не завершена', complete: 'Замер завершён',
};
const date = new Intl.DateTimeFormat('ru-RU', { timeZone:'Europe/Moscow', year:'2-digit', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit' });
const stamp = (t: string | null) => t ? date.format(new Date(t)) : '—';
const rate = (n: number, d: number) => d ? Math.round(100*n/d) + '%' : '—';
const fraction = (n: number, d: number) => d ? n + ' из ' + d : '—';
const normalize = (text: string) => text.trim().toLowerCase().replaceAll('ё','е');
const last = (w: Work) => w.attempts.at(-1);
const graded = (w: Work) => w.attempts.find(a => a.latest_submitted);
const practice = (w: Work) => w.kind === 'practice';
const problem = (w: Work) => {
  const a = graded(w);
  return a?.checked != null && a.passed !== a.checked;
};
const latestAt = (w: Work) => {
  const a = last(w);
  return Math.max(...[a?.submitted_at, a?.last_seen_at, a?.started_at, a?.saved_at].map(t => t ? Date.parse(t) : 0));
};
function duration(ms: Count) {
  if (ms === null) return '—';
  if (ms === 0) return '0 с';
  if (ms < 1000) return '< 1 с';
  const s = Math.round(ms / 1000);
  return s < 60 ? s + ' с' : s < 3600 ? Math.floor(s / 60) + ' мин ' + s % 60 + ' с'
    : Math.floor(s / 3600) + ' ч ' + Math.floor(s % 3600 / 60) + ' мин';
}
function median(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a,b) => a-b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[half] : (sorted[half-1]+sorted[half])/2;
}
function Stat({name, value, note}: {name: string; value: string | number; note: string}) {
  return <article className="stat"><span>{name}</span><strong>{value}</strong><small>{note}</small></article>;
}
function Refresh({run}: {run: () => void}) {
  return <button type="button" onClick={run} className="button secondary sm"><RefreshCw size={15}/>Обновить</button>;
}
function Find({value, set, label}: {value: string; set: (v:string) => void; label: string}) {
  return <label className="search"><Search size={17}/><input type="search" value={value} placeholder={label}
    aria-label={label} onChange={e => set(e.target.value)}/></label>;
}

export function TeacherGroupPage({group, groups, showAll, onGroup}: {group: Group; groups?: Group[]; showAll: boolean; onGroup: (id: string) => void}) {
  const [version, update] = useState(0);
  const selectedGroup = showAll && (groups?.length ?? 0) > 1 ? 'all' : group.id;
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const groupList = groups && groups.length ? groups : [group];
  const resourcePath = selectedGroup === 'all' ? '/analytics/students' : '/analytics/students?group_id=' + selectedGroup;
  const exportGroupId = selectedGroup === 'all' ? group.id : selectedGroup;
  const exportGroupCode = groupList.find(g => g.id === exportGroupId)?.code ?? group.code;
  const {data,error} = useResource<Member[]>(resourcePath, version);
  if (!data) return <Loading error={error}/>;
  const started = data.filter(s => s.last_at);
  const submitted = data.filter(s => s.practice && s.submitted === s.practice);
  const open = data.filter(s => s.pending);
  const students = data.filter(s => normalize([s.name,s.number,s.student_key,s.group_code ?? ''].join(' ')).includes(normalize(search)))
    .filter(s => status === 'all' || (status === 'empty' ? !s.last_at : status === 'pending' ? s.pending : s.answered > s.correct));
  return <>
    <Heading title="Студенты" action={<div className="button-row">
      <Refresh run={() => update(n => n+1)}/>
      <Link to="/teacher/groups" className="button secondary sm"><Settings size={15}/> Настройка групп</Link>
      <Link to="/teacher/reports" className="button secondary sm">Ведомость <ArrowRight size={15}/></Link>
    </div>}>{selectedGroup === 'all' ? `Все группы (${groupList.length})` : exportGroupCode} · Выберите студента, чтобы посмотреть все его тесты и попытки</Heading>
    <div className="stack ym-hide-content teacher-roster">
      <details className="card compact teacher-metrics">
        <summary>Дополнительно · показатели группы</summary>
        <div className="stack">
      <section className="stats">
        <Stat name={selectedGroup === 'all' ? 'Всего записей' : 'В группе'} value={data.length} note="Студентов по списку"/>
        <Stat name="Приступили" value={started.length} note="Открыли хотя бы один тест"/>
        <Stat name="Есть незавершённые" value={open.length} note="Студентов с открытой попыткой"/>
        <Stat name="Сдали все расчёты" value={data.some(s=>s.practice) ? submitted.length : '—'} note="По назначениям группы"/>
      </section>
      <section className="card compact export-box">
        <div><h2>Выгрузка для Яндекс DataLens</h2>
          <p className="small muted">Группа {exportGroupCode} · CSV без имён и ответов. В карточке студента указан его код для фильтрации.</p></div>
        <div className="button-row">{[['attempts','Попытки'],['steps','Шаги расчёта'],['reviews','Оценки']].map(([key,title]) =>
          <a className="button secondary sm" download key={key} href={`/api/analytics/${exportGroupId}/datalens/${key}.csv`}>
            <Download size={15}/>{title}
          </a>)}</div>
      </section>
        </div>
      </details>
      <section className="card data-card">
        <div className="filter-row">
          <Find value={search} set={setSearch} label="Фамилия, номер или код DataLens"/>
          <select aria-label="Фильтр по группе" value={selectedGroup} onChange={e => onGroup(e.target.value === 'all' ? '' : e.target.value)}>
            <option value="all">Все группы ({groupList.length})</option>
            {groupList.map(g => <option key={g.id} value={g.id}>{g.code}</option>)}
          </select>
          <select aria-label="Статус студента" value={status} onChange={e=>setStatus(e.target.value)}>
            <option value="all">Все студенты</option><option value="pending">Есть незавершённые</option>
            <option value="review">Ошибки в самопроверке</option><option value="empty">Не приступили</option>
          </select>
        </div>
        <div className="people-head people-row" aria-hidden="true">
          <span>№</span><span>Студент</span><span>Блоки с ответом</span><span>Верно в конце</span>
          <span>Медиана ответа</span><span>Сдано работ</span><span>Действие · МСК</span><span/>
        </div>
        {students.map(s => <Link key={(s.group_id ?? exportGroupId) + ':' + s.id}
          to={`/teacher/group/students/${s.id}?group=${s.group_id ?? exportGroupId}`} className="people-row">
          <span className="row-no">{s.number ?? '—'}</span>
          <strong>{s.name}{selectedGroup === 'all' && s.group_code && <> <small className="badge subtle">{s.group_code}</small></>}</strong>
          <span data-field="С ответом">{fraction(s.answered,s.study)}</span>
          <span data-field="Верно в конце">{rate(s.correct,s.answered)}</span>
          <span data-field="Медиана ответа" title={'Полных замеров самопроверки · ' + s.measured}>{duration(s.median_ms)}</span>
          <span data-field="Сдано работ">{fraction(s.submitted,s.practice)}</span>
          <span data-field="Активность · МСК" className="muted">{s.last_at ? stamp(s.last_at) : 'Не приступал'}</span>
          <ArrowRight size={16}/>
        </Link>)}
        {!students.length && <p className="empty">{data.length ? 'Никого не нашли. Измените поиск или фильтр.' : 'Список группы пока пуст.'}</p>}
      </section>

    </div>
  </>;
}

function RecentAnswers({blocks}: {blocks: Work[]}) {
  const series = blocks.flatMap(w => w.attempts.filter(a=>a.submitted_at).map(a=>({w,a})))
    .sort((x,y)=>Date.parse(x.a.submitted_at!) - Date.parse(y.a.submitted_at!)).slice(-12);
  const [index,setIndex] = useState(series.length - 1);
  const point = series[index] ?? series.at(-1);
  if (series.length < 2 || !point) return null;
  const {a,w} = point;
  const max = Math.max(1,...series.map(({a})=>a.active_ms ?? 0));
  return <section className="card answer-trend">
    <div className="trend-caption">
      <h2>Последние ответы</h2>
      <span className="small muted">Высота столбца показывает время активности. Выберите попытку для разбора.</span>
      <div className="trend-labels"><span className="good">✓ Верно</span><span className="retry">× Ошибка</span><span>— Нет замера</span></div>
    </div>
    <div className="trend-plot">
      <div className="bars" role="group" aria-label="Время и качество последних ответов от ранних к поздним">
        {series.map(({a,w},i)=><button key={w.test_key + '-' + a.number} type="button" aria-pressed={index===i}
          onClick={()=>setIndex(i)} className={a.passed ? 'hit' : 'miss'}
          aria-label={w.title + ', попытка ' + a.number + ', ' + (a.passed ? 'верно' : 'ошибка') + ', ' + duration(a.active_ms)}>
          <span>{a.active_ms === null ? '—' : (a.passed ? '✓' : '×')}</span>
          <i style={{height: a.active_ms === null ? '0' : Math.max(2, Math.round(a.active_ms/max*49)) + 'px'}}/>
        </button>)}
      </div>
      <div className="point-description" aria-live="polite">
        <b>{w.title}</b><span>№ {a.number} · {stamp(a.submitted_at)} · {duration(a.active_ms)}</span>
        <span className={a.passed ? 'good' : 'retry'}>{a.passed ? 'Верно' : 'Ошибка'}{a.hinted ? ' с подсказкой' : ''}</span>
      </div>
    </div>
  </section>;
}

function Summary({items}: {items: Work[]}) {
  const current = items.filter(w => w.current_version);
  const blocks = current.filter(w => !practice(w));
  const checked = blocks.filter(graded);
  const first = checked.filter(w => w.attempts[0].passed);
  const correct = checked.filter(w => graded(w)?.passed);
  const labs = current.filter(practice);
  const answers = blocks.flatMap(w => w.attempts).filter(a => a.status === 'submitted');
  const times = answers.filter(a => a.coverage === 'complete' && a.active_ms != null).map(a => a.active_ms!);
  const withoutHint = answers.filter(a => !a.hinted);
  const quality = withoutHint.filter(a => a.passed).length;
  return <>
    <section className="stats record-stats">
      <Stat name="Блоки с ответом" value={fraction(checked.length,blocks.length)} note={'Сдано расчётов · ' + fraction(labs.filter(graded).length,labs.length)}/>
      <Stat name="Верно с первого раза" value={rate(first.length,checked.length)} note={checked.length ? 'Блоков · ' + fraction(first.length,checked.length) : 'Ещё нет ответов'}/>
      <Stat name="Последний ответ верный" value={rate(correct.length,checked.length)} note={checked.length ? 'Блоков · ' + fraction(correct.length,checked.length) : 'Ещё нет ответов'}/>
      <Stat name="Время на ответ" value={duration(median(times))} note={times.length ? 'Медиана · замеров ' + times.length + ' из ' + answers.length : 'Нет полных замеров'}/>
    </section>
    {answers.length > 0 && <div className="result-strip">
      <span>Самопроверка</span>
      <span>Ответов <b>{answers.length}</b></span><span>Без подсказки верно <b>{fraction(quality,withoutHint.length)}</b></span>
      <span>С подсказкой <b>{answers.length - withoutHint.length}</b></span>
      <span>Исправлений <b>{answers.filter(a=>a.corrected).length}</b></span>
      <span>Повторных ошибок <b>{answers.filter(a=>a.repeated_error).length}</b></span>
    </div>}
    <RecentAnswers blocks={blocks}/>
  </>;
}

function WorkStatus({item}: {item: Work}) {
  const a = last(item);
  if (!a) return <span className="status not_started">Не начато</span>;
  if (a.status === 'in_progress') return <span className="status in_progress">{practice(item) ? (a.filled === item.total && item.total > 0 ? 'Черновик заполнен' : 'В работе') : 'Без ответа'}</span>;
  if (practice(item)) return <span className="status submitted">Сдано</span>;
  return <span className={'status ' + (a.passed ? 'submitted' : 'needs-review')}>
    {a.passed ? a.hinted ? 'С подсказкой' : 'Верно' : 'Ошибка'}
  </span>;
}
function WorkLink({item,teacher}: {item: Work; teacher: boolean}) {
  if (!item.current_version) return <span className="muted small">Архивная редакция</span>;
  if (!practice(item)) return <Link to={(teacher ? '/teacher/' : '/student/') + 'course/' + item.test_key} className="button secondary sm">
    {teacher ? 'Открыть в материале' : item.attempts.length ? 'К вопросу' : 'Открыть вопрос'} <ArrowRight size={14}/>
  </Link>;
  if (teacher && !item.run_id) return null;
  return <Link className={teacher ? 'button primary sm' : 'button secondary sm'} to={teacher ? '/teacher/reports/runs/' + item.run_id : '/student/practice'}
    state={teacher ? undefined : {assignment:item.assignment_id}}>
    {teacher ? 'Открыть работу' : graded(item) ? 'Мои ответы' : item.run_id ? 'Продолжить расчёт' : 'К назначению'} <ArrowRight size={14}/>
  </Link>;
}

function Steps({steps}: {steps: Step[]}) {
  return <section className="step-report">
    <h3>Шаги расчёта</h3>
    {steps[0].coverage !== 'complete' && <p className="muted small">{coverage[steps[0].coverage]}. Время по шагам исключено из расчёта.</p>}
    {steps.map(s => <div key={s.step_key} className="step-line">
      <div><span className="muted">{s.step_number}. </span><b>{s.step_title}</b>
        <small>Готовность · {fraction(s.filled,s.total)} · {s.completed_at ? 'заполнен ' + stamp(s.completed_at) : 'не завершён'}</small>
      </div>
      <div><small>Совпало</small><b className={s.passed !== null && s.passed < s.total ? 'retry' : ''}>
        {s.passed === null ? '—' : fraction(s.passed,s.total)}
      </b></div>
      <div><small>Активно</small>{duration(s.active_ms)}</div>
      <div><small>Правок</small>{s.changes}</div>
      <div><small>Отклонено</small>{s.rejected_inputs}</div>
      {s.error_labels && <p className="step-errors"><b>Расхождения</b> · <Notation text={s.error_labels}/></p>}
    </div>)}
    <p className="muted small">Время относится к выбранному шагу. В полной форме отсчёт по шагам начинается с фокуса в поле. Без наблюдения шага стоит прочерк.</p>
  </section>;
}

function Observation({a, lab}: {a: Attempt; lab: boolean}) {
  const observed = (a.visible_ms ?? 0) + (a.hidden_ms ?? 0);
  const timeline = [
    ['Активно', a.observed_active_ms, 'working'], ['Видимо без активности',a.inactive_ms,'idle'], ['Скрыто',a.hidden_ms,'hidden'],
  ] as const;
  const speed = a.units_per_min == null ? '—' : a.units_per_min.toLocaleString('ru-RU',{maximumFractionDigits:2})
    + (lab ? ' полей/мин' : ' отв./мин');
  const atVisit = (n: Count) => n == null ? '' : ' · открытие № ' + n;
  const metrics = [
    ['Открыто', stamp(a.started_at)], ['Отправлено', stamp(a.submitted_at)], ['От старта до сдачи', duration(a.calendar_ms)],
    ['До первого ввода' + atVisit(a.first_input_visit), duration(a.first_input_ms)],
    ['До отправки' + atVisit(a.submit_visit), duration(a.submit_ms)], ['Темп', speed],
    ['Открытий страницы', a.visits], ['Видимая вкладка', duration(a.visible_ms)], ['Скрытий вкладки', a.switches],
    ['Изменений ввода', a.edits], ['Открытий материалов',a.materials], ['Нажатий отправки',a.submit_clicks],
    ['Ошибок ввода', a.rejections], ['Последний замер', stamp(a.last_seen_at)],
    ...(lab ? [['Заполнений',a.fills],['Сохранённых правок',a.changes],['Отклонений ввода',a.rejected_inputs],
      ['Завершено шагов',a.completed_steps],['Последнее событие',stamp(a.saved_at)]] :
      [['Подсказка',a.hinted ? 'Использована' : a.hinted === 0 ? 'Без подсказки' : a.hint_views ? 'Открыта' : '—']]),
  ] as const;
  return <div className="observation-report">
    <div className="observation-heading"><b>Время и действия</b><small>{coverage[a.coverage]}</small></div>
    {a.observed_active_ms !== null && <>
      {a.coverage !== 'complete' && <p className="muted small">Показаны наблюдения по страницам. Время и темп не вошли в сводку.</p>}
      {observed > 0 && <div className="time-bar" aria-hidden="true">{timeline.map(([label,ms,key]) =>
        <i className={key} key={label} style={{width:100*(ms ?? 0)/observed + '%'}}/>)}</div>}
      <div className="time-legend">{timeline.map(([label,ms,key]) => <span key={key}>
        <i className={key}/>{label} <b>{duration(ms)}</b></span>)}</div>
      {a.coverage === 'overlap' && <p className="muted small">Сеансы могли идти одновременно. Время показано по всем открытым страницам, темп исключён.</p>}
    </>}
    <dl className="attempt-numbers">{metrics.map(([label,value]) =>
      <div key={label}><dt>{label}</dt><dd>{value ?? '—'}</dd></div>)}</dl>
  </div>;
}

function ReviewEditor({ groupId, studentId, kind, targetKey, review, teacher, title, onSaved }: {
  groupId: string; studentId: string; kind: StudentReview['kind']; targetKey: string;
  review?: StudentReview; teacher: boolean; title: string; onSaved: () => void;
}) {
  const [grade, setGrade] = useState(review?.grade ?? '');
  const [comment, setComment] = useState(review?.comment ?? '');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setGrade(review?.grade ?? '');
    setComment(review?.comment ?? '');
  }, [review?.grade, review?.comment]);

  if (!teacher) {
    if (!review || (!review.grade && !review.comment)) return null;
    return <section className="card review-card">
      <div className="studio-subhead">
        <h3>{title}</h3>
        {review.grade && <span className="badge primary">{review.grade}</span>}
      </div>
      {review.comment && <p>{review.comment}</p>}
      <small className="muted">Обновлено {stamp(review.updated_at)} МСК</small>
    </section>;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setSaved(false);
    try {
      await api(`/manage/groups/${groupId}/students/${studentId}/reviews`, 'PUT', {
        kind, target_key: targetKey, grade: grade.trim() || null, comment: comment.trim(),
      });
      setSaved(true);
      onSaved();
    } finally {
      setBusy(false);
    }
  }

  return <form className="card review-card" onSubmit={submit}>
    <div className="studio-subhead">
      <h3>{title}</h3>
      {review?.updated_at && <small className="muted">Обновлено {stamp(review.updated_at)} МСК</small>}
    </div>
    <div className="review-fields">
      <label>Оценка / зачёт
        <input maxLength={40} placeholder="например, Зачёт / 5" value={grade} onChange={e => setGrade(e.target.value)}/>
      </label>
      <label>Комментарий преподавателя
        <input maxLength={4000} placeholder="Примечание по работе или допуску" value={comment} onChange={e => setComment(e.target.value)}/>
      </label>
      <button className="button secondary sm" disabled={busy}><Save size={14}/> {busy ? 'Сохранение…' : 'Сохранить'}</button>
    </div>
    {saved && <small className="good">Оценка и комментарий сохранены.</small>}
  </form>;
}

function LevelBreakdown({ levels }: { levels: LevelProgress[] }) {
  if (!levels.length) return null;
  return <section className="card data-card">
    <div className="card-heading" style={{ padding: '1rem 1.35rem .5rem' }}>
      <h2>Прогресс по разделам курса</h2>
      <span className="muted small">Действующие редакции блоков самопроверки</span>
    </div>
    <div className="table-scroll">
      <table className="table level-table">
        <thead><tr>
          <th>Раздел</th><th>Пройдено блоков</th><th>Сразу верно</th><th>Последний верный</th>
          <th>Верно / попыток</th><th>С подсказкой</th><th>Медиана</th>
        </tr></thead>
        <tbody>{levels.map(l => <tr key={l.id}>
          <th scope="row"><span className="row-no">{l.id}</span> {l.short}</th>
          <td>{fraction(l.attempted_blocks, l.total_blocks)}</td>
          <td>{rate(l.first_correct, l.attempted_blocks)}</td>
          <td>{rate(l.latest_correct, l.attempted_blocks)}</td>
          <td>{l.attempts ? `${l.correct_attempts} / ${l.attempts}` : '—'}</td>
          <td>{l.attempts ? l.hinted_attempts : '—'}</td>
          <td>{duration(l.median_ms)}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </section>;
}

function AttemptList({ item, groupId, studentId, teacher, review, onUpdated }: {
  item: Work; groupId: string; studentId: string; teacher: boolean; review?: StudentReview; onUpdated: () => void;
}) {
  const lab = practice(item);
  const [selected, choose] = useState(last(item)!.number);
  const a = item.attempts.find(attempt => attempt.number === selected) ?? last(item)!;
  const [editAnswer, setEditAnswer] = useState(a.answer ?? '');
  const [editCorrect, setEditCorrect] = useState(Boolean(a.passed));
  const [editHinted, setEditHinted] = useState(Boolean(a.hinted));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setEditAnswer(a.answer ?? '');
    setEditCorrect(Boolean(a.passed));
    setEditHinted(Boolean(a.hinted));
  }, [a.attempt_id, a.answer, a.passed, a.hinted]);

  async function saveAttempt(e: FormEvent) {
    e.preventDefault();
    if (!a.attempt_id || busy) return;
    setBusy(true);
    try {
      await api(`/manage/groups/${groupId}/students/${studentId}/study-attempts/${a.attempt_id}`, 'PATCH', {
        correct: editCorrect, hinted: editHinted, answer: editAnswer,
      });
      onUpdated();
    } finally {
      setBusy(false);
    }
  }

  async function removeAttempt() {
    if (!a.attempt_id || busy) return;
    if (!window.confirm(`Удалить попытку № ${a.number} блока «${item.title}»?`)) return;
    setBusy(true);
    try {
      await api(`/manage/groups/${groupId}/students/${studentId}/study-attempts/${a.attempt_id}`, 'DELETE');
      onUpdated();
    } finally {
      setBusy(false);
    }
  }

  async function resetTopic() {
    if (busy) return;
    if (!window.confirm(`Сбросить все попытки студента по блоку «${item.title}» (ред. ${item.revision})?`)) return;
    setBusy(true);
    try {
      await api(`/manage/groups/${groupId}/students/${studentId}/study-topics/${encodeURIComponent(item.test_key)}/attempts?revision=${item.revision}`, 'DELETE');
      onUpdated();
    } finally {
      setBusy(false);
    }
  }

  async function resetRun() {
    if (!item.run_id || busy) return;
    if (!window.confirm(`Сбросить прохождение расчёта «${item.title}»? Студент сможет получить вариант и сдать работу заново.`)) return;
    setBusy(true);
    try {
      await api(`/manage/groups/${groupId}/runs/${item.run_id}`, 'DELETE');
      onUpdated();
    } finally {
      setBusy(false);
    }
  }

  return <>
    <div className="attempt-picker" role="group" aria-label="Выберите попытку">
      {item.attempts.map(v => <button key={v.number} type="button" aria-pressed={a.number === v.number}
        className={v.checked == null ? '' : v.passed === v.checked ? 'hit' : 'miss'} onClick={()=>choose(v.number)}>
        № {v.number} · {v.status === 'in_progress' ? 'Открыто' : lab ? 'Сдано' : v.passed ? 'Верно' : 'Ошибка'}
        {!teacher && v.active_ms !== null && ' · ' + duration(v.active_ms)}
      </button>)}
    </div>
    <div aria-live="polite" className="record-intro">
      <strong>Вариант {a.variant}</strong>
      <span className="metric-extra">{lab ? fraction(a.filled,item.total) + ' полей заполнено' : a.status === 'submitted' ?
        a.corrected ? 'Исправлено после ошибки' : a.repeated_error ? 'Повторная ошибка' : a.passed ? 'Верный ответ' : 'Неверный ответ' : 'Ответ ещё не отправлен'}</span>
      {lab && a.checked != null && <span className="metric-extra">Совпало <b>{fraction(a.passed!,a.checked)} · {rate(a.passed!,a.checked)}</b></span>}
      {lab && a.first_error && <span className="metric-extra">Первое расхождение · шаг {item.steps.find(s => s.passed !== null && s.passed < s.total)?.step_number}</span>}
      {!lab && a.hinted === 1 && <span className="metric-extra">С подсказкой</span>}
    </div>
    {!lab && a.question_prompt && <div className="attempt-qa">
      <p><strong>Вопрос:</strong> <Notation text={a.question_prompt}/></p>
      {a.status === 'submitted' && <>
        <p><strong>Ответ студента:</strong> <code>{a.answer ?? '—'}</code>{a.question_unit ? ' ' + a.question_unit : ''}</p>
        {a.expected_answer && <p><strong>Эталон:</strong> <code>{a.expected_answer}</code>{a.question_unit ? ' ' + a.question_unit : ''}</p>}
        {a.solution && <p className="muted small"><strong>Разбор:</strong> <Notation text={a.solution}/></p>}
      </>}
    </div>}
    {teacher && !lab && a.attempt_id && <form className="teacher-attempt-edit" onSubmit={saveAttempt}>
      <strong>Правка попытки № {a.number}:</strong>
      <label>Ответ <input value={editAnswer} onChange={e => setEditAnswer(e.target.value)}/></label>
      <label className="check-inline"><input type="checkbox" checked={editCorrect} onChange={e => setEditCorrect(e.target.checked)}/> Зачесть верно</label>
      <label className="check-inline"><input type="checkbox" checked={editHinted} onChange={e => setEditHinted(e.target.checked)}/> С подсказкой</label>
      <button className="button secondary sm" disabled={busy}><Save size={14}/> Применить</button>
      <button type="button" className="button secondary sm studio-danger" disabled={busy} onClick={removeAttempt}><Trash2 size={14}/> Удалить попытку</button>
      <button type="button" className="button secondary sm studio-danger" disabled={busy} onClick={resetTopic}><RotateCcw size={14}/> Сбросить блок</button>
    </form>}
    {teacher && lab && item.run_id && <div className="button-row">
      <button type="button" className="button secondary sm studio-danger" disabled={busy} onClick={resetRun}>
        <RotateCcw size={14}/> Сбросить прохождение расчёта
      </button>
    </div>}
    <div className="metric-extra">
    {lab && item.steps.length > 0 && <Steps steps={item.steps}/>}
    {lab && a.rule === 'star-abc-v1' && <p className="diagnostic-note">
      Справочная сверка «Звезды» · допуск 1% от модуля эталона, минимум 0,05 единицы поля. Сумма мощностей учитывает три фазы нагрузки.
      Совпадение полей не определяет оценку. Её выставляет преподаватель.
    </p>}
    <Observation a={a} lab={lab}/>
    </div>
    <ReviewEditor groupId={groupId} studentId={studentId} kind={item.kind} targetKey={item.test_key}
      review={review} teacher={teacher} title="Оценка и комментарий к заданию" onSaved={onUpdated}/>
  </>;
}

function InlineStudentRun({ runId }: { runId: string }) {
  const { data, error } = useResource<StudentReport>('/teacher/runs/' + runId);
  if (!data) return <Loading error={error} />;
  return (
    <div className="stack" style={{ marginBlock: '.75rem' }}>
      <TeacherCalcSheet
        schema={data.schema}
        variant={data.variant}
        answers={data.answers}
        evaluation={data.evaluation}
        diagram={data.diagram}
        runKey={`inline-${data.id}`}
      />
      {(data.schema.topology?.startsWith('lab') || /лр|лабораторн/i.test(data.title)) && <RunFilesCard runId={data.id}/>}
    </div>
  );
}

function WorkRow({ item, teacher, groupId, studentId, review, onUpdated }: {
  item: Work; teacher: boolean; groupId: string; studentId: string; review?: StudentReview; onUpdated: () => void;
}) {
  const {state} = useLocation();
  const selected = Boolean(item.run_id && state?.run === item.run_id);
  const [open,setOpen] = useState(selected);
  const toggle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (selected) {
      toggle.current?.focus({preventScroll:true});
      toggle.current?.scrollIntoView({block:'center'});
    }
  }, [selected]);
  const lab = practice(item);
  const a = last(item);
  const result = graded(item);
  const submissions = item.attempts.filter(t=>t.status==='submitted');
  const good = submissions.filter(t=>t.passed).length;
  const scored = lab ? result?.checked ? fraction(result.passed!,result.checked) : '—' : fraction(good, submissions.length);
  const workLabel = (w: Work) => practice(w) ? formatAssignmentLabel(w.title).label : w.title;
  const workKindTag = (w: Work) => {
    if (!practice(w)) return 'Вопрос теста';
    return formatAssignmentLabel(w.title).kind === 'lab' ? 'Лабораторная' : 'Практика';
  };
  return <div className={'work-row' + (open ? ' expanded' : '')}>
    <button ref={toggle} type="button" className="record-grid" aria-expanded={open} onClick={() => setOpen(!open)}>
      <span className="record-title"><span className="eyebrow">{workKindTag(item)}
        {!item.current_version && ' · Архив'} · Ред. {item.revision}{review?.grade ? ' · ' + review.grade : ''}</span><strong>{workLabel(item)}</strong></span>
      <span className="record-status"><WorkStatus item={item}/></span>
      <span data-field="Попыток">{item.attempts.length}</span>
      <span data-field={lab ? 'Полей совпало' : 'Верно'}>{scored}</span>
      <span data-field="Активно">{duration(a?.active_ms ?? null)}{a?.observed_active_ms != null && a.coverage !== 'complete' && ' *'}</span>
      <ChevronDown size={17} className="record-arrow"/>
    </button>
    {open && <div className="record-body">
      <div className="work-intro">
        <span className="metric-extra">{item.assigned_at ? 'Назначено ' + stamp(item.assigned_at) + ' · ' + item.total + ' полей' :
          item.attempts.length ? 'Ответов · ' + submissions.length + ' / С подсказкой · ' + submissions.filter(v => v.hinted).length : 'Этот блок пока не открывали.'}</span>
        <WorkLink item={item} teacher={teacher}/>
      </div>
      {teacher && lab && item.run_id && <InlineStudentRun runId={item.run_id}/>}
      {a && <AttemptList item={item} groupId={groupId} studentId={studentId} teacher={teacher} review={review} onUpdated={onUpdated}/>}
      {!a && <ReviewEditor groupId={groupId} studentId={studentId} kind={item.kind} targetKey={item.test_key}
        review={review} teacher={teacher} title="Комментарий к заданию" onSaved={onUpdated}/>}
    </div>}
  </div>;
}

function Registry({ items, teacher, groupId, studentId, reviews, onUpdated }: {
  items: Work[]; teacher: boolean; groupId: string; studentId: string; reviews: StudentReview[]; onUpdated: () => void;
}) {
  const [query,setQuery] = useState('');
  const [filter,setFilter] = useState('all');
  const [tab,setTab] = useState(teacher && items.some(i => practice(i) && i.current_version && formatAssignmentLabel(i.title).kind === 'practice') ? 'practices' : 'all');
  const [sort,setSort] = useState(teacher ? 'order' : 'recent');
  const [level,setLevel] = useState('');
  const current = items.filter(w => w.current_version);
  const journalRows = items.flatMap(w => w.attempts.map(a => ({ w, a }))).filter(({ w, a }) => {
    if (level && w.level !== level) return false;
    if (query && !normalize(w.title).includes(normalize(query))) return false;
    if (filter === 'open') return a.status === 'in_progress';
    if (filter === 'submitted') return a.status === 'submitted';
    if (filter === 'errors') return a.status === 'submitted' && a.checked != null && a.passed !== a.checked;
    if (filter === 'hinted') return Boolean(a.hinted || a.hint_views);
    return true;
  }).sort((x, y) => {
    const tx = Date.parse(x.a.submitted_at || x.a.last_seen_at || x.a.started_at || '') || 0;
    const ty = Date.parse(y.a.submitted_at || y.a.last_seen_at || y.a.started_at || '') || 0;
    return ty - tx;
  });
  const practiceItems = current.filter(w => practice(w) && formatAssignmentLabel(w.title).kind === 'practice')
    .sort((a, b) => formatAssignmentLabel(a.title).order - formatAssignmentLabel(b.title).order);
  const labItems = current.filter(w => practice(w) && formatAssignmentLabel(w.title).kind === 'lab')
    .sort((a, b) => formatAssignmentLabel(a.title).order - formatAssignmentLabel(b.title).order);
  const tabs = teacher
    ? [
        {key:'all',label:'Все задания',list:current},
        {key:'practices',label:'Практики',list:practiceItems},
        {key:'labs',label:'Лабораторные',list:labItems},
      ]
    : [
        {key:'all',label:'Все задания',list:current},
        {key:'practices',label:'Практики',list:practiceItems},
        {key:'labs',label:'Лабораторные',list:labItems},
        {key:'study',label:'Тесты по ЛК/ПЗ/ЛР',list:current.filter(w=>!practice(w))},
        {key:'journal',label:'Журнал попыток',list:current},
        {key:'history',label:'Архив',list:items.filter(w => !w.current_version)},
      ];
  const levels = [...new Set(current.map(w => w.level).filter(Boolean))];
  const checks: Record<string,(w: Work) => boolean> = {
    all: () => true, open: w=>last(w)?.status === 'in_progress', submitted: w=>Boolean(graded(w)),
    errors: problem, new: w=>!last(w), hinted: w=>w.attempts.some(a=>a.hinted || a.hint_views),
  };
  const selected = (tabs.find(t=>t.key===tab) ?? tabs[0]).list;
  const visible = selected.filter(w=>(!level || w.level===level) && checks[filter](w) && normalize(w.title).includes(normalize(query)));
  if (sort === 'recent') visible.sort((a,b) => latestAt(b)-latestAt(a));
  if (sort === 'attempts') visible.sort((a,b)=>b.attempts.length-a.attempts.length);
  if (sort === 'time') visible.sort((a,b)=>(last(b)?.active_ms ?? -1)-(last(a)?.active_ms ?? -1));
  const findReview = (w: Work) => reviews.find(r => r.kind === w.kind && r.target_key === w.test_key);

  return <section className="card data-card results-registry">
    <div className="library-tabs">
      {tabs.filter(t=>t.key !== 'history' || t.list.length>0).map(t => <button type="button" key={t.key}
        aria-pressed={tab===t.key} onClick={()=>{setTab(t.key);setLevel('');setFilter('all');}}>
        {t.label} <small>{t.key === 'journal' ? items.reduce((n, w) => n + w.attempts.length, 0) : t.list.length}</small></button>)}
    </div>
    <div className="filter-row">
      <Find value={query} set={setQuery} label="Найти по названию"/>
      {tab !== 'practices' && tab !== 'labs' && <select aria-label="Раздел курса" value={level} onChange={e=>setLevel(e.target.value)}>
        <option value="">Все разделы</option>{levels.map(l=><option value={l!} key={l}>Раздел {l}</option>)}</select>}
      <select aria-label="Отбор результатов" value={filter} onChange={e=>setFilter(e.target.value)}>
        <option value="all">Все статусы</option><option value="open">Незавершённые</option><option value="submitted">Есть сдачи</option>
        <option value="errors">Есть ошибки</option>{tab !== 'journal' && <option value="new">Не начато</option>}<option value="hinted">С подсказкой</option>
      </select>
      {tab !== 'journal' && <select aria-label="Сортировка" value={sort} onChange={e=>setSort(e.target.value)}>
        <option value="recent">Сначала недавние</option><option value="order">По программе</option>
        <option value="time">Больше времени</option><option value="attempts">Больше попыток</option>
      </select>}
    </div>
    {tab === 'journal' ? (journalRows.length ? <div className="table-scroll"><table className="table level-table">
      <thead><tr><th>Дата, МСК</th><th>Тест / блок</th><th>№ / вар.</th><th>Ответ</th><th>Эталон</th><th>Итог</th><th>Активно</th><th>Правки / скрытия</th></tr></thead>
      <tbody>{journalRows.map(({ w, a }) => <tr key={`${w.kind}.${w.test_key}.${w.revision}.${a.number}`}>
        <td>{stamp(a.submitted_at || a.last_seen_at || a.started_at)}</td>
        <th scope="row">{w.level ? `${w.level} · ` : ''}{w.title} <small className="muted">(ред. {w.revision})</small></th>
        <td>№ {a.number} · в.{a.variant}</td>
        <td>{practice(w) ? `${a.filled}/${w.total} полей` : (a.answer ?? '—')}</td>
        <td>{practice(w) ? '—' : (a.expected_answer ?? '—')}</td>
        <td>{a.status === 'in_progress' ? 'В работе' : practice(w) ? `${a.passed ?? '—'}/${a.checked ?? '—'}` : a.passed ? (a.hinted ? 'С подсказкой' : 'Верно') : 'Ошибка'}</td>
        <td>{duration(a.active_ms ?? a.observed_active_ms)}</td>
        <td>{a.edits ?? 0} / {a.switches ?? 0}</td>
      </tr>)}</tbody>
    </table></div> : <div className="empty">Попыток по выбранным условиям пока нет.</div>) : <>
      <p className="table-note">Показано {visible.length} из {selected.length}. Раскройте строку для подробностей.
        <span className="metric-extra">Время относится к последней попытке. Звёздочкой отмечены незавершённые или неполные замеры.</span></p>
      <div className="record-grid record-header" aria-hidden="true">
        <span>Задание</span><span>Статус</span><span>Попыток</span><span>Верно / совпало</span><span>Активно</span><span/>
      </div>
      {visible.map(item => <WorkRow key={item.kind + '.' + item.test_key + '.' + item.revision}
        item={item} teacher={teacher} groupId={groupId} studentId={studentId} review={findReview(item)} onUpdated={onUpdated}/>)}
      {!visible.length && <div className="empty">Нет заданий по выбранным условиям. <button className="link-button" type="button"
        onClick={()=>{setQuery('');setTab('all');setLevel('');setFilter('all');}}>Сбросить фильтры</button></div>}
    </>}
  </section>;
}

function Guide({profile}: {profile: Profile}) {
  return <details className="card measure-guide">
    <summary>Как читать показатели</summary>
    <div className="guide-grid">
      <div><h3>Попытки и качество</h3>
        <p>Блок открывается вместе с вопросом. Возврат без ответа продолжает ту же попытку. В сводке по темам учитывается первый и последний принятый ответ каждого блока. Архивные редакции вынесены отдельно.</p>
        <p>«Верно» в строке блока — число верных ответов среди всех отправленных. «Совпало» у расчёта — число полей в пределах допуска. Исправление означает верный ответ сразу после ошибки в этом блоке, возможна смена варианта.</p>
      </div>
      <div><h3>Время и темп</h3>
        <p>Время активности оценивается, пока вкладка видима и в фокусе. После минуты без действий отсчёт приостанавливается. На бумаге можно продолжать решение. Время и смена вкладки не доказывают отвлечение или списывание.</p>
        <p>Темп — отправленные ответы или поля за минуту активности. Для незавершённых, неполных и пересекающихся наблюдений темп не вычисляется. Медиана относится только к самопроверкам.</p>
      </div>
      <div><h3>Даты и пропуски</h3>
        <p>Все даты приведены по Москве. Время от старта до сдачи включает перерывы. Для самопроверки стартом считается первый полученный замер, для расчёта — выдача варианта. До первого ввода считаем от открытия первой страницы с вводом, до отправки — от открытия страницы принятого ответа. Номер открытия указан рядом.</p>
        <p>Прочерк означает, что данных нет или показатель неприменим. Ноль означает наблюдаемое отсутствие события. Изменения ввода считаются в браузере, сохранённые правки — по операциям с черновиком.</p>
      </div>
      <div><h3>Доступ к результатам</h3>
        <p>Студент видит свои работы. Преподаватель видит студентов своих групп. В выгрузке для DataLens вместо имён используются коды группы и студента.</p>
        <p>{profile.role === 'teacher' ? 'В разделе «Студенты» есть две выгрузки для DataLens.' :
          profile.metrika_counter ? 'Включена отправка действий интерфейса в Яндекс Метрику без имён и значений ответов.' :
          'Яндекс Метрика отключена. Статистика практикума сохраняется на его сервере.'}</p>
      </div>
    </div>
  </details>;
}

export function AnalyticsPage({group, groups, profile}: {group: Group; groups?: Group[]; profile: Profile}) {
  const {studentId} = useParams();
  const [searchParams] = useSearchParams();
  const [version,update] = useState(0);
  const teacher = profile.role === 'teacher';
  const effectiveGroupId = (teacher && searchParams.get('group')) || group.id;
  const effectiveGroupCode = groups?.find(g => g.id === effectiveGroupId)?.code ?? group.code;
  const path = '/analytics/' + effectiveGroupId + (teacher ? '/students/' + studentId : '/me');
  const {data,error} = useResource<Results>(path,version);
  const link = teacher ? '/teacher/group?group=' + effectiveGroupId : '/student/progress';
  const refresh = () => update(v => v + 1);

  function exportCsv() {
    if (!data) return;
    const header = ['Раздел','Тип','Ключ','Название','Редакция','Попытка','Вариант','Статус','Ответ','Эталон','Верно','Всего','Подсказка','Покрытие','Активно_мс','Дата_МСК'];
    const rows = data.items.flatMap(w => w.attempts.map(a => [
      w.level ?? '', w.kind, w.test_key, w.title, w.revision, a.number, a.variant, a.status,
      a.answer ?? '', a.expected_answer ?? '', a.passed ?? '', a.checked ?? '', a.hinted ?? '',
      a.coverage, a.active_ms ?? '', stamp(a.submitted_at || a.last_seen_at || a.started_at),
    ]));
    const csv = [header, ...rows].map(r => r.map(v => '"' + String(v).replaceAll('"', '""') + '"').join(';')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `toe-${data.student.student_key}-tests.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const overallReview = data?.reviews?.find(r => r.kind === 'overall' && r.target_key === 'overall');
  const submittedPractices = data ? data.items.filter(i => i.kind === 'practice' && i.attempts.some(a => a.status === 'submitted')).length : 0;
  const totalPractices = data ? data.items.filter(i => i.kind === 'practice').length : 0;

  return <div className="ym-hide-content ym-disable-keys">
    <nav className="breadcrumbs" aria-label="Раздел статистики">
      <Link to={link}><ArrowLeft size={16}/>{teacher ? 'Студенты' : 'Аналитика тем'}</Link>
    </nav>
    {!data ? <Loading error={error}/> : <>
      <Heading title={teacher ? data.student.name : 'Мои результаты'} action={<div className="button-row">
        <Refresh run={refresh}/>
        <button type="button" className="button secondary sm" onClick={exportCsv}><Download size={15}/> CSV</button>
        <Link className="button secondary sm" to={teacher ? '/teacher/reports?group=' + effectiveGroupId : '/student/practices'}>
          {teacher ? 'Ведомость' : 'Практики (ПЗ)'} <ArrowRight size={15}/>
        </Link></div>}>
        {!teacher && data.student.name + ' · '}Группа {effectiveGroupCode} · № {data.student.number ?? '—'} в журнале

      </Heading>
      <div className={teacher ? "stack teacher-record" : "stack"}>
        {!teacher && <section className="card guide-banner">
          <div>
            <strong>Моя группа и прогресс · {effectiveGroupCode}</strong>
            <p className="muted small" style={{margin: '.25rem 0 0'}}>
              Сдано расчётных и лабораторных работ: <b>{submittedPractices} из {totalPractices}</b>. Здесь собрана история всех попыток и оценки преподавателя.
            </p>
          </div>
          <div className="button-row">
            <Link className="button secondary sm" to="/student/labs">Лабораторные (ЛР)</Link>
            <Link className="button secondary sm" to="/student/progress">Прогресс по вопросам</Link>
            <Link className="button secondary sm" to="/student/group">Состав группы</Link>
            <Link className="button primary sm" to="/student/lectures">К лекциям (ЛК) <ArrowRight size={14}/></Link>
          </div>
        </section>}
        <OverallReviewBlock groupId={effectiveGroupId} studentId={data.student.id} review={overallReview} teacher={teacher} onSaved={refresh}/>
        <DataLensEmbedCard
          groupId={effectiveGroupId}
          groupCode={effectiveGroupCode}
          scope="student"
          isTeacher={teacher}
          studentId={teacher ? data.student.id : undefined}
          studentKey={data.student.student_key}
          title="Аналитика DataLens · Прогресс студента"
          description={teacher
            ? 'Интерактивные графики и таблица попыток выбранного студента из Яндекс DataLens.'
            : 'Интерактивные графики и статистика ваших попыток из Яндекс DataLens.'}
        />
        {teacher ? <details className="card compact teacher-metrics">
        <summary>Дополнительно · показатели студента</summary>
        <div className="stack">
          <span>DataLens · <code className="student-key">{data.student.student_key}</code></span>
        <Summary items={data.items}/>
        {data.levels && <LevelBreakdown levels={data.levels}/>}
        <Guide profile={profile}/>
        </div>
      </details> : <>
        <Summary items={data.items}/>
        {data.levels && <LevelBreakdown levels={data.levels}/>}
        <Guide profile={profile}/>
        </>}
        <Registry items={data.items} teacher={teacher} groupId={effectiveGroupId} studentId={data.student.id}
          reviews={data.reviews ?? []} onUpdated={refresh}/>
      </div>
    </>}
  </div>;
}

function OverallReviewBlock({ groupId, studentId, review, teacher, onSaved }: {
  groupId: string; studentId: string; review?: StudentReview; teacher: boolean; onSaved: () => void;
}) {
  return <ReviewEditor groupId={groupId} studentId={studentId} kind="overall" targetKey="overall"
    review={review} teacher={teacher} title="Итоговая оценка и комментарий преподавателя" onSaved={onSaved}/>;
}
