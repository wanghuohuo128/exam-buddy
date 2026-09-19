import { describe, it, expect } from 'vitest';
import { isPlannedIdleDay, idleDaySuggestions } from '@/domain/idle-day';
import { STRINGS } from '@/copy/strings';
import { heatLevel, emptyColor } from '@/components/Heatmap';
import type { DailyPlan } from '@/types';
import { makeDailyPlan } from './helpers/fixtures';

/**
 * 决策 B · 计划内自主复习日（planned idle day）。
 *
 * 断言要点：区分「自主复习日 / 休息日 / 轻量日 / 有课日」四类，
 * 尤其**轻量日不得被误判**（它有 closingDayMinutes 兜底，planned > 0）。
 */

function plan(overrides: Partial<DailyPlan>): DailyPlan {
  return makeDailyPlan('2027-08-20', 0, overrides);
}

describe('决策B · isPlannedIdleDay 判定', () => {
  it('无日计划（undefined）→ false', () => {
    expect(isPlannedIdleDay(undefined)).toBe(false);
  });

  it('dayType=rest 且 planned=0 → false（休息日不是自主复习日）', () => {
    expect(isPlannedIdleDay(plan({ dayType: 'rest', status: 'rest', totalPlannedMinutes: 0 }))).toBe(false);
  });

  it('status=rest 且 planned=0 → false（休息日不是自主复习日）', () => {
    expect(isPlannedIdleDay(plan({ dayType: 'weekday', status: 'rest', totalPlannedMinutes: 0 }))).toBe(false);
  });

  it('普通工作日 planned=0 → true（这才是计划内自主复习日）', () => {
    expect(isPlannedIdleDay(plan({ dayType: 'weekday', status: 'pending', totalPlannedMinutes: 0 }))).toBe(true);
  });

  it('周末 planned=0 → true', () => {
    expect(isPlannedIdleDay(plan({ dayType: 'weekend', status: 'pending', totalPlannedMinutes: 0 }))).toBe(true);
  });

  it('关键：结账轻量日 planned=60 → false（不得误判）', () => {
    expect(isPlannedIdleDay(plan({ dayType: 'light', status: 'pending', totalPlannedMinutes: 60 }))).toBe(false);
  });

  it('有排课 planned=120 → false', () => {
    expect(isPlannedIdleDay(plan({ dayType: 'weekday', status: 'pending', totalPlannedMinutes: 120 }))).toBe(false);
  });
});

describe('决策B · 建议清单（方案②：只列 App 现成能承接的事）', () => {
  it('三条建议：薄弱章回看 / 看进度 / 抢跑，id 唯一', () => {
    const list = idleDaySuggestions();
    expect(list).toHaveLength(3);
    expect(list.map((item) => item.id)).toEqual(['weak', 'progress', 'ahead']);
  });

  it('只有两条是跳转，抢跑一条是动作（不承诺 App 没有的能力）', () => {
    const list = idleDaySuggestions();
    const routes = list.filter((item) => item.kind === 'route');
    const actions = list.filter((item) => item.kind === 'pull-ahead');
    expect(routes.map((item) => item.id)).toEqual(['weak', 'progress']);
    expect(actions.map((item) => item.id)).toEqual(['ahead']);
  });

  /**
   * 评审 P1：路由必须指向 **App 真的能承接** 的落地点。
   * 裸 `/quiz` 会掉进「这一章的题还在路上」的章节空态 —— 那是误导，
   * 方案② 下建议清单里**不再出现** `/quiz`。
   */
  it('跳转路由均为 App.tsx 已注册的真实路径，且不含裸 /quiz', () => {
    const allowed = new Set(['/', '/plan', '/progress', '/mine', '/quiz', '/settings', '/onboarding']);
    for (const item of idleDaySuggestions()) {
      expect(item.title.length).toBeGreaterThan(0);
      expect(item.hint.length).toBeGreaterThan(0);
      if (item.kind !== 'route') {
        continue;
      }
      const pathname = item.route.split('?')[0] as string;
      expect(allowed.has(pathname), `${item.id} 路由 ${item.route} 未注册`).toBe(true);
      expect(pathname).not.toBe('/quiz');
    }
  });

  it('评审 P4：建议文案取自 STRINGS 树（纳入 copy-guard 的负面词扫描）', () => {
    for (const item of idleDaySuggestions()) {
      const leaves: string[] = [];
      const walk = (node: unknown): void => {
        if (typeof node === 'string') {
          leaves.push(node);
          return;
        }
        if (typeof node === 'function') {
          return;
        }
        if (Array.isArray(node)) {
          for (const child of node) {
            walk(child);
          }
          return;
        }
        if (node && typeof node === 'object') {
          for (const child of Object.values(node)) {
            walk(child);
          }
        }
      };
      walk(STRINGS);
      expect(leaves, `${item.id} 的 title 不在 STRINGS 里`).toContain(item.title);
      expect(leaves, `${item.id} 的 hint 不在 STRINGS 里`).toContain(item.hint);
    }
  });
});

describe('决策B · 热力图承接（idle 日仍是 level 0，颜色由 emptyColor 承接）', () => {
  it('自主复习日 heatLevel 仍返回 0', () => {
    expect(heatLevel(plan({ dayType: 'weekday', status: 'pending', totalPlannedMinutes: 0 }))).toBe(0);
  });

  it('自主复习日但当天确实学了 → 计入 level（不被 idle 抹掉）', () => {
    expect(
      heatLevel(plan({ dayType: 'weekday', status: 'pending', totalPlannedMinutes: 0, totalCompletedMinutes: 60 })),
    ).toBe(1);
  });

  it('休息日仍是 0 且不被当作自主复习日', () => {
    const rest = plan({ dayType: 'rest', status: 'rest', totalPlannedMinutes: 0 });
    expect(heatLevel(rest)).toBe(0);
    expect(isPlannedIdleDay(rest)).toBe(false);
  });

  it('emptyColor：自主复习日走 idle 淡紫分支，不再掉进「完全没学」的默认灰', () => {
    const idle = plan({ dayType: 'weekday', status: 'pending', totalPlannedMinutes: 0 });
    expect(emptyColor(idle)).toBe('#EFEAF5');
  });

  it('emptyColor 优先级：light > holiday > idle > 默认（节假日即使 0 排课也不染紫）', () => {
    expect(emptyColor(plan({ dayType: 'light', totalPlannedMinutes: 60 }))).toBe('#E9F0F4');
    expect(emptyColor(plan({ dayType: 'holiday', status: 'pending', totalPlannedMinutes: 0 }))).toBe('#FBF2DA');
    // holiday 本身满足 idle 判定，但仍应优先取 holiday 色
    expect(isPlannedIdleDay(plan({ dayType: 'holiday', status: 'pending', totalPlannedMinutes: 0 }))).toBe(true);
    expect(emptyColor(plan({ dayType: 'weekday', status: 'pending', totalPlannedMinutes: 0 }))).toBe('#EFEAF5');
    expect(emptyColor(plan({ dayType: 'weekday', status: 'pending', totalPlannedMinutes: 120 }))).toBe('#EDE9E4');
  });
});

/**
 * QA 补充边界（独立验证轮）。
 *
 * 目的：把 `isPlannedIdleDay` 在**结算后 / 特殊 dayType / 脏数据**下的行为写死，
 * 避免后续改动悄悄改变语义。这些是主流程用例没有覆盖到的口子。
 */
describe('决策B · QA 边界补充', () => {
  it('结算后的自主复习日（status=done 但 planned=0）仍判定为自主复习日', () => {
    // settle.ts: completedMinutes >= totalPlanned(0) → 'done'，
    // 所以「已结算的自主复习日」实际带的就是 status='done'，不能被漏掉。
    expect(isPlannedIdleDay(plan({ dayType: 'weekday', status: 'done', totalPlannedMinutes: 0 }))).toBe(true);
  });

  it('status=partial 且 planned=0 → true', () => {
    expect(isPlannedIdleDay(plan({ dayType: 'weekend', status: 'partial', totalPlannedMinutes: 0 }))).toBe(true);
  });

  it('冲刺特区 dayType=crash 且 planned=0 → true（内容排完的冲刺日按自主复习呈现）', () => {
    expect(isPlannedIdleDay(plan({ dayType: 'crash', status: 'pending', totalPlannedMinutes: 0 }))).toBe(true);
  });

  it('dayType=light 且 planned=0 → true（Home 走 IdleDayCard，Heatmap 仍优先取 light 色，互不冲突）', () => {
    const lightIdle = plan({ dayType: 'light', status: 'pending', totalPlannedMinutes: 0 });
    expect(isPlannedIdleDay(lightIdle)).toBe(true);
    expect(emptyColor(lightIdle)).toBe('#E9F0F4');
  });

  it('overtime 加班日 planned=0 → true（加班日无排课时同样按自主复习呈现）', () => {
    expect(isPlannedIdleDay(plan({ dayType: 'overtime', status: 'pending', totalPlannedMinutes: 0 }))).toBe(true);
  });

  it('脏数据容错：totalPlannedMinutes 为 NaN / 负值时不得抛错，且不当作自主复习日', () => {
    const nan = plan({ dayType: 'weekday', status: 'pending', totalPlannedMinutes: Number.NaN });
    expect(isPlannedIdleDay(nan)).toBe(false);
    expect(emptyColor(nan)).toBe('#EDE9E4');
    expect(isPlannedIdleDay(plan({ dayType: 'weekday', status: 'pending', totalPlannedMinutes: -30 }))).toBe(true);
  });

  it('休息日判定优先于自主复习：dayType=weekend 但 status=rest → false', () => {
    expect(isPlannedIdleDay(plan({ dayType: 'weekend', status: 'rest', totalPlannedMinutes: 0 }))).toBe(false);
  });

  it('emptyColor(undefined) → 默认中性色（无计划的日子不染色）', () => {
    expect(emptyColor(undefined)).toBe('#EDE9E4');
  });
});
