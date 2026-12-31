# -*- coding: utf-8 -*-
"""不用 Gradle，手工用 aapt2 + javac + d8 + zipalign + apksigner 打 APK。
用法：python tools/build_apk.py
产物：dist/长沙麻将-v<版本>.apk
"""
from __future__ import annotations

import os
import json
import shutil
import subprocess
import sys
import zipfile
from hot_updates import generate, native_id
from pathlib import Path

ROOT_REAL = Path(__file__).resolve().parents[1]
JUNCTION = Path(r"C:\mjroot")


def ascii_root() -> Path:
    """aapt2 读不了中文路径，用 junction 换一条纯 ASCII 路径。"""
    if JUNCTION.exists():
        return JUNCTION
    subprocess.run(["cmd", "/c", "mklink", "/J", str(JUNCTION), str(ROOT_REAL)],
                   capture_output=True, text=True)
    if not JUNCTION.exists():
        raise SystemExit("无法创建 ASCII 路径 junction（C:\\mjroot）")
    return JUNCTION


ROOT = ascii_root()
SDK = ROOT / "tools" / "sdk"
BUILD_TOOLS = SDK / "build-tools" / "34.0.0"
PLATFORM = SDK / "platforms" / "android-34" / "android.jar"
JAVA_HOME = Path(r"C:\Program Files\Microsoft\jdk-17.0.19.10-hotspot")
JAVA = JAVA_HOME / "bin" / "java.exe"
JAVAC = JAVA_HOME / "bin" / "javac.exe"
KEYTOOL = JAVA_HOME / "bin" / "keytool.exe"
KEYSTORE = ROOT / "tools" / "lixian.keystore"
_password_file = ROOT_REAL / "tools" / ".signing-password"
STORE_PASSWORD = os.environ.get("MJ_STORE_PASSWORD") or (
    _password_file.read_text(encoding="utf-8-sig").rstrip("\r\n") if _password_file.is_file() else ""
)

ANDROID = ROOT / "android"
VERSION = '0.5.156'
BUILD = ROOT / ("build_apk_" + VERSION.replace(".", ""))
DIST = ROOT / "dist"
ASSETS = BUILD / "assets" / "www"
CLIENT_DIST = ROOT / "client" / "dist"
VERSION_CODE = int(VERSION.rsplit('.', 1)[1])
APK_NAME = f"长沙麻将-v{VERSION}.apk"

AAPT2 = BUILD_TOOLS / "aapt2.exe"
ZIPALIGN = BUILD_TOOLS / "zipalign.exe"
APKSIGNER = BUILD_TOOLS / "apksigner.bat"
D8 = BUILD_TOOLS / "d8.bat"


def run(cmd: list[str], cwd: Path | None = None) -> None:
    print("  $", Path(cmd[0]).name, cmd[1] if len(cmd) > 1 else "")
    proc = subprocess.run([str(c) for c in cmd], cwd=str(cwd) if cwd else None,
                          capture_output=True, text=True, encoding="utf-8", errors="replace")
    if proc.returncode != 0:
        print(proc.stdout[-4000:])
        print(proc.stderr[-4000:])
        raise SystemExit(f"命令失败({proc.returncode}): {cmd[0]}")


def ensure_keystore() -> None:
    if not STORE_PASSWORD:
        raise SystemExit("请设置 MJ_STORE_PASSWORD 或 tools/.signing-password")
    if KEYSTORE.exists():
        return
    print("[0/6] 生成签名用 keystore")
    run([KEYTOOL, "-genkeypair", "-keystore", KEYSTORE, "-alias", "lixian",
         "-keyalg", "RSA", "-keysize", "2048", "-validity", "10000",
         "-storepass", STORE_PASSWORD, "-keypass", STORE_PASSWORD,
         "-dname", "CN=Lixian Mahjong, OU=Self Use, O=Self Use, L=Lixian, ST=Hunan, C=CN"])


def prepare() -> None:
    print("[1/6] 准备素材")
    if ROOT.resolve() != ROOT_REAL or BUILD.resolve().parent != ROOT_REAL:
        raise SystemExit("构建目录不在当前项目，已停止")
    if BUILD.exists():
        shutil.rmtree(BUILD)
    ASSETS.mkdir(parents=True, exist_ok=True)
    (ASSETS.parent/'native-id').write_text(native_id(),encoding='ascii')
    if not CLIENT_DIST.joinpath("index.html").exists():
        raise SystemExit("缺少 client/dist，先跑 node tools/bundle.mjs")
    for item in CLIENT_DIST.iterdir():
        if item.name not in {'assets','js','css','index.html','game3d.html','bundle.js'}:
            continue
        dst = ASSETS / item.name
        if item.is_dir():
            # 下载中心的可选资源只在服务器分发。
            shutil.copytree(item, dst, ignore=shutil.ignore_patterns('optional') if item.name == 'assets' else None)
        else:
            shutil.copy2(item, dst)
    if not (ANDROID / "res" / "mipmap-hdpi" / "ic_launcher.png").exists():
        run([sys.executable, ROOT / "tools" / "make_icons.py"])


def compile_res() -> Path:
    print("[2/6] aapt2 compile")
    out = BUILD / "res.zip"
    run([AAPT2, "compile", "--dir", ANDROID / "res", "-o", out])
    return out


def link(compiled: Path) -> Path:
    print("[3/6] aapt2 link（含 assets）")
    unaligned = BUILD / "app-unaligned.apk"
    gen = BUILD / "gen"
    gen.mkdir(parents=True, exist_ok=True)
    run([AAPT2, "link", "-o", unaligned, "-I", PLATFORM,
         "--manifest", ANDROID / "AndroidManifest.xml",
         "-R", compiled, "--auto-add-overlay",
         "-A", BUILD / "assets",
         "--java", gen,
         "--min-sdk-version", "26", "--target-sdk-version", "34",
         "--version-code", str(VERSION_CODE), "--version-name", VERSION])
    return unaligned


def compile_java(gen: Path, out_dir: Path) -> list[Path]:
    print("[4/6] javac + d8")
    sources = [str(p) for p in (ANDROID / "src").rglob("*.java")]
    sources += [str(p) for p in gen.rglob("*.java")]
    classes = out_dir / "classes"
    classes.mkdir(parents=True, exist_ok=True)
    run([JAVAC, "-source", "11", "-target", "11", "-encoding", "UTF-8",
         "-classpath", PLATFORM, "-d", classes] + sources)
    dex_dir = out_dir / "dex"
    dex_dir.mkdir(parents=True, exist_ok=True)
    class_files = [str(p) for p in classes.rglob("*.class")]
    run([D8, "--release", "--min-api", "26", "--lib", PLATFORM,
         "--output", dex_dir] + class_files)
    return [dex_dir / "classes.dex"]


def add_dex_and_align(unaligned: Path, dex_files: list[Path]) -> Path:
    print("[5/6] 塞入 classes.dex + zipalign")
    with zipfile.ZipFile(unaligned, "a", zipfile.ZIP_DEFLATED) as zf:
        for dex in dex_files:
            zf.write(dex, dex.name)
    aligned = BUILD / "app-aligned.apk"
    run([ZIPALIGN, "-f", "4", unaligned, aligned])
    return aligned


def sign(aligned: Path) -> Path:
    print("[6/6] apksigner 签名")
    DIST.mkdir(parents=True, exist_ok=True)
    out = DIST / APK_NAME
    if out.exists():
        out.unlink()
    run([APKSIGNER, "sign", "--ks", KEYSTORE, "--ks-pass", "pass:"+STORE_PASSWORD,
         "--key-pass", "pass:"+STORE_PASSWORD, "--ks-key-alias", "lixian",
         "--min-sdk-version", "26", "--out", out, aligned])
    run([APKSIGNER, "verify", "--min-sdk-version", "26", out])
    return out


def check_release_notes() -> None:
    policy = json.loads((ROOT / "server" / "release.json").read_text(encoding="utf8"))
    entries = policy.get("history", [])
    if policy.get("latest") != VERSION_CODE or [e.get("build") for e in entries] != list(range(VERSION_CODE, 108, -1)):
        raise SystemExit("请在 server/release.json 按新到旧补全每个版本的更新公告")
    for entry in entries:
        items = entry.get("items")
        if not isinstance(items, list) or not items or any(not isinstance(s, str) or not s.strip() or len(s) > 500 for s in items):
            raise SystemExit(f"v0.5.{entry['build']} 的更新公告为空或格式错误")


def main() -> None:
    check_release_notes()
    for tool in (AAPT2, ZIPALIGN, APKSIGNER, D8, PLATFORM, JAVAC, KEYTOOL):
        if not Path(tool).exists():
            raise SystemExit(f"缺少工具：{tool}")
    ensure_keystore()
    prepare()
    compiled = compile_res()
    unaligned = link(compiled)
    dex = compile_java(BUILD / "gen", BUILD)
    aligned = add_dex_and_align(unaligned, dex)
    apk = sign(aligned)
    policy=json.loads((ROOT/'server/release.json').read_text(encoding='utf8'))
    # 热更文件需要同卷原子替换，使用实际路径，避免跨盘符的 junction。
    generate(ROOT_REAL / "dist" / APK_NAME,policy['hotBase'],VERSION_CODE,JAVA,KEYSTORE,STORE_PASSWORD)
    from android_updates import prepare as updates
    updates(VERSION_CODE, ROOT_REAL / "dist" / APK_NAME, ROOT_REAL / "dist")
    size_mb = apk.stat().st_size / 1024 / 1024
    print(f"\n完成：{apk}（{size_mb:.2f} MB）")


if __name__ == "__main__":
    main()
