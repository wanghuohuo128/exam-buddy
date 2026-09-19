import re
from pypdf import PdfReader

pdf_path = r"C:\Users\Administrator\WorkBuddy\2026-09-19-00-20-27\exam-buddy\logs\kaogang2025.pdf"
reader = PdfReader(pdf_path)

CN = "一二三四五六七八九十"
lvl1_re = re.compile(r"^\s*([" + CN + r"]+)、")
lvl2_re = re.compile(r"^\s*（([" + CN + r"]+)）")

SECTIONS = {
    "kuaiji": (3, 21),
    "caiguan": (46, 59),
    "jingjifa": (68, 91),
}

for name, (s, e) in SECTIONS.items():
    heads = []
    for p in range(s, e + 1):
        text = reader.pages[p - 1].extract_text() or ""
        for line in text.splitlines():
            line = line.strip()
            if not line:
                continue
            if lvl1_re.match(line):
                heads.append(f"\n[p{p}] {line}")
            elif lvl2_re.match(line):
                heads.append(f"    [p{p}] {line}")
    out_path = rf"C:\Users\Administrator\WorkBuddy\2026-09-19-00-20-27\exam-buddy\logs\kg-{name}-l2.txt"
    with open(out_path, "w", encoding="utf-8") as f:
        f.write(f"### {name} (p{s}-p{e}) 一级+二级标题 ###\n")
        f.write("\n".join(heads))

# 定位「保险合同」在会计科目中的出现位置
hits = []
for p in range(3, 22):
    text = reader.pages[p - 1].extract_text() or ""
    if "保险合同" in text:
        for line in text.splitlines():
            if "保险合同" in line:
                hits.append(f"[p{p}] {line.strip()}")
with open(r"C:\Users\Administrator\WorkBuddy\2026-09-19-00-20-27\exam-buddy\logs\kg-kuaiji-insurance.txt", "w", encoding="utf-8") as f:
    f.write("### 「保险合同」在会计科目正文中的出现位置 ###\n")
    f.write("\n".join(hits) if hits else "（未找到）")
print("OK")
