import json, io

d = json.load(open(r"C:\Users\Administrator\WorkBuddy\2026-09-19-00-20-27\exam-buddy\logs\t05.json", encoding="utf-8"))
out = []
out.append(f"total={d.get('numTotalTests')} passed={d.get('numPassedTests')} failed={d.get('numFailedTests')}")
for f in d.get("testResults", []):
    fname = f.get("name", "").split("\\")[-1]
    bad = [a for a in f.get("assertionResults", []) if a.get("status") == "failed"]
    if not bad:
        continue
    out.append("\n" + "=" * 70)
    out.append(f"### {fname}  ({len(bad)} failed)")
    for a in bad:
        out.append("")
        out.append("▸ " + " > ".join(a.get("ancestorTitles", []) + [a.get("title", "")]))
        for m in a.get("failureMessages", [])[:1]:
            lines = [l for l in m.splitlines() if l.strip()]
            out.append("   " + "\n   ".join(lines[:14]))
open(r"C:\Users\Administrator\WorkBuddy\2026-09-19-00-20-27\exam-buddy\logs\t05-clean.txt", "w", encoding="utf-8").write("\n".join(out))
print("OK")
