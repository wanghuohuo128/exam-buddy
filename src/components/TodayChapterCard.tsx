import type { Chapter, Subject, Task } from '@/types';
import { HOME } from '@/copy/strings';
import { teacherNameOf } from '@/data/dongao';

/**
 * 今日章节清单卡片（DECISIONS D12 第 7 条①）。
 *
 * 数据来源：当日主线任务中 `type === 'VIDEO'`（新章节首学）的任务 → 关联 `chapter.dongao`。
 * 行格式：`科目 · 第 N 章 章节名（东奥：老师 · 课程名）`。
 * 纯展示、无写操作；`dongao` 可能 undefined（老库），需空值兜底。
 */
export interface TodayChapterCardProps {
  tasks: Task[];
  chapterMap: Map<string, Chapter>;
  subjectMap: Map<string, Subject>;
}

export default function TodayChapterCard({
  tasks,
  chapterMap,
  subjectMap,
}: TodayChapterCardProps): JSX.Element {
  const entries = tasks
    .filter((task) => task.type === 'VIDEO' && Boolean(task.chapterId))
    .map((task) => ({
      task,
      chapter: task.chapterId ? chapterMap.get(task.chapterId) : undefined,
      subject: subjectMap.get(task.subjectId),
    }))
    .filter((entry): entry is { task: Task; chapter: Chapter; subject: Subject | undefined } =>
      Boolean(entry.chapter),
    );

  return (
    <section className="card p-4">
      <h3 className="section-title">{HOME.studyBriefTitle}</h3>
      {entries.length === 0 ? (
        <p className="muted mt-2">{HOME.studyBriefEmpty}</p>
      ) : (
        <ul className="mt-2 space-y-1">
          {entries.map(({ task, chapter, subject }) => {
            const dongao = chapter.dongao;
            const teacher = teacherNameOf(dongao?.teacherId);
            const subjectName = subject?.name ?? '';
            const line =
              dongao && teacher
                ? HOME.studyBriefLine(subjectName, chapter.index, chapter.title, teacher, dongao.courseName)
                : HOME.studyBriefLinePlain(subjectName, chapter.index, chapter.title);
            return (
              <li key={task.id} className="text-sm text-cocoa">
                {line}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
