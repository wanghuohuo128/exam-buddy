import type { DailyPlan } from '@/types';
import { IDLE } from '@/copy/strings';

/**
 * 计划内自主复习日（planned idle day）—— DECISIONS「决策 B」。
 *
 * 背景：计划按「内容均分」排课，主线内容（约 692.9h）小于全程容量（约 1151.8h），
 * 于是后半程以及「内容排完 → 考前」之间会出现大量**当天没有排课**的日子。
 * 这是计划**有意留出**的自主复习时间，不是漏排、也不是休息日。
 *
 * 判定口径（三条同时成立）：
 *  ① 当天有 dailyPlan（计划已生成）；
 *  ② 不是休息日（`dayType` / `status` 均非 `rest`）；
 *  ③ 当天主线排课量 = 0。
 *
 * 注意：结账轻量日（`light`）有 `closingDayMinutes` 兜底，`totalPlannedMinutes > 0`，
 * 因此**不会被误判**为自主复习日（见 `tests/idle-day.test.ts`）。
 */
export function isPlannedIdleDay(plan: DailyPlan | undefined): boolean {
  if (!plan) {
    return false;
  }
  if (plan.dayType === 'rest' || plan.status === 'rest') {
    return false;
  }
  return plan.totalPlannedMinutes <= 0;
}

/**
 * 自主复习日的建议项（可辨识联合，供 `IdleDayCard` 渲染）。
 *
 * 方案② 口径：**只列 App 现成就能承接的事**，不为兑现建议而新增功能
 * （错题本 / 单词本入口另立迭代走完整流程）。
 * - `kind: 'route'` —— 跳到已注册的页面，`route` 必填。
 * - `kind: 'pull-ahead'` —— 触发抢跑动作，由调用方传入的 `onPullAhead` 承接；
 *   没传就不渲染这条（`IdleDayCard` 内过滤）。
 */
export type IdleSuggestion =
  | {
      id: 'weak' | 'progress';
      kind: 'route';
      title: string;
      hint: string;
      route: string;
    }
  | {
      id: 'ahead';
      kind: 'pull-ahead';
      title: string;
      hint: string;
    };

/**
 * 三条建议的文案与落地方式。文案一律取自 `copy/strings.ts` 的 `IDLE` 块，
 * 以便纳入 copy-guard 的 P0-24 负面词扫描（评审 P4）。
 */
export function idleDaySuggestions(): IdleSuggestion[] {
  return [
    {
      id: 'weak',
      kind: 'route',
      title: IDLE.weakTitle,
      hint: IDLE.weakHint,
      route: '/plan',
    },
    {
      id: 'progress',
      kind: 'route',
      title: IDLE.progressTitle,
      hint: IDLE.progressHint,
      route: '/progress',
    },
    {
      id: 'ahead',
      kind: 'pull-ahead',
      title: IDLE.aheadTitle,
      hint: IDLE.aheadHint,
    },
  ];
}
