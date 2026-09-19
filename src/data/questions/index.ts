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
  /** 题型分布：单选 / 多选 / 判断（ARCH 10.3 要求 60% / 25% / 15%） */
  byType: Record<Question['type'], number>;
  /** 题型占比（0~1，按 byType / total 计算） */
  typeRatio: Record<Question['type'], number>;
  /** 题型比例是否落在目标 ±3 个百分点内 */
  typeRatioOk: boolean;
  /** 没有题目或题数不足的章节 */
  chaptersUnderThree: string[];
  /** 缺题章节清单（0 题） */
  chaptersMissing: string[];
  emptyExplanationIds: string[];
  duplicateIds: string[];
  shortIds: string[];
  ok: boolean;
}

/** ARCH 10.3 题型比例目标：单选 60% / 多选 25% / 判断 15% */
export const QUESTION_TYPE_RATIO_TARGET: Record<Question['type'], number> = {
  single: 0.6,
  multiple: 0.25,
  judge: 0.15,
};

/** 允许的偏差（百分点）——题库按章增删题时留出的余量 */
export const QUESTION_TYPE_RATIO_TOLERANCE = 0.03;

/**
 * 题库自检：每章 ≥ 3 题、解析非空、id 唯一且指向存在的章节。
 */
export function computeQuestionStats(questions: Question[], chapters: Chapter[]): QuestionStats {
  const chapterIds = new Set(chapters.map((chapter) => chapter.id));
  const byChapter: Record<string, number> = {};
  const bySubject: Record<string, number> = {};
  const byType: Record<Question['type'], number> = { single: 0, multiple: 0, judge: 0 };
  const seen = new Set<string>();
  const duplicateIds: string[] = [];
  const emptyExplanationIds: string[] = [];
  const shortIds: string[] = [];

  for (const question of questions) {
    byChapter[question.chapterId] = (byChapter[question.chapterId] ?? 0) + 1;
    bySubject[question.subjectId] = (bySubject[question.subjectId] ?? 0) + 1;
    byType[question.type] = (byType[question.type] ?? 0) + 1;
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

  const typeRatio: Record<Question['type'], number> = {
    single: questions.length === 0 ? 0 : byType.single / questions.length,
    multiple: questions.length === 0 ? 0 : byType.multiple / questions.length,
    judge: questions.length === 0 ? 0 : byType.judge / questions.length,
  };
  const typeRatioOk = (Object.keys(QUESTION_TYPE_RATIO_TARGET) as Question['type'][]).every(
    (type) => Math.abs(typeRatio[type] - QUESTION_TYPE_RATIO_TARGET[type]) <= QUESTION_TYPE_RATIO_TOLERANCE,
  );

  return {
    total: questions.length,
    bySubject,
    byChapter,
    byType,
    typeRatio,
    typeRatioOk,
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
      chaptersUnderThree.length === 0 &&
      typeRatioOk,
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
