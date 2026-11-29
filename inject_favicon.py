# -*- coding: utf-8 -*-
"""给所有前端页面注入站点图标引用（幂等：已存在则跳过）。"""
import pathlib

STATIC = pathlib.Path("static")
LINK = '<link rel="icon" type="image/svg+xml" href="/img/favicon.svg">'
ANCHOR = '<link rel="stylesheet" href="/static/css/style.css">'

changed, skipped, missing = [], [], []

for f in sorted(STATIC.glob("*.html")):
    s = f.read_text(encoding="utf-8")
    if "favicon.svg" in s:
        skipped.append(f.name)
        continue
    if ANCHOR not in s:
        missing.append(f.name)
        continue
    s = s.replace(ANCHOR, ANCHOR + "\n" + LINK, 1)
    f.write_text(s, encoding="utf-8")
    changed.append(f.name)

print("已注入 (%d): %s" % (len(changed), ", ".join(changed)))
print("已存在 (%d): %s" % (len(skipped), ", ".join(skipped)))
if missing:
    print("未找到样式表锚点 (%d): %s" % (len(missing), ", ".join(missing)))
else:
    print("未找到样式表锚点: 无")
