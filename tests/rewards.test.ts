import { describe, expect, it } from 'vitest';
import { pickEncouragement, pickWords, recentEncouragementIds, recentWordIds } from '@/domain/rewards';
import type { CheckIn, Encouragement, Word } from '@/types';

/**
 * 奖励去重窗口（ARCH 5.10）：鼓励语 15 天不重复、单词 30 天不重复。
 *
 * 这一组测试守的是一个真实回归：checkIn 写入时曾把 `encouragementId` / `wordIds`
 * 硬写成空值，导致窗口永远是空的 —— 所以这里既测窗口边界，也测「窗口输出真的会影响抽取」。
 */

function checkIn(overrides: Partial<CheckIn>): CheckIn {
  return {
    id: 'ci-test',
    date: '2026-09-19',
    slotId: 'weekday-evening-a',
    taskId: 'task-1',
    minutes: 30,
    type: 'normal',
    checkedInAt: '2026-09-19T11:00:00.000Z',
    wordIds: [],
    encouragementId: '',
    ...overrides,
  };
}

const TODAY = '2026-09-19';

describe('recentEncouragementIds：15 天窗口', () => {
  it('窗口内的鼓励语会被排除，窗口外的不会（边界取闭区间）', () => {
    const checkIns = [
      checkIn({ id: 'ci-1', date: '2026-09-19', encouragementId: 'enc-today' }), // 今天 → 排除
      checkIn({ id: 'ci-2', date: '2026-09-05', encouragementId: 'enc-day14' }), // 14 天前 → 排除
      checkIn({ id: 'ci-3', date: '2026-09-04', encouragementId: 'enc-day15' }), // 15 天前 → 仍在窗口内
      checkIn({ id: 'ci-4', date: '2026-09-03', encouragementId: 'enc-day16' }), // 16 天前 → 可以重用
      checkIn({ id: 'ci-5', date: '2026-08-01', encouragementId: 'enc-old' }),
    ];
    expect(recentEncouragementIds(checkIns, TODAY, 15)).toEqual([
      'enc-today',
      'enc-day14',
      'enc-day15',
    ]);
  });

  it('没有发过鼓励语的打卡不参与去重', () => {
    const checkIns = [checkIn({ id: 'ci-1', encouragementId: '' })];
    expect(recentEncouragementIds(checkIns, TODAY, 15)).toEqual([]);
  });
});

describe('recentWordIds：30 天窗口', () => {
  it('跨打卡合并并去重，边界与 15 天窗口同理', () => {
    const checkIns = [
      checkIn({ id: 'ci-1', date: '2026-09-19', wordIds: ['w-1', 'w-2'] }),
      checkIn({ id: 'ci-2', date: '2026-08-25', wordIds: ['w-2', 'w-3'] }), // 25 天前 → 窗口内
      checkIn({ id: 'ci-3', date: '2026-08-19', wordIds: ['w-old'] }), // 31 天前 → 窗口外
    ];
    const ids = recentWordIds(checkIns, TODAY, 30);
    expect(ids.sort()).toEqual(['w-1', 'w-2', 'w-3']);
  });
});

describe('窗口输出真的会改变抽取结果', () => {
  const encouragements: Encouragement[] = [
    { id: 'e-1', text: '今天这一步，算数的。', tone: 'warm' },
    { id: 'e-2', text: '你把该做的做了，这就够了。', tone: 'warm' },
    { id: 'e-3', text: '今天也稳稳往前挪了一格。', tone: 'warm' },
  ];
  const words: Word[] = [
    {
      id: 'w-1',
      word: 'allocate',
      phonetic: '/ˈæləkeɪt/',
      pos: 'v.',
      meaning: '分配',
      exampleEn: 'Allocate time to what matters.',
      exampleCn: '把时间分配到要紧的事上。',
      level: 'CET4',
    },
    {
      id: 'w-2',
      word: 'budget',
      phonetic: '/ˈbʌdʒɪt/',
      pos: 'n.',
      meaning: '预算',
      exampleEn: 'The budget was approved.',
      exampleCn: '预算通过了。',
      level: 'CET4',
    },
  ];

  it('15 天内出现过的鼓励语不会再被抽中', () => {
    const picked = pickEncouragement({
      encouragements,
      recentIds: ['e-1', 'e-2'],
      seed: 'fixed-seed',
    });
    expect(picked?.id).toBe('e-3');
  });

  it('30 天内出现过的单词不会再被抽中', () => {
    const picked = pickWords({ words, recentIds: ['w-1'], count: 1, seed: 'fixed-seed' });
    expect(picked.map((word) => word.id)).toEqual(['w-2']);
  });

  it('一轮用尽（全在窗口内）时自动重置，而不是返回空', () => {
    expect(
      pickEncouragement({ encouragements, recentIds: ['e-1', 'e-2', 'e-3'], seed: 's' })?.id,
    ).toBeDefined();
    expect(pickWords({ words, recentIds: ['w-1', 'w-2'], count: 1, seed: 's' })).toHaveLength(1);
  });
});
