import re
from pypdf import PdfReader

pdf_path = r"C:\Users\Administrator\WorkBuddy\2026-09-19-00-20-27\exam-buddy\logs\kaogang2025.pdf"
reader = PdfReader(pdf_path)

# sections: name -> (start_page, end_page) 1-based inclusive
SECTIONS = {
    "kuaiji": (3, 21),
    "caiguan": (46, 59),
    "jingjifa": (68, 91),
}

CN = "一二三四五六七八九十"
top_re = re.compile(r"^\s*([" + CN + r"]+)、")

for name, (s, e) in SECTIONS.items():
    tops = []
    for p in range(s, e + 1):
        text = reader.pages[p - 1].extract_text() or ""
        for line in text.splitlines():
            line = line.strip()
            if not line:
                continue
            if top_re.match(line):
                tops.append(f"[p{p}] {line}")
    out_path = rf"C:\Users\Administrator\WorkBuddy\2026-09-19-00-20-27\exam-buddy\logs\kg-{name}-tops.txt"
    with open(out_path, "w", encoding="utf-8") as f:
        f.write(f"### {name} (p{s}-p{e}) 一级标题 ###\n")
        f.write("\n".join(tops))
print("OK")
