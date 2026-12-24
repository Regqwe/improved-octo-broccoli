export type Profile = { role: 'teacher' | 'student'; name: string; metrika_counter: number | null };
export type Field = { key: string; label: string; unit: string };
export type Step = { number: number; key: string; title: string; method?: string[]; rows: { label: string; fields: Field[] }[] };
type RunSchema = { topology?: string; intro: string; steps: Step[] };
export type TestSchema = { topology?: string; intro: string; steps: (Step & { method: string[] })[] };
export type Test = { id: string; title: string; revision: number; schema: TestSchema };
export type Material = { title: string; href: string; source: string };
export type Section = { title: string; body: string; source: string };
export type CourseDocument = { key: string; kind: 'lecture' | 'practice' | 'lab'; code: string; pages: number };
type Publication = { id: string; title: string; subject?: string; summary: string; revision: number; document: CourseDocument | null };
export type Lecture = Publication & { material: Material; blocks: Section[] };
export type Practice = Publication & { sections: Section[]; materials: Material[]; tests: Test[] };
export type Level = { id: string; title: string; short: string; requires: string[]; note: string };
export type StudyStats = {
  attempts: number; correct: number; hints: number; participants: number; first_correct: number;
  latest_correct: number; without_hint: number; last_at: string;
};
export type Chunk = {
  slug: string; revision: number; level: string; title: string; summary: string; formula: string;
  pages: Record<string, number>; stats: StudyStats | null;
};
export type Study = { levels: Level[]; chunks: Chunk[]; total: number };
export type Question = { prompt: string; unit: string; choices: string[]; tolerance: string };
export type Result = { number: number; correct: boolean; answer: string; solution: string; hinted: boolean };
export type SelfCheck = { revision: number; hint: string } & ({
  number: number; variant: number; question: Question; hinted: boolean;
  history: (Omit<Result, 'solution'> & { recorded_at: string })[];
} | { preview: (Question & { answer: string; solution: string })[] });
export type Lesson = {
  number: number;
  revision: number;
  date: string;
  start: string;
  end: string;
  title: string;
  lecture: string;
  practice: string;
  blocks: string[];
  notes: string;
};
export type Calendar = { lessons: Lesson[]; blocks: Pick<Chunk, 'slug' | 'title' | 'level'>[] };
export type Assignment = { id: string; title: string; revision: number; run_id: string | null; practice_id: string; preview?: TestSchema };
export type Group = { id: string; code: string; number?: number; teachers?: string[]; assignments?: Assignment[] };
export type Home = { lectures: Lecture[]; practices: Practice[]; groups: Group[] };
export type Answers = Record<string, string>;
export type SavedDiagramNode = { id: string; name: string; x: number; y: number; pinned?: boolean };
export type SavedDiagramVector = { id: string; label: string; kind: 'U' | 'I'; x0: number; y0: number; x1: number; y1: number; color: string };
export type VectorDiagramData = { mode: string; scaleU: number; scaleI: number; nodes: SavedDiagramNode[]; vectors: SavedDiagramVector[] };
export type EventKind = 'test_opened' | 'field_filled' | 'field_changed' | 'step_completed' | 'input_rejected' | 'test_submitted';
export type ProgressEvent = { kind: EventKind; step_key?: string | null; field_key?: string | null };
export type Variant = { number: number; parameters: Record<string, any> };
export type Run = { id: string; assignment_id: string; title: string; version: number; schema: RunSchema; variant: Variant; answers: Answers; diagram?: VectorDiagramData | null; revision: number; submitted_at: string | null };
export type DraftResult = { revision: number; answers: Answers; diagram?: VectorDiagramData | null; events: ProgressEvent[] };
export type SubmitResult = { submitted_at: string; answers: Answers; diagram?: VectorDiagramData | null; events: ProgressEvent[] };
export type FieldEvaluation = { expected: number; formula: string; correct: boolean; filled: boolean };
export type StudentReport = Run & { student_id: string; group_id: string; name: string; started_at: string; evaluation?: Record<string, FieldEvaluation>; events: (ProgressEvent & { recorded_at: string })[] };
export type MemberStatus = 'not_started' | 'in_progress' | 'submitted';
export type AssignmentReport = {
  id: string; title: string; starts: number; submissions: number; field_count: number; median_seconds: number | null;
  event_counts: Partial<Record<EventKind, number>>; steps: { number: number; title: string; completed: number }[];
  members: { student_id: string; name: string; number: number | null; run_id: string | null; variant_number: number | null; status: MemberStatus; filled: number }[];
};
export type GroupReport = { id: string; code: string; total_students: number; assignments: AssignmentReport[] };

export type LevelProgress = {
  id: string; title: string; short: string; total_blocks: number; attempted_blocks: number;
  first_correct: number; latest_correct: number; attempts: number; correct_attempts: number;
  hinted_attempts: number; median_ms: number | null;
};
export type StudentReview = {
  kind: 'overall' | 'study' | 'practice'; target_key: string; grade: string | null;
  comment: string; updated_at: string;
};
export type ManageLevel = Level & { position: number };
export type ManageQuestion = {
  prompt: string; answer: string; solution: string; unit: string; choices: string[]; tolerance: string;
};
export type ManageChunkSummary = {
  slug: string; revision: number; position: number; level: string; title: string;
  pages: Record<string, number>; question_count: number; has_attempts: boolean;
};
export type ManageChunk = ManageChunkSummary & {
  summary: string; formula: string; hint: string; questions: ManageQuestion[];
};
export type ManageMaterial = {
  key: string; code: string; kind: 'lecture' | 'practice' | 'lab'; slug: string;
  title: string; summary: string; pages: number; position: number; teacher_only: boolean;
  origin_url: string; has_pdf: boolean; href: string | null; sections: Section[];
};
export type ManageGroup = { id: string; code: string; student_count: number };
export type ManageGroupAssignment = {
  id: string; test_version_id: string; title: string; revision: number; run_count: number;
};
export type ManageGroupDetail = ManageGroup & {
  assignment_count: number; lesson_count: number; attempt_count: number; assignments: ManageGroupAssignment[];
};
export type ManageStudent = {
  id: string; login: string; display_name: string; roster_number: number | null; has_activity: boolean;
};
export type ManageTestVersion = {
  id: string; practice_id: string; practice_title: string; revision: number; title: string; schema: TestSchema;
};
export type VariantParameters = Record<string, any>;
export type StarParameters = VariantParameters;
export type ManageVariant = {
  id: string; number: number; generator_version: number; fingerprint: string;
  parameters: VariantParameters; reference: Record<string, number> | null; in_use: boolean;
};
export type PreviewGradeResult = {
  normalized: string; correct: boolean; expected: string; solution: string;
};
