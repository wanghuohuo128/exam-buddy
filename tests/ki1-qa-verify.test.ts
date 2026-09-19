import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { buildQuizAttempt, pickQuestions, resolveQuizChapterId } from '@/domain/quiz';
import { ALL_QUESTIONS, questionsOfChapter } from '@/data/questions';
import { QUIZ } from '@/copy/strings';
import { scanCopy } from '@/copy/copy-rules';
import { makeTask } from './helpers/fixtures';
import type { Task } from '@/types';

/**
 * KI-1 · QA 独立复验。
 *
 * 与已有两份互补，只补它们**没锁**的四处：
 *   A. 兜底顺序 ② > ③：今日任务有题时必须压过历史完成任务（两份都没覆盖这条）；
 *   B. 真实入口链路：Home 卡片「去自测」在 chapterId 为空时拼出 `/quiz?chapter=`，
 *      params.get 得到空串 → 必须走兜底 + 中性文案；
 *   C. 抽题 seed 与写库同源（都用 resolvedChapterId）→ 同章节当日稳定、换章节换题；
 *   D. 文案回归：旧文案逐字未动、新文案在负面清单扫描内。
 *
 * 静态断言只在「没有 RTL、无法渲染组件」的前提下使用，锁的是结构性事实。
 */

const HAS = 'primary-practice-ch03'; // 真实题库里有题
const OTHER = 'cpa-accounting-ch01'; // 真实题库里有题（与 HAS 不同科目）
const NONE = 'no-such-subject-ch99'; // 真实题库里无题

const hasQuestions = (id: string): boolean => questionsOfChapter(ALL_QUESTIONS, id).length > 0;
const subjectIdOf = (chapterId: string): string =>
  ALL_QUESTIONS.find((item) => item.chapterId === chapterId)?.subjectId ?? '';

function readSrc(relPath: string): string {
  return readFileSync(resolve(process.cwd(), 'src', relPath), 'utf8');
}

describe('KI-1 · QA 复验 A：兜底顺序 ② > ③（今日任务压过历史）', () => {
  it('今日任务有题时，即使历史里有更晚完成且有题的章节，也取今日的', () => {
    const id = resolveQuizChapterId({
      chapterParam: '',
      todayTasks: [makeTask({ chapterId: HAS })],
      doneTasks: [makeTask({ chapterId: OTHER, date: '2026-09-30' })],
      hasQuestions,
    });
    expect(hasQuestions(OTHER)).toBe(true); // 自证：历史这条确实可用，只是优先级更低
    expect(id).toBe(HAS);
  });

  it('todayTasks / doneTasks 混有 undefined chapterId 时不抛错，跳过继续找', () => {
    const todayTasks: Task[] = [makeTask({ chapterId: undefined }), makeTask({ chapterId: NONE })];
    const doneTasks: Task[] = [
      makeTask({ chapterId: undefined, date: '2026-09-30' }),
      makeTask({ chapterId: HAS, date: '2026-09-18' }),
    ];
    expect(resolveQuizChapterId({ chapterParam: '', todayTasks, doneTasks, hasQuestions })).toBe(HAS);
  });

  it('纯只读：调用不改写入参数组（顺序与内容都不动）', () => {
    const todayTasks = [makeTask({ chapterId: 'cpa-accounting-ch01', date: '2026-09-21' })];
    const doneTasks = [makeTask({ chapterId: HAS, date: '2026-09-18' })];
    const todaySnapshot = todayTasks.map((task) => ({ ...task }));
    const doneSnapshot = doneTasks.map((task) => ({ ...task }));
    resolveQuizChapterId({ chapterParam: '', todayTasks, doneTasks, hasQuestions });
    expect(todayTasks).toEqual(todaySnapshot);
    expect(doneTasks).toEqual(doneSnapshot);
  });
});

describe('KI-1 · QA 复验 B：Home「去自测」空 chapterId 的真实链路', () => {
  /** 页面取值：`params.get('chapter') ?? ''` —— `?chapter=` 与无参都归一成空串 */
  const paramOf = (search: string): string => new URLSearchParams(search).get('chapter') ?? '';

  it('`/quiz?chapter=`（空值）与裸 `/quiz` 一样走兜底，不是空题', () => {
    expect(paramOf('?chapter=')).toBe('');
    expect(paramOf('')).toBe('');
    const id = resolveQuizChapterId({
      chapterParam: paramOf('?chapter='),
      todayTasks: [makeTask({ chapterId: HAS })],
      doneTasks: [],
      hasQuestions,
    });
    expect(id).toBe(HAS);
  });

  it('空值参数下的空态文案分派取中性文案（不带「这一章」）', () => {
    const param = paramOf('?chapter=');
    // 与 Quiz.tsx 空态分派同构：有参用旧文案，无参用中性文案
    const text = param.length > 0 ? QUIZ.noQuestions : QUIZ.noChapterQuestions;
    const hint = param.length > 0 ? QUIZ.lockedHint : QUIZ.noChapterHint;
    expect(text).toBe(QUIZ.noChapterQuestions);
    expect(hint).toBe(QUIZ.noChapterHint);
    expect(`${text}${hint}`.includes('这一章')).toBe(false);
  });

  it('静态：Home 卡片「去自测」仍带 chapter 参数，拿不到时给空串（由 Quiz 兜底）', () => {
    expect(readSrc('pages/Home.tsx')).toContain('navigate(`/quiz?chapter=${item.chapterId ?? \'\'}`)');
  });
});

describe('KI-1 · QA 复验 C：抽题 seed 与写库同源', () => {
  it('seed 用 resolvedChapterId：同章节当日抽题稳定，换章节抽题不同', () => {
    const pick = (chapterId: string): string[] =>
      pickQuestions({
        chapterId,
        subjectId: subjectIdOf(chapterId),
        questions: ALL_QUESTIONS,
        count: 3,
        seed: `2026-09-19-${chapterId}`,
      }).map((item) => item.id);

    expect(pick(HAS)).toEqual(pick(HAS)); // 同一天反复进出不换题
    expect(pick(HAS)).not.toEqual(pick(OTHER));
  });

  it('静态：抽题与写库都用 resolvedChapterId（seed 不是 URL 原始参数）', () => {
    const src = readSrc('pages/Quiz.tsx');
    expect(src).toContain('seed: `${today}-${resolvedChapterId}`');
    expect(src).not.toContain('seed: `${today}-${chapterId}`');
  });

  it('兜底场景落库字段完整：与 QuizAttempt 契约一致，无多无缺', () => {
    const resolved = resolveQuizChapterId({
      chapterParam: '',
      todayTasks: [makeTask({ chapterId: HAS })],
      doneTasks: [],
      hasQuestions,
    });
    const attempt = buildQuizAttempt({
      date: '2026-09-21',
      chapterId: resolved,
      questionIds: ['q1'],
      correctCount: 1,
      totalCount: 1,
    });
    expect(Object.keys(attempt).sort()).toEqual([
      'chapterId',
      'correctCount',
      'date',
      'durationSec',
      'id',
      'questionIds',
      'source',
      'totalCount',
    ]);
    expect(attempt.chapterId).toBe(HAS);
    expect(attempt.id).toBe(`attempt-2026-09-21-${HAS}`);
  });
});

describe('KI-1 · QA 复验 D：文案回归', () => {
  it('带 ?chapter= 的旧文案逐字未改', () => {
    expect(QUIZ.noQuestions).toBe('这一章的题还在路上');
    expect(QUIZ.lockedHint).toBe('看完课再来测会更顺手，想直接测也完全可以');
  });

  it('新增的中性文案非空、被 STRINGS 树收录、负面清单零命中', () => {
    expect(QUIZ.noChapterQuestions.length).toBeGreaterThan(0);
    expect(QUIZ.noChapterHint.length).toBeGreaterThan(0);
    expect(scanCopy({ QUIZ })).toHaveLength(0);
  });
});
