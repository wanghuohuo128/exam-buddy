import { useMemo, useState } from 'react';
import type { Chapter } from '@/types';
import { HOME } from '@/copy/strings';
import {
  COVERAGE_MAPPINGS,
  COVERAGE_SOURCE_SUBJECT_IDS,
  COVERAGE_SOURCE_SUBJECT_NAMES,
} from '@/data/coverage';
import { summarizeCoverage } from '@/domain/coverage';

/**
 * 覆盖率说明卡片（DECISIONS D12 第 7 条②③④⑤）。
 *
 * - ②「注会课程覆盖到的」：`summary.coveredCount` + 逐科 covered 计数（默认收起）
 * - ③「初级/中级需另外注意的」：`summary.gaps`（`kind='none'`），**税法相关项置顶并高亮**
 * - ④「数据来源可追溯」：每条依据行展示 `依据：注会 第 X 章 …`
 * - ⑤ 免责提示（R3）：底部固定一行 `HOME.coverageDisclaimer`
 *
 * 纯展示、无写操作。
 */
export interface CoverageNoticeCardProps {
  chapters: Chapter[];
}

function cpaLabelOf(chapters: Chapter[], id: string): string {
  const chapter = chapters.find((item) => item.id === id);
  if (!chapter) {
    return id;
  }
  return HOME.gapChapterLabel(chapter.index, chapter.title);
}

export default function CoverageNoticeCard({ chapters }: CoverageNoticeCardProps): JSX.Element {
  const [expanded, setExpanded] = useState<boolean>(false);

  const summary = useMemo(
    () => summarizeCoverage([...COVERAGE_SOURCE_SUBJECT_IDS], COVERAGE_MAPPINGS, chapters),
    [chapters],
  );

  const subjectRows = useMemo(
    () =>
      [...COVERAGE_SOURCE_SUBJECT_IDS]
        .map((subjectId) => ({
          subjectId,
          name: COVERAGE_SOURCE_SUBJECT_NAMES[subjectId] ?? subjectId,
          stat: summary.bySubject[subjectId] ?? { covered: 0, gap: 0 },
        }))
        .filter((row) => row.stat.covered + row.stat.gap > 0),
    [summary],
  );

  return (
    <section className="card p-4">
      <h3 className="section-title">{HOME.coverageTitle}</h3>
      <p className="muted mt-2">{HOME.coverageSummary(summary.coveredCount)}</p>

      <button type="button" className="btn-quiet mt-2" onClick={() => setExpanded((value) => !value)}>
        {expanded ? HOME.coverageExpand : HOME.coverageCollapse}
      </button>
      {expanded ? (
        <ul className="mt-2 space-y-1">
          {subjectRows.map((row) => (
            <li key={row.subjectId} className="text-xs text-cocoa-muted">
              {HOME.coverageBySubject(row.name, row.stat.covered, row.stat.gap)}
            </li>
          ))}
        </ul>
      ) : null}

      <hr className="my-3 border-line" />

      <h3 className="section-title">{HOME.gapTitle}</h3>
      <p className="muted mt-1">{HOME.gapNote}</p>
      {summary.gaps.length === 0 ? (
        <p className="muted mt-2">{HOME.gapEmpty}</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {summary.gaps.map((row) => (
            <li
              key={`${row.sourceSubjectId}-${row.sourceChapterIndex}`}
              className="rounded-card border border-line bg-paper p-2"
            >
              <div className="flex items-center gap-2">
                {row.taxRelated ? <span className="chip-todo">{HOME.gapTaxBadge}</span> : null}
                <span className="text-sm text-cocoa">
                  {HOME.studyBriefLinePlain(
                    row.sourceSubjectName,
                    row.sourceChapterIndex,
                    row.sourceChapterTitle,
                  )}
                </span>
              </div>
              {row.cpaChapterIds.length > 0 ? (
                <p className="muted mt-0.5">
                  {HOME.gapSourceLine(row.cpaChapterIds.map((id) => cpaLabelOf(chapters, id)).join('、'))}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <p className="muted mt-3 text-xs">{HOME.coverageDisclaimer}</p>
    </section>
  );
}
