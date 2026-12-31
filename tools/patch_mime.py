# -*- coding: utf-8 -*-
"""给 mj_server.mjs 补 MIME（svg/wav/json），否则 <img src=*.svg> 在 Chromium 下不渲染。"""
import re

P = r'C:\mjroot\server\mj_server.mjs'
s = open(P, encoding='utf-8').read()
print('has MIME table:', 'const MIME' in s)
m = re.search(r'const MIME = \{[^}]*\}', s)
print('table:', m.group(0)[:300] if m else 'NOT FOUND')

need = {"'.svg'": "'image/svg+xml'", "'.wav'": "'audio/wav'", "'.json'": "'application/json'"}
if m:
    table = m.group(0)
    add = ''.join(f' {k}: {v},' for k, v in need.items() if k not in table)
    if add:
        new = table[:-1] + add + '\n}'
        s = s[:m.start()] + new + s[m.end():]
        open(P, 'w', encoding='utf-8', newline='\n').write(s)
        print('patched:', add)
    else:
        print('nothing to add')
else:
    print('MIME table not found; skip')
