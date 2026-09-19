import type { DateKey } from '@/types';
import { DEFER } from '@/copy/strings';
import { formatMinutes } from '@/lib/format';

/** 顺延告知卡：说明「昨天差了多少、摊到哪几天、每天加多少」。 */
export interface DeferNoticeProps {
  fromDate: DateKey;
  debtMinutes: number;
  windowDays: number;
  onAccept?: () => void;
  onAdjust?: () => void;
}

export default function DeferNotice({
  fromDate,
  debtMinutes,
  windowDays,
  onAccept,
  onAdjust,
}: DeferNoticeProps): JSX.Element {
  if (debtMinutes <= 0) {
    return <></>;
  }
  return (
    <div className="card-soft p-4">
      <h3 className="section-title">{DEFER.noticeTitle}</h3>
      <p className="muted mt-1 leading-relaxed">
        {DEFER.noticeBody(fromDate, debtMinutes, windowDays)}
      </p>
      <p className="muted mt-1">{DEFER.noticeTail}</p>
      <div className="mt-3 flex gap-2">
        {onAdjust ? (
          <button type="button" className="btn-ghost flex-1" onClick={onAdjust}>
            {DEFER.viewAdjust}
          </button>
        ) : null}
        {onAccept ? (
          <button type="button" className="btn-primary flex-1" onClick={onAccept}>
            {DEFER.accept}
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** 欠账摘要行（列表内嵌用） */
export function DeferSummaryLine({ minutes }: { minutes: number }): JSX.Element {
  return <span className="chip-todo">{formatMinutes(minutes)}</span>;
}
