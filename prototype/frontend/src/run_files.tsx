import { useState } from 'react';
import { Download, FileUp, Trash2 } from 'lucide-react';
import { api } from './api';
import { useResource } from './components';

type RunFileInfo = {
  kind: 'multisim' | 'report';
  filename: string;
  size: number;
  content_type: string;
  uploaded_at: string | null;
  uploaded_by_role: 'student' | 'teacher' | null;
  url: string;
};

type RunFilesState = {
  multisim: RunFileInfo | null;
  report: RunFileInfo | null;
};

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} МБ`;
}

async function uploadRunFile(runId: string, kind: 'multisim' | 'report', file: File) {
  const response = await fetch(`/api/runs/${runId}/files/${kind}?filename=${encodeURIComponent(file.name)}`, {
    method: 'POST',
    headers: {
      'Content-Type': file.type || 'application/octet-stream',
      'X-Filename': encodeURIComponent(file.name),
    },
    body: file,
  });
  if (!response.ok) {
    let detail = 'Не удалось загрузить файл.';
    try {
      const data = await response.json();
      if (typeof data?.detail === 'string') detail = data.detail;
    } catch { /* ignore */ }
    throw new Error(detail);
  }
  return response.json() as Promise<RunFilesState>;
}

export function RunFilesCard({ runId, title = 'Файлы лабораторной работы (Multisim и отчёт)' }: {
  runId: string;
  title?: string;
}) {
  const [rev, setRev] = useState(0);
  const { data, error } = useResource<RunFilesState>(`/runs/${runId}/files`, rev);
  const [busy, setBusy] = useState<'multisim' | 'report' | null>(null);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  async function onUpload(kind: 'multisim' | 'report', file: File | undefined) {
    if (!file || busy) return;
    setBusy(kind);
    setMsg(null);
    try {
      await uploadRunFile(runId, kind, file);
      setRev(r => r + 1);
      setMsg({ kind: 'ok', text: `Файл «${file.name}» прикреплён.` });
    } catch (err) {
      setMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Ошибка загрузки.' });
    } finally {
      setBusy(null);
    }
  }

  async function onDelete(kind: 'multisim' | 'report', name: string) {
    if (busy || !window.confirm(`Удалить прикреплённый файл «${name}»?`)) return;
    setBusy(kind);
    setMsg(null);
    try {
      await api(`/runs/${runId}/files/${kind}`, 'DELETE');
      setRev(r => r + 1);
      setMsg({ kind: 'ok', text: 'Файл удалён.' });
    } catch (err) {
      setMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Не удалось удалить файл.' });
    } finally {
      setBusy(null);
    }
  }

  const rows: { kind: 'multisim' | 'report'; label: string; hint: string; accept: string }[] = [
    {
      kind: 'multisim',
      label: 'Файл схемы Multisim',
      hint: '.ms14, .ms13, .ms12, .ewb, .cir, .zip (до 25 МБ)',
      accept: '.ms14,.ms13,.ms12,.ms11,.ms10,.ms9,.ewb,.cir,.net,.zip,.rar,.7z',
    },
    {
      kind: 'report',
      label: 'Отчёт по работе',
      hint: '.pdf, .doc, .docx, .odt, .zip, .png, .jpg (до 25 МБ)',
      accept: '.pdf,.doc,.docx,.odt,.rtf,.zip,.png,.jpg,.jpeg',
    },
  ];

  return (
    <section className="card stack">
      <h2 style={{ fontSize: '1.08rem', margin: 0 }}>{title}</h2>
      {error && <p className="field-error small" style={{ margin: 0 }}>{error}</p>}
      {msg && <div className={'studio-banner ' + (msg.kind === 'ok' ? 'ok' : 'warn')} role="status">{msg.text}</div>}

      <div className="stack" style={{ gap: '.75rem' }}>
        {rows.map(({ kind, label, hint, accept }) => {
          const info = data?.[kind] ?? null;
          return (
            <div key={kind} className="studio-subcard" style={{ padding: '.85rem 1rem' }}>
              <div className="studio-subhead">
                <div>
                  <strong>{label}</strong>
                  <div className="muted small">
                    {info
                      ? `${info.filename} · ${formatSize(info.size)}`
                      : `Не прикреплён · ${hint}`}
                  </div>
                </div>
                <div className="button-row">
                  {info && (
                    <a className="button secondary sm" href={info.url} target="_blank" rel="noreferrer">
                      <Download size={14}/> {info.filename.toLowerCase().endsWith('.pdf') ? 'Открыть ↗' : 'Скачать'}
                    </a>
                  )}
                  <label className="button primary sm" style={{ cursor: 'pointer' }}>
                    <FileUp size={14}/> {busy === kind ? 'Загрузка…' : info ? 'Заменить' : 'Прикрепить'}
                    <input
                      type="file"
                      accept={accept}
                      hidden
                      disabled={busy !== null}
                      onChange={e => { onUpload(kind, e.target.files?.[0]); e.target.value = ''; }}
                    />
                  </label>
                  {info && (
                    <button
                      type="button"
                      className="button secondary sm studio-danger"
                      disabled={busy !== null}
                      onClick={() => onDelete(kind, info.filename)}
                      aria-label={`Удалить ${info.filename}`}
                    >
                      <Trash2 size={14}/>
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
