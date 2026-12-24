import { lazy, Suspense, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight, Check, CheckCircle2, CircleAlert, Eye, FileText, FileUp,
  Lightbulb, Pencil, Plus, Save, SlidersHorizontal, Trash2,
} from 'lucide-react';
import { api, apiUpload } from './api';
import { Heading, Loading, Notation, Sections, TestOutline, VariantCard, useResource } from './components';
import type {
  Group, ManageChunk, ManageChunkSummary, ManageGroupDetail, ManageLevel,
  ManageMaterial, ManageStudent, ManageTestVersion, ManageVariant, PreviewGradeResult,
  Section, VariantParameters,
} from './types';
const Formula = lazy(() => import('./formula'));

type Tab = 'materials' | 'groups';
const tabs: [Tab, string][] = [
  ['materials', 'Лекции и PDF'],
  ['groups', 'Группы и работы'],
];

const TOPOLOGY_RULES: Record<string, string> = {
  star_neutral: 'star-abc-v1',
  harmonic_signal: 'harmonic-v1',
  parallel_rlc_bridge: 'parallel-rlc-v1',
  delta_load: 'delta-abc-v1',
  transient_first_order: 'transient-1st-v1',
  lab1_measurements: 'lab1-meas-v1',
  lab8_resonance: 'lab8-res-v1',
  lab14_transients: 'lab14-trans-v1',
};

function emptyQuestion() {
  return { prompt: '', answer: '', solution: '', unit: '', choices: [] as string[], tolerance: '0' };
}

function defaultParamsFor(topology: string): VariantParameters {
  switch (topology) {
    case 'harmonic_signal':
      return { u_rms: 10, f_khz: 5, psi_u: 30, i_re: 3, i_im: 4, t_us: 100 };
    case 'parallel_rlc_bridge':
      return {
        u_re: 100, u_im: 0,
        z1: { r: 0, xl: 6, xc: 0 }, z2: { r: 8, xl: 0, xc: 0 },
        z3: { r: 6, xl: 0, xc: 0 }, z4: { r: 0, xl: 0, xc: 8 },
      };
    case 'delta_load':
      return {
        line_voltage: 220,
        branches: {
          AB: { r: 16, xl: 0, xc: 6 },
          BC: { r: 20, xl: 8, xc: 0 },
          CA: { r: 18, xl: 6, xc: 0 },
        },
      };
    case 'transient_first_order':
      return { emf: 1000, r1: 2, r2: 3, r3: 6, l_h: 5 };
    case 'lab1_measurements':
      return { n_var: 1, e_dc: 6, r_v: 2000, u_rl: 10.5, i_rl_ma: 280, p_rl: 1.4, f_rl_khz: 1, u_rc: 12.5, i_rc_ma: 450, p_rc: 3.1, f_rc_khz: 10 };
    case 'lab8_resonance':
      return { u_rms: 10, r1: 5, l1_mh: 50, c1_uf: 100, r2: 2, r3: 1, l2_mh: 20, c2_uf: 50 };
    case 'lab14_transients':
      return { u_dc: 4, l_mh: 40, c_uf: 4, k_damp: 0.15 };
    default:
      return {
        line_voltage: 380,
        neutral_resistance: 2,
        phases: {
          A: { r: 20, xl: 0, xc: 8 },
          B: { r: 24, xl: 0, xc: 0 },
          C: { r: 18, xl: 6, xc: 0 },
        },
      };
  }
}

export function StudioPage({ group, onChange, onSelectGroup }: {
  group: Group; onChange: () => void; onSelectGroup?: (id: string) => void;
}) {
  const [params, setParams] = useSearchParams();
  const rawTab = params.get('tab') as Tab | null;
  const tab: Tab = rawTab && tabs.some(([k]) => k === rawTab) ? rawTab : 'materials';
  const selectTab = (next: Tab) => setParams({ tab: next }, { replace: true });

  return <div className="studio-shell">
    <Heading title="Редактор курса" action={<div className="button-row">
      <Link className="button secondary sm" to="/teacher/lectures">Лекции <ArrowRight size={15}/></Link>
      <Link className="button secondary sm" to="/teacher/practices">Практики <ArrowRight size={15}/></Link>
      <Link className="button secondary sm" to="/teacher/labs">Лабораторные <ArrowRight size={15}/></Link>
    </div>}>Добавление и удаление лекций, загрузка PDF, списки групп и ввод значений</Heading>

    <div className="library-tabs" role="tablist" aria-label="Разделы редактора">
      {tabs.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id}
        aria-pressed={tab === id} onClick={() => selectTab(id)}>{label}</button>)}
    </div>

    {tab === 'materials' && <MaterialsEditor onChange={onChange} initialEdit={params.get('edit')}/>}
    {tab === 'groups' && <GroupsSettingsPanel activeGroup={group} onSelectGroup={onSelectGroup} onChange={onChange}/>}
  </div>;
}

export function GroupsSettingsPage({ groups, activeGroup, onSelectGroup, onChange }: {
  groups: Group[]; activeGroup: Group; onSelectGroup: (id: string) => void; onChange: () => void;
}) {
  return <div className="studio-shell">
    <Heading title="Настройка групп" action={<div className="button-row">
      <Link className="button secondary sm" to="/teacher/group">Список студентов <ArrowRight size={15}/></Link>
      <Link className="button secondary sm" to="/teacher/studio?tab=variants"><SlidersHorizontal size={15}/> Варианты и расчёты</Link>
    </div>}>Управление учебными группами ({groups.length}), составом студентов, переводом и назначениями работ</Heading>
    <GroupsSettingsPanel activeGroup={activeGroup} onSelectGroup={onSelectGroup} onChange={onChange}/>
  </div>;
}

function LevelsEditor({ onChange, initialEdit }: { onChange: () => void; initialEdit: string | null }) {
  const [rev, setRev] = useState(0);
  const { data: levels, error } = useResource<ManageLevel[]>('/manage/levels', rev);
  const [selected, setSelected] = useState<string>(initialEdit ?? '');
  const [creating, setCreating] = useState(initialEdit === 'new');
  const [form, setForm] = useState({ id: '', title: '', short: '', requires: [] as string[], note: '', position: '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [groupTab, setGroupTab] = useState<'students' | 'works' | 'values'>('students');
  const [showNewGroup, setShowNewGroup] = useState(false);

  useEffect(() => {
    if (!levels || creating) return;
    const found = levels.find(l => l.id === selected) ?? levels[0];
    if (found) {
      setSelected(found.id);
      setForm({
        id: found.id, title: found.title, short: found.short,
        requires: found.requires, note: found.note, position: String(found.position),
      });
    }
  }, [levels, selected, creating]);

  if (!levels) return <Loading error={error}/>;

  function startNew() {
    setCreating(true);
    setSelected('');
    setMsg(null);
    setForm({ id: '', title: '', short: '', requires: [], note: '', position: String(levels!.length + 1) });
  }

  function pick(lvl: ManageLevel) {
    setCreating(false);
    setSelected(lvl.id);
    setMsg(null);
    setForm({
      id: lvl.id, title: lvl.title, short: lvl.short,
      requires: lvl.requires, note: lvl.note, position: String(lvl.position),
    });
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setMsg(null);
    const pos = form.position.trim() ? Number(form.position) : null;
    try {
      if (creating) {
        const created = await api<ManageLevel>('/manage/levels', 'POST', {
          id: form.id, title: form.title, short: form.short, requires: form.requires, note: form.note, position: pos,
        });
        setCreating(false);
        setSelected(created.id);
        setMsg({ kind: 'ok', text: `Раздел «${created.id}» добавлен.` });
      } else {
        await api<ManageLevel>('/manage/levels/' + encodeURIComponent(selected), 'PUT', {
          title: form.title, short: form.short, requires: form.requires, note: form.note, position: pos,
        });
        setMsg({ kind: 'ok', text: `Раздел «${selected}» сохранён.` });
      }
      setRev(r => r + 1);
      onChange();
    } catch (err) {
      setMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Не удалось сохранить раздел.' });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (creating || !selected || busy) return;
    if (!window.confirm(`Удалить раздел «${selected}»?`)) return;
    setBusy(true);
    setMsg(null);
    try {
      await api('/manage/levels/' + encodeURIComponent(selected), 'DELETE');
      setSelected('');
      setRev(r => r + 1);
      onChange();
      setMsg({ kind: 'ok', text: `Раздел «${selected}» удалён.` });
    } catch (err) {
      setMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Не удалось удалить раздел.' });
    } finally {
      setBusy(false);
    }
  }

  return <div className="studio-grid">
    <section className="card stack">
      <div className="studio-subhead">
        <h2>Разделы ({levels.length})</h2>
        <button type="button" className="button primary sm" onClick={startNew}><Plus size={15}/> Добавить</button>
      </div>
      <div className="studio-list">
        {levels.map(l => <button key={l.id} type="button" className="studio-item"
          aria-current={!creating && selected === l.id ? 'true' : undefined} onClick={() => pick(l)}>
          <strong>{l.id} · {l.short}</strong>
          <small>{l.title}</small>
          <small>После: {l.requires.length ? l.requires.join(', ') : 'старт курса'}</small>
        </button>)}
      </div>
    </section>

    <form className="card studio-form" onSubmit={save}>
      <div className="studio-subhead">
        <h2>{creating ? 'Новый раздел курса' : `Раздел ${selected}`}</h2>
        {!creating && selected && <button type="button" className="button secondary sm studio-danger" disabled={busy} onClick={remove}>
          <Trash2 size={15}/> Удалить
        </button>}
      </div>
      <div className="studio-row">
        <label>Код раздела (уровень)
          <input required disabled={!creating} maxLength={20} placeholder="Например, 8" value={form.id}
            onChange={e => setForm({ ...form, id: e.target.value })}/>
        </label>
        <label>Порядок в списке
          <input type="number" min={1} max={9999} value={form.position}
            onChange={e => setForm({ ...form, position: e.target.value })}/>
        </label>
        <label>Короткое имя для графа
          <input required maxLength={80} value={form.short}
            onChange={e => setForm({ ...form, short: e.target.value })}/>
        </label>
      </div>
      <label>Полное название раздела
        <input required maxLength={200} value={form.title}
          onChange={e => setForm({ ...form, title: e.target.value })}/>
      </label>
      <div className="studio-subcard">
        <strong>Пререквизиты (стрелки в DAG)</strong>
        <div className="studio-checks">
          {levels.filter(l => l.id !== form.id).map(l => <label key={l.id}>
            <input type="checkbox" checked={form.requires.includes(l.id)} onChange={e => {
              const requires = e.target.checked ? [...form.requires, l.id] : form.requires.filter(x => x !== l.id);
              setForm({ ...form, requires });
            }}/>
            <span>{l.id} · {l.short}</span>
          </label>)}
        </div>
      </div>
      <label>Методическая заметка уровня
        <textarea rows={3} maxLength={2000} value={form.note} onChange={e => setForm({ ...form, note: e.target.value })}/>
      </label>
      {msg && <div className={'studio-banner ' + (msg.kind === 'ok' ? 'ok' : 'warn')} role="status">{msg.text}</div>}
      <div className="button-row">
        <button className="button primary" disabled={busy}><Save size={16}/> {busy ? 'Сохранение…' : creating ? 'Создать раздел' : 'Сохранить раздел'}</button>
      </div>
    </form>
  </div>;
}

function ChunkStudentPreview({ title, level, summary, formula, hint, pages, materials, questions }: {
  title: string; level: string; summary: string; formula: string; hint: string;
  pages: { key: string; page: string }[]; materials: ManageMaterial[];
  questions: { prompt: string; answer: string; solution: string; unit: string; choices: string[]; tolerance: string }[];
}) {
  const [variantIdx, setVariantIdx] = useState(0);
  const [showHint, setShowHint] = useState(false);
  const [testAnswer, setTestAnswer] = useState('');
  const [gradeResult, setGradeResult] = useState<PreviewGradeResult | null>(null);
  const [gradeErr, setGradeErr] = useState('');

  const safeIdx = Math.min(variantIdx, Math.max(0, questions.length - 1));
  const q = questions[safeIdx];

  useEffect(() => {
    setTestAnswer('');
    setGradeResult(null);
    setGradeErr('');
  }, [safeIdx, q?.prompt]);

  async function runCheck() {
    if (!q || !testAnswer.trim()) return;
    setGradeErr('');
    setGradeResult(null);
    try {
      const res = await api<PreviewGradeResult>('/manage/preview-grade', 'POST', {
        question: q, answer: testAnswer.trim(),
      });
      setGradeResult(res);
    } catch (err) {
      setGradeErr(err instanceof Error ? err.message : 'Ошибка проверки.');
    }
  }

  return <aside className="card studio-preview-card">
    <div className="studio-subhead">
      <div className="eyebrow">Предпросмотр студента · Раздел {level}</div>
      <span className="badge"><Eye size={14}/> Живой вид</span>
    </div>
    <h3>{title || 'Без названия'}</h3>
    <p className="small" style={{ color: 'var(--text-secondary)' }}><Notation text={summary || 'Описание блока…'}/></p>
    {formula.trim() && <Suspense fallback={<div className="formula">Загрузка формулы…</div>}><Formula source={formula}/></Suspense>}

    {pages.length > 0 && <div className="references" style={{ marginTop: 0 }}>
      {pages.map((p, i) => {
        const mat = materials.find(m => m.key === p.key);
        return mat ? <span key={i}><FileText size={14}/>{mat.code} · с. {p.page}</span> : null;
      })}
    </div>}

    {q && <div className="studio-subcard" style={{ background: '#fff' }}>
      <div className="studio-subhead">
        <strong>Варианты вопроса ({questions.length})</strong>
        <div className="variant-pills">
          {questions.map((_, i) => <button key={i} type="button" className="variant-pill"
            aria-pressed={safeIdx === i} onClick={() => setVariantIdx(i)}>Вариант {i + 1}</button>)}
        </div>
      </div>

      <p><Notation text={q.prompt || 'Введите условие задачи…'}/></p>

      {q.choices.length > 0 ? <div className="stack" style={{ gap: '.4rem' }}>
        {q.choices.map((opt, i) => <label key={i} className={'option' + (testAnswer === opt ? ' picked' : '')}>
          <input type="radio" name="preview-ans" checked={testAnswer === opt} onChange={() => setTestAnswer(opt)}/>
          <span>{'АБВГДЕЖЗ'[i] ?? i + 1}.</span>{opt}
        </label>)}
      </div> : <div className="number-field">
        <label>
          <input type="text" placeholder="Пробный ответ" value={testAnswer} onChange={e => setTestAnswer(e.target.value)}/>
          {q.unit && <span>{q.unit}</span>}
        </label>
        <small>{q.tolerance === '0' || !q.tolerance ? 'Точное число' : `Допуск ±${q.tolerance} ${q.unit}`}</small>
      </div>}

      <div className="button-row">
        <button type="button" className="button primary sm" disabled={!testAnswer.trim()} onClick={runCheck}>
          <Check size={15}/> Проверить ответ
        </button>
        <button type="button" className="button subtle sm" onClick={() => setShowHint(!showHint)}>
          <Lightbulb size={15}/> {showHint ? 'Скрыть подсказку' : 'Показать подсказку'}
        </button>
      </div>

      {showHint && <p className="hint"><Lightbulb size={17}/><span><Notation text={hint || '—'}/></span></p>}
      {gradeErr && <p className="field-error" role="alert">{gradeErr}</p>}
      {gradeResult && <div className={'feedback ' + (gradeResult.correct ? 'correct' : 'wrong')} style={{ marginBottom: 0 }}>
        {gradeResult.correct ? <CheckCircle2 size={18}/> : <CircleAlert size={18}/>}
        <div>
          <strong>{gradeResult.correct ? 'Верно' : 'Ошибка'} · эталон: {gradeResult.expected}{q.unit ? ' ' + q.unit : ''}</strong>
          <p className="small"><Notation text={gradeResult.solution}/></p>
        </div>
      </div>}
    </div>}
  </aside>;
}

function ChunksEditor({ onChange, initialEdit, initialLevel }: {
  onChange: () => void; initialEdit: string | null; initialLevel: string | null;
}) {
  const [rev, setRev] = useState(0);
  const { data: chunks, error: chunksErr } = useResource<ManageChunkSummary[]>('/manage/chunks', rev);
  const { data: levels } = useResource<ManageLevel[]>('/manage/levels', rev);
  const { data: materials } = useResource<ManageMaterial[]>('/manage/materials', rev);

  const [viewMode, setViewMode] = useState<'split' | 'edit' | 'preview'>('split');
  const [filterLevel, setFilterLevel] = useState(initialLevel ?? '');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string>(initialEdit && initialEdit !== 'new' ? initialEdit : '');
  const [creating, setCreating] = useState(initialEdit === 'new');
  const [detail, setDetail] = useState<ManageChunk | null>(null);
  const [form, setForm] = useState({
    slug: '', level: initialLevel ?? '0', title: '', summary: '', formula: '', hint: '',
    position: '', pages: [] as { key: string; page: string }[],
    questions: [emptyQuestion()], force_new_revision: false,
  });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [groupTab, setGroupTab] = useState<'students' | 'works' | 'values'>('students');
  const [showNewGroup, setShowNewGroup] = useState(false);

  useEffect(() => {
    if (!chunks || creating) return;
    if (!selected && chunks.length) setSelected(chunks[0].slug);
  }, [chunks, selected, creating]);

  useEffect(() => {
    if (creating || !selected) return;
    let active = true;
    api<ManageChunk>('/manage/chunks/' + encodeURIComponent(selected)).then(data => {
      if (!active) return;
      setDetail(data);
      setForm({
        slug: data.slug, level: data.level, title: data.title, summary: data.summary,
        formula: data.formula, hint: data.hint, position: String(data.position),
        pages: Object.entries(data.pages).map(([key, page]) => ({ key, page: String(page) })),
        questions: data.questions.map(q => ({ ...q })), force_new_revision: false,
      });
    }).catch(() => {});
    return () => { active = false; };
  }, [selected, creating, rev]);

  if (!chunks || !levels || !materials) return <Loading error={chunksErr}/>;

  const visible = chunks.filter(c =>
    (!filterLevel || c.level === filterLevel) &&
    (c.title.toLowerCase().includes(search.trim().toLowerCase()) || c.slug.includes(search.trim().toLowerCase()))
  );

  function startNew() {
    setCreating(true);
    setSelected('');
    setDetail(null);
    setMsg(null);
    setForm({
      slug: '', level: filterLevel || levels![0]?.id || '0', title: '', summary: '', formula: '',
      hint: '', position: String(chunks!.length + 1), pages: [], questions: [emptyQuestion()], force_new_revision: false,
    });
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setMsg(null);
    const pagesObj: Record<string, number> = {};
    for (const p of form.pages) {
      if (p.key) pagesObj[p.key] = Math.max(1, Number(p.page) || 1);
    }
    const payload = {
      level: form.level, title: form.title, summary: form.summary, formula: form.formula,
      pages: pagesObj, hint: form.hint, position: form.position.trim() ? Number(form.position) : null,
      questions: form.questions,
    };
    try {
      if (creating) {
        const res = await api<ManageChunk & { new_revision: boolean }>('/manage/chunks', 'POST', { slug: form.slug, ...payload });
        setCreating(false);
        setSelected(res.slug);
        setMsg({ kind: 'ok', text: `Блок «${res.title}» (${res.slug}) создан.` });
      } else {
        const res = await api<ManageChunk & { new_revision: boolean }>('/manage/chunks/' + encodeURIComponent(selected), 'PUT', {
          ...payload, force_new_revision: form.force_new_revision,
        });
        setMsg({
          kind: 'ok',
          text: res.new_revision
            ? `Сохранена новая редакция ${res.revision} блока «${res.title}» (предыдущие попытки сохранены в архиве).`
            : `Блок «${res.title}» обновлён (редакция ${res.revision}).`,
        });
      }
      setRev(r => r + 1);
      onChange();
    } catch (err) {
      setMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Ошибка сохранения блока.' });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (creating || !selected || busy) return;
    if (!window.confirm(`Убрать блок «${form.title}» (${selected}) из активного курса?`)) return;
    setBusy(true);
    setMsg(null);
    try {
      await api('/manage/chunks/' + encodeURIComponent(selected), 'DELETE');
      setSelected('');
      setDetail(null);
      setRev(r => r + 1);
      onChange();
      setMsg({ kind: 'ok', text: `Блок «${selected}» убран из активного курса.` });
    } catch (err) {
      setMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Не удалось удалить блок.' });
    } finally {
      setBusy(false);
    }
  }

  const editorForm = <form className="card studio-form" onSubmit={save}>
    <div className="studio-subhead">
      <h2>{creating ? 'Новый учебный блок' : `${form.title || selected} (ред. ${detail?.revision ?? 1})`}</h2>
      {!creating && selected && <div className="button-row">
        <Link className="button secondary sm" to={'/teacher/course/' + selected}>На сайте</Link>
        <button type="button" className="button secondary sm studio-danger" disabled={busy} onClick={remove}>
          <Trash2 size={15}/> Убрать
        </button>
      </div>}
    </div>

    {!creating && detail && <div className={'studio-banner ' + (detail.has_attempts ? 'warn' : '')}>
      {detail.has_attempts
        ? `По редакции ${detail.revision} уже есть попытки студентов. Сохранение создаст редакцию ${detail.revision + 1}, не затрагивая архив.`
        : `По редакции ${detail.revision} попыток ещё нет — правка обновит текущую редакцию на месте.`}
    </div>}

    <div className="studio-row">
      <label>Код блока (slug)
        <input required disabled={!creating} maxLength={80} placeholder="например, transient-op" value={form.slug}
          onChange={e => setForm({ ...form, slug: e.target.value.toLowerCase() })}/>
      </label>
      <label>Раздел курса
        <select value={form.level} onChange={e => setForm({ ...form, level: e.target.value })}>
          {levels.map(l => <option key={l.id} value={l.id}>{l.id} · {l.title}</option>)}
        </select>
      </label>
      <label>Позиция
        <input type="number" min={1} max={9999} value={form.position}
          onChange={e => setForm({ ...form, position: e.target.value })}/>
      </label>
    </div>

    <label>Заголовок блока
      <input required maxLength={200} value={form.title} onChange={e => setForm({ ...form, title: e.target.value })}/>
    </label>
    <label>Краткая теория / пояснение
      <textarea required rows={3} maxLength={4000} value={form.summary} onChange={e => setForm({ ...form, summary: e.target.value })}/>
    </label>
    <label>Формула (LaTeX для KaTeX)
      <input maxLength={2000} placeholder="например, I = \frac{U}{R}" value={form.formula}
        onChange={e => setForm({ ...form, formula: e.target.value })}/>
    </label>
    <label>Подсказка к заданиям
      <textarea required rows={2} maxLength={2000} value={form.hint} onChange={e => setForm({ ...form, hint: e.target.value })}/>
    </label>

    <div className="studio-subcard">
      <div className="studio-subhead">
        <strong>Ссылки на страницы материалов</strong>
        <button type="button" className="button secondary sm" onClick={() => {
          const unused = materials.find(m => !form.pages.some(p => p.key === m.key));
          if (unused) setForm({ ...form, pages: [...form.pages, { key: unused.key, page: '1' }] });
        }}><Plus size={14}/> Добавить источник</button>
      </div>
      {form.pages.map((p, idx) => <div key={idx} className="studio-inline">
        <select value={p.key} onChange={e => {
          const pages = [...form.pages];
          pages[idx] = { ...p, key: e.target.value };
          setForm({ ...form, pages });
        }}>
          {materials.map(m => <option key={m.key} value={m.key}>{m.code} · {m.title} (до {m.pages} стр.)</option>)}
        </select>
        <input type="number" min={1} max={materials.find(m => m.key === p.key)?.pages ?? 9999} value={p.page}
          onChange={e => {
            const pages = [...form.pages];
            pages[idx] = { ...p, page: e.target.value };
            setForm({ ...form, pages });
          }}/>
        <button type="button" className="button secondary sm" aria-label="Убрать источник"
          onClick={() => setForm({ ...form, pages: form.pages.filter((_, i) => i !== idx) })}><Trash2 size={14}/></button>
      </div>)}
    </div>

    <div className="studio-subcard">
      <div className="studio-subhead">
        <strong>Вопросы самопроверки ({form.questions.length})</strong>
        <button type="button" className="button secondary sm"
          onClick={() => setForm({ ...form, questions: [...form.questions, emptyQuestion()] })}>
          <Plus size={14}/> Добавить вопрос
        </button>
      </div>
      {form.questions.map((q, qi) => {
        const isChoice = q.choices.length > 0;
        const setQ = (patch: Partial<typeof q>) => {
          const questions = [...form.questions];
          questions[qi] = { ...q, ...patch };
          setForm({ ...form, questions });
        };
        return <div key={qi} className="card studio-form" style={{ padding: '.95rem' }}>
          <div className="studio-subhead">
            <strong>Вариант вопроса № {qi + 1}</strong>
            <div className="button-row">
              <select aria-label="Тип вопроса" style={{ width: 'auto' }} value={isChoice ? 'choice' : 'number'} onChange={e => {
                if (e.target.value === 'choice') setQ({ choices: ['Вариант 1', 'Вариант 2', 'Вариант 3'], answer: 'Вариант 1', unit: '', tolerance: '0' });
                else setQ({ choices: [], answer: '', unit: '', tolerance: '0' });
              }}>
                <option value="number">Числовой ответ</option>
                <option value="choice">Выбор варианта</option>
              </select>
              {form.questions.length > 1 && <button type="button" className="button secondary sm studio-danger"
                onClick={() => setForm({ ...form, questions: form.questions.filter((_, i) => i !== qi) })}>
                <Trash2 size={14}/>
              </button>}
            </div>
          </div>
          <label>Условие задачи
            <textarea required rows={2} value={q.prompt} onChange={e => setQ({ prompt: e.target.value })}/>
          </label>
          {isChoice ? <div className="stack">
            <div className="studio-subhead">
              <small className="muted">Отметьте верный вариант</small>
              <button type="button" className="button secondary sm" onClick={() => setQ({ choices: [...q.choices, `Вариант ${q.choices.length + 1}`] })}>
                <Plus size={13}/> Вариант
              </button>
            </div>
            {q.choices.map((opt, oi) => <div key={oi} className="studio-choice">
              <input type="radio" name={`ans-${qi}`} checked={q.answer === opt} onChange={() => setQ({ answer: opt })}/>
              <input required value={opt} onChange={e => {
                const choices = [...q.choices];
                const wasAnswer = q.answer === opt;
                choices[oi] = e.target.value;
                setQ({ choices, answer: wasAnswer ? e.target.value : q.answer });
              }}/>
              {q.choices.length > 2 && <button type="button" className="button secondary sm"
                onClick={() => {
                  const choices = q.choices.filter((_, i) => i !== oi);
                  setQ({ choices, answer: choices.includes(q.answer) ? q.answer : choices[0] });
                }}><Trash2 size={13}/></button>}
            </div>)}
          </div> : <div className="studio-row">
            <label>Эталонный ответ
              <input required placeholder="например, 12.5" value={q.answer} onChange={e => setQ({ answer: e.target.value })}/>
            </label>
            <label>Единица измерения
              <input placeholder="например, А, В, Ом" value={q.unit} onChange={e => setQ({ unit: e.target.value })}/>
            </label>
            <label>Допуск (±)
              <input placeholder="0" value={q.tolerance} onChange={e => setQ({ tolerance: e.target.value })}/>
            </label>
          </div>}
          <label>Разбор / объяснение ответа
            <textarea required rows={2} value={q.solution} onChange={e => setQ({ solution: e.target.value })}/>
          </label>
        </div>;
      })}
    </div>

    {!creating && detail && !detail.has_attempts && <label className="studio-check-row">
      <input type="checkbox" checked={form.force_new_revision}
        onChange={e => setForm({ ...form, force_new_revision: e.target.checked })}/>
      <span>Выпустить новую редакцию принудительно (revision + 1)</span>
    </label>}

    {msg && <div className={'studio-banner ' + (msg.kind === 'ok' ? 'ok' : 'warn')} role="status">{msg.text}</div>}
    <div className="button-row">
      <button className="button primary" disabled={busy}><Save size={16}/> {busy ? 'Сохранение…' : creating ? 'Создать блок' : 'Сохранить изменения'}</button>
    </div>
  </form>;

  const previewNode = <ChunkStudentPreview title={form.title} level={form.level} summary={form.summary}
    formula={form.formula} hint={form.hint} pages={form.pages} materials={materials} questions={form.questions}/>;

  return <div className="studio-grid">
    <section className="card stack">
      <div className="studio-subhead">
        <h2>Блоки ({visible.length})</h2>
        <button type="button" className="button primary sm" onClick={startNew}><Plus size={15}/> Новый</button>
      </div>
      <select aria-label="Фильтр по разделу" value={filterLevel} onChange={e => setFilterLevel(e.target.value)}>
        <option value="">Все разделы</option>
        {levels.map(l => <option key={l.id} value={l.id}>{l.id} · {l.short}</option>)}
      </select>
      <input type="search" placeholder="Поиск по названию или коду" value={search} onChange={e => setSearch(e.target.value)}/>
      <div className="studio-list">
        {visible.map(c => <button key={c.slug} type="button" className="studio-item"
          aria-current={!creating && selected === c.slug ? 'true' : undefined}
          onClick={() => { setCreating(false); setSelected(c.slug); setMsg(null); }}>
          <strong>{c.level} · {c.title}</strong>
          <small>{c.slug} · ред. {c.revision} · вопр.: {c.question_count}{c.has_attempts ? ' · есть попытки' : ''}</small>
        </button>)}
      </div>
    </section>

    <div className="stack">
      <div className="studio-subhead">
        <div className="segmented" aria-label="Режим редактора блока">
          <button type="button" aria-pressed={viewMode === 'split'} onClick={() => setViewMode('split')}>Рядом</button>
          <button type="button" aria-pressed={viewMode === 'edit'} onClick={() => setViewMode('edit')}>Редактор</button>
          <button type="button" aria-pressed={viewMode === 'preview'} onClick={() => setViewMode('preview')}>Предпросмотр</button>
        </div>
      </div>

      {viewMode === 'split' ? <div className="studio-split">
        {editorForm}
        {previewNode}
      </div> : viewMode === 'edit' ? editorForm : previewNode}
    </div>
  </div>;
}

function nextMaterialDefaults(materials: ManageMaterial[], kind: ManageMaterial['kind']) {
  const prefix = kind === 'lecture' ? 'l' : kind === 'practice' ? 'p' : 'lr';
  const codePrefix = kind === 'lecture' ? 'Л' : kind === 'practice' ? 'ПЗ ' : 'ЛР ';
  const existingKeys = new Set(materials.map(m => m.key.toLowerCase()));
  let num = materials.filter(m => m.kind === kind).length + 1;
  while (existingKeys.has(`${prefix}${num}`)) num += 1;
  return {
    key: `${prefix}${num}`,
    code: `${codePrefix}${num}`,
    position: String(materials.length + 1),
  };
}

function MaterialsEditor({ onChange, initialEdit }: { onChange: () => void; initialEdit: string | null }) {
  const [rev, setRev] = useState(0);
  const { data: materials, error } = useResource<ManageMaterial[]>('/manage/materials', rev);
  const [kindFilter, setKindFilter] = useState<'all' | ManageMaterial['kind']>('all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string>(initialEdit && initialEdit !== 'new' ? initialEdit : '');
  const [creating, setCreating] = useState(initialEdit === 'new');
  const [pendingPdf, setPendingPdf] = useState<File | null>(null);
  const [form, setForm] = useState({
    key: '', code: '', kind: 'lecture' as ManageMaterial['kind'], title: '', summary: '',
    pages: '1', teacher_only: false, origin_url: '', position: '', sections: [] as Section[],
  });
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [groupTab, setGroupTab] = useState<'students' | 'works' | 'values'>('students');
  const [showNewGroup, setShowNewGroup] = useState(false);

  useEffect(() => {
    if (!materials || creating) return;
    const found = materials.find(m => m.key === selected) ?? materials[0];
    if (found) {
      setSelected(found.key);
      setPendingPdf(null);
      setForm({
        key: found.key, code: found.code, kind: found.kind, title: found.title,
        summary: found.summary, pages: String(found.pages), teacher_only: found.teacher_only,
        origin_url: found.origin_url, position: String(found.position), sections: found.sections.map(s => ({ ...s })),
      });
    }
  }, [materials, selected, creating]);

  if (!materials) return <Loading error={error}/>;

  const current = materials.find(m => m.key === selected);
  const visibleMaterials = materials.filter(m => {
    if (kindFilter !== 'all' && m.kind !== kindFilter) return false;
    const q = query.trim().toLowerCase();
    return !q || (m.title + ' ' + m.code + ' ' + m.key).toLowerCase().includes(q);
  });

  function startNew(kind: ManageMaterial['kind'] = 'lecture') {
    const defaults = nextMaterialDefaults(materials!, kind);
    setCreating(true);
    setSelected('');
    setPendingPdf(null);
    setMsg(null);
    setForm({
      key: defaults.key, code: defaults.code, kind, title: '', summary: '', pages: '1',
      teacher_only: false, origin_url: '', position: defaults.position, sections: [],
    });
  }

  function changeCreateKind(nextKind: ManageMaterial['kind']) {
    if (!creating) {
      setForm({ ...form, kind: nextKind });
      return;
    }
    const defaults = nextMaterialDefaults(materials!, nextKind);
    setForm({ ...form, kind: nextKind, key: defaults.key, code: defaults.code });
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setMsg(null);
    const defaults = nextMaterialDefaults(materials!, form.kind);
    const resolvedKey = (form.key.trim() || defaults.key).toLowerCase();
    const resolvedCode = form.code.trim() || defaults.code;
    const body = {
      code: resolvedCode, kind: form.kind, title: form.title, summary: form.summary,
      pages: Math.max(1, Number(form.pages) || 1), teacher_only: form.teacher_only,
      origin_url: form.origin_url, position: form.position.trim() ? Number(form.position) : null,
      sections: form.sections,
    };
    try {
      if (creating) {
        const res = await api<ManageMaterial>('/manage/materials', 'POST', { key: resolvedKey, ...body });
        if (pendingPdf) {
          await apiUpload<ManageMaterial>('/manage/materials/' + encodeURIComponent(res.key) + '/pdf', pendingPdf);
          setMsg({ kind: 'ok', text: `${form.kind === 'lecture' ? 'Лекция' : 'Материал'} «${res.title}» добавлен вместе с PDF «${pendingPdf.name}».` });
          setPendingPdf(null);
        } else {
          setMsg({ kind: 'ok', text: `${form.kind === 'lecture' ? 'Лекция' : 'Материал'} «${res.title}» добавлен. PDF можно загрузить ниже.` });
        }
        setCreating(false);
        setSelected(res.key);
      } else {
        await api<ManageMaterial>('/manage/materials/' + encodeURIComponent(selected), 'PUT', body);
        setMsg({ kind: 'ok', text: `Изменения в «${body.title}» сохранены.` });
      }
      setRev(r => r + 1);
      onChange();
    } catch (err) {
      setMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Ошибка сохранения материала.' });
    } finally {
      setBusy(false);
    }
  }

  async function uploadPdf(file: File | undefined) {
    if (!file) return;
    if (creating) {
      setPendingPdf(file);
      setMsg({ kind: 'ok', text: `Выбран PDF «${file.name}» — он загрузится сразу после нажатия «Добавить».` });
      return;
    }
    if (!selected) return;
    setUploading(true);
    setMsg(null);
    try {
      await apiUpload<ManageMaterial>('/manage/materials/' + encodeURIComponent(selected) + '/pdf', file);
      setRev(r => r + 1);
      onChange();
      setMsg({ kind: 'ok', text: `PDF «${file.name}» загружен и привязан.` });
    } catch (err) {
      setMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Не удалось загрузить PDF.' });
    } finally {
      setUploading(false);
    }
  }

  async function remove() {
    if (creating || !selected || busy) return;
    const noun = form.kind === 'lecture' ? 'лекцию' : form.kind === 'practice' ? 'практику' : 'лабораторную';
    if (!window.confirm(`Удалить ${noun} «${form.title || form.code}»?`)) return;
    setBusy(true);
    setMsg(null);
    try {
      await api('/manage/materials/' + encodeURIComponent(selected), 'DELETE');
      setSelected('');
      setRev(r => r + 1);
      onChange();
      setMsg({ kind: 'ok', text: 'Материал удалён из курса.' });
    } catch (err) {
      setMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Не удалось удалить материал.' });
    } finally {
      setBusy(false);
    }
  }

  const kindNoun = form.kind === 'lecture' ? 'лекцию' : form.kind === 'practice' ? 'практику' : 'лабораторную';

  return <div className="stack">
    <section className="card stack">
      <div className="studio-subhead">
        <div className="segmented" aria-label="Фильтр по типу">
          <button type="button" aria-pressed={kindFilter === 'all'} onClick={() => setKindFilter('all')}>Все</button>
          <button type="button" aria-pressed={kindFilter === 'lecture'} onClick={() => setKindFilter('lecture')}>Лекции</button>
          <button type="button" aria-pressed={kindFilter === 'practice'} onClick={() => setKindFilter('practice')}>Практики</button>
          <button type="button" aria-pressed={kindFilter === 'lab'} onClick={() => setKindFilter('lab')}>Лаб.</button>
        </div>
        <div className="button-row">
          <input type="search" placeholder="Поиск…" value={query} onChange={e => setQuery(e.target.value)}
            style={{ width: '190px' }}/>
          <button type="button" className="button primary sm" onClick={() => startNew('lecture')}>
            <Plus size={15}/> Добавить лекцию
          </button>
        </div>
      </div>

      <div className="studio-top-pills" role="list" aria-label="Список материалов">
        {visibleMaterials.map(m => (
          <button
            key={m.key}
            type="button"
            className="studio-top-pill"
            aria-current={!creating && selected === m.key ? 'true' : undefined}
            onClick={() => { setCreating(false); setSelected(m.key); setPendingPdf(null); setMsg(null); }}
          >
            <strong>{m.code}</strong>
            <span>{m.title}</span>
          </button>
        ))}
        {!visibleMaterials.length && <span className="muted small">Ничего не найдено.</span>}
      </div>
    </section>

    <form className="card studio-form" onSubmit={save} style={{ maxWidth: '820px' }}>
      <div className="studio-subhead">
        <h2>{creating ? `Новая запись (${kindNoun})` : `${form.code} · ${form.title || 'Без названия'}`}</h2>
        {!creating && selected && (
          <button type="button" className="button secondary sm studio-danger" disabled={busy} onClick={remove}>
            <Trash2 size={15}/> Удалить
          </button>
        )}
      </div>

      <div className="studio-row">
        <label style={{ maxWidth: '210px' }}>Тип
          <select value={form.kind} onChange={e => changeCreateKind(e.target.value as ManageMaterial['kind'])}>
            <option value="lecture">Лекция</option>
            <option value="practice">Практика</option>
            <option value="lab">Лабораторная</option>
          </select>
        </label>
        <label style={{ flex: 1 }}>Название
          <input required maxLength={200} placeholder="Введите название"
            value={form.title} onChange={e => setForm({ ...form, title: e.target.value })}/>
        </label>
      </div>

      <div className="studio-subcard">
        <div className="studio-subhead">
          <div>
            <strong>PDF-файл</strong>
            <div className="muted small">
              {creating
                ? (pendingPdf ? `Выбран: ${pendingPdf.name}` : 'Можно выбрать сразу или загрузить позже')
                : (current?.has_pdf ? 'Файл прикреплён' : 'Пока без PDF')}
            </div>
          </div>
          <div className="button-row">
            {!creating && current?.href && (
              <a className="button secondary sm" href={current.href} target="_blank" rel="noreferrer">
                <FileText size={14}/> Открыть PDF ↗
              </a>
            )}
            <label className="button secondary sm" style={{ cursor: 'pointer' }}>
              <FileUp size={14}/> {uploading ? 'Загрузка…' : creating ? (pendingPdf ? 'Другой файл' : 'Выбрать PDF') : (current?.has_pdf ? 'Заменить PDF' : 'Загрузить PDF')}
              <input type="file" accept="application/pdf" hidden disabled={uploading}
                onChange={e => { uploadPdf(e.target.files?.[0]); e.target.value = ''; }}/>
            </label>
            {creating && pendingPdf && (
              <button type="button" className="button subtle sm" onClick={() => setPendingPdf(null)}>Убрать</button>
            )}
          </div>
        </div>
      </div>

      <label className="studio-check-row">
        <input type="checkbox" checked={form.teacher_only}
          onChange={e => setForm({ ...form, teacher_only: e.target.checked })}/>
        <span>Скрыть PDF от студентов</span>
      </label>

      {msg && <div className={'studio-banner ' + (msg.kind === 'ok' ? 'ok' : 'warn')} role="status">{msg.text}</div>}

      <div className="button-row">
        <button className="button primary" disabled={busy}>
          <Save size={16}/> {busy ? 'Сохранение…' : creating ? `Добавить ${kindNoun}` : 'Сохранить'}
        </button>
      </div>
    </form>
  </div>;
}

function VariantParamsForm({ topology, value, onChange }: {
  topology: string; value: VariantParameters; onChange: (next: VariantParameters) => void;
}) {
  const numInput = (label: string, val: number, setter: (n: number) => void, opts?: { min?: number; max?: number }) => (
    <label>{label}
      <input type="number" step="any" min={opts?.min} max={opts?.max} required value={Number.isFinite(val) ? val : 0}
        onChange={e => setter(Number(e.target.value))}/>
    </label>
  );

  if (topology === 'star_neutral') {
    const phases = value.phases ?? defaultParamsFor('star_neutral').phases;
    return <>
      <div className="studio-row">
        {numInput('Линейное напряжение Uл, В', value.line_voltage ?? 380, n => onChange({ ...value, line_voltage: n }), { min: 0.01 })}
        {numInput('Сопротивление нейтрали Rₙ, Ом', value.neutral_resistance ?? 2, n => onChange({ ...value, neutral_resistance: n }), { min: 0.01 })}
      </div>
      <div className="studio-subcard">
        <strong>Параметры фаз нагрузки (Ом)</strong>
        {(['A', 'B', 'C'] as const).map(ph => <div key={ph} className="phase-row">
          <span className="phase-tag">{ph}</span>
          {numInput('R', phases[ph].r, n => onChange({ ...value, phases: { ...phases, [ph]: { ...phases[ph], r: n } } }), { min: 0.01 })}
          {numInput('X_L', phases[ph].xl, n => onChange({ ...value, phases: { ...phases, [ph]: { ...phases[ph], xl: n } } }), { min: 0 })}
          {numInput('X_C', phases[ph].xc, n => onChange({ ...value, phases: { ...phases, [ph]: { ...phases[ph], xc: n } } }), { min: 0 })}
        </div>)}
      </div>
    </>;
  }

  if (topology === 'delta_load') {
    const branches = value.branches ?? defaultParamsFor('delta_load').branches;
    return <>
      {numInput('Линейное напряжение Uл, В', value.line_voltage ?? 220, n => onChange({ ...value, line_voltage: n }), { min: 0.01 })}
      <div className="studio-subcard">
        <strong>Ветви треугольника (Ом)</strong>
        {(['AB', 'BC', 'CA'] as const).map(br => <div key={br} className="phase-row">
          <span className="phase-tag">{br}</span>
          {numInput('R', branches[br].r, n => onChange({ ...value, branches: { ...branches, [br]: { ...branches[br], r: n } } }), { min: 0 })}
          {numInput('X_L', branches[br].xl, n => onChange({ ...value, branches: { ...branches, [br]: { ...branches[br], xl: n } } }), { min: 0 })}
          {numInput('X_C', branches[br].xc, n => onChange({ ...value, branches: { ...branches, [br]: { ...branches[br], xc: n } } }), { min: 0 })}
        </div>)}
      </div>
    </>;
  }

  if (topology === 'harmonic_signal') {
    return <div className="studio-row">
      {numInput('Напряжение U, В', value.u_rms ?? 10, n => onChange({ ...value, u_rms: n }), { min: 0.01 })}
      {numInput('Частота f, кГц', value.f_khz ?? 5, n => onChange({ ...value, f_khz: n }), { min: 0.001 })}
      {numInput('Начальная фаза ψᵤ, °', value.psi_u ?? 0, n => onChange({ ...value, psi_u: n }), { min: -180, max: 180 })}
      {numInput('Re I, А', value.i_re ?? 3, n => onChange({ ...value, i_re: n }))}
      {numInput('Im I, А', value.i_im ?? 4, n => onChange({ ...value, i_im: n }))}
      {numInput('Период тока Tᵢ, мкс', value.t_us ?? 100, n => onChange({ ...value, t_us: n }), { min: 0.01 })}
    </div>;
  }

  if (topology === 'parallel_rlc_bridge') {
    const def = defaultParamsFor('parallel_rlc_bridge');
    return <>
      <div className="studio-row">
        {numInput('Re U, В', value.u_re ?? 100, n => onChange({ ...value, u_re: n }))}
        {numInput('Im U, В', value.u_im ?? 0, n => onChange({ ...value, u_im: n }))}
      </div>
      <div className="studio-subcard">
        <strong>Участки ветвей Z₁…Z₄ (Ом)</strong>
        {(['z1', 'z2', 'z3', 'z4'] as const).map(k => {
          const item = value[k] ?? def[k];
          return <div key={k} className="phase-row">
            <span className="phase-tag">{k.toUpperCase()}</span>
            {numInput('R', item.r, n => onChange({ ...value, [k]: { ...item, r: n } }), { min: 0 })}
            {numInput('X_L', item.xl, n => onChange({ ...value, [k]: { ...item, xl: n } }), { min: 0 })}
            {numInput('X_C', item.xc, n => onChange({ ...value, [k]: { ...item, xc: n } }), { min: 0 })}
          </div>;
        })}
      </div>
    </>;
  }

  if (topology === 'transient_first_order') {
    return <div className="studio-row">
      {numInput('ЭДС E, В', value.emf ?? 1000, n => onChange({ ...value, emf: n }), { min: 0.01 })}
      {numInput('R₁, Ом', value.r1 ?? 2, n => onChange({ ...value, r1: n }), { min: 0.01 })}
      {numInput('R₂, Ом', value.r2 ?? 3, n => onChange({ ...value, r2: n }), { min: 0.01 })}
      {numInput('R₃, Ом', value.r3 ?? 6, n => onChange({ ...value, r3: n }), { min: 0.01 })}
      {numInput('L, Гн', value.l_h ?? 5, n => onChange({ ...value, l_h: n }), { min: 0.001 })}
    </div>;
  }

  if (topology === 'lab1_measurements') {
    return <>
      <div className="studio-row">
        <label>Номер варианта N
          <input type="number" min={1} max={200} step={1} required value={value.n_var ?? 1}
            onChange={e => onChange({ ...value, n_var: Math.round(Number(e.target.value)) })}/>
        </label>
        {numInput('ЭДС DC E, В', value.e_dc ?? 6, n => onChange({ ...value, e_dc: n }), { min: 0.01 })}
        {numInput('Сопротивление Rᵥ, Ом', value.r_v ?? 2000, n => onChange({ ...value, r_v: n }), { min: 1 })}
      </div>
      <div className="studio-subcard">
        <strong>Замеры ветви R₁L</strong>
        <div className="studio-row">
          {numInput('U_RL, В', value.u_rl ?? 10, n => onChange({ ...value, u_rl: n }), { min: 0.01 })}
          {numInput('I_RL, мА', value.i_rl_ma ?? 200, n => onChange({ ...value, i_rl_ma: n }), { min: 0.01 })}
          {numInput('P_RL, Вт', value.p_rl ?? 1, n => onChange({ ...value, p_rl: n }), { min: 0.001 })}
          {numInput('f_RL, кГц', value.f_rl_khz ?? 1, n => onChange({ ...value, f_rl_khz: n }), { min: 0.001 })}
        </div>
      </div>
      <div className="studio-subcard">
        <strong>Замеры ветви R₂C</strong>
        <div className="studio-row">
          {numInput('U_RC, В', value.u_rc ?? 12, n => onChange({ ...value, u_rc: n }), { min: 0.01 })}
          {numInput('I_RC, мА', value.i_rc_ma ?? 300, n => onChange({ ...value, i_rc_ma: n }), { min: 0.01 })}
          {numInput('P_RC, Вт', value.p_rc ?? 2, n => onChange({ ...value, p_rc: n }), { min: 0.001 })}
          {numInput('f_RC, кГц', value.f_rc_khz ?? 10, n => onChange({ ...value, f_rc_khz: n }), { min: 0.001 })}
        </div>
      </div>
    </>;
  }

  if (topology === 'lab8_resonance') {
    return <>
      {numInput('Входное напряжение U, В', value.u_rms ?? 10, n => onChange({ ...value, u_rms: n }), { min: 0.01 })}
      <div className="studio-subcard">
        <strong>Последовательный контур (РН)</strong>
        <div className="studio-row">
          {numInput('R₁, Ом', value.r1 ?? 5, n => onChange({ ...value, r1: n }), { min: 0.01 })}
          {numInput('L₁, мГн', value.l1_mh ?? 50, n => onChange({ ...value, l1_mh: n }), { min: 0.01 })}
          {numInput('C₁, мкФ', value.c1_uf ?? 100, n => onChange({ ...value, c1_uf: n }), { min: 0.01 })}
        </div>
      </div>
      <div className="studio-subcard">
        <strong>Параллельный контур (РТ)</strong>
        <div className="studio-row">
          {numInput('R₂ (катушка), Ом', value.r2 ?? 2, n => onChange({ ...value, r2: n }), { min: 0.01 })}
          {numInput('R₃ (конд.), Ом', value.r3 ?? 1, n => onChange({ ...value, r3: n }), { min: 0.01 })}
          {numInput('L₂, мГн', value.l2_mh ?? 20, n => onChange({ ...value, l2_mh: n }), { min: 0.01 })}
          {numInput('C₂, мкФ', value.c2_uf ?? 50, n => onChange({ ...value, c2_uf: n }), { min: 0.01 })}
        </div>
      </div>
    </>;
  }

  if (topology === 'lab14_transients') {
    return <div className="studio-row">
      {numInput('Напряжение U, В', value.u_dc ?? 4, n => onChange({ ...value, u_dc: n }), { min: 0.01 })}
      {numInput('Индуктивность L, мГн', value.l_mh ?? 40, n => onChange({ ...value, l_mh: n }), { min: 0.01 })}
      {numInput('Ёмкость C, мкФ', value.c_uf ?? 4, n => onChange({ ...value, c_uf: n }), { min: 0.01 })}
      {numInput('Коэффициент k = R/Rкр (< 1)', value.k_damp ?? 0.15, n => onChange({ ...value, k_damp: n }), { min: 0.01, max: 0.99 })}
    </div>;
  }

  return <p className="muted small">Неизвестная топология: {topology}</p>;
}

function VariantsEditor({ onChange }: { onChange: () => void }) {
  const [rev, setRev] = useState(0);
  const { data: versions, error } = useResource<ManageTestVersion[]>('/manage/test-versions', rev);
  const [tvId, setTvId] = useState('');
  const [subTab, setSubTab] = useState<'variants' | 'method'>('variants');
  const [variantData, setVariantData] = useState<{ test_version: ManageTestVersion; variants: ManageVariant[] } | null>(null);
  const [selectedNum, setSelectedNum] = useState<number>(1);
  const [creatingVar, setCreatingVar] = useState(false);
  const [varForm, setVarForm] = useState<VariantParameters>(defaultParamsFor('star_neutral'));
  const [varNumber, setVarNumber] = useState('');
  const [tvForm, setTvForm] = useState<{ title: string; intro: string; steps: { key: string; number: number; title: string; methodText: string }[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [groupTab, setGroupTab] = useState<'students' | 'works' | 'values'>('students');
  const [showNewGroup, setShowNewGroup] = useState(false);

  useEffect(() => {
    if (!versions?.length) return;
    const picked = versions.find(v => v.id === tvId) ?? versions[0];
    setTvId(picked.id);
    setTvForm({
      title: picked.title,
      intro: picked.schema.intro,
      steps: picked.schema.steps.map(s => ({ key: s.key, number: s.number, title: s.title, methodText: (s.method ?? []).join('\n') })),
    });
  }, [versions, tvId]);

  useEffect(() => {
    if (!tvId) return;
    let active = true;
    api<{ test_version: ManageTestVersion; variants: ManageVariant[] }>(`/manage/test-versions/${tvId}/variants`)
      .then(data => {
        if (!active) return;
        setVariantData(data);
        if (!creatingVar && data.variants.length) {
          const picked = data.variants.find(v => v.number === selectedNum) ?? data.variants[0];
          setSelectedNum(picked.number);
          setVarForm(structuredClone(picked.parameters));
        }
      }).catch(() => {});
    return () => { active = false; };
  }, [tvId, rev]);

  if (!versions) return <Loading error={error}/>;

  const currentVersion = versions.find(v => v.id === tvId) ?? versions[0];
  const currentTopology = variantData?.test_version.schema.topology ?? currentVersion?.schema.topology ?? 'star_neutral';
  const variants = variantData?.variants ?? [];
  const currentVar = creatingVar ? null : variants.find(v => v.number === selectedNum) ?? variants[0] ?? null;

  function pickTestVersion(nextId: string) {
    const nextTv = versions!.find(v => v.id === nextId);
    const nextTopo = nextTv?.schema.topology ?? 'star_neutral';
    setTvId(nextId);
    setCreatingVar(false);
    setSelectedNum(1);
    setVariantData(null);
    setVarForm(defaultParamsFor(nextTopo));
    setMsg(null);
  }

  function pickVariant(v: ManageVariant) {
    setCreatingVar(false);
    setSelectedNum(v.number);
    setVarForm(structuredClone(v.parameters));
    setMsg(null);
  }

  function startNewVariant() {
    setCreatingVar(true);
    setVarNumber(String((variants.at(-1)?.number ?? 0) + 1));
    setVarForm(currentVar ? structuredClone(currentVar.parameters) : defaultParamsFor(currentTopology));
    setMsg(null);
  }

  async function saveVariant(e: FormEvent) {
    e.preventDefault();
    if (!tvId || busy) return;
    setBusy(true);
    setMsg(null);
    try {
      if (creatingVar) {
        const created = await api<ManageVariant>(`/manage/test-versions/${tvId}/variants`, 'POST', {
          number: varNumber.trim() ? Number(varNumber) : null,
          parameters: varForm,
        });
        setCreatingVar(false);
        setSelectedNum(created.number);
        setMsg({ kind: 'ok', text: `Вариант № ${created.number} создан и эталон пересчитан.` });
      } else if (currentVar) {
        const updated = await api<ManageVariant>(`/manage/variants/${currentVar.id}`, 'PUT', { parameters: varForm });
        setMsg({ kind: 'ok', text: `Вариант № ${updated.number} обновлён, эталонные значения пересчитаны.` });
      }
      setRev(r => r + 1);
    } catch (err) {
      setMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Не удалось сохранить вариант.' });
    } finally {
      setBusy(false);
    }
  }

  async function deleteVariant() {
    if (!currentVar || busy) return;
    if (!window.confirm(`Удалить вариант № ${currentVar.number}?`)) return;
    setBusy(true);
    setMsg(null);
    try {
      await api(`/manage/variants/${currentVar.id}`, 'DELETE');
      setSelectedNum(variants[0]?.number ?? 1);
      setRev(r => r + 1);
      setMsg({ kind: 'ok', text: `Вариант № ${currentVar.number} удалён.` });
    } catch (err) {
      setMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Не удалось удалить вариант.' });
    } finally {
      setBusy(false);
    }
  }

  async function saveMethod(e: FormEvent) {
    e.preventDefault();
    if (!tvForm || !tvId || busy) return;
    setBusy(true);
    setMsg(null);
    try {
      await api('/manage/test-versions/' + tvId, 'PUT', {
        title: tvForm.title,
        intro: tvForm.intro,
        steps: tvForm.steps.map(s => ({
          key: s.key, title: s.title, method: s.methodText.split('\n').map(l => l.trim()).filter(Boolean),
        })),
      });
      setRev(r => r + 1);
      onChange();
      setMsg({ kind: 'ok', text: 'Методика и формулировки расчётной работы сохранены.' });
    } catch (err) {
      setMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Ошибка сохранения методики.' });
    } finally {
      setBusy(false);
    }
  }

  const schemaSteps = variantData?.test_version.schema.steps ?? [];
  const totalFields = schemaSteps.reduce((acc, s) => acc + s.rows.reduce((ra, r) => ra + r.fields.length, 0), 0);
  const previewVariantObj = {
    number: creatingVar ? (Number(varNumber) || 1) : (currentVar?.number ?? 1),
    parameters: varForm,
  };

  return <div className="stack">
    <section className="card studio-form">
      <div className="studio-subhead">
        <label style={{ minWidth: '280px', flex: '1 1 280px' }}>Расчётная работа
          <select value={tvId} onChange={e => pickTestVersion(e.target.value)}>
            {versions.map(v => <option key={v.id} value={v.id}>{v.title} (ред. {v.revision})</option>)}
          </select>
        </label>
        <div className="segmented">
          <button type="button" aria-pressed={subTab === 'variants'} onClick={() => setSubTab('variants')}>Варианты ({variants.length})</button>
          <button type="button" aria-pressed={subTab === 'method'} onClick={() => setSubTab('method')}>Методика и шаги</button>
        </div>
      </div>
    </section>

    {msg && <div className={'studio-banner ' + (msg.kind === 'ok' ? 'ok' : 'warn')} role="status">{msg.text}</div>}

    {subTab === 'variants' ? <div className="stack">
      <section className="card stack">
        <div className="studio-subhead">
          <h2>Выбор варианта для просмотра и правки ({variants.length})</h2>
          <button type="button" className="button primary sm" onClick={startNewVariant}><Plus size={15}/> Добавить вариант</button>
        </div>
        <div className="variant-pills">
          {variants.map(v => <button key={v.id} type="button"
            className={'variant-pill' + (v.in_use ? ' used' : '')}
            aria-pressed={!creatingVar && currentVar?.number === v.number}
            title={v.in_use ? 'Уже выдан студенту' : 'Свободный вариант'}
            onClick={() => pickVariant(v)}>№ {v.number}</button>)}
        </div>
        <small className="muted">Пунктиром отмечены варианты, которые уже выданы студентам (редактирование возможно, удаление запрещено).</small>
      </section>

      <div className="studio-split">
        <form className="card studio-form" onSubmit={saveVariant}>
          <div className="studio-subhead">
            <h2>{creatingVar ? 'Новый вариант' : `Параметры варианта № ${currentVar?.number}`}</h2>
            {!creatingVar && currentVar && <button type="button" className="button secondary sm studio-danger"
              disabled={busy || currentVar.in_use} title={currentVar.in_use ? 'Вариант уже выдан студенту' : ''}
              onClick={deleteVariant}><Trash2 size={14}/> Удалить</button>}
          </div>

          {creatingVar && <label>Номер варианта
            <input type="number" min={1} max={10000} required value={varNumber} onChange={e => setVarNumber(e.target.value)}/>
          </label>}

          <VariantParamsForm topology={currentTopology} value={varForm} onChange={setVarForm}/>

          <button className="button primary" disabled={busy}>
            <Save size={16}/> {busy ? 'Сохранение…' : creatingVar ? 'Создать вариант' : 'Сохранить параметры'}
          </button>
        </form>

        <div className="stack">
          <VariantCard variant={previewVariantObj} topology={currentTopology}/>
          {currentVar?.reference && <section className="card stack">
            <div className="studio-subhead">
              <h3>Эталонные ответы ({totalFields} полей)</h3>
              <span className="badge success">{TOPOLOGY_RULES[currentTopology] ?? currentTopology}</span>
            </div>
            <div className="table-scroll" style={{ maxHeight: '460px' }}>
              <table className="ref-table">
                <thead><tr><th>Шаг и величина</th><th style={{ textAlign: 'right' }}>Эталон</th><th>Ед.</th></tr></thead>
                <tbody>
                  {schemaSteps.filter(s => s.rows.length > 0).flatMap(step =>
                    step.rows.flatMap(row => row.fields.map(field => <tr key={field.key}>
                      <td><small className="muted">Ш.{step.number} · <Notation text={row.label}/>:</small> {field.label}</td>
                      <td className="num">{currentVar.reference![field.key]?.toLocaleString('ru-RU', { maximumFractionDigits: 4 }) ?? '—'}</td>
                      <td>{field.unit}</td>
                    </tr>))
                  )}
                </tbody>
              </table>
            </div>
          </section>}
        </div>
      </div>
    </div> : tvForm && <div className="studio-split">
      <form className="card studio-form" onSubmit={saveMethod}>
        <h2>Формулировки расчётной работы</h2>
        <label>Название работы
          <input required maxLength={200} value={tvForm.title} onChange={e => setTvForm({ ...tvForm, title: e.target.value })}/>
        </label>
        <label>Вводное указание
          <textarea required rows={3} maxLength={4000} value={tvForm.intro} onChange={e => setTvForm({ ...tvForm, intro: e.target.value })}/>
        </label>
        {tvForm.steps.map((s, idx) => <div key={s.key} className="studio-subcard">
          <strong>Шаг {s.number} ({s.key})</strong>
          <label>Заголовок шага
            <input required value={s.title} onChange={e => {
              const steps = [...tvForm.steps];
              steps[idx] = { ...s, title: e.target.value };
              setTvForm({ ...tvForm, steps });
            }}/>
          </label>
          <label>Методика и формулы (по строке на формулу)
            <textarea rows={3} value={s.methodText} onChange={e => {
              const steps = [...tvForm.steps];
              steps[idx] = { ...s, methodText: e.target.value };
              setTvForm({ ...tvForm, steps });
            }}/>
          </label>
        </div>)}
        <button className="button primary" disabled={busy}><Save size={16}/> Сохранить методику расчёта</button>
      </form>

      <aside className="card studio-preview-card">
        <div className="studio-subhead">
          <strong>Предпросмотр методики</strong>
          <span className="badge">{tvForm.steps.length} шагов</span>
        </div>
        <TestOutline schema={{
          intro: tvForm.intro,
          steps: tvForm.steps.map((s, i) => ({
            ...(variantData?.test_version.schema.steps[i] ?? { rows: [] }),
            number: s.number, key: s.key, title: s.title,
            method: s.methodText.split('\n').map(l => l.trim()).filter(Boolean),
          })),
        }}/>
      </aside>
    </div>}
  </div>;
}

type AssignmentRunRow = {
  student_id: string;
  display_name: string;
  roster_number: number | null;
  run_id: string | null;
  variant_id: string | null;
  variant_number: number | null;
  parameters: VariantParameters | null;
  submitted: boolean;
};

type AssignmentRunsData = {
  assignment_id: string;
  test_version: ManageTestVersion;
  students: AssignmentRunRow[];
  variants: { id: string; number: number; parameters: VariantParameters; assigned_to: string | null }[];
};

function AssignmentValuesPanel({ group }: { group: ManageGroupDetail }) {
  const [assignmentId, setAssignmentId] = useState(group.assignments[0]?.id ?? '');
  const [rev, setRev] = useState(0);
  const { data, error } = useResource<AssignmentRunsData>(
    assignmentId ? `/manage/groups/${group.id}/assignments/${assignmentId}/runs` : null,
    rev,
  );
  const [editingStudentId, setEditingStudentId] = useState<string | null>(null);
  const [mode, setMode] = useState<'params' | 'pick'>('params');
  const [paramsForm, setParamsForm] = useState<VariantParameters>({});
  const [pickedVariantId, setPickedVariantId] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [groupTab, setGroupTab] = useState<'students' | 'works' | 'values'>('students');
  const [showNewGroup, setShowNewGroup] = useState(false);

  useEffect(() => {
    if (!group.assignments.some(a => a.id === assignmentId)) {
      setAssignmentId(group.assignments[0]?.id ?? '');
      setEditingStudentId(null);
    }
  }, [group.id, group.assignments, assignmentId]);

  if (!group.assignments.length) {
    return (
      <section className="card stack">
        <h3>Значения работ для студентов</h3>
        <p className="muted small" style={{ margin: 0 }}>
          Сначала назначьте группе хотя бы одну практику или лабораторную выше, чтобы задавать значения студентам.
        </p>
      </section>
    );
  }

  const topology = data?.test_version.schema.topology ?? 'star_neutral';

  function openEditor(row: AssignmentRunRow) {
    setEditingStudentId(row.student_id);
    setMsg(null);
    setMode('params');
    setParamsForm(row.parameters ? structuredClone(row.parameters) : defaultParamsFor(topology));
    const free = data?.variants.find(v => !v.assigned_to || v.assigned_to === row.student_id);
    setPickedVariantId(row.variant_id ?? free?.id ?? '');
  }

  async function saveStudentValues(studentId: string) {
    if (busy || !assignmentId) return;
    setBusy(true);
    setMsg(null);
    try {
      const payload = mode === 'pick'
        ? { variant_id: pickedVariantId }
        : { parameters: paramsForm };
      const res = await api<{ variant_number: number }>(
        `/manage/groups/${group.id}/assignments/${assignmentId}/students/${studentId}/variant`,
        'PUT',
        payload,
      );
      setMsg({ kind: 'ok', text: `Сохранено: назначен вариант № ${res.variant_number}.` });
      setEditingStudentId(null);
      setRev(r => r + 1);
    } catch (err) {
      setMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Не удалось сохранить значения.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card stack">
      <div className="studio-subhead">
        <div>
          <h3>Значения работ для студентов</h3>
          <p className="muted small" style={{ marginTop: '.15rem' }}>
            Выберите практику или лабораторную, чтобы назначить каждому студенту свой вариант или ввести точные исходные числа.
          </p>
        </div>
        <select
          aria-label="Выберите работу"
          style={{ width: 'auto', maxWidth: '100%' }}
          value={assignmentId}
          onChange={e => { setAssignmentId(e.target.value); setEditingStudentId(null); setMsg(null); }}
        >
          {group.assignments.map(a => (
            <option key={a.id} value={a.id}>{a.title} (ред. {a.revision})</option>
          ))}
        </select>
      </div>

      {msg && <div className={'studio-banner ' + (msg.kind === 'ok' ? 'ok' : 'warn')} role="status">{msg.text}</div>}
      {!data ? <Loading error={error}/> : (
        <div className="table-scroll">
          <table className="studio-table">
            <thead>
              <tr>
                <th>№</th>
                <th>Студент</th>
                <th>Вариант</th>
                <th>Статус</th>
                <th>Действие</th>
              </tr>
            </thead>
            <tbody>
              {data.students.map(row => (
                <tr key={row.student_id}>
                  <td>{row.roster_number ?? '—'}</td>
                  <td><strong>{row.display_name}</strong></td>
                  <td>{row.variant_number ? `№ ${row.variant_number}` : <span className="muted">не выдан</span>}</td>
                  <td>
                    {row.submitted
                      ? <span className="status submitted">Сдано</span>
                      : row.run_id
                        ? <span className="status in_progress">Выдан / в работе</span>
                        : <span className="status not_started">Не начато</span>}
                  </td>
                  <td>
                    <button
                      type="button"
                      className="button secondary sm"
                      onClick={() => editingStudentId === row.student_id ? setEditingStudentId(null) : openEditor(row)}
                    >
                      <Pencil size={13}/> {editingStudentId === row.student_id ? 'Скрыть' : row.variant_id ? 'Изменить значения' : 'Задать значения'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data && editingStudentId && (() => {
        const targetRow = data.students.find(s => s.student_id === editingStudentId);
        if (!targetRow) return null;
        return (
          <div className="studio-subcard">
            <div className="studio-subhead">
              <strong>
                {targetRow.display_name} · {data.test_version.title}
                {targetRow.variant_number ? ` (сейчас вариант № ${targetRow.variant_number})` : ''}
              </strong>
              <div className="segmented">
                <button type="button" aria-pressed={mode === 'params'} onClick={() => setMode('params')}>Ввести значения</button>
                <button type="button" aria-pressed={mode === 'pick'} onClick={() => setMode('pick')}>Выбрать готовый вариант</button>
              </div>
            </div>

            {mode === 'params' ? (
              <VariantParamsForm topology={topology} value={paramsForm} onChange={setParamsForm}/>
            ) : (
              <label>Свободный или текущий вариант
                <select value={pickedVariantId} onChange={e => setPickedVariantId(e.target.value)}>
                  {data.variants
                    .filter(v => !v.assigned_to || v.assigned_to === targetRow.student_id)
                    .map(v => <option key={v.id} value={v.id}>Вариант № {v.number}</option>)}
                </select>
              </label>
            )}

            <div className="button-row">
              <button type="button" className="button primary sm" disabled={busy || (mode === 'pick' && !pickedVariantId)}
                onClick={() => saveStudentValues(targetRow.student_id)}>
                <Save size={14}/> {busy ? 'Сохранение…' : 'Сохранить для студента'}
              </button>
              <button type="button" className="button secondary sm" onClick={() => setEditingStudentId(null)}>Отмена</button>
            </div>
          </div>
        );
      })()}
    </section>
  );
}

export function GroupsSettingsPanel({ activeGroup, onSelectGroup, onChange }: {
  activeGroup: Group; onSelectGroup?: (id: string) => void; onChange: () => void;
}) {
  const [rev, setRev] = useState(0);
  const { data: groups, error } = useResource<ManageGroupDetail[]>('/manage/groups', rev);
  const { data: versions } = useResource<ManageTestVersion[]>('/manage/test-versions', rev);
  const [managedId, setManagedId] = useState(activeGroup.id);
  const { data: students } = useResource<ManageStudent[]>(managedId ? `/manage/groups/${managedId}/students` : null, rev);

  const [newGroupCode, setNewGroupCode] = useState('');
  const [renameCode, setRenameCode] = useState('');
  const [studentQuery, setStudentQuery] = useState('');
  const [editStudent, setEditStudent] = useState<ManageStudent | null>(null);
  const [stForm, setStForm] = useState({ login: '', display_name: '', roster_number: '', password: '' });
  const [transferTarget, setTransferTarget] = useState<Record<string, string>>({});
  const [bulkMode, setBulkMode] = useState<'list' | 'count'>('list');
  const [bulkLines, setBulkLines] = useState('');
  const [bulkCount, setBulkCount] = useState('20');
  const [bulkPrefix, setBulkPrefix] = useState('Студент');
  const [bulkPassword, setBulkPassword] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkResult, setBulkResult] = useState<{
    created: { id: string; login: string; display_name: string; roster_number: number; password: string }[];
    skipped: { name: string; reason: string }[];
  } | null>(null);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [groupTab, setGroupTab] = useState<'students' | 'works' | 'values'>('students');
  const [showNewGroup, setShowNewGroup] = useState(false);

  useEffect(() => {
    if (!groups?.length) return;
    const found = groups.find(g => g.id === managedId) ?? groups.find(g => g.id === activeGroup.id) ?? groups[0];
    setManagedId(found.id);
    setRenameCode(found.code);
  }, [groups, managedId, activeGroup.id]);

  if (!groups) return <Loading error={error}/>;

  const selectedGroup = groups.find(g => g.id === managedId) ?? groups[0];
  const otherGroups = groups.filter(g => g.id !== selectedGroup?.id);

  async function addGroup(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    try {
      const created = await api<ManageGroupDetail>('/manage/groups', 'POST', { code: newGroupCode, assign_default: true });
      setNewGroupCode('');
      setManagedId(created.id);
      setRev(r => r + 1);
      onChange();
      setMsg({ kind: 'ok', text: `Группа «${created.code}» создана.` });
    } catch (err) {
      setMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Не удалось создать группу.' });
    }
  }

  async function renameGroup(e: FormEvent) {
    e.preventDefault();
    if (!selectedGroup) return;
    setMsg(null);
    try {
      await api('/manage/groups/' + selectedGroup.id, 'PUT', { code: renameCode });
      setRev(r => r + 1);
      onChange();
      setMsg({ kind: 'ok', text: `Группа переименована в «${renameCode}».` });
    } catch (err) {
      setMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Не удалось переименовать группу.' });
    }
  }

  async function removeGroup() {
    if (!selectedGroup) return;
    const prompt = selectedGroup.attempt_count > 0
      ? `В группе «${selectedGroup.code}» есть ответы (${selectedGroup.attempt_count}). Удалить группу со всеми занятиями и результатами?`
      : `Удалить группу «${selectedGroup.code}»?`;
    if (!window.confirm(prompt)) return;
    setMsg(null);
    try {
      const force = selectedGroup.attempt_count > 0 ? '?force=true' : '';
      await api('/manage/groups/' + selectedGroup.id + force, 'DELETE');
      const fallback = groups!.find(g => g.id !== selectedGroup.id);
      if (fallback) {
        setManagedId(fallback.id);
        onSelectGroup?.(fallback.id);
      }
      setRev(r => r + 1);
      onChange();
      setMsg({ kind: 'ok', text: `Группа «${selectedGroup.code}» удалена.` });
    } catch (err) {
      setMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Не удалось удалить группу.' });
    }
  }

  async function toggleAssignment(tv: ManageTestVersion) {
    if (!selectedGroup) return;
    setMsg(null);
    const existing = selectedGroup.assignments.find(a => a.test_version_id === tv.id);
    try {
      if (existing) {
        if (existing.run_count > 0 && !window.confirm(`По «${tv.title}» уже есть ${existing.run_count} прохождений. Снять назначение и удалить эти прохождения?`)) {
          return;
        }
        await api(`/manage/groups/${selectedGroup.id}/assignments/${existing.id}${existing.run_count ? '?force=true' : ''}`, 'DELETE');
        setMsg({ kind: 'ok', text: `Назначение «${tv.title}» снято с группы ${selectedGroup.code}.` });
      } else {
        await api(`/manage/groups/${selectedGroup.id}/assignments`, 'POST', { test_version_id: tv.id });
        setMsg({ kind: 'ok', text: `Работа «${tv.title}» назначена группе ${selectedGroup.code}.` });
      }
      setRev(r => r + 1);
      onChange();
    } catch (err) {
      setMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Ошибка изменения назначений.' });
    }
  }

  async function saveStudent(e: FormEvent) {
    e.preventDefault();
    if (!selectedGroup) return;
    setMsg(null);
    const body = {
      login: stForm.login,
      display_name: stForm.display_name,
      roster_number: stForm.roster_number.trim() ? Number(stForm.roster_number) : null,
      password: stForm.password.trim() || null,
    };
    try {
      if (editStudent) {
        await api(`/manage/groups/${selectedGroup.id}/students/${editStudent.id}`, 'PUT', body);
        setMsg({ kind: 'ok', text: `Студент «${body.display_name}» обновлён.` });
      } else {
        await api(`/manage/groups/${selectedGroup.id}/students`, 'POST', body);
        setMsg({ kind: 'ok', text: `Студент «${body.display_name}» добавлен в группу ${selectedGroup.code}.` });
      }
      setEditStudent(null);
      setStForm({ login: '', display_name: '', roster_number: '', password: '' });
      setRev(r => r + 1);
    } catch (err) {
      setMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Ошибка сохранения студента.' });
    }
  }

  async function deleteStudent(s: ManageStudent) {
    if (!selectedGroup) return;
    setMsg(null);
    const message = s.has_activity
      ? `У студента «${s.display_name}» есть попытки и результаты. Удалить его из группы вместе с ними?`
      : `Удалить студента «${s.display_name}» из группы?`;
    if (!window.confirm(message)) return;
    try {
      await api(`/manage/groups/${selectedGroup.id}/students/${s.id}${s.has_activity ? '?force=true' : ''}`, 'DELETE');
      if (editStudent?.id === s.id) {
        setEditStudent(null);
        setStForm({ login: '', display_name: '', roster_number: '', password: '' });
      }
      setRev(r => r + 1);
      setMsg({ kind: 'ok', text: `Студент «${s.display_name}» удалён.` });
    } catch (err) {
      setMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Не удалось удалить студента.' });
    }
  }

  async function transferStudent(s: ManageStudent) {
    if (!selectedGroup) return;
    const targetId = transferTarget[s.id] || otherGroups[0]?.id;
    if (!targetId) return;
    setMsg(null);
    try {
      await api(`/manage/groups/${selectedGroup.id}/students/${s.id}/transfer`, 'POST', {
        target_group_id: targetId, move: false,
      });
      const targetCode = groups!.find(g => g.id === targetId)?.code ?? '';
      setRev(r => r + 1);
      setMsg({ kind: 'ok', text: `Студент «${s.display_name}» добавлен в группу ${targetCode}.` });
    } catch (err) {
      setMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Не удалось перевести студента.' });
    }
  }

  async function generateBulkStudents(e: FormEvent) {
    e.preventDefault();
    if (!selectedGroup || bulkBusy) return;
    setBulkBusy(true);
    setMsg(null);
    try {
      const payload = bulkMode === 'list'
        ? {
            lines: bulkLines.split(/\r?\n/).map(l => l.trim()).filter(Boolean),
            password: bulkPassword.trim() || null,
          }
        : {
            count: Math.max(1, Math.min(100, Number(bulkCount) || 1)),
            prefix: bulkPrefix.trim() || 'Студент',
            password: bulkPassword.trim() || null,
          };
      const res = await api<{
        created: { id: string; login: string; display_name: string; roster_number: number; password: string }[];
        skipped: { name: string; reason: string }[];
      }>(`/manage/groups/${selectedGroup.id}/students/bulk`, 'POST', payload);
      setBulkResult(res);
      setBulkLines('');
      setRev(r => r + 1);
      onChange();
      setMsg({
        kind: 'ok',
        text: `Создано студентов: ${res.created.length}${res.skipped.length ? `, пропущено: ${res.skipped.length}` : ''}.`,
      });
    } catch (err) {
      setMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Не удалось сгенерировать список.' });
    } finally {
      setBulkBusy(false);
    }
  }

  function exportBulkCsv() {
    if (!bulkResult || !selectedGroup) return;
    const header = ['№', 'ФИО', 'Логин', 'Пароль'];
    const rows = bulkResult.created.map(s => [s.roster_number, s.display_name, s.login, s.password]);
    const csv = [header, ...rows]
      .map(r => r.map(v => `"${String(v).replaceAll('"', '""')}"`).join(';'))
      .join('\r\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `group-${selectedGroup.code}-logins.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const visibleStudents = (students ?? []).filter(s =>
    (s.display_name + ' ' + s.login + ' ' + (s.roster_number ?? '')).toLowerCase().includes(studentQuery.trim().toLowerCase())
  );

  return <div className="stack">
    <section className="card stack">
      <div className="studio-subhead">
        <div className="studio-top-pills" role="tablist" aria-label="Группы">
          {groups.map(g => (
            <button
              key={g.id}
              type="button"
              className="studio-top-pill"
              aria-current={selectedGroup?.id === g.id ? 'true' : undefined}
              onClick={() => { setManagedId(g.id); setEditStudent(null); setMsg(null); }}
            >
              <strong>{g.code}</strong>
              <span className="muted">{g.student_count} чел.</span>
            </button>
          ))}
        </div>
        <button type="button" className="button primary sm" onClick={() => setShowNewGroup(v => !v)}>
          <Plus size={15}/> Новая группа
        </button>
      </div>

      {showNewGroup && (
        <form className="studio-inline" style={{ gridTemplateColumns: 'minmax(0, 280px) auto auto' }} onSubmit={e => { addGroup(e); setShowNewGroup(false); }}>
          <input required maxLength={40} placeholder="Код группы (напр. TOE-DEMO-02)" value={newGroupCode}
            onChange={e => setNewGroupCode(e.target.value)}/>
          <button className="button primary sm">Создать</button>
          <button type="button" className="button secondary sm" onClick={() => setShowNewGroup(false)}>Отмена</button>
        </form>
      )}
    </section>

    {selectedGroup && <div className="stack">
      {msg && <div className={'studio-banner ' + (msg.kind === 'ok' ? 'ok' : 'warn')} role="status">{msg.text}</div>}

      <div className="segmented" style={{ width: 'fit-content' }} role="tablist" aria-label="Раздел группы">
        <button type="button" role="tab" aria-pressed={groupTab === 'students'} onClick={() => setGroupTab('students')}>
          Студенты ({students?.length ?? 0})
        </button>
        <button type="button" role="tab" aria-pressed={groupTab === 'works'} onClick={() => setGroupTab('works')}>
          ПЗ / ЛР / ЛК
        </button>
        <button type="button" role="tab" aria-pressed={groupTab === 'values'} onClick={() => setGroupTab('values')}>
          Ввод данных
        </button>
      </div>

      {groupTab === 'works' && versions && (
        <section className="card stack">
          <div className="studio-subhead">
            <h2>Работы для группы {selectedGroup.code}</h2>
            <span className="muted small">Включите нужные практики и лабораторные</span>
          </div>
          <div className="studio-assign-list">
            {versions.map(tv => {
              const assigned = selectedGroup.assignments.find(a => a.test_version_id === tv.id);
              return (
                <div key={tv.id} className="studio-assign-row">
                  <div className="studio-assign-info">
                    <strong>{tv.title}</strong>
                    <small className="muted">ред. {tv.revision}{assigned ? ` · прохождений: ${assigned.run_count}` : ''}</small>
                  </div>
                  <button
                    type="button"
                    className={'button sm studio-assign-btn ' + (assigned ? 'secondary studio-danger' : 'primary')}
                    onClick={() => toggleAssignment(tv)}
                  >
                    {assigned ? 'Снять' : 'Назначить'}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {groupTab === 'values' && <AssignmentValuesPanel group={selectedGroup}/>}

      {groupTab === 'students' && (
        <div className="stack">
          <section className="card stack">
            <div className="studio-subhead">
              <h2>Группа {selectedGroup.code}</h2>
              <div className="button-row">
                {onSelectGroup && selectedGroup.id !== activeGroup.id && (
                  <button type="button" className="button secondary sm" onClick={() => onSelectGroup(selectedGroup.id)}>
                    Сделать активной
                  </button>
                )}
                <button type="button" className="button secondary sm studio-danger" disabled={groups.length <= 1}
                  title={groups.length <= 1 ? 'Нельзя удалить единственную группу' : ''}
                  onClick={removeGroup}>
                  <Trash2 size={15}/> Удалить группу
                </button>
              </div>
            </div>
            <form className="studio-inline" style={{ gridTemplateColumns: 'minmax(0, 280px) auto' }} onSubmit={renameGroup}>
              <input required maxLength={40} value={renameCode} onChange={e => setRenameCode(e.target.value)} aria-label="Код группы"/>
              <button className="button secondary sm"><Check size={15}/> Переименовать</button>
            </form>
          </section>

          <section className="card stack">
            <div className="studio-subhead">
              <div>
                <h2>Сгенерировать список группы</h2>
                <p className="muted small" style={{ marginTop: '.15rem' }}>
                  Вставьте ФИО по строкам или укажите количество — логины и пароли создадутся сами.
                </p>
              </div>
              <div className="segmented">
                <button type="button" aria-pressed={bulkMode === 'list'} onClick={() => setBulkMode('list')}>Список ФИО</button>
                <button type="button" aria-pressed={bulkMode === 'count'} onClick={() => setBulkMode('count')}>По количеству</button>
              </div>
            </div>

            <form className="studio-subcard" onSubmit={generateBulkStudents}>
              {bulkMode === 'list' ? (
                <label>ФИО (по одному на строку)
                  <textarea rows={4} required placeholder={'Иванов Иван Иванович\nПетрова Анна Сергеевна'}
                    value={bulkLines} onChange={e => setBulkLines(e.target.value)}/>
                </label>
              ) : (
                <div className="studio-row">
                  <label>Сколько студентов
                    <input type="number" min={1} max={100} required value={bulkCount} onChange={e => setBulkCount(e.target.value)}/>
                  </label>
                  <label>Префикс
                    <input maxLength={60} value={bulkPrefix} onChange={e => setBulkPrefix(e.target.value)}/>
                  </label>
                </div>
              )}
              <label>Общий пароль (необязательно)
                <input type="text" maxLength={200} placeholder="минимум 6 символов" value={bulkPassword}
                  onChange={e => setBulkPassword(e.target.value)}/>
              </label>
              <button className="button primary sm" style={{ width: 'fit-content' }} disabled={bulkBusy}>
                <Plus size={15}/> {bulkBusy ? 'Создание…' : 'Сгенерировать'}
              </button>
            </form>

            {bulkResult && bulkResult.created.length > 0 && (
              <div className="studio-subcard">
                <div className="studio-subhead">
                  <strong>Создано: {bulkResult.created.length} чел. — сохраните логины и пароли</strong>
                  <button type="button" className="button secondary sm" onClick={exportBulkCsv}>Скачать CSV</button>
                </div>
                <div className="table-scroll">
                  <table className="studio-table">
                    <thead><tr><th>№</th><th>ФИО</th><th>Логин</th><th>Пароль</th></tr></thead>
                    <tbody>
                      {bulkResult.created.map(s => (
                        <tr key={s.id}>
                          <td>{s.roster_number}</td>
                          <td>{s.display_name}</td>
                          <td><code>{s.login}</code></td>
                          <td><code>{s.password}</code></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>

      <section className="card stack">
        <div className="studio-subhead">
          <h2>Студенты группы {selectedGroup.code} ({students?.length ?? 0})</h2>
          {editStudent && <button type="button" className="button secondary sm" onClick={() => {
            setEditStudent(null);
            setStForm({ login: '', display_name: '', roster_number: '', password: '' });
          }}>Отменить правку</button>}
        </div>

        <form className="studio-subcard" onSubmit={saveStudent}>
          <strong>{editStudent ? `Редактирование: ${editStudent.display_name}` : 'Добавить студента'}</strong>
          <div className="studio-row">
            <label>№ в журнале
              <input type="number" min={1} max={10000} placeholder="авто" value={stForm.roster_number}
                onChange={e => setStForm({ ...stForm, roster_number: e.target.value })}/>
            </label>
            <label>Имя / ФИО
              <input required maxLength={200} value={stForm.display_name}
                onChange={e => setStForm({ ...stForm, display_name: e.target.value })}/>
            </label>
            <label>Логин
              <input required maxLength={80} value={stForm.login}
                onChange={e => setStForm({ ...stForm, login: e.target.value })}/>
            </label>
            <label>{editStudent ? 'Новый пароль (необязательно)' : 'Пароль (в демо можно пусто)'}
              <input type="password" maxLength={200} value={stForm.password}
                onChange={e => setStForm({ ...stForm, password: e.target.value })}/>
            </label>
          </div>
          <button className="button primary sm" style={{ width: 'fit-content' }}>
            <Save size={15}/> {editStudent ? 'Сохранить студента' : 'Добавить студента'}
          </button>
        </form>

        <input type="search" placeholder="Поиск студента по имени или логину" value={studentQuery}
          onChange={e => setStudentQuery(e.target.value)}/>

        {students && <div className="table-scroll"><table className="studio-table">
          <thead><tr><th>№</th><th>Студент</th><th>Логин</th><th>Статистика</th>{otherGroups.length > 0 && <th>В другую группу</th>}<th>Действия</th></tr></thead>
          <tbody>{visibleStudents.map(s => <tr key={s.id}>
            <td>{s.roster_number ?? '—'}</td>
            <td><strong>{s.display_name}</strong></td>
            <td><code>{s.login}</code></td>
            <td><Link className="text-link" style={{ marginTop: 0 }} to={`/teacher/group/students/${s.id}?group=${selectedGroup.id}`}>Все тесты →</Link></td>
            {otherGroups.length > 0 && <td><div className="button-row">
              <select style={{ width: 'auto' }} value={transferTarget[s.id] || otherGroups[0].id}
                onChange={e => setTransferTarget({ ...transferTarget, [s.id]: e.target.value })}>
                {otherGroups.map(g => <option key={g.id} value={g.id}>{g.code}</option>)}
              </select>
              <button type="button" className="button secondary sm" onClick={() => transferStudent(s)}>Добавить</button>
            </div></td>}
            <td><div className="button-row">
              <button type="button" className="button secondary sm" onClick={() => {
                setEditStudent(s);
                setStForm({ login: s.login, display_name: s.display_name, roster_number: s.roster_number ? String(s.roster_number) : '', password: '' });
              }}><Pencil size={13}/> Изменить</button>
              <button type="button" className="button secondary sm studio-danger" onClick={() => deleteStudent(s)}><Trash2 size={13}/></button>
            </div></td>
          </tr>)}</tbody>
        </table></div>}
      </section>
      </div>
      )}
    </div>}
  </div>;
}
