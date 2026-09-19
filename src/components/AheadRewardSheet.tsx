import type { Encouragement } from '@/types';
import { AHEAD_COPY } from '@/data/ahead-encouragements';
import { COMMON } from '@/copy/strings';

/**
 * 超前学习（抢跑）成功后的专属激励层（DECISIONS D11）。
 *
 * 与日常打卡的 `RewardSheet` 刻意做出区分：
 *  - 标题是「你今天抢跑了」而不是「打卡成功」；
 *  - 主视觉是一枚金色徽标 + 提前量数字，强调「跑在计划前面」；
 *  - 额外展示「剩余计划已重排」的结果，让用户看到抢跑带来的实际好处。
 */
export interface AheadRewardSheetProps {
  open: boolean;
  minutes: number;
  equivalentDays: number;
  movedCount: number;
  advancedDays: number;
  message: string;
  rescheduled: boolean;
  encouragement?: Encouragement;
  onKeep: () => void;
  onNext: () => void;
}

export default function AheadRewardSheet({
  open,
  minutes,
  equivalentDays,
  movedCount,
  advancedDays,
  message,
  rescheduled,
  encouragement,
  onKeep,
  onNext,
}: AheadRewardSheetProps): JSX.Element {
  if (!open) {
    return <></>;
  }
  return (
    <div className="fixed inset-0 z-40 flex items-end">
      <div className="absolute inset-0 bg-cocoa/30 animate-fade-in" />
      <div className="relative w-full rounded-t-card bg-cream p-4 shadow-pop animate-slide-up">
        <div className="text-center">
          <span
            className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-ahead-soft text-xl text-ahead"
            aria-hidden="true"
          >
            ↑
          </span>
          <p className="mt-2 text-base font-semibold text-cocoa">{AHEAD_COPY.title}</p>
          <p className="muted mt-1">{AHEAD_COPY.subtitle}</p>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <div className="card-soft p-3 text-center">
            <p className="text-xs text-cocoa-muted">{AHEAD_COPY.minutesLabel}</p>
            <p className="text-lg font-semibold text-cocoa">
              {minutes}
              <span className="ml-1 text-xs text-cocoa-muted">{AHEAD_COPY.unitMinute}</span>
            </p>
          </div>
          <div className="card-soft p-3 text-center">
            <p className="text-xs text-cocoa-muted">{AHEAD_COPY.equivalentLabel}</p>
            <p className="text-lg font-semibold text-cocoa">
              {equivalentDays}
              <span className="ml-1 text-xs text-cocoa-muted">{AHEAD_COPY.unitDay}</span>
            </p>
          </div>
        </div>

        <div className="card-soft mt-3 p-4 text-center">
          <p className="text-sm leading-relaxed text-cocoa">
            {encouragement?.text ?? message}
          </p>
        </div>

        {rescheduled ? (
          <div className="mt-3 rounded-card border border-line px-3 py-2">
            <p className="text-sm font-medium text-cocoa">{AHEAD_COPY.rescheduledTitle}</p>
            <p className="muted mt-1">
              {movedCount > 0
                ? `${movedCount} 条任务往前挪了${advancedDays > 0 ? `，整体提前 ${advancedDays} 天收尾` : ''}`
                : '后面的日程已经是最紧凑的排法了'}
            </p>
          </div>
        ) : null}

        <div className="mt-4 flex gap-2">
          <button type="button" className="btn-quiet flex-1" onClick={onNext}>
            {AHEAD_COPY.buttonNext}
          </button>
          <button type="button" className="btn-primary flex-1" onClick={onKeep}>
            {AHEAD_COPY.buttonConfirm}
          </button>
        </div>
        <p className="mt-2 text-center text-xs text-cocoa-muted">{COMMON.close}</p>
      </div>
    </div>
  );
}
