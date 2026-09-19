import type { Encouragement, Word } from '@/types';
import { COMMON, REWARD } from '@/copy/strings';

/** 打卡成功后的奖励层：一句鼓励 + 3 个单词卡。 */
export interface RewardSheetProps {
  open: boolean;
  minutes: number;
  streakDays: number;
  encouragement?: Encouragement;
  words: Word[];
  onKeep: () => void;
  onMore: () => void;
}

export default function RewardSheet({
  open,
  minutes,
  streakDays,
  encouragement,
  words,
  onKeep,
  onMore,
}: RewardSheetProps): JSX.Element {
  if (!open) {
    return <></>;
  }
  return (
    <div className="fixed inset-0 z-40 flex items-end">
      <div className="absolute inset-0 bg-cocoa/30 animate-fade-in" />
      <div className="relative w-full rounded-t-card bg-cream p-4 shadow-pop animate-slide-up">
        <div className="text-center">
          <p className="text-base font-semibold text-cocoa">{REWARD.checkInSuccess}</p>
          <p className="muted mt-1">{REWARD.minutesLine(minutes)}</p>
          {streakDays > 0 ? <p className="muted">{REWARD.streakLine(streakDays)}</p> : null}
        </div>

        <div className="card-soft mt-4 p-4 text-center">
          <p className="text-sm leading-relaxed text-cocoa">
            {encouragement?.text ?? REWARD.defaultEncouragement}
          </p>
        </div>

        {words.length > 0 ? (
          <ul className="mt-3 space-y-2">
            {words.map((word) => (
              <li key={word.id} className="card p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-sm font-semibold text-cocoa">{word.word}</p>
                  <span className="chip-todo">{REWARD.wordLevelLabel(word.level)}</span>
                </div>
                <p className="text-xs text-cocoa-muted">
                  {word.phonetic} · {word.pos}
                </p>
                <p className="mt-1 text-sm text-cocoa">{word.meaning}</p>
                <p className="mt-1 text-xs text-cocoa-soft">{word.exampleEn}</p>
                <p className="text-xs text-cocoa-muted">{word.exampleCn}</p>
                {word.tip ? (
                  <p className="mt-1 text-xs text-cocoa-muted">
                    {REWARD.wordTipLabel}：{word.tip}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}

        <div className="mt-4 flex gap-2">
          <button type="button" className="btn-quiet flex-1" onClick={onKeep}>
            {REWARD.keepIt}
          </button>
          <button type="button" className="btn-primary flex-1" onClick={onMore}>
            {REWARD.oneMore}
          </button>
        </div>
        <p className="mt-2 text-center text-xs text-cocoa-muted">{COMMON.close}</p>
      </div>
    </div>
  );
}
