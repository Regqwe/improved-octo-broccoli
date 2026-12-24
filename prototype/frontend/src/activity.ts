import { useEffect, useRef } from 'react';
import { enableMetrika, reportInterface, reportProgress } from './metrika';

type Target = { revision: number } & ({ slug: string; number: number } | { run_id: string; number: 1 });
type Action = 'edit' | 'hint' | 'material' | 'reject' | 'submit' | 'accepted' | 'failed' | 'retry' | 'mode';
const IDLE_MS = 60_000;
const activeClosers = new Set<() => void>();

export function closeActiveVisits() {
  for (const close of Array.from(activeClosers)) close();
  activeClosers.clear();
}

function pageId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  // On an HTTP classroom LAN randomUUID can be unavailable.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, x => x.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}

function observe(groupId: string, target: Target, counter: number | null, initialStep: string) {
  const url = '/api/analytics/' + groupId + '/visits/' + pageId();
  const slug = 'slug' in target ? target.slug : undefined;
  const data = { ...target, seq: 0, elapsed_ms: 0, active_ms: 0, hidden_ms: 0,
    first_input_ms: null as number | null, submit_ms: null as number | null, switches: 0,
    edits: 0, hints: 0, materials: 0, rejections: 0, submit_clicks: 0, step_ms: {} as Record<string,number> };
  const origin = performance.now();
  let step = initialStep, lastActivity = 0;
  let pending: typeof data | null = null;
  let visible = !document.hidden, focused = document.hasFocus(), closed = false;

  // Charge the elapsed interval to the *previous* state. Integer boundaries ensure
  // active + hidden never exceeds elapsed even after thousands of events.
  function advance() {
    const now = Math.floor(performance.now() - origin);
    if (!visible) data.hidden_ms += now - data.elapsed_ms;
    else if (focused) {
      const dt = Math.max(0, Math.min(now, lastActivity + IDLE_MS) - data.elapsed_ms);
      data.active_ms += dt;
      if (step) data.step_ms[step] = (data.step_ms[step] ?? 0) + dt;
    }
    data.elapsed_ms = now;
  }

  function publish(state: 'open' | 'left' | 'submitted' = 'open') {
    if (closed || (pending && state === 'open')) return;
    advance();
    data.seq++;
    // Do not charge saving a draft, network latency or server checks to the student.
    const measured = state === 'submitted' && pending ? pending : data;
    // Best effort. A lost measurement must never prevent saving an answer.
    void fetch(url, { method: 'PUT', keepalive: true, headers: {'Content-Type':'application/json'},
      body: JSON.stringify({ ...measured, seq: data.seq, state }) }).catch(() => undefined);
    if (state !== 'open') closed = true;
  }
  function activity() {
    if (closed) return;
    advance();
    lastActivity = data.elapsed_ms;
  }
  function visibility() {
    if (closed) return;
    advance();
    if (visible && document.hidden) data.switches++;
    visible = !document.hidden;
    focused = document.hasFocus();
    if (visible && focused) lastActivity = data.elapsed_ms;
    publish();
  }
  function leaving(e: PageTransitionEvent) {
    publish(e.persisted ? 'open' : 'left');
  }
  function selectStep(next: string) {
    if (closed || step === next) return;
    advance();
    step = next;
  }
  function record(action: Action) {
    if (action === 'retry') {
      reportInterface(counter, 'retry', slug);
      return;
    }
    if (closed) return;
    activity();
    if (action === 'edit') {
      if (data.first_input_ms === null) data.first_input_ms = data.elapsed_ms;
      data.edits++;
    } else if (action === 'hint') {
      data.hints = 1;
      reportInterface(counter, 'hint', slug);
      publish();
    } else if (action === 'material') {
      data.materials++;
      reportInterface(counter, 'material', slug);
      publish();
    } else if (action === 'failed') {
      pending = null;
    } else if (action === 'reject') {
      pending = null;
      data.rejections++;
      if (slug) reportInterface(counter, 'invalid', slug);
      publish();
    } else if (action === 'submit') {
      data.submit_clicks++;
      pending = { ...data, submit_ms: data.elapsed_ms, step_ms: { ...data.step_ms } };
    } else if (action === 'accepted') {
      publish('submitted');
      if (slug) reportInterface(counter, 'checked', slug);
    } else if (action === 'mode') {
      reportInterface(counter, 'mode');
    }
  }
  publish();
  if (counter) {
    enableMetrika(counter, slug ? 'course' : 'practice');
    if (slug) reportInterface(counter, 'opened', slug);
    else reportProgress(counter, [{kind:'test_opened'}]);
  }
  const timer = window.setInterval(() => {
    if (!closed && visible && focused && data.elapsed_ms - lastActivity <= IDLE_MS) publish();
  }, 15000);
  const events = ['pointerdown','keydown','input','scroll'] as const;
  for (const event of events) window.addEventListener(event, activity, {capture:true, passive:true});
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('focus', visibility);
  window.addEventListener('blur', visibility);
  window.addEventListener('pagehide', leaving);
  window.addEventListener('pageshow', visibility);
  const close = () => { publish('left'); };
  activeClosers.add(close);
  return { record, selectStep, dispose() {
    activeClosers.delete(close);
    clearInterval(timer);
    for (const event of events) window.removeEventListener(event, activity, true);
    document.removeEventListener('visibilitychange', visibility);
    window.removeEventListener('focus', visibility);
    window.removeEventListener('blur', visibility);
    window.removeEventListener('pagehide', leaving);
    window.removeEventListener('pageshow', visibility);
    publish('left');
  }};
}

export function useVisit(groupId: string, target: Target | null, counter: number | null, step = '') {
  const observer = useRef<ReturnType<typeof observe> | null>(null);
  const identity = target && JSON.stringify(target);
  useEffect(() => {
    if (!identity || !globalThis.crypto?.getRandomValues) return;
    const current = observe(groupId, JSON.parse(identity), counter, step);
    observer.current = current;
    return () => {
      current.dispose();
      observer.current = null;
    };
  }, [groupId, identity, counter]);
  useEffect(() => { observer.current?.selectStep(step); }, [step]);
  return {
    record: (action: Action) => observer.current?.record(action),
    focus: (key: string) => observer.current?.selectStep(key),
  };
}
