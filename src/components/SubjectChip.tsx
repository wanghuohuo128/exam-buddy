import type { Subject } from '@/types';

/** 科目色块标签。未完成态一律中性，不使用红色。 */
export default function SubjectChip({
  subject,
  dim = false,
}: {
  subject: Subject | undefined;
  dim?: boolean;
}): JSX.Element {
  const color = subject?.color ?? '#8A7B72';
  return (
    <span
      className="chip"
      style={{
        backgroundColor: dim ? '#EDE9E4' : `${color}22`,
        color: dim ? '#8A7B72' : '#4A3B32',
        border: `1px solid ${dim ? '#EADFD3' : `${color}66`}`,
      }}
    >
      {subject?.name ?? '未分类'}
    </span>
  );
}
