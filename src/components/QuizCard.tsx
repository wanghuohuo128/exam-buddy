import type { GradedAnswer, Question } from '@/types';
import { QUIZ } from '@/copy/strings';

/** 单题卡片：题干 + 选项 + （可选）判分结果。 */
export interface QuizCardProps {
  question: Question;
  index: number;
  total: number;
  selected: string[];
  graded?: GradedAnswer;
  onToggle: (key: string) => void;
}

export function typeLabel(type: Question['type']): string {
  if (type === 'single') {
    return QUIZ.typeSingle;
  }
  if (type === 'multiple') {
    return QUIZ.typeMultiple;
  }
  return QUIZ.typeJudge;
}

export default function QuizCard({
  question,
  index,
  total,
  selected,
  graded,
  onToggle,
}: QuizCardProps): JSX.Element {
  const isMultiple = question.type === 'multiple';
  const revealed = Boolean(graded);

  return (
    <div className="card p-4">
      <div className="flex items-center justify-between">
        <span className="chip-todo">{typeLabel(question.type)}</span>
        <span className="text-xs text-cocoa-muted">{QUIZ.progress(index + 1, total)}</span>
      </div>

      <h3 className="mt-3 text-sm font-medium leading-relaxed text-cocoa">{question.stem}</h3>

      {isMultiple ? <p className="muted mt-1">{QUIZ.multipleTip}</p> : null}

      <ul className="mt-3 space-y-2">
        {question.options.map((option) => {
          const picked = selected.includes(option.key);
          const isAnswer = graded?.correctAnswer.includes(option.key) ?? false;
          const isUserPick = graded?.userAnswer.includes(option.key) ?? false;

          let tone = 'border-line bg-paper';
          if (revealed && isAnswer) {
            tone = 'border-sage bg-sage-soft';
          } else if (revealed && isUserPick && !isAnswer) {
            tone = 'border-line bg-mist';
          } else if (picked) {
            tone = 'border-apricot bg-apricot-light';
          }

          return (
            <li key={option.key}>
              <button
                type="button"
                disabled={revealed}
                onClick={() => onToggle(option.key)}
                className={`flex w-full items-start gap-2 rounded-card border px-3 py-2 text-left text-sm ${tone}`}
              >
                <span className="mt-0.5 shrink-0 font-semibold text-cocoa">{option.key}</span>
                <span className="text-cocoa">{option.text}</span>
              </button>
            </li>
          );
        })}
      </ul>

      {revealed && graded ? (
        <div className="mt-4 space-y-2 rounded-card bg-apricot-light p-3">
          <p className="text-xs text-cocoa-muted">
            {QUIZ.answerLabel}：{graded.correctAnswer.join(' ')}
          </p>
          <p className="text-xs text-cocoa-muted">
            {QUIZ.yourAnswerLabel}：{graded.userAnswer.length > 0 ? graded.userAnswer.join(' ') : '—'}
            {graded.partial ? ` · ${QUIZ.multipleTip}` : ''}
          </p>
          <p className="text-sm leading-relaxed text-cocoa">
            {QUIZ.explanationLabel}：{question.explanation}
          </p>
        </div>
      ) : null}
    </div>
  );
}
