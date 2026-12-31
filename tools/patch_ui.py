# -*- coding: utf-8 -*-
"""给 ui.js 打补丁：1) rules.seats 兜底（Game.start 用 rules.seats 建玩家数组）
2) render() 崩了把 stack 写进 document.title，便于无头浏览器读取。"""
import re

P = r'D:\develop\澧县狂欢麻将\client\js\ui.js'
s = open(P, encoding='utf-8').read()

# 1) 找到 openGame 里的 rules 定义（可能已被前几次失败的补丁改成了 Object.assign 版本）
pat = re.compile(r'[ \t]*const rules = [^\n]*opts\.rules[^\n]*\n(?:[ \t]*if \(!rules\.[a-zA-Z]+\)[^\n]*\n)*')
m = pat.search(s)
if not m:
    # 退回到最原始的写法
    pat = re.compile(r'[ \t]*const rules = opts\.rules \|\| \{\};\n')
    m = pat.search(s)
assert m, 'rules definition not found'

block = (
    "  const rules = Object.assign({}, opts.rules || {});\n"
    "  if (!rules.seats) rules.seats = 4;\n"
    "  if (!rules.birds) rules.birds = 2;\n"
    "  if (!rules.gangReveal) rules.gangReveal = 2;\n"
    "  if (rules.seats < 4) rules.seats = 4;\n"
)
s = s[:m.start()] + block + s[m.end():]

# 2) 末尾的首次渲染包一层，出错时把堆栈写到标题
old_tail = "  render();\n  renderLog();\n  drive(true);"
new_tail = (
    "  try {\n"
    "    render();\n"
    "  } catch (e) {\n"
    '    document.title = "RENDER_ERR " + (e && e.stack ? e.stack : e);\n'
    "    throw e;\n"
    "  }\n"
    "  renderLog();\n"
    "  drive(true);"
)
if old_tail in s:
    s = s.replace(old_tail, new_tail, 1)
    print('tail instrumented')
else:
    print('WARN: tail pattern not found')

open(P, 'w', encoding='utf-8', newline='\n').write(s)
print('patched, seats block ok =', "if (!rules.seats) rules.seats = 4;" in s)
