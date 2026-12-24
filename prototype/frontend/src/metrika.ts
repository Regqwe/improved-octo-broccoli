import type { ProgressEvent } from './types';

type Metrika = ((...args: unknown[]) => void) & { a?: unknown[][]; l?: number };
declare global {
  interface Window { ym?: Metrika }
}

const initialized = new Set<number>();
const goals = {
  test_opened: 'toe_test_opened',
  field_filled: 'toe_field_filled',
  field_changed: 'toe_field_changed',
  step_completed: 'toe_step_completed',
  input_rejected: 'toe_input_rejected',
  test_submitted: 'toe_test_submitted',
} as const;

const interfaceGoals = {
  opened: 'toe_study_opened', checked: 'toe_study_checked', hint: 'toe_study_hint',
  retry: 'toe_study_retry', invalid: 'toe_study_invalid', material: 'toe_material_opened',
  mode: 'toe_form_mode_changed', vector: 'toe_vector_diagram_used',
} as const;

function call(counter: number, ...args: unknown[]) {
  try { window.ym?.(counter, ...args); } catch { /* A blocked counter must not interrupt the exercise. */ }
}

export function enableMetrika(counter: number, section: 'course' | 'practice') {
  if (!window.ym) {
    const queue: Metrika = (...args) => { (queue.a ??= []).push(args); };
    queue.l = Date.now();
    window.ym = queue;
    const script = document.createElement('script');
    script.async = true;
    script.referrerPolicy = 'no-referrer';
    script.src = 'https://mc.yandex.ru/metrika/tag.js';
    document.head.append(script);
  }
  if (!initialized.has(counter)) {
    initialized.add(counter);
    call(counter, 'init', { defer: true, clickmap: false, trackLinks: false, webvisor: false });
  }
  call(counter, 'hit', window.location.origin + '/student/' + section,
    { title: section === 'course' ? 'Самопроверка' : 'Практика', referer: '' });
}

export function disableMetrika(counter: number | null) {
  if (counter && initialized.delete(counter)) call(counter, 'destruct');
}

export function reportInterface(
  counter: number | null,
  kind: keyof typeof interfaceGoals,
  slug?: string,
  exercise = 'star_neutral',
) {
  if (!counter || !initialized.has(counter)) return;
  const params: Record<string, string> = { exercise: slug ? 'study' : exercise };
  if (slug && /^[a-z][a-z0-9-]{0,79}$/.test(slug)) params.topic = slug;
  call(counter, 'reachGoal', interfaceGoals[kind], params);
}

export function reportProgress(counter: number, events: ProgressEvent[], exercise = 'star_neutral') {
  if (!initialized.has(counter)) return;
  for (const event of events) {
    const params: Record<string, string> = { exercise };
    if (event.step_key && /^[a-z_]{1,40}$/.test(event.step_key)) params.step = event.step_key;
    if (event.field_key && /^[a-z_]{1,40}$/.test(event.field_key)) params.field = event.field_key;
    call(counter, 'reachGoal', goals[event.kind], params);
  }
}
