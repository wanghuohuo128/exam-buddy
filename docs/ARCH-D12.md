# 会计上岸搭子 · v3 增量架构设计（DECISIONS D12）

| 项目信息 | 内容 |
|---|---|
| 文档版本 | v3.2（D12 增量 + r2 修订；非全量重写） |
| 撰写人 | 高见远（架构师） |
| 撰写日期 | 2026-09-19 |
| 上游输入 | `docs/DECISIONS.md` **D12**（最高优先级）、`logs/d13-analysis.log`（实测学时）、v2 现有源码 |
| 下游读者 | 寇豆码（工程师）、严过关（QA） |
| 目标形态 | 沿用现有栈，**不引入任何新依赖** |
| 与既有文档关系 | 本文件只描述 **D12 增量**；未覆盖处一律沿用 `docs/ARCHITECTURE.md` 与 `PRD.md`。冲突时以 `DECISIONS.md` 为准。 |

> **一句话结论**：本轮把「八科并行」改为「**注会三科单主线（筑基期严格串行、只排前导班+基础班）+ 初级/中级覆盖映射提示**」。
> 技术核心从一个「排得完」的编排器，变成一个「**串行推进器 + 覆盖映射解释器**」——
> 计划的正确性不再只取决于「每天排了多少」，而取决于「**当前活跃科目是谁**」以及
> 「**注会课程到底替用户覆盖了初级/中级的哪些考点、漏了哪些**」。

> **硬性声明**：本文件是设计文档，**不含任何 `src/` 代码改动**；实现由工程师按第 7 节任务列表执行。

---

## 一、实现方案概述

### 1.1 本轮的技术难点

| # | 难点 | 为什么难 | 本设计的应对 |
|---|---|---|---|
| 1 | **串行门控必须落在领域层** | `slot-filler.fillDay()` 的贪心填充天然会「哪个科目有额度就吐哪个科目」。只做 UI 排序 = 无效（D12 第 3 条明示）。 | 在 `scan()` 的候选过滤链里插入**串行门控过滤器**（`serial-gate.ts`），并用 `plan-generator` 维护「当前活跃科目」状态。 |
| 2 | **P1 边界由串行进度推导（不设死线）** | `PHASES` 的 `to` 是序列项窗口（`earliestDate/latestDate`）的真源；但串行何时走完，取决于**排期过程本身**——鸡生蛋。 | **两遍生成（probe → final）**：第一遍用「敞开的 P1 窗口」跑一次只含主线内容的探测排期，取回真实串行完成日；第二遍据此重建 `PHASES` 并正式生成。纯函数、可复现、幂等。 |
| 3 | **串行期单日单科上限要放宽** | 现有 `SUBJECT_MAX_MINUTES = 120`。若串行期仍受此限，三科**前导班 + 基础班** 416.7h 需 ≈ **29.7 周**（416.7h ÷ 120min ÷ 7d），远超实测的 **17.9 周**。 | 串行期对**当前活跃科目**放开 `SUBJECT_MAX_MINUTES`（配额 = 当日 fill），其余科目仍被门控拒绝。这是「17.9 周」数字成立的前提。 |
| 4 | **初级/中级从排课摘除，但仍需在 P4 出现** | 不能简单 `enabled=false`：P4 特区仍要排中级三科的冲刺复习。 | 需求/排课以 **PHASES 引用**为准（`isScheduledSubject`），而非粗暴禁用。初级科目不再出现在任何阶段 → 需求从 954.4h 收敛到 694.4h。 |
| 5 | **老库迁移：不崩、不丢打卡** | 已上线 v2，本地库有 8 科 `tasks` / `dailyPlans` / `checkIns` / `wrong_questions`。 | 采用与 D11「重排」相同的**「保留过去、只重建未来」**语义：`date < today` 的 `tasks`/`dailyPlans`/`checkIns`/`snapshots` 一律原样保留；新字段用 `SEED_VERSION` 升级触发重种。 |
| 6 | **覆盖映射要可追溯** | D12 第 7 条④：每条映射必须注明依据的注会 chapter id。 | 映射是**静态领域数据**（非 DB 表），`CoverageMapping.cpaChapterIds` 直接承载依据；查询为纯函数，可单测。 |

### 1.2 技术选型

**不引入任何新依赖。** 沿用现有栈：

| 维度 | 沿用 | 说明 |
|---|---|---|
| 构建/框架/语言 | Vite + React 18 + TypeScript(strict) | 不变 |
| 状态 | Zustand（仅会话态）+ Dexie/`useLiveQuery`（数据态） | 不变 |
| 样式 | Tailwind 3 | 不变 |
| 测试 | Vitest（`environment: 'node'`） | 新增用例沿用纯函数单测风格 |
| 新增「库」 | **无** | 覆盖映射、串行门控、阶段推导全部**自研纯函数**，无第三方必要 |

> 反例说明：串行门控看似可用「图/调度库」（如 dagre、munkres）表达，但本问题是**一维严格串行 + 单日多时段贪心**，自研 ~120 行可读性远高于引入一个通用调度依赖，且能进 node 单测。**拒绝引入新依赖。**

### 1.3 架构分层（增量落点）

```mermaid
graph TB
    subgraph P["表现层（改动：Home 打卡卡片 / TaskCard）"]
        H["pages/Home.tsx"]
        TC["components/TaskCard.tsx"]
        C1["components/TodayChapterCard.tsx（新）"]
        C2["components/CoverageNoticeCard.tsx（新）"]
    end
    subgraph S["会话/数据（改动：bootstrap 迁移）"]
        ST["store/useAppStore.ts"]
    end
    subgraph D["领域层 纯函数（本轮重心）"]
        PG["plan-generator.ts（两遍生成 + 串行状态）"]
        SG["serial-gate.ts（新：串行门控）"]
        PH["phases.ts（新：阶段推导）"]
        SF["slot-filler.ts（改：scan 门控 + 单科上限放宽）"]
        CAP["capacity.ts（改：需求按阶段收敛）"]
        COV["coverage.ts（新：覆盖查询）"]
    end
    subgraph DATA["静态数据真源"]
        CFG["data/config.ts（改：老师绑定 / PHASES 模板）"]
        DGO["data/dongao.ts（新：老师常量）"]
        COVD["data/coverage.ts（新：覆盖映射表）"]
        CH["data/chapters.ts"]
    end
    subgraph INF["基础设施"]
        SEED["db/seed.ts（改：东奥元数据 + SEED_VERSION + 迁移）"]
    end
    H --> C1 & C2 & TC
    C1 --> COV
    C2 --> COV
    PG --> SG & PH & SF & CAP
    SG --> CFG
    PG --> SEED
    COV --> COVD
    SEED --> DGO
    ST --> SEED
```

**铁律不变**：`src/domain/**` 保持纯函数（无 React / 无 Dexie / 无 IO）；文案全部来自 `src/copy/strings.ts`。

---

## 二、数据模型变更（`src/types.ts`）

### 2.1 新增：东奥课程元数据

```ts
/* ==================== 东奥课程元数据（DECISIONS D12 第 2 条） ==================== */

/** 授课老师 id（硬性绑定，命名规范见 §10） */
export type TeacherId = 'zhang-jingfu' | 'zheng-xiaobo' | 'guo-shoujie';

/** 章级东奥课程信息；`Chapter.dongao` 承载 */
export interface DongaoCourseMeta {
  teacherId: TeacherId;
  /** 课程名，如「基础精讲班」「零基础前导班」 */
  courseName: string;
  /** 该章在课程中的位置：第 no 章 / 共 total 章（"该章在课程中的位置"） */
  positionNo: number;
  positionTotal: number;
  /** 该章对应的讲次区间（可选；章级建模下的近似，用于卡片展示） */
  lectureFrom?: number;
  lectureTo?: number;
}
```

- `Chapter` 增加可选字段：`dongao?: DongaoCourseMeta`。（可选 = 兼容老库未重种时的 `undefined`，UI 需空值兜底。）
- `Subject` 增加可选字段：`teacherId?: TeacherId`（仅三科注会赋值；初级/中级为空）。

**老师绑定（硬性，写死在 `config.ts`）**：`cpa-accounting → zhang-jingfu`、`cpa-finance → zheng-xiaobo`、`cpa-law → guo-shoujie`。

### 2.2 新增：覆盖映射

```ts
/* ==================== 初级/中级 → 注会 覆盖映射（DECISIONS D12 第 7/8 条） ==================== */

/** 覆盖程度：full=完整覆盖 / partial=部分覆盖（深度或题型有差） / none=注会未覆盖 */
export type CoverageKind = 'full' | 'partial' | 'none';

export interface CoverageMapping {
  /** 规范：`cov-${sourceSubjectId}-ch${pad2(index)}`（见 §10） */
  id: string;
  /** 被覆盖方（初级/中级科目）：primary-practice | primary-law | intermediate-accounting | intermediate-finance | intermediate-law */
  sourceSubjectId: string;
  sourceChapterIndex: number;
  kind: CoverageKind;
  /** 覆盖它的注会章节 id 列表（可多对多）；kind='none' 时为空数组 */
  cpaChapterIds: string[];
  /** 面向用户的依据说明（可选） */
  note?: string;
}

/** 查询结果的规范化行（纯函数输出，UI 直接渲染） */
export interface CoverageRow {
  sourceSubjectId: string;
  sourceSubjectName: string;
  sourceChapterIndex: number;
  sourceChapterTitle: string;
  kind: CoverageKind;
  covered: boolean;              // kind !== 'none'
  cpaChapterIds: string[];       // 可追溯依据
  cpaChapterTitles: string[];
  note?: string;
}

/** 打卡卡片「注会覆盖了哪些」的聚合摘要 */
export interface CoverageSummary {
  /** 覆盖到的初级/中级考点数 */
  coveredCount: number;
  /** 注会未覆盖的考点数 */
  gapCount: number;
  /** 逐科统计 */
  bySubject: Record<string, { covered: number; gap: number }>;
  /** 未覆盖清单（突出展示，尤其税法） */
  gaps: CoverageRow[];
}
```

### 2.3 新增：串行门控状态

```ts
/* ==================== 筑基期串行门控（DECISIONS D12 第 3/4 条） ==================== */
export interface SerialGateState {
  /** 门控是否生效（仅在 P1 窗口 / 开关开启时 true） */
  enabled: boolean;
  /** 串行顺序，固定 ['cpa-accounting','cpa-finance','cpa-law'] */
  order: string[];
  /** 当前活跃科目 id（唯一允许排入新章节的科目） */
  activeSubjectId: string;
  /** 已全部章节排完的科目 */
  completedSubjectIds: string[];
}
```

### 2.4 修改：`PhaseDef`（承载派生边界 + 串行标记）

```ts
export interface PhaseDef {
  id: 'P1' | 'P2' | 'P3' | 'P4';
  name: string;
  from: string;
  to: string;
  /** 边界来源：P1 = 'derivedFromSerial'；其余 = 'fixed'（由 P1 派生后仍标注为派生） */
  toRule?: 'fixed' | 'derivedFromSerial';
  note: string;
  subjects: PhaseSubject[];
  /** P1：严格串行门控 */
  serial?: boolean;
  /** P4 特区：只出 MOCK / REVIEW / QUIZ */
  crash?: boolean;
}
```

### 2.5 类图

```mermaid
classDiagram
    class Subject {
        +string id
        +ExamLevel examId
        +string name
        +number netHours
        +boolean enabled
        +number order
        +TeacherId teacherId
    }
    class Chapter {
        +string id
        +string subjectId
        +number index
        +string title
        +number estMinutes
        +boolean memoryHeavy
        +DongaoCourseMeta dongao
    }
    class DongaoCourseMeta {
        +TeacherId teacherId
        +string courseName
        +number positionNo
        +number positionTotal
        +number lectureFrom
        +number lectureTo
    }
    class CoverageMapping {
        +string id
        +string sourceSubjectId
        +number sourceChapterIndex
        +CoverageKind kind
        +string[] cpaChapterIds
        +string note
    }
    class CoverageRow {
        +string sourceSubjectId
        +number sourceChapterIndex
        +CoverageKind kind
        +boolean covered
        +string[] cpaChapterIds
    }
    class SerialGateState {
        +boolean enabled
        +string[] order
        +string activeSubjectId
        +string[] completedSubjectIds
    }
    class PhaseDef {
        +string id
        +string from
        +string to
        +boolean serial
        +boolean crash
        +PhaseSubject[] subjects
    }
    class PhaseResolver {
        +resolvePhases(input) PhaseDef[]
        +deriveSerialEndDate(input) DateKey
    }
    class CoverageQuery {
        +queryCoverage(subjectId, mappings, chapters) CoverageRow[]
        +queryUncovered(subjectIds, mappings, chapters) CoverageRow[]
        +queryCoveredByCpaChapter(cpaChapterId, mappings, chapters) CoverageRow[]
        +summarizeCoverage(subjectIds, mappings, chapters) CoverageSummary
    }
    class SerialGate {
        +initSerialGate(order) SerialGateState
        +advanceSerialGate(state, items) SerialGateState
        +isSerialBlocked(state, subjectId) boolean
    }
    Subject "1" --> "0..1" DongaoCourseMeta : teacherId 绑定
    Chapter "1" --> "0..1" DongaoCourseMeta : dongao
    Chapter "*" --> "1" Subject : subjectId
    CoverageMapping "*" --> "1" Chapter : cpaChapterIds(依据)
    CoverageQuery ..> CoverageMapping : 查询
    CoverageQuery ..> Chapter : 取标题
    PhaseResolver ..> PhaseDef : 产出
    SerialGate ..> SerialGateState : 维护
    SerialGateState --> PhaseDef : 由 serial 阶段驱动
```

---

## 三、筑基期串行门控设计（本轮最核心）

### 3.1 语义（严格照 D12 第 3/4 条）

- 串行顺序固定：`cpa-accounting → cpa-finance → cpa-law`。
- **前一科的全部章节排完之前，不得排入下一科的任何新章节**（含跨日、跨时段）。
- 实现**必须落在领域层**：即 `fillDay()` 的候选筛选必须能拒绝「非活跃科目」的序列项。
- **P1 之后（`date > p1.to`）自动切换为穿插**：同一自然日可同时排多科（如 1 小时会计 + 1 小时财管）。**开关就是阶段边界本身**（`serialGate.enabled = (phase === 'P1')`），无需额外 UI 开关；如后续想给用户手动关闭，再加 `settings.foundationSerialEnabled`（见 §11 待明确）。

### 3.2 门控插在哪一步

| 位置 | 文件 / 函数 | 动作 |
|---|---|---|
| **① 状态维护** | `plan-generator.generatePlan()` 的逐日循环内 | 每进入新的一天，先调用 `advanceSerialGate(state, items)`：若当前活跃科目的**全部序列项 `remaining ≤ 0`**，则把它推入 `completedSubjectIds` 并推进 `activeSubjectId` 到下一科。 |
| **② 门控生效判定** | `plan-generator` → `fillDay(input)` | 通过 `FillDayInput.serialGate?: SerialGateState` 传入。`enabled=false` 时完全不干预（P2/P3/P4 正常多科并行）。 |
| **③ 候选拦截** | `slot-filler.scan()` 的过滤链 | 新增一条**最高优先级**过滤：`if (gate?.enabled && item.subjectId !== gate.activeSubjectId) continue;`（排除非活跃科目的**新内容**；错题重练/单词卡等兜底任务不受门控——它们由 `pushTask` 直造，不走 `scan`）。 |
| **④ 单科上限放宽** | `slot-filler.fillDay()` 的 `hardBudgetOf()` | 当 `gate.enabled && subjectId === gate.activeSubjectId` 时，`hardBudgetOf` 返回 `Number.POSITIVE_INFINITY`（或当日 fill），突破 `SUBJECT_MAX_MINUTES=120`。 |
| **⑤ P4 / crash 池** | `plan-generator` 的 `useSprintPool` 分支 | 特区不走主线 `items`，门控不影响；但仍需保证 `scopedSubjects` 为中级三科（D7 已保证）。 |

> **为什么不用「给非活跃科目 item 置 latestDate=past」来门控**：那会让序列项被 `scan()` 的 D7 过期校验永久跳过，违背「串行结束后仍要二轮强化」；门控必须是**动态的**（随活跃科目推进而解除），不能是静态窗口。

### 3.3 「全章排完」的判定口径

- **口径**：某一科目的串行回合结束 = **该科目在 `preview` + `basic`（零基础前导班 + 基础精讲班）阶段的全部序列项 `remaining ≤ 0`**（即该科「**前导班 + 基础班全部章节**」排完即视为该科筑基完成）。**注意：不是该科全部阶段**（`exercise` 归 P2、`sprint`/`mock` 归 P3，见 §4.5）。
  - 依据用户裁定 + `logs/d13-analysis.log`：P1 真实学时 = 三科**前导班 + 基础班** = `basic` 382.0h（会计 182.7 + 财管 133.3 + 经济法 66.0）+ `preview` 34.7h = **416.7h ≈ 17.9 周**（按 P1 供给速率 23.25 h/周折算）。
  - `332.1 / 242.4 / 119.9h`（合计 694.4h ≈ 29.8 周）是「**含全部阶段**」口径，**仅用于说明整科总量**，**不是 P1 的目标值**，**禁止**用于推导 P1 长度。
- **`enabled` 的空转保护**：串行期若活跃科目某天因**时段不兼容**（如 `cpa-law` 记忆型被 `LAW_EXCLUDED_SLOTS` 排除晨间）排不满，`remaining` 会结转到后续日期（沿用现有结转逻辑），**不得**因单日排不动就误判为「该科已完成」。判定只看 `remaining`，不看单日。

### 3.4 调用流（时序图）

```mermaid
sequenceDiagram
    autonumber
    participant PG as plan-generator
    participant PR as phases.resolvePhases
    participant SG as serial-gate
    participant SF as slot-filler.fillDay
    participant CAP as capacity

    Note over PG: 第一遍（probe）：只排主线内容，P1 窗口敞开
    PG->>CAP: computeSupply(planStart..hardEnd)
    PG->>PR: resolvePhases({ p1End: hardEnd, open: true })
    PG->>PG: buildChapterSequence(phases=P1全量)
    PG->>SG: initSerialGate(SERIAL_ORDER)
    loop 逐日 date
        PG->>SG: advanceSerialGate(state, items)
        SG-->>PG: activeSubjectId / completedSubjectIds
        PG->>SF: fillDay({ items, serialGate: state })
        SF->>SF: scan() 过滤：subjectId != activeSubjectId → skip
        SF->>SF: hardBudgetOf(activeSubject)=∞（跳出 120min 上限）
        SF-->>PG: tasks
    end
    PG->>PG: p1End = 主线任务中最晚的 date（串行走完一轮）

    Note over PG: 第二遍（final）：据此重建 PHASES 并正式排期
    PG->>PR: resolvePhases({ p1End })
    PR-->>PG: P1=[start,p1End], P2/P3 顺移, P4 固定
    PG->>SG: initSerialGate（enabled 仅 date<=p1End）
    loop 逐日 date
        PG->>SF: fillDay({ serialGate: date<=p1End ? state : disabled })
        SF-->>PG: tasks（P1 串行；P2/P3 多科穿插）
    end
    PG->>PG: buildCrashReviewItems（P4 中级三科）
    PG-->>PG: PlanResult{tasks, dailyPlans, phases}
```

---

## 四、`PHASES` 重构方案

### 4.1 新的阶段定义（目标形态）

| 阶段 | 名称 | 窗口 | 内容 | 串行 |
|---|---|---|---|---|
| **P1** | 筑基期（串行首学） | `2026-09-19 → 派生` | 注会三科**零基础前导班（`preview`）+ 基础精讲班（`basic`）全部章节**；各科内部 **preview → basic**，科间 会计→财管→经济法，严格串行（= 416.7h） | ✅ |
| **P2** | 强化期 | `P1.to+1 → 中点` | 注会三科**习题班（`exercise`）**，可穿插多科（= 173.6h） | ❌ |
| **P3** | 注会冲刺期 | `中点+1 → 2027-08-27` | **冲刺串讲（`sprint`）+ 套卷模考（`mock`）** + 错题重做（= 104.1h） | ❌ |
| **P4** | 终极冲刺 | `2027-08-30 → 09-03` | 中级三科冲刺（沿用 D3，不变） | ❌ |

**关键变化**：
1. P1 内容 = 三科**零基础前导班（`preview`）+ 基础精讲班（`basic`）全部章节**（30 / 20 / 12 章；各科内部先 preview 后 basic），**不再含** `primary-*`、`intermediate-*`，**也不再要求**在本阶段排完 exercise/sprint/mock。
2. P1 不再拆 `cpa-accounting` 的 1–14 / 15–30，而是**三科 preview + basic 全量**（30 / 20 / 12）；`P1.to` 由串行进度推导；P2/P3 顺势后移；P4 固定不动。
3. `preview` + `basic` 之外的阶段（**exercise 173.6h + sprint 69.4h + mock 34.7h = 277.8h**）由 P2+P3 承接，阶段分区见 **§4.5**（否则「全部排完」语义被架空）。

### 4.2 P1 边界推导算法

**输入**（纯数据，便于单测）：

```ts
export interface PhaseResolutionInput {
  planStartDate: DateKey;
  /** 每日供给（分钟），来自 computeSupply().byDate */
  supplyByDate: Record<DateKey, number>;
  /** 串行科目顺序 */
  serialSubjectIds: string[];
  /** 串行三科合计需求（**preview + basic 口径**），= Σ 各科 `preview` + `basic` 阶段 estMinutes ≈ 416.7h（25000min） */
  serialDemandMinutes: number;
  /** 硬约束考试节点 */
  examNodes: { cpa: DateKey; intermediate: DateKey };
  /** 派生上界保险天数（默认 7，避免 P1 顶到注会考试） */
  guardDays?: number;
}
```

**算法 A（预估，快速、无排期）**：

```
hardEnd = addDays(examNodes.cpa, -guardDays)        // 不得越过注会考试
acc = 0
for date in eachDate(planStartDate, hardEnd):
    acc += supplyByDate[date] ?? 0
    if acc >= serialDemandMinutes:
        return date                                  // 供给累计刚好覆盖串行需求的那天
return hardEnd
```

**算法 B（精确，推荐用于正式生成：probe 探测）**：
执行 §3.4 的第一遍探测排期（P1 窗口敞开 = `[planStartDate, hardEnd]`，**只排三科「前导班 + 基础班（`preview`+`basic`）」主线内容**，串行门控生效），
取 **三科「preview + basic」主线任务中最晚的 `task.date`** 作为 `p1End`（**不是**全部阶段任务——口径见 §3.3）。

> **选用建议**：`generatePlan()` 走 **算法 B（两遍）** 取精确值；`resolvePhases()` 的内部默认用 **算法 A** 作为兜底（当调用方不提供 probe 结果时，例如单测/预览）。两者都会 `min(·, hardEnd)` 夹紧，且 P1.to 恒 `≥ planStartDate`。

### 4.3 P2 / P3 顺势后移

```
p1End  = 派生（§4.2）
restFrom = addDays(p1End, 1)
restTo   = addDays(examNodes.cpa, -1)                 // 2027-08-27，注会考试前一日
restDays = max(1, diffDays(restFrom, restTo) + 1)
p2Days   = round(restDays * 0.6)                      // 二轮强化占 ~60%
P2 = [restFrom, addDays(restFrom, p2Days - 1)]
P3 = [addDays(restFrom, p2Days), restTo]
P4 = [2027-08-30, 2027-09-03]                         // 固定，不随 P1 变
```

- 比例 0.6 是常量 `P2_SPLIT_RATIO`，可调；保证 `restDays` 被完整、无重叠地覆盖。
- 若 `p1End` 晚到逼近 `hardEnd`，`restDays` 仍 ≥ 1，不会出现负区间。
- 在 R2 新口径下 `p1End ≈ 2027-01-22`，`restFrom ≈ 2027-01 下旬`，P2/P3 共承接 `preview`+`basic` 之外 **277.8h**（见 §4.5），供给充裕。

### 4.4 与 `resolvePlanEndDate` / 考试节点的关系

| 项 | 值 | 说明 |
|---|---|---|
| `resolvePlanEndDate` | **2027-09-05**（不变） | 全周期终点 = max(exam.endDate)，仍是中级考试次日。 |
| 初级节点 2027-05-15 | **不再是排课约束** | 初级已从排课摘除；其节点仅保留在 `MILESTONES` 提醒（D1 要求保留报名提醒）。 |
| 注会节点 2027-08-28 | **P1/P2/P3 的硬上界** | `hardEnd = 08-28 − guardDays`；P3 终点 = 08-27。沿用 D7：任务不得越过该科考试日。 |
| 中级节点 2027-09-04 | **P4 的硬下界** | P4 特区仍为 08-30→09-03，中间 08-28/29 注会考试不排、09-04 中级考试不排。 |
| 派生顺序 | `planEnd → examNodes → p1End → P2/P3` | `resolvePlanEndDate` 先定全局终点，再据此夹紧各阶段。 |

### 4.5 P2 / P3 的内容构成（基础班之外的全部阶段）

> **背景**：P1 吃 `preview` + `basic`（前导班 + 基础精讲班）= 416.7h；`preview`+`basic` 之外的全部阶段必须由 P2+P3 完整承接，否则「全部内容排得完」的语义会被架空。

**阶段分区（`COURSE_STAGES` 为真源，五阶段一分为三组）**：

| 阶段 id | 名称 | timeRatio | 折算学时 | 归属 |
|---|---|---|---|---|
| `preview` | 零基础前导班 | 0.05 | 34.7h | **P1** |
| `basic` | 基础精讲班 | 0.55 | 382.0h | **P1** |
| `exercise` | 习题班 | 0.25 | 173.6h | **P2** |
| `sprint` | 冲刺串讲班 | 0.10 | 69.4h | **P3** |
| `mock` | 模考精讲班 | 0.05 | 34.7h | **P3** |
| — | **合计** | **1.00** | **694.4h** | P1 + P2 + P3 |

- 校验：416.7h（P1 `preview`+`basic`）+ 277.8h（P2 `exercise` + P3 `sprint`+`mock`）= **694.5h ≈ 694.4h**（注会三科整科总量，与 `d13-analysis.log` 场景 A 一致；尾差为各阶段四舍五入）。
- P2+P3 主线 **277.8h**（exercise 173.6 + sprint 69.4 + mock 34.7）+ 二轮复习轮次共同吃掉 **457.4h 供给余量**（`ratio 1.659`，见 §5.1），保证「全部排完」语义不被架空。

> **口径订正（R2 已裁定，双方确认）**：team-lead 早前分解为「exercise 25% + sprint 10% + mock 5%」，三者相加 = **40%**，与数值锚点 **312.4h（= 45%）** 差 **5%**；缺的 **5% 正是 `preview`（零基础前导班，34.7h）**。本轮按**数值锚点 312.4h（45%）**执行，并把 `preview` 归属 **P1**（理由见下），故 P2+P3 实际承接 **277.8h**。

**阶段过滤的表达方式**：
- **放在 `PhaseSubject.focusStages`**（沿用既有字段，**不新增字段**）。语义由「重点推进」**升级为「本阶段主线的阶段分区（partition）」**：
  - `P1.subjects[*].focusStages = ['preview', 'basic']`
  - `P2.subjects[*].focusStages = ['exercise']`
  - `P3.subjects[*].focusStages = ['sprint', 'mock']`
- **不变式（写入 T03 验收）**：`{preview,basic} ∪ {exercise} ∪ {sprint,mock}` = `COURSE_STAGES` 全部 **5 个阶段**，且三者**两两不交** —— 即**阶段分区无遗漏、无重叠**。这是「全部排完」的形式化保证。
- `buildChapterSequence(phase)` 输入据此过滤：`item ∈ phase.subjects` 且 `item.stage ∈ subject.focusStages`（`focusStages` 缺省 = 全阶段，向后兼容）。**P4 不在该分解内** —— 它走 `useSprintPool` / `buildCrashReviewItems` 派生路径，不受此分区约束。
- **`preview` 归属（R2 已裁定 → P1）**：`preview`（零基础前导班）语义上**先于**基础精讲班，且用户为**明确声明的零基础**（D1 / PRD 基础前提）；让「前导班」出现在第二轮强化期在语义上是错的。故归属 **P1**，各科内部顺序 **preview → basic**，科间 会计 → 财管 → 经济法，均严格串行。P1 学时 = **416.7h**（34.7 + 382.0）。原「挂 P2 头部」方案**作废**。

---

## 五、初级/中级摘除排课的改动面

### 5.1 `computeDemand` 输入收敛

- **现状**：`computeDemand({ subjects, chapters, stages })` 按 `subject.enabled` 过滤，八科全算 → **954.4h**。
- **改动**：由 `plan-generator` 先算 `scheduledSubjectIds`（= 出现在 `PHASES` 任意阶段 `subjects` 里的科目 id 集合），再 `computeDemand({ subjects: subjects.filter(s => scheduledSubjectIds.has(s.id)), ... })`。
  - 结果：仅注会三科 → **694.4h**，`ratio = 1151.8 / 694.4 ≈ 1.659`（与 d13-analysis.log 场景 A 一致）。
  - 兼容：`computeDemand` 的签名**不变**（仍接受 `subjects`），只在外层过滤，改动最小、单测友好。
- **`capacity.test.ts`** 需新增/更新断言：八科输入仍得 954.4h（回归保护），三科输入得 694.4h。

### 5.2 `Subject.enabled` 语义

- **保留原义**：`enabled=false` = 用户手动停学某科（设置页开关），`computeDemand` / `allocateSubjects` 仍尊重它。
- **新增派生判定**：`isScheduledSubject(subjectId, phases)`（`phases.ts` 导出，纯函数）。**排课资格以「被 PHASES 引用」为准，不以 `enabled` 为准** —— 这样：
  - 初级两科：不在任何阶段 → 永不排课（且不计入需求）。
  - 中级三科：仅在 P4 出现（且 P4 走 `buildCrashReviewItems` 派生池，不是 `items` 主线）→ 不产生「新章节」需求。
  - 注会三科：P1–P3 出现 → 正常排课。
- **不建议**把初级/中级 `enabled` 置 false：P4 仍需中级三科；且置 false 会让设置页「科目停学」状态语义混乱。

### 5.3 老库迁移策略（不崩、不丢打卡）

触发：`SEED_VERSION` 由 `'2026.09.v2'` → `'2026.09.v3'`（`ensureSeeded` 幂等闸）。

| 数据 | 处理 | 理由 |
|---|---|---|
| `chapters` | **重种**（`bulkPut`），补 `dongao` 元数据 | 新字段只读，覆盖无副作用 |
| `subjects` / `stages` / `slots` / `milestones` / `exams` | 重种（幂等） | 静态真源 |
| `settings` | **保留用户现有值**，只补默认新字段（如 `foundationSerialEnabled`） | 沿用现有 `exceptionsForSettings(settings, …)` 模式，不冲掉用户自定义 |
| **`tasks` / `dailyPlans`（`date < today`）** | **原样保留** | 已完成历史、已结算日不得回退 |
| **`tasks` / `dailyPlans`（`date ≥ today`）** | **重建**（新主线计划） | 摘除初级/中级、改串行 |
| **`checkIns`** | **完全不动** | 打卡记录 = 用户资产，绝不丢 |
| `wrong_questions` / `snapshots` / `deferrals` | **完全不动** | D11 既有保证 |
| `coverage` | 无需迁移（静态模块，非 DB 表） | 简化 |

**迁移动作**（新增 `useAppStore` 内的编排，模仿 `rescheduleFrom` 的「先算后写、事务化」）：

```ts
// db/seed.ts 新增（纯函数 + 事务包装）
export function buildMainlineSettings(raw: Settings): { settings: Settings; migrated: boolean };
// store/useAppStore.ts 新增
async function migratePlanToCpaMainline(today: DateKey): Promise<void>;
//  1) 读出 date < today 的 tasks / dailyPlans（快照）
//  2) generatePlanNow()（内部 clearPlanData 只清未来 —— 见下方改造）
//  3) 把快照 bulkPut 回去（恢复过去）
```

> ⚠️ **注意现有 `clearPlanData()` 会清空全部 `tasks`/`dailyPlans`**（含过去）。为满足「不丢打卡」，本轮需：
> - **`bootstrap` 的自动迁移路径**：改用「保留过去」的迁移编排（上面第 1–3 步），**不调用**全量 `clearPlanData`。
> - **`generatePlanNow`（用户手动「重新排」按钮）**：同样加 `preserveBefore?: DateKey` 参数，`date < preserveBefore` 的数据保留；未传时维持旧行为（向后兼容，避免影响既有 184 用例）。
>
> 这样既满足 D12 迁移要求，又不动摇 v2 已绿的行为。

---

## 六、UI 改动点（今日打卡卡片四类信息）

落点：`pages/Home.tsx` 在「今日进度卡」与「SlotTimeline」之间插入两张**新卡片**（纯展示，无写操作）。

### 6.1 卡片 A：今天学哪几个章节（D12 第 7 条①）

- **新组件**：`src/components/TodayChapterCard.tsx`
- **数据来源**：`mainTasks` 过滤 `type === 'VIDEO'`（基础班/首学）→ 经 `chapterMap` / `subjectMap` 关联 `chapter.dongao`。
- **行格式**：`科目 · 第 N 章 章节名（东奥：老师 · 基础班）`
  - 老师名：`TEACHER_NAME[chapter.dongao.teacherId]`（→ 张敬富 / 郑晓博 / 郭守杰）
  - 课程名：`chapter.dongao.courseName`（缺省回退 `HOME.dongaoHintDefault`）
- **空态**：当天无新章节 → 温和文案（见 §6.4），不出榜单。

### 6.2 卡片 B：注会覆盖了哪些 + 初级/中级补漏清单（D12 第 7 条②③④）

- **新组件**：`src/components/CoverageNoticeCard.tsx`（内含两小节 + 依据行）
- **数据来源**：`summarizeCoverage(['primary-practice','primary-law','intermediate-accounting','intermediate-finance','intermediate-law'], COVERAGE_MAPPINGS, chapters)`（纯函数，`domain/coverage.ts`）
- **② 「注会课程覆盖到的」**：`summary.coveredCount` + 逐科 `covered` 计数（折叠展示，默认收起）。
- **③ 「初级/中级需另外注意的」**：`summary.gaps`（`kind='none'`），**税法相关项置顶并高亮**（D12：税法是最关键的独立缺口）。
- **④ 「数据来源可追溯」**：每条 gap/covered 行尾展示 `依据：注会 第 X 章`（来自 `cpaChapterIds` → 标题），点击可展开注会章节名。
- **⑤ 免责提示（R3 新增）**：卡片底部固定一行 `HOME.coverageDisclaimer`（「覆盖关系为学习路径参考，以官方考纲为准」），强调映射为**学习路径参考**、非考纲判据。该文案同样受 §10-10 的 P0-24 负面词约束。

### 6.3 `TaskCard.tsx` 增强

- 在 `chapter` 行下方追加一行东奥元信息：`东奥 · {老师} · {课程名}`（`chapter.dongao` 存在时）。
- 复用现有 `HOME.dongaoHint`（「打开东奥，搜上面这门课」）。

### 6.4 文案键名建议（`src/copy/strings.ts`，`HOME` 命名空间新增）

```ts
export const HOME = {
  // …既有…
  studyBriefTitle: '今天先学这几章',
  studyBriefEmpty: '今天没有新章节，把前面看过的顺一遍就很好',
  studyBriefLine: (subject: string, no: number, title: string, teacher: string, course: string): string =>
    `${subject} · 第 ${no} 章 ${title}（东奥：${teacher} · ${course}）`,

  coverageTitle: '注会这一程顺带覆盖到的',
  coverageSummary: (n: number): string => `同时覆盖了初级、中级里的 ${n} 个考点`,
  coverageCollapse: '展开看明细',
  coverageExpand: '收起',

  gapTitle: '初级、中级这几处要单独留一眼',
  gapNote: '下面这些不在注会课程里，遇到时多留个心就好',
  gapTaxBadge: '税法专项',
  gapEmpty: '目前没有额外的缺口，按计划走就好',
  gapSourceLine: (cpa: string): string => `依据：注会 ${cpa}`,
  coverageDisclaimer: '覆盖关系为学习路径参考，以官方考纲为准',
} as const;
```

> **P0-24 负面词自检**：以上文案**不含**「落后 / 失败 / 惩罚 / 又没 / 必须 / 加油冲 / 逾期」。
> `gapNote` 用「多留个心」替代「必须注意」；`studyBriefEmpty` 用「顺一遍」替代「落后」。
> **实现时**：新增文案必须过 `src/lib/copy-guard.ts` / `tests/copy-guard.test.ts` 的负面清单校验。

---

## 七、文件列表（新增 / 修改）

### 7.1 新增

| 相对路径 | 用途 |
|---|---|
| `src/data/dongao.ts` | 老师常量（id ↔ 中名）、课程名常量、`CPA_TEACHER_BY_SUBJECT` 绑定表 |
| `src/data/coverage.ts` | 初级/中级 → 注会 覆盖映射静态表（`COVERAGE_MAPPINGS: CoverageMapping[]`）；**逐行以 `chapters.ts` 真实章节行生成（`id` 级、一对一，共 60 条）**，见 §10-5 / §10-12 |
| `src/domain/coverage.ts` | 覆盖查询纯函数（`queryCoverage` / `queryUncovered` / `queryCoveredByCpaChapter` / `summarizeCoverage`） |
| `src/domain/phases.ts` | `PHASE_TEMPLATE`、`resolvePhases()`、`deriveSerialEndDate()`、`isScheduledSubject()` |
| `src/domain/serial-gate.ts` | `initSerialGate()` / `advanceSerialGate()` / `isSerialBlocked()` |
| `src/components/TodayChapterCard.tsx` | 今日章节清单卡片（①） |
| `src/components/CoverageNoticeCard.tsx` | 覆盖 + 补漏清单卡片（②③④） |
| `tests/d12-regression.test.ts` | D12 回归用例（串行、阶段派生、需求收敛、覆盖查询、文案合规） |

### 7.2 修改

| 相对路径 | 改动摘要 |
|---|---|
| `src/types.ts` | 新增 `TeacherId` / `DongaoCourseMeta` / `CoverageKind` / `CoverageMapping` / `CoverageRow` / `CoverageSummary` / `SerialGateState`；`Chapter.dongao?`、`Subject.teacherId?`、`PhaseDef.serial?`/`toRule?` |
| `src/data/config.ts` | `SUBJECTS` 加 `teacherId`（三科注会）；`PHASES` 静态数组 → `PHASE_TEMPLATE`（或改为经 `resolvePhases` 产出）；新增 `SERIAL_SUBJECT_ORDER` / `P2_SPLIT_RATIO` 等常量 |
| `src/data/chapters.ts` | **不改动** —— 章节表是覆盖映射的**唯一真源**（`intermediate-law` 现有 7 章不含税法，**正确**；R2） |
| `src/domain/constants.ts` | 新增 `SERIAL_SUBJECT_ORDER`（或引用 config）、`SERIAL_END_GUARD_DAYS`、`SERIAL_ACTIVE_SUBJECT_UNCAPPED` 语义常量 |
| `src/domain/phases.ts` | 见上（新增） |
| `src/domain/serial-gate.ts` | 见上（新增） |
| `src/domain/slot-filler.ts` | `FillDayInput` 加 `serialGate?`；`scan()` 加门控过滤；`hardBudgetOf` 对活跃科目放开上限；`FillDayResult` 可选回传 `serialUsage` |
| `src/domain/capacity.ts` | `computeDemand` 调用方改传「被 PHASES 引用的科目」；函数体不变（或加 `scheduledSubjectIds` 可选入参） |
| `src/domain/plan-generator.ts` | 两遍生成；逐日维护 `SerialGateState`；用 `resolvePhases()` 取代静态 `PHASES`；`subjectContentBudget` 保留但作用于三科；`useSprintPool` 逻辑不变 |
| `src/db/seed.ts` | `SEED_VERSION='2026.09.v3'`；`buildChapters()` 写入 `dongao`；新增 `buildMainlineSettings()`；迁移编排辅助 |
| `src/store/useAppStore.ts` | `bootstrap` 增加 D12 迁移调用；`generatePlanNow` 增加 `preserveBefore` 支持；新增 `migratePlanToCpaMainline()` |
| `src/pages/Home.tsx` | 插入 `TodayChapterCard` / `CoverageNoticeCard`；取 `chapters` / `COVERAGE_MAPPINGS` |
| `src/components/TaskCard.tsx` | 追加东奥元信息行 |
| `src/copy/strings.ts` | 新增 §6.4 文案键 |

### 7.3 图（嵌入本文件，不额外落盘）

见 §2.5（类图）、§3.4（时序图）。按团队约束，**本文件是唯一可写文件**，故 mermaid 图内嵌。

---

## 八、任务列表（有序 · 按依赖 · 可独立验收）

> 硬约束：**≤ 5 个任务**；每任务 **≥ 3 个文件**；按模块分组；**仅 T01 为宽依赖锚点**。

### T01 类型与覆盖映射基础设施
- **文件**：`src/types.ts`、`src/data/dongao.ts`、`src/data/coverage.ts`、`src/domain/coverage.ts`
- **依赖**：无
- **优先级**：P0
- **内容**：新增全部类型；建立老师绑定表；**逐行以 `chapters.ts` 真实章节行为唯一来源**录入覆盖映射全表（初级 10+8、中级 25+10+7，共 **60 条**，`id` 级一对一）；实现四个查询纯函数。
- **独立验收**：
  - `tsc` 通过；`queryUncovered` 对 `primary-law` 返回恰好 6 条 gap（ch2/4/5/6/7/8），对 `primary-law-ch03` 返回 `covered=true` 且 `cpaChapterIds=['cpa-law-ch09']`；
  - **（R3）映射完整性**：`COVERAGE_MAPPINGS.length === 60`，且**每个初级/中级章节（`sourceSubjectId` + `sourceChapterIndex`）恰好有且仅有 1 条映射行**（无缺、无重）；
  - **（R3）`none` 行约束**：所有 `kind==='none'` 的行 `cpaChapterIds` **必为空数组**；`none` **仅**出现在 `primary-law` 的 ch2/4/5/6/7/8（税法 / 会计法 / 劳动合同社保）；
  - **（R3）引用有效性**：所有 `kind` 为 `full`/`partial` 的行，其 `cpaChapterIds` 中**每一个** id 必须**真实存在于 `chapters.ts`**（可用 `queryCoveredByCpaChapter` 反查自证）；
  - `summarizeCoverage` 的 `gapCount` 与映射表一致。

### T02 串行门控 + 阶段推导 + 配置重构（核心）
- **文件**：`src/data/config.ts`、`src/domain/constants.ts`、`src/domain/phases.ts`、`src/domain/serial-gate.ts`、`src/domain/slot-filler.ts`
- **依赖**：T01
- **优先级**：P0
- **内容**：`SUBJECTS` 补 `teacherId`；`PHASES` → `PHASE_TEMPLATE` + `resolvePhases()`；`PHASE_TEMPLATE` 各阶段 `focusStages` 按 §4.5 分区（P1=`['preview','basic']`、P2=`['exercise']`、P3=`['sprint','mock']`）；`deriveSerialEndDate()`；`serial-gate.ts` 三个纯函数；`scan()` 门控过滤 + 活跃科目上限放开。
- **独立验收**：
  - 单测：`initSerialGate` 后 `activeSubjectId==='cpa-accounting'`；构造会计 items `remaining` 全 0 后 `advanceSerialGate` 推进到 `cpa-finance`；
  - `fillDay` 在 `serialGate.enabled` 下，候选池中 `cpa-finance` 项**一条都排不出来**（断言 `subjectUsage['cpa-finance']===0`）；
  - `resolvePhases({p1End:'2027-01-10'})` 满足 `P1.to==='2027-01-10'`、`P2.from==='2027-01-11'`、`P3.to==='2027-08-27'`、`P4==['2027-08-30','2027-09-03']`（日期为**示例**，派生以传入 `p1End` 为准；真实派生期望见 T03：落在 **2027-01 下旬（≈ 01-22）**、`≤ 2027-01-31`）；
  - **（R2）阶段分区不变式**：`P1.focusStages=['preview','basic']`、`P2.focusStages=['exercise']`、`P3.focusStages=['sprint','mock']`，三者并集 = `COURSE_STAGES` 全部 id、两两不交。

### T03 计划生成器编排 + 需求收敛 + 种子与迁移
- **文件**：`src/domain/plan-generator.ts`、`src/domain/capacity.ts`、`src/db/seed.ts`、`src/store/useAppStore.ts`、`src/db/db.ts`
- **依赖**：T02
- **优先级**：P0
- **内容**：两遍生成（probe→final）；逐日串行状态；需求只算被 PHASES 引用的科目；`buildChapters` 写 `dongao`；`SEED_VERSION` 升级；`migratePlanToCpaMainline()` + `generatePlanNow({preserveBefore})`。
- **独立验收**：
  - `generatePlan` 产出中，**不存在任何** `primary-*` 任务；
  - 串行性：会计最后一章完成的日期，严格早于财管第一章首次出现的日期（跨时段也不允许交叉）；
  - `feasibility.demandMinutes ≈ 694.4h*60`、`ratio ≈ 1.659`（**整科总量口径，不变**）；
  - **（R2）P1 preview+basic 口径**：probe 的 `p1End` = 三科 **`preview`+`basic`** 主线最晚 `task.date`；P1 学时 ≈ **416.7h*60（≈ 25000min）**；`P1.to` 落在 **≈ 2027-01-22（2027-01 下旬）** 且 `≤ 2027-01-31`；
  - **（R2）preview+basic 之外全量承接**：P2（`exercise`）173.6h + P3（`sprint`+`mock`）104.1h = **277.8h** 承接 `preview`+`basic` 之外全部阶段，无阶段遗漏（并集不变式，见 §4.5）；
  - 迁移：模拟「老库（v2）已有过去打卡 + 未来初级任务」→ 迁移后 `checkIns` 数量不变、`date<today` 的 `dailyPlans` 不变、`date≥today` 无初级任务。

### T04 UI：打卡卡片四类信息 + 文案
- **文件**：`src/components/TodayChapterCard.tsx`、`src/components/CoverageNoticeCard.tsx`、`src/pages/Home.tsx`、`src/components/TaskCard.tsx`、`src/copy/strings.ts`
- **依赖**：T01
- **优先级**：P1
- **内容**：两张新卡片 + TaskCard 元信息行 + 文案键；空值兜底（`dongao` 可能 undefined）。
- **独立验收**：
  - 今日有注会会计 VIDEO 任务时，卡片 A 展示「注会会计 · 第 N 章 …（东奥：张敬富 · 基础班）」；
  - 卡片 B 展示 gap 清单且税法项置顶高亮、每条含「依据：注会 第 X 章」；
  - `copy-guard` 负面词校验通过。

### T05 集成、回归与收尾
- **文件**：`tests/d12-regression.test.ts`（新）、`tests/seed-data.test.ts`（改）、`tests/plan-generator.test.ts`（改）、`src/pages/Plan.tsx`（阶段展示适配）
- **依赖**：T03、T04
- **优先级**：P0
- **内容**：端到端回归；阶段展示读取派生的 `phases`；既有 184 用例全绿。
- **独立验收**：
  - `vitest run` 全绿（含新增 D12 用例）；
  - 回归断言：串行顺序、需求收敛、P1 边界派生、覆盖可追溯、无初级任务、无负面词。

### 依赖图

```mermaid
graph LR
    T01["T01 类型/覆盖映射基础设施"] --> T02["T02 串行门控+阶段推导+配置"]
    T01 --> T04["T04 UI 打卡卡片+文案"]
    T02 --> T03["T03 生成器+需求收敛+种子迁移"]
    T03 --> T05["T05 集成+回归+收尾"]
    T04 --> T05
```

---

## 九、依赖包与新增常量/配置项

### 9.1 依赖包

**无新增。** 现有依赖全部沿用（`react@^18.3.1`、`dexie@^4.0.11`、`dexie-react-hooks@^1.1.7`、`zustand@^5.0.2`、`react-router-dom@^6.28.0`、`date-fns@^4.1.0`、`vite@^5.4.11`、`tailwindcss@^3.4.17`、`vitest@^2.1.8`、`typescript@~5.6.3`）。

### 9.2 新增常量 / 配置项

| 名称 | 位置 | 值 / 说明 |
|---|---|---|
| `TEACHER_NAMES` | `data/dongao.ts` | `{ 'zhang-jingfu':'张敬富', 'zheng-xiaobo':'郑晓博', 'guo-shoujie':'郭守杰' }` |
| `CPA_TEACHER_BY_SUBJECT` | `data/dongao.ts` | `{ 'cpa-accounting':'zhang-jingfu', 'cpa-finance':'zheng-xiaobo', 'cpa-law':'guo-shoujie' }` |
| `DONGAO_COURSE_NAME` | `data/dongao.ts` | `'基础精讲班'`（默认课程名） |
| `SERIAL_SUBJECT_ORDER` | `domain/constants.ts` | `['cpa-accounting','cpa-finance','cpa-law']` |
| `SERIAL_END_GUARD_DAYS` | `domain/constants.ts` | `7`（P1 派生上界距注会考试的保险天数） |
| `P2_SPLIT_RATIO` | `domain/config.ts` | `0.6`（P1 之后剩余窗口给 P2 的比例） |
| `CPA_MAINLINE_SUBJECT_IDS` | `domain/constants.ts` | 三科注会 id（供需求过滤） |
| `SEED_VERSION` | `db/seed.ts` | `'2026.09.v3'` |
| `settings.foundationSerialEnabled?` | `types.ts` | 可选，默认 `true`（见 §11-②） |
| `settings.foundationFirstPassDone?` | `types.ts` | 可选，标记串行首学已完成（供 UI 切换文案/开关） |

---

## 十、共享知识（跨文件约定）

1. **老师 id 命名规范**：拼音全拼连字符，固定三值 `zhang-jingfu` / `zheng-xiaobo` / `guo-shoujie`；**展示名**统一取自 `TEACHER_NAMES`，**任何组件不得硬编码老师中文名**。
2. **老师绑定是硬性的**：`cpa-accounting→zhang-jingfu`、`cpa-finance→zheng-xiaobo`、`cpa-law→guo-shoujie`。`buildChapters()` 生成 `dongao.teacherId` 时必须走 `CPA_TEACHER_BY_SUBJECT`，不得散落。
3. **覆盖映射 key 规范**：`id = cov-${sourceSubjectId}-ch${pad2(index)}`；`sourceSubjectId ∈ {primary-practice, primary-law, intermediate-accounting, intermediate-finance, intermediate-law}`；`cpaChapterIds` 一律用 `chapterIdOf('cpa-*', n)`（如 `cpa-accounting-ch06`）；`kind='none'` ⇒ `cpaChapterIds=[]`。
4. **覆盖可追溯**：任何展示覆盖关系的 UI，必须能给出 `cpaChapterIds`（→ 注会章节标题）作为依据；不得有无依据的覆盖结论。
5. **`CoverageKind` 语义与置信度治理（R3）**：`full`（完整覆盖）/`partial`（深度或题型有差）/`none`（注会未覆盖）。
   - `full` **仅**用于注会存在**同名/近同名**章节的情形；`none` **仅**用于**确定注会三科不涉及**的情形；**其余一律 `partial` 并写 `note`**（说明深度/题型/范围差异）。**严禁为了好看升格为 `full`。**
   - `none` **仅允许**出现在 `primary-law` 的 ch2（会计法）/ ch4、ch5、ch6、ch7（税法）/ ch8（劳动合同社保）；**其余章节（含 `intermediate-law` 全 7 章）一律 `partial`**。**中级经济法不含税法**（`chapters.ts` 现有 7 章为真源），其与注会的差异**仅在深度与题型**。
6. **串行状态字段名**：`SerialGateState.{ enabled, order, activeSubjectId, completedSubjectIds }`；`FillDayInput.serialGate`；门控过滤器在 `scan()` 中**最先执行**（早于 D7 过期校验的语义不影响）。
7. **阶段派生出口**：一切阶段窗口读取统一走 `resolvePhases()` 的返回值，**禁止**再直接 `import { PHASES }`（静态模板改名为 `PHASE_TEMPLATE`）。
8. **需求口径**：需求（`computeDemand`）与排课资格（`isScheduledSubject`）都以「**被 PHASES 引用**」为准，不以 `enabled` 为准。
9. **任务来源**：二轮强化/冲刺派生池的任务 `source='chapter-review'`（沿用 D6，不受 20min 上限约束）；错题重练 `'wrong-book'`（受 20min 上限）。
10. **文案合规**：全部新文案必须过 `copy-guard` 负面清单（禁用：落后/失败/惩罚/又没/必须/加油冲/逾期）。
11. **迁移不变式**：`date < today` 的 `tasks` / `dailyPlans` / `checkIns` / `snapshots` / `wrong_questions` / `deferrals` **在 D12 迁移中一律不得变动**。
12. **覆盖映射数据真源（R2）**：`COVERAGE_MAPPINGS` **必须逐行以 `chapters.ts` 的真实章节行生成**（`id` 级、一对一，共 60 条）；**严禁**依据 `DECISIONS.md` / 本文件的散文描述反推章节号。章节若有增删，先改 `chapters.ts`，映射随之更新。
13. **文字口径（R2）**：P1 = **前导班 + 基础班（`preview`+`basic`）口径**（**416.7h**）。`332.1 / 242.4 / 119.9h` 等「含全部阶段」数字**只用于整科总量说明**，不得用于推导 P1 长度；凡涉及 P1 学时的代码注释/文案，一律以 **416.7h** 为准。
14. **阶段分区（R2）**：`focusStages` 即主线的**阶段分区（partition）** —— `P1=[preview,basic]`、`P2=[exercise]`、`P3=[sprint,mock]`；三者并集 = `COURSE_STAGES` 全部 **5 个**阶段、且**两两不交**；`P4` 走 `useSprintPool` 派生池，**不参与**该分区。

---

## 十一、待明确事项（仅真实歧义）

1. **✅ 已裁定（R2）：`intermediate-law` 章节表为真源，不改动**
   用户确认**中级经济法不考税法**。`chapters.ts` 现有 7 章（总论 / 公司法 / 合伙企业 / 物权 / 合同 / 金融法 / 财政法）**是正确的**。
   先前 `DECISIONS.md` D12 散文里「中级经济法第 6、7 章 = 增值税 / 企业所得税」是**按外部印象写的笔误**，已在决策文档更正。
   **执行口径**：覆盖映射以 `chapters.ts` 真实章节行为**唯一来源**，**逐行 `id` 级生成**；中级经济法 7 章一律映射为 `partial` + `note`（差异仅在深度与题型），**不给 `none`**；税法缺口**只存在于 `primary-law`**。
2. **P1 边界用「probe 精确值」还是「供给累计预估值」**
   本设计推荐 **probe 两遍**（精确）。若期望更省算力（生成更快），可退化为算法 A（预估值）。默认取 probe。
3. **是否给用户暴露「串行/穿插」手动开关**
   D12 第 4 条的「P1 后穿插」默认是**阶段自动切换**。是否额外提供 `settings.foundationSerialEnabled`（让用户提前结束串行、直接穿插）？默认**只自动、不暴露**。
4. **覆盖映射是否需要入库（DB 表）**
   本设计为**静态模块**（`data/coverage.ts`），可追溯性由 `cpaChapterIds` 满足，且免迁移。若后续需用户编辑覆盖关系，再升级为 DB 表。
5. **P2 拆分比例 0.6** 为经验值，若希望在 `Plan.tsx` 展示更贴合的阶段名可再调；不影响正确性。
6. **✅ 已裁定（R2）：`preview`（零基础前导班，5% / 34.7h）归属 P1**
   依据「零基础前导班先于基础精讲班」，且用户为**明确声明的零基础**（D1 / PRD 基础前提），`preview` 并入 **P1**；各科内部顺序 **preview → basic**，科间 会计 → 财管 → 经济法，均严格串行。P1 学时 = **416.7h**。原「挂 P2 头部」方案**作废**（见 §4.5）。

---

## 十二、修订记录（2026-09-19）

### D12-r1（team-lead 三轮 delta；均为**原地修改**，未重写全文）

| 修订 | 影响章节 | 要点 |
|---|---|---|
| **R1** P1 串行口径 = 仅基础班 | §1.1(难点③)、§3.3、§4.1、§4.2、§4.5（新增）、§10(13)、§8(T02/T03 验收) | P1 学时由「全部阶段 694.4h / 29.8 周」改为「**基础班 382.0h / 16.5 周**」；`serialDemandMinutes` 与 probe 取任务口径均换基础班；`P1` 内容 = `basic`；新增 §4.5 承接 `basic` 之外 **312.4h**。 |
| **R2** 中级经济法不含税法 | §7.2(`chapters.ts`)、§10(5/12)、§11-①、§8(T01) | `chapters.ts` **不改动**（7 章为真源）；覆盖映射**逐行以真实章节行生成**，禁止反推章节号；税法缺口只在 `primary-law`；中级经济法全 `partial`。 |
| **R3** 覆盖映射置信度治理 | §6.2 / §6.4（免责提示）、§7.1、§10(5/12)、§8(T01 验收) | `full` 仅同名/近同名；`none` 仅确定不涉及；其余 `partial` + `note`；补漏清单加免责提示；T01 增三条可独立验收。 |

### D12-r2（preview 归属订正 · 2026-09-19）

按 team-lead 拍板（口径订正 + `preview` 改挂 P1），**仅改 `focusStages` 常量与相应文案**：

| 修订 | 影响章节 | 要点 |
|---|---|---|
| **r2** `preview` 改挂 P1 | §1.1(难点③)、§3.3、§4.1、§4.2、§4.3、§4.5、§8(T02/T03 验收)、§10(13/14)、§11-6、§12 | 阶段分区分组由「P1=`['basic']` / P2=`['preview','exercise']` / P3=`['sprint','mock']`」**改为**「**P1=`['preview','basic']` / P2=`['exercise']` / P3=`['sprint','mock']`**」；P1 学时 **382.0h → 416.7h**；`serialDemandMinutes` **22920 → ≈25000min**；`p1End` 期望 **2027-01 上旬 → ≈2027-01-22**；P2+P3 承接 **312.4h → 277.8h**。 |
| 口径订正（双方确认） | §4.5 | team-lead 早前「exercise 25% + sprint 10% + mock 5% = 40%」与数值锚点 **312.4h（= 45%）** 的差 = 缺 `preview` 的 **5%**；本轮按**数值锚点**执行，`preview` 归 P1。 |

**最新的 P1 派生期望值（R2 生效）**：
- `serialDemandMinutes` ≈ **416.7h（≈ 25000min）**（三科 `preview`+`basic`）。
- `p1End` 期望 ≈ **2027-01-22**（≈ 17.9 周 × 供给速率 23.25 h/周，自 2026-09-19 起算），**≤ 现边界 2027-01-31**。
- P1 = `[2026-09-19, p1End]`；P2 = `[p1End+1, 中点]`；P3 终点 `2027-08-27`；P4 = `[2027-08-30, 2027-09-03]`（不变）。
- 整科需求口径 **694.4h / ratio 1.659 不变**；`preview`+`basic` 之外 **277.8h**（exercise + sprint + mock）归 P2 + P3。

**未改动（team-lead 明确保留）**：放宽 `SUBJECT_MAX_MINUTES`、两遍 probe、`isScheduledSubject()` 收敛需求、`preserveBefore` 迁移。**T03 完成后第一件事即跑全量 184 用例**（自评最可能回归 v2 已绿用例，team-lead 已接受并写入工程师任务书）。

---

> **交付物**：本文件 `docs/ARCH-D12.md`（含内嵌类图与时序图）。
> **下一步**：由寇豆码按 §8 的 T01→T05 顺序实现；严过关按 §8 各任务「独立验收」编写用例。
