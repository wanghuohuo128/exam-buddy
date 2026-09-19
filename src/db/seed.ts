import type { Chapter, ChapterLevel, ExceptionDay, Settings } from '@/types';
import { chapterIdOf, computeChapterMinutes, DEFAULT_NOTIFICATION_LEAD_MINUTES, DEFAULT_QUIZ_COUNT_PER_CHAPTER, DEFAULT_WORD_COUNT_PER_CHECK_IN, resolveCognitive, resolveMemoryHeavy, resolveSlotPreference } from '@/domain/constants';
import { CHAPTER_ROWS } from '@/data/chapters';
import { CPA_TEACHER_BY_SUBJECT, DONGAO_COURSE_NAME } from '@/data/dongao';
import {
  COURSE_STAGES,
  DEFAULT_TIME_SLOTS,
  EXAMS,
  INTENSITY_PRESETS,
  MILESTONES,
  PLAN_RANGE,
  SUBJECTS,
  buildDefaultExceptions,
} from '@/data/config';
import { CLOSING_DAY_MINUTES } from '@/data/calendar';
import { ENCOURAGEMENTS } from '@/data/encouragements';
import { WORDS } from '@/data/words';
import { db, getMeta, setMeta } from './db';

/**
 * 首次启动的种子写入（ARCH 10 / T03）。
 * 幂等：以 appMeta 里的 seedVersion 为闸，重复调用不会重复写库。
 */

export const SEED_VERSION = '2026.09.v3';
const SEED_META_KEY = 'seedVersion';

/** 由静态目录行生成完整 Chapter 实体（补齐学时、时段偏好与东奥元数据） */
export function buildChapters(): Chapter[] {
  const bySubject = new Map<string, typeof CHAPTER_ROWS>();
  for (const row of CHAPTER_ROWS) {
    const list = bySubject.get(row.subjectId);
    if (list) {
      list.push(row);
    } else {
      bySubject.set(row.subjectId, [row]);
    }
  }

  const chapters: Chapter[] = [];
  for (const subject of SUBJECTS) {
    const rows = bySubject.get(subject.id) ?? [];
    if (rows.length === 0) {
      continue;
    }
    const minutes = computeChapterMinutes(
      {
        id: subject.id,
        examId: subject.examId,
        plannedHours: subject.plannedHours,
        netHours: subject.netHours,
        chapterCount: subject.chapterCount,
      },
      rows.map((row) => ({ index: row.index, importance: row.importance })),
      0.55,
    );
    const teacherId = CPA_TEACHER_BY_SUBJECT[subject.id];
    for (const row of rows) {
      const id = chapterIdOf(row.subjectId, row.index);
      const traits = {
        id,
        subjectId: row.subjectId,
        title: row.title,
        importance: row.importance,
        module: row.module,
      };
      chapters.push({
        id,
        subjectId: row.subjectId,
        index: row.index,
        title: row.title,
        importance: row.importance as Chapter['importance'],
        level: row.level as ChapterLevel,
        estMinutes: minutes.get(row.index) ?? 60,
        module: row.module,
        isKeyChapter: row.isKeyChapter,
        cognitive: resolveCognitive(traits),
        memoryHeavy: resolveMemoryHeavy(traits),
        slotPreference: resolveSlotPreference(traits),
        /* DECISIONS D12 第 2 条：每章标注东奥课程信息（老师走硬性绑定表；初级/中级无绑定） */
        dongao: teacherId
          ? {
              teacherId,
              courseName: DONGAO_COURSE_NAME,
              positionNo: row.index,
              positionTotal: subject.chapterCount,
            }
          : undefined,
      });
    }
  }
  return chapters;
}

/**
 * 生成默认设置。
 * DECISIONS D8：默认档位为 **排完档（complete，工作日 180 / 周末 270）** ——
 * 实测供给 1111.0h vs 需求 954.4h，覆盖率 1.164，全部内容可排完。
 */
export function buildDefaultSettings(startDate: string, nowIso: string): Settings {
  const preset = INTENSITY_PRESETS.complete;
  return {
    id: 'singleton',
    userName: '',
    intensity: 'complete',
    dailyBudgetMinutes: {
      weekday: preset.weekdayBudget,
      weekend: preset.weekendBudget,
    },
    crashLeaveConfirmed: false,
    quizCountPerChapter: DEFAULT_QUIZ_COUNT_PER_CHAPTER,
    deferWindowDays: 7,
    deferMaxMinutesPerDay: 45,
    deferMaxRatioPerDay: 0.3,
    reviewIntervals: [1, 3, 7],
    wrongToMasterCount: 2,
    /* PRD：默认关闭 —— 「我们只在你说要的时候才请求授权」，授权后由设置页开关控制 */
    notificationEnabled: false,
    notificationLeadMinutes: DEFAULT_NOTIFICATION_LEAD_MINUTES,
    wordCountPerCheckIn: DEFAULT_WORD_COUNT_PER_CHECK_IN,
    lunchSlotEnabled: false,
    commuteSlotEnabled: false,
    // DECISIONS D9：结账日（月末最后 1 天 + 每月 1/2/3 号）默认启用，每日留 1 小时轻量
    closingDayEnabled: true,
    closingDayMinutes: CLOSING_DAY_MINUTES,
    // DECISIONS D10：默认所有法定假日都是「黄金复习期」（用满容量），未被列入的即非轻量
    lightHolidayIds: [],
    lightHolidayMinutes: 90,
    // DECISIONS D11：抢跑后自动重排剩余计划
    rescheduleOnAhead: true,
    // DECISIONS D12：筑基期严格串行（默认开启）+ 首学完成标记
    foundationSerialEnabled: true,
    foundationFirstPassDone: false,
    consecutiveDebtDays: 0,
    planVersion: 0,
    onboardingDone: false,
    iosGuideShown: false,
    planStartDate: startDate,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * 老数据迁移（DECISIONS D8 第 2 条）。
 *
 * 上一版默认档是「稳健档 100/150」（覆盖率仅 0.712，必须自动裁剪）。
 * 若不做迁移，老用户会永远停在「注会财管被砍掉 60%」的状态。
 * 这里只在用户**从未手动改过档位**（仍是 steady 且预算仍是 100/150）时升级为排完档，
 * 已经手动调过强度的用户一律不动。
 */
export function migrateSettings(raw: Settings): { settings: Settings; migrated: boolean } {
  const preset = INTENSITY_PRESETS.complete;
  const untouched =
    raw.intensity === 'steady' &&
    raw.dailyBudgetMinutes.weekday === INTENSITY_PRESETS.steady.weekdayBudget &&
    raw.dailyBudgetMinutes.weekend === INTENSITY_PRESETS.steady.weekendBudget;
  if (!untouched) {
    return { settings: raw, migrated: false };
  }
  return {
    settings: {
      ...raw,
      intensity: 'complete',
      dailyBudgetMinutes: { weekday: preset.weekdayBudget, weekend: preset.weekendBudget },
      updatedAt: new Date().toISOString(),
    },
    migrated: true,
  };
}

export interface SeedResult {
  seeded: boolean;
  chapters: number;
  questions: number;
  words: number;
  encouragements: number;
}

/**
 * D12 主线路设置迁移（DECISIONS D12 §5.3）。
 *
 * 只**补默认新字段**（`foundationSerialEnabled` / `foundationFirstPassDone`），
 * 绝不冲掉用户已自定义的字段（沿用 `exceptionsForSettings` 的同一原则）。
 * 返回 `migrated` = 是否真的补过值。
 */
export function buildMainlineSettings(raw: Settings): { settings: Settings; migrated: boolean } {
  let migrated = false;
  const next: Settings = { ...raw };
  if (next.foundationSerialEnabled === undefined) {
    next.foundationSerialEnabled = true;
    migrated = true;
  }
  if (next.foundationFirstPassDone === undefined) {
    next.foundationFirstPassDone = false;
    migrated = true;
  }
  if (migrated) {
    next.updatedAt = new Date().toISOString();
  }
  return { settings: next, migrated };
}

/** 幂等种子写入；已种过则直接返回已存在的数据量 */
export async function ensureSeeded(startDate: string): Promise<SeedResult> {
  const version = await getMeta(SEED_META_KEY);
  if (version === SEED_VERSION) {
    return {
      seeded: false,
      chapters: await db.chapters.count(),
      questions: await db.questions.count(),
      words: await db.words.count(),
      encouragements: await db.encouragements.count(),
    };
  }

  const nowIso = new Date().toISOString();
  const chapters = buildChapters();
  /* 题库是本项目最大的静态数据（400+ 题 / 122 章）。用动态 import 让它在**真正写库时**
   * 才下载，首屏主 chunk 因此不必背着它（见 ARCH 9.4 首屏预算）。
   * 必须在 `db.transaction()` 开始前 await 完 —— Dexie 事务里不能夹非 Dexie 的 await。 */
  const { ALL_QUESTIONS } = await import('@/data/questions');
  const existing = await db.settings.get('singleton');
  const settings = existing ?? buildDefaultSettings(startDate, nowIso);
  // 已有用户走升级路径时，用他**当前的设置**重建日历（而不是默认设置），
  // 否则会把用户自定义的结账日开关 / 假期轻量开关冲回默认值。
  const exceptions = exceptionsForSettings(settings, settings.planStartDate || startDate);

  await db.transaction(
    'rw',
    [
      db.settings,
      db.exams,
      db.subjects,
      db.chapters,
      db.stages,
      db.slots,
      db.milestones,
      db.exceptions,
      db.questions,
      db.words,
      db.encouragements,
      db.appMeta,
    ],
    async () => {
      if (!(await db.settings.get('singleton'))) {
        await db.settings.put(settings);
      }
      await db.exams.bulkPut(EXAMS);
      await db.subjects.bulkPut(SUBJECTS);
      await db.chapters.bulkPut(chapters);
      await db.stages.bulkPut(COURSE_STAGES);
      await db.slots.bulkPut(DEFAULT_TIME_SLOTS);
      await db.milestones.bulkPut(MILESTONES);
      await db.exceptions.bulkPut(exceptions);
      await db.questions.bulkPut(ALL_QUESTIONS);
      await db.words.bulkPut(WORDS);
      await db.encouragements.bulkPut(ENCOURAGEMENTS);
      await setMeta(SEED_META_KEY, SEED_VERSION);
    },
  );

  return {
    seeded: true,
    chapters: chapters.length,
    questions: ALL_QUESTIONS.length,
    words: WORDS.length,
    encouragements: ENCOURAGEMENTS.length,
  };
}

/**
 * 由当前设置推导例外日（结账日 / 法定假日 / P4 特区）。
 * 任何会影响日历的设置变更（结账日开关、假日轻量开关、P4 请假确认）都应调用本函数重建。
 */
export function exceptionsForSettings(settings: Settings, startDate: string): ExceptionDay[] {
  return buildDefaultExceptions(settings.crashLeaveConfirmed, {
    from: startDate,
    to: PLAN_RANGE.to,
    closingDayEnabled: settings.closingDayEnabled,
    closingDayMinutes: settings.closingDayMinutes,
    lightHolidayIds: settings.lightHolidayIds,
    lightHolidayMinutes: settings.lightHolidayMinutes,
  });
}

/** 重建例外日（P4 请假确认、结账日开关、假日轻量开关变化后调用） */
export async function reseedExceptionsFor(settings: Settings, startDate: string): Promise<number> {
  const exceptions = exceptionsForSettings(settings, startDate);
  await db.transaction('rw', db.exceptions, async () => {
    await db.exceptions.clear();
    await db.exceptions.bulkPut(exceptions);
  });
  return exceptions.length;
}
