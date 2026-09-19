# 会计上岸搭子 · 系统架构设计与任务分解

| 项目信息 | 内容 |
|---|---|
| 项目名（英文） | `exam_buddy` |
| 产品中文名 | 会计上岸搭子 |
| 文档版本 | v1.0（架构初稿） |
| 撰写人 | 高见远（架构师） |
| 撰写日期 | 2026-09-19 |
| 上游输入 | `docs/PRD.md`（许清楚）、`docs/DECISIONS.md`（齐活林） |
| 下游读者 | 寇豆码（工程师）、严过关（QA） |
| 目标形态 | PWA 响应式网页 · 纯本地存储 · 零后端 / 零账号 / 零联网同步 |
| 开发/构建环境 | Windows 10/11 + 受管 Node `22.22.2-3` |

> **优先级声明**：本文件与 `PRD.md` 冲突时，**以 `DECISIONS.md` 为准**；`DECISIONS.md` 未覆盖处，以本文件为准。
> 本文件相对 `PRD.md` 的**主动偏离**（MUI → 不引入、vite-plugin-pwa → 手写 SW、题库规模）均在第 1.5 节显式列出并说明理由。

---

## 〇、架构师的一句话结论

> 用户是**零基础、每周只能给 ~14 小时、但能考前请 5 天假**的上班族。
> 净学时需求 ~1130 h，稳健档供给 ~700 h，**缺口 30%+**。
> 所以本系统的技术核心不是「排满」，而是「**排得完**」——
> **计划生成器 = 供需核算器 + 自动裁剪器 + 时段编排器 + 顺延吸收器**。
> 所有其它功能（打卡、热力图、鼓励语、单词卡、题库）都是为了「让这个被裁剪过的、能完成的计划被持续执行下去」而存在的服务层。

---

## 一、实现方案与技术选型

### 1.1 总体架构

```mermaid
graph TB
    subgraph P["表现层 React 18 + Tailwind 3"]
        A1["pages/ 7 个页面"]
        A2["components/ 15 个组件"]
        A3["copy/strings.ts 全站文案"]
    end
    subgraph S["会话状态 Zustand（仅 UI 态）"]
        S1["useAppStore 路由/弹层/计时器"]
        S2["hooks.ts useLiveQuery 订阅"]
    end
    subgraph D["领域层 纯函数 无 React 无 IO"]
        D1["capacity 供需核算"]
        D2["trim 自动裁剪"]
        D3["plan-generator 计划生成"]
        D4["slot-filler 时段编排"]
        D5["deferral 顺延分摊"]
        D6["settle 日结算/Streak/偏差"]
        D7["quiz 出题判分错题"]
        D8["rewards 鼓励语单词"]
        D9["milestones 关键节点"]
    end
    subgraph L["基础设施"]
        L1["db.ts Dexie / IndexedDB"]
        L2["lib/date 本地时间日期工具"]
        L3["lib/ics 日历导出"]
        L4["lib/copy-guard 文案校验"]
    end
    subgraph W["外壳"]
        W1["sw.js 手写 Service Worker"]
        W2["manifest.webmanifest"]
    end
    A1 --> A2 --> S1
    A1 --> S2 --> L1
    A1 --> D
    D --> L1
    D --> L2
    A3 --> L4
    S1 -.->|"调用"| D
    W1 -.->|"缓存 App Shell"| W2
```

**分层铁律**：

1. `src/domain/**` 全是**纯函数**（输入是普通对象/数组，输出是普通对象/数组），**不 import React、不 import Dexie、不调用 `Date.now()` 之外的副作用**。这样 8 个算法可以直接用 Vitest 在 node 环境单测，不需要 jsdom。
2. `src/db/**` 是**唯一持久化出口**，领域层不直接碰 Dexie。
3. `src/components/**` 不直接读写 Dexie，统一走 `src/store/hooks.ts` 的 `useLiveQuery` 封装。
4. UI 文案**一律**取自 `src/copy/strings.ts`。

### 1.2 技术选型表（每一项都给出「为什么不选 X」）

| 维度 | **选择** | 版本策略 | 为什么选它 | **为什么不选 X** |
|---|---|---|---|---|
| 构建工具 | **Vite** | `^5.4.11` | 冷启动快、配置少、Windows 路径兼容成熟、Rollup 产物可控 | ❌ CRA（已弃用，Node 22 下 react-scripts 报错）；❌ Webpack（配置量 5 倍以上）；❌ Turbopack/Vite 6+（生态插件与 Tailwind 3 的兼容尚未充分验证，本项目求稳不求新） |
| 前端框架 | **React 18** | `^18.3.1` | 生态最广、工程师最熟、`useLiveQuery` 模式成熟 | ❌ React 19（dexie-react-hooks / 部分组件库 peer 依赖未跟上，白担风险）；❌ Vue 3（无实质劣势，但团队既有资产是 React） |
| 语言 | **TypeScript** | `~5.6.3`，`strict: true` | 122 章 + ~1500 任务 + 366 题的数据形态，没有类型必出隐蔽 bug | ❌ 纯 JS（领域算法字段多、联合类型多，纯 JS 不可控） |
| 状态管理 | **Zustand** | `^5.0.2` | 1.2 KB、无 Provider、选择器订阅避免全树重渲染；本项目持久化数据以 Dexie 为源，Zustand 只管「会话态」（路由/弹层/计时器/当前日期） | ❌ Redux Toolkit（样板代码 3 倍，本项目无复杂异步流）；❌ Context + useReducer（多组件高频更新，计时器每秒 tick 会全树重渲染）；❌ 直接 useState 提升（跨页面共享态会散落） |
| 持久化 | **Dexie（IndexedDB）** | `dexie@^4.0.11` + `dexie-react-hooks@^1.1.7` | 容量够（1500 任务 + 366 题 + 351 快照 ≈ 3 MB）、有索引查询、有 `useLiveQuery` 响应式订阅 | ❌ localStorage（5 MB 硬上限 + 同步写入阻塞主线程，PRD 要求「单次写入 < 50ms」）；❌ sql.js/WASM（体积 + 复杂度，收益为零）；❌ 自建 IndexedDB 封装（重复造轮子） |
| 样式 | **Tailwind CSS 3.4** | `^3.4.17` + `postcss@^8.4.49` + `autoprefixer@^10.4.20` | 原子类、无 CSS 命名冲突、暖色主题用 `theme.extend.colors` 一处定义 | ❌ **MUI（PRD 原建议，此处主动偏离）** —— MUI 自带一套 Emotion 运行时样式系统，与 Tailwind 双样式引擎共存会出现**优先级不可预测**、产物 +300 KB、且 PRD 第 7 章的暖色圆角设计 MUI 默认组件并不贴合，改造成本高于手写；❌ Tailwind v4（CSS-first 配置在 Windows + PostCSS 链路上版本差异大，`@theme` 与 `tailwind.config.js` 混用易踩坑，本项目选成熟稳定的 v3 配置方式） |
| 图表 | **手写 SVG / DOM** | 无依赖 | 进度环、偏差仪表、热力图（365 格）、科目进度条全是极简图形，SVG + `div` 网格即可，总计约 350 行 | ❌ recharts（~500 KB、React 18 peer 有告警、且不支持「热力图」这种自定义网格，还得手写）；❌ echarts（~1 MB，彻底超配）；❌ Chart.js（Canvas 在 iOS PWA 上离线字体渲染有差异） |
| 路由 | **react-router-dom** | `^6.28.0` | 7 个页面、需要返回语义与 URL 直达（`/quiz/:taskId`）；v6 稳定、`HashRouter` 模式可规避 PWA 静态托管路径问题 | ❌ 手写 hash 路由（30 行能写，但 `/quiz/:taskId` 参数解析、返回栈都要自己兜，省这点体积不值）；❌ v7（尚在过渡期） |
| 日期 | **date-fns** | `^4.1.0`（按需 import，ESM tree-shaking） | 本地时区语义明确、纯函数、无全局污染；本项目 90% 的日期运算是「加减天 / 格式化 `YYYY-MM-DD` / 判断周末」 | ❌ dayjs（核心包不含 `isSameOrBefore` / `dayOfYear`，要拼 3 个插件，反而更碎）；❌ moment（已停止维护 + 67 KB）；❌ 完全自研（DST、闰年、跨月加减天易出隐蔽 bug，属于典型的「看似简单实则坑多」） |
| PWA | **手写 `manifest.webmanifest` + 手写 `sw.js`** | 无依赖 | 约 130 行完全可控，缓存清单由我们显式列出，构建产物透明 | ❌ **vite-plugin-pwa（PRD 原建议，此处主动偏离）** —— 它内部依赖 workbox-build（原生模块 + 大量传递依赖），在**受限网络 / Windows 权限**下安装与构建失败概率显著更高；且其 `injectManifest` 钩子会把 SW 注入到构建流程，一旦 Node 版本或 Vite 版本不匹配会直接构建失败。本项目对 SW 的需求极简（缓存 App Shell + 离线兜底），手写即可覆盖，不值得引入整条工具链 |
| 测试 | **Vitest** | `^2.1.8`，`environment: 'node'` | 与 Vite 共用配置、启动快；领域层是纯函数，**不需要 jsdom**，省掉一个依赖 | ❌ Jest（要额外 babel/ts-jest 配置，与 ESM 冲突多）；❌ 引入 `@testing-library/react` + jsdom（P0 阶段把预算投在**算法单测**上收益最高，UI 由人工冒烟 + 附录 B 清单覆盖） |
| 图标 | **自绘 SVG + Node 脚本生成 PNG** | 仅用 Node 内置 `zlib` | 见 §1.4 | ❌ sharp / pngjs（原生编译或额外依赖，Windows 上易失败） |
| UI 组件库 | **不引入** | — | 只用到 Button/Card/Badge/Sheet/ProgressBar 5 类基础件，手写 ~150 行 | ❌ MUI（同上）；❌ antd（体积 + 中文默认样式与暖色设计冲突） |
| 拖拽 | **P1 再做，P0 不做** | — | PRD P1-01 才要求拖拽调期 | ❌ dnd-kit（P0 阶段不引入） |

### 1.3 PWA 实现方案（明确决策）

**决策：手写 `public/manifest.webmanifest` + `public/sw.js`，不使用 `vite-plugin-pwa`。**

| 项 | 实现方式 |
|---|---|
| Manifest | `public/manifest.webmanifest`：`display: standalone`、`name/short_name`「会计上岸搭子」、`theme_color #F59E5B`、`background_color #FFFBF5`、`start_url: "./index.html"`、`scope: "./"`、`icons` 声明 SVG（any maskable）+ 192/512 PNG |
| iOS 全屏 | 在 `index.html` `<head>` 加 `<meta name="apple-mobile-web-app-capable" content="yes">`、`apple-mobile-web-app-status-bar-style: default`、`apple-mobile-web-app-title`、`<link rel="apple-touch-icon" href="./icon-180.png">`、`viewport-fit=cover`（配合 `env(safe-area-inset-bottom)` 适配底部 Tab） |
| Service Worker | `public/sw.js`，**不用 workbox**。策略：<br>① `install` → `caches.open(CACHE)` → `addAll(APP_SHELL)`（index.html、icon、manifest）；<br>② `activate` → 清理旧版本缓存（`CACHE` 名带 `__BUILD_VERSION__`）；<br>③ `fetch` → 仅处理 `same-origin` + `GET`：导航请求 `NetworkFirst` 回落 `CacheFirst(index.html)`（离线兜底 SPA 路由）；带 hash 的 `/assets/*` 用 `CacheFirst`（内容哈希即版本）；其余 `NetworkFirst` 失败回缓存 |
| 版本注入 | `vite.config.ts` 用 `define: { __BUILD_VERSION__: JSON.stringify(pkg.version + '.' + Date.now()) }`，`sw.js` 顶部用 `self.__BUILD_VERSION__` 占位——**注意 `public/` 下的文件不参与 Vite 编译**，因此改为：SW 内 `const VERSION = '2026.09.19-01'`，由工程师每次发布手动 +1（简单、零构建风险），并在 `main.tsx` 注册时对比 `registration.active.scriptURL` 触发 `updatefound` 提示 |
| 注册时机 | `src/main.tsx` 中 `if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('./sw.js')` —— **DEV 下不注册**，避免开发期缓存干扰 |
| 离线数据 | 数据全在 IndexedDB，SW 不缓存数据库；离线打卡/做题直接写 IndexedDB，恢复网络无需同步 |
| 添加到主屏幕引导 | iOS Safari 检测（`navigator.standalone === false && /iPhone|iPad/.test(ua)`）→ 首次展示一次性引导卡片，写入 `settings.iosGuideShown` |

**风险提示**：`public/` 下文件 Vite 原样拷贝、不做变量替换，所以 SW 版本号必须手写常量；这是为「零构建风险」付出的可接受代价。

### 1.4 提醒方案（明确决策：四层降级，不依赖 Web Push）

> **前提**：iOS Safari 的 Web Push 需 iOS 16.4+ 且必须先「添加到主屏幕」，即便如此仍依赖 APNs，**在国内网络环境不可靠**。因此**任何一层都不允许成为唯一手段，且任何一层失败都必须静默降级、不弹错、不重复打扰**。

| 层级 | 手段 | 触发方式 | 覆盖场景 | 可靠性 |
|---|---|---|---|---|
| **L0（必做·最可靠）** | 应用内「今日任务卡」全屏弹层 | App 冷启动 + `visibilitychange → visible` 时，若当天有未完成任务且本次会话未展示过 → 立即弹出（≤1s）。当日首次打开必现；关闭后「今日」页顶部保留可折叠常驻任务条 | 桌面 + iOS 全场景 | ⭐⭐⭐⭐⭐ |
| **L1（尽力而为）** | 浏览器 `Notification` API | 用户**主动**点「开启提醒」才请求授权（**首屏不强弹**）。页面存活时，`reminderScheduler` 每分钟 tick，到达「时段开始 − leadMinutes(默认 5)」即 `new Notification(...)`。点击通知 → `location.hash = '#/task/'+taskId` | 桌面 Chrome/Edge 常驻标签页 | ⭐⭐⭐（桌面）/ ⭐（iOS） |
| **L2（iOS 主推）** | `.ics` 日历导出 | 一键生成未来 7/30/90 天的 VEVENT（每个时段一个，含 `VALARM` 提前 5 分钟），导入 iOS 日历后由**系统日历**可靠提醒 | iOS / Google Calendar / Outlook | ⭐⭐⭐⭐⭐ |
| **L3（增强，不可依赖）** | Service Worker `registration.showNotification` | 仅在页面打开且 SW 已激活时，通过 `postMessage` 让 SW 弹通知（比页面内通知在后台标签更稳一点） | 桌面端后台标签 | ⭐⭐ |
| **L4（登记不做）** | Notification Triggers API (`showTrigger`) | 仅 Chrome 支持、需 Origin Trial，**P0 不实现**，在 §11 登记为待确认 | — | — |

**调度器设计**（`src/domain/` 之外，放在 `src/lib/reminder.ts`，约 80 行）：

```
startScheduler():
  tick() 每 60s:
    now = new Date()
    for slot of enabledSlots(today):
      target = parseSlotStart(slot.startTime) - leadMinutes
      if |now - target| < 60s and not notifiedToday[slot.id]:
         notify(task in slot) ; notifiedToday[slot.id] = true
  visibilitychange(visible) -> tick() 立即执行一次
  notifiedToday 存 localStorage，跨刷新保持
```

**诚实告知策略**（写进设置页文案）：「iOS 上网页推送可能收不到，建议用日历导出；打开 App 也会提醒你。」

### 1.5 与 PRD 建议的偏离清单（需主理人知悉）

| # | PRD 建议 | 本架构决策 | 理由 |
|---|---|---|---|
| 1 | 建议技术栈含 **MUI** | **不引入 MUI**，纯 Tailwind + 手写基础组件 | 与 Tailwind 双样式引擎冲突、+300 KB、暖色设计需大幅改造 |
| 2 | 建议 **`vite-plugin-pwa`** | **手写 manifest + sw.js** | workbox 依赖链在受限 Windows 环境的安装/构建失败风险不可接受 |
| 3 | P0-01「122 章每章至少 1 个**基础班看课**任务」 | **改为「每章至少 1 个任务（看课 或 自测）」** | 与 DECISIONS D2「必须自动裁剪」直接冲突。裁剪后的章节降级为「自测代替看课」并进入「先欠着清单」，既满足 122 章全覆盖，又不产生做不完的看课任务 |
| 4 | P0-02 权重公式按「净需学时 ÷ 剩余天数」 | **保留公式，但叠加 D2 的供需上限**：单日投放量 = `min(dailyBudget, Σ slot 容量)`，权重只在 budget 内分配 | 否则稳健档会排出 250 min/天的计划，与 D2「工作日 ~100 min」直接矛盾 |
| 5 | 2.2 默认时段（晨 60 / 午 25 / 晚 90） | **采用 DECISIONS D4**：晨间 80、晚间 A 90、晚间 B 80、午休/通勤**默认关闭** | DECISIONS 优先 |
| 6 | P1-06 题库 ≥600 题 | **P0 目标 366 题（每章 3 题）**；600+ 题放到 P1 | 366 题已是 P0-12 的验收下限（≥360、每章 ≥3），再往上纯属内容工作量，不应阻塞架构交付 |
| 7 | `settings` 镜像 localStorage | **保留**，但只镜像 6 个首屏字段（见 §9.4） | 减少一致性问题 |

---

## 二、关键架构决策（必须先读懂再看代码结构）

### 2.1 决策 A：`dailyBudget`（投放预算）与 `timeSlots`（时间窗）分离

**冲突**：DECISIONS D4 定义工作日时段合计 250 min（晨 80 + 晚A 90 + 晚B 80），而 DECISIONS D2 要求稳健档工作日只投 ~100 min。若直接把 250 min 排满，计划必然崩；若把时段时长改成 100 min，又违背了用户真实的作息窗口。

**解法**：引入两个正交概念。

| 概念 | 含义 | 来源 |
|---|---|---|
| `TimeSlot`（时间窗） | 用户真实可用的**物理时间窗口**（起止时刻 + 容量 + 内容偏好 + 优先级） | DECISIONS D4，设置页可编辑 |
| `dailyBudgetMinutes`（投放预算） | 系统**当天实际排入主线任务的分钟数** | 强度档推导，设置页可调 |

```
weekdayFill = min(dailyBudget.weekday, Σ enabled weekday slots .minutes)
weekendFill = min(dailyBudget.weekend, Σ enabled weekend slots .minutes)
```

**预算在时段间的分配**（`slotWeights`，按档位预设）：

| 档位 | weekday budget | 分配权重（晚A : 晨间 : 晚B） | weekend budget | 分配权重（上午 : 下午 : 晚间） | 周均 |
|---|---|---|---|---|---|
| `steady`（**默认**） | **100 min** | 0.55 : 0.30 : 0.15 → **55 / 30 / 15** | **150 min** | 0.60 : 0.40 → **90 / 60** | ≈ 13.3 h |
| `standard` | 175 min | 0.50 : 0.30 : 0.20 → 88 / 53 / 35 | 300 min | 0.50 : 0.50 → 150 / 150 | ≈ 24.6 h |
| `sprint` | 220 min | 0.45 : 0.25 : 0.30 → 99 / 55 / 66 | 360 min | 0.50 : 0.35 : 0.15 → 180 / 126 / 54 | ≈ 30.7 h |

分配后逐个 `clamp` 到 `slot.minutes` 上限，剩余额度按优先级回补给仍有余量的时段；**任何时段若分得 < 20 min 则整体跳过**（不排 10 分钟这种无意义碎片）。

> 稳健档工作日示例：晚间 A 排 **55 min**（网课 1 讲 + 笔记），晨间排 **30 min**（法条/分录口诀/错题回看/单词），晚间 B 排 **15 min**（5 题速测）。完全符合 D4「晚间 A 是主力、晨间是记忆型、晚间 B 是习题」的语义，也符合 D2 的 100 min。

### 2.2 决策 B：「加餐任务」（bonus）——把剩余的 150 min 变成惊喜而不是压力

工作日时段总容量 250 min，只投 100 min，剩下 150 min 怎么办？

- **不排任务**（浪费，且用户真有空时无处可学） ❌
- **排进主线**（违背 D2） ❌
- ✅ **排为 `task.isBonus = true` 的「加餐」任务**：

| 属性 | 行为 |
|---|---|
| 是否计入当日计划总量 | ❌ 否 |
| 是否计入欠账 / 触发顺延 | ❌ 否 |
| 是否计入完成率分母 | ❌ 否 |
| 完成后是否计入「已完成学时」 | ✅ 是（正向惊喜） |
| UI 展示 | 今日页「今天还有空？可以加餐」折叠区，灰色虚线边框，文案「多学一点当然好，不学也完全没关系」 |

这是把「供需缺口」从**压力源**转成**正向可选**的关键设计。

### 2.3 决策 C：供需核算 → 自动裁剪，是计划生成的第一步而不是最后一步

PRD 附录 A 的伪代码把「可行性体检」放在第 8 步（生成完再检查）。**本架构把它提到第 1 步**，因为稳健档下缺口 30%+，先生成再检查 = 生成一份必然崩的计划再重来。

```
generatePlan():
  1. supply  = computeSupply()      // 供给：按 dailyBudget + 例外日 累加
  2. demand  = computeDemand()      // 需求：Σ 章节 estMinutes + 中级差异 + 复习/自测开销
  3. report  = checkFeasibility()   // ratio = supply / demand
  4. if ratio < 1.05:  trimPlan()   // 迭代裁剪，直到 ratio >= 1.05 或无可裁
  5. 用裁剪后的「章节-阶段-讲次」序列走正常的四阶段编排
  6. 返回 { tasks, trimReport, feasibilityReport }
```

### 2.4 决策 D：P4 冲刺期（8/30–9/3）是「计划内的特区」

DECISIONS D3 说这 5 天豁免「单日增量 ≤45 min」与「不占用休息日」。架构上把它做成**一等公民**：

| 字段 | 取值 |
|---|---|
| `DayType` 新增枚举值 | `'crash'` |
| 日期区间 | 2027-08-30 → 2027-09-03（存 `exception_days`，`type: 'crash'`, `ratio: 1`） |
| 每日预算 | **360 min（6 h）**，不受强度档 budget 约束 |
| 科目范围 | **仅 `intermediate-*` 三科**（中级搭便车，不学新章节） |
| 任务类型 | 仅 `MOCK`（机考模拟）/ `REVIEW`（高频速记）/ `QUIZ`（主观题专项） |
| 顺延约束 | 分摊时 `limit = cap × 1.0`（翻倍亦可），且不跳过该日 |
| 例外 | 若用户未确认请假 → 该区间退化为普通日期（设置页开关 `settings.crashLeaveConfirmed`） |

### 2.5 决策 E：认知难度与时段绑定（DECISIONS D4 硬约束的落地）

`Chapter` 增加 `cognitive: 'high' | 'normal'` 与 `memoryHeavy: boolean`，由 `src/domain/constants.ts` 的 `resolveSlotPreference(chapter)` 在 seed 时计算并固化：

| 判定 | 规则 |
|---|---|
| `cognitive = 'high'` | 命中 `HIGH_COGNITIVE_KEYWORDS`（长期股权投资、金融工具、合并报表、企业合并、期权价值评估、企业价值评估、所得税、租赁、股份支付、金融资产）**或**（`subjectId ∈ {cpa-accounting, cpa-finance}` 且 `importance >= 4`） |
| `memoryHeavy = true` | `subjectId` 含 `law` 或 `module ∈ {法条, 税收征管, 财政法律制度}` |
| `slotPreference` | `high` → `weekday-evening-a`（**固定，不可排晨间**）<br>`memoryHeavy` → `weekday-morning`<br>其余 → `any` |

`slot-filler` 在选任务时**先按 slotPreference 过滤候选**，再按科目权重挑选。P0-02 验收标准「注会会计/财管在**工作日晨间**出现概率 > 60%」与 D4 冲突 —— **以 D4 为准**（高认知章节排晚间 A），QA 验收时应改为「注会会计/财管在**晚间 A** 出现概率 > 60%」，已列入 §11 待确认。

---

## 三、完整文件清单

> 统计：**逻辑 / UI 源文件 48 个**（下表 `src/**` 非 `data/` 部分）+ **种子数据文件 13 个** + **配置与静态文件 13 个** + **测试文件 8 个** = **82 个文件**。
> 需要工程师编写**业务逻辑**的源文件为 48 个，落在 35–50 的目标区间内；`src/data/**` 是纯内容（章节目录 + 题库），可按科目分批并行填充。

### 3.1 根目录 / 配置 / 静态资源（13 个）

| 相对路径 | 职责 | 预估行数 |
|---|---|---|
| `package.json` | 依赖声明与 `dev/build/preview/test` 脚本 | 45 |
| `tsconfig.json` | TS 严格模式配置，`paths: { "@/*": ["src/*"] }` | 45 |
| `tsconfig.node.json` | 给 `vite.config.ts` 用的独立配置 | 12 |
| `vite.config.ts` | React 插件 + `@` 别名 + base `'./'` + build target | 40 |
| `tailwind.config.js` | Tailwind **v3** 配置：暖色主题、`content` glob、**必须用正斜杠路径** | 45 |
| `postcss.config.js` | `{ plugins: { tailwindcss: {}, autoprefixer: {} } }`（v3 写法） | 8 |
| `index.html` | 入口 HTML：UTF-8 meta、iOS 全屏 meta、apple-touch-icon、theme-color | 50 |
| `.gitignore` | `node_modules` / `dist` / `*.local` | 15 |
| `README.md` | 安装（**指定受管 Node 路径**）、构建、测试、PWA 说明 | 70 |
| `public/manifest.webmanifest` | PWA 清单：standalone、暖色主题、图标声明 | 40 |
| `public/sw.js` | 手写 Service Worker（App Shell 预缓存 + NetworkFirst/CacheFirst） | 100 |
| `public/icon.svg` | 应用图标源文件（橙底 + 白色对勾/账本图形） | 25 |
| `scripts/gen-icons.mjs` | 仅用 Node 内置 `zlib` 把矢量图形光栅化为 `icon-192/512/180.png` | 95 |

### 3.2 `src` 根与基础设施（3 + 1 + 5 + 3 = 12 个）

| 相对路径 | 职责 | 预估行数 |
|---|---|---|
| `src/main.tsx` | React 挂载、SW 注册（仅 PROD）、dev 模式文案自检 | 45 |
| `src/App.tsx` | 路由表、AppShell 包裹、启动时 `settleUntilYesterday()` + L0 今日卡 | 95 |
| `src/index.css` | Tailwind 三条指令 + 暖色 CSS 变量 + iOS 安全区 + 动画 keyframes | 95 |
| `src/types.ts` | **全部领域类型定义**（实体 + 枚举 + 算法输入输出），单一真源 | 330 |
| `src/lib/date.ts` | 本地时间日期工具：`todayKey()` / `addDays()` / `eachDate()` / `isWeekend()` / `parseSlotTime()` | 155 |
| `src/lib/random.ts` | 种子随机数（mulberry32）+ `pickWithoutRepeat(pool, recentIds, n)` | 65 |
| `src/lib/ics.ts` | `.ics` 生成：`CRLF`、**按 75 字节折叠中文**、稳定 UID、`VALARM` | 145 |
| `src/lib/copy-guard.ts` | 文案负面清单扫描器（dev 运行 + 测试断言） | 65 |
| `src/lib/format.ts` | `分钟 → "1 小时 20 分钟"`、百分比、倒计时文案 | 75 |
| `src/db/db.ts` | Dexie schema（20 张表）、版本迁移、索引定义 | 135 |
| `src/db/seed.ts` | 首次安装写入：考试/科目/章节/题库/单词/鼓励语/节点/时段；幂等 | 165 |
| `src/db/backup.ts` | 导出全量 JSON / 导入恢复（含版本校验与冲突策略） | 115 |

### 3.3 领域层 `src/domain`（10 个，**纯函数，无 React / 无 Dexie**）

| 相对路径 | 职责 | 预估行数 |
|---|---|---|
| `src/domain/constants.ts` | 阶段配比、强度预设、`HIGH_COGNITIVE_KEYWORDS`、放弃优先级、`resolveSlotPreference()` | 185 |
| `src/domain/capacity.ts` | **供需核算**：`computeSupply()` / `computeDemand()` / `checkFeasibility()` | 155 |
| `src/domain/trim.ts` | **自动裁剪**：迭代裁剪到 `ratio ≥ 1.05`，产出 `TrimReport` | 205 |
| `src/domain/plan-generator.ts` | **计划生成器主流程**：阶段切分 → 章节序列 → 逐日编排 → 写库 | 330 |
| `src/domain/slot-filler.ts` | **时段编排**：预算分配 + 权重选科 + 内容匹配 + 讲次切分 | 225 |
| `src/domain/deferral.ts` | **顺延分摊**：水填充分摊 + 四级放弃 + 雪崩保护 + 补卡回滚 | 265 |
| `src/domain/settle.ts` | **日结算**：欠账判定 + `Streak` + 偏差 + 快照写入（幂等） | 225 |
| `src/domain/quiz.ts` | 抽题、判分（多选漏选 0 分）、错题本、艾宾浩斯 D+1/D+3/D+7 | 205 |
| `src/domain/rewards.ts` | 鼓励语抽取（15 天不重复）、单词卡抽取（30 天不重复） | 95 |
| `src/domain/milestones.ts` | 12+ 关键节点生成与 T-7/T-1 提醒任务插入 | 95 |

### 3.4 状态层 `src/store`（2 个）

| 相对路径 | 职责 | 预估行数 |
|---|---|---|
| `src/store/useAppStore.ts` | Zustand：仅会话态（当前路由/弹层/计时器/选中日期/通知授权态） | 95 |
| `src/store/hooks.ts` | `useTodayTasks()` / `useDailyPlan(date)` / `useSubjects()` / `useProgress()` / `useSettings()` 等 `useLiveQuery` 封装 | 165 |

### 3.5 组件层 `src/components`（15 个）

| 相对路径 | 职责 | 预估行数 |
|---|---|---|
| `src/components/layout/AppShell.tsx` | 页面骨架：移动端底部 4 Tab；≥1280px 自动双栏 | 135 |
| `src/components/ui/Basics.tsx` | `Button` / `Card` / `Badge` / `ProgressBar` / `Sheet` / `Segmented` | 155 |
| `src/components/task/TaskCard.tsx` | 当前时段任务卡：科目徽章 + 章节 + 东奥课程线索 + CTA | 165 |
| `src/components/task/TodayTaskModal.tsx` | **L0 全屏今日任务卡**（P0-08），打开即弹 | 135 |
| `src/components/task/DeferNotice.tsx` | 无责备顺延提示条 + 「昨天补打卡」入口（P0-11） | 125 |
| `src/components/task/TimerButton.tsx` | 正计时器，基于 `startedAt` 时间戳（切后台不中断，P1-03 基础） | 95 |
| `src/components/quiz/QuizRunner.tsx` | 一屏一题答题器，支持上一题改答案 | 175 |
| `src/components/quiz/QuizResult.tsx` | 判分结果页：X/Y、逐题对错、解析（默认展开） | 145 |
| `src/components/reward/CheckInSuccessOverlay.tsx` | 打卡成功全屏页：鼓励语大字 + 摘要 + 单词卡 | 165 |
| `src/components/reward/WordCard.tsx` | 单词卡（单词/音标/词性/释义/中英例句/记忆提示） | 85 |
| `src/components/progress/Gauges.tsx` | 手写 SVG：总进度环 + 偏差仪表 | 145 |
| `src/components/progress/Heatmap.tsx` | 365 格热力图（DOM 网格，5 档色阶，点击查看当日明细） | 145 |
| `src/components/progress/SubjectCard.tsx` | 科目卡：进度条 + 章节 x/y + 阶段标签 + 距考天数 | 95 |
| `src/components/plan/PlanViews.tsx` | 四阶段时间轴 + 本周 7 列网格 + 关键节点时间轴 | 155 |
| `src/components/plan/ChapterDrawer.tsx` | 章节抽屉：学时/阶段/正确率/错题数（P1-02） | 115 |

### 3.6 页面层 `src/pages`（7 个）

| 相对路径 | 职责 | 预估行数 |
|---|---|---|
| `src/pages/OnboardingPage.tsx` | 4 步引导（选考试 / 确认日期 / 设时段 / 选档位）+ 生成动画 | 185 |
| `src/pages/TodayPage.tsx` | 今日打卡主页：任务卡 + 今日清单 + 加餐区 + 进度条 | 205 |
| `src/pages/PlanPage.tsx` | 计划总览：阶段条 + 周网格 + 8 科目卡 + 节点时间轴 | 175 |
| `src/pages/ProgressPage.tsx` | 进度页：进度环 + Streak + 偏差 + 热力图 + 先欠着清单 | 185 |
| `src/pages/QuizPage.tsx` | `/quiz/:taskId` 路由壳，组合 QuizRunner / QuizResult | 95 |
| `src/pages/SettingsPage.tsx` | 设置：日期节点 / 时段 / 档位 / 提醒 / 题库 / 数据备份 | 225 |
| `src/pages/WrongQuestionsPage.tsx` | 错题本：按科目筛选 + 重练（P0-15） | 125 |

### 3.7 文案层 `src/copy`（2 个）

| 相对路径 | 职责 | 预估行数 |
|---|---|---|
| `src/copy/strings.ts` | **全部面向用户文案常量**（分组导出，`as const`） | 225 |
| `src/copy/copy-rules.ts` | `NEGATIVE_WORDS` / `RECOMMENDED_PHRASES` / `assertCleanCopy()` | 95 |

### 3.8 种子数据 `src/data`（13 个，**纯内容，可并行填充**）

| 相对路径 | 职责 | 预估行数 |
|---|---|---|
| `src/data/config.ts` | 3 场考试 + 8 科目 + 5 网课阶段 + 默认时段模板 + 12 关键节点 + 3 档强度预设 | 270 |
| `src/data/chapters.ts` | **122 个章节**（8 科，含 `importance`/`level`/`estMinutes`/`cognitive`） | 205 |
| `src/data/encouragements.ts` | PRD 9.1 的 **24 条鼓励语**（带 `tone`） | 65 |
| `src/data/words.ts` | PRD 9.2 的 **26 张单词卡** | 75 |
| `src/data/questions/index.ts` | 题库聚合导出 + `QUESTION_STATS` 自检（计数/每章 ≥3/解析非空） | 45 |
| `src/data/questions/q-primary-practice.ts` | 初级会计实务 · 10 章 × 3 = **30 题** | 150 |
| `src/data/questions/q-primary-law.ts` | 经济法基础 · 8 章 × 3 = **24 题** | 125 |
| `src/data/questions/q-inter-accounting.ts` | 中级会计实务 · 25 章 × 3 = **75 题** | 340 |
| `src/data/questions/q-inter-finance.ts` | 中级财务管理 · 10 章 × 3 = **30 题** | 150 |
| `src/data/questions/q-inter-law.ts` | 中级经济法 · 7 章 × 3 = **21 题** | 115 |
| `src/data/questions/q-cpa-accounting.ts` | 注会会计 · 30 章 × 3 = **90 题** | 400 |
| `src/data/questions/q-cpa-finance.ts` | 注会财管 · 20 章 × 3 = **60 题** | 275 |
| `src/data/questions/q-cpa-law.ts` | 注会经济法 · 12 章 × 3 = **36 题** | 175 |
| | **题库合计** | **366 题** |

### 3.9 测试 `tests`（8 个）

| 相对路径 | 覆盖的验收项 |
|---|---|
| `tests/capacity.test.ts` | 供需核算数值正确性（steady 档供给 ≈ 700 h） |
| `tests/plan-generator.test.ts` | P0-01 / P0-02 / P0-03 / P0-05 / P0-06 / P0-07 |
| `tests/deferral.test.ts` | P0-18（120 min 用例）/ P0-19（300 min 用例）/ P0-20 |
| `tests/settle.test.ts` | P0-17 部分完成判定 + `lastSettledDate` 幂等 + Streak |
| `tests/streak.test.ts` | P0-22 Streak 与偏差计算（含 rest 日跳过） |
| `tests/quiz.test.ts` | P0-13 / P0-14 / P0-15 / P0-16 |
| `tests/ics.test.ts` | P0-10：UID 稳定、VALARM、CRLF、75 字节折叠 |
| `tests/copy-guard.test.ts` | P0-24：全站文案负面清单零命中 |

---

## 四、数据结构与接口设计

### 4.1 核心类型定义（`src/types.ts` 摘要）

> 以下为**设计说明用**的类型片段，工程师直接以此为 `src/types.ts` 的骨架。

```ts
/* ============ 基础别名 ============ */
export type DateKey = string;                 // 'YYYY-MM-DD'，本地时间，全项目唯一日期键
export type IsoTs   = string;                 // '2026-09-19T10:20:30.000Z'
export type ExamLevel = 'primary' | 'intermediate' | 'cpa';
export type Intensity = 'steady' | 'standard' | 'sprint';
export type TaskType  = 'VIDEO' | 'QUIZ' | 'REVIEW' | 'WORD' | 'MOCK';
export type TaskStatus = 'pending' | 'in_progress' | 'done' | 'partial' | 'dropped' | 'deferred';
export type DayType = 'weekday' | 'weekend' | 'rest' | 'holiday' | 'overtime' | 'crash';
export type SlotId =
  | 'weekday-morning' | 'weekday-lunch' | 'weekday-commute'
  | 'weekday-evening-a' | 'weekday-evening-b'
  | 'weekend-morning' | 'weekend-afternoon' | 'weekend-evening';
export type StageId = 'preview' | 'basic' | 'exercise' | 'sprint' | 'mock';
export type ChapterLevel = 'master' | 'familiar' | 'know';      // 掌握 / 熟悉 / 了解
export type Cognitive = 'high' | 'normal';

/* ============ 配置类实体 ============ */
export interface Settings {
  id: 'singleton';
  userName: string;
  intensity: Intensity;
  /** 每日主线投放预算（分钟）。默认 steady: weekday 100 / weekend 150 */
  dailyBudgetMinutes: { weekday: number; weekend: number };
  crashLeaveConfirmed: boolean;               // D3：8/30–9/3 是否请假
  quizCountPerChapter: number;                // 3 | 5 | 8
  deferWindowDays: number;                    // 3 | 7 | 14
  deferMaxMinutesPerDay: number;              // 45
  deferMaxRatioPerDay: number;                // 0.3
  reviewIntervals: number[];                  // [1,3,7]
  wrongToMasterCount: number;                 // 2
  notificationEnabled: boolean;
  notificationLeadMinutes: number;            // 5
  wordCountPerCheckIn: number;                // 1–2
  lunchSlotEnabled: boolean;                  // D4：午休默认关闭
  commuteSlotEnabled: boolean;                // D4：通勤默认关闭
  lastSettledDate?: DateKey;                  // 幂等结算游标
  careModeUntil?: DateKey;                    // 雪崩保护截止日
  consecutiveDebtDays: number;                // 连续欠账天数
  lastBackupAt?: IsoTs;
  planGeneratedAt?: IsoTs;
  planVersion: number;
  onboardingDone: boolean;
  iosGuideShown: boolean;
  createdAt: IsoTs; updatedAt: IsoTs;
}

export interface Exam {
  id: 'primary' | 'intermediate' | 'cpa';
  name: string; level: ExamLevel;
  startDate: DateKey; endDate: DateKey;
  isEstimated: boolean; estimatedBasis: string; officialSourceUrl?: string;
}

export interface Subject {
  id: string;                     // 'cpa-accounting'
  examId: string; name: string; fullName: string;
  difficulty: 1|2|3|4|5;
  chapterCount: number;
  plannedHours: number;           // 单科建议总学时（重叠前）
  netHours: number;               // 去重后净学时（中级三科为"差异补漏"学时）
  overlapWith?: string; overlapRatio?: number;
  color: string; enabled: boolean; order: number;
}

export interface Chapter {
  id: string;                     // 'cpa-accounting-ch13'
  subjectId: string; index: number; title: string;
  importance: 1|2|3|4|5;          // 星级，用于优先级与题库配额
  level: ChapterLevel;            // 降级顺序依据：know 最先放弃
  estMinutes: number;             // 基础班预计分钟
  module?: string;
  isKeyChapter: boolean;
  cognitive: Cognitive;           // high → 固定排晚间 A
  memoryHeavy: boolean;           // true → 优先排晨间
  slotPreference: SlotId | 'any'; // seed 时由 resolveSlotPreference() 固化
}

export interface CourseStage {
  id: StageId; name: string; order: 1|2|3|4|5;
  timeRatio: number;              // 0.05 / 0.55 / 0.25 / 0.10 / 0.05
  canDefer: boolean;              // sprint/mock = false
  canTrim: boolean;               // mock/sprint 不可裁剪，只可压缩配比
  dongaoNameHint: string;
}

export interface TimeSlot {
  id: SlotId; name: string; dayType: 'weekday' | 'weekend';
  startTime: string;              // '06:30'
  endTime: string;                // '07:50'
  minutes: number;
  enabled: boolean;
  priority: number;               // 1=最高，用于预算回补顺序
  weight: number;                 // 预算分配权重（见 2.1）
  allowedTypes: TaskType[];       // 碎片时段只允许 REVIEW/QUIZ/WORD
  preferTrait?: 'highCognitive' | 'memory' | 'drill';
  contentHint: string;
}

export interface Milestone {
  id: string; examId: string;
  type: 'register'|'pay'|'admission'|'exam'|'score';
  name: string; startDate: DateKey; endDate?: DateKey;
  isEstimated: boolean; reminderDays: number[]; note?: string;
}

export interface ExceptionDay {
  date: DateKey;
  type: 'rest' | 'overtime' | 'holiday' | 'crash';
  ratio: number;                  // rest 0 / holiday 0.4 / overtime 0.5 / crash 1
  note?: string;
}

/* ============ 计划与执行 ============ */
export interface Task {
  id: string; date: DateKey; slotId: SlotId;
  subjectId: string; chapterId?: string; stageId: StageId;
  type: TaskType; title: string;
  courseName?: string;            // '注会《会计》基础精讲班'
  lessonNo?: number; lessonRange?: string;   // '第4讲（约45分钟）'
  plannedMinutes: number; completedMinutes: number;
  status: TaskStatus; priority: 1|2|3|4|5;
  isBonus: boolean;               // 加餐任务：不结算、不顺延、不计分母
  isDeferredFrom?: string;
  questionIds?: string[];
  planVersion: number;
  checkedInAt?: IsoTs;
  createdAt: IsoTs; updatedAt: IsoTs;
}

export interface DailyPlan {
  id: DateKey; date: DateKey; dayType: DayType;
  totalPlannedMinutes: number;    // 主线（不含 bonus）
  totalCompletedMinutes: number;
  bonusPlannedMinutes: number; bonusCompletedMinutes: number;
  status: 'pending'|'partial'|'done'|'rest';
  checkInCount: number;
  isStreakDay: boolean;
  deferInMinutes: number; deferOutMinutes: number;
}

export interface CheckIn {
  id: string; date: DateKey;      // 补打卡时填【原日期】
  slotId: SlotId; taskId?: string;
  minutes: number;
  type: 'normal' | 'makeup'; makeupForDate?: DateKey;
  checkedInAt: IsoTs;
  wordIds: string[]; encouragementId: string; note?: string;
}

export interface Deferral {
  id: string; fromDate: DateKey; fromTaskId: string;
  minutes: number; windowEndDate: DateKey;
  distribution: { date: DateKey; minutes: number }[];
  droppedTaskIds: string[];
  status: 'active' | 'reverted' | 'closed';
  createdAt: IsoTs;
}

export interface ProgressSnapshot {
  date: DateKey;
  completedMinutes: number; plannedMinutes: number;
  completionRate: number;         // → 热力图 5 档色阶
  checkInCount: number; streakDays: number;
  totalCompletedHours: number; plannedCumulativeHours: number;
  deviationDays: number;
}

/* ============ 题库 ============ */
export interface Question {
  id: string; subjectId: string; chapterId: string;
  type: 'single' | 'multiple' | 'judge';
  stem: string;
  options: { key: string; text: string }[];
  answer: string[];
  explanation: string;            // 必填，≥30 字
  difficulty: 1|2|3|4|5;
  tags: string[];
  applicableYear: number;         // 2026
  isHighFrequency: boolean;
}
export interface QuizAttempt {
  id: string; taskId?: string; chapterId: string; date: DateKey;
  questionIds: string[]; correctCount: number; totalCount: number;
  durationSec: number;
  source: 'chapter' | 'wrong' | 'mock' | 'quick';
}
export interface QuizAnswer {
  id: string; attemptId: string; questionId: string;
  userAnswer: string[]; isCorrect: boolean; answeredAt: IsoTs;
}
export interface WrongQuestion {
  id: string; questionId: string; subjectId: string; chapterId: string;
  wrongCount: number; correctStreak: number;
  firstWrongAt: IsoTs; lastWrongAt: IsoTs;
  nextReviewDate: DateKey; mastered: boolean;
}

/* ============ 激励内容 ============ */
export interface Encouragement { id: string; text: string; tone: 'gentle'|'warm'|'cheer'|'rest'; lastShownAt?: IsoTs; }
export interface Word {
  id: string; word: string; phonetic: string; pos: string; meaning: string;
  exampleEn: string; exampleCn: string; tip?: string;
  level: 'CET4'|'CET6'; lastShownAt?: IsoTs;
}

/* ============ 算法输入输出 ============ */
export interface SupplyReport {
  totalSupplyMinutes: number; byPhase: Record<string, number>;
  byDate: Record<DateKey, number>;
}
export interface DemandReport {
  totalDemandMinutes: number; bySubject: Record<string, number>;
  byPhase: Record<string, number>;
}
export interface FeasibilityReport {
  supplyMinutes: number; demandMinutes: number;
  ratio: number;                  // supply / demand
  feasible: boolean;              // ratio >= 1.05
}
export interface TrimReport {
  ratioBefore: number; ratioAfter: number;
  degradedChapterIds: string[];   // 降级为「自测代替看课」
  compressedStages: { stageId: StageId; fromRatio: number; toRatio: number }[];
  subjectAllocations: { subjectId: string; keepRatio: number; hours: number }[];
  reducedLessonCount: number;
  message: string;                // 温和告知文案（取自 copy/strings.ts）
}
export interface PlanResult {
  tasks: Task[]; dailyPlans: DailyPlan[];
  feasibility: FeasibilityReport; trim: TrimReport;
  generatedAt: IsoTs; planVersion: number;
}
export type Result<T> = { ok: true; data: T } | { ok: false; error: string };
```

### 4.2 类图（Mermaid）

```mermaid
classDiagram
    class Settings {
        +String id
        +Intensity intensity
        +Number weekdayBudget
        +Number weekendBudget
        +Boolean crashLeaveConfirmed
        +Number deferWindowDays
        +Number deferMaxMinutesPerDay
        +Number deferMaxRatioPerDay
        +DateKey lastSettledDate
        +DateKey careModeUntil
        +Number consecutiveDebtDays
        +Number planVersion
        +Boolean onboardingDone
    }
    class Exam {
        +String id
        +ExamLevel level
        +DateKey startDate
        +DateKey endDate
        +Boolean isEstimated
    }
    class Subject {
        +String id
        +String examId
        +Number difficulty
        +Number chapterCount
        +Number plannedHours
        +Number netHours
        +String overlapWith
        +Number overlapRatio
        +Boolean enabled
    }
    class Chapter {
        +String id
        +String subjectId
        +Number index
        +String title
        +Number importance
        +ChapterLevel level
        +Number estMinutes
        +Boolean isKeyChapter
        +Cognitive cognitive
        +Boolean memoryHeavy
        +String slotPreference
    }
    class CourseStage {
        +StageId id
        +Number order
        +Number timeRatio
        +Boolean canDefer
        +Boolean canTrim
    }
    class TimeSlot {
        +SlotId id
        +String dayType
        +String startTime
        +String endTime
        +Number minutes
        +Boolean enabled
        +Number priority
        +Number weight
        +TaskType[] allowedTypes
        +String preferTrait
    }
    class Task {
        +String id
        +DateKey date
        +SlotId slotId
        +String subjectId
        +String chapterId
        +StageId stageId
        +TaskType type
        +Number plannedMinutes
        +Number completedMinutes
        +TaskStatus status
        +Number priority
        +Boolean isBonus
        +String isDeferredFrom
    }
    class DailyPlan {
        +DateKey date
        +DayType dayType
        +Number totalPlannedMinutes
        +Number totalCompletedMinutes
        +Number checkInCount
        +Boolean isStreakDay
        +Number deferInMinutes
        +Number deferOutMinutes
    }
    class CheckIn {
        +String id
        +DateKey date
        +Number minutes
        +String type
        +DateKey makeupForDate
        +String[] wordIds
        +String encouragementId
    }
    class Deferral {
        +String id
        +DateKey fromDate
        +Number minutes
        +DateKey windowEndDate
        +Distribution[] distribution
        +String[] droppedTaskIds
        +String status
    }
    class Question {
        +String id
        +String chapterId
        +String type
        +String stem
        +Option[] options
        +String[] answer
        +String explanation
        +Number applicableYear
    }
    class WrongQuestion {
        +String questionId
        +Number wrongCount
        +Number correctStreak
        +DateKey nextReviewDate
        +Boolean mastered
    }
    class Encouragement {
        +String text
        +String tone
        +IsoTs lastShownAt
    }
    class Word {
        +String word
        +String phonetic
        +String meaning
        +String exampleEn
        +String exampleCn
        +IsoTs lastShownAt
    }
    class ProgressSnapshot {
        +DateKey date
        +Number completionRate
        +Number streakDays
        +Number deviationDays
    }
    class Milestone {
        +String examId
        +String type
        +DateKey startDate
        +Number[] reminderDays
    }
    class ExceptionDay {
        +DateKey date
        +String type
        +Number ratio
    }

    class CapacityService {
        +computeSupply(settings, slots, exceptions, range) SupplyReport
        +computeDemand(subjects, chapters, stages) DemandReport
        +checkFeasibility(supply, demand) FeasibilityReport
    }
    class TrimService {
        +trim(intensity, demand, supply) TrimReport
        +applyAllocation(subjects, ratios) void
        +degradeChapters(chapters, order) String[]
    }
    class PlanGenerator {
        +generate(ctx) PlanResult
        +buildChapterSequence(ctx) ChapterTask[]
        +splitLessons(chapter, stage) Lesson[]
    }
    class SlotFiller {
        +allocateBudget(budget, slots) Map
        +pickSubjects(date, subjects, budget) Allocation[]
        +fillSlot(slot, allocation) Task[]
        +insertReviewTasks(date) Task[]
    }
    class DeferralService {
        +distribute(fromDate, debt, ctx) Deferral
        +dropByPriority(tasks, minutes) String[]
        +revertOnMakeup(fromDate) void
        +enterCareMode(settings) void
    }
    class SettleService {
        +settleUntilYesterday() Result
        +settleDay(date) Result
        +computeStreak(plans) Number
        +computeDeviation(snapshots) Number
    }
    class QuizService {
        +pickQuestions(chapterId, count) Question[]
        +grade(attempt, answers) QuizResult
        +updateWrongBook(answers) void
        +scheduleEbbinghaus(wrong) DateKey[]
    }
    class RewardService {
        +pickEncouragement() Encouragement
        +pickWords(n) Word[]
    }
    class MilestoneService {
        +generateMilestones(exams) Milestone[]
        +insertReminders(date, milestones) Task[]
    }
    class IcsExporter {
        +buildIcs(tasks, range) String
    }
    class ReminderScheduler {
        +start() void
        +tick() void
        +notify(task) void
    }
    class DbLayer {
        +seed() void
        +exportBackup() String
        +importBackup(json) Result
    }

    Settings ..> CapacityService : "提供 budget/档位"
    Exam "1" --o "3" Milestone : generates
    Exam "1" --o "8" Subject : contains
    Subject "1" --o "122" Chapter : contains
    Subject "1" --o "5" CourseStage : configuredBy
    Chapter "1" --o "N" Task : splitInto
    Chapter "1" --o "3" Question : hasBank
    TimeSlot "1" --o "N" Task : hosts
    Task "N" --o "1" DailyPlan : belongsTo
    DailyPlan "1" --o "N" CheckIn : recordedBy
    CheckIn "1" --o "2" Word : grants
    CheckIn "1" --o "1" Encouragement : grants
    DailyPlan "1" --o "1" ProgressSnapshot : snapshots
    Task "1" --o "0..1" Deferral : mayCascade
    Question "1" --o "0..1" WrongQuestion : ifWrong
    WrongQuestion "1" --o "N" Task : generatesReview
    ExceptionDay ..> DailyPlan : overridesCapacity

    CapacityService ..> TrimService : ratio 1.05
    TrimService ..> PlanGenerator : trimmedSequence
    PlanGenerator ..> SlotFiller : perDay
    SlotFiller ..> Task : creates
    SettleService ..> DeferralService : debtMinutes
    DeferralService ..> Task : reschedules
    QuizService ..> WrongQuestion : updates
    MilestoneService ..> Task : inserts
    PlanGenerator ..> DbLayer : persists
    SettleService ..> DbLayer : persists
    ReminderScheduler ..> Task : reads
    IcsExporter ..> Task : reads
```

---

## 五、核心算法设计（技术核心）

### 5.1 时段与投放模型（回顾）

| 输入 | 说明 |
|---|---|
| `TimeSlot[]` | 8 个时段（D4 默认：晨 80 / 晚A 90 / 晚B 80 / 午休 25 关 / 通勤 0 关 / 周末上午 150 / 周末下午 150 / 周末晚 60 关） |
| `dailyBudgetMinutes` | 主线投放预算（steady: 100 / 150） |
| `ExceptionDay[]` | rest(0) / holiday(0.4) / overtime(0.5) / crash(1) |

```
dayCapacity(date)   = Σ(enabled slots of that dayType).minutes     // 物理容量
dayBudget(date)     = dailyBudget[dayType] * ratioOf(exception)     // 主线预算
                      若 dayType = 'crash' → 固定 360（D3 特区）
dayFill(date)       = min(dayBudget, dayCapacity)
dayBonusCapacity    = dayCapacity - dayFill                          // → 加餐任务
```

### 5.2 供需核算 `capacity.ts`

```
function computeSupply(settings, slots, exceptions, range /* [startDate, endDate] */):
  total = 0
  for d in eachDate(range.startDate, range.endDate):
    t = dayTypeOf(d, exceptions)             // weekday/weekend/rest/holiday/overtime/crash
    if t == 'rest':  byDate[d] = 0; continue
    c = dayFill(d)
    byDate[d] = c; total += c
    byPhase[phaseOf(d)] += c
  return { totalSupplyMinutes: total, byPhase, byDate }

function computeDemand(subjects, chapters, stages):
  // 需求 = Σ 章节基础班分钟（已含阶段配比） + 中级差异 + 复习/自测/单词开销
  for s in subjects where enabled:
    base = Σ(chapter.estMinutes for chapter in s)          // 单科基础班总量
    // estMinutes 已按 importance 加权并归一化到 plannedHours*60*ratio('basic')
    demand[s.id] = base / stageRatio('basic')               // 还原为含全部阶段的总学时
                 + (s.examId == 'intermediate' ? s.netHours*60 : 0)   // 中级差异补漏
  overhead = 0.06 * Σ                                       // 复习+自测+单词约 6%
  return { totalDemandMinutes: Σ + overhead, bySubject, byPhase }

function checkFeasibility(supply, demand):
  ratio = supply.totalSupplyMinutes / demand.totalDemandMinutes
  return { supplyMinutes, demandMinutes, ratio, feasible: ratio >= 1.05 }
```

**期望值（工程师自检用）**：

| 档位 | 供给（50 周 + P4 30h） | 需求 | ratio | 是否触发裁剪 |
|---|---|---|---|---|
| `steady` | ≈ **700 h** | 1130 h | **0.62** | ✅ 触发（剪掉 ~35%） |
| `standard` | ≈ **1260 h** | 1130 h | 1.12 | ❌ 不触发 |
| `sprint` | ≈ **1570 h** | 1130 h | 1.39 | ❌ 不触发 |

### 5.3 自动裁剪 `trim.ts`（DECISIONS D2 的核心落地）

**裁剪目标**：`ratio ≥ 1.05`；**保底**：初级 2 科 + 中级 3 科 全部章节保留（至少 1 个任务）；**不可裁剪**：`sprint` / `mock` 阶段（只可压缩配比）。

**裁剪按下列 5 级顺序迭代执行，每执行一级重新核算 ratio，达标即停**：

| 级别 | 动作 | 可释放学时（steady 档估算） |
|---|---|---|
| **T1 压缩阶段配比** | `mock` 0.05 → 0.02；`sprint` 0.10 → 0.08；`exercise` 0.25 → 0.22；`preview` 0.05 → 0.04 | ≈ −6% ≈ 68 h |
| **T2 科目降权**（D2 第 3 条） | 按 `STEADY_ALLOCATION` 给注会三科分配保留比例，初级/中级保持 1.0 | ≈ −280 h |
| **T3 章节降级为自测** | 按放弃优先级取 `level == 'know'` 的章节 → 不排看课，只排 1 个 `QUIZ` 任务（保证 122 章全覆盖） | ≈ −60 h |
| **T4 减少讲次** | 剩余章节中 `importance ≤ 2` 的，讲次数 × 0.6（只学前 60% 讲次） | ≈ −40 h |
| **T5 削减复习开销** | 艾宾浩斯从 `[1,3,7]` 降为 `[1,7]`；单词卡从每日降为隔日 | ≈ −25 h |

```ts
// 科目降权表（DECISIONS D2 第 3 条：会计 > 财管 > 经济法 降权，经济法优先保留）
const STEADY_ALLOCATION: Record<string, number> = {
  'primary-practice': 1.00, 'primary-law': 1.00,           // 保底目标，全保
  'intermediate-accounting': 1.00, 'intermediate-finance': 1.00, 'intermediate-law': 1.00,
  'cpa-accounting': 0.63,   // 与中级会计实务重叠 70%，性价比最高 → 保留最多
  'cpa-law':        0.83,   // 记忆型，单位学时得分效率高 → 优先保留
  'cpa-finance':    0.40,   // 计算密集、耗时长 → 保基础分
};
```

```
function trim(intensity, demand, supply, subjects, chapters):
  report = { ratioBefore: ratio, degradedChapterIds: [], compressedStages: [], subjectAllocations: [], reducedLessonCount: 0 }
  if ratio >= 1.05: return report

  // T1
  compressStages(intensity);                     if fit() return report
  // T2
  for s in cpaSubjects:
    keep = STEADY_ALLOCATION[s.id]
    s.effectiveMinutes = s.demandMinutes * keep
    report.subjectAllocations.push({ s.id, keepRatio: keep, hours: s.effectiveMinutes/60 })
  if fit() return report
  // T3 ~ T5 逐级
  for step in [degradeKnowChapters, reduceLessons, cutReviewOverhead]:
     step();  if fit() return report
  // 兜底：仍不达标 → 继续按放弃优先级砍 'familiar' 章节的看课
  degradeFamiliarChapters()
  report.ratioAfter = ratio
  report.message = COPY.PLAN.TRIM_NOTICE      // 取自 copy/strings.ts，绝不含"放弃/失败"
  return report
```

**UI 告知文案**（`copy/strings.ts::PLAN.TRIM_NOTICE`，符合 P0-24）：

> 按这个节奏，我们先保住初级和中级。
> 注会这边，会计学到够用，财管先刷到基础分，经济法基本能走完。
> 有几章先留着，等你把强度调高一点，我再给你补上。

### 5.4 计划生成器 `plan-generator.ts`（主流程）

```
function generate(ctx: PlanContext): PlanResult {
  // ── 第 0 步：供需核算（提到最前，见决策 C）
  supply  = computeSupply(ctx.settings, ctx.slots, ctx.exceptions, [today, lastExamDate])
  demand  = computeDemand(ctx.subjects, ctx.chapters, ctx.stages)
  feas    = checkFeasibility(supply, demand)
  trimRep = trim(ctx.settings.intensity, demand, supply, ctx.subjects, ctx.chapters)
  // 裁剪后重新计算需求
  demand  = computeDemand(...)                    // 使用 s.effectiveMinutes

  // ── 第 1 步：四阶段切分（PRD 4.3）
  phases = [
    { id:'P1', from:'2026-09-19', to:'2027-01-31', subjects:[primary*, cpa-accounting(1-14), cpa-finance(1-8)] },
    { id:'P2', from:'2027-02-01', to:'2027-05-14', subjects:[primary*第二轮, cpa-accounting(15-30), cpa-finance(9-15), inter-accounting差异] },
    { id:'P3', from:'2027-05-16', to:'2027-08-27', subjects:[cpa-finance(16-20)及二轮, cpa-law全程, inter-finance/law差异] },
    { id:'P4', from:'2027-08-30', to:'2027-09-03', dayType:'crash', subjects:[inter-*], types:[MOCK,REVIEW,QUIZ] },
  ]

  // ── 第 2 步：构建「章节-阶段-讲次」序列（ChapterTask 扁平流）
  sequence = []
  for phase of phases:
    for subject of phase.subjects:
      // 阶段配比 → 该阶段该科投入分钟
      budget = subject.effectiveMinutes * Σ(stageRatio of stages in phase)
      for chapter of chaptersOf(subject, phase.chapterRange):
        if chapter.id in trimRep.degradedChapterIds:
            sequence.push({ type:'QUIZ', chapter, minutes: 15 })   // 只自测，保 122 章覆盖
            continue
        lessons = splitLessons(chapter, trimRep.reducedLessonCount)  // estMinutes/45 向上取整
        for i, lesson of lessons:
            sequence.push({ type:'VIDEO', chapter, stage:'basic', lessonNo:i+1,
                            minutes: lesson.minutes, slotPreference: chapter.slotPreference })
        // ②基础 完成后追加 ③习题 任务（配比的 25%）
        sequence.push({ type:'QUIZ', chapter, stage:'exercise', minutes: quizCount*2 })
  // 序列排序：先按 phase → 再按 subject 净需学时降序 → 再按 chapter.index

  // ── 第 3 步：逐日编排
  for d of eachDate(today, lastExamDate):
    dt = dayTypeOf(d)
    if dt == 'rest': writeDailyPlan(d, 0, 'rest'); continue
    fill = supply.byDate[d]
    dayTasks = slotFiller.fillDay(d, dt, fill, sequence, ctx)
    dailyPlan = buildDailyPlan(d, dt, dayTasks)
    // 加餐任务：用剩余容量（不结算）
    bonus = slotFiller.fillBonus(d, sequence, ctx)
    // 关键节点提醒
    dayTasks.push(...milestoneService.insertReminders(d, ctx.milestones))
    persist(dailyPlan, dayTasks, bonus)

  return { tasks, dailyPlans, feasibility: feas, trim: trimRep, planVersion: ++ }
}
```

### 5.5 时段编排 `slot-filler.ts`（含 D4 硬约束）

```
function fillDay(date, dayType, fillMinutes, sequence, ctx):
  slots = enabledSlotsOf(dayType).sortBy(priority)
  // ① 预算按时段权重分配（决策 A）
  quota = {}
  for s of slots: quota[s.id] = clamp(round(fillMinutes * s.weight), 0, s.minutes)
  // 回补：若 Σquota < fillMinutes，按 priority 顺序补给仍有余量（quota < minutes）的时段
  redistribute(slots, quota, fillMinutes)
  // 若某时段 quota < 20 → 归零（不排无意义碎片）

  // ② 选科（P0-02 权重公式）
  weights = {}
  for s of activeSubjects(date):                  // 当前阶段涉及的科目
    daysToExam = max(1, diffDays(s.exam.startDate, date))
    w = (s.remainingNetHours / daysToExam) * (1 - (s.overlapRatio ?? 0))
    if daysToExam <  30: w *= 1.5                 // 冲刺加成
    if daysToExam > 180: w *= 0.7                 // 远期降权
    weights[s.id] = w
  // 归一化 → 分配分钟 → 约束：单科 [20,120]；取权重 top-3 科目
  alloc = normalize(weights).takeTopN(3).applyBounds(20, 120).rescaleTo(fillMinutes)

  // ③ 逐时段填充（D4 硬约束在此生效）
  tasks = []
  for slot of slots (按 priority):
     remaining = quota[slot.id]
     while remaining >= 15:
        // 候选：类型合法 ∧ 科目在 alloc 且有余量 ∧ slotPreference 匹配
        cand = sequence.firstWhere(t =>
            slot.allowedTypes.includes(t.type) &&
            alloc[t.subjectId].remaining >= 15 &&
            (t.slotPreference == 'any' || t.slotPreference == slot.id || slot.preferTrait matches t) &&
            !isRestDayFor(t, date)
        )
        if !cand: break
        minutes = min(remaining, alloc[cand.subjectId].remaining, cand.minutes)
        tasks.push(buildTask(date, slot, cand, minutes))
        remaining -= minutes; alloc[cand.subjectId].remaining -= minutes
        consume(cand, minutes)                     // 跨天续排：剩余分钟留到下一次
  // ④ 插入艾宾浩斯复习（占用碎片/晨间，≤20 min/日）
  tasks.push(...insertReviewTasks(date, ctx.wrongQuestions, slots))
  return tasks
```

**D4 约束的两个断言（写进单测）**：

| 断言 | 内容 |
|---|---|
| `assertHighCognitiveInEveningA` | 对全部 `cognitive === 'high'` 的章节任务，`slotId` 必须 ∈ `{weekday-evening-a, weekend-morning}`，**不得**出现在 `weekday-morning` |
| `assertMemoryInMorning` | 晨间时段任务中 `memoryHeavy === true` 的占比 ≥ 60% |
| `assertFragmentNoVideo` | 任何 `minutes ≤ 30` 的时段（午休/通勤）内 `type !== 'VIDEO'`（P0-06 验收） |

### 5.6 日结算 `settle.ts`（P0-17 + Streak + 偏差）

```
function settleUntilYesterday(now = new Date()):
  last = settings.lastSettledDate
  start = last ? addDays(last, 1) : firstPlanDate
  end   = addDays(todayKey(), -1)                 // 当日不结算
  for d of eachDate(start, end):  settleDay(d)
  settings.lastSettledDate = end                  // 幂等游标：只推进一次

function settleDay(date):
  if dailyPlan(date).settled: return { ok:true }  // 二次幂等
  tasks = tasksOf(date).where(!isBonus)           // 加餐任务不结算
  planned   = Σ t.plannedMinutes
  completed = Σ t.completedMinutes
  checkIns  = countCheckIns(date)
  debt      = 0
  for t of tasks where t.status in ['pending','in_progress','partial']:
     gap = t.plannedMinutes - t.completedMinutes
     if gap > 0:
        t.status = 'partial' (if completed>0) else 'pending'
        debt += gap

  // 状态判定（P0-17）
  if isRestDay(date):                status = 'rest';  isStreakDay = false  // 不算断
  else if checkIns >= 1:
        status = completed >= planned ? 'done' : 'partial'
        isStreakDay = true                              // 部分完成也保住 Streak
  else:  status = 'pending'; isStreakDay = false; debt = planned

  // 顺延
  if debt > 0:
     deferral = deferralService.distribute(date, debt, ctx)
     dailyPlan.deferOutMinutes = debt
     settings.consecutiveDebtDays += 1
     if settings.consecutiveDebtDays >= 3: enterCareMode()
  else: settings.consecutiveDebtDays = 0

  // Streak 与偏差
  streak = computeStreak(date)
  deviation = computeDeviation(date)
  writeProgressSnapshot(date, { completed, planned, rate, checkIns, streak, deviation })

function computeStreak(fromDate):
  n = 0; d = fromDate
  while true:
     p = dailyPlan(d)
     if !p: break
     if p.dayType == 'rest':  d = addDays(d,-1); continue      // 休息日跳过，不断
     if p.isStreakDay: n += 1; d = addDays(d,-1)
     else: break
  return n

function computeDeviation(date):
  actualH   = cumulativeCompletedHours(date)
  plannedH  = cumulativePlannedHours(date)
  avgDailyH = plannedH / daysElapsed                            // 日均计划学时
  return round((actualH - plannedH) / avgDailyH)                // >0 领先，<0 慢了
```

**边界条件表**：

| 场景 | 处理 |
|---|---|
| 跨零点（23:59 结算 / 次日首次打开补结算） | `lastSettledDate` 幂等 + `dailyPlan.settled` 二次幂等；重复调用无副作用 |
| 用户手动改系统日期往回跳 | `settleDay` 前校验 `date <= todayKey()`，超出的跳过 |
| 当日还没结束 | 不结算当日；今日页显示的是**实时进度**不是结算结果 |
| rest 日 | 不产生任务、不触发顺延、Streak 不断 |
| P4 crash 日 | 参与结算，但分摊上限放大（见 5.7） |

### 5.7 顺延分摊 `deferral.ts`（P0-18 / P0-19 / P0-20）

```
function distribute(fromDate, debtMinutes, ctx):
  // ── 窗口
  windowDays = settings.deferWindowDays                     // 默认 7
  daysToExam = min over activeSubjects of diffDays(exam.startDate, fromDate)
  if daysToExam < 7: windowDays = max(1, daysToExam)        // 考前收缩
  window = eachDate(addDays(fromDate,1), addDays(fromDate, windowDays))
             .filter(d => dayTypeOf(d) != 'rest')           // 跳过休息日（P0-18③）

  // ── 水填充分摊（均摊而非堆前，体感更温和）
  remaining = debtMinutes
  added = {}                                                 // date -> 已摊入分钟
  distribution = []
  guard = 0
  while remaining > 0 and guard++ < 20:
     active = window.filter(d => headroom(d) > 0)
     if active.isEmpty: break
     share = ceil(remaining / active.length)
     progressed = false
     for d of active:
        cap   = dailyPlan(d).totalPlannedMinutes
        limit = isCrashDay(d)
                  ? cap * 1.0                                // D3 豁免：8/30–9/3 不设 45min/30% 上限
                  : min(cap * settings.deferMaxRatioPerDay,   // 30%
                        settings.deferMaxMinutesPerDay)       // 45
        add = min(share, limit - (added[d] ?? 0), remaining)
        if add > 0:
           added[d] = (added[d] ?? 0) + add
           remaining -= add; progressed = true
     if !progressed: break

  // ── 仍摊不完 → 按放弃优先级降级（P0-19）
  dropped = []
  if remaining > 0:
     candidates = tasksOf(fromDate).where(t => t.status in ['pending','partial'] && !t.isBonus)
                    .sortBy(dropPriority)                    // 见下表
     for t of candidates:
        if remaining <= 0: break
        if !stageOf(t.stageId).canDefer:                     // 冲刺/模考：不可顺延，直接放弃
           t.status = 'dropped'; dropped.push(t.id); continue
        cut = min(remaining, t.plannedMinutes - t.completedMinutes)
        t.status = 'dropped'; dropped.push(t.id); remaining -= cut

  // ── 落库：修改目标日的任务/计划
  for [d, minutes] of added:
     dailyPlan(d).deferInMinutes += minutes
     dailyPlan(d).totalPlannedMinutes += minutes
     appendDeferredTask(d, minutes, isDeferredFrom: fromTaskId)
  return { id, fromDate, minutes: debtMinutes, windowEndDate: window.last, distribution, droppedTaskIds: dropped, status:'active' }
```

**四级放弃优先级（P0-19 + DECISIONS D2 第 2 条）**：

| 顺序 | 判定 | `dropPriority` 值 |
|---|---|---|
| ① | `type === 'REVIEW'`（复习回顾类） | 5 |
| ② | `type === 'WORD'`（单词卡） | 4 |
| ③ | `chapter.level === 'know'`（了解级章节） | 3 |
| ④ | 其余看课任务，按 `chapter.importance` 升序 | 2 / 1 |
| ✋ | `stageId ∈ {sprint, mock}` | **不可顺延，直接 `dropped`** |

**雪崩保护（P0-20）**：

```
function enterCareMode():
  if settings.consecutiveDebtDays >= 3 and (settings.careModeUntil ?? '') < todayKey():
     settings.careModeUntil = addDays(todayKey(), 7)
     // 未来 7 天（不含 P4 crash 日）每日主线投放 × 0.8
     for d of eachDate(todayKey(), addDays(todayKey(),7)):
        if !isCrashDay(d): rescaleDayPlan(d, 0.8)
     toast(COPY.HOME.CARE_MODE)   // 「这周先缓一缓，我们把量调小了」
```

**边界条件与验证用例**：

| 用例 | 输入 | 期望 |
|---|---|---|
| U1 | 欠 120 min，窗口 7 天，每日计划 100 min | `limit = min(30, 45) = 30`；4 天摊完，每天 30 min；`distribution.length = 4` |
| U2 | 欠 300 min，同上 | 7 天最多 210 min；剩余 90 min 触发降级，按 ①→②→③→④ 顺序 `dropped` |
| U3 | 窗口内有 rest 日 | rest 日被过滤；窗口长度不变（不后延） |
| U4 | 距考试 3 天 | `windowDays = 3` |
| U5 | 欠账发生在 9/2（P4 crash 区间） | `limit = cap × 1.0 = 360`，一日可摊完 |
| U6 | 连续 3 天欠账 | 第 4 天起 7 天 × 0.8；`careModeUntil` 正确 |
| U7 | 补打卡 | 见 5.8 |

### 5.8 补卡回滚（P0-20 后半）

```
function makeupCheckIn(forDate, taskId, minutes):
  // 24 小时窗口校验
  if diffMinutes(now, endOfDay(forDate)) > 24*60: return { ok:false, error:'补卡入口已关闭' }
  writeCheckIn({ date: forDate, type:'makeup', makeupForDate: forDate, minutes })
  updateTaskCompletion(taskId, minutes)        // task.status → 'done' if 补齐

  // 撤销分摊
  deferrals = db.deferrals.where({ fromDate: forDate, status:'active' })
  for df of deferrals:
     for { date, minutes: m } of df.distribution:
        p = dailyPlan(date)
        p.deferInMinutes   -= m
        p.totalPlannedMinutes -= m
        // 反向删除/缩容由本分摊产生的任务
        t = tasksOf(date).find(x => x.isDeferredFrom == df.fromTaskId)
        if t and t.completedMinutes == 0:  deleteTask(t)
        else: t.plannedMinutes -= m
     df.status = 'reverted'
  // 恢复被放弃的任务
  for id of df.droppedTaskIds:  restoreTask(id)     // status: 'dropped' → 'pending'
  settings.consecutiveDebtDays = max(0, settings.consecutiveDebtDays - 1)
  recomputeStreak(forDate)                            // 连续天数不断
```

**验收**：补卡后受影响日期的 `totalPlannedMinutes` 回滚到分摊前数值，**误差 0**（`tests/deferral.test.ts::U7`）。

### 5.9 出题 / 判分 / 错题 / 艾宾浩斯 `quiz.ts`

```
pickQuestions(chapterId, count, excludeRecent):
  pool = questions.where({ chapterId })
  if pool.length < count: pool += questions.where({ subjectId }).take(count - pool.length)
  return seededShuffle(pool, seed = chapterId + todayKey()).take(count)

grade(attempt):
  for q of questions:
     if q.type == 'multiple':
        isCorrect = arraysEqual(sort(userAnswer), sort(q.answer))   // 漏选 = 0 分（PRD 明示）
     else:
        isCorrect = userAnswer[0] == q.answer[0]
  // 答错 → 入错题本
  updateWrongBook(answers)

scheduleEbbinghaus(wrongQuestion):
  // 进入错题本后的 D+1 / D+3 / D+7（steady 档降为 D+1 / D+7，见 T5）
  return settings.reviewIntervals.map(n => addDays(todayKey(), n))
  
insertReviewTasks(date):
  due = wrongQuestions.where({ nextReviewDate: date, mastered: false }).take(5)
  totalMinutes = min(10, due.length * 2)                 // ≤ 5 题、≤ 10 分钟
  // 优先占碎片/晨间时段；单日复习总时长 ≤ 20 分钟
```

**错题本移出规则**：`correctStreak >= settings.wrongToMasterCount`（默认 2）→ `mastered = true`。再次答错则 `correctStreak = 0`、`wrongCount++`。

### 5.10 鼓励语与单词 `rewards.ts`

```
pickEncouragement():
  recent = encouragementIds shown in last 15 days      // 从 check_ins 倒查
  pool   = encouragements.filter(e => !recent.includes(e.id))
  if pool.isEmpty: pool = encouragements                // 一轮用尽后重置
  return seededPick(pool, seed = todayKey() + checkInIndex)

pickWords(n = settings.wordCountPerCheckIn /* 1–2 */):
  recent = wordIds shown in last 30 days
  return sameStrategy(words, recent, n)
```

### 5.11 提醒调度（见 §1.4 四层降级）

`src/lib/reminder.ts`（**注意：不在 domain 层，因为它有副作用**）：

| 触发点 | 行为 |
|---|---|
| `App.tsx` mount | `settleUntilYesterday()` → 若今日有未完成任务且 `sessionStorage.lastPromptDate != today` → 弹 `TodayTaskModal` |
| `visibilitychange → visible` | 同上（P0-08：从后台切回也要弹） |
| `setInterval(tick, 60_000)` | 授权后到达「时段开始 − 5 min」→ `new Notification(title, { body, tag: slotId })` |
| 通知点击 | `navigator.serviceWorker.ready → showNotification` 带 `data.taskId`；`notificationclick` 中 `clients.openWindow('./#/task/'+taskId)` |

所有通知文案取自 `copy/strings.ts::REMINDER.*`，**严禁**出现「你还有 X 小时没完成」。

### 5.12 `.ics` 导出（P0-10 技术要点）

| 要点 | 实现 |
|---|---|
| 行结束符 | **必须 `CRLF`**（RFC 5545）；用 `\r\n` 拼接 |
| 长行折叠 | 按 **75 字节**（`Buffer.byteLength`）折叠，续行以单个空格开头 —— **中文字节折半会乱码，必须按字节** |
| 编码 | UTF-8；iOS 日历对无 BOM 的 UTF-8 支持良好，不加 BOM |
| 稳定 UID | `${date}-${slotId}@exam-buddy` —— 重复导出同一区间不会在 iOS 日历产生重复条目 |
| DTSTART/DTEND | 本地时间（`TZID` 省略，直接用 `DTSTART:20260919T063000` 浮动时间），避免时区转换错误 |
| VALARM | 每个 VEVENT 至少 1 个：`TRIGGER:-PT5M` + `ACTION:DISPLAY` |
| 下载方式 | 桌面：`<a download>` + Blob URL；**iOS**：退化到 `data:text/calendar;charset=utf-8,` + `encodeURIComponent` 让系统日历接管导入 |
| 导出范围 | 7 / 30 / 90 天可选；只导出**主线任务**（不含 bonus） |

```
BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//exam-buddy//CN
CALSCALE:GREGORIAN
BEGIN:VEVENT
UID:2026-09-19-weekday-evening-a@exam-buddy
DTSTAMP:20260919T000000Z
DTSTART:20260919T190000
DTEND:20260919T195500
SUMMARY:会计 · 第13章 金融工具 · 基础精讲班 第4讲（55分钟）
DESCRIPTION:打开东奥搜索「会计 基础班 第13章」看第4讲，学完回来做5道题打卡
BEGIN:VALARM
TRIGGER:-PT5M
ACTION:DISPLAY
DESCRIPTION:该看第13章第4讲啦，55分钟
END:VALARM
END:VEVENT
END:VCALENDAR
```

---

## 六、程序调用流程

### 6.1 时序图 ①：首次启动生成计划

```mermaid
sequenceDiagram
    autonumber
    actor U as 用户
    participant OB as OnboardingPage
    participant ST as useAppStore
    participant PG as PlanGenerator
    participant CP as CapacityService
    participant TR as TrimService
    participant SF as SlotFiller
    participant MS as MilestoneService
    participant DB as db.ts (Dexie)
    participant TM as TodayTaskModal

    U->>OB: 第1步 确认8个科目
    U->>OB: 第2步 确认3场考试日期(预估)
    U->>OB: 第3步 设置时段(晨80/晚A90/晚B80,午休关)
    U->>OB: 第4步 选择强度档 steady
    OB->>ST: setSettings({intensity, dailyBudget, slots})
    OB->>PG: generate(ctx)
    PG->>CP: computeSupply(settings, slots, exceptions, range)
    CP-->>PG: SupplyReport { ~700h }
    PG->>CP: computeDemand(subjects, chapters, stages)
    CP-->>PG: DemandReport { ~1130h }
    PG->>CP: checkFeasibility()
    CP-->>PG: ratio = 0.62, feasible = false
    PG->>TR: trim(intensity, demand, supply, ...)
    TR->>TR: T1 压缩阶段配比
    TR->>TR: T2 注会降权 (会计.63 / 经济法.83 / 财管.40)
    TR->>TR: T3 know级章节降级为QUIZ
    TR->>TR: T4 低重要性章节减讲次
    TR->>TR: T5 复习开销削减
    TR-->>PG: TrimReport { ratioAfter 1.05+, message }
    PG->>PG: buildChapterSequence(phases P1-P4)
    loop 每个日期 d in [today, 2027-09-05]
        PG->>SF: fillDay(d, dayType, fillMinutes, sequence)
        SF->>SF: allocateBudget(quota by slot weight)
        SF->>SF: pickSubjects(难度 x 倒计时权重, top3, [20,120])
        SF->>SF: fillSlot(高认知->晚A, 记忆型->晨间, 碎片只REVIEW/QUIZ/WORD)
        SF-->>PG: Task[] (主线) + Task[] (bonus)
        PG->>MS: insertReminders(d, milestones)
        MS-->>PG: Milestone任务 (T-7 / T-1)
        PG->>DB: bulkPut(tasks, dailyPlan)
    end
    PG-->>OB: PlanResult { tasks, trim, feasibility }
    OB->>DB: settings.planGeneratedAt / planVersion++ / onboardingDone = true
    DB-->>ST: useLiveQuery 推送
    OB->>TM: 跳转今日页并弹出首次「今日任务卡」
    TM-->>U: 显示 晚间A 55分钟 · 会计第1章基础班第1讲
```

### 6.2 时序图 ②：打开 App 加载今日任务并打卡

```mermaid
sequenceDiagram
    autonumber
    actor U as 用户
    participant AP as App.tsx
    participant SE as SettleService
    participant DB as db.ts (Dexie)
    participant HK as store/hooks.ts
    participant TP as TodayPage
    participant TM as TodayTaskModal
    participant TB as TimerButton
    participant QZ as QuizService
    participant QR as QuizRunner
    participant RW as RewardService
    participant OV as CheckInSuccessOverlay

    U->>AP: 打开 App (PWA 冷启动 / 后台切回)
    AP->>SE: settleUntilYesterday()
    SE->>DB: 读 settings.lastSettledDate
    SE->>SE: 逐日 settleDay(d) 直到昨天, 推进游标 (幂等)
    SE->>DB: 写 daily_plans / progress_snapshots / deferrals
    AP->>DB: 读 settings (localStorage 镜像加速首屏)
    AP->>HK: useTodayTasks()
    HK->>DB: useLiveQuery(tasks where date = today)
    DB-->>HK: Task[]
    HK-->>TP: 今日主线任务 + 加餐任务
    AP->>TM: 今日有未完成 且 sessionStorage 未记录 -> 立即弹出
    TM-->>U: 当前时段任务卡 (晚间A 55min)
    U->>TB: 点「开始学习」
    TB->>TB: 记录 startedAt, 每秒 tick (基于时间戳, 切后台不中断)
    U->>TB: 点「学完了」输入实际分钟 50
    TB->>DB: upsert check_ins { slotId, minutes:50 }
    TB->>DB: task.completedMinutes = 50, status='partial'
    alt 该章有自测且用户点「去自测」
        TP->>QZ: pickQuestions(chapterId, 5)
        QZ-->>QR: Question[]
        U->>QR: 逐题作答(可返回上一题)
        QR->>QZ: grade(attempt)
        QZ->>DB: 写 quiz_attempts / quiz_answers
        QZ->>DB: 答错 -> upsert wrong_questions (nextReviewDate D+1/D+3/D+7)
        QZ-->>QR: 判分结果 4/5
        QR-->>U: 结果页(解析默认展开, 错题已收进错题本)
    end
    U->>TP: 点「完成打卡」
    TP->>RW: pickEncouragement() + pickWords(2)
    RW->>DB: 读最近15天/30天已发放记录
    RW-->>OV: 鼓励语 x1 + 单词卡 x2
    TP->>DB: 写 check_ins { encouragementId, wordIds }
    OV-->>U: 全屏激励页(大字鼓励语 + 单词卡 + 摘要)
    U->>OV: 点「收下这句」
    OV->>TP: 关闭, 刷新下一时段任务
```

### 6.3 时序图 ③：未打卡触发结算与顺延

```mermaid
sequenceDiagram
    autonumber
    participant SC as 调度入口 (23:59 / 次日首开)
    participant SE as SettleService
    participant DB as db.ts
    participant DF as DeferralService
    participant TR as TrimService(放弃优先级)
    participant DP as DailyPlan(未来7天)
    participant TP as TodayPage / DeferNotice

    SC->>SE: settleUntilYesterday()
    SE->>DB: 读 daily_plans(昨天) + tasks(昨天, !isBonus)
    SE->>SE: 判定: checkInCount >= 1 -> partial; == 0 -> 欠账
    SE->>SE: debt = Σ(plannedMinutes - completedMinutes)
    alt debt > 0
        SE->>DF: distribute(fromDate, debt, ctx)
        DF->>DF: 计算窗口 = [from+1, from+7] 去掉 rest 日
        DF->>DF: 若距最近考试 < 7 天 -> 窗口收缩
        DF->>DF: 水填充: limit = isCrash ? cap*1.0 : min(cap*0.3, 45)
        loop while remaining > 0
            DF->>DF: share = ceil(remaining / activeDays)
            DF->>DP: dailyPlan(d).totalPlannedMinutes += add
            DF->>DB: 追加 deferred task (isDeferredFrom)
        end
        alt 窗口塞不下 (remaining > 0)
            DF->>TR: dropByPriority(候选任务)
            TR->>TR: ① REVIEW -> ② WORD -> ③ know级章节 -> ④ 低importance看课
            TR->>TR: sprint/mock 不可顺延 -> 直接 dropped
            TR-->>DF: droppedTaskIds
            DF->>DB: 任务 status='dropped' 进入「先欠着清单」
        end
        DF-->>SE: Deferral { distribution, droppedTaskIds }
        SE->>SE: consecutiveDebtDays += 1
        alt consecutiveDebtDays >= 3
            SE->>SE: enterCareMode(): 未来7天主线 x0.8
            SE->>DB: settings.careModeUntil = today+7
        end
        SE->>DB: 写 deferrals(status='active') + daily_plans.deferInMinutes
    end
    SE->>DB: 写 progress_snapshots (streak / deviation)
    SE->>DB: settings.lastSettledDate = 昨天
    SE-->>TP: 返回结算摘要
    TP-->>TP: 顶部 DeferNotice 无责备提示条 + 「昨天补打卡」入口
    alt 用户 24h 内补打卡
        TP->>DF: makeupCheckIn(forDate, taskId, minutes)
        DF->>DB: deferrals.status='reverted'; 回滚 distribution 分钟
        DF->>DB: 恢复 dropped 任务 -> pending
        DF->>DB: 重算 Streak(不断)
    end
```

---

## 七、任务列表（工程师照做）

> **并行标记**：🟢 可并行 / 🔴 硬依赖 / 🟡 软依赖（先有类型定义即可开工，细节后补）

### T01 · 项目基础设施与工程配置 🔴（所有任务的硬依赖）

| 项 | 内容 |
|---|---|
| **依赖** | 无（起点） |
| **涉及文件** | `package.json`、`tsconfig.json`、`tsconfig.node.json`、`vite.config.ts`、`tailwind.config.js`、`postcss.config.js`、`index.html`、`.gitignore`、`README.md`、`src/main.tsx`、`src/App.tsx`、`src/index.css` |
| **实现要点** | ① 用受管 Node：`C:\Users\Administrator\.workbuddy\binaries\node\versions\22.22.2-3\npm.cmd install`，**依赖装在 `node_modules`，禁止 `-g`**；② Tailwind **v3** 配置（`tailwind.config.js` + `postcss.config.js`），`content` 用正斜杠 `./src/**/*.{ts,tsx}`；③ `vite.config.ts`：`base: './'`（PWA 相对路径）、`@` 别名、React 插件；④ `index.html` 全量 iOS meta（apple-mobile-web-app-capable / apple-touch-icon / theme-color / viewport-fit=cover）；⑤ 暖色主题写入 Tailwind theme：米白 `#FFFBF5`、暖橙 `#F59E5B`、深棕 `#4A3B32`；⑥ **禁止红色表示未完成**，用中性灰/浅橙；⑦ `App.tsx` 先搭空路由骨架（7 个页面占位） |
| **验收标准** | `npm install` 零全局污染；`npm run dev` 启动；`npm run build` 在 Windows 上通过且产物含 `dist/index.html`；`npx tsc --noEmit` 零错误；中文文案在浏览器无乱码（文件全部 UTF-8） |

### T02 · 类型体系 + 存储层 + 工具库 🔴

| 项 | 内容 |
|---|---|
| **依赖** | T01 |
| **涉及文件** | `src/types.ts`、`src/lib/date.ts`、`src/lib/random.ts`、`src/lib/format.ts`、`src/lib/copy-guard.ts`、`src/db/db.ts`、`src/store/useAppStore.ts`、`src/store/hooks.ts`、`src/copy/strings.ts`、`src/copy/copy-rules.ts` |
| **实现要点** | ① `types.ts` 严格按 §4.1 落地；② **`date.ts` 中禁止 `toISOString().slice(0,10)`**（UTC 偏移 bug），一律 `format(d,'yyyy-MM-dd')`；③ Dexie 建 20 张表 + 索引（`tasks`: `date, [date+slotId], subjectId, status`；`questions`: `chapterId, subjectId`；`wrong_questions`: `nextReviewDate, mastered`）；④ `useAppStore` **只放会话态**，持久化数据不许复制进 Zustand；⑤ `hooks.ts` 统一 `useLiveQuery` 封装；⑥ `copy/strings.ts` 先建结构 + 关键文案（PLAN.TRIM_NOTICE、HOME.CARE_MODE、REMINDER.*、DEFER.*） |
| **验收标准** | `tsc --noEmit` 零错误；`db.ts` 能在 Chrome DevTools Application → IndexedDB 看到 20 张表；`date.ts` 单测：跨月加减天、跨年、闰年、周判定全绿；`copy-guard` 能对含「落后/失败/惩罚」的字符串报错 |

### T03 · 种子数据（8 科 122 章 + 366 题 + 24 语 + 26 词）🟢 **可与 T04 并行**

| 项 | 内容 |
|---|---|
| **依赖** | T02（软依赖：只要 `types.ts` 和 `src/data/config.ts` 的结构定下来即可开工） |
| **涉及文件** | `src/data/config.ts`、`src/data/chapters.ts`、`src/data/encouragements.ts`、`src/data/words.ts`、`src/data/questions/index.ts`、`src/data/questions/q-*.ts`（8 个）、`src/db/seed.ts` |
| **实现要点** | ① 章节 `estMinutes` 用公式生成后归一化（见 §10.2）；② `cognitive`/`memoryHeavy`/`slotPreference` 由 `resolveSlotPreference()` 在 seed 时计算并**固化进库**（不要每次运行时算）；③ 题目用 `q()` 构造器压缩行数，**题型比例 单选 60% / 多选 25% / 判断 15%**，每题解析 ≥ 30 字；④ **避坑**：不出现具体税率数字、不出现年份敏感政策（见 §10.3）；⑤ `seed.ts` 必须幂等（按 `id` upsert），重复启动不产生重复数据；⑥ 鼓励语/单词**直接取 PRD 第 9 章原文**，不得改写 |
| **验收标准** | `COUNT(subjects)=8`、`COUNT(chapters)=122`、`COUNT(questions)≥360`、`COUNT(encouragements)≥24`、`COUNT(words)≥26`；**122 章每章 `COUNT(question) ≥ 3`**；每题 `explanation` 非空；`seed()` 执行两次数据量不变；`QUESTION_STATS` 自检函数输出全绿 |

### T04 · 领域算法层（本项目技术核心）🔴

| 项 | 内容 |
|---|---|
| **依赖** | T02、T03（需要真实的 chapters/questions 做单测 fixture） |
| **涉及文件** | `src/domain/constants.ts`、`src/domain/capacity.ts`、`src/domain/trim.ts`、`src/domain/plan-generator.ts`、`src/domain/slot-filler.ts`、`src/domain/deferral.ts`、`src/domain/settle.ts`、`src/domain/quiz.ts`、`src/domain/rewards.ts`、`src/domain/milestones.ts` |
| **实现要点** | ① **全是纯函数**，不 import React/Dexie；② 严格按 §5.2–5.10 伪代码实现；③ 三个硬断言必须写成可执行的 `assert*()`（高认知在晚A、记忆型在晨间、碎片无 VIDEO）；④ `distribute()` 的水填充循环必须带 `guard` 防死循环；⑤ `settleDay()` 双重幂等（`lastSettledDate` + `dailyPlan.settled`）；⑥ P4 crash 日全程豁免；⑦ 所有面向用户的消息文案从 `copy/strings.ts` 取 |
| **验收标准** | `tests/capacity|plan-generator|deferral|settle|quiz` 全绿；steady 档 `supply ≈ 700h`、`ratioBefore ≈ 0.62`、`ratioAfter ≥ 1.05`；欠 120min 用例每日增量 ≤ 30 且 ≤ 45；欠 300min 用例降级顺序 ①→②→③→④；补卡回滚误差 0；连续 3 天欠账触发 care mode |

### T05 · UI 组件层 🟢 **可与 T04 并行**

| 项 | 内容 |
|---|---|
| **依赖** | T02（类型 + 主题 + 文案）；与 T04 **仅通过类型与 hook 契约耦合，可完全并行** |
| **涉及文件** | `src/components/layout/AppShell.tsx`、`src/components/ui/Basics.tsx`、`src/components/task/*`（4 个）、`src/components/quiz/*`（2 个）、`src/components/reward/*`（2 个）、`src/components/progress/*`（3 个）、`src/components/plan/*`（2 个） |
| **实现要点** | ① 移动端优先 375–430px，≥1280px 双栏；② 圆角 16px、暖色主题、**未完成一律中性灰/浅橙**；③ 图表**全部手写 SVG/DOM**：进度环（SVG `stroke-dasharray`）、偏差仪表（SVG 半圆弧 + 指针）、热力图（DOM 网格 365 格，5 档色阶，渲染 < 300ms）；④ `TodayTaskModal` 冷启动 ≤1s 弹出，`sessionStorage` 记 `lastPromptDate`；⑤ 所有文案走 `copy/strings.ts`，组件内**禁止硬编码中文长句** |
| **验收标准** | 组件在无数据/空态下不崩溃；热力图 365 格渲染 < 300ms；iOS Safari 与桌面 Chrome 布局一致；全站无红色「未完成」 |

### T06 · 页面组装与路由 🔴

| 项 | 内容 |
|---|---|
| **依赖** | T04、T05（两者都完成后才能组装） |
| **涉及文件** | `src/App.tsx`（路由表）、`src/pages/OnboardingPage.tsx`、`TodayPage.tsx`、`PlanPage.tsx`、`ProgressPage.tsx`、`QuizPage.tsx`、`SettingsPage.tsx`、`WrongQuestionsPage.tsx` |
| **实现要点** | ① 用 `HashRouter`（避免 PWA 静态托管路径 404）；② Onboarding 4 步按 PRD 7.2，**第 4 步必须展示裁剪告知文案**；③ `App.tsx` mount 时执行 `settleUntilYesterday()` + L0 弹层；④ 设置页：考试日期可改 → 改后触发全量重排（保留已完成章节与打卡记录）；强度档上调 → 全量重排且**不得破坏已有打卡记录**；⑤ 进度页「先欠着清单」支持一键「捡回来」 |
| **验收标准** | 引导 4 步 60 秒内完成并生成计划；切换档位后 122 章仍全覆盖、已完成打卡记录条数不变；PRD 附录 B 清单前 8 项人工冒烟通过 |

### T07 · PWA + 提醒 + 备份 + 测试收尾 🔴

| 项 | 内容 |
|---|---|
| **依赖** | T01（public/、scripts/）、T02（lib/ics、db/backup）、T06（页面入口） |
| **涉及文件** | `public/manifest.webmanifest`、`public/sw.js`、`public/icon.svg`、`scripts/gen-icons.mjs`、`src/lib/ics.ts`、`src/lib/reminder.ts`、`src/db/backup.ts`、`tests/*`（8 个） |
| **实现要点** | ① SW 手写、版本号常量手动 +1、**仅 PROD 注册**；② `.ics`：**CRLF + 按 75 字节折叠 + 稳定 UID + VALARM**（§5.12）；iOS 用 `data:text/calendar` 退化方案；③ 提醒四层降级（§1.4），**首屏不强弹授权**，被拒时引导 .ics；④ 备份导出/导入 JSON 全量还原；⑤ `gen-icons.mjs` 只用 Node 内置 `zlib` 生成 PNG（若实现受阻，退化为保留 SVG 图标并在 README 说明 iOS 图标降级） |
| **验收标准** | `npm run build` 后 `dist` 含 manifest + sw.js；Chrome Lighthouse 可安装；离线（DevTools Offline）可打开/打卡/做题；`.ics` 用 iOS 日历 / Google Calendar / Outlook 各验一次且重复导入无重复条目；导出 JSON → 清空 → 导入，状态 100% 还原；`npm run test` 全绿；`tests/copy-guard.test.ts` 零命中 |

### 任务依赖图

```mermaid
graph LR
    T01["T01 基础设施<br/>配置+入口+依赖"] --> T02["T02 类型/存储/工具"]
    T02 --> T03["T03 种子数据<br/>🟢 可并行"]
    T02 --> T04["T04 领域算法<br/>🔴 技术核心"]
    T02 --> T05["T05 UI 组件<br/>🟢 可并行"]
    T03 --> T04
    T04 --> T06["T06 页面组装与路由"]
    T05 --> T06
    T01 --> T07["T07 PWA/提醒/备份/测试"]
    T02 --> T07
    T06 --> T07

    style T04 fill:#F59E5B,color:#fff
    style T01 fill:#4A3B32,color:#fff
    style T03 fill:#e8f5e9
    style T05 fill:#e8f5e9
```

**并行建议**：T02 完成后，**一路做 T03+T04（算法与数据），一路做 T05（组件）**，两条线互不阻塞，最后在 T06 汇合。
**关键路径**：`T01 → T02 → T04 → T06 → T07`。

---

## 八、依赖包列表

### 8.1 `dependencies`（运行时）

| 包 | 版本策略 | 用途 | 说明 |
|---|---|---|---|
| `react` | `^18.3.1` | UI 框架 | 锁 18，不上 19 |
| `react-dom` | `^18.3.1` | DOM 渲染 | 与 react 同版本 |
| `react-router-dom` | `^6.28.0` | 路由（HashRouter） | 7 个页面 + `/quiz/:taskId` |
| `dexie` | `^4.0.11` | IndexedDB 封装 | 20 张表 |
| `dexie-react-hooks` | `^1.1.7` | `useLiveQuery` 响应式订阅 | 与 dexie 主版本配套 |
| `zustand` | `^5.0.2` | 会话态管理（仅 UI） | 1.2 KB |
| `date-fns` | `^4.1.0` | 本地时间日期运算 | 按需 import |

### 8.2 `devDependencies`（构建/开发）

| 包 | 版本策略 | 用途 |
|---|---|---|
| `vite` | `^5.4.11` | 构建与开发服务器 |
| `@vitejs/plugin-react` | `^4.3.4` | React JSX 转换 + HMR |
| `typescript` | `~5.6.3` | 类型检查（strict） |
| `@types/react` | `^18.3.12` | React 类型 |
| `@types/react-dom` | `^18.3.1` | React DOM 类型 |
| `@types/node` | `^22.10.2` | `scripts/gen-icons.mjs` 与 vite.config 用 |
| `tailwindcss` | `^3.4.17` | **v3** 原子化样式 |
| `postcss` | `^8.4.49` | Tailwind v3 必需 |
| `autoprefixer` | `^10.4.20` | 前缀补全 |
| `vitest` | `^2.1.8` | 领域层单测（node 环境） |

### 8.3 **明确不引入**的包（防止工程师自行添加）

❌ `@mui/material` `@emotion/react` ❌ `vite-plugin-pwa` `workbox-*` ❌ `recharts` `echarts` `chart.js` ❌ `@reduxjs/toolkit` `react-redux` ❌ `moment` `dayjs` ❌ `axios`（无后端） ❌ `sharp` `pngjs` ❌ `@testing-library/*` `jsdom`（P0 阶段） ❌ `dnd-kit`（P1 再说）

### 8.4 `package.json` 脚本约定

```json
{
  "scripts": {
    "dev": "vite",
    "build": "tsc --noEmit && vite build",
    "preview": "vite preview",
    "test": "vitest run",
    "test:watch": "vitest",
    "icons": "node scripts/gen-icons.mjs"
  }
}
```

> `build` 先跑 `tsc --noEmit` 再打包，把类型错误挡在构建前。

---

## 九、共享知识（跨文件约定 · 工程师必读）

### 9.1 目录结构约定

```
src/
  types.ts        单一类型真源（不拆多个 .d.ts）
  lib/            无副作用工具（date/random/format/ics/copy-guard/reminder）
  db/             唯一持久化出口（Dexie）
  domain/         纯业务算法（禁止 import react / dexie）
  store/          UI 会话态 + Dexie 订阅 hooks
  components/     纯展示组件（禁止直接 import db）
  pages/          路由页面（允许调用 domain 与 store）
  copy/           全站文案（组件禁止硬编码中文长句）
  data/           静态种子内容（纯数据，无逻辑）
```

**依赖方向（单向，禁止逆向）**：`pages → components → store → domain → lib`，`pages/components → db`（仅通过 store/hooks）。

### 9.2 命名规范

| 对象 | 规范 | 示例 |
|---|---|---|
| 文件 | kebab-case（组件文件 PascalCase） | `plan-generator.ts`、`TaskCard.tsx` |
| React 组件 | PascalCase | `TodayTaskModal` |
| Hook | `useXxx` | `useTodayTasks` |
| 领域函数 | camelCase 动词开头 | `computeSupply`、`distribute` |
| 常量 | UPPER_SNAKE | `HIGH_COGNITIVE_KEYWORDS` |
| Dexie 表 | camelCase 复数 | `dailyPlans`、`wrongQuestions` |
| 实体 id | 语义化（非 uuid）用于静态数据；uuid 仅用于运行时生成的 task/checkIn | `cpa-accounting-ch13`、`q-cpa-acc-ch06-003` |

### 9.3 日期处理约定（**最容易出 bug，务必遵守**）

| 规则 | 说明 |
|---|---|
| 日期键 | 一律 `YYYY-MM-DD` 字符串（`DateKey`），**本地时间** |
| ✅ 正确 | `format(new Date(), 'yyyy-MM-dd')` |
| ❌ 禁止 | `new Date().toISOString().slice(0, 10)` —— 会按 UTC 换算，东八区凌晨 0–8 点会错一天 |
| 时间戳字段 | `createdAt/updatedAt/checkedInAt` 用 `new Date().toISOString()`（UTC 存，显示时本地化） |
| 加减天 | 只用 `addDays(dateKey, n)`（内部 `addDays(parseISO(k), n)` 再 format 回字符串） |
| 时段时刻 | `TimeSlot.startTime` 是 `'19:00'` 字符串；`parseSlotTime(dateKey, '19:00')` → 本地 `Date` |
| 结算边界 | 一律本地时间 23:59；**当日不结算**，只结算到昨天 |
| 时间单位 | 内部一律**整数分钟**；学时显示 `minutes/60` 保留 1 位 |

### 9.4 状态管理约定

| 规则 | 说明 |
|---|---|
| 持久化数据 | **Dexie 是唯一真源**；组件通过 `store/hooks.ts` 的 `useLiveQuery` 订阅 |
| Zustand | **只放会话态**：当前路由、弹层开关、计时器、选中日期、通知授权态、引导步骤 |
| 禁止 | ❌ 把 `tasks[]` 复制进 Zustand；❌ 在组件里直接 `db.tasks.toArray()` |
| localStorage | 只镜像 6 个首屏字段：`{ onboardingDone, intensity, streakDays, todayTotalPlanned, todayTotalCompleted, lastSettledDate }`，写入时同步，读取仅用于首屏骨架， hydration 后以 Dexie 为准 |

### 9.5 错误处理约定

| 规则 | 说明 |
|---|---|
| 领域函数 | **不 throw**，返回 `Result<T>` = `{ok:true,data} \| {ok:false,error}` |
| UI 层 | `Result` 失败 → 用暖色 toast 提示，文案取自 `copy/strings.ts::ERROR.*`，**禁止 `alert()`** |
| 第三方能力 | `Notification` / `serviceWorker` / 剪贴板等能力**必须先能力检测**，失败静默降级，**不弹错、不重试弹窗** |
| 数据写入 | Dexie 批量写用 `bulkPut`；计划生成约 1500 条任务，必须**一次性 bulk 写入**（单条写入会超时） |

### 9.6 文案文件组织与「负面清单」落地（P0-24）

```
src/copy/strings.ts      // 分组导出：ONBOARDING / HOME / PLAN / PROGRESS / QUIZ / REWARD / REMINDER / DEFER / SETTINGS / ERROR
src/copy/copy-rules.ts   // NEGATIVE_WORDS / RECOMMENDED_PHRASES / assertCleanCopy(obj)
```

**负面清单（PRD 9.3，硬编码为常量）**：

```ts
export const NEGATIVE_WORDS = [
  '落后', '失败', '逾期', '惩罚', '又没', '没完成', '落后于',
  '你不行', '加油冲', '必须', '一定要', '别人都', '差距', '危险',
] as const;
// '警告' 为技术性例外（如「不缴费=报名无效」），单独白名单放行
```

**三级校验**：

| 级别 | 落地方式 |
|---|---|
| ① 运行期（dev） | `src/lib/copy-guard.ts` 在 `main.tsx` 中 `if (import.meta.env.DEV) assertCleanCopy(STRINGS)`，命中即 `console.error` 并在页面顶部显示红色横幅（开发环境可见，生产跳过） |
| ② 测试期（CI） | `tests/copy-guard.test.ts` 遍历 `STRINGS` 所有叶子字符串，`expect(hits).toEqual([])` |
| ③ 人工 | QA 按 PRD 附录 B「全站文案通过负面清单检查」逐屏排查 |

**推荐话术（放在 `RECOMMENDED_PHRASES`，鼓励使用）**：「还差一点」「这章先欠着」「我们慢慢追」「先缓一缓」「多学一点当然好，不学也完全没关系」。

### 9.7 其他

- **编码**：所有文件 UTF-8 无 BOM；`.ics` 输出 UTF-8 + CRLF。
- **提交**：`npm.cmd` 必须使用受管 Node 目录下的可执行文件；安装命令示例：
  `C:\Users\Administrator\.workbuddy\binaries\node\versions\22.22.2-3\npm.cmd install`
- **禁止**：全局 `npm i -g`；禁用 `any`（`tsconfig` 开 `noImplicitAny`）；禁用 `@ts-ignore`（如需，必须写注释说明理由）。

---

## 十、种子数据方案

### 10.1 八科与章节组织

| 科目 id | 科目 | 章节数 | `plannedHours` | `netHours` | `overlapWith` | `overlapRatio` |
|---|---|---|---|---|---|---|
| `primary-practice` | 初级会计实务 | 10 | 80 | **80** | — | — |
| `primary-law` | 经济法基础 | 8 | 60 | **60** | — | — |
| `intermediate-accounting` | 中级会计实务 | 25 | 200 | **60**（差异补漏） | `cpa-accounting` | 0.70 |
| `intermediate-finance` | 中级财务管理 | 10 | 120 | **30**（差异补漏） | `cpa-finance` | 0.75 |
| `intermediate-law` | 中级经济法 | 7 | 90 | **30**（差异补漏） | `cpa-law` | 0.65 |
| `cpa-accounting` | 注会·会计 | 30 | 350 | **350** | — | — |
| `cpa-finance` | 注会·财务成本管理 | 20 | 400 | **400** | — | — |
| `cpa-law` | 注会·经济法 | 12 | 120 | **120** | — | — |
| | **合计** | **122** | | **1130** | | |

> `netHours` 合计 = 1130 h，与 PRD 3.4 完全一致。

**组织方式**：全部 122 章放**单一文件** `src/data/chapters.ts`（约 205 行），按科目分组注释。理由：章节是静态只读数据，单文件便于 `seed.ts` 一次性导入、便于 QA 用「122 章全覆盖」一条断言校验；拆 8 个文件只增加 import 噪音。

### 10.2 章节 `estMinutes` 生成公式（工程师直接用，不要手填 122 个数）

```
step1  基础班总分钟 basicTotal(s) = s.plannedHours * 60 * stageRatio('basic')   // 0.55
step2  权重 w(ch) = 0.7 + 0.15 * (ch.importance - 1)                           // importance 1..5 → 0.7..1.3
step3  原始 raw(ch) = basicTotal(s) / s.chapterCount * w(ch)
step4  归一化 estMinutes(ch) = round(raw(ch) * basicTotal(s) / Σ raw)           // 保证 Σ = basicTotal
step5  clamp 到 [30, 400]
```

`importance` 与 `level` 由工程师按 PRD 3.3 的「主要知识模块」标注：标注 `★★★★★` 的（长投与合营、金融工具与保险合同、合并报表）`importance = 5, level = 'master'`；其余按教材常规重要性给 2–4。

`cognitive` / `memoryHeavy` / `slotPreference` **不手填**，由 `resolveSlotPreference(chapter)` 在 `seed.ts` 中计算后写入库（规则见 §2.5）。

### 10.3 题库规模与分布

| 阶段 | 规模 | 分布 |
|---|---|---|
| **P0（本批次交付）** | **366 题**（122 章 × 3） | 初级实务 30 / 经济法基础 24 / 中级实务 75 / 中级财管 30 / 中级经济法 21 / 注会会计 90 / 注会财管 60 / 注会经济法 36 |
| P1（P1-06） | ≥ 600 题 | 重点章 `isKeyChapter` 补到 5–8 题 |

**题型比例**：单选 60% / 多选 25% / 判断 15%（每章 3 题建议 2 单 + 1 判 或 2 单 + 1 多）。

**编写规范（避坑清单）**：

| # | 规则 |
|---|---|
| 1 | **不出现具体税率 / 免征额 / 折旧年限数字**（政策年年变，2027 教材下发后必然过时） |
| 2 | **不出现「根据 2026 年 XX 号文」**这类时效引用 |
| 3 | 侧重**基础概念与原理**（如「权责发生制与收付实现制的区别」「权益法与成本法的适用情形」） |
| 4 | 计算题用**可自洽的小数字**（如「购入价款 100 万元，增值税 13 万元」改为「不考虑相关税费」） |
| 5 | `explanation` **≥ 30 字**，必须解释「为什么其它选项错」 |
| 6 | 每题 `applicableYear = 2026`，`tags` 至少 1 个知识点标签 |
| 7 | id 格式 `q-{subjectShort}-ch{index}-{序号}` 保证稳定（.ics/备份引用） |

**压缩写法**：在 `src/data/questions/` 内定义构造器

```ts
const q = (chapterId: string, no: number) => (d: Omit<Question,'id'|'chapterId'>) => ({ id:..., chapterId, ...d });
```

使每题约占 8–10 行而非 15 行。

### 10.4 鼓励语与单词卡

**直接取 PRD 第 9 章原文，不得改写**（24 条鼓励语 + 26 张单词卡，含音标/词性/释义/中英例句/记忆提示），分别落 `src/data/encouragements.ts` 与 `src/data/words.ts`，`tone` 与 `level` 字段按 PRD 表格照抄。

---

## 十一、待明确事项与风险登记

### 11.1 需主理人 / 用户拍板的问题

| # | 问题 | 影响 | 架构师的默认处理 |
|---|---|---|---|
| **A1** | **P0-02 验收标准与 DECISIONS D4 直接冲突**：PRD 要求「注会会计/财管在**工作日晨间**出现概率 > 60%」，D4 要求「高认知难度章节**固定排晚间 A**，不排晨间」 | QA 验收会判不通过 | **按 D4 执行**，验收标准改为「注会会计/财管在**晚间 A** 出现概率 > 60%」。**请主理人确认并同步给 QA** |
| **A2** | **P0-01「122 章每章至少 1 个基础班看课任务」与 D2 自动裁剪冲突** | 裁剪后部分章节必然没有看课任务 | 改为「每章至少 1 个任务（看课 **或** 自测）」，被裁章节降级为自测并进「先欠着清单」，**122 章覆盖率仍为 100%**。请确认 |
| **A3** | **注会财管保留比例 0.40** 是否可接受？这意味着稳健档下注会财管大概率只能过线或不过 | 影响用户对「三证全冲」的预期 | 建议接受（D2 已明确「保初级+中级」），但请在首次生成计划的告知文案里说清楚。**建议主理人向用户复述一遍预期** |
| **A4** | **题库编写工作量**：366 题 × 平均 9 行 ≈ 3300 行纯内容，是本批次最大的体力活。是否接受「每章 3 题」为 P0 下限、600 题放 P1？ | 工期 | 已按此设计。若工期紧，建议**先交付初级 2 科 + 注会会计（144 题）**即可启动联调，其余增量补 |
| **A5** | **iOS 图标**：`apple-touch-icon` 需要 PNG。自写光栅化脚本（90 行、无依赖）vs 仅保留 SVG（iOS 主屏图标降级为网页截图） | 图标观感 | 默认尝试脚本方案；若工程师实现受阻，**允许降级**并在 README 说明 |
| **A6** | 是否需要**每周固定 1 天完全休息**（PRD Q6 建议周日 80% 量）？DECISIONS 未提 | 可持续性 | 默认**不设**固定休息日（稳健档本身量已小）；设置页提供「每周休息日」选择器（P1） |
| **A7** | 数据备份提醒频率（PRD Q8 建议每 7 天） | 数据安全 | 默认实现：设置页每 7 天显示一次温和提醒；**不做强制阻断** |

### 11.2 风险登记（架构视角补充，与 PRD 第十二章互补）

| # | 风险 | 等级 | 缓解措施 |
|---|---|---|---|
| **AR1** | **Windows 构建失败**：依赖装不上 / Tailwind 版本配置差异 / 中文路径 | 🔴 高 | ① 依赖只保留 7 个运行时 + 10 个开发时；② 锁定 Tailwind v3 配置方式；③ 全项目路径无中文、无空格；④ T01 就把 `npm run build` 跑通再做别的 |
| **AR2** | **计划生成性能**：约 1500 条任务 + 351 天循环 + 权重计算，可能超 3 秒（P0-01 要求 3 秒内） | 🟡 中 | ① 章节序列预扁平化（一次构建，逐日消费）；② 全部计算在内存完成，**最后一次 `bulkPut`**；③ 若仍慢，把 `progress_snapshots` 写入延后到结算时 |
| **AR3** | **顺延水填充分摊死循环** | 🟡 中 | 循环带 `guard < 20`；每轮必须 `progressed` 才继续 |
| **AR4** | **日期边界 bug**（跨月/跨年/闰年/DST/跨零点） | 🔴 高 | ① 统一 `date.ts` 出口，禁止组件直接 `new Date()` 算日期键；② `tests/settle.test.ts` 覆盖 2027-02-28、2026-12-31、2027-01-01 三个边界 |
| **AR5** | **中文 `.ics` 折叠导致 iOS 日历乱码** | 🟡 中 | 按 **75 字节**（非字符）折叠并加 BOM 兜底开关；导出后必须真机验证一次 |
| **AR6** | **IndexedDB 首次 seed 阻塞首屏** | 🟡 中 | seed 在引导页之后、生成计划前执行；显示「正在为你准备 122 章的内容」进度文案 |
| **AR7** | **用户中途上调强度档触发全量重排，误伤已有打卡记录** | 🔴 高 | 重排**只重建未完成（`pending`/`partial`）的任务**；`done` 任务与其 `check_ins`、`wrong_questions`、`progress_snapshots` 一律保留。此条写进 T06 验收 |
| **AR8** | 题库内容准确性无从校验（我们不是会计专家） | 🟡 中 | 题目限定为「基础概念题」；每题标注 `applicableYear`；设置页显著提示「题目依据 2026 年度教材，2027 教材下发后部分题目可能过时」 |

---

## 附录：给工程师的三条硬提醒

1. **先把 `npm run build` 跑通再写业务代码**（T01 结束就验收一次），Windows 上的构建问题越晚发现越贵。
2. **`src/domain/**` 必须是纯函数**——不 import React、不 import Dexie。这决定了算法能不能被单测覆盖，也决定了 P0-17~P0-20 这四条最复杂的需求能不能被验证。
3. **所有面向用户的中文长句写进 `src/copy/strings.ts`**，组件里只引用常量。P0-24 是 PRD 里唯一一条「全站级」的验收项，散落在组件里的硬编码文案会让它在上线前 1 天集中爆雷。

---

*（本文档为架构初稿，A1 / A2 两项冲突请主理人尽快确认，QA 严过关的验收标准需随之同步。）*



