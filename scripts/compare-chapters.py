"""把 chapters.ts 的注会三科章节与 2025 官方考纲条目做精确比对。"""
import re

BASE = r"C:\Users\Administrator\WorkBuddy\2026-09-19-00-20-27\exam-buddy"

def norm(s):
    s = re.sub(r"[\s\u3000]", "", s)
    s = re.sub(r"[、,，.。（）()《》\-—／/]", "", s)
    return s

# 项目内章节标题（摘自 src/data/chapters.ts，仅注会三科，保持库内顺序）
PROJECT = {
    "cpa-accounting": ["总论","存货","固定资产","无形资产","投资性房地产","长期股权投资与合营安排",
        "资产减值","负债","职工薪酬","股份支付","借款费用","或有事项","金融工具","保险合同","租赁",
        "所有者权益","收入、费用和利润","政府补助","非货币性资产交换","债务重组","所得税","外币折算",
        "财务报告","合并财务报表","会计政策、会计估计及其变更和差错更正","资产负债表日后事项",
        "持有待售的非流动资产、处置组和终止经营","公允价值计量","政府及民间非营利组织会计","每股收益"],
    "cpa-finance": ["财务管理概述","财务报表分析和财务预测","价值评估基础","资本成本","投资项目资本预算",
        "债券、股票价值评估","期权价值评估","企业价值评估","资本结构","长期筹资",
        "股利分配、股票分割与股票回购","营运资本管理","产品成本计算","标准成本法","作业成本法",
        "本量利分析","短期经营决策","全面预算","责任会计","业绩评价"],
    "cpa-law": ["法律基本原理","基本民事法律制度","物权法律制度","合同法律制度","合伙企业法律制度",
        "公司法律制度","证券法律制度","企业破产法律制度","票据与支付结算法律制度","国有资产法律制度",
        "反垄断法律制度","涉外经济法律制度"],
}

# 考纲条目（摘自提取结果：会计=一级标题；财管/经济法=二级标题）
SYLLABUS = {
    "cpa-accounting": ["总论","存货","固定资产","无形资产","投资性房地产","长期股权投资与合营安排",
        "资产减值","负债","职工薪酬","股份支付","借款费用","或有事项","金融工具","租赁",
        "持有待售的非流动资产、处置组和终止经营","所有者权益","收入、费用和利润","政府补助","所得税",
        "非货币性资产交换","债务重组","外币折算","财务报告","会计政策、会计估计及其变更和差错更正",
        "资产负债表日后事项","企业合并","合并财务报表","每股收益","公允价值计量","政府及民间非营利组织会计"],
    "cpa-finance": ["财务管理概述","财务报表分析和财务预测","价值评估基础","资本成本","投资项目资本预算",
        "期权价值评估","企业价值评估","资本结构","长期筹资","股利分配、股票分割与股票回购",
        "营运资本管理策略","现金管理","应收账款管理","存货管理","短期债务管理",
        "产品成本计算","标准成本法","作业成本法","本量利分析","短期经营决策","全面预算","责任会计","业绩评价"],
    "cpa-law": ["法律基本原理","基本民事法律制度","物权法律制度","合同法律制度","合伙企业法律制度",
        "公司法律制度","证券法律制度","企业破产法律制度","票据与支付结算法律制度",
        "企业国有资产法律制度","反垄断法律制度","涉外经济法律制度"],
}

# 考纲条目 → 项目章节 的粗粒度归组（考纲多条合并到项目一章）
GROUP = {
    "cpa-finance": {
        "营运资本管理": ["营运资本管理策略","现金管理","应收账款管理","存货管理","短期债务管理"],
    },
    # 考纲将三个标题精简统称，项目用全称
    "cpa-law": {
        "国有资产法律制度": ["企业国有资产法律制度"],
    },
}
# 项目章节 → 考纲里可能以低层级出现的条目（存在但不构成"超纲"）
LOWER_LEVEL = {
    "cpa-finance": ["债券、股票价值评估"],  # 考纲 p48 三级条目「4.债券、股票价值评估」
}

lines = []
for subj, proj in PROJECT.items():
    syl = SYLLABUS[subj]
    grp = GROUP.get(subj, {})
    lower = LOWER_LEVEL.get(subj, [])
    proj_norms = {norm(p) for p in proj}
    grp_targets = {norm(m): t for t, members in grp.items() for m in members}

    missing, exact, grouped = [], [], []
    for s in syl:
        n = norm(s)
        if n in proj_norms:
            exact.append(s)
        elif n in grp_targets:
            grouped.append((s, grp_targets[n]))
        else:
            missing.append(s)

    extra = [p for p in proj
             if norm(p) not in {norm(x) for x in syl}
             and norm(p) not in {norm(t) for t in grp}
             and p not in lower]

    lines.append("=" * 62)
    lines.append(f"【{subj}】项目 {len(proj)} 章  vs  考纲 {len(syl)} 条")
    lines.append("")
    lines.append(f"  ✅ 标题完全一致：{len(exact)} 条")
    for t, target in grouped:
        lines.append(f"  ✅ 归组覆盖：考纲「{t}」→ 项目章节「{target}」")
    for p in lower:
        lines.append(f"  ✅ 低层级覆盖：项目章节「{p}」在考纲中以三级条目出现（非超纲）")
    lines.append("")
    lines.append(f"  ❌ 考纲有 / 项目缺失：{len(missing)} 条")
    for m in missing:
        lines.append(f"     ✗ {m}")
    lines.append("")
    lines.append(f"  ⚠️  项目有 / 考纲无：{len(extra)} 条")
    for e in extra:
        lines.append(f"     ! {e}")
    lines.append("")

with open(BASE + r"\logs\compare-result.txt", "w", encoding="utf-8") as f:
    f.write("\n".join(lines))
print("OK")
