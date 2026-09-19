import { useCallback, useEffect } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { useSettings, useSlots, useSubjectMap, useTasksOfDate } from '@/store/hooks';
import { tickReminders } from '@/lib/reminder';

/**
 * L1 提醒调度（ARCH 1.4 / 5.11）：把已授权但此前**从未真正发出**的通知接起来。
 *
 * - 每分钟 tick 一次：到达「时段开始 − 设置里的提前分钟数」就发一条系统通知；
 *   同一天同一时段只发一次（`lib/reminder.ts` 里按日期记名）。
 * - `visibilitychange → visible`：立刻补 tick 一次（页面在后台时定时器会被节流），
 *   同时刷新「今天」——否则 PWA 常驻后台跨零点后，页面上的日期会停在昨天。
 *
 * 所有失败路径静默降级（未授权 / 不支持 / 用户关掉开关 → 直接不做事），不弹错。
 * 组件不渲染任何东西。
 */
export default function ReminderWatcher(): null {
  const today = useAppStore((state) => state.todayKey);
  const refreshToday = useAppStore((state) => state.refreshToday);
  const settings = useSettings();
  const slots = useSlots();
  const tasks = useTasksOfDate(today);
  const subjectMap = useSubjectMap();

  const tick = useCallback((): void => {
    if (!settings) {
      return;
    }
    tickReminders({
      tasks,
      slots,
      settings,
      subjectNameOf: (task) => subjectMap.get(task.subjectId)?.name ?? '',
      now: new Date(),
      date: today,
    });
  }, [settings, slots, tasks, subjectMap, today]);

  useEffect(() => {
    tick();
    const timer = window.setInterval(tick, 60000);
    return () => window.clearInterval(timer);
  }, [tick]);

  useEffect(() => {
    function onVisibilityChange(): void {
      if (document.visibilityState !== 'visible') {
        return;
      }
      refreshToday();
      tick();
    }
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [refreshToday, tick]);

  return null;
}
