import type {
  DateKey,
  GradeResult,
  GradedAnswer,
  PickQuestionsInput,
  Question,
  QuizAttempt,
  Settings,
  Task,
  WrongBookUpdate,
  WrongQuestion,
} from '@/types';
import { seededShuffle, take } from '@/lib/random';
import { addDays } from '@/lib/date';
import { REVIEW_MAX_QUESTIONS } from './constants';

/**
 * 出题 / 判分 / 错题本 / 艾宾浩斯（ARCH 5.9）。
 * 判分规则：多选题漏选 = 0 分（PRD P0-14 明确取后者）。
 */

/**
 * 解析本套自测实际用的章节（Known Issue KI-1：裸 `/quiz` 死胡同）。
 *
 * 「我的 → 自测」等入口是 `navigate('/quiz')`，不带 `chapter`；`Quiz.tsx` 原先
 * 直接 `chapterId=''` → 空题 → 渲染「这一章的题还在路上」（根本没选章节却说"这一章"）。
 *
 * 兜底顺序（**只读，不写任何东西**）：
 *  ① 显式带了 `chapter` 参数 → 直接用；
 *  ② 今日主线任务里第一个**题库中确实有题**的章节（保持任务原始顺序）；
 *  ③ 最近一次已完成学习任务的章节（按 date 降序，同样要求有题）；
 *  ④ 都没有 → 返回空串，由页面渲染中性空态。
 *
 * @param input.chapterParam URL 上的 `?chapter=` 参数（无则传空串）
 * @param input.todayTasks   今日主线任务
 * @param input.doneTasks    已完成的学习任务
 * @param input.hasQuestions 「该章节是否有题」的判定，由调用方注入题库查询
 */
export function resolveQuizChapterId(input: {
  chapterParam: string;
  todayTasks: Task[];
  doneTasks: Task[];
  hasQuestions: (chapterId: string) => boolean;
}): string {
  const { chapterParam, todayTasks, doneTasks, hasQuestions } = input;
  if (chapterParam.length > 0) {
    return chapterParam;
  }
  for (const task of todayTasks) {
    const id = task.chapterId;
    if (id && hasQuestions(id)) {
      return id;
    }
  }
  const recent = doneTasks
    .filter((task): task is Task & { chapterId: string } => Boolean(task.chapterId))
    .slice()
    .sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? 1 : -1));
  for (const task of recent) {
    if (hasQuestions(task.chapterId)) {
      return task.chapterId;
    }
  }
  return '';
}

/**
 * 构造一次自测的 attempt 记录（KI-1）。
 *
 * 抽成纯函数是为了**可测**：兜底场景（裸 `/quiz`）必须验证写进去的 `chapterId`
 * 是解析出的真实章节而不是空串 —— 否则同一天多次自测会共用
 * `attempt-<今天>-` 这个 id 互相覆盖。
 *
 * 字段 / 时机 / `source` 语义与原先内联写法**完全一致**，只是把取值来源
 * 从「URL 原始参数」换成「实际作答的那套题所属章节」。
 *
 * `seq`：同一天同一章节的第几套（第一套保持 `attempt-<date>-<chapter>` 的既有 id 形态，
 * 第二套起追加序号）。此前 id 只有 `date + chapter`，同一天同一章做第二次会把第一套覆盖掉。
 */
export function buildQuizAttempt(input: {
  date: DateKey;
  chapterId: string;
  questionIds: string[];
  correctCount: number;
  totalCount: number;
  seq?: number;
}): QuizAttempt {
  const base = `attempt-${input.date}-${input.chapterId}`;
  const seq = input.seq ?? 1;
  return {
    id: seq > 1 ? `${base}-${seq}` : base,
    chapterId: input.chapterId,
    date: input.date,
    questionIds: input.questionIds,
    correctCount: input.correctCount,
    totalCount: input.totalCount,
    durationSec: 0,
    source: 'chapter',
  };
}

/**
 * 本套题里**不属于目标章节**的题数（同科目补齐进来的）。
 * 用于页面提示「本套还有 N 题来自同科其它章节」—— 库小的时候必然发生，不该瞒着用户。
 */
export function foreignQuestionCount(questions: Question[], chapterId: string): number {
  return questions.filter((question) => question.chapterId !== chapterId).length;
}

/** 从章节题库抽题，不足时用同科目其它章节补齐 */
export function pickQuestions(input: PickQuestionsInput): Question[] {
  const chapterPool = input.questions.filter((question) => question.chapterId === input.chapterId);
  const shuffledChapter = seededShuffle(chapterPool, input.seed);
  if (shuffledChapter.length >= input.count) {
    return take(shuffledChapter, input.count);
  }
  const picked = shuffledChapter.slice();
  const pickedIds = new Set(picked.map((question) => question.id));
  const subjectPool = seededShuffle(
    input.questions.filter(
      (question) => question.subjectId === input.subjectId && !pickedIds.has(question.id),
    ),
    `${input.seed}-subject`,
  );
  picked.push(...take(subjectPool, input.count - picked.length));
  return picked;
}

/**
 * 判分。
 * @param questions 本套题目
 * @param userAnswers 题号 → 用户答案（选项 key 数组）
 */
export function grade(
  questions: Question[],
  userAnswers: Record<string, string[]>,
  options?: { partialCredit?: boolean },
): GradeResult {
  const partialCredit = options?.partialCredit ?? false;
  const answers: GradedAnswer[] = [];
  let correctCount = 0;

  for (const question of questions) {
    const user = (userAnswers[question.id] ?? []).slice().sort();
    const correct = question.answer.slice().sort();
    let isCorrect = false;
    let partial = false;
    if (question.type === 'multiple') {
      const missing = correct.filter((key) => !user.includes(key));
      const extra = user.filter((key) => !correct.includes(key));
      // 漏选一律不得分（PRD 明示）；开启 partialCredit 时仅对「多选了错项」之外的情况给半分
      isCorrect = missing.length === 0 && extra.length === 0;
      partial = !isCorrect && extra.length === 0 && missing.length > 0 && partialCredit;
    } else {
      isCorrect = user.length === 1 && user[0] === correct[0];
    }
    if (isCorrect) {
      correctCount += 1;
    }
    answers.push({
      questionId: question.id,
      userAnswer: user,
      correctAnswer: correct,
      isCorrect,
      partial,
    });
  }

  return {
    questionIds: questions.map((question) => question.id),
    correctCount,
    totalCount: questions.length,
    answers,
  };
}

export interface UpdateWrongBookInput {
  answers: GradedAnswer[];
  questions: Question[];
  wrongQuestions: WrongQuestion[];
  settings: Settings;
  date: DateKey;
  nowIso: string;
}

/**
 * 更新错题本：答错入本（D+1 / D+3 / D+7 排程），连续答对达到阈值即移出。
 * 返回待写入的错题条目（含新增与更新）。
 */
export function updateWrongBook(input: UpdateWrongBookInput): WrongBookUpdate[] {
  const questionMap = new Map(input.questions.map((question) => [question.id, question]));
  const existingMap = new Map(input.wrongQuestions.map((wrong) => [wrong.questionId, wrong]));
  const updates: WrongBookUpdate[] = [];

  for (const answer of input.answers) {
    const question = questionMap.get(answer.questionId);
    if (!question) {
      continue;
    }
    const existing = existingMap.get(answer.questionId);
    if (answer.isCorrect) {
      if (!existing || existing.mastered) {
        continue;
      }
      const correctStreak = existing.correctStreak + 1;
      const mastered = correctStreak >= input.settings.wrongToMasterCount;
      updates.push({
        existing,
        next: {
          ...existing,
          correctStreak,
          mastered,
          nextReviewDate: mastered
            ? existing.nextReviewDate
            : addDays(input.date, input.settings.reviewIntervals[0] ?? 1),
        },
      });
      continue;
    }
    if (existing) {
      updates.push({
        existing,
        next: {
          ...existing,
          wrongCount: existing.wrongCount + 1,
          correctStreak: 0,
          lastWrongAt: input.nowIso,
          mastered: false,
          nextReviewDate: addDays(input.date, input.settings.reviewIntervals[0] ?? 1),
        },
      });
      continue;
    }
    updates.push({
      next: {
        id: `wrong-${question.id}`,
        questionId: question.id,
        subjectId: question.subjectId,
        chapterId: question.chapterId,
        wrongCount: 1,
        correctStreak: 0,
        firstWrongAt: input.nowIso,
        lastWrongAt: input.nowIso,
        nextReviewDate: addDays(input.date, input.settings.reviewIntervals[0] ?? 1),
        mastered: false,
      },
    });
  }

  return updates;
}

/** 艾宾浩斯复习日（D+1 / D+3 / D+7，稳健档可由设置降为 D+1 / D+7） */
export function scheduleEbbinghaus(settings: Settings, fromDate: DateKey): DateKey[] {
  const intervals = settings.reviewIntervals.length > 0 ? settings.reviewIntervals : [1, 3, 7];
  return intervals.map((interval) => addDays(fromDate, interval));
}

/** 当日应重练的错题（≤5 题） */
export function dueWrongQuestions(wrongQuestions: WrongQuestion[], date: DateKey): WrongQuestion[] {
  return wrongQuestions
    .filter((wrong) => !wrong.mastered && wrong.nextReviewDate <= date)
    .sort((a, b) => b.wrongCount - a.wrongCount || (a.lastWrongAt < b.lastWrongAt ? 1 : -1))
    .slice(0, REVIEW_MAX_QUESTIONS);
}

/** 错题本排序：错误次数降序 + 最近错误时间降序 */
export function sortWrongQuestions(wrongQuestions: WrongQuestion[]): WrongQuestion[] {
  return wrongQuestions
    .slice()
    .sort((a, b) => b.wrongCount - a.wrongCount || (a.lastWrongAt < b.lastWrongAt ? 1 : -1));
}

