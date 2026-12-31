# -*- coding: utf-8 -*-
"""反转 PowerShell 5.1 Get-Content(ANSI)/Set-Content(UTF8) 造成的二次乱码：
当前文件 = BOM + UTF8( cp936_decode(原UTF8字节) )；反转即还原。"""
import sys

p = sys.argv[1]
data = open(p, 'rb').read()
if data.startswith(b'\xef\xbb\xbf'):
    data = data[3:]
    print('stripped UTF-8 BOM')
text = data.decode('utf-8')
try:
    orig = text.encode('cp936')
except UnicodeEncodeError as e:
    print('FAIL cp936 encode:', e)
    sys.exit(1)
open(p, 'wb').write(orig)
print('OK restored, bytes=', len(orig))
print(repr(orig[:40]))
