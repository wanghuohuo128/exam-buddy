/**
 * 全项目唯一类型真源。
 * 所有实体、枚举、算法输入输出均在此定义，其它模块只允许 import，不允许重复定义。
 */

/* ==================== 基础别名 ==================== */

/** 'YYYY-MM-DD'，本地时间语义，全项目唯一日期键 */
export type DateKey = string;
/** ISO 时间戳字符串 */
export type IsoTs = string;
export type ExamLevel = 'primary' | 'intermediate' | 'cpa';
export type Intensity = 'complete' | 'steady' | 'standard' | 'sprint';
export type TaskType = 'VIDEO' | 'QUIZ' | 'REVIEW' | 'WORD' | 'MOCK';
export type TaskStatus = 'pending' | 'in_progress' | 'done' | 'partial' | 'dropped' | 'deferred';
/**
 * 任务来源（DECISIONS D6）。
 * 用于区分同类型（尤其 `REVIEW`）任务的不同语义：
 * - `'wrong-book'`：由 `wrong_questions` 按艾宾浩斯 D+1/D+3/D+7 派生的**错题重练卡**。
 *   ⚠️ 只有这一来源受 P0-16③「单日合计 ≤ 20 min」约束。
 * - `'sprint-course'`：冲刺串讲班 / 重难点提炼班 / 模考精讲班等**课程内容**，不受该上限约束。
 * - `'chapter-review'`：章节二轮回顾 / 习题班自测 / P4 特区复习（非错题派生），不受该上限约束。
 * - `'video-course'`：基础精讲等**新课视频**，不受该上限约束。
 */
export type TaskSource = 'wrong-book' | 'sprint-course' | 'chapter-review' | 'video-course';
/**
 * 日类型（DECISIONS D9）。
 * - `weekday` / `weekend`：普通工作日 / 周末
 * - `light`：**结账轻量日** —— 只排 WORD / 错题重练 / 复习，不排新章节 VIDEO（D9）
 * - `holiday`：法定节假日，按当天物理容量排（黄金复习期）
 * - `crash`：P4 终极冲刺特区（已确认请假）
 * - `rest`：完全休息，不排任务、不结算、不顺延
 */
export type DayType = 'weekday' | 'weekend' | 'rest' | 'holiday' | 'overtime' | 'crash' | 'light';
export type SlotId =
  | 'weekday-morning'
  | 'weekday-lunch'
  | 'weekday-commute'
  | 'weekday-evening-a'
  | 'weekday-evening-b'
  | 'weekend-morning'
  | 'weekend-afternoon'
  | 'weekend-evening';
export type StageId = 'preview' | 'basic' | 'exercise' | 'sprint' | 'mock';
export type ChapterLevel = 'master' | 'familiar' | 'know';
export type Cognitive = 'high' | 'normal';
export type QuestionType = 'single' | 'multiple' | 'judge';
export type MilestoneType = 'register' | 'pay' | 'admission' | 'exam' | 'score';
/** 例外日类型（DECISIONS D3 / D9 / D10）；`light` = 结账轻量日 */
export type ExceptionType = 'rest' | 'overtime' | 'holiday' | 'crash' | 'light';
export type Tone = 'gentle' | 'warm' | 'cheer' | 'rest';
export type WordLevel = 'CET4' | 'CET6';
export type QuizSource = 'chapter' | 'wrong' | 'mock' | 'quick';

export type Result<T> = { ok: true; data: T } | { ok: false; error: string };

/* ==================== 东奥课程元数据（DECISIONS D12 第 2 条） ==================== */

/**
 * 授课老师 id（硬性绑定）。
 * 命名规范：拼音全拼连字符；**展示名一律取自 `TEACHER_NAMES`，任何组件不得硬编码中文名。**
 */
export type TeacherId = 'zhang-jingfu' | 'zheng-xiaobo' | 'guo-shoujie';

/** 章级东奥课程信息；`Chapter.dongao` 承载 */
export interface DongaoCourseMeta {
  teacherId: TeacherId;
  /** 课程名，如「基础精讲班」「零基础前导班」 */
  courseName: string;
  /** 该章在课程中的位置（第 no 章） */
  positionNo: number;
  /** 该章所在课程的总章数 */
  positionTotal: number;
  /** 该章对应的讲次区间（可选；章级建模下的近似，用于卡片展示） */
  lectureFrom?: number;
  lectureTo?: number;
}

/* ==================== 初级/中级 → 注会 覆盖映射（DECISIONS D12 第 7/8 条） ==================== */

/** 覆盖程度：full=完整覆盖 / partial=部分覆盖（深度或题型有差） / none=注会未覆盖 */
export type CoverageKind = 'full' | 'partial' | 'none';

export interface CoverageMapping {
  /** 规范：`cov-${sourceSubjectId}-ch${pad2(index)}`（见 ARCH D12 §10-3） */
  id: string;
  /** 被覆盖方（初级/中级科目）：primary-practice | primary-law | intermediate-accounting | intermediate-finance | intermediate-law */
  sourceSubjectId: string;
  sourceChapterIndex: number;
  kind: CoverageKind;
  /** 覆盖它的注会章节 id 列表（可多对多）；`kind='none'` 时为空数组 */
  cpaChapterIds: string[];
  /** 面向用户的依据说明（可选） */
  note?: string;
}

/** 查询结果的规范化行（纯函数输出，UI 直接渲染） */
export interface CoverageRow {
  sourceSubjectId: string;
  sourceSubjectName: string;
  sourceChapterIndex: number;
  sourceChapterTitle: string;
  kind: CoverageKind;
  /** `kind !== 'none'` */
  covered: boolean;
  /** 可追溯依据（注会章节 id） */
  cpaChapterIds: string[];
  /** 依据对应的注会章节标题 */
  cpaChapterTitles: string[];
  /** 是否与税法相关（UI 置顶高亮用） */
  taxRelated: boolean;
  note?: string;
}

/** 打卡卡片「注会覆盖了哪些」的聚合摘要 */
export interface CoverageSummary {
  /** 覆盖到的初级/中级考点数 */
  coveredCount: number;
  /** 注会未覆盖的考点数 */
  gapCount: number;
  /** 逐科统计 */
  bySubject: Record<string, { covered: number; gap: number }>;
  /** 未覆盖清单（突出展示，尤其税法） */
  gaps: CoverageRow[];
}

/* ==================== 筑基期串行门控（DECISIONS D12 第 3/4 条） ==================== */

export interface SerialGateState {
  /** 门控是否生效（仅在 P1 窗口内 true） */
  enabled: boolean;
  /** 串行顺序，固定 ['cpa-accounting','cpa-finance','cpa-law'] */
  order: string[];
  /** 当前活跃科目 id（唯一允许排入新章节的科目） */
  activeSubjectId: string;
  /** 已全部章节排完的科目 */
  completedSubjectIds: string[];
}

/* ==================== 四阶段主线（PHASE_TEMPLATE / resolvePhases） ==================== */

export interface PhaseSubject {
  subjectId: string;
  /** 该阶段涉及的章节范围（含端点） */
  chapterFrom: number;
  chapterTo: number;
  /**
   * 本阶段主线的**阶段分区**（partition）——哪些 `StageId` 归本阶段。
   *
   * DECISIONS D12 起语义由「重点推进」升级为「主线阶段分区」：
   *   P1=['preview','basic'] / P2=['exercise'] / P3=['sprint','mock']
   * 三者并集 = `COURSE_STAGES` 全部 id 且两两不交（阶段分区不变式）。
   * 缺省 = 全阶段（向后兼容）。
   */
  focusStages?: StageId[];
}

export interface PhaseDef {
  id: 'P1' | 'P2' | 'P3' | 'P4';
  name: string;
  from: string;
  to: string;
  /** 边界来源：P1 = 'derivedFromSerial'；其余 = 'derivedFromSerial'（由 P1 派生） */
  toRule?: 'fixed' | 'derivedFromSerial';
  note: string;
  subjects: PhaseSubject[];
  /** P1：严格串行门控 */
  serial?: boolean;
  /** P4 特区：只出 MOCK / REVIEW / QUIZ，不学新章节 */
  crash?: boolean;
}

/* ==================== 配置类实体 ==================== */

export interface Settings {
  id: 'singleton';
  userName: string;
  intensity: Intensity;
  /** 每日主线投放预算（分钟） */
  dailyBudgetMinutes: { weekday: number; weekend: number };
  /** D3：8/30–9/3 是否已确认请假（决定是否启用 P4 特区） */
  crashLeaveConfirmed: boolean;
  quizCountPerChapter: number;
  deferWindowDays: number;
  deferMaxMinutesPerDay: number;
  deferMaxRatioPerDay: number;
  reviewIntervals: number[];
  wrongToMasterCount: number;
  notificationEnabled: boolean;
  notificationLeadMinutes: number;
  wordCountPerCheckIn: number;
  lunchSlotEnabled: boolean;
  commuteSlotEnabled: boolean;
  /** D9：结账日（月末最后 1 天 + 每月 1/2/3 号）是否启用轻量规则 */
  closingDayEnabled: boolean;
  /** D9：结账日每日主线预算（分钟），默认 60 =「留 1 小时」 */
  closingDayMinutes: number;
  /** D10：被用户单独切成「轻量」的假期 id；未列入的假期一律按黄金复习期（用满容量） */
  lightHolidayIds: string[];
  /** D10：假期转轻量时的每日分钟数 */
  lightHolidayMinutes: number;
  /** D11：抢跑后是否自动重排剩余计划（默认开启） */
  rescheduleOnAhead: boolean;
  /** D12：筑基期是否启用「严格串行」门控（默认 true；仅作展示/调试，主开关是阶段边界本身） */
  foundationSerialEnabled?: boolean;
  /** D12：串行首学是否已完成（标记，用于 UI 切换文案） */
  foundationFirstPassDone?: boolean;
  lastSettledDate?: DateKey;
  careModeUntil?: DateKey;
  consecutiveDebtDays: number;
  lastBackupAt?: IsoTs;
  planGeneratedAt?: IsoTs;
  planVersion: number;
  onboardingDone: boolean;
  iosGuideShown: boolean;
  planStartDate: DateKey;
  createdAt: IsoTs;
  updatedAt: IsoTs;
}

export interface Exam {
  id: ExamLevel;
  name: string;
  level: ExamLevel;
  startDate: DateKey;
  endDate: DateKey;
  isEstimated: boolean;
  estimatedBasis: string;
  officialSourceUrl?: string;
}

export interface Subject {
  id: string;
  examId: ExamLevel;
  name: string;
  fullName: string;
  difficulty: 1 | 2 | 3 | 4 | 5;
  chapterCount: number;
  /** 单科建议总学时（重叠前） */
  plannedHours: number;
  /** 去重后净学时（中级三科为「差异补漏」学时） */
  netHours: number;
  overlapWith?: string;
  overlapRatio?: number;
  color: string;
  enabled: boolean;
  order: number;
  /** 东奥授课老师（仅注会三科赋值；初级/中级为空）——硬性绑定见 config.ts */
  teacherId?: TeacherId;
}

export interface Chapter {
  id: string;
  subjectId: string;
  index: number;
  title: string;
  importance: 1 | 2 | 3 | 4 | 5;
  level: ChapterLevel;
  /** 该章「基础班」预计分钟 */
  estMinutes: number;
  module?: string;
  isKeyChapter: boolean;
  cognitive: Cognitive;
  memoryHeavy: boolean;
  slotPreference: SlotId | 'any';
  /** 东奥课程元数据（DECISIONS D12 第 2 条）；老库未重种时为 undefined，UI 需空值兜底 */
  dongao?: DongaoCourseMeta;
}

export interface CourseStage {
  id: StageId;
  name: string;
  order: 1 | 2 | 3 | 4 | 5;
  timeRatio: number;
  canDefer: boolean;
  canTrim: boolean;
  dongaoNameHint: string;
}

export interface TimeSlot {
  id: SlotId;
  name: string;
  dayType: 'weekday' | 'weekend';
  startTime: string;
  endTime: string;
  minutes: number;
  enabled: boolean;
  priority: number;
  weight: number;
  allowedTypes: TaskType[];
  preferTrait?: 'highCognitive' | 'memory' | 'drill';
  contentHint: string;
}

export interface Milestone {
  id: string;
  examId: ExamLevel;
  type: MilestoneType;
  name: string;
  startDate: DateKey;
  endDate?: DateKey;
  isEstimated: boolean;
  reminderDays: number[];
  note?: string;
}

export interface ExceptionDay {
  date: DateKey;
  type: ExceptionType;
  /** 相对当日预算的乘法系数；使用 `budgetOverride` / `fullCapacity` 时该值不参与计算 */
  ratio: number;
  /**
   * 绝对每日主线预算（分钟），优先于 `ratio` 乘法（DECISIONS D9 / D10）。
   * 结账轻量日 = 60；用绝对值而非系数，是为了让「留 1 小时」在周末也精确等于 1 小时。
   */
  budgetOverride?: number;
  /** 是否按当天物理容量排满（法定节假日 = 黄金复习期，DECISIONS D10） */
  fullCapacity?: boolean;
  /** 展示用标签，如「结账日·轻量」「国庆中秋」 */
  label?: string;
  /** 所属节假日 id（用于设置页逐假期开关） */
  holidayId?: string;
  /** 日期为预估（官方未公布） */
  isEstimated?: boolean;
  note?: string;
}

/* ==================== 计划与执行 ==================== */

export interface Task {
  id: string;
  date: DateKey;
  slotId: SlotId;
  subjectId: string;
  chapterId?: string;
  stageId: StageId;
  type: TaskType;
  /** 任务来源；仅 `'wrong-book'`（艾宾浩斯错题重练）受单日 20min 上限约束（DECISIONS D6） */
  source?: TaskSource;
  title: string;
  courseName?: string;
  lessonNo?: number;
  lessonRange?: string;
  plannedMinutes: number;
  completedMinutes: number;
  status: TaskStatus;
  priority: 1 | 2 | 3 | 4 | 5;
  isBonus: boolean;
  isDeferredFrom?: string;
  questionIds?: string[];
  /**
   * 任务被顺延/抢跑后，记录它**原本**排定的日期（DECISIONS D11）。
   * `date !== scheduledDate` 即说明这条任务被搬动过；抢跑场景下 `date < scheduledDate`。
   */
  scheduledDate?: DateKey;
  /**
   * 抢跑标记（DECISIONS D11）：该任务被**提前**在 `completedAheadOfDate` 这天完成，
   * 而它原本排在更晚的 `scheduledDate`。用于统计抢跑分钟数与热力图角标。
   */
  completedAheadOfDate?: DateKey;
  planVersion: number;
  checkedInAt?: IsoTs;
  createdAt: IsoTs;
  updatedAt: IsoTs;
}

export interface DailyPlan {
  id: DateKey;
  date: DateKey;
  dayType: DayType;
  totalPlannedMinutes: number;
  totalCompletedMinutes: number;
  bonusPlannedMinutes: number;
  bonusCompletedMinutes: number;
  status: 'pending' | 'partial' | 'done' | 'rest';
  checkInCount: number;
  isStreakDay: boolean;
  deferInMinutes: number;
  deferOutMinutes: number;
  settled: boolean;
  /** 当日**超出计划**完成、且提前完成了未来任务的分钟数（DECISIONS D11 抢跑） */
  aheadMinutes?: number;
  /** 补卡回滚时保留原值：是否已因抢跑触发过计划重排，避免重复提醒 */
  rescheduledAt?: IsoTs;
}

export interface CheckIn {
  id: string;
  date: DateKey;
  slotId: SlotId;
  taskId?: string;
  minutes: number;
  type: 'normal' | 'makeup';
  makeupForDate?: DateKey;
  checkedInAt: IsoTs;
  wordIds: string[];
  encouragementId: string;
  note?: string;
}

export interface Deferral {
  id: string;
  fromDate: DateKey;
  fromTaskId: string;
  minutes: number;
  windowEndDate: DateKey;
  distribution: { date: DateKey; minutes: number }[];
  droppedTaskIds: string[];
  status: 'active' | 'reverted' | 'closed';
  createdAt: IsoTs;
}

export interface ProgressSnapshot {
  date: DateKey;
  completedMinutes: number;
  plannedMinutes: number;
  completionRate: number;
  checkInCount: number;
  streakDays: number;
  totalCompletedHours: number;
  plannedCumulativeHours: number;
  deviationDays: number;
}

/* ==================== 题库 ==================== */

export interface QuestionOption {
  key: string;
  text: string;
}

export interface Question {
  id: string;
  subjectId: string;
  chapterId: string;
  type: QuestionType;
  stem: string;
  options: QuestionOption[];
  answer: string[];
  explanation: string;
  difficulty: 1 | 2 | 3 | 4 | 5;
  tags: string[];
  applicableYear: number;
  isHighFrequency: boolean;
}

/**
 * 题库作者书写用的紧凑行格式。
 * 由 `src/data/questions/index.ts` 的 buildQuestions() 展开为 Question。
 */
export interface QuestionRow {
  /** 章节序号，用于拼 chapterId： `${subjectId}-ch${pad2(no)}` */
  chapterIndex: number;
  type: QuestionType;
  stem: string;
  options: string[];
  answer: string;
  explanation: string;
  difficulty: 1 | 2 | 3 | 4 | 5;
  tags: string[];
  isHighFrequency: boolean;
}

export interface QuizAttempt {
  id: string;
  taskId?: string;
  chapterId: string;
  date: DateKey;
  questionIds: string[];
  correctCount: number;
  totalCount: number;
  durationSec: number;
  source: QuizSource;
}

export interface QuizAnswer {
  id: string;
  attemptId: string;
  questionId: string;
  userAnswer: string[];
  isCorrect: boolean;
  answeredAt: IsoTs;
}

export interface WrongQuestion {
  id: string;
  questionId: string;
  subjectId: string;
  chapterId: string;
  wrongCount: number;
  correctStreak: number;
  firstWrongAt: IsoTs;
  lastWrongAt: IsoTs;
  nextReviewDate: DateKey;
  mastered: boolean;
}

/* ==================== 激励内容 ==================== */

export interface Encouragement {
  id: string;
  text: string;
  tone: Tone;
  lastShownAt?: IsoTs;
}

export interface Word {
  id: string;
  word: string;
  phonetic: string;
  pos: string;
  meaning: string;
  exampleEn: string;
  exampleCn: string;
  tip?: string;
  level: WordLevel;
  lastShownAt?: IsoTs;
}

/* ==================== 算法输入输出 ==================== */

export interface SupplyReport {
  totalSupplyMinutes: number;
  byPhase: Record<string, number>;
  byDate: Record<DateKey, number>;
}

export interface DemandReport {
  totalDemandMinutes: number;
  /** 复习/自测/单词卡的额外开销量（不计入 supply/demand 比值，见 ARCH 5.2 说明） */
  overheadMinutes: number;
  bySubject: Record<string, number>;
  byPhase: Record<string, number>;
}

export interface FeasibilityReport {
  supplyMinutes: number;
  demandMinutes: number;
  ratio: number;
  feasible: boolean;
}

export interface StageCompression {
  stageId: StageId;
  fromRatio: number;
  toRatio: number;
}

export interface SubjectAllocation {
  subjectId: string;
  keepRatio: number;
  hours: number;
}

export interface TrimReport {
  ratioBefore: number;
  ratioAfter: number;
  degradedChapterIds: string[];
  compressedStages: StageCompression[];
  subjectAllocations: SubjectAllocation[];
  reducedLessonCount: number;
  message: string;
}

export interface PlanResult {
  tasks: Task[];
  bonusTasks: Task[];
  dailyPlans: DailyPlan[];
  milestones: Task[];
  feasibility: FeasibilityReport;
  trim: TrimReport;
  /**
   * 本轮实际使用的阶段窗口（DECISIONS D12 §3.4）。
   * P1 的 `to` 由两遍 probe 派生（§4.2 算法 B），其余阶段顺势后移。
   * UI 阶段展示统一读取此处，避免与生成器使用的窗口不一致。
   */
  phases?: PhaseDef[];
  generatedAt: IsoTs;
  planVersion: number;
}

/** 计划生成器上下文（纯数据，便于单测构造） */
export interface PlanContext {
  planVersion: number;
  startDate: DateKey;
  endDate: DateKey;
  settings: Settings;
  exams: Exam[];
  subjects: Subject[];
  chapters: Chapter[];
  stages: CourseStage[];
  slots: TimeSlot[];
  exceptions: ExceptionDay[];
  milestones: Milestone[];
  wrongQuestions: WrongQuestion[];
  generatedAt: IsoTs;
}

/** 「章节-阶段-讲次」扁平序列项 */
export interface SequenceItem {
  id: string;
  subjectId: string;
  chapterId: string;
  chapterIndex: number;
  stageId: StageId;
  type: TaskType;
  /** 任务来源（DECISIONS D6）；承载至 `Task.source` */
  source?: TaskSource;
  titles: string;
  lessonNo?: number;
  minutes: number;
  remaining: number;
  priority: 1 | 2 | 3 | 4 | 5;
  order: number;
  /** 记忆型（经济法类）章节标记，供时段匹配使用 */
  memoryHeavy: boolean;
  /** 可排入的最早日期（阶段起点） */
  earliestDate: DateKey;
  /** 可排入的最晚日期（阶段终点） */
  latestDate: DateKey;
}

/* ==================== 结算 / 顺延 输入输出 ==================== */

export interface SettleDayInput {
  date: DateKey;
  dailyPlan?: DailyPlan;
  tasks: Task[];
  checkIns: CheckIn[];
  exceptions: ExceptionDay[];
  previousSnapshot?: ProgressSnapshot;
  /** 计划起始日，用于计算累计计划学时 */
  planStartDate: DateKey;
  cumulativePlannedBefore: number;
  cumulativeCompletedBefore: number;
  streakBefore: number;
  todayKey: DateKey;
}

export interface SettleDayResult {
  dailyPlan: DailyPlan;
  taskUpdates: Task[];
  snapshot: ProgressSnapshot;
  debtMinutes: number;
  skipped: boolean;
  reason?: string;
}

export interface DeferralInput {
  fromDate: DateKey;
  fromTaskId: string;
  debtMinutes: number;
  dailyPlans: DailyPlan[];
  tasks: Task[];
  chapters: Chapter[];
  stages: CourseStage[];
  exceptions: ExceptionDay[];
  examDates: DateKey[];
  settings: Settings;
  planVersion: number;
  nowIso: IsoTs;
}

export interface DeferralResult {
  deferral: Deferral;
  dailyPlanUpdates: DailyPlan[];
  taskUpdates: Task[];
  newTasks: Task[];
  enteredCareMode: boolean;
  careModeUntil?: DateKey;
}

export interface MakeupInput {
  forDate: DateKey;
  taskId: string;
  minutes: number;
  dailyPlans: DailyPlan[];
  tasks: Task[];
  deferrals: Deferral[];
  settings: Settings;
  nowIso: IsoTs;
}

export interface MakeupResult {
  ok: boolean;
  error?: string;
  checkIn?: CheckIn;
  taskUpdates: Task[];
  dailyPlanUpdates: DailyPlan[];
  deferralUpdates: Deferral[];
  consecutiveDebtDays: number;
}

/* ==================== 出题 / 判分 ==================== */

export interface PickQuestionsInput {
  chapterId: string;
  subjectId: string;
  questions: Question[];
  count: number;
  seed: string;
}

export interface GradedAnswer {
  questionId: string;
  userAnswer: string[];
  correctAnswer: string[];
  isCorrect: boolean;
  /** 多选题漏选标记（用于 UI 明示「漏选不得分」） */
  partial: boolean;
}

export interface GradeResult {
  questionIds: string[];
  correctCount: number;
  totalCount: number;
  answers: GradedAnswer[];
}

export interface WrongBookUpdate {
  existing?: WrongQuestion;
  next: WrongQuestion;
}

/* ==================== 备份 ==================== */

/** 应用级键值元数据（如 seed 标记、计划版本说明） */
export interface AppMetaRow {
  key: string;
  value: string;
}

export interface BackupPayload {
  app: 'exam-buddy';
  schemaVersion: number;
  exportedAt: IsoTs;
  settings: Settings | null;
  exams: Exam[];
  subjects: Subject[];
  chapters: Chapter[];
  stages: CourseStage[];
  slots: TimeSlot[];
  milestones: Milestone[];
  exceptions: ExceptionDay[];
  tasks: Task[];
  dailyPlans: DailyPlan[];
  checkIns: CheckIn[];
  deferrals: Deferral[];
  snapshots: ProgressSnapshot[];
  questions: Question[];
  attempts: QuizAttempt[];
  answers: QuizAnswer[];
  wrongQuestions: WrongQuestion[];
  words: Word[];
  encouragements: Encouragement[];
}
