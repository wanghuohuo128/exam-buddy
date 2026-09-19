import type { Chapter, CoverageMapping, CoverageRow, CoverageSummary } from '@/types';
import {
  COVERAGE_SOURCE_SUBJECT_NAMES,
  TAX_MODULES,
} from '@/data/coverage';
import { chapterIdOf } from './constants';

/**
 * 覆盖查询纯函数（DECISIONS D12 第 7/8 条 / ARCH D12 §2.2）。
 *
 * 铁律：领域层保持纯函数（无 React / 无 Dexie / 无 IO）。
 * 所有查询都需要 `chapters`（`chapters.ts` 生成的真实章节行）来取标题 —— 这是「可追溯」的落点：
 * 任何覆盖结论都必须能给出 `cpaChapterIds` → 注会章节标题作为依据。
 */

/** 规范化输入为数组（容忍单个 id） */
function toIdList(subjectIds: string | string[]): string[] {
  return Array.isArray(subjectIds) ? subjectIds : [subjectIds];
}

function chapterTitleOf(chapters: Chapter[], subjectId: string, index: number): string {
  const id = chapterIdOf(subjectId, index);
  return chapters.find((chapter) => chapter.id === id)?.title ?? '';
}

function isTaxRelated(subjectId: string, index: number, chapters: Chapter[]): boolean {
  const id = chapterIdOf(subjectId, index);
  const chapter = chapters.find((item) => item.id === id);
  if (!chapter) {
    return false;
  }
  return TAX_MODULES.includes(chapter.module ?? '');
}

function toRow(mapping: CoverageMapping, chapters: Chapter[]): CoverageRow {
  const cpaChapterTitles = mapping.cpaChapterIds
    .map((id) => chapters.find((chapter) => chapter.id === id)?.title ?? '')
    .filter((title) => title.length > 0);
  return {
    sourceSubjectId: mapping.sourceSubjectId,
    sourceSubjectName: COVERAGE_SOURCE_SUBJECT_NAMES[mapping.sourceSubjectId] ?? mapping.sourceSubjectId,
    sourceChapterIndex: mapping.sourceChapterIndex,
    sourceChapterTitle: chapterTitleOf(chapters, mapping.sourceSubjectId, mapping.sourceChapterIndex),
    kind: mapping.kind,
    covered: mapping.kind !== 'none',
    cpaChapterIds: [...mapping.cpaChapterIds],
    cpaChapterTitles,
    taxRelated: isTaxRelated(mapping.sourceSubjectId, mapping.sourceChapterIndex, chapters),
    note: mapping.note,
  };
}

function sortRows(rows: CoverageRow[]): CoverageRow[] {
  return [...rows].sort(
    (a, b) =>
      a.sourceSubjectId.localeCompare(b.sourceSubjectId) || a.sourceChapterIndex - b.sourceChapterIndex,
  );
}

/** 查询某个被覆盖方科目的全部覆盖行（按章节序号升序） */
export function queryCoverage(
  subjectId: string,
  mappings: CoverageMapping[],
  chapters: Chapter[],
): CoverageRow[] {
  return sortRows(
    mappings.filter((mapping) => mapping.sourceSubjectId === subjectId).map((mapping) => toRow(mapping, chapters)),
  );
}

/** 查询指定科目中**注会未覆盖**的考点（`kind='none'`）；默认仅返回缺口 */
export function queryUncovered(
  subjectIds: string | string[],
  mappings: CoverageMapping[],
  chapters: Chapter[],
): CoverageRow[] {
  const ids = new Set(toIdList(subjectIds));
  return sortRows(
    mappings
      .filter((mapping) => ids.has(mapping.sourceSubjectId) && mapping.kind === 'none')
      .map((mapping) => toRow(mapping, chapters)),
  );
}

/** 反查：某个注会章节被哪些初级/中级考点引用（用于自证映射的引用有效性） */
export function queryCoveredByCpaChapter(
  cpaChapterId: string,
  mappings: CoverageMapping[],
  chapters: Chapter[],
): CoverageRow[] {
  return sortRows(
    mappings
      .filter((mapping) => mapping.cpaChapterIds.includes(cpaChapterId))
      .map((mapping) => toRow(mapping, chapters)),
  );
}

/**
 * 汇总多个科目的覆盖情况（打卡卡片「注会覆盖了哪些 / 补齐清单」的数据源）。
 * `gaps` 按「税法相关优先，再按科目与章节号」排序，便于 UI 把税法缺口置顶高亮。
 */
export function summarizeCoverage(
  subjectIds: string | string[],
  mappings: CoverageMapping[],
  chapters: Chapter[],
): CoverageSummary {
  const ids = new Set(toIdList(subjectIds));
  const scoped = mappings.filter((mapping) => ids.has(mapping.sourceSubjectId));
  const rows = scoped.map((mapping) => toRow(mapping, chapters));

  const bySubject: Record<string, { covered: number; gap: number }> = {};
  let coveredCount = 0;
  let gapCount = 0;
  for (const row of rows) {
    const bucket = (bySubject[row.sourceSubjectId] ??= { covered: 0, gap: 0 });
    if (row.covered) {
      bucket.covered += 1;
      coveredCount += 1;
    } else {
      bucket.gap += 1;
      gapCount += 1;
    }
  }

  const gaps = rows
    .filter((row) => !row.covered)
    .sort((a, b) => {
      if (a.taxRelated !== b.taxRelated) {
        return a.taxRelated ? -1 : 1;
      }
      return (
        a.sourceSubjectId.localeCompare(b.sourceSubjectId) || a.sourceChapterIndex - b.sourceChapterIndex
      );
    });

  return { coveredCount, gapCount, bySubject, gaps };
}
