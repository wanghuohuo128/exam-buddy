import type { DailyPlan } from '@/types';
import { PROGRESS } from '@/copy/strings';
import { isPlannedIdleDay } from '@/domain/idle-day';
import { eachDate } from '@/lib/date';

/** GitHub 风格打卡热力图（近 N 天，按周分列）。点格子可回看当天。 */

const LEVEL_COLORS = ['#EDE9E4', '#FAE3CE', '#F7CDA4', '#F2B47A', '#EA8F4C'];

/** DECISIONS D9 / D10：结账轻量日与法定节假日的空态底色（与「完全没学」的中性灰区分开） */
const LIGHT_DAY_EMPTY = '#E9F0F4';
const LIGHT_DAY_RING = '#9FB6C4';
const HOLIDAY_EMPTY = '#FBF2DA';
const HOLIDAY_RING = '#D9B45B';
/** 决策 B：计划内自主复习日的空态底色（淡紫），与 light 的灰蓝、holiday 的米黄互不混淆 */
const IDLE_DAY_EMPTY = '#EFEAF5';
const IDLE_DAY_RING = '#A98FD0';
/** DECISIONS D11：抢跑角标 */
const AHEAD_DOT = '#C99A3F';

export interface HeatmapProps {
  from: string;
  to: string;
  plans: DailyPlan[];
  onPick?: (date: string) => void;
}

/**
 * 空态（当天没学）时的底色。
 * 特殊日优先级：结账日 → 法定假日 → **计划内自主复习日** → 默认中性色。
 * 决策 B：idle 判断必须放在 light / holiday **之后**、默认色**之前**，
 * 否则节假日（本身也可能是 idle）会被错误地染成紫色。
 *
 * 导出是为了让 `tests/idle-day.test.ts` 能直接断言分支顺序（纯函数，无副作用）。
 */
export function emptyColor(plan: DailyPlan | undefined): string {
  if (plan?.dayType === 'light') {
    return LIGHT_DAY_EMPTY;
  }
  if (plan?.dayType === 'holiday') {
    return HOLIDAY_EMPTY;
  }
  if (isPlannedIdleDay(plan)) {
    return IDLE_DAY_EMPTY;
  }
  return LEVEL_COLORS[0] as string;
}

/** 特殊日的描边色；普通日无描边（顺序与 `emptyColor` 保持一致） */
function ringColor(plan: DailyPlan | undefined): string | undefined {
  if (plan?.dayType === 'light') {
    return LIGHT_DAY_RING;
  }
  if (plan?.dayType === 'holiday') {
    return HOLIDAY_RING;
  }
  if (isPlannedIdleDay(plan)) {
    return IDLE_DAY_RING;
  }
  return undefined;
}

export function heatLevel(plan: DailyPlan | undefined): number {
  if (!plan || plan.status === 'rest') {
    return 0;
  }
  const planned = plan.totalPlannedMinutes;
  if (planned <= 0) {
    return plan.totalCompletedMinutes > 0 ? 1 : 0;
  }
  const rate = plan.totalCompletedMinutes / planned;
  if (rate >= 1) {
    return 4;
  }
  if (rate >= 0.5) {
    return 3;
  }
  if (rate >= 0.25) {
    return 2;
  }
  if (rate > 0) {
    return 1;
  }
  return 0;
}

export default function Heatmap({ from, to, plans, onPick }: HeatmapProps): JSX.Element {
  const map = new Map(plans.map((plan) => [plan.date, plan]));
  const dates = eachDate(from, to);
  const columns: (string | null)[][] = [];
  let column: (string | null)[] = [];

  // 第一列按周日补齐，保证每列正好一周
  if (dates.length > 0) {
    const first = new Date(`${dates[0] as string}T00:00:00`);
    const lead = first.getDay();
    for (let i = 0; i < lead; i += 1) {
      column.push(null);
    }
  }
  for (const date of dates) {
    column.push(date);
    if (column.length === 7) {
      columns.push(column);
      column = [];
    }
  }
  if (column.length > 0) {
    while (column.length < 7) {
      column.push(null);
    }
    columns.push(column);
  }

  return (
    <div className="card p-3">
      <div className="flex items-center justify-between">
        <h3 className="section-title">{PROGRESS.heatmapTitle}</h3>
        <div className="flex items-center gap-1">
          {LEVEL_COLORS.map((color, index) => (
            <span
              key={color}
              className="h-2.5 w-2.5 rounded-sm"
              style={{ backgroundColor: color }}
              title={PROGRESS.heatmapLegend[index] ?? ''}
            />
          ))}
        </div>
      </div>
      <div className="no-scrollbar mt-3 overflow-x-auto">
        <div className="flex gap-1">
          {columns.map((col, colIndex) => (
            <div key={`col-${colIndex}`} className="flex flex-col gap-1">
              {col.map((date, rowIndex) => {
                if (!date) {
                  return <span key={`empty-${colIndex}-${rowIndex}`} className="h-3.5 w-3.5" />;
                }
                const plan = map.get(date);
                const level = heatLevel(plan);
                const ring = ringColor(plan);
                const ahead = (plan?.aheadMinutes ?? 0) > 0;
                return (
                  <span key={date} className="relative inline-block h-3.5 w-3.5">
                    <button
                      type="button"
                      onClick={() => onPick?.(date)}
                      className="h-3.5 w-3.5 rounded-sm"
                      style={{
                        backgroundColor: level > 0 ? LEVEL_COLORS[level] : emptyColor(plan),
                        boxShadow: ring ? `inset 0 0 0 1px ${ring}` : undefined,
                      }}
                      aria-label={`${date} ${PROGRESS.heatmapLegend[level] ?? ''}${
                        plan?.dayType === 'light'
                          ? ` ${PROGRESS.heatmapLight}`
                          : plan?.dayType === 'holiday'
                            ? ` ${PROGRESS.heatmapHoliday}`
                            : ''
                      }${
                        level === 0 &&
                        plan?.dayType !== 'light' &&
                        plan?.dayType !== 'holiday' &&
                        isPlannedIdleDay(plan)
                          ? ` ${PROGRESS.heatmapIdle}`
                          : ''
                      }${ahead ? ` ${PROGRESS.heatmapAhead}` : ''}`}
                    />
                    {/* DECISIONS D11：抢跑日右上角金色角标 */}
                    {ahead ? (
                      <span
                        className="pointer-events-none absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: AHEAD_DOT }}
                      />
                    ) : null}
                  </span>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="flex items-center gap-1 text-xs text-cocoa-muted">
          <span
            className="h-2.5 w-2.5 rounded-sm"
            style={{ backgroundColor: LIGHT_DAY_EMPTY, boxShadow: `inset 0 0 0 1px ${LIGHT_DAY_RING}` }}
          />
          {PROGRESS.heatmapLight}
        </span>
        <span className="flex items-center gap-1 text-xs text-cocoa-muted">
          <span
            className="h-2.5 w-2.5 rounded-sm"
            style={{ backgroundColor: HOLIDAY_EMPTY, boxShadow: `inset 0 0 0 1px ${HOLIDAY_RING}` }}
          />
          {PROGRESS.heatmapHoliday}
        </span>
        <span className="flex items-center gap-1 text-xs text-cocoa-muted">
          <span
            className="h-2.5 w-2.5 rounded-sm"
            style={{ backgroundColor: IDLE_DAY_EMPTY, boxShadow: `inset 0 0 0 1px ${IDLE_DAY_RING}` }}
          />
          {PROGRESS.heatmapIdle}
        </span>
        <span className="flex items-center gap-1 text-xs text-cocoa-muted">
          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: AHEAD_DOT }} />
          {PROGRESS.heatmapAhead}
        </span>
      </div>
      <p className="muted mt-2">{PROGRESS.heatmapHint}</p>
    </div>
  );
}
