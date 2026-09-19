import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { describe, expect, it } from 'vitest';
import { BASE_SCHEMA, DB_NAME, DB_VERSION, db } from '@/db/db';

/**
 * schema 迁移 v1 → v2。
 *
 * v2 只做一件事：删掉 `words` / `encouragements` 上那个再没有人查询的 `lastShownAt` 索引。
 * 迁移类改动最容易出的事故是「顺手把数据弄丢」，所以这里用 `BASE_SCHEMA` 造一个**真实的
 * v1 老库**（跟老版本 App 打开时一模一样），再让当前 `db` 去打开它，确认：
 *   ① 老数据一条不少；
 *   ② 索引确实被去掉了；
 *   ③ 版本号确实推进到 v2。
 */
describe('schema 迁移 v1 → v2', () => {
  it('老库数据一条不丢，lastShownAt 索引被移除', async () => {
    const legacy = new Dexie(DB_NAME);
    legacy.version(1).stores(BASE_SCHEMA);
    await legacy.open();
    await legacy.table('words').bulkPut([
      {
        id: 'w-legacy-1',
        word: 'allocate',
        phonetic: '/ˈæləkeɪt/',
        pos: 'v.',
        meaning: '分配',
        exampleEn: 'Allocate time to what matters.',
        exampleCn: '把时间分配到要紧的事上。',
        level: 'CET4',
        lastShownAt: '2026-09-01T00:00:00.000Z',
      },
      {
        id: 'w-legacy-2',
        word: 'budget',
        phonetic: '/ˈbʌdʒɪt/',
        pos: 'n.',
        meaning: '预算',
        exampleEn: 'The budget was approved.',
        exampleCn: '预算通过了。',
        level: 'CET4',
      },
    ]);
    await legacy.table('settings').put({ id: 'singleton', userName: '老用户' });
    legacy.close();

    await db.open();

    expect(db.verno).toBe(DB_VERSION);
    expect(await db.words.count()).toBe(2);
    expect((await db.words.get('w-legacy-1'))?.word).toBe('allocate');
    expect((await db.settings.get('singleton'))?.userName).toBe('老用户');

    const indexNamesOf = (table: 'words' | 'encouragements'): string[] =>
      db[table].schema.indexes.map((index) => index.name);
    expect(indexNamesOf('words')).not.toContain('lastShownAt');
    expect(indexNamesOf('words')).toContain('level');
    expect(indexNamesOf('encouragements')).not.toContain('lastShownAt');
    expect(indexNamesOf('encouragements')).toContain('tone');

    db.close();
  });
});
