import { describe, it, expect } from 'vitest';
import { STRINGS } from '@/copy/strings';
import {
  NEGATIVE_WORDS,
  RECOMMENDED_PHRASES,
  WARNING_WHITELIST,
  assertCleanCopy,
  collectStrings,
  scanCopy,
} from '@/copy/copy-rules';
import { ENCOURAGEMENTS } from '@/data/encouragements';

/**
 * P0-24 · 全站文案负面清单零命中。
 * 覆盖对象：src/copy/strings.ts（STRINGS 树）+ src/data/encouragements.ts（鼓励语）。
 */

describe('P0-24 · 文案负面清单', () => {
  it('负面词清单覆盖 PRD 7.9 全部条目', () => {
    for (const word of ['落后', '失败', '逾期', '惩罚', '又没', '必须', '加油冲', '没完成']) {
      expect(NEGATIVE_WORDS).toContain(word);
    }
    expect(NEGATIVE_WORDS).toHaveLength(14);
  });

  it('STRINGS 文案树零命中（静态字符串叶子）', () => {
    const hits = scanCopy(STRINGS);
    expect(hits, hits.map((h) => `${h.path}:${h.word}`).join(' | ')).toHaveLength(0);
    expect(assertCleanCopy(STRINGS).ok).toBe(true);
  });

  it('鼓励语 ENCOURAGEMENTS 零命中', () => {
    const hits = scanCopy(ENCOURAGEMENTS);
    expect(hits, hits.map((h) => `${h.path}:${h.word}`).join(' | ')).toHaveLength(0);
  });

  it('函数型文案（无法静态展开）逐个抽样校验', () => {
    const samples: string[] = [
      STRINGS.ONBOARDING.stepOf(1, 4),
      STRINGS.ONBOARDING.step1Total(8, 122),
      STRINGS.ONBOARDING.step3TotalPerWeek('13.3 小时'),
      STRINGS.HOME.streakDays(3),
      STRINGS.HOME.daysToExam('初级', 10),
      STRINGS.HOME.nowSlot('晚间 A', 55),
      STRINGS.HOME.careModeDays(7),
      STRINGS.HOME.todayProgress(100, 50),
      STRINGS.HOME.extraTaskDeferred(30),
      STRINGS.PLAN.range('a', 'b', 10),
      STRINGS.PLAN.chaptersDone(3, 10),
      STRINGS.PLAN.hoursPlanned(5),
      STRINGS.PLAN.stageTag('筑基期'),
      STRINGS.PLAN.overlapBadge(0.7),
      STRINGS.PLAN.trimRatio(0.69),
      STRINGS.PLAN.trimSummary(500, 8),
      STRINGS.PLAN.trimNotice,
      STRINGS.PROGRESS.ringHours(1, 2),
      STRINGS.PROGRESS.weekHours(3),
      STRINGS.PROGRESS.weekCheckIn(1, 2),
      STRINGS.PROGRESS.deviationAhead(2),
      STRINGS.PROGRESS.deviationBehind(2),
      STRINGS.PROGRESS.dayDetailMinutes(30),
      STRINGS.PROGRESS.dayDetailQuiz(4, 5),
      STRINGS.QUIZ.progress(1, 5),
      STRINGS.QUIZ.resultTitle(4, 5),
      STRINGS.QUIZ.resultImprove(1),
      STRINGS.QUIZ.retryWrong(3),
      STRINGS.REWARD.streakLine(3),
      STRINGS.REWARD.minutesLine(30),
      STRINGS.REMINDER.notifyBody('晚间 A', '会计', 55),
      STRINGS.REMINDER.notifyList('会计', 55),
      STRINGS.DEFER.noticeBody('9月20日', 20, 7),
      STRINGS.DEFER.droppedHint(3),
      STRINGS.SETTINGS.dataBackupAt('2026-09-19'),
    ];
    const joined = samples.join('\n');
    for (const word of NEGATIVE_WORDS) {
      expect(joined.includes(word), `函数文案命中「${word}」`).toBe(false);
    }
  });

  it('扫描器本身有效：注入负面词必须被抓到（防止空壳断言）', () => {
    const dirty = { a: { b: '你已经落后很多了' }, c: ['下次别又没完成'] };
    const words = scanCopy(dirty).map((h) => h.word);
    expect(words).toContain('落后');
    expect(words).toContain('又没');
    expect(words).toContain('没完成');
  });

  it('技术性警告白名单生效：报名 / 缴费提示放行，其余仍拦截', () => {
    // 整条命中白名单 → 放行（否则「逾期未缴费将报名无效」这类必要告知会被误伤）
    expect(scanCopy({ notice: '逾期未缴费将报名无效，请按官方通知操作' })).toHaveLength(0);
    // 去掉技术措辞后，同一句话必须被抓到
    expect(scanCopy({ notice: '逾期未处理会取消资格' }).map((h) => h.word)).toContain('逾期');
    // 白名单只作用于命中它的那一条，不影响其它文案
    expect(scanCopy({ notice: '你已经落后很多了' }).map((h) => h.word)).toContain('落后');
    expect(WARNING_WHITELIST.length).toBeGreaterThan(0);
  });

  it('推荐话术存在且不含负面词', () => {
    expect(RECOMMENDED_PHRASES.length).toBeGreaterThan(0);
    for (const phrase of RECOMMENDED_PHRASES) {
      for (const word of NEGATIVE_WORDS) {
        expect(phrase.includes(word)).toBe(false);
      }
    }
  });

  it('collectStrings 能完整展开对象树（含数组）', () => {
    const leaves = collectStrings({ x: 'a', y: ['b', 'c'], z: { w: 'd' } });
    expect(leaves.map((l) => l.value).sort()).toEqual(['a', 'b', 'c', 'd']);
  });
});
