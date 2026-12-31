"""Local signed VoIP trial. Never write server policy, hot patches or the public APK."""
import os
import shutil
import zipfile

import build_apk as b
import hot_updates

def main():
    trial = b.ROOT / "preview" / "native-call"
    if not b.KEYSTORE.is_file() or b.VERSION_CODE != 140:
        raise SystemExit("仅允许使用既有签名和 v140 基线")
    if (b.CLIENT_DIST / 'js/audioPanel.js').read_bytes() != (b.ROOT / 'client/js/audioPanel.js').read_bytes():
        raise SystemExit("请先打包 v140 客户端")
    os.environ['JAVA_HOME'] = str(b.JAVA_HOME)
    b.ANDROID = trial / 'android'
    hot_updates.ROOT = trial
    b.VERSION, b.VERSION_CODE = '0.5.141', 141
    b.APK_NAME = '长沙麻将-v0.5.141-原生通话测试.apk'
    b.BUILD = b.ROOT / 'build_apk_call141'
    if b.BUILD.exists() and (b.BUILD.resolve() != b.ROOT_REAL / 'build_apk_call141' or not (b.BUILD/'assets/native-id').exists()):
        raise SystemExit("构建目录不是预期的测试目录")
    b.ASSETS = b.BUILD / 'assets/www'
    b.prepare()
    shutil.copyfile(trial / 'audioPanel.js', b.ASSETS / 'js/audioPanel.js')
    for path in [b.ASSETS / 'index.html', b.ASSETS / 'js/feedback.js']:
        data = path.read_bytes()
        if b'0.5.140' not in data:
            raise SystemExit(f'基线版本不符 {path}')
        path.write_bytes(data.replace(b'0.5.140', b'0.5.141'))
    package = b.link(b.compile_res())
    dex = b.compile_java(b.BUILD / "gen", b.BUILD)
    out = b.sign(b.add_dex_and_align(package, dex))
    with zipfile.ZipFile(out) as apk:
        assert apk.read("assets/native-id").decode() == hot_updates.native_id()
        assert b'beginVoice' in apk.read("assets/www/js/audioPanel.js")
        assert b'beginVoice' in apk.read("classes.dex")
    print(out, out.stat().st_size)

if __name__ == '__main__':
    main()
