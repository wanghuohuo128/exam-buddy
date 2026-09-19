import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { GradeResult, WrongQuestion } from '@/types';
import { COMMON, QUIZ } from '@/copy/strings';
import { DEFAULT_QUIZ_COUNT_PER_CHAPTER } from '@/domain/constants';
import { db } from '@/db/db';
import {
  buildQuizAttempt,
  foreignQuestionCount,
  pickQuestions,
  resolveQuizChapterId,
  grade,
  updateWrongBook,
} from '@/domain/quiz';
import { useAllQuestions, useChapterMap, useDoneTasks, useSettings, useTodayMainTasks, useWrongQuestions } from '@/store/hooks';
import { questionsOfChapter } from '@/data/questions';
import { nowIso, todayKey } from '@/lib/date';
import TopBar from '@/components/TopBar';
import QuizCard from '@/components/QuizCard';
import EmptyState from '@/components/EmptyState';
import Toast from '@/components/Toast';
import { useAppStore } from '@/store/useAppStore';

/** 章节自测：抽题 → 逐题作答 → 判分 → 错题入本。 */
export default function Quiz(): JSX.Element {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const chapterId = params.get('chapter') ?? '';
  const settings = useSettings();
  const allQuestions = useAllQuestions();
  const chapterMap = useChapterMap();
  const wrongQuestions = useWrongQuestions();
  const todayTasks = useTodayMainTasks();
  const doneTasks = useDoneTasks();
  const showToast = useAppStore((state) => state.showToast);
  const toast = useAppStore((state) => state.toast);
  const clearToast = useAppStore((state) => state.clearToast);

  const today = todayKey();

  /**
   * KI-1：裸 `/quiz`（「我的 → 自测」等入口）没有 `chapter` 参数，
   * 原先会直接空题落到「这一章的题还在路上」。这里兜底解析出真实章节。
   * 只读 —— 不触碰 `attempts` 落库与 `updateWrongBook`。
   */
  const resolvedChapterId = useMemo(
    () =>
      resolveQuizChapterId({
        chapterParam: chapterId,
        todayTasks,
        doneTasks,
        hasQuestions: (id) => questionsOfChapter(allQuestions, id).length > 0,
      }),
    [allQuestions, chapterId, doneTasks, todayTasks],
  );

  const questions = useMemo(() => {
    if (resolvedChapterId.length === 0 || allQuestions.length === 0) {
      return [];
    }
    const subjectId =
      allQuestions.find((item) => item.chapterId === resolvedChapterId)?.subjectId ?? '';
    return pickQuestions({
      chapterId: resolvedChapterId,
      subjectId,
      questions: allQuestions,
      count: settings?.quizCountPerChapter ?? DEFAULT_QUIZ_COUNT_PER_CHAPTER,
      seed: `${today}-${resolvedChapterId}`,
    });
  }, [allQuestions, resolvedChapterId, settings, today]);

  /** 不在本章题池里的题数（同科目补齐）—— > 0 时页面要说明，避免章节正确率被误读 */
  const foreignCount = useMemo(
    () => foreignQuestionCount(questions, resolvedChapterId),
    [questions, resolvedChapterId],
  );

  const [index, setIndex] = useState<number>(0);
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [result, setResult] = useState<GradeResult | null>(null);

  /** 当前测的章节名（兜底场景由解析结果得来，见 DECISIONS 遗留 #2） */
  const chapterTitle = chapterMap.get(resolvedChapterId)?.title ?? '';

  const current = questions[index];
  const gradedMap = useMemo(() => {
    const map = new Map<string, GradeResult['answers'][number]>();
    for (const answer of result?.answers ?? []) {
      map.set(answer.questionId, answer);
    }
    return map;
  }, [result]);

  if (questions.length === 0) {
    return (
      <div className="min-h-full bg-cream pb-24">
        <TopBar title={QUIZ.title} />
        <main className="mx-auto max-w-md px-4 py-6">
          <EmptyState
            /* KI-1：带 ?chapter= 的既有场景沿用旧文案；无参（兜底也取不到）用中性文案 */
            text={chapterId.length > 0 ? QUIZ.noQuestions : QUIZ.noChapterQuestions}
            hint={chapterId.length > 0 ? QUIZ.lockedHint : QUIZ.noChapterHint}
            action={
              <button type="button" className="btn-primary" onClick={() => navigate('/')}>
                {COMMON.back}
              </button>
            }
          />
        </main>
      </div>
    );
  }

  function toggle(key: string): void {
    if (!current) {
      return;
    }
    const selected = answers[current.id] ?? [];
    if (current.type === 'multiple') {
      const next = selected.includes(key)
        ? selected.filter((item) => item !== key)
        : [...selected, key];
      setAnswers({ ...answers, [current.id]: next });
    } else {
      setAnswers({ ...answers, [current.id]: [key] });
    }
  }

  function goNext(): void {
    if (index < questions.length - 1) {
      setIndex(index + 1);
      return;
    }
    void submit();
  }

  async function submit(): Promise<void> {
    const graded = grade(questions, answers);
    setResult(graded);
    const now = nowIso();
    if (settings) {
      const updates = updateWrongBook({
        answers: graded.answers,
        questions,
        wrongQuestions,
        settings,
        date: today,
        nowIso: now,
      });
      const rows: WrongQuestion[] = updates.map((item) => item.next);
      if (rows.length > 0) {
        void db.wrongQuestions.bulkPut(rows);
      }
    }
    /* KI-1：chapterId 写**实际作答**的章节（兜底场景用解析结果，不得写空值），
     * 否则同一天多次裸 /quiz 自测会共用 `attempt-<今天>-` 这个 id 互相覆盖。
     * 记录的字段 / 时机 / source 语义与原先完全一致。
     *
     * 同一天同一章做第 2 套起，id 追加序号（`-2`、`-3`…）—— 见 DECISIONS 遗留 #3：
     * 此前 id 只按 `date + chapter` 定，第二套会把第一套覆盖掉。 */
    const sameDayCount = await db.attempts
      .where('date')
      .equals(today)
      .filter((item) => item.chapterId === resolvedChapterId)
      .count();
    void db.attempts.put(
      buildQuizAttempt({
        date: today,
        chapterId: resolvedChapterId,
        questionIds: graded.questionIds,
        correctCount: graded.correctCount,
        totalCount: graded.totalCount,
        seq: sameDayCount + 1,
      }),
    );
    showToast(QUIZ.wrongCollected);
  }

  return (
    <div className="min-h-full bg-cream pb-24">
      <TopBar
        /* DECISIONS 遗留 #2：兜底进来自测的人不知道测的是哪一章 —— 标题带上章节名 */
        title={chapterTitle ? QUIZ.titleOf(chapterTitle) : QUIZ.title}
        subtitle={result ? QUIZ.resultTitle(result.correctCount, result.totalCount) : QUIZ.progress(index + 1, questions.length)}
      />

      <main className="mx-auto max-w-md px-4 py-4">
        {/* 题池不够时会用同科目其它章节补齐，必须明说，否则章节正确率会被误读 */}
        {foreignCount > 0 ? (
          <p className="muted mb-2">{QUIZ.mixedChapters(foreignCount)}</p>
        ) : null}
        {current ? (
          <QuizCard
            question={current}
            index={index}
            total={questions.length}
            selected={answers[current.id] ?? []}
            graded={gradedMap.get(current.id)}
            onToggle={toggle}
          />
        ) : null}

        <div className="mt-4 flex gap-2">
          <button
            type="button"
            className="btn-quiet flex-1"
            disabled={index === 0}
            onClick={() => setIndex(Math.max(0, index - 1))}
          >
            {QUIZ.prevQuestion}
          </button>
          {result ? (
            <button type="button" className="btn-primary flex-1" onClick={() => navigate('/')}>
              {QUIZ.finishCheckIn}
            </button>
          ) : (
            <button
              type="button"
              className="btn-primary flex-1"
              disabled={(answers[current?.id ?? ''] ?? []).length === 0}
              onClick={goNext}
            >
              {index < questions.length - 1 ? QUIZ.nextQuestion : QUIZ.submit}
            </button>
          )}
        </div>

        {result ? (
          <div className="card mt-4 p-4">
            <p className="text-sm font-semibold text-cocoa">
              {QUIZ.resultTitle(result.correctCount, result.totalCount)}
            </p>
            <p className="muted mt-1">{QUIZ.resultFirst}</p>
            <ul className="mt-3 space-y-1">
              {result.answers.map((answer, position) => (
                <li key={answer.questionId} className="flex items-center justify-between text-sm">
                  <span className="text-cocoa-soft">{`${position + 1}`}</span>
                  <span className={answer.isCorrect ? 'text-cocoa' : 'text-cocoa-muted'}>
                    {answer.isCorrect ? QUIZ.resultSame : QUIZ.answerLabel}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <button type="button" className="btn-quiet mt-4 w-full" onClick={() => navigate('/')}>
          {QUIZ.quit}
        </button>
      </main>

      <Toast message={toast} onClose={clearToast} />
    </div>
  );
}
