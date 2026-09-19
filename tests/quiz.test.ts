import { describe, it, expect } from 'vitest';
import { buildQuizAttempt, dueWrongQuestions, foreignQuestionCount, grade, pickQuestions, resolveQuizChapterId, scheduleEbbinghaus, sortWrongQuestions, updateWrongBook } from '@/domain/quiz';
import { fillDay } from '@/domain/slot-filler';
import { ALL_QUESTIONS, getQuestionStats, questionsOfChapter } from '@/data/questions';
import { DEFAULT_TIME_SLOTS } from '@/data/config';
import { DEFAULT_QUIZ_COUNT_PER_CHAPTER, QUIZ_COUNT_MAX, QUIZ_COUNT_MIN } from '@/domain/constants';
import { makeChapters, makeSettings, makeTask, NOW } from './helpers/fixtures';
import type { GradedAnswer, Question, WrongQuestion } from '@/types';

function q(overrides: Partial<Question>): Question {
  return {
    id: 'q-1',
    subjectId: 'cpa-accounting',
    chapterId: 'cpa-accounting-ch01',
    type: 'single',
    stem: '示例题干',
    options: [
      { key: 'A', text: 'A' },
      { key: 'B', text: 'B' },
    ],
    answer: ['A'],
    explanation: '示例解析，长度足够用于测试。',
    difficulty: 1,
    tags: [],
    applicableYear: 2026,
    isHighFrequency: false,
    ...overrides,
  };
}

describe('P0-13 · 章节自测抽题不重复', () => {
  const chapterId = 'primary-practice-ch03'; // 4 题
  const pool = questionsOfChapter(ALL_QUESTIONS, chapterId);

  it('题池 ≥3，抽 3 题不重复且都来自本章', () => {
    expect(pool.length).toBeGreaterThanOrEqual(3);
    const picked = pickQuestions({ chapterId, subjectId: 'primary-practice', questions: ALL_QUESTIONS, count: 3, seed: 'seed-1' });
    expect(picked).toHaveLength(3);
    expect(new Set(picked.map((item) => item.id)).size).toBe(3);
    for (const item of picked) {
      expect(item.chapterId).toBe(chapterId);
    }
  });

  it('同一 seed 抽取结果稳定（刷新不变）', () => {
    const a = pickQuestions({ chapterId, subjectId: 'primary-practice', questions: ALL_QUESTIONS, count: 3, seed: 'stable' });
    const b = pickQuestions({ chapterId, subjectId: 'primary-practice', questions: ALL_QUESTIONS, count: 3, seed: 'stable' });
    expect(a.map((x) => x.id)).toEqual(b.map((x) => x.id));
  });
});

describe('P0-14 · 判分（多选漏选不给分）', () => {
  const single = q({ id: 's1', type: 'single', answer: ['A'] });
  const multi = q({ id: 'm1', type: 'multiple', answer: ['A', 'B'], options: [{ key: 'A', text: 'A' }, { key: 'B', text: 'B' }, { key: 'C', text: 'C' }] });
  const judge = q({ id: 'j1', type: 'judge', answer: ['B'], options: [{ key: 'A', text: '正确' }, { key: 'B', text: '错误' }] });

  it('单选 / 判断按精确匹配判分', () => {
    const result = grade([single, judge], { s1: ['A'], j1: ['B'] });
    expect(result.correctCount).toBe(2);
    expect(result.totalCount).toBe(2);
    expect(result.answers.every((a) => a.isCorrect)).toBe(true);
  });

  it('多选漏选 → 不得分（isCorrect=false，partial=false）', () => {
    const result = grade([multi], { m1: ['A'] });
    expect(result.correctCount).toBe(0);
    expect(result.answers[0]?.isCorrect).toBe(false);
    expect(result.answers[0]?.partial).toBe(false);
  });

  it('多选全对 → 得分；多选含多余项 → 不得分', () => {
    expect(grade([multi], { m1: ['B', 'A'] }).correctCount).toBe(1);
    const extra = grade([multi], { m1: ['A', 'B', 'C'] });
    expect(extra.correctCount).toBe(0);
    expect(extra.answers[0]?.isCorrect).toBe(false);
  });

  it('开启 partialCredit 时漏选标记 partial（但仍不计正确）', () => {
    const result = grade([multi], { m1: ['A'] }, { partialCredit: true });
    expect(result.answers[0]?.partial).toBe(true);
    expect(result.answers[0]?.isCorrect).toBe(false);
    expect(result.correctCount).toBe(0);
  });
});

describe('P0-14 · 答错 100% 写入错题本', () => {
  it('答错的题全部入本，答对且不在本的题不入本', () => {
    const questions = [q({ id: 'a', type: 'single', answer: ['A'] }), q({ id: 'b', type: 'single', answer: ['A'] })];
    const graded: GradedAnswer[] = [
      { questionId: 'a', userAnswer: ['B'], correctAnswer: ['A'], isCorrect: false, partial: false },
      { questionId: 'b', userAnswer: ['A'], correctAnswer: ['A'], isCorrect: true, partial: false },
    ];
    const updates = updateWrongBook({ answers: graded, questions, wrongQuestions: [], settings: makeSettings(), date: '2026-09-21', nowIso: NOW });
    expect(updates).toHaveLength(1);
    expect(updates[0]?.next.questionId).toBe('a');
    expect(updates[0]?.next.wrongCount).toBe(1);
    expect(updates[0]?.existing).toBeUndefined();
  });
});

describe('P0-15 · 答对 2 次移出错题本', () => {
  const questions = [q({ id: 'a', type: 'single', answer: ['A'] })];
  const base: WrongQuestion = {
    id: 'wrong-a',
    questionId: 'a',
    subjectId: 'cpa-accounting',
    chapterId: 'cpa-accounting-ch01',
    wrongCount: 1,
    correctStreak: 0,
    firstWrongAt: NOW,
    lastWrongAt: NOW,
    nextReviewDate: '2026-09-22',
    mastered: false,
  };

  it('连续答对达到阈值（默认 2）→ mastered=true', () => {
    const settings = makeSettings({ wrongToMasterCount: 2 });
    const first = updateWrongBook({
      answers: [{ questionId: 'a', userAnswer: ['A'], correctAnswer: ['A'], isCorrect: true, partial: false }],
      questions,
      wrongQuestions: [base],
      settings,
      date: '2026-09-22',
      nowIso: NOW,
    });
    expect(first[0]?.next.correctStreak).toBe(1);
    expect(first[0]?.next.mastered).toBe(false);

    const second = updateWrongBook({
      answers: [{ questionId: 'a', userAnswer: ['A'], correctAnswer: ['A'], isCorrect: true, partial: false }],
      questions,
      wrongQuestions: [first[0]!.next],
      settings,
      date: '2026-09-23',
      nowIso: NOW,
    });
    expect(second[0]?.next.correctStreak).toBe(2);
    expect(second[0]?.next.mastered).toBe(true);
  });

  it('答错 → wrongCount++、correctStreak 归零、mastered=false', () => {
    const updates = updateWrongBook({
      answers: [{ questionId: 'a', userAnswer: ['B'], correctAnswer: ['A'], isCorrect: false, partial: false }],
      questions,
      wrongQuestions: [{ ...base, correctStreak: 1 }],
      settings: makeSettings(),
      date: '2026-09-24',
      nowIso: NOW,
    });
    expect(updates[0]?.next.wrongCount).toBe(2);
    expect(updates[0]?.next.correctStreak).toBe(0);
    expect(updates[0]?.next.mastered).toBe(false);
  });

  it('错题排序：错误次数降序 + 最近错误时间降序', () => {
    const items: WrongQuestion[] = [
      { ...base, id: 'w1', questionId: '1', wrongCount: 1, lastWrongAt: '2026-09-21T00:00:00Z' },
      { ...base, id: 'w2', questionId: '2', wrongCount: 3, lastWrongAt: '2026-09-20T00:00:00Z' },
      { ...base, id: 'w3', questionId: '3', wrongCount: 3, lastWrongAt: '2026-09-22T00:00:00Z' },
    ];
    expect(sortWrongQuestions(items).map((x) => x.id)).toEqual(['w3', 'w2', 'w1']);
  });
});

describe('P0-16 · 艾宾浩斯 D+1 / D+3 / D+7', () => {
  it('scheduleEbbinghaus 按设置间隔生成复习日', () => {
    expect(scheduleEbbinghaus(makeSettings({ reviewIntervals: [1, 3, 7] }), '2026-09-21')).toEqual([
      '2026-09-22',
      '2026-09-24',
      '2026-09-28',
    ]);
  });

  it('dueWrongQuestions 取到期且未掌握的错题，最多 5 题', () => {
    const items: WrongQuestion[] = Array.from({ length: 8 }, (_, i) => ({
      id: `w${i}`,
      questionId: `q${i}`,
      subjectId: 'cpa-accounting',
      chapterId: 'cpa-accounting-ch01',
      wrongCount: i,
      correctStreak: 0,
      firstWrongAt: NOW,
      lastWrongAt: NOW,
      nextReviewDate: '2026-09-21',
      mastered: false,
    }));
    const due = dueWrongQuestions(items, '2026-09-21');
    expect(due).toHaveLength(5);
    expect(due[0]?.wrongCount).toBeGreaterThanOrEqual(due[4]?.wrongCount ?? 0);
  });

  it('单日复习任务 ≤20 分钟（P0-16③）', () => {
    const morning = DEFAULT_TIME_SLOTS.filter((s) => s.id === 'weekday-morning');
    const filled = fillDay({
      date: '2026-09-21',
      dayType: 'weekday',
      fillMinutes: 60,
      slots: morning,
      subjects: [],
      chapters: new Map(),
      items: [],
      subjectRemaining: {},
      subjectAlloc: {},
      settings: makeSettings(),
      planVersion: 1,
      nowIso: NOW,
      reviewDueCount: 20,
    });
    const review = filled.tasks.filter((t) => t.type === 'REVIEW');
    expect(review.length).toBeGreaterThan(0);
    for (const task of review) {
      expect(task.plannedMinutes).toBeLessThanOrEqual(20);
    }
  });
});

describe('题库自检', () => {
  it('computeQuestionStats 全绿：每章 ≥3 题、解析非空、id 唯一', () => {
    const chapters = makeChapters();
    const stats = getQuestionStats(chapters);
    expect(stats.total).toBeGreaterThanOrEqual(360);
    expect(stats.chaptersUnderThree).toHaveLength(0);
    expect(stats.chaptersMissing).toHaveLength(0);
    expect(stats.emptyExplanationIds).toHaveLength(0);
    expect(stats.duplicateIds).toHaveLength(0);
    expect(stats.ok).toBe(true);
  });
});

/**
 * Known Issue KI-1：裸 `/quiz`（「我的 → 自测」等入口）原先必然落到空态。
 * 这里锁死 `resolveQuizChapterId` 的兜底顺序 —— 它是**纯只读**的解析，
 * 不得触碰 `attempts` 落库与 `updateWrongBook`。
 */
describe('KI-1 · 裸 /quiz 的章节兜底 resolveQuizChapterId', () => {
  /** 真实题库里有题的章节（primary-practice-ch03 有 4 题，见上文） */
  const HAS_QUESTIONS = 'primary-practice-ch03';
  /** 真实题库里没有题的章节 id */
  const NO_QUESTIONS = 'no-such-subject-ch99';
  const hasQuestions = (id: string): boolean =>
    questionsOfChapter(ALL_QUESTIONS, id).length > 0;

  it('题库自证：HAS_QUESTIONS 有题、NO_QUESTIONS 无题', () => {
    expect(hasQuestions(HAS_QUESTIONS)).toBe(true);
    expect(hasQuestions(NO_QUESTIONS)).toBe(false);
  });

  it('显式带 ?chapter= 时直接用它，优先级最高', () => {
    const id = resolveQuizChapterId({
      chapterParam: HAS_QUESTIONS,
      todayTasks: [makeTask({ chapterId: 'cpa-accounting-ch01' })],
      doneTasks: [],
      hasQuestions,
    });
    expect(id).toBe(HAS_QUESTIONS);
  });

  it('无参 → 取今日主线任务里第一个**有题**的章节', () => {
    const id = resolveQuizChapterId({
      chapterParam: '',
      todayTasks: [
        makeTask({ chapterId: NO_QUESTIONS }),
        makeTask({ chapterId: undefined }),
        makeTask({ chapterId: HAS_QUESTIONS }),
      ],
      doneTasks: [],
      hasQuestions,
    });
    expect(id).toBe(HAS_QUESTIONS);
  });

  it('今日任务都没有可用章节 → 回退到最近一次已完成**且有题**的任务', () => {
    const id = resolveQuizChapterId({
      chapterParam: '',
      todayTasks: [makeTask({ chapterId: NO_QUESTIONS })],
      doneTasks: [
        makeTask({ chapterId: HAS_QUESTIONS, date: '2026-09-18' }),
        makeTask({ chapterId: NO_QUESTIONS, date: '2026-09-20' }),
      ],
      hasQuestions,
    });
    // 最近一条（2026-09-20）的章节在题库里没有题 → 应跳过它，退到 2026-09-18 这条有题的
    expect(id).toBe(HAS_QUESTIONS);
  });

  it('历史回退按 date 降序：最近一条有题时就取它，不会被更早的抢走', () => {
    const id = resolveQuizChapterId({
      chapterParam: '',
      todayTasks: [makeTask({ chapterId: NO_QUESTIONS })],
      doneTasks: [
        makeTask({ chapterId: HAS_QUESTIONS, date: '2026-09-18' }),
        makeTask({ chapterId: 'cpa-accounting-ch01', date: '2026-09-20' }),
      ],
      hasQuestions,
    });
    // cpa-accounting-ch01 在真实题库里有题，且日期更晚 → 应取它
    expect(hasQuestions('cpa-accounting-ch01')).toBe(true);
    expect(id).toBe('cpa-accounting-ch01');
  });

  it('今日与历史都没有可用章节 → 返回空串（页面渲染中性空态）', () => {
    expect(
      resolveQuizChapterId({
        chapterParam: '',
        todayTasks: [makeTask({ chapterId: NO_QUESTIONS })],
        doneTasks: [makeTask({ chapterId: NO_QUESTIONS })],
        hasQuestions,
      }),
    ).toBe('');
  });

  it('完全无任务数据 → 返回空串，不抛错', () => {
    expect(
      resolveQuizChapterId({ chapterParam: '', todayTasks: [], doneTasks: [], hasQuestions }),
    ).toBe('');
  });

  /**
   * KI-1：兜底让「裸 /quiz」这条路径第一次可以写 attempt。
   * 若仍写 URL 原始参数，chapterId 会是空串、且同一天多次自测共用
   * `attempt-<今天>-` 这个 id 互相覆盖 —— 这里把写入值锁死。
   */
  it('兜底生效时写入的 attempt：chapterId 等于解析出的章节，不为 ""', () => {
    const resolved = resolveQuizChapterId({
      chapterParam: '',
      todayTasks: [makeTask({ chapterId: HAS_QUESTIONS })],
      doneTasks: [],
      hasQuestions,
    });
    const attempt = buildQuizAttempt({
      date: '2026-09-21',
      chapterId: resolved,
      questionIds: ['q-1', 'q-2'],
      correctCount: 1,
      totalCount: 2,
    });
    expect(attempt.chapterId).toBe(HAS_QUESTIONS);
    expect(attempt.chapterId).not.toBe('');
    expect(attempt.id).toBe(`attempt-2026-09-21-${HAS_QUESTIONS}`);
    expect(attempt.source).toBe('chapter');
    expect(attempt.questionIds).toEqual(['q-1', 'q-2']);
  });

  it('同一天测不同章节 → attempt id 不同（不会互相覆盖）', () => {
    const a = buildQuizAttempt({
      date: '2026-09-21',
      chapterId: HAS_QUESTIONS,
      questionIds: [],
      correctCount: 0,
      totalCount: 0,
    });
    const b = buildQuizAttempt({
      date: '2026-09-21',
      chapterId: 'cpa-accounting-ch01',
      questionIds: [],
      correctCount: 0,
      totalCount: 0,
    });
    expect(a.id).not.toBe(b.id);
  });

  it('显式带 ?chapter= 时，写入的仍是该章节（兜底不改变既有场景）', () => {
    const resolved = resolveQuizChapterId({
      chapterParam: HAS_QUESTIONS,
      todayTasks: [],
      doneTasks: [],
      hasQuestions,
    });
    expect(
      buildQuizAttempt({
        date: '2026-09-21',
        chapterId: resolved,
        questionIds: [],
        correctCount: 0,
        totalCount: 0,
      }).chapterId,
    ).toBe(HAS_QUESTIONS);
  });
});

describe('自测题量口径 · 混章提示 · 同日 id 去重（DECISIONS 遗留 #2 / #3）', () => {
  it('默认题量落在 ARCH 允许区间内', () => {
    expect(DEFAULT_QUIZ_COUNT_PER_CHAPTER).toBeGreaterThanOrEqual(QUIZ_COUNT_MIN);
    expect(DEFAULT_QUIZ_COUNT_PER_CHAPTER).toBeLessThanOrEqual(QUIZ_COUNT_MAX);
  });

  it('默认题量下，绝大多数章节不会触发「同科目补齐」', () => {
    const perChapter = new Map<string, number>();
    for (const item of ALL_QUESTIONS) {
      perChapter.set(item.chapterId, (perChapter.get(item.chapterId) ?? 0) + 1);
    }
    const counts = [...perChapter.values()];
    const enough = counts.filter((n) => n >= DEFAULT_QUIZ_COUNT_PER_CHAPTER).length;
    // 题库现状：122 章 / 416 题，绝大多数章节题池 ≥ 默认题量
    expect(enough / counts.length).toBeGreaterThanOrEqual(0.9);
  });

  it('题池 ≥ 默认题量的章节，抽出来的题全部来自本章', () => {
    const chapterId =
      [...ALL_QUESTIONS].find(
        (item) =>
          ALL_QUESTIONS.filter((other) => other.chapterId === item.chapterId).length >=
          DEFAULT_QUIZ_COUNT_PER_CHAPTER,
      )?.chapterId ?? '';
    expect(chapterId.length).toBeGreaterThan(0);
    const subjectId = ALL_QUESTIONS.find((item) => item.chapterId === chapterId)?.subjectId ?? '';
    const picked = pickQuestions({
      chapterId,
      subjectId,
      questions: ALL_QUESTIONS,
      count: DEFAULT_QUIZ_COUNT_PER_CHAPTER,
      seed: 'quiz-count-check',
    });
    expect(picked).toHaveLength(DEFAULT_QUIZ_COUNT_PER_CHAPTER);
    expect(foreignQuestionCount(picked, chapterId)).toBe(0);
  });

  it('foreignQuestionCount 只数「不在目标章节」的题', () => {
    const questions = [
      q({ id: 'q-a', chapterId: 'c01' }),
      q({ id: 'q-b', chapterId: 'c01' }),
      q({ id: 'q-c', chapterId: 'c02' }),
    ];
    expect(foreignQuestionCount(questions, 'c01')).toBe(1);
    expect(foreignQuestionCount(questions, 'c02')).toBe(2);
    expect(foreignQuestionCount([], 'c01')).toBe(0);
  });

  it('同一天同一章的第二套自测 id 追加序号，不再覆盖第一套', () => {
    const base = {
      date: '2026-09-21' as const,
      chapterId: 'cpa-accounting-ch01',
      questionIds: ['q-1'],
      correctCount: 1,
      totalCount: 1,
    };
    const first = buildQuizAttempt({ ...base, seq: 1 });
    const second = buildQuizAttempt({ ...base, seq: 2 });
    expect(first.id).toBe('attempt-2026-09-21-cpa-accounting-ch01');
    expect(second.id).toBe('attempt-2026-09-21-cpa-accounting-ch01-2');
    expect(second.id).not.toBe(first.id);
  });
});
