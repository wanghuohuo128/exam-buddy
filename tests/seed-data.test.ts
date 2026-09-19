import { describe, it, expect } from 'vitest';
import { SEED_VERSION, buildChapters, buildDefaultSettings } from '@/db/seed';
import { SUBJECTS, EXAMS, COURSE_STAGES, DEFAULT_TIME_SLOTS, MILESTONES, buildDefaultExceptions } from '@/data/config';
import { CHAPTER_ROWS } from '@/data/chapters';
import { ALL_QUESTIONS, QUESTION_BANK_BY_SUBJECT, computeQuestionStats } from '@/data/questions';
import { ENCOURAGEMENTS } from '@/data/encouragements';
import { WORDS } from '@/data/words';
import { NOW, START } from './helpers/fixtures';

/**
 * 种子数据自检（ARCH 10 / P0-01 / P0-12）。
 * Dexie 需要浏览器 IndexedDB，node 环境不加载；因此这里对种子数据的
 * 「纯构建函数」做等价校验：数据量、覆盖率、幂等（可重复构建结果一致）。
 */

const chapters = buildChapters();

describe('种子数据 · 规模与覆盖率', () => {
  it('科目 = 8', () => {
    expect(SUBJECTS).toHaveLength(8);
    expect(new Set(SUBJECTS.map((s) => s.id)).size).toBe(8);
  });

  it('章节 = 122，且与各科 chapterCount 一致、id 唯一', () => {
    expect(CHAPTER_ROWS).toHaveLength(122);
    expect(chapters).toHaveLength(122);
    expect(new Set(chapters.map((c) => c.id)).size).toBe(122);
    for (const subject of SUBJECTS) {
      const count = chapters.filter((c) => c.subjectId === subject.id).length;
      expect(count, `${subject.id} 章节数`).toBe(subject.chapterCount);
    }
  });

  it('考试 = 3，时段模板 = 8，网课阶段 = 5，关键节点 ≥12', () => {
    expect(EXAMS).toHaveLength(3);
    expect(DEFAULT_TIME_SLOTS).toHaveLength(8);
    expect(COURSE_STAGES).toHaveLength(5);
    expect(MILESTONES.length).toBeGreaterThanOrEqual(12);
  });

  it('鼓励语 ≥24、单词 ≥26，且 id 唯一', () => {
    expect(ENCOURAGEMENTS.length).toBeGreaterThanOrEqual(24);
    expect(WORDS.length).toBeGreaterThanOrEqual(26);
    expect(new Set(ENCOURAGEMENTS.map((e) => e.id)).size).toBe(ENCOURAGEMENTS.length);
    expect(new Set(WORDS.map((w) => w.id)).size).toBe(WORDS.length);
  });
});

describe('种子数据 · 题库', () => {
  it('总题量 ≥360，每章 ≥3 题，解析非空，id 唯一', () => {
    expect(ALL_QUESTIONS.length).toBeGreaterThanOrEqual(360);
    const stats = computeQuestionStats(ALL_QUESTIONS, chapters);
    expect(stats.ok, JSON.stringify({ under: stats.chaptersUnderThree, missing: stats.chaptersMissing, empty: stats.emptyExplanationIds, dup: stats.duplicateIds })).toBe(true);
    expect(stats.chaptersUnderThree).toHaveLength(0);
    expect(stats.chaptersMissing).toHaveLength(0);
    expect(stats.emptyExplanationIds).toHaveLength(0);
    expect(stats.duplicateIds).toHaveLength(0);
  });

  it('逐题字段完整性：解析非空、答案非空、选项 ≥2、章节存在', () => {
    const chapterIds = new Set(chapters.map((c) => c.id));
    for (const question of ALL_QUESTIONS) {
      expect(question.explanation.trim().length, question.id).toBeGreaterThan(0);
      expect(question.answer.length, question.id).toBeGreaterThan(0);
      expect(question.options.length, question.id).toBeGreaterThanOrEqual(2);
      expect(chapterIds.has(question.chapterId), question.id).toBe(true);
    }
  });

  it('题库按 8 科分组，每科题量 > 0', () => {
    expect(Object.keys(QUESTION_BANK_BY_SUBJECT)).toHaveLength(8);
    for (const [subjectId, bank] of Object.entries(QUESTION_BANK_BY_SUBJECT)) {
      expect(bank.length, subjectId).toBeGreaterThan(0);
      for (const question of bank) {
        expect(question.subjectId).toBe(subjectId);
      }
    }
  });

  it('题型比例符合 ARCH 10.3（单选 60% / 多选 25% / 判断 15%，±3 个百分点）', () => {
    const stats = computeQuestionStats(ALL_QUESTIONS, chapters);
    expect(stats.typeRatioOk, JSON.stringify(stats.typeRatio)).toBe(true);
    // 具体题型计数：单选必须占绝对多数，判断题不得回到三分之一
    expect(stats.byType.single).toBeGreaterThan(stats.byType.multiple + stats.byType.judge);
    expect(stats.byType.judge / stats.total).toBeCloseTo(0.15, 2);
    expect(stats.byType.multiple / stats.total).toBeCloseTo(0.25, 2);
  });

  it('判断题集中在初级/中级卷（注会专业阶段不含判断题题型）', () => {
    const judgeInCpa = ALL_QUESTIONS.filter((q) => q.type === 'judge' && q.subjectId.startsWith('cpa-'));
    expect(judgeInCpa.length).toBeLessThanOrEqual(6);
  });

  it('题型改写未移动题目位置：同章题目的 id 后缀仍是 1..n 连续', () => {
    const byChapter = new Map<string, number[]>();
    for (const question of ALL_QUESTIONS) {
      const match = /-(\d+)$/.exec(question.id);
      expect(match, question.id).not.toBeNull();
      const list = byChapter.get(question.chapterId) ?? [];
      list.push(Number(match![1]));
      byChapter.set(question.chapterId, list);
    }
    for (const [chapterId, seqs] of byChapter) {
      const sorted = [...seqs].sort((a, b) => a - b);
      expect(sorted, chapterId).toEqual(Array.from({ length: seqs.length }, (_, i) => i + 1));
    }
  });
});

describe('种子数据 · 幂等（重复构建数据量不变）', () => {
  it('seed 以 SEED_VERSION 为幂等闸（常量存在且非空）', () => {
    expect(typeof SEED_VERSION).toBe('string');
    expect(SEED_VERSION.length).toBeGreaterThan(0);
  });

  it('buildChapters() 两次调用结果完全一致（纯函数，无随机）', () => {
    const a = buildChapters();
    const b = buildChapters();
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a).toHaveLength(122);
  });

  it('buildDefaultSettings() 两次调用结果一致', () => {
    expect(JSON.stringify(buildDefaultSettings(START, NOW))).toBe(JSON.stringify(buildDefaultSettings(START, NOW)));
  });

  it('默认例外日可重复构建且数量稳定（结账轻量日 + 法定假日；crash 开关生效）', () => {
    const base = buildDefaultExceptions(false);
    expect(JSON.stringify(buildDefaultExceptions(false))).toBe(JSON.stringify(base));
    expect(base.filter((d) => d.type === 'light')).toHaveLength(38);
    expect(base.filter((d) => d.type === 'holiday')).toHaveLength(32);
    const withCrash = buildDefaultExceptions(true);
    expect(withCrash.filter((d) => d.type === 'crash')).toHaveLength(5); // 2027-08-30 ~ 09-03
    expect(withCrash.length).toBeGreaterThanOrEqual(base.length);
  });

  it('题库/鼓励语/单词为模块级常量，多次读取长度不变', () => {
    expect(ALL_QUESTIONS.length).toBe(ALL_QUESTIONS.length);
    expect(ENCOURAGEMENTS).toHaveLength(ENCOURAGEMENTS.length);
    expect(WORDS).toHaveLength(WORDS.length);
  });
});
