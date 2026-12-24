import { useEffect, useState } from 'react';
import { BarChart3, Download, EyeOff, RefreshCw } from 'lucide-react';
import { api } from './api';
import { Heading, Loading, useResource } from './components';
import type { Group } from './types';

type EmbedScope = 'group' | 'student';

type DataLensStatus = {
  group_key: string;
  group_connected: boolean;
  group_embed_ready: boolean;
  student_embed_ready: boolean;
  configured: boolean;
};

type EmbedSession = {
  embed_url: string;
  expires_at: number;
  ttl_seconds: number;
  group_key: string;
  student_key?: string;
  scope: EmbedScope;
};

type StudentOption = {
  id: string;
  name: string;
  number: number | null;
  student_key: string;
};

const mskTime = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Europe/Moscow',
  hour: '2-digit',
  minute: '2-digit',
});

const formatExpiry = (unixSeconds: number) => mskTime.format(new Date(unixSeconds * 1000));

export function DataLensEmbedCard({
  groupId,
  groupCode,
  scope,
  isTeacher,
  studentId,
  studentKey,
  title,
  description,
  height = 680,
}: {
  groupId: string;
  groupCode: string;
  scope: EmbedScope;
  isTeacher: boolean;
  studentId?: string;
  studentKey?: string;
  title: string;
  description: string;
  height?: number;
}) {
  const { data: status, error: statusError } = useResource<DataLensStatus>(
    `/analytics/${groupId}/datalens/status`,
  );
  const [session, setSession] = useState<EmbedSession | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    setSession(null);
    setLoadError('');
    setBusy(false);
  }, [groupId, scope, studentId]);

  if (!status || statusError) {
    return null;
  }

  const ready = scope === 'group' ? status.group_embed_ready : status.student_embed_ready;
  if (!isTeacher && (!status.group_connected || !ready)) {
    return null;
  }

  const endpoint = scope === 'group'
    ? `/analytics/${groupId}/datalens/embed/group`
    : isTeacher && studentId
      ? `/analytics/${groupId}/datalens/embed/students/${studentId}`
      : `/analytics/${groupId}/datalens/embed/me`;

  async function openDashboard() {
    if (busy) return;
    setBusy(true);
    setLoadError('');
    try {
      const next = await api<EmbedSession>(endpoint);
      setSession(next);
    } catch (failure) {
      setLoadError(failure instanceof Error ? failure.message : 'Не удалось загрузить дашборд DataLens.');
    } finally {
      setBusy(false);
    }
  }

  if (!status.group_connected) {
    return (
      <section className="card compact datalens-card">
        <div className="datalens-head">
          <div>
            <h2>{title}</h2>
            <p className="small muted">
              Витрины PostgreSQL для DataLens подключены только к настроенной группе (<code>TOE_DATALENS_EMBED_GROUP_KEY</code>).
              Для группы {groupCode} (<code>{status.group_key}</code>) встраивание отключено.
            </p>
          </div>
        </div>
      </section>
    );
  }

  if (!ready) {
    const idVar = scope === 'group' ? 'TOE_DATALENS_GROUP_EMBED_ID' : 'TOE_DATALENS_STUDENT_EMBED_ID';
    return (
      <section className="card compact datalens-card">
        <div className="datalens-head">
          <div>
            <h2>{title}</h2>
            <p className="small muted">
              Приватное встраивание (JWT PS256) ещё не настроено на сервере. Укажите{' '}
              <code>TOE_DATALENS_EMBED_PRIVATE_KEY</code> и <code>{idVar}</code> в <code>.env</code>{' '}
              (инструкция — <code>datalens/EMBEDDING.md</code>).
            </p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="card compact datalens-card">
      <div className="datalens-head">
        <div>
          <h2>{title}</h2>
          <p className="small muted">
            {description}
            {isTeacher && studentKey && <> · Код студента: <code className="student-key">{studentKey}</code></>}
          </p>
        </div>
        <div className="button-row">
          {!session ? (
            <button type="button" className="button primary sm" disabled={busy} onClick={openDashboard}>
              <BarChart3 size={15}/> {busy ? 'Загрузка…' : 'Открыть дашборд DataLens'}
            </button>
          ) : (
            <>
              <button type="button" className="button secondary sm" disabled={busy} onClick={openDashboard}>
                <RefreshCw size={15}/> Обновить
              </button>
              <button type="button" className="button secondary sm" onClick={() => setSession(null)}>
                <EyeOff size={15}/> Скрыть
              </button>
            </>
          )}
        </div>
      </div>

      {loadError && <p className="field-error" role="alert">{loadError}</p>}

      {!session && !loadError && (
        <p className="small muted datalens-meta">
          Дашборд загружается только по нажатию кнопки, чтобы экономить месячный лимит запросов DataLens (2&nbsp;000 запросов/мес.).
        </p>
      )}

      {session && (
        <div className="stack datalens-body">
          <div className="small muted datalens-meta">
            Сеанс до {formatExpiry(session.expires_at)} МСК · приватный токен PS256
            {session.student_key && <> · фиксирован <code>{session.student_key}</code></>}
          </div>
          <iframe
            key={session.embed_url}
            src={session.embed_url}
            title={title}
            className="datalens-frame"
            style={{ height }}
            loading="lazy"
            referrerPolicy="no-referrer"
            allow="clipboard-write"
          />
        </div>
      )}
    </section>
  );
}

export function TeacherDataLensPage({ group }: { group: Group }) {
  const { data: students, error } = useResource<StudentOption[]>(`/analytics/${group.id}/students`);
  const [selectedId, setSelectedId] = useState('');

  useEffect(() => {
    setSelectedId('');
  }, [group.id]);

  const effectiveStudent = students?.find(s => s.id === selectedId) ?? students?.[0];

  return (
    <>
      <Heading title="Аналитика DataLens">
        {group.code} · Интерактивные дашборды из Яндекс DataLens
      </Heading>
      <div className="stack">
        <DataLensEmbedCard
          groupId={group.id}
          groupCode={group.code}
          scope="group"
          isTeacher
          title="Обзор группы"
          description="Сводка сдач, посещений, исправлений и повторных ошибок по всей группе."
          height={720}
        />

        {!students ? (
          <Loading error={error}/>
        ) : students.length > 0 ? (
          <div className="stack">
            <div className="card compact datalens-picker">
              <label htmlFor="datalens-student-select">Студент для персонального дашборда</label>
              <select
                id="datalens-student-select"
                value={effectiveStudent?.id ?? ''}
                onChange={e => setSelectedId(e.target.value)}
              >
                {students.map(s => (
                  <option key={s.id} value={s.id}>
                    {s.number !== null ? `${s.number}. ` : ''}{s.name} ({s.student_key})
                  </option>
                ))}
              </select>
            </div>
            {effectiveStudent && (
              <DataLensEmbedCard
                groupId={group.id}
                groupCode={group.code}
                scope="student"
                isTeacher
                studentId={effectiveStudent.id}
                studentKey={effectiveStudent.student_key}
                title="Прогресс студента"
                description={`Детальные графики и таблица попыток: ${effectiveStudent.name}.`}
                height={720}
              />
            )}
          </div>
        ) : (
          <section className="card compact">
            <p className="small muted">В выбранной группе пока нет студентов для персонального дашборда.</p>
          </section>
        )}

        <section className="card compact export-box">
          <div>
            <h2>Резервная выгрузка CSV</h2>
            <p className="small muted">Группа {group.code} · обезличенные таблицы из тех же представлений PostgreSQL.</p>
          </div>
          <div className="button-row">
            {([['attempts', 'Попытки'], ['steps', 'Шаги расчёта'], ['reviews', 'Оценки']] as const).map(([key, label]) => (
              <a className="button secondary sm" download key={key} href={`/api/analytics/${group.id}/datalens/${key}.csv`}>
                <Download size={15}/> {label}
              </a>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}
