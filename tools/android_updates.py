"""Build Android update files from signed APKs. No credentials or user data."""
import argparse
import gzip
import hashlib
import os
from pathlib import Path
import re
import struct
import zipfile

ROOT = Path(__file__).resolve().parents[1]
MEDIA = re.compile(r'(?:assets/(?:audio|table|skins|stickers)/[A-Za-z0-9_./-]+\.(?:mp3|ogg|wav|webp|png|jpg|jpeg|gif|svg)|css/[A-Za-z0-9_./-]+\.css)')


def payloads(path, data):
    # Preserve compressed bytes verbatim. Headers, alignment, central directory
    # and the actual APK signing block are literals from the signed target.
    with zipfile.ZipFile(path) as apk:
        for entry in sorted(apk.infolist(), key=lambda f: f.header_offset):
            off = entry.header_offset
            start = off + 30 + sum(struct.unpack_from('<HH', data, off + 26))
            if entry.compress_size >= 256:
                yield start, data[start:start+entry.compress_size]


def atomic(path, data):
    temp = path.with_suffix(path.suffix + '.tmp')
    temp.write_bytes(data)
    os.replace(temp, path)


def patch(old, new, output):
    a, b = old.read_bytes(), new.read_bytes()
    offsets = {chunk: start for start, chunk in payloads(old, a)}
    buf = bytearray(b'MJD1' + hashlib.sha256(a).digest() + hashlib.sha256(b).digest())
    buf.extend(struct.pack('>I', len(b)))
    pos = 0
    for start, chunk in payloads(new, b):
        if chunk not in offsets:
            continue
        buf.extend(struct.pack('>III', start-pos, offsets[chunk], len(chunk)))
        buf.extend(b[pos:start])
        pos = start + len(chunk)
    buf.extend(struct.pack('>III', len(b)-pos, 0, 0))
    buf.extend(b[pos:])
    compressed = gzip.compress(buf, compresslevel=6, mtime=0)
    if len(compressed) >= len(b):
        return
    atomic(output, compressed)
    print(output.name, len(compressed), '/', len(b))


def media(base, build, source, output):
    # Always compare against the original APK, never the last overlay.
    output.mkdir(parents=True, exist_ok=True)
    rows = [f'MJM1 {build}']
    total = 0
    with zipfile.ZipFile(base) as apk:
        for f in sorted(source.rglob('*')):
            name = f.relative_to(source).as_posix()
            if not MEDIA.fullmatch(name) or '..' in name or not f.is_file():
                continue
            data = f.read_bytes()
            original = 'assets/www/' + name
            if original in apk.NameToInfo and apk.read(original) == data:
                continue
            total += len(data)
            if not 0 < len(data) <= 32*1024**2 or total > 96*1024**2 or len(rows)>1024:
                raise ValueError('资源超出限制 ' + name)
            digest = hashlib.sha256(data).hexdigest()
            atomic(output / digest, data)
            rows.append(f'{digest}\t{len(data)}\t{name}')
    atomic(output / 'index', ('\n'.join(rows)+'\n').encode('ascii'))
    print('media', build, 'changed', len(rows)-1, 'bytes', total)


def prepare(build, apk, dist):
    for prev in range(max(123,build-5),build):
        old = dist / f'长沙麻将-v0.5.{prev}.apk'
        if old.is_file():
            patch(old, apk, dist / f'update-{prev}-{build}.mjd')
    # Asset-only releases are explicitly generated with --media from client/.
    media(apk, build, ROOT/'client/dist', dist/'media'/str(build))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--media', type=int, required=True, help='installed base build')
    args = parser.parse_args()
    base = ROOT/'dist'/f'长沙麻将-v0.5.{args.media}.apk'
    media(base,args.media,ROOT/'client',ROOT/'dist/media'/str(args.media))
