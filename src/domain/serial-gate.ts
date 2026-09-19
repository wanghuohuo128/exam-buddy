import type { SequenceItem, SerialGateState } from '@/types';
import { SERIAL_STAGE_IDS, SERIAL_SUBJECT_ORDER } from './constants';

/**
 * 筑基期串行门控（DECISIONS D12 第 3/4 条 / ARCH D12 §3）。
 *
 * 语义：串行顺序固定 `会计 → 财务成本管理 → 经济法`；**前一科的（preview + basic）全部章节排完之前，
 * 不得排入下一科的任何新章节**（含跨日、跨时段）。
 *
 * 全为纯函数，可进 node 单测。
 */

/** 初始化门控状态；`order` 缺省为三科硬性顺序 */
export function initSerialGate(
  order: string[] = [...SERIAL_SUBJECT_ORDER],
  enabled = true,
): SerialGateState {
  return {
    enabled,
    order: [...order],
    activeSubjectId: order[0] ?? '',
    completedSubjectIds: [],
  };
}

/** 某科「串行回合剩余分钟」= 该科在 `SERIAL_STAGE_IDS` 阶段、`remaining > 0` 的项合计 */
export function serialSubjectRemaining(subjectId: string, items: SequenceItem[]): number {
  let total = 0;
  for (const item of items) {
    if (item.subjectId !== subjectId || item.remaining <= 0) {
      continue;
    }
    if (!SERIAL_STAGE_IDS.includes(item.stageId)) {
      continue;
    }
    total += item.remaining;
  }
  return total;
}

/**
 * 门控判定：某科目是否被门控拦下（true = 不允许排新章节）。
 * `enabled=false` 时完全不干预（P2/P3/P4 正常多科并行）。
 */
export function isSerialBlocked(state: SerialGateState, subjectId: string): boolean {
  if (!state.enabled) {
    return false;
  }
  return subjectId !== state.activeSubjectId;
}

/**
 * 每日推进：若当前活跃科目的（preview + basic）序列项**全部 `remaining ≤ 0`**，
 * 则把它推入 `completedSubjectIds` 并推进 `activeSubjectId` 到下一科（可连续推进多科）。
 *
 * 空转保护（ARCH D12 §3.3）：判定**只看 `remaining`**，不看单日产出 ——
 * 某天因时段不兼容排不满时，`remaining` 会结转到后续日期，**不得**误判该科已完成。
 */
export function advanceSerialGate(state: SerialGateState, items: SequenceItem[]): SerialGateState {
  if (!state.enabled) {
    return state;
  }
  const completed = new Set(state.completedSubjectIds);
  let active = state.activeSubjectId;

  let guard = 0;
  while (guard <= state.order.length) {
    guard += 1;
    if (!active) {
      break;
    }
    const remaining = serialSubjectRemaining(active, items);
    if (remaining > 0) {
      break; // 当前活跃科目仍有内容 → 不推进
    }
    completed.add(active);
    const next = state.order.find((id) => !completed.has(id));
    if (!next) {
      break; // 全部科目完成
    }
    active = next;
  }

  return { ...state, activeSubjectId: active, completedSubjectIds: [...completed] };
}
