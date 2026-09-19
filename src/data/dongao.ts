import type { TeacherId } from '@/types';

/**
 * 东奥课程元数据静态真源（DECISIONS D12 第 2 条 / ARCH D12 §2.1、§10-1、§10-2）。
 *
 * 铁律：
 * - 老师绑定是**硬性**的：`cpa-accounting → 张敬富`、`cpa-finance → 郑晓博`、`cpa-law → 郭守杰`。
 * - 展示名**只**取自 `TEACHER_NAMES`，任何组件不得硬编码老师中文名。
 * - `buildChapters()` 生成 `dongao.teacherId` 时必须走 `CPA_TEACHER_BY_SUBJECT`，不得散落。
 */

/** 老师 id ↔ 中文展示名（唯一真源） */
export const TEACHER_NAMES: Record<TeacherId, string> = {
  'zhang-jingfu': '张敬富',
  'zheng-xiaobo': '郑晓博',
  'guo-shoujie': '郭守杰',
};

/** 注会科目 → 授课老师（硬性绑定） */
export const CPA_TEACHER_BY_SUBJECT: Record<string, TeacherId> = {
  'cpa-accounting': 'zhang-jingfu',
  'cpa-finance': 'zheng-xiaobo',
  'cpa-law': 'guo-shoujie',
};

/** 基础精讲班课程名（默认课程名） */
export const DONGAO_COURSE_NAME = '基础精讲班';

/** 取老师中文名；未知 id 回退为空串（调用方负责空值兜底） */
export function teacherNameOf(teacherId?: TeacherId): string {
  if (!teacherId) {
    return '';
  }
  return TEACHER_NAMES[teacherId] ?? '';
}
