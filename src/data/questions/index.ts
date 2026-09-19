import type { Chapter, Question } from '@/types';
import { QUESTIONS_PRIMARY_PRACTICE } from './q-primary-practice';
import { QUESTIONS_PRIMARY_LAW } from './q-primary-law';
import { QUESTIONS_INTER_ACCOUNTING } from './q-inter-accounting';
import { QUESTIONS_INTER_FINANCE } from './q-inter-finance';
import { QUESTIONS_INTER_LAW } from './q-inter-law';
import { QUESTIONS_CPA_ACCOUNTING } from './q-cpa-accounting';
import { QUESTIONS_CPA_FINANCE } from './q-cpa-finance';
import { QUESTIONS_CPA_LAW } from './q-cpa-law';

/**
 * 题库聚合导出与自检（ARCH 10.3）。
 * QUESTION_STATS 在 dev 下可在控制台查看：总数、每章题数、解析非空、id 唯一性。
 */

export const QUESTION_BANK_BY_SUBJECT: Record<string, Question[]> = {
  'primary-practice': QUESTIONS_PRIMARY_PRACTICE,
  'primary-law': QUESTIONS_PRIMARY_LAW,
  'intermediate-accounting': QUESTIONS_INTER_ACCOUNTING,
  'intermediate-finance': QUESTIONS_INTER_FINANCE,
  'intermediate-law': QUESTIONS_INTER_LAW,
  'cpa-accounting': QUESTIONS_CPA_ACCOUNTING,
  'cpa-finance': QUESTIONS_CPA_FINANCE,
  'cpa-law': QUESTIONS_CPA_LAW,
};

export const ALL_QUESTIONS: Question[] = Object.values(QUESTION_BANK_BY_SUBJECT).flat();

export interface QuestionStats {
  total: number;
  bySubject: Record<string, number>;
  byChapter: Record<string, number>;
  /** 没有题目或题数不足的章节 */
  chaptersUnderThree: string[];
  /** 缺题章节清单（0 题） */
  chaptersMissing: string[];
  emptyExplanationIds: string[];
  duplicateIds: string[];
  shortIds: string[];
  ok: boolean;
}

/**
 * 题库自检：每章 ≥ 3 题、解析非空、id 唯一且指向存在的章节。
 */
export function computeQuestionStats(questions: Question[], chapters: Chapter[]): QuestionStats {
  const chapterIds = new Set(chapters.map((chapter) => chapter.id));
  const byChapter: Record<string, number> = {};
  const bySubject: Record<string, number> = {};
  const seen = new Set<string>();
  const duplicateIds: string[] = [];
  const emptyExplanationIds: string[] = [];
  const shortIds: string[] = [];

  for (const question of questions) {
    byChapter[question.chapterId] = (byChapter[question.chapterId] ?? 0) + 1;
    bySubject[question.subjectId] = (bySubject[question.subjectId] ?? 0) + 1;
    if (seen.has(question.id)) {
      duplicateIds.push(question.id);
    }
    seen.add(question.id);
    if (!question.explanation || question.explanation.trim().length === 0) {
      emptyExplanationIds.push(question.id);
    }
    if ((question.answer ?? []).length === 0 || question.options.length === 0) {
      shortIds.push(question.id);
    }
  }

  const chaptersMissing: string[] = [];
  const chaptersUnderThree: string[] = [];
  for (const chapter of chapters) {
    const count = byChapter[chapter.id] ?? 0;
    if (count === 0) {
      chaptersMissing.push(chapter.id);
    } else if (count < 3) {
      chaptersUnderThree.push(chapter.id);
    }
  }

  // 检查是否存在指向不存在章节的脏数据
  for (const question of questions) {
    if (!chapterIds.has(question.chapterId) && !shortIds.includes(question.id)) {
      shortIds.push(question.id);
    }
  }

  return {
    total: questions.length,
    bySubject,
    byChapter,
    chaptersUnderThree,
    chaptersMissing,
    emptyExplanationIds,
    duplicateIds,
    shortIds,
    ok:
      duplicateIds.length === 0 &&
      emptyExplanationIds.length === 0 &&
      shortIds.length === 0 &&
      chaptersMissing.length === 0 &&
      chaptersUnderThree.length === 0,
  };
}

/** 运行时自检结果（惰性计算，避免在模块加载期做大量遍历） */
let cachedStats: QuestionStats | undefined;

export function getQuestionStats(chapters: Chapter[]): QuestionStats {
  if (!cachedStats || cachedStats.total !== ALL_QUESTIONS.length) {
    cachedStats = computeQuestionStats(ALL_QUESTIONS, chapters);
  }
  return cachedStats;
}

/** 按章节快速取题 */
export function questionsOfChapter(questions: Question[], chapterId: string): Question[] {
  return questions.filter((question) => question.chapterId === chapterId);
}

/** 按题型统计占比，便于 dev 自检题型分布是否符合 60/25/15 */
export function typeDistribution(questions: Question[]): Record<string, number> {
  const result: Record<string, number> = { single: 0, multiple: 0, judge: 0 };
  for (const question of questions) {
    result[question.type] = (result[question.type] ?? 0) + 1;
  }
  return result;
}
