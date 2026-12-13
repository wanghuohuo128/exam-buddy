# 会计上岸搭子 · exam-buddy

给"白天上班、晚上备考"的人用的一份**排得完的计划**：把一年的备考时间按供需核算排进每天的时段，自动裁剪到能完成，然后靠打卡、鼓励语和错题重练把人留在这条线上。

- **形态**：PWA 响应式网页（移动端优先，≥1280px 双栏）
- **数据**：全部存本机 IndexedDB，**零后端 / 零账号 / 零联网同步**
- **面向**：初级 + 中级 + 注会 三场考试、8 个科目、122 章

> 架构与需求文档在 `docs/`：`PRD.md`（需求）、`DECISIONS.md`（决策，**冲突时以此为准**）、`ARCHITECTURE.md`（架构与任务分解）、`SYLLABUS-CHECK-2025.md`、`ARCH-D12.md`。

---

## 环境要求

- **Node 22**（本项目在受管 Node `22.22.2-3` 上构建验证）
- npm 10+
- Windows 下如使用受管 Node，安装命令形如：
  `C:\Users\Administrator\.workbuddy\binaries\node\versions\22.22.2-3\npm.cmd install`

依赖全部装在项目内 `node_modules`，**不使用 `-g` 全局安装**。

## 快速开始

```bash
npm install          # 安装依赖
npm run dev          # 开发服务器（默认 http://localhost:5173）
npm run build        # 完整类型检查（含测试文件）+ 生产构建，产物在 dist/
npm run preview      # 本地预览构建产物（验证 PWA / 离线必须用它）
npm run test         # 领域层单测（vitest，node 环境）
npm run lint         # ESLint（TS + react-hooks）
npm run verify       # 提交前一道过：typecheck:all + lint + test
npm run icons        # 重新生成 PWA PNG 图标（icon-180/192/512）
```

## 数据与备份

| 存什么 | 存哪 |
|---|---|
| 计划、打卡、错题本、题库、进度快照等 20 张表 | IndexedDB `exam_buddy`（Dexie） |
| 首屏骨架用的 6 个字段（onboardingDone / intensity / streak / 今日计划与完成 / lastSettledDate） | localStorage `exam-buddy.mirror`，**只用于首屏加速**，hydration 后以 IndexedDB 为准 |

设置页 →「数据」可**导出全量 JSON**、**导入还原**（先清库后写入）。换手机、清浏览器数据前请先导出。

## PWA 与离线

- 手写 `public/manifest.webmanifest` + `public/sw.js`（**不引入** `vite-plugin-pwa` / workbox）
- Service Worker 只在生产构建注册（`import.meta.env.PROD`），开发期不注册，避免缓存干扰
- 验证步骤：`npm run build && npm run preview` → Chrome DevTools Lighthouse 检查"可安装" → Application → Service Workers 勾 Offline → 刷新应能打开、打卡、做题

## 部署（GitHub Pages）

线上地址：**https://wanghuohuo128.github.io/exam-buddy/**（HTTPS，可直接「添加到主屏幕」）

- 流水线：`.github/workflows/deploy-pages.yml` —— 推 `master` 即自动 `npm ci` → `npm run build`（含 typecheck）→ 发布到 Pages；也可在 Actions 页手动 `workflow_dispatch`
- 构建产物不入仓库（`dist/` 在 `.gitignore`），由 CI 现场构建；Pages 的 Source 为 **GitHub Actions**（非 branch）
- `vite.config.ts` 的 `base: './'` 是子路径托管的前提，改为绝对路径会导致 `/exam-buddy/` 下资源 404
- 手机安装：Chrome/Safari 打开上面的地址 → 分享/菜单 → 添加到主屏幕；首次联网打开后 Service Worker 会缓存 App Shell，之后可离线使用
- 注意：路由是 `HashRouter`，深链接形如 `.../exam-buddy/#/quiz`；直接访问 `/exam-buddy/quiz` 会 404（Pages 无 SPA 回退），属预期

## 提醒（四层降级，不依赖 Web Push）

| 层 | 手段 | 可靠性 |
|---|---|---|
| L0 | 打开 App 时的今日任务条（今日页顶部）| ⭐⭐⭐⭐⭐ |
| L1 | 浏览器 Notification：到达"时段开始 − 提前分钟数"时由页面调度器推送 | 桌面 ⭐⭐⭐ / iOS ⭐ |
| L2 | **导出 .ics 到系统日历**（设置页，7/30/90 天）| iOS / Google / Outlook ⭐⭐⭐⭐⭐ |
| L3 | 诚实告知：iOS 上网页推送可能收不到，建议用日历 | — |

通知需要用户**主动**在设置页点「开启提醒」授权；页面关掉后 L1 不会工作（PWA 没有可靠的 Web Push），所以在 iOS 上首选 .ics 导出。

## 目录结构

```
src/
  types.ts        单一类型真源
  lib/            无副作用工具（date / ics / format / random / copy-guard / reminder）
  db/             唯一持久化出口（Dexie schema、seed、backup）
  domain/         纯业务算法（禁止 import react / dexie）
  store/          UI 会话态（zustand）+ Dexie 订阅 hooks
  components/     展示组件（禁止直接 import db）
  pages/          路由页面
  copy/           全站文案常量（组件禁止硬编码中文长句）
  data/           静态种子内容（科目 / 章节 / 题库 / 鼓励语 / 单词 / 日历）
tests/            领域层与回归测试
scripts/          内容生成与自检脚本（Python / Node）
docs/             需求、决策、架构文档
public/           manifest / sw.js / 图标
```

**分层铁律**（改动时请保持）：

1. `src/domain/**` 全是**纯函数** —— 不 import React、不 import Dexie，可在 node 环境直接单测
2. `src/db/**` 是唯一持久化出口，领域层不直接碰 Dexie
3. 组件不直接读写 Dexie，统一走 `src/store/hooks.ts` 的 `useLiveQuery` 封装
4. UI 文案一律取自 `src/copy/strings.ts`，负面清单由 `tests/copy-guard.test.ts` 把关
5. 日期键一律用 `lib/date.ts` 的 `todayKey()/addDays()`，**禁止** `new Date().toISOString().slice(0,10)`（东八区会错一天）

## 已知限制

- 题库为每章 3 题（P0 口径）；若把自测题数设得比该章题量多，会**混入同科目其它章节的题目**，页面会明确提示
- 题目依据 2026 年度教材编写，2027 教材下发后部分题目可能过时
- 提醒的 L1（页面内通知）只在页面存活时有效；iOS 上请用 .ics 导出
