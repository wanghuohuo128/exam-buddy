import Dexie, { type Table } from 'dexie';
import type {
  AppMetaRow,
  BackupPayload,
  Chapter,
  CheckIn,
  CourseStage,
  DailyPlan,
  Deferral,
  Encouragement,
  Exam,
  ExceptionDay,
  Milestone,
  ProgressSnapshot,
  Question,
  QuizAnswer,
  QuizAttempt,
  Settings,
  Subject,
  Task,
  TimeSlot,
  WrongQuestion,
  Word,
} from '@/types';

/**
 * Dexie 持久化层 —— 项目唯一数据出口。
 * 领域层不直接触碰 Dexie，UI 层只通过 store/hooks 的 useLiveQuery 订阅。
 */

export const DB_NAME = 'exam_buddy';
/**
 * 当前 schema 版本（Dexie `version()` 号）。历史 `version()` 调用必须保留，
 * 否则老库不会走迁移；版本号只能单调递增。
 *
 * v1 = 首版表结构 · v2 = 去掉 words / encouragements 上无人使用的 `lastShownAt` 索引
 */
export const DB_VERSION = 2;
/** 首版表结构对应的版本号（单独保留，便于看清「基础 + 增量」的分层） */
const BASE_SCHEMA_VERSION = 1;

/**
 * v1 的完整表结构。抽成常量是为了让「老库 → 新库」的迁移测试能用同一份声明
 * 造出一个真实的 v1 库（见 `tests/db-migration.test.ts`），避免测试里手抄一遍表结构。
 */
export const BASE_SCHEMA: Record<string, string> = {
  settings: 'id',
  exams: 'id, level, startDate',
  subjects: 'id, examId, order',
  chapters: 'id, subjectId, index, [subjectId+index]',
  stages: 'id, order',
  slots: 'id, dayType',
  milestones: 'id, examId, startDate, type',
  exceptions: 'date, type',
  tasks: 'id, date, [date+slotId], subjectId, chapterId, status, planVersion, type',
  dailyPlans: 'id, date, status, dayType',
  checkIns: 'id, date, [date+slotId], type, makeupForDate',
  questions: 'id, chapterId, subjectId, type, isHighFrequency',
  attempts: 'id, chapterId, date, source',
  answers: 'id, attemptId, questionId',
  wrongQuestions: 'id, questionId, subjectId, chapterId, mastered, nextReviewDate',
  words: 'id, level, lastShownAt',
  encouragements: 'id, tone, lastShownAt',
  deferrals: 'id, fromDate, status',
  snapshots: 'date',
  appMeta: 'key',
};
export const BACKUP_SCHEMA_VERSION = 1;

export class ExamBuddyDb extends Dexie {
  settings!: Table<Settings, string>;
  exams!: Table<Exam, string>;
  subjects!: Table<Subject, string>;
  chapters!: Table<Chapter, string>;
  stages!: Table<CourseStage, string>;
  slots!: Table<TimeSlot, string>;
  milestones!: Table<Milestone, string>;
  exceptions!: Table<ExceptionDay, string>;
  tasks!: Table<Task, string>;
  dailyPlans!: Table<DailyPlan, string>;
  checkIns!: Table<CheckIn, string>;
  questions!: Table<Question, string>;
  attempts!: Table<QuizAttempt, string>;
  answers!: Table<QuizAnswer, string>;
  wrongQuestions!: Table<WrongQuestion, string>;
  words!: Table<Word, string>;
  encouragements!: Table<Encouragement, string>;
  deferrals!: Table<Deferral, string>;
  snapshots!: Table<ProgressSnapshot, string>;
  appMeta!: Table<AppMetaRow, string>;

  constructor(name: string = DB_NAME) {
    super(name);
    this.version(BASE_SCHEMA_VERSION).stores(BASE_SCHEMA);

    /* v2：去掉 words / encouragements 上的 `lastShownAt` 索引 ——
     * 奖励去重已统一走打卡窗口（`domain/rewards.ts` 的 15 / 30 天），没有任何查询再按它排序；
     * 抢跑语池是静态常量、其「本会话已展示」只记在内存对象上。
     * 只删索引，类型里的字段保留（`Home.tsx` 仍在用）。 */
    this.version(DB_VERSION).stores({
      words: 'id, level',
      encouragements: 'id, tone',
    });

    /* PWA 可能同时开着旧标签页：老连接不主动让路，升级事务会被永久阻塞，
     * 表现为「应用一直停在启动骨架」。收到 versionchange 就关掉自己。 */
    this.on('versionchange', () => this.close());
  }
}

export const db = new ExamBuddyDb();

/* ==================== 元数据 ==================== */

export async function getMeta(key: string): Promise<string | undefined> {
  const row = await db.appMeta.get(key);
  return row?.value;
}

export async function setMeta(key: string, value: string): Promise<void> {
  await db.appMeta.put({ key, value });
}

/* ==================== 设置 ==================== */

export async function getSettings(): Promise<Settings | undefined> {
  return db.settings.get('singleton');
}

export async function putSettings(settings: Settings): Promise<void> {
  await db.settings.put(settings);
}

export async function patchSettings(patch: Partial<Settings>): Promise<void> {
  const current = await getSettings();
  if (!current) {
    return;
  }
  await db.settings.put({ ...current, ...patch, updatedAt: new Date().toISOString() });
}

/** 首屏骨架用的 6 个镜像字段 */
export interface SettingsMirror {
  onboardingDone: boolean;
  intensity: Settings['intensity'];
  streakDays: number;
  todayTotalPlanned: number;
  todayTotalCompleted: number;
  lastSettledDate?: string;
}

const MIRROR_KEY = 'exam-buddy.mirror';

export function writeMirror(mirror: SettingsMirror): void {
  if (typeof localStorage === 'undefined') {
    return;
  }
  try {
    localStorage.setItem(MIRROR_KEY, JSON.stringify(mirror));
  } catch {
    /* localStorage 不可用时静默降级 */
  }
}

export function readMirror(): SettingsMirror | undefined {
  if (typeof localStorage === 'undefined') {
    return undefined;
  }
  try {
    const raw = localStorage.getItem(MIRROR_KEY);
    return raw ? (JSON.parse(raw) as SettingsMirror) : undefined;
  } catch {
    return undefined;
  }
}

/* ==================== 批量读写 ==================== */

/** 一次性写入计划产物（约 1000+ 条任务，必须批量写） */
export async function bulkWritePlan(input: {
  tasks: Task[];
  bonusTasks: Task[];
  dailyPlans: DailyPlan[];
}): Promise<void> {
  const all = [...input.tasks, ...input.bonusTasks];
  await db.transaction('rw', db.tasks, db.dailyPlans, async () => {
    if (all.length > 0) {
      await db.tasks.bulkPut(all);
    }
    if (input.dailyPlans.length > 0) {
      await db.dailyPlans.bulkPut(input.dailyPlans);
    }
  });
}

/**
 * 清空计划类数据（重排用），保留题库与静态配置。
 *
 * @param preserveBefore 可选（DECISIONS D12 §5.3）：给定时**只删除 `date >= preserveBefore`**
 *   的 `tasks` / `dailyPlans`，`date < preserveBefore` 的历史原样保留（打卡记录本就不在此表，天然不动）。
 *   未传时维持旧行为（全量清空 tasks/dailyPlans/deferrals），向后兼容既有调用。
 */
export async function clearPlanData(preserveBefore?: string): Promise<void> {
  await db.transaction('rw', db.tasks, db.dailyPlans, db.deferrals, async () => {
    if (preserveBefore) {
      await db.tasks.where('date').aboveOrEqual(preserveBefore).delete();
      await db.dailyPlans.where('date').aboveOrEqual(preserveBefore).delete();
    } else {
      await db.tasks.clear();
      await db.dailyPlans.clear();
      await db.deferrals.clear();
    }
  });
}

/** 清空全部数据（导入备份前使用） */
export async function clearAllData(): Promise<void> {
  await db.transaction(
    'rw',
    [
      db.settings,
      db.exams,
      db.subjects,
      db.chapters,
      db.stages,
      db.slots,
      db.milestones,
      db.exceptions,
      db.tasks,
      db.dailyPlans,
      db.checkIns,
      db.questions,
      db.attempts,
      db.answers,
      db.wrongQuestions,
      db.words,
      db.encouragements,
      db.deferrals,
      db.snapshots,
      db.appMeta,
    ],
    async () => {
      await Promise.all([
        db.settings.clear(),
        db.exams.clear(),
        db.subjects.clear(),
        db.chapters.clear(),
        db.stages.clear(),
        db.slots.clear(),
        db.milestones.clear(),
        db.exceptions.clear(),
        db.tasks.clear(),
        db.dailyPlans.clear(),
        db.checkIns.clear(),
        db.questions.clear(),
        db.attempts.clear(),
        db.answers.clear(),
        db.wrongQuestions.clear(),
        db.words.clear(),
        db.encouragements.clear(),
        db.deferrals.clear(),
        db.snapshots.clear(),
        db.appMeta.clear(),
      ]);
    },
  );
}

/** 导出全量数据 */
export async function exportAll(): Promise<BackupPayload> {
  const [
    settings,
    exams,
    subjects,
    chapters,
    stages,
    slots,
    milestones,
    exceptions,
    tasks,
    dailyPlans,
    checkIns,
    questions,
    attempts,
    answers,
    wrongQuestions,
    words,
    encouragements,
    deferrals,
    snapshots,
  ] = await Promise.all([
    db.settings.get('singleton'),
    db.exams.toArray(),
    db.subjects.toArray(),
    db.chapters.toArray(),
    db.stages.toArray(),
    db.slots.toArray(),
    db.milestones.toArray(),
    db.exceptions.toArray(),
    db.tasks.toArray(),
    db.dailyPlans.toArray(),
    db.checkIns.toArray(),
    db.questions.toArray(),
    db.attempts.toArray(),
    db.answers.toArray(),
    db.wrongQuestions.toArray(),
    db.words.toArray(),
    db.encouragements.toArray(),
    db.deferrals.toArray(),
    db.snapshots.toArray(),
  ]);

  return {
    app: 'exam-buddy',
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    settings: settings ?? null,
    exams,
    subjects,
    chapters,
    stages,
    slots,
    milestones,
    exceptions,
    tasks,
    dailyPlans,
    checkIns,
    questions,
    attempts,
    answers,
    wrongQuestions,
    words,
    encouragements,
    deferrals,
    snapshots,
  };
}

/** 全量还原（先清库后写入） */
export async function importAll(payload: BackupPayload): Promise<void> {
  await clearAllData();
  await db.transaction(
    'rw',
    [
      db.settings,
      db.exams,
      db.subjects,
      db.chapters,
      db.stages,
      db.slots,
      db.milestones,
      db.exceptions,
      db.tasks,
      db.dailyPlans,
      db.checkIns,
      db.questions,
      db.attempts,
      db.answers,
      db.wrongQuestions,
      db.words,
      db.encouragements,
      db.deferrals,
      db.snapshots,
    ],
    async () => {
      if (payload.settings) await db.settings.put(payload.settings);
      if (payload.exams.length) await db.exams.bulkPut(payload.exams);
      if (payload.subjects.length) await db.subjects.bulkPut(payload.subjects);
      if (payload.chapters.length) await db.chapters.bulkPut(payload.chapters);
      if (payload.stages.length) await db.stages.bulkPut(payload.stages);
      if (payload.slots.length) await db.slots.bulkPut(payload.slots);
      if (payload.milestones.length) await db.milestones.bulkPut(payload.milestones);
      if (payload.exceptions.length) await db.exceptions.bulkPut(payload.exceptions);
      if (payload.tasks.length) await db.tasks.bulkPut(payload.tasks);
      if (payload.dailyPlans.length) await db.dailyPlans.bulkPut(payload.dailyPlans);
      if (payload.checkIns.length) await db.checkIns.bulkPut(payload.checkIns);
      if (payload.questions.length) await db.questions.bulkPut(payload.questions);
      if (payload.attempts.length) await db.attempts.bulkPut(payload.attempts);
      if (payload.answers.length) await db.answers.bulkPut(payload.answers);
      if (payload.wrongQuestions.length) await db.wrongQuestions.bulkPut(payload.wrongQuestions);
      if (payload.words.length) await db.words.bulkPut(payload.words);
      if (payload.encouragements.length) await db.encouragements.bulkPut(payload.encouragements);
      if (payload.deferrals.length) await db.deferrals.bulkPut(payload.deferrals);
      if (payload.snapshots.length) await db.snapshots.bulkPut(payload.snapshots);
    },
  );
}
