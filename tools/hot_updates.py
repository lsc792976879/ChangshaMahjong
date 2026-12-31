"""Generate signed content patches for all compatible installed base APKs."""
from pathlib import Path
import hashlib
import os
import re
import subprocess
import zipfile
from android_updates import atomic

ROOT = Path(__file__).resolve().parents[1]
ENTRY = re.compile(r'index\.html|game3d\.html|bundle\.js|js/[A-Za-z0-9_./-]+\.js|css/[A-Za-z0-9_./-]+\.css|assets/(?:audio|table|skins|stickers)/[A-Za-z0-9_./-]+\.(?:mp3|ogg|wav|webp|png|jpg|jpeg|gif|svg|json)')


def native_id():
    """A Java, permission or Android resource change requires a fresh base."""
    digest = hashlib.sha256()
    for path in sorted((ROOT/'android').rglob('*')):
        if not path.is_file():
            continue
        content = path.read_bytes()
        if path.name == 'AndroidManifest.xml':
            content = re.sub(rb'android:version(?:Code|Name)="[0-9.]+"', b'', content)
        digest.update(path.relative_to(ROOT).as_posix().encode())
        digest.update(hashlib.sha256(content).digest())
    return digest.hexdigest()


def snapshot(apk):
    with zipfile.ZipFile(apk) as z:
        return {k[11:]: z.read(k) for k in z.namelist()
                if k.startswith('assets/www/') and ENTRY.fullmatch(k[11:]) and '..' not in k}


# 原包中的旧头像图集无法由热更物理删除。新版不再引用它们，旧设备可保留
# 只读原件。退役报牌也只放行原有的 3 × 35 个文件，其他缺失仍阻止发布。
RETIRED_PORTRAITS = {'assets/table/portraits.png', 'assets/table/heroes-122.webp'}
RETIRED_CALLS = {f'assets/audio/calls/{pack}/{clip}.mp3'
                 for pack in ('cnf', 'cnm', 'bj') for clip in (*range(34), 'hu-da')}


def manifest(old, new, base, target, directory):
    if old.keys()-new.keys()-RETIRED_PORTRAITS-RETIRED_CALLS:
        raise ValueError('删除游戏文件需升级基础包，或保留兼容文件')
    directory.mkdir(parents=True, exist_ok=True)
    rows = [f'MJH1 {base} {target}']
    size = 0
    for name, data in sorted(new.items()):
        if data == old.get(name):
            continue
        if not ENTRY.fullmatch(name) or '..' in name or '//' in name:
            raise ValueError('文件不在热更新目录 ' + name)
        size += len(data)
        if not 0 < len(data) <= 32*1024**2 or size > 96*1024**2 or len(rows)>2048:
            raise ValueError('热更新资源超限 ' + name)
        digest = hashlib.sha256(data).hexdigest()
        atomic(directory/digest, data)
        rows.append(f'{digest}\t{len(data)}\t{name}')
    print('MJH1', base, '->', target, 'files',len(rows)-1, 'bytes',size)
    data = ('\n'.join(rows)+'\n').encode('ascii')
    if len(data)>260000:
        raise ValueError('热更新清单过大')
    return data


def generate(apk, base, target, java, keystore, password):
    if not 128 <= base <= target:
        raise ValueError('不支持的基础包版本')
    if target == base:
        return
    new = snapshot(apk)
    indices = []
    for build in range(base, target):
        old = apk.parent/f'长沙麻将-v0.5.{build}.apk'
        with zipfile.ZipFile(old) as z:
            if z.read('assets/native-id').decode('ascii') != native_id():
                raise ValueError('安卓代码变动，请将 hotBase 提升至当前版本')
        out = apk.parent/'game-update'/str(build)/str(target)
        raw = manifest(snapshot(old),new,build,target,out)
        tmp = out/'index.unsigned'
        atomic(tmp,raw)
        indices.append(tmp)
    subprocess.run([java, ROOT/'tools/SignContent.java', keystore, 'lixian', *indices],
                   input=(password+'\n').encode(),check=True)
    for tmp in indices:
        os.replace(tmp,tmp.with_name('index'))
