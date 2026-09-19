import sys
from pypdf import PdfReader

pdf_path = r"C:\Users\Administrator\WorkBuddy\2026-09-19-00-20-27\exam-buddy\logs\kaogang2025.pdf"
reader = PdfReader(pdf_path)
lines = [f"TOTAL_PAGES={len(reader.pages)}"]
for i, page in enumerate(reader.pages):
    try:
        text = page.extract_text() or ""
    except Exception as e:
        text = f"<extract error: {e}>"
    first = " | ".join([l.strip() for l in text.splitlines() if l.strip()][:3])
    lines.append(f"[p{i+1}] {first}")

out = "\n".join(lines)
with open(r"C:\Users\Administrator\WorkBuddy\2026-09-19-00-20-27\exam-buddy\logs\pdf-outline.txt", "w", encoding="utf-8") as f:
    f.write(out)
print("OK")
