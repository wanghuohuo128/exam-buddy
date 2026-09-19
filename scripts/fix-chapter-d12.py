"""
D12 章节校订：按《2025 年注册会计师全国统一考试大纲》对齐「注会·会计」。

改动三处（总量守恒：30 章 / 90 题 / 全局 122 章不变）：
  1. src/data/chapters.ts                     —— 删「保险合同」(旧 14)，在「合并财务报表」前插「企业合并」(新 23)
  2. src/data/questions/q-cpa-accounting.ts   —— 同步：删该章 3 题、补「企业合并」3 题、重编号 15-23 → 14-22
  3. src/data/coverage.ts                     —— 按「标题 → 新序号」映射重写 cpa-accounting-chNN 引用

序号一律由「新标题列表中的位置」推导，不做人工算术。
"""
import re

BASE = r"C:\Users\Administrator\WorkBuddy\2026-09-19-00-20-27\exam-buddy"
DROP_TITLE = "保险合同"
INSERT_TITLE = "企业合并"
ANCHOR_TITLE = "合并财务报表"
NEW_REST = "5, 'master', '企业合并'],"

# ══════════════ 1. chapters.ts ══════════════
chap_path = BASE + r"\src\data\chapters.ts"
lines = open(chap_path, encoding="utf-8").read().split("\n")

row_re = re.compile(r"^(\s*)\['cpa-accounting',\s*(\d+),\s*'([^']*)',\s*(.*)$")
slots, rows, order = [], {}, []
for i, ln in enumerate(lines):
    m = row_re.match(ln)
    if m:
        slots.append(i)
        order.append(m.group(3))
        rows[m.group(3)] = (m.group(1), m.group(4))

print("旧顺序(%d 章): %s" % (len(order), " / ".join(f"{n}{t}" for n, t in enumerate(order, 1))))

new_order = [t for t in order if t != DROP_TITLE]
new_order.insert(new_order.index(ANCHOR_TITLE), INSERT_TITLE)
assert len(new_order) == len(order), "章节数必须守恒"
print("新顺序(%d 章): %s" % (len(new_order), " / ".join(f"{n}{t}" for n, t in enumerate(new_order, 1))))

old_index = {t: i + 1 for i, t in enumerate(order)}
new_index = {t: i + 1 for i, t in enumerate(new_order)}
id_map = {old_index[t]: new_index[t] for t in new_order if t in old_index}

default_indent = rows[order[0]][0]
for slot, t in zip(slots, new_order):
    indent, rest = rows.get(t, (default_indent, NEW_REST))
    if t == INSERT_TITLE:
        indent, rest = default_indent, NEW_REST
    rest = re.sub(r"^\d+", str(new_index[t]), rest)
    lines[slot] = f"{indent}['cpa-accounting', {new_index[t]}, '{t}', {rest}"

open(chap_path, "w", encoding="utf-8", newline="\n").write("\n".join(lines))
print("[1/3] chapters.ts 已更新")

# ══════════════ 2. q-cpa-accounting.ts ══════════════
q_path = BASE + r"\src\data\questions\q-cpa-accounting.ts"
qlines = open(q_path, encoding="utf-8").read().split("\n")

cmt_re = re.compile(r"^\s*// 第 (\d+) 章 (.*)$")
blocks = []
for ln in qlines:
    m = cmt_re.match(ln)
    if m:
        blocks.append([m.group(2).strip(), []])
    elif blocks and ln.strip().startswith("[") and len(blocks[-1][1]) < 3:
        blocks[-1][1].append(ln)

print("\n题库旧块(%d): %s" % (len(blocks), " / ".join(f"{t}({len(q)})" for t, q in blocks)))

NEW_QS = [
    "[{n}, 'single', '同一控制下的企业合并，合并方取得的被合并方资产和负债应当（　）。', ['A. 按照合并日被合并方的账面价值计量', 'B. 按照被合并方净资产的公允价值计量', 'C. 按照支付对价的公允价值重新计量', 'D. 一律按照评估价值重新计量'], 'A', '同一控制下合并不构成购买交易，按被合并方在最终控制方合并财务报表中的账面价值份额入账，差额调整资本公积等权益项目，不确认损益也不产生商誉。', 3, ['同一控制合并'], true],",
    "[{n}, 'judge', '非同一控制下企业合并中，合并成本小于取得的被购买方可辨认净资产公允价值份额的差额，复核后仍存在的应当计入当期损益。（　）', ['A. 正确', 'B. 错误'], 'A', '该差额本质为廉价购买利得，复核计量无误后计入营业外收入，不得确认为负商誉资产。', 3, ['廉价购买利得'], true],",
    "[{n}, 'multiple', '下列各项中，属于判断一组资产是否构成“业务”应当考虑的要素有（　）。', ['A. 是否存在投入', 'B. 是否存在加工过程', 'C. 是否存在产出', 'D. 加工过程是否实质性有助于产出的形成'], 'ABCD', '业务需同时具备投入、加工过程和产出，且加工过程必须实质性地有助于产出的形成；仅持有资产不构成业务。', 3, ['业务界定'], false],",
]

by_title = dict(blocks)
q_order = [t for t, _ in blocks]
new_q_order = [t for t in q_order if t != DROP_TITLE]
new_q_order.insert(new_q_order.index(ANCHOR_TITLE), INSERT_TITLE)

out_body = []
for i, t in enumerate(new_q_order, start=1):
    out_body.append(f"  // 第 {i} 章 {t}")
    if t == INSERT_TITLE:
        out_body.extend(tpl.format(n=i) for tpl in NEW_QS)
    else:
        out_body.extend(re.sub(r"^(\s*)\[\d+,", rf"\g<1>[{i},", q) for q in by_title[t])
    out_body.append("")

start = next(i for i, ln in enumerate(qlines) if ln.startswith("const TUPLES"))
end = next(i for i, ln in enumerate(qlines) if ln == "];")
new_q = "\n".join(qlines[: start + 1] + out_body + qlines[end:])
open(q_path, "w", encoding="utf-8", newline="\n").write(new_q)
print("[2/3] q-cpa-accounting.ts 已更新（%d 块）" % len(new_q_order))

# ══════════════ 3. coverage.ts ══════════════
cov_path = BASE + r"\src\data\coverage.ts"
cov = open(cov_path, encoding="utf-8").read()


def repl(m):
    n = int(m.group(1))
    if n not in id_map:
        raise SystemExit(f"[中止] coverage.ts 引用了已删除/不存在的 cpa-accounting-ch{n:02d}")
    return f"cpa-accounting-ch{id_map[n]:02d}"


cov_new, cnt = re.subn(r"cpa-accounting-ch(\d+)", repl, cov)
open(cov_path, "w", encoding="utf-8", newline="\n").write(cov_new)
print("[3/3] coverage.ts 已迁移 %d 处引用" % cnt)
print("\n序号映射(old→new, 仅列变化):", {k: v for k, v in sorted(id_map.items()) if k != v})
