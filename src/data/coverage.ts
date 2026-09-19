import type { CoverageKind, CoverageMapping } from '@/types';
import { CHAPTER_ROWS } from './chapters';
import { chapterIdOf, pad2 } from '@/domain/constants';

/**
 * 初级/中级 → 注会 覆盖映射静态表（DECISIONS D12 第 7/8 条 + 修订 R2/R3）。
 *
 * 生成规则（ARCH D12 §10-12，**强制**）：
 * - `COVERAGE_MAPPINGS` **逐行以 `chapters.ts` 的真实章节行为唯一数据源生成**（`id` 级、一对一，共 60 条）；
 * - **严禁**依据决策文档的散文描述反推章节号；
 * - 每个初级/中级章节（`sourceSubjectId` + `sourceChapterIndex`）**恰好有且仅有 1 条**映射行；
 * - `kind='none'` 的行 `cpaChapterIds` 必为空数组；且 `none` **仅**出现在 `primary-law` 的 ch2/4/5/6/7/8；
 * - `kind='full'|'partial'` 行引用的注会 chapter id 必须**真实存在于 `chapters.ts`**。
 */

/** 参与映射的「被覆盖方」科目 id（顺序 = 展示顺序） */
export const COVERAGE_SOURCE_SUBJECT_IDS = [
  'primary-practice',
  'primary-law',
  'intermediate-accounting',
  'intermediate-finance',
  'intermediate-law',
] as const;

/** 被覆盖方科目 id → 中文名 */
export const COVERAGE_SOURCE_SUBJECT_NAMES: Record<string, string> = {
  'primary-practice': '初级会计实务',
  'primary-law': '初级经济法基础',
  'intermediate-accounting': '中级会计实务',
  'intermediate-finance': '中级财务管理',
  'intermediate-law': '中级经济法',
};

/** 税法相关章节目录（用于补漏清单置顶高亮）——以 `chapters.ts` 的 module 为准 */
export const TAX_MODULES: string[] = ['货物劳务税', '所得税', '财产行为税', '税收征管'];

/** 逐章覆盖规格（以真实章节行逐行填写；`cpa` 为注会章节 id 列表） */
interface CoverageSpec {
  kind: CoverageKind;
  cpa: string[];
  note?: string;
}

const DEPTH_NOTE = '中级该科为注会子集，注会讲得更深、题型更综合';

/** 科内通用提示（差异仅在深度与题型） */
const SPEC: Record<string, Record<number, CoverageSpec>> = {
  /* ── 初级会计实务（10 章） ── */
  'primary-practice': {
    1: {
      kind: 'partial',
      cpa: ['cpa-accounting-ch01'],
      note: '注会会计「总论」侧重准则框架与会计基本理论，范围相近但更抽象',
    },
    2: {
      kind: 'partial',
      cpa: ['cpa-accounting-ch01'],
      note: '会计要素、会计等式在注会会计总论中有对应；借贷记账法等基础内容注会默认已掌握',
    },
    3: {
      kind: 'partial',
      cpa: ['cpa-accounting-ch02'],
      note: '注会会计「存货」只对应存货部分；货币资金、应收款项等分散在注会其他章节',
    },
    4: {
      kind: 'partial',
      cpa: ['cpa-accounting-ch03', 'cpa-accounting-ch04', 'cpa-accounting-ch05'],
      note: '注会会计按固定资产、无形资产、投资性房地产分章展开，深度更高',
    },
    5: { kind: 'full', cpa: ['cpa-accounting-ch08'], note: '同名章节，注会会计「负债」覆盖更全' },
    6: { kind: 'full', cpa: ['cpa-accounting-ch15'], note: '同名章节' },
    7: {
      kind: 'full',
      cpa: ['cpa-accounting-ch16'],
      note: '近同名章节（注会为「收入、费用和利润」），注会按新收入准则讲得更深',
    },
    8: {
      kind: 'full',
      cpa: ['cpa-accounting-ch22'],
      note: '同名章节；合并报表另见注会会计「合并财务报表」',
    },
    9: { kind: 'full', cpa: ['cpa-finance-ch13'], note: '落在注会财管「产品成本计算」而非注会会计' },
    10: {
      kind: 'partial',
      cpa: ['cpa-accounting-ch29'],
      note: '注会会计「政府及民间非营利组织会计」范围更广，含民间非营利组织',
    },
  },

  /* ── 经济法基础（8 章）── 税法/会计法/劳动合同社保是独立缺口 ── */
  'primary-law': {
    1: {
      kind: 'partial',
      cpa: ['cpa-law-ch01', 'cpa-law-ch02'],
      note: '法律基础与法律责任散见于注会经济法「法律基本原理」「基本民事法律制度」',
    },
    2: { kind: 'none', cpa: [], note: '注会经济法不涉及会计法律制度' },
    3: { kind: 'full', cpa: ['cpa-law-ch09'], note: '对应注会经济法「票据与支付结算法律制度」' },
    4: { kind: 'none', cpa: [], note: '注会经济法不含增值税、消费税等货物和劳务税内容' },
    5: { kind: 'none', cpa: [], note: '注会经济法不含企业所得税、个人所得税内容' },
    6: { kind: 'none', cpa: [], note: '注会经济法不含房产税、印花税等财产和行为税内容' },
    7: { kind: 'none', cpa: [], note: '注会经济法不含税收征收管理内容' },
    8: { kind: 'none', cpa: [], note: '注会经济法不含劳动合同与社会保险法内容' },
  },

  /* ── 中级会计实务（25 章）── 全部 partial（差异在深度与题型） ── */
  'intermediate-accounting': {
    1: { kind: 'partial', cpa: ['cpa-accounting-ch02'], note: DEPTH_NOTE },
    2: { kind: 'partial', cpa: ['cpa-accounting-ch03'], note: DEPTH_NOTE },
    3: { kind: 'partial', cpa: ['cpa-accounting-ch04'], note: DEPTH_NOTE },
    4: { kind: 'partial', cpa: ['cpa-accounting-ch05'], note: DEPTH_NOTE },
    5: { kind: 'partial', cpa: ['cpa-accounting-ch06'], note: '注会会计「长期股权投资与合营安排」深度更高' },
    6: { kind: 'partial', cpa: ['cpa-accounting-ch07'], note: DEPTH_NOTE },
    7: { kind: 'partial', cpa: ['cpa-accounting-ch13'], note: '中级「金融资产和金融负债」在注会并入「金融工具」，含衍生工具' },
    8: { kind: 'partial', cpa: ['cpa-accounting-ch09', 'cpa-accounting-ch11'], note: '注会拆为「职工薪酬」「借款费用」两章' },
    9: { kind: 'partial', cpa: ['cpa-accounting-ch10'], note: DEPTH_NOTE },
    10: { kind: 'partial', cpa: ['cpa-accounting-ch12'], note: DEPTH_NOTE },
    11: { kind: 'partial', cpa: ['cpa-accounting-ch16'], note: '中级「收入」在注会并入「收入、费用和利润」' },
    12: { kind: 'partial', cpa: ['cpa-accounting-ch17'], note: DEPTH_NOTE },
    13: { kind: 'partial', cpa: ['cpa-accounting-ch18'], note: DEPTH_NOTE },
    14: { kind: 'partial', cpa: ['cpa-accounting-ch19'], note: DEPTH_NOTE },
    15: { kind: 'partial', cpa: ['cpa-accounting-ch20'], note: DEPTH_NOTE },
    16: { kind: 'partial', cpa: ['cpa-accounting-ch21'], note: DEPTH_NOTE },
    17: { kind: 'partial', cpa: ['cpa-accounting-ch14'], note: DEPTH_NOTE },
    18: { kind: 'partial', cpa: ['cpa-accounting-ch27'], note: DEPTH_NOTE },
    19: { kind: 'partial', cpa: ['cpa-accounting-ch23'], note: '同名章节；注会已按 2025 考纲单独设「企业合并」，其会计处理是「合并财务报表」的前置知识' },
    20: { kind: 'partial', cpa: ['cpa-accounting-ch22'], note: DEPTH_NOTE },
    21: { kind: 'partial', cpa: ['cpa-accounting-ch24'], note: DEPTH_NOTE },
    22: { kind: 'partial', cpa: ['cpa-accounting-ch25'], note: DEPTH_NOTE },
    23: { kind: 'partial', cpa: ['cpa-accounting-ch26'], note: DEPTH_NOTE },
    24: { kind: 'partial', cpa: ['cpa-accounting-ch29'], note: DEPTH_NOTE },
    25: { kind: 'partial', cpa: ['cpa-accounting-ch29'], note: DEPTH_NOTE },
  },

  /* ── 中级财务管理（10 章）── 全部 partial ── */
  'intermediate-finance': {
    1: { kind: 'partial', cpa: ['cpa-finance-ch01'], note: DEPTH_NOTE },
    2: { kind: 'partial', cpa: ['cpa-finance-ch03'], note: '注会财管「价值评估基础」涵盖时间价值与风险报酬' },
    3: { kind: 'partial', cpa: ['cpa-finance-ch18'], note: DEPTH_NOTE },
    4: { kind: 'partial', cpa: ['cpa-finance-ch10'], note: DEPTH_NOTE },
    5: { kind: 'partial', cpa: ['cpa-finance-ch09', 'cpa-finance-ch10'], note: '注会拆为「资本结构」「长期筹资」' },
    6: { kind: 'partial', cpa: ['cpa-finance-ch05', 'cpa-finance-ch06'], note: '注会拆为「投资项目资本预算」「债券、股票价值评估」' },
    7: { kind: 'partial', cpa: ['cpa-finance-ch12'], note: DEPTH_NOTE },
    8: { kind: 'partial', cpa: ['cpa-finance-ch13', 'cpa-finance-ch14', 'cpa-finance-ch15'], note: '注会拆为产品成本计算、标准成本法、作业成本法' },
    9: { kind: 'partial', cpa: ['cpa-finance-ch11'], note: DEPTH_NOTE },
    10: { kind: 'partial', cpa: ['cpa-finance-ch02', 'cpa-finance-ch20'], note: '注会分散在「财务报表分析和财务预测」「业绩评价」' },
  },

  /* ── 中级经济法（7 章）── 全部 partial（**不含税法**，差异仅在深度与题型） ── */
  'intermediate-law': {
    1: { kind: 'partial', cpa: ['cpa-law-ch01', 'cpa-law-ch02'], note: '差异仅在深度与题型' },
    2: { kind: 'partial', cpa: ['cpa-law-ch06'], note: '差异仅在深度与题型' },
    3: { kind: 'partial', cpa: ['cpa-law-ch05'], note: '差异仅在深度与题型' },
    4: { kind: 'partial', cpa: ['cpa-law-ch03'], note: '差异仅在深度与题型' },
    5: { kind: 'partial', cpa: ['cpa-law-ch04'], note: '差异仅在深度与题型' },
    6: { kind: 'partial', cpa: ['cpa-law-ch07', 'cpa-law-ch09'], note: '注会拆为「证券法律制度」「票据与支付结算法律制度」' },
    7: { kind: 'partial', cpa: ['cpa-law-ch10'], note: '差异仅在深度与题型' },
  },
};

/** 真实注会章节 id 集合（用于校验引用有效性） */
const CPA_CHAPTER_IDS = new Set(
  CHAPTER_ROWS.filter((row) => row.subjectId.startsWith('cpa-')).map((row) =>
    chapterIdOf(row.subjectId, row.index),
  ),
);

/**
 * 逐行生成覆盖映射表。
 * 以 `CHAPTER_ROWS` 的真实行驱动：每个初级/中级章节恰好产出 1 条，**无缺、无重**。
 */
function buildCoverageMappings(): CoverageMapping[] {
  const rows = CHAPTER_ROWS.filter((row) =>
    (COVERAGE_SOURCE_SUBJECT_IDS as readonly string[]).includes(row.subjectId),
  );
  return rows.map((row) => {
    const spec = SPEC[row.subjectId]?.[row.index] ?? { kind: 'partial' as CoverageKind, cpa: [] };
    const cpaChapterIds = spec.kind === 'none' ? [] : spec.cpa.filter((id) => CPA_CHAPTER_IDS.has(id));
    return {
      id: `cov-${row.subjectId}-ch${pad2(row.index)}`,
      sourceSubjectId: row.subjectId,
      sourceChapterIndex: row.index,
      kind: spec.kind,
      cpaChapterIds,
      note: spec.note,
    };
  });
}

export const COVERAGE_MAPPINGS: CoverageMapping[] = buildCoverageMappings();
