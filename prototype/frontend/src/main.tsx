import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowRight, BarChart3, BookOpen, CalendarDays, ClipboardList, ContactRound,
  FilePenLine, Gauge, GraduationCap, LogOut, Menu, Settings, SlidersHorizontal, UsersRound, X,
} from 'lucide-react';
import { ApiError, api } from './api';
import { Loading, useResource } from './components';
import {
  StudentGroup, TeacherReportsPage, TeacherRun,
} from './course';
import { CalendarPage } from './calendar';
import { StudyPage } from './study';
import { Signals } from './signals';
import { StudentWorkHub } from './student';
import { AnalyticsPage, TeacherGroupPage } from './analytics';
import { TeacherDataLensPage } from './datalens_embed';
import { GroupsSettingsPage, StudioPage } from './studio';
import { disableMetrika } from './metrika';
import { closeActiveVisits } from './activity';
import type { Assignment, Home, Practice, Profile } from './types';
import '@fontsource-variable/rubik';
import './styles.css';
import './study.css';
import './analytics.css';
import './studio.css';

const brandMark = new URL('./logo.svg', import.meta.url).href;
function Brand({ full = false }: { full?: boolean }) {
  return <div className="brand">
    <img width="44" height="44" src={brandMark} alt="Практикум ТОЭ" />
    <span>
      <strong>Практикум ТОЭ</strong>
      <small>{full ? 'Интерактивный курс' : 'Учебный проект'}</small>
    </span>
  </div>;
}

function Login({ onLogin }: { onLogin: (profile: Profile) => void }) {
  const { data, error: configError } = useResource<{ demo: boolean }>('/config');
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [angle, setAngle] = useState(32);

  async function signIn(event: FormEvent | null, demoLogin?: string) {
    event?.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const credentials = demoLogin ? { login: demoLogin, password: 'demo-toe' } : { login, password };
      onLogin(await api<Profile>('/auth/login', 'POST', credentials));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Не удалось выполнить вход.');
    } finally {
      setBusy(false);
    }
  }

  return <main className="login-page">
    <section className="cover">
      <Brand full />
      <div className="cover-body">
        <p className="eyebrow">Учебный практикум <span/> ТОЭ</p>
        <h1>Теоретические основы<br/>электротехники</h1>
        <figure>
          <Signals angle={angle} />
          <figcaption>
            <span><b>Рис. 01</b>Трёхфазная система ЭДС</span>
            <label><span>ψ = {angle}°</span><input aria-label="Начальная фаза" type="range" min="0" max="360" value={angle} onChange={e => setAngle(+e.target.value)} /></label>
          </figcaption>
        </figure>
      </div>
      <div className="cover-footer">Электротехника <span/> Учебный проект</div>
    </section>
    <section className="login-side">
      <div className="login-box">
        <div className="login-marker"><GraduationCap size={22}/> Учебный кабинет</div>
        <h2>Вход в практикум</h2>
        <p className="muted">Используйте логин и пароль, выданные для курса.</p>
        <form className="login-form" onSubmit={signIn}>
          <label>Логин<input name="login" required autoComplete="username" value={login} onChange={event => setLogin(event.target.value)} /></label>
          <label>Пароль<input name="password" required type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} /></label>
          {(error || configError) && <p className="field-error" role="alert">{error || configError}</p>}
          <button className="button primary" disabled={busy}>{busy ? 'Выполняется вход…' : 'Войти'} <ArrowRight size={18}/></button>
        </form>
        {data?.demo && <section className="demo-access">
          <h3>Демонстрационный доступ</h3>
          <p className="muted small" style={{margin: '.2rem 0 .65rem'}}>
            Студент решает тесты, работает на стенде и сдаёт расчёты; преподаватель настраивает группы и проверяет работы.
          </p>
          <div className="demo-buttons">
            {([['student01', 'Войти как студент № 1'], ['student02', 'Войти как студент № 2'], ['teacher', 'Войти как преподаватель']] as const)
              .map(([account, caption]) => <button key={account} className="button secondary sm" disabled={busy} onClick={() => signIn(null, account)}>{caption}</button>)}
          </div>
        </section>}
      </div>
    </section>
  </main>;
}

function LegacyPracticeRedirect({ assignments, practices }: { assignments: Assignment[]; practices: Practice[] }) {
  const location = useLocation();
  const assignmentId = (location.state as { assignment?: string } | null)?.assignment;
  const match = assignmentId ? assignments.find(a => a.id === assignmentId) : undefined;
  const practice = match ? practices.find(p => p.id === match.practice_id) : undefined;
  if (practice?.document) {
    const base = practice.document.kind === 'lab' ? '/student/labs/' : '/student/practices/';
    return <Navigate to={base + encodeURIComponent(practice.document.key)} state={{ openExercise: true }} replace/>;
  }
  return <Navigate to="/student/practices" replace/>;
}

function Workspace({ profile, onLogout }: { profile: Profile; onLogout: () => void }) {
  const [homeRev, setHomeRev] = useState(0);
  const { data, error } = useResource<Home>('/' + profile.role + '/home', homeRev);
  const refreshHome = () => setHomeRev(n => n + 1);
  const [logoutError, setLogoutError] = useState('');
  const [groupId, setGroupId] = useState(() => new URLSearchParams(window.location.search).get('group') ?? '');
  const [menu, setMenu] = useState(false);
  const [runIds, setRunIds] = useState<Record<string, string>>({});
  const location = useLocation();
  const isTeacher = profile.role === 'teacher';
  const home = '/' + profile.role;
  const targetGroup = new URLSearchParams(location.search).get('group');
  useEffect(() => {
    if (isTeacher && targetGroup) setGroupId(targetGroup);
  }, [isTeacher, targetGroup]);
  const group = data?.groups.find(g => g.id === groupId) ?? data?.groups[0];
  const assignments = (group?.assignments ?? []).map(a => ({...a, run_id: runIds[a.id] ?? a.run_id}));
  useEffect(() => {
    setMenu(false);
    window.scrollTo(0, 0);
  }, [location.pathname]);

  async function logout() {
    try {
      closeActiveVisits();
      await api('/auth/logout', 'POST');
      disableMetrika(profile.metrika_counter);
      onLogout();
    } catch (failure) {
      setLogoutError(failure instanceof Error ? failure.message : 'Не удалось выйти.');
    }
  }

  const sections = isTeacher ? ([
    ['Курс ТОЭ', [
      ['lectures', BookOpen, 'Лекции'],
      ['practices', FilePenLine, 'Практики'],
      ['labs', Gauge, 'Лабораторные'],
      ['studio', SlidersHorizontal, 'Редактор курса'],
    ]],
    ['Работа с группой', [
      ['group', UsersRound, 'Студенты'],
      ['reports', ClipboardList, 'Ведомость работ'],
      ['datalens', BarChart3, 'Аналитика DataLens'],
    ]],
  ] as const) : ([
    ['Курс ТОЭ', [
      ['lectures', BookOpen, 'Лекции'],
      ['practices', FilePenLine, 'Практики'],
      ['labs', Gauge, 'Лабораторные'],
      ['calendar', CalendarDays, 'Учебный план'],
    ]],
    ['Результаты', [
      ['profile', ContactRound, 'Мои результаты'],
    ]],
  ] as const);

  return <div className={'layout' + (menu ? ' menu-open' : '')} onKeyDown={e => { if (e.key === 'Escape') setMenu(false); }}>
    <a href="#content" className="skip">К содержанию</a>
    {menu && <button className="scrim" aria-label="Скрыть меню" onClick={() => setMenu(false)} />}
    <aside className="sidebar" id="navigation">
      <Link to={home + '/lectures'} className="brand-link" onClick={() => setMenu(false)}><Brand/></Link>
      <button className="icon-button menu-close" aria-label="Закрыть меню" onClick={() => setMenu(false)}><X/></button>
      <nav aria-label="Разделы практикума">
        {sections.map(([label, links]) => <div key={label}>
          <div className="eyebrow">{label}</div>
          {links.map(([to, Icon, title]) => <NavLink key={to} to={home + '/' + to} onClick={() => setMenu(false)}>
            <Icon size={19} aria-hidden/>{title}
          </NavLink>)}
        </div>)}
      </nav>
      <div className="side-foot">
        <span className="eyebrow">Электротехника</span>
        <span>Учебный практикум ТОЭ</span>
      </div>
    </aside>
    <div className="workspace">
      <header className="topbar">
        <button aria-controls="navigation" aria-expanded={menu} className="icon-button menu-toggle" aria-label="Открыть меню" onClick={() => setMenu(true)}><Menu/></button>
        <span className="top-title">Теоретические основы электротехники</span>
        {data && (isTeacher ? data.groups.length >= 1 : data.groups.length > 1) ? <select aria-label="Учебная группа" value={isTeacher && location.pathname === '/teacher/group' && !groupId && data.groups.length > 1 ? '' : group?.id} onChange={event => setGroupId(event.target.value)}>
          {isTeacher && location.pathname === '/teacher/group' && data.groups.length > 1 && <option value="">Все группы</option>}
          {data.groups.map(g => <option value={g.id} key={g.id}>{g.code}</option>)}
        </select> : group ? <span className="group-code">{group.code}</span> : null}
        {isTeacher && <Link className="button secondary sm" to="/teacher/groups"><Settings size={14}/> Группы</Link>}
        <Link to={home + (isTeacher ? '/group' : '/profile')} className="account" title={profile.name}>
          <span>{profile.name}</span>
          <span className="initials">{profile.name.split(' ').slice(0, 2).map(part => part.charAt(0)).join('').toUpperCase()}</span>
        </Link>
        <button className="icon-button logout" onClick={logout} title="Выйти" aria-label="Выйти"><LogOut size={18}/></button>
      </header>
      <main className="page" id="content" tabIndex={-1}>
        {logoutError && <div className="notice error" role="alert">{logoutError}</div>}
        {!data ? <Loading error={error}/> : !group ? <p className="notice">К вашей учётной записи пока не привязана группа.</p> :
          <Routes key={group.id}>
            {(['lectures', 'lectures/:docKey'] as const).map(route =>
              <Route key={route} path={home + '/' + route}
                element={<StudyPage key={location.pathname} counter={profile.metrika_counter} page="lectures" data={data} group={group} groups={data.groups} onSelectGroup={setGroupId} role={profile.role} />} />)}
            {(['library', 'progress'] as const).map(page =>
              <Route key={page} path={home + '/' + page}
                element={<StudyPage key={location.pathname} counter={profile.metrika_counter} page={page} data={data} group={group} groups={data.groups} onSelectGroup={setGroupId} role={profile.role} />} />)}
            <Route path={home + '/course/:slug'}
              element={<StudyPage key={location.pathname} counter={profile.metrika_counter} page="topic-redirect" data={data} group={group} groups={data.groups} onSelectGroup={setGroupId} role={profile.role} />} />
            <Route path={home + '/course'} element={<Navigate to={home + '/lectures'} replace/>}/>
            <Route path={home + '/course/level/:levelId'} element={<Navigate to={home + '/lectures'} replace/>}/>
            <Route path={home + '/lab'} element={<Navigate to={home + '/labs'} replace/>}/>
            <Route path={home + '/vectors'} element={<Navigate to={home + '/practices'} replace/>}/>
            {isTeacher ? <>
              <Route path="/teacher/calendar" element={<Navigate to="/teacher/lectures" replace/>}/>
              <Route path="/teacher/calendar/lessons/:number" element={<Navigate to="/teacher/lectures" replace/>}/>
            </> : ['calendar', 'calendar/lessons/:number'].map(page => <Route key={page} path={home + '/' + page}
              element={<CalendarPage key={location.pathname} group={group} groups={data.groups} onSelectGroup={setGroupId} home={home} data={data} teacher={isTeacher}/>}/>)}
            {isTeacher ? <>
              {(['practices', 'practices/:docKey'] as const).map(route =>
                <Route key={route} path={'/teacher/' + route}
                  element={<StudyPage key={location.pathname} counter={profile.metrika_counter} page="practices" data={data} group={group} groups={data.groups} onSelectGroup={setGroupId} role={profile.role} />} />)}
              {(['labs', 'labs/:docKey'] as const).map(route =>
                <Route key={route} path={'/teacher/' + route}
                  element={<StudyPage key={location.pathname} counter={profile.metrika_counter} page="labs" data={data} group={group} groups={data.groups} onSelectGroup={setGroupId} role={profile.role} />} />)}
              <Route path="/teacher/studio" element={<StudioPage group={group} onSelectGroup={setGroupId} onChange={refreshHome} />}/>
              <Route path="/teacher/groups" element={<GroupsSettingsPage groups={data.groups} activeGroup={group} onSelectGroup={setGroupId} onChange={refreshHome} />}/>
              <Route path="/teacher/group" element={<TeacherGroupPage group={group} groups={data.groups} showAll={!groupId} onGroup={setGroupId}/>}/>
              <Route path="/teacher/group/students/:studentId" element={<AnalyticsPage group={group} groups={data.groups} profile={profile}/>}/>
              <Route path="/teacher/reports" element={<TeacherReportsPage groups={data.groups} groupId={group.id} setGroupId={setGroupId}/>}/>
              <Route path="/teacher/datalens" element={<TeacherDataLensPage group={group}/>}/>
              <Route path="/teacher/reports/runs/:id" element={<TeacherRun groupId={group.id}/>}/>
              <Route path="/teacher/group/runs/:id" element={<TeacherRun groupId={group.id}/>}/>
            </> : <>
              <Route path="/student/group" element={<StudentGroup groups={[group]}/>}/>
              <Route path="/student/profile" element={<AnalyticsPage profile={profile} group={group}/>}/>
              {(['/student/practices', '/student/practices/:docKey'] as const).map(route =>
                <Route key={route} path={route} element={<StudentWorkHub kind="practice" assignments={assignments} data={data} counter={profile.metrika_counter} group={group}
                  practices={data.practices} onStart={(id, run) => setRunIds(prev => ({...prev, [id]: run}))} />}/>)}
              {(['/student/labs', '/student/labs/:docKey'] as const).map(route =>
                <Route key={route} path={route} element={<StudentWorkHub kind="lab" assignments={assignments} data={data} counter={profile.metrika_counter} group={group}
                  practices={data.practices} onStart={(id, run) => setRunIds(prev => ({...prev, [id]: run}))} />}/>)}
              <Route path="/student/practice" element={<LegacyPracticeRedirect assignments={assignments} practices={data.practices}/>}/>
            </>}
            <Route path="*" element={<Navigate to={home + '/lectures'} replace/>}/>
          </Routes>}
      </main>
    </div>
  </div>;
}

function App() {
  const navigate = useNavigate();
  const [profile, setProfile] = useState<Profile | null>();
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    let active = true;
    api<Profile>('/auth/me')
      .then((result) => {
        if (active) setProfile(result);
      })
      .catch((error) => {
        if (!active) return;
        if (!(error instanceof ApiError && error.status === 401)) {
          setLoadError(error instanceof Error ? error.message : 'Не удалось открыть кабинет.');
        }
        setProfile(null);
      });
    return () => {
      active = false;
    };
  }, []);

  if (profile === undefined) {
    return (
      <main className="page">
        <Loading />
      </main>
    );
  }

  if (!profile) {
    return (
      <>
        {loadError && <div className="notice error" role="alert">{loadError}</div>}
        <Login
          onLogin={(result) => {
            setProfile(result);
            setLoadError('');
            if (!window.location.pathname.startsWith('/' + result.role + '/')) navigate('/' + result.role + '/lectures');
          }}
        />
      </>
    );
  }

  return (
    <Workspace
      key={profile.role}
      profile={profile}
      onLogout={() => {
        setProfile(null);
        navigate('/');
      }}
    />
  );
}

createRoot(document.getElementById('root')!).render(
  <BrowserRouter>
    <App />
  </BrowserRouter>
);
