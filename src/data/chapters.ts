import type { ChapterLevel } from '@/types';

/**
 * 122 个章节目录（依据官方教材目录 + PRD 3.3 的知识模块标注）。
 *
 * 注会三科已按《2025 年注册会计师全国统一考试大纲（专业阶段）》逐章核对修订
 * （核对报告见 `docs/SYLLABUS-CHECK-2025.md`）：
 * - 注会·会计：补回缺失的考纲第二十六单元「企业合并」（并置于「合并财务报表」之前），
 *   移除考纲中不存在的「保险合同」；
 * - 注会·财管 / 经济法：已核对无缺失。
 * 只描述章节的静态属性；`estMinutes` 由 seed 用 §10.2 公式生成，
 * `cognitive / memoryHeavy / slotPreference` 由 `resolveSlotPreference()` 计算后固化入库。
 */

export interface ChapterRow {
  subjectId: string;
  index: number;
  title: string;
  importance: 1 | 2 | 3 | 4 | 5;
  level: ChapterLevel;
  module?: string;
  isKeyChapter: boolean;
}

/** [科目, 序号, 标题, 星级, 能力要求, 知识模块] */
type RawRow = [string, number, string, number, ChapterLevel, string?];

const RAW: RawRow[] = [
  /* ── 初级会计实务（10 章） ── */
  ['primary-practice', 1, '会计概述', 2, 'know', '会计基础'],
  ['primary-practice', 2, '会计基础', 4, 'master', '会计基础'],
  ['primary-practice', 3, '流动资产', 5, 'master', '流动资产'],
  ['primary-practice', 4, '非流动资产', 4, 'familiar', '非流动资产'],
  ['primary-practice', 5, '负债', 3, 'familiar', '负债'],
  ['primary-practice', 6, '所有者权益', 3, 'familiar', '所有者权益'],
  ['primary-practice', 7, '收入、费用与利润', 5, 'master', '收入费用利润'],
  ['primary-practice', 8, '财务报告', 4, 'familiar', '财务报告'],
  ['primary-practice', 9, '产品成本核算', 3, 'familiar', '产品成本核算'],
  ['primary-practice', 10, '政府会计基础', 2, 'know', '政府会计'],

  /* ── 经济法基础（8 章） ── */
  ['primary-law', 1, '总论', 3, 'familiar', '法律基础'],
  ['primary-law', 2, '会计法律制度', 3, 'familiar', '会计法律'],
  ['primary-law', 3, '支付结算法律制度', 4, 'familiar', '支付结算'],
  ['primary-law', 4, '货物和劳务税法律制度', 5, 'master', '货物劳务税'],
  ['primary-law', 5, '所得税法律制度', 5, 'master', '所得税'],
  ['primary-law', 6, '财产和行为税法律制度', 3, 'familiar', '财产行为税'],
  ['primary-law', 7, '税收征管法律制度', 3, 'familiar', '税收征管'],
  ['primary-law', 8, '劳动合同与社会保险法律制度', 4, 'master', '劳动合同'],

  /* ── 中级会计实务（25 章） ── */
  ['intermediate-accounting', 1, '存货', 4, 'master', '存货'],
  ['intermediate-accounting', 2, '固定资产', 4, 'master', '固定资产'],
  ['intermediate-accounting', 3, '无形资产', 3, 'familiar', '无形资产'],
  ['intermediate-accounting', 4, '投资性房地产', 3, 'familiar', '投资性房地产'],
  ['intermediate-accounting', 5, '长期股权投资和合营安排', 5, 'master', '长投与合营'],
  ['intermediate-accounting', 6, '资产减值', 3, 'familiar', '资产减值'],
  ['intermediate-accounting', 7, '金融资产和金融负债', 4, 'master', '金融资产'],
  ['intermediate-accounting', 8, '职工薪酬及借款费用', 3, 'familiar', '职工薪酬'],
  ['intermediate-accounting', 9, '股份支付', 2, 'know', '股份支付'],
  ['intermediate-accounting', 10, '或有事项', 2, 'know', '或有事项'],
  ['intermediate-accounting', 11, '收入', 5, 'master', '收入'],
  ['intermediate-accounting', 12, '政府补助', 2, 'know', '政府补助'],
  ['intermediate-accounting', 13, '非货币性资产交换', 2, 'know', '非货币性交换'],
  ['intermediate-accounting', 14, '债务重组', 2, 'know', '债务重组'],
  ['intermediate-accounting', 15, '所得税', 4, 'master', '所得税'],
  ['intermediate-accounting', 16, '外币折算', 2, 'know', '外币折算'],
  ['intermediate-accounting', 17, '租赁', 4, 'master', '租赁'],
  ['intermediate-accounting', 18, '持有待售的非流动资产', 2, 'know', '持有待售'],
  ['intermediate-accounting', 19, '企业合并', 3, 'familiar', '企业合并'],
  ['intermediate-accounting', 20, '财务报告', 4, 'master', '财务报告'],
  ['intermediate-accounting', 21, '合并财务报表', 5, 'master', '合并报表'],
  ['intermediate-accounting', 22, '会计政策、会计估计变更和差错更正', 2, 'know', '政策变更'],
  ['intermediate-accounting', 23, '资产负债表日后事项', 2, 'know', '日后事项'],
  ['intermediate-accounting', 24, '政府会计', 2, 'know', '政府会计'],
  ['intermediate-accounting', 25, '民间非营利组织会计', 2, 'know', '民间非营利'],

  /* ── 中级财务管理（10 章） ── */
  ['intermediate-finance', 1, '总论', 2, 'know', '总论'],
  ['intermediate-finance', 2, '财务管理基础', 4, 'master', '财务管理基础'],
  ['intermediate-finance', 3, '预算管理', 4, 'master', '预算管理'],
  ['intermediate-finance', 4, '筹资管理（上）', 3, 'familiar', '筹资管理'],
  ['intermediate-finance', 5, '筹资管理（下）', 4, 'master', '筹资管理'],
  ['intermediate-finance', 6, '投资管理', 5, 'master', '投资管理'],
  ['intermediate-finance', 7, '营运资金管理', 4, 'master', '营运资金'],
  ['intermediate-finance', 8, '成本管理', 4, 'master', '成本管理'],
  ['intermediate-finance', 9, '收入与分配管理', 3, 'familiar', '收入分配'],
  ['intermediate-finance', 10, '财务分析与评价', 4, 'master', '财务分析'],

  /* ── 中级经济法（7 章） ── */
  ['intermediate-law', 1, '总论', 3, 'familiar', '法律基础'],
  ['intermediate-law', 2, '公司法律制度', 5, 'master', '公司法'],
  ['intermediate-law', 3, '合伙企业法律制度', 3, 'familiar', '合伙企业'],
  ['intermediate-law', 4, '物权法律制度', 4, 'master', '物权'],
  ['intermediate-law', 5, '合同法律制度', 5, 'master', '合同法'],
  ['intermediate-law', 6, '金融法律制度', 4, 'master', '金融法'],
  ['intermediate-law', 7, '财政法律制度', 3, 'familiar', '财政法律'],

  /* ── 注会·会计（30 章） ── */
  ['cpa-accounting', 1, '总论', 3, 'familiar', '会计基本理论'],
  ['cpa-accounting', 2, '存货', 3, 'familiar', '存货'],
  ['cpa-accounting', 3, '固定资产', 3, 'familiar', '固定资产'],
  ['cpa-accounting', 4, '无形资产', 3, 'familiar', '无形资产'],
  ['cpa-accounting', 5, '投资性房地产', 3, 'familiar', '投资性房地产'],
  ['cpa-accounting', 6, '长期股权投资与合营安排', 5, 'master', '长投与合营'],
  ['cpa-accounting', 7, '资产减值', 4, 'master', '资产减值'],
  ['cpa-accounting', 8, '负债', 3, 'familiar', '负债'],
  ['cpa-accounting', 9, '职工薪酬', 3, 'familiar', '职工薪酬'],
  ['cpa-accounting', 10, '股份支付', 3, 'familiar', '股份支付'],
  ['cpa-accounting', 11, '借款费用', 3, 'familiar', '借款费用'],
  ['cpa-accounting', 12, '或有事项', 2, 'know', '或有事项'],
  ['cpa-accounting', 13, '金融工具', 5, 'master', '金融工具'],
  ['cpa-accounting', 14, '租赁', 5, 'master', '租赁'],
  ['cpa-accounting', 15, '所有者权益', 3, 'familiar', '所有者权益'],
  ['cpa-accounting', 16, '收入、费用和利润', 5, 'master', '收入费用利润'],
  ['cpa-accounting', 17, '政府补助', 2, 'know', '政府补助'],
  ['cpa-accounting', 18, '非货币性资产交换', 2, 'know', '非货币性交换'],
  ['cpa-accounting', 19, '债务重组', 3, 'familiar', '债务重组'],
  ['cpa-accounting', 20, '所得税', 5, 'master', '所得税'],
  ['cpa-accounting', 21, '外币折算', 2, 'know', '外币折算'],
  ['cpa-accounting', 22, '财务报告', 4, 'master', '财务报告'],
  // 企业合并：2025 官方考纲第二十六个一级单元，为「合并财务报表」的前置章节
  ['cpa-accounting', 23, '企业合并', 5, 'master', '企业合并'],
  ['cpa-accounting', 24, '合并财务报表', 5, 'master', '合并报表'],
  ['cpa-accounting', 25, '会计政策、会计估计及其变更和差错更正', 3, 'familiar', '政策变更'],
  ['cpa-accounting', 26, '资产负债表日后事项', 2, 'know', '日后事项'],
  ['cpa-accounting', 27, '持有待售的非流动资产、处置组和终止经营', 2, 'know', '持有待售'],
  ['cpa-accounting', 28, '公允价值计量', 2, 'know', '公允价值'],
  ['cpa-accounting', 29, '政府及民间非营利组织会计', 2, 'know', '政府会计'],
  ['cpa-accounting', 30, '每股收益', 2, 'know', '每股收益'],

  /* ── 注会·财务成本管理（20 章） ── */
  ['cpa-finance', 1, '财务管理概述', 2, 'know', '总论'],
  ['cpa-finance', 2, '财务报表分析和财务预测', 4, 'master', '报表分析'],
  ['cpa-finance', 3, '价值评估基础', 4, 'master', '价值评估基础'],
  ['cpa-finance', 4, '资本成本', 5, 'master', '资本成本'],
  ['cpa-finance', 5, '投资项目资本预算', 5, 'master', '资本预算'],
  ['cpa-finance', 6, '债券、股票价值评估', 4, 'master', '价值评估'],
  ['cpa-finance', 7, '期权价值评估', 5, 'master', '期权'],
  ['cpa-finance', 8, '企业价值评估', 5, 'master', '企业价值评估'],
  ['cpa-finance', 9, '资本结构', 4, 'master', '资本结构'],
  ['cpa-finance', 10, '长期筹资', 3, 'familiar', '长期筹资'],
  ['cpa-finance', 11, '股利分配、股票分割与股票回购', 3, 'familiar', '股利分配'],
  ['cpa-finance', 12, '营运资本管理', 4, 'master', '营运资本'],
  ['cpa-finance', 13, '产品成本计算', 4, 'master', '成本会计'],
  ['cpa-finance', 14, '标准成本法', 3, 'familiar', '成本管理'],
  ['cpa-finance', 15, '作业成本法', 3, 'familiar', '成本管理'],
  ['cpa-finance', 16, '本量利分析', 4, 'master', '本量利'],
  ['cpa-finance', 17, '短期经营决策', 4, 'master', '短期决策'],
  ['cpa-finance', 18, '全面预算', 3, 'familiar', '全面预算'],
  ['cpa-finance', 19, '责任会计', 2, 'know', '责任会计'],
  ['cpa-finance', 20, '业绩评价', 2, 'know', '业绩评价'],

  /* ── 注会·经济法（12 章） ── */
  ['cpa-law', 1, '法律基本原理', 2, 'know', '法律基础'],
  ['cpa-law', 2, '基本民事法律制度', 4, 'master', '民事法律'],
  ['cpa-law', 3, '物权法律制度', 5, 'master', '物权'],
  ['cpa-law', 4, '合同法律制度', 5, 'master', '合同法'],
  ['cpa-law', 5, '合伙企业法律制度', 3, 'familiar', '合伙企业'],
  ['cpa-law', 6, '公司法律制度', 5, 'master', '公司法'],
  ['cpa-law', 7, '证券法律制度', 5, 'master', '证券法'],
  ['cpa-law', 8, '企业破产法律制度', 3, 'familiar', '破产法'],
  ['cpa-law', 9, '票据与支付结算法律制度', 4, 'master', '票据法'],
  ['cpa-law', 10, '国有资产法律制度', 2, 'know', '国有资产'],
  ['cpa-law', 11, '反垄断法律制度', 3, 'familiar', '反垄断'],
  ['cpa-law', 12, '涉外经济法律制度', 2, 'know', '涉外经济'],
];

export const CHAPTER_ROWS: ChapterRow[] = RAW.map(
  ([subjectId, index, title, importance, level, module]): ChapterRow => ({
    subjectId,
    index,
    title,
    importance: importance as ChapterRow['importance'],
    level,
    module,
    isKeyChapter: importance >= 4,
  }),
);

export const TOTAL_CHAPTER_COUNT = CHAPTER_ROWS.length;
