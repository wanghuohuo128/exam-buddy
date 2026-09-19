import type { Question, QuestionRow, QuestionType } from '@/types';
import { chapterIdOf, pad2 } from '@/domain/constants';

/**
 * 题库书写工具。
 * 题库作者只写一行的紧凑元组，由 buildQuestions() 展开成完整的 Question，
 * 让每题约占 1–3 行而不是 10 行，便于批量维护 400+ 道题。
 */

/** [章节序号, 题型, 题干, 选项, 答案, 解析, 难度, 标签, 是否高频] */
export type QuestionTuple = [
  number,
  QuestionType,
  string,
  string[],
  string,
  string,
  number,
  string[],
  boolean,
];

export const APPLICABLE_YEAR = 2026;

/** 把紧凑元组展开为标准 QuestionRow */
export function toRow(tuple: QuestionTuple): QuestionRow {
  const [chapterIndex, type, stem, options, answer, explanation, difficulty, tags, isHighFrequency] = tuple;
  return {
    chapterIndex,
    type,
    stem,
    options,
    answer,
    explanation,
    difficulty: difficulty as QuestionRow['difficulty'],
    tags,
    isHighFrequency,
  };
}

export function toRows(tuples: QuestionTuple[]): QuestionRow[] {
  return tuples.map(toRow);
}

function parseOption(raw: string): { key: string; text: string } {
  const match = /^([A-D])[.、．]?\s*(.*)$/.exec(raw.trim());
  if (match?.[1] && match[2] !== undefined) {
    return { key: match[1], text: match[2] };
  }
  return { key: raw.trim(), text: raw.trim() };
}

/**
 * 生成题目的唯一 id：`q-{short}-ch{序号}-{三位序号}`。
 * id 保持稳定，供 .ics 备注与备份文件引用。
 */
export function buildQuestions(subjectId: string, short: string, rows: QuestionRow[]): Question[] {
  const counter = new Map<number, number>();
  return rows.map((row) => {
    const seq = (counter.get(row.chapterIndex) ?? 0) + 1;
    counter.set(row.chapterIndex, seq);
    const answerKeys = row.answer
      .replace(/[^A-D]/g, '')
      .split('')
      .filter((key) => key.length > 0);
    return {
      id: `q-${short}-ch${pad2(row.chapterIndex)}-${String(seq).padStart(3, '0')}`,
      subjectId,
      chapterId: chapterIdOf(subjectId, row.chapterIndex),
      type: row.type,
      stem: row.stem,
      options: row.options.map(parseOption),
      answer: answerKeys,
      explanation: row.explanation,
      difficulty: row.difficulty,
      tags: row.tags,
      applicableYear: APPLICABLE_YEAR,
      isHighFrequency: row.isHighFrequency,
    } satisfies Question;
  });
}
