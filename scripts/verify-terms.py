from pypdf import PdfReader

pdf_path = r"C:\Users\Administrator\WorkBuddy\2026-09-19-00-20-27\exam-buddy\logs\kaogang2025.pdf"
reader = PdfReader(pdf_path)
pages_text = {}
for i in range(len(reader.pages)):
    pages_text[i + 1] = reader.pages[i].extract_text() or ""

def probe(term, lo, hi):
    res = []
    for p in range(lo, hi + 1):
        t = pages_text[p]
        if term in t:
            for line in t.splitlines():
                if term in line:
                    res.append(f"[p{p}] {line.strip()}")
    return res or [f"（{term} 在 p{lo}-p{hi} 未出现）"]

lines = []
# 会计科目 p3-p21
lines.append("===== 会计 (p3-p21) 关键词核查 =====")
for term, lo, hi in [("保险合同", 3, 21), ("企业合并", 3, 21), ("持有待售", 3, 21), ("公允价值计量", 3, 21)]:
    lines.append(f"\n--- {term} ---")
    lines.extend(probe(term, lo, hi)[:6])

# 财务成本管理 p46-p59
lines.append("\n\n===== 财务成本管理 (p46-p59) 关键词核查 =====")
for term, lo, hi in [("债券", 46, 59), ("股票价值", 46, 59), ("营运资本", 46, 59), ("本量利", 46, 59)]:
    lines.append(f"\n--- {term} ---")
    lines.extend(probe(term, lo, hi)[:6])

# 全册核查保险合同
lines.append("\n\n===== 全册「保险合同」核查 =====")
found = [p for p in range(1, len(pages_text) + 1) if "保险合同" in pages_text[p]]
lines.append(f"出现页码: {found if found else '（全册未出现）'}")

with open(r"C:\Users\Administrator\WorkBuddy\2026-09-19-00-20-27\exam-buddy\logs\kg-verify.txt", "w", encoding="utf-8") as f:
    f.write("\n".join(lines))
print("OK")
