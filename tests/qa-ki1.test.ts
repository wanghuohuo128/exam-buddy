import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { buildQuizAttempt, pickQuestions, resolveQuizChapterId } from '@/domain/quiz';
import { ALL_QUESTIONS, questionsOfChapter } from '@/data/questions';
import { QUIZ } from '@/copy/strings';
import { makeTask } from './helpers/fixtures';

/**
 * KI-1 独立回归（team-lead 裁定的最后一轮验收清单）。
 *
 * 与 tests/quiz.test.ts 里的 `resolveQuizChapterId` 单元测试互补：那份锁的是**解析顺序**，
 * 这份锁的是**验收清单上剩下的四项**：
 *   ① 裸 /quiz 要「真的能出到题」，不是只不报错（resolver → pickQuestions 打通）；
 *   ② 无章节空态的文案不能出现「这一章」；
 *   ③ attempts 落库字段/语义与原先一致，且兜底场景写的是解析出的真实章节；
 *   ④ 两个入口的形态：Home 改带参、Mine 保持裸跳（靠 Quiz 兜底承接）。
 *
 * 静态断言读源文件，用于锁死「不允许再退化」的结构性事实。
 */

const HAS = 'primary-practice-ch03'; // 真实题库里有题
const NONE = 'no-such-subject-ch99'; // 真实题库里无题

const hasQuestions = (id: string): boolean => questionsOfChapter(ALL_QUESTIONS, id).length > 0;
const subjectIdOf = (chapterId: string): string =>
  ALL_QUESTIONS.find((item) => item.chapterId === chapterId)?.subjectId ?? '';

/** 与 Quiz.tsx 出题干逻辑一致：resolver → pickQuestions */
function questionsForBareQuiz(
  todayChapterIds: Array<string | undefined>,
  doneTasks: ReturnType<typeof makeTask>[] = [],
  count = 10,
): { chapterId: string; picked: ReturnType<typeof pickQuestions> } {
  const tasks = todayChapterIds.map((id) => makeTask({ chapterId: id }));
  const chapterId = resolveQuizChapterId({ chapterParam: '', todayTasks: tasks, doneTasks, hasQuestions });
  if (chapterId.length === 0) {
    return { chapterId, picked: [] as ReturnType<typeof pickQuestions> };
  }
  return {
    chapterId,
    picked: pickQuestions({
      chapterId,
      subjectId: subjectIdOf(chapterId),
      questions: ALL_QUESTIONS,
      count,
      seed: `2026-09-19-${chapterId}`,
    }),
  };
}

function readSrc(relPath: string): string {
  return readFileSync(resolve(process.cwd(), 'src', relPath), 'utf8');
}

describe('KI-1 验收① · 裸 /quiz 必须真的出到题', () => {
  it('前置自证：HAS 题库有题、NONE 无题', () => {
    expect(hasQuestions(HAS)).toBe(true);
    expect(hasQuestions(NONE)).toBe(false);
  });

  it('今日主线任务含一个「有题」章节 → 抽题结果非空且全部来自该章节', () => {
    // count 取 3 ≤ 该章题池（4 题）：pickQuestions 在题池不足时会按科目补齐，
    // 取 10 会把同科目其它章节的题也带进来，那样这道用例就验不准了。
    const { chapterId, picked } = questionsForBareQuiz([NONE, undefined, HAS], [], 3);
    expect(chapterId).toBe(HAS); // 无题章节被跳过
    expect(picked).toHaveLength(3);
    for (const item of picked) {
      expect(item.chapterId).toBe(HAS);
    }
  });

  it('抽题量超出该章题池时按同科目补齐 —— 兜底章节仍是首选来源', () => {
    const { chapterId, picked } = questionsForBareQuiz([HAS]);
    expect(chapterId).toBe(HAS);
    expect(picked.length).toBeGreaterThan(0);
    // 题库自我达标 ≥3 题（seed-data 断言），但某些章节题池 < 10 属正常设计，
    // 此时 pickQuestions 会用同科目章节补齐 → 这里只校验「至少有一题来自目标章节」。
    expect(picked.some((item) => item.chapterId === HAS)).toBe(true);
    for (const item of picked) {
      expect(item.subjectId).toBe(subjectIdOf(HAS));
    }
  });

  it('今日无可用章节 → 回退最近一次已完成任务里**有题**的那一章，仍能出到题', () => {
    const { chapterId, picked } = questionsForBareQuiz([NONE], [
      makeTask({ chapterId: HAS, date: '2026-09-18' }),
      makeTask({ chapterId: NONE, date: '2026-09-20' }), // 最近一条无题 → 必须被跳过
    ]);
    expect(chapterId).toBe(HAS);
    expect(picked.length).toBeGreaterThan(0);
  });

  it('今日与历史都没有可用章节 → 章节为空串且不出题（走中性空态，不抛错）', () => {
    const { chapterId, picked } = questionsForBareQuiz([NONE], [makeTask({ chapterId: NONE })]);
    expect(chapterId).toBe('');
    expect(picked).toHaveLength(0);
  });

  it('带 ?chapter= 的既有场景仍优先，不被兜底逻辑改写', () => {
    expect(
      resolveQuizChapterId({
        chapterParam: HAS,
        todayTasks: [makeTask({ chapterId: NONE })],
        doneTasks: [],
        hasQuestions,
      }),
    ).toBe(HAS);
  });
});

describe('KI-1 验收② · 无章节空态文案不得出现「这一章」', () => {
  it('两条中性文案存在且不含「这一章」', () => {
    for (const text of [QUIZ.noChapterQuestions, QUIZ.noChapterHint]) {
      expect(text.length).toBeGreaterThan(0);
      expect(text.includes('这一章')).toBe(false);
    }
  });

  it('Quiz.tsx 无 param 时用中性文案，带 param 时沿用旧文案', () => {
    const src = readSrc('pages/Quiz.tsx');
    expect(src).toContain('chapterId.length > 0 ? QUIZ.noQuestions : QUIZ.noChapterQuestions');
    expect(src).toContain('chapterId.length > 0 ? QUIZ.lockedHint : QUIZ.noChapterHint');
  });
});

describe('KI-1 验收③ · attempts 落库语义不变，且兜底场景写真实章节', () => {
  it('字段 / id 形态 / source 与原先内联写法一致', () => {
    const attempt = buildQuizAttempt({
      date: '2026-09-19',
      chapterId: HAS,
      questionIds: ['q1', 'q2'],
      correctCount: 1,
      totalCount: 2,
    });
    expect(attempt.id).toBe(`attempt-2026-09-19-${HAS}`);
    expect(attempt.chapterId).toBe(HAS);
    expect(attempt.date).toBe('2026-09-19');
    expect(attempt.questionIds).toEqual(['q1', 'q2']);
    expect(attempt.correctCount).toBe(1);
    expect(attempt.totalCount).toBe(2);
    expect(attempt.durationSec).toBe(0);
    expect(attempt.source).toBe('chapter');
  });

  it('兜底场景（chapterParam 为空）落库的 chapterId 是解析结果，不是空串', () => {
    const resolved = resolveQuizChapterId({
      chapterParam: '',
      todayTasks: [makeTask({ chapterId: HAS })],
      doneTasks: [],
      hasQuestions,
    });
    expect(buildQuizAttempt({
      date: '2026-09-19',
      chapterId: resolved,
      questionIds: ['q1'],
      correctCount: 1,
      totalCount: 1,
    }).chapterId).toBe(HAS);
  });

  it('同一天两个不同兜底章节不会共用 id（消除互相覆盖）', () => {
    const a = buildQuizAttempt({ date: '2026-09-19', chapterId: HAS, questionIds: [], correctCount: 0, totalCount: 0 });
    const b = buildQuizAttempt({
      date: '2026-09-19',
      chapterId: 'cpa-accounting-ch01',
      questionIds: [],
      correctCount: 0,
      totalCount: 0,
    });
    expect(a.id).not.toBe(b.id);
  });

  it('静态：Quiz.tsx 写库走 buildQuizAttempt(resolvedChapterId)，不再内联 URL 原始参数', () => {
    const src = readSrc('pages/Quiz.tsx');
    expect(src).toContain('buildQuizAttempt(');
    expect(src).toContain('chapterId: resolvedChapterId');
    expect(src).not.toContain('id: `attempt-${today}-${chapterId}`');
  });

  it('静态：updateWrongBook 调用面未被动过', () => {
    const src = readSrc('pages/Quiz.tsx');
    expect(src).toContain('updateWrongBook({');
    expect(src).toContain('void db.wrongQuestions.bulkPut(rows)');
  });
});

describe('KI-1 验收④ · 两个入口形态与「兜底只读」约束', () => {
  it('Home「再来一题」不再裸跳 /quiz：有章节带参，无章节退到 /plan', () => {
    const src = readSrc('pages/Home.tsx');
    expect(src).toContain("navigate(rewardChapterId ? `/quiz?chapter=${rewardChapterId}` : '/plan')");
    expect(src).not.toMatch(/onMore[\s\S]{0,200}navigate\('\/quiz'\)/);
  });

  it('Home 打卡时把 task.chapterId 存下来供「再来一题」使用', () => {
    expect(readSrc('pages/Home.tsx')).toContain('setRewardChapterId(task.chapterId ?? \'\')');
  });

  it('Mine.tsx 按裁定保持不动：仍是裸跳 /quiz，由 Quiz 兜底承接', () => {
    const src = readSrc('pages/Mine.tsx');
    expect(src).toContain("navigate('/quiz')");
  });

  it('resolver 是纯只读：不引入 db / 写入依赖', () => {
    const src = readSrc('domain/quiz.ts');
    const start = src.indexOf('export function resolveQuizChapterId');
    const end = src.indexOf('export function buildQuizAttempt');
    const body = src.slice(start, end);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    expect(body).not.toContain('db.');
    expect(body).not.toContain('bulkPut');
  });
});
