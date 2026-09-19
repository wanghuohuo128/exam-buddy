import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Settings } from '@/types';
import { clearAllData, db, exportAll, getSettings, importAll, putSettings } from '@/db/db';
import { ensureSeeded } from '@/db/seed';
import { useAppStore } from '@/store/useAppStore';
import { addDays, todayKey } from '@/lib/date';

/**
 * 启动链路集成测试（真实落库，靠 fake-indexeddb）。
 *
 * 这一份补的是文档登记过的测试盲区：此前 `db/backup.ts` 的导出/导入、以及
 * 「启动结算真的写了什么」，都只能靠纯函数断言加人工点页面兜住。这里用真实的
 * Dexie 落库跑一遍，顺便把本轮的两个改动钉死：
 *  ① 结算只读「窗口内」的数据（不再全表读 tasks / snapshots）；
 *  ② 打卡真的把奖励 id 写进 checkIn（15 / 30 天去重的数据来源）。
 */

/** 用比「今天」更早的起始日，才能造出「有过去的日子要结算」的场景 */
const START = addDays(todayKey(), -18);

async function freshInstall(): Promise<void> {
  await db.delete();
  await db.open();
  await ensureSeeded(START);
  const settings = await getSettings();
  if (!settings) {
    throw new Error('ensureSeeded 之后应当有 singleton 设置');
  }
  const patched: Settings = { ...settings, planStartDate: START, lastSettledDate: undefined };
  await putSettings(patched);
  useAppStore.setState({ settings: patched, ready: true });
  await useAppStore.getState().generatePlanNow();
}

describe('启动链路（fake-indexeddb 真实落库）', () => {
  beforeAll(async () => {
    await freshInstall();
  }, 60000);

  it('计划真的落进库了（供后续断言有个真实规模）', async () => {
    expect(await db.tasks.count()).toBeGreaterThan(900);
    expect(await db.dailyPlans.count()).toBeGreaterThan(300);
  });

  it('结算只读窗口内的数据，不再全表读 tasks / snapshots', async () => {
    const taskAllSpy = vi.spyOn(db.tasks, 'toArray');
    const snapshotAllSpy = vi.spyOn(db.snapshots, 'toArray');
    const taskWhereSpy = vi.spyOn(db.tasks, 'where');

    await useAppStore.getState().settlePastDays();

    // 全表读是首屏 IO 的元凶：tasks 是 1000+ 行，snapshots 会随天数线性增长
    expect(taskAllSpy).not.toHaveBeenCalled();
    expect(snapshotAllSpy).not.toHaveBeenCalled();
    // 走的是 date 索引的范围查询
    expect(taskWhereSpy).toHaveBeenCalled();

    taskAllSpy.mockRestore();
    snapshotAllSpy.mockRestore();
    taskWhereSpy.mockRestore();
  });

  it('结算把过去的日子标记为已结算，并写入快照', async () => {
    const settings = await getSettings();
    expect(settings?.lastSettledDate).toBe(addDays(todayKey(), -1));

    const settledPlans = await db.dailyPlans.filter((plan) => plan.settled).count();
    expect(settledPlans).toBeGreaterThan(0);
    expect(await db.snapshots.count()).toBeGreaterThan(0);
  });

  it('重复结算幂等：窗口为空时一次库都不读', async () => {
    const before = {
      snapshots: await db.snapshots.count(),
      settled: await db.dailyPlans.filter((plan) => plan.settled).count(),
      lastSettledDate: (await getSettings())?.lastSettledDate,
    };

    const whereSpy = vi.spyOn(db.tasks, 'where');
    await useAppStore.getState().settlePastDays();
    expect(whereSpy).not.toHaveBeenCalled();
    whereSpy.mockRestore();

    expect(await db.snapshots.count()).toBe(before.snapshots);
    expect(await db.dailyPlans.filter((plan) => plan.settled).count()).toBe(before.settled);
    expect((await getSettings())?.lastSettledDate).toBe(before.lastSettledDate);
  });

  it('打卡把本次发放的奖励写进 checkIn（15 / 30 天去重的数据来源）', async () => {
    const todayTasks = await db.tasks.where('date').equals(todayKey()).toArray();
    const task = todayTasks.find((item) => !item.isBonus);
    expect(task).toBeDefined();

    await useAppStore
      .getState()
      .checkInMinutes(task?.id ?? '', 30, { encouragementId: 'enc-test', wordIds: ['w-1', 'w-2'] });

    const checkIns = await db.checkIns.toArray();
    expect(checkIns).toHaveLength(1);
    expect(checkIns[0]?.encouragementId).toBe('enc-test');
    expect(checkIns[0]?.wordIds).toEqual(['w-1', 'w-2']);
  });

  it('备份导出 / 清库 / 导入 100% 还原（含奖励字段）', async () => {
    const before = {
      settings: await getSettings(),
      tasks: await db.tasks.count(),
      dailyPlans: await db.dailyPlans.count(),
      checkIns: await db.checkIns.toArray(),
      questions: await db.questions.count(),
      chapters: await db.chapters.count(),
      snapshots: await db.snapshots.count(),
      words: await db.words.count(),
    };

    const payload = await exportAll();
    await clearAllData();
    expect(await db.tasks.count()).toBe(0);
    expect(await db.checkIns.count()).toBe(0);

    await importAll(payload);

    expect(await db.tasks.count()).toBe(before.tasks);
    expect(await db.dailyPlans.count()).toBe(before.dailyPlans);
    expect(await db.questions.count()).toBe(before.questions);
    expect(await db.chapters.count()).toBe(before.chapters);
    expect(await db.snapshots.count()).toBe(before.snapshots);
    expect(await db.words.count()).toBe(before.words);
    expect(await db.checkIns.toArray()).toEqual(before.checkIns);
    expect(await getSettings()).toEqual(before.settings);
  });
});
