import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CalendarDays, Pencil, Plus, Trash2, X } from 'lucide-react';
import { api } from './api';
import { Heading, Loading, MaterialLink, useResource } from './components';
import { docOrdinalLabel } from './study';
import type { Calendar, Group, Home, Lesson } from './types';

type Props = { group: Group; groups?: Group[]; onSelectGroup?: (id: string) => void; home: string; data: Home; teacher: boolean };
const dateText = (lesson: Lesson) => lesson.date.split('-').reverse().join('.') + ' · ' + lesson.start + '–' + lesson.end;

export function CalendarPage({ group, groups, onSelectGroup, home, data, teacher }: Props) {
  const { number } = useParams();
  const [editing, setEditing] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const path = '/lessons/' + group.id;
  const {data: plan, error} = useResource<Calendar>(path, refresh);
  const root = home + '/calendar';
  const details = root + '/lessons/';
  const navigate = useNavigate();
  if (!plan) return <Loading error={error}/>;
  const docs = [...data.lectures, ...data.practices];
  const code = (key: string) => {
    const d = docs.find(item => item.document?.key === key)?.document;
    return d ? docOrdinalLabel(d.kind, d.key) : undefined;
  };
  if (!number) return <>
    <Heading title="Календарный учебный план" action={teacher && <div className="button-row">
      {groups && groups.length > 0 && <select aria-label="Группа" value={group.id} onChange={e => onSelectGroup?.(e.target.value)}>
        {groups.map(g => <option key={g.id} value={g.id}>{g.code}</option>)}
      </select>}
      <Link className="button primary sm" to={details + 'new'}><Plus size={16}/> Добавить занятие</Link>
    </div>}>
      Группа {group.code} · Время московское
    </Heading>
    {!plan.lessons.length && <p className="notice">Пока нет занятий. После публикации они появятся у всей группы.</p>}
    <div className="calendar-grid">
      {plan.lessons.map(item => <Link key={item.number} to={details + item.number} className="lesson-card">
        <div className="lesson-top">
          <span className="badge primary">Занятие {item.number}</span>
          <span className="lesson-date">{dateText(item)}</span>
        </div>
        <div className="lesson-title">{item.title}</div>
        <div className="lesson-bundle-tags">
          <span className="bundle-item">Материалы <strong>{[item.lecture,item.practice].map(code).filter(Boolean).join(' · ') || '—'}</strong></span>
          <span className="bundle-item">Блоки для самопроверки <strong>{item.blocks.length || '—'}</strong></span>
        </div>
        <span className="text-link">Открыть занятие <ArrowRight size={16}/></span>
      </Link>)}
    </div>
  </>;
  const creating = teacher && number === 'new';
  const lesson = creating ? {
    number: plan.lessons.length + 1, revision: 0, title:'', date:'', start:'09:00', end:'10:35',
    lecture:'', practice:'', blocks:[], notes:'',
  } : plan.lessons.find(l => String(l.number) === number);
  if (!lesson) return <div className="notice">Занятие не найдено. <Link to={root}>К плану</Link></div>;
  if (teacher && (creating || editing)) return <Editor lesson={lesson} blocks={plan.blocks} data={data} group={group}
    path={path} cancel={() => creating ? navigate(root) : setEditing(false)}
    saved={() => {
      if (creating) navigate(details + lesson.number, {replace: true});
      else { setEditing(false); setRefresh(i => i + 1); }
    }}/>;
  const lecture = data.lectures.find(d => d.document?.key === lesson.lecture);
  const practice = data.practices.find(d => d.document?.key === lesson.practice);
  const assigned = group.assignments?.some(a => a.practice_id === practice?.id);
  return <>
    <nav className="breadcrumbs"><Link to={root}><ArrowLeft size={16}/> К учебному плану</Link></nav>
    <Heading title={lesson.title} action={teacher && <div className="button-row">
      <button className="button secondary sm" onClick={() => setEditing(true)}><Pencil size={15}/> Изменить занятие</button>
      <button className="button secondary sm studio-danger" onClick={async () => {
        if (!window.confirm(`Удалить занятие ${lesson.number}?`)) return;
        await api(path + '/' + lesson.number, 'DELETE');
        navigate(root, { replace: true });
      }}><Trash2 size={15}/> Удалить</button>
    </div>}>Занятие {lesson.number} · {dateText(lesson)} МСК · {group.code}</Heading>
    <div className="stack">
      {lesson.notes && <p className="notice lesson-notes">{lesson.notes}</p>}
      <div className="bundle-container">
        <section className="bundle-box">
          <div className="bundle-box-header"><h2>Лекция</h2>{lecture && <span className="badge">{code(lesson.lecture)}</span>}</div>
          {lecture ? <><h3>{lecture.title}</h3><p className="small muted">{lecture.summary}</p>
            <MaterialLink material={lecture.material}/>
            {lecture.document && <Link className="text-link" to={home + '/lectures/' + lecture.document.key}>Открыть лекцию →</Link>}</> : <p className="muted small">Лекция не выбрана.</p>}
        </section>
        <section className="bundle-box">
          <div className="bundle-box-header"><h2>Практическая часть</h2>{practice && <span className="badge">{code(lesson.practice)}</span>}</div>
          {practice ? <><h3>{practice.title}</h3><p className="small muted">{practice.summary}</p>
            {practice.materials.map(m => <MaterialLink key={m.href} material={m}/>)}
            {!practice.materials.length && <p className="small muted">Пример решения доступен преподавателю.</p>}
            {practice.document ? <Link className="text-link" to={`${home}/${practice.document.kind === 'lab' ? 'labs' : 'practices'}/${practice.document.key}`}>
                {assigned ? 'Открыть работу и расчёт →' : 'Открыть материал →'}
              </Link>
              : teacher && practice.tests.length > 0 ? <Link className="text-link" to={home + '/reports'}>К ведомости →</Link>
                : <Link className="text-link" to={home + '/library'}>К библиотеке →</Link>}
          </> : <p className="muted small">Работа не выбрана.</p>}
        </section>
      </div>
      {lesson.blocks.length > 0 && <section className="card">
        <div className="card-heading"><h2>Подготовка к занятию</h2><span className="badge">Самопроверка</span></div>
        <div className="topic-pills">{lesson.blocks.map((slug, i) => <Link key={slug} className="topic-pill" to={home + '/course/' + slug}>
          <span className="topic-pill-num">{i+1}</span>{plan.blocks.find(b => b.slug === slug)?.title ?? slug}<ArrowRight size={16}/>
        </Link>)}</div>
      </section>}
    </div>
  </>;
}

function Editor({lesson, data, blocks, group, path, saved, cancel}: {
  lesson: Lesson; data: Home; blocks: Calendar['blocks']; group: Group; path: string; saved: () => void; cancel: () => void;
}) {
  const [draft, setDraft] = useState(lesson);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!draft.title.trim()) return setError('Укажите тему занятия.');
    if (draft.end <= draft.start) return setError('Укажите окончание позже начала занятия.');
    setError('');
    setBusy(true);
    const {number, ...body} = draft;
    try {
      await api(path + '/' + number, 'PUT', body);
      saved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось сохранить занятие.');
      setBusy(false);
    }
  }
  return <>
    <Heading title={lesson.revision ? 'Изменить занятие' : 'Новое занятие'}>Группа {group.code} · Занятие {lesson.number} · Время московское</Heading>
    <form className="card stack lesson-editor" onSubmit={submit}>
      <label>Тема занятия<input required maxLength={200} value={draft.title} onChange={e => setDraft({...draft, title:e.target.value})}/></label>
      <div className="lesson-time">{(['date','start','end'] as const).map((key,i) =>
        <label key={key}>{['Дата','Начало','Окончание'][i]}
          <input type={i === 0 ? 'date' : 'time'} required value={draft[key]} onChange={e => setDraft({...draft,[key]:e.target.value})}/>
        </label>)}</div>
      <div className="bundle-container">
        {(['lecture','practice'] as const).map(key => <label key={key}>{key === 'lecture' ? 'Лекция' : 'Практика или лабораторная работа'}
          <select value={draft[key]} onChange={e => setDraft({...draft,[key]:e.target.value})}>
            <option value="">Не выбрано</option>
            {(key === 'lecture' ? data.lectures : data.practices).filter(d => d.document).map(d =>
              <option key={d.id} value={d.document!.key}>{d.document!.code} · {d.title.replace(/^(ЛР №? ?\d+|ПЗ (?:[ΔY]|\d+\.\d+))\. /,'')}</option>)}
          </select>
        </label>)}
      </div>
      <div className="stack">
        <label>Блоки для самопроверки
          <select value="" onChange={e => setDraft({...draft, blocks:[...draft.blocks, e.target.value]})}>
            <option value="" disabled>Добавить блок по порядку изучения</option>
            {blocks.filter(b => !draft.blocks.includes(b.slug)).map(b =>
              <option key={b.slug} value={b.slug}>{b.level} · {b.title}</option>)}
          </select>
        </label>
        {draft.blocks.length > 0 && <div className="topic-pills">{draft.blocks.map((slug,i) => {
          const title = blocks.find(b => b.slug === slug)?.title ?? slug;
          return <div key={slug} className="topic-pill"><span className="topic-pill-num">{i+1}</span>{title}
            <button type="button" aria-label={'Убрать блок «' + title + '»'} onClick={() =>
              setDraft({...draft, blocks:draft.blocks.filter(s => s !== slug)})}><X size={17}/></button>
          </div>;
        })}</div>}
      </div>
      <label>Указания для группы<textarea rows={3} maxLength={2000} value={draft.notes} onChange={e => setDraft({...draft,notes:e.target.value})}/></label>
      {error && <p className="field-error" role="alert">{error}</p>}
      <p className="small muted">После сохранения занятие увидит вся группа. Прикрепление материала не назначает расчётную работу.</p>
      <div className="button-row"><button className="button primary" disabled={busy}><CalendarDays size={16}/> {busy ? 'Сохранение…' : 'Сохранить занятие'}</button>
        <button className="button secondary" type="button" onClick={cancel} disabled={busy}>Отмена</button></div>
    </form>
  </>;
}
