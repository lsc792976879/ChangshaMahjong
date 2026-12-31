"""Run on a specified isolated emulator. Install only a new, temporary QA package."""
import hashlib, os, re, subprocess, sys, tempfile, threading, time, zipfile
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

root=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(root/'tools'))
from android_updates import patch
from hot_updates import manifest
sdk=Path('C:/mjroot/tools/sdk')
bt=sdk/'build-tools/34.0.0'
platform=sdk/'platforms/android-34/android.jar'
adb=[sdk/'platform-tools/adb.exe','-s',sys.argv[1]]
pkg='com.lixian.updateqa'
wd=Path(tempfile.mkdtemp(prefix='update-test-',dir=root/'release'))
os.chdir(wd)
def run(*args,input=None):
    return subprocess.run([str(p) for p in args],input=input,check=True,stdout=subprocess.PIPE,timeout=140).stdout.decode('utf8','replace')

if pkg in run(*adb,'shell','pm','list','packages',pkg) or '18764' in run(*adb,'reverse','--list'):
    raise SystemExit('Test instance already in use')
if run(*adb,'shell','ps','-A').find('com.lixian.mahjong')>=0:
    raise SystemExit('Game process is running on this instance')
src=root/'android/src/com/lixian/mahjong'
Path('classes').mkdir()
run('javac','-encoding','UTF-8','-source','11','-target','11','-classpath',platform,'-d','classes',
    *[src/f'{name}.java' for name in ('GameUpdate','ApkReader','UpdateFiles','MediaUpdates','ContentUpdates')],Path(__file__).with_name('UpdateQA.java'))
run(bt/'d8.bat','--min-api','26','--lib',platform,'--output','.',*Path('classes').rglob('*.class'))
run('keytool','-genkeypair','-alias','qa','-keyalg','RSA','-dname','CN=UpdateQA','-keystore','qa.jks','-storepass','testonly','-validity','2')
same=os.urandom(400000)
for v in range(124,128):
    Path('AndroidManifest.xml').write_text(f"""<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="{pkg}" android:versionCode="{v}">
    <uses-sdk android:minSdkVersion="26" android:targetSdkVersion="34"/>
    <uses-permission android:name="android.permission.INTERNET"/>
    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES"/>
    <application android:usesCleartextTraffic="true" android:label="Update QA"/>
    <instrumentation android:name="com.lixian.mahjong.UpdateQA" android:targetPackage="{pkg}"/>
    </manifest>""")
    run(bt/'aapt2.exe','link','-o','unsigned.apk','-I',platform,'--manifest','AndroidManifest.xml')
    with zipfile.ZipFile('unsigned.apk','a',zipfile.ZIP_DEFLATED) as apk:
        apk.write('classes.dex')
        apk.writestr('assets/constant',same)
        apk.writestr('assets/change',os.urandom(140000))
    run(bt/'zipalign.exe','-f','4','unsigned.apk','aligned.apk')
    run(bt/'apksigner.bat','sign','--ks','qa.jks','--ks-pass','pass:testonly','--out',f'changsha-{v}.apk','aligned.apk')
    if v in (125,126):
        path=Path(f'update-124-{v}.mjd')
        patch(Path('changsha-124.apk'),Path(f'changsha-{v}.apk'),path)
        if v==126:path.write_bytes(b'BAD'+path.read_bytes()[3:])

indices=[]
for version in range(129,135):
    folder=Path('game-update/128')/str(version)
    content={'js/render3d.js': b'g'*150000,'css/results.css':str(version).encode(),'bundle.js':b'bootstrap'}
    raw=manifest({},content,128,version,folder)
    if version==132: raw=raw.replace(b'css/results.css',b'css/../bad.css')
    (folder/'index').write_bytes(raw)
    indices.append(folder/'index')
run('java',root/'tools/SignContent.java','qa.jks','qa',*indices,input=b'testonly\n')
bad=indices[1]
bad.write_bytes(b'X'+bad.read_bytes()[1:] if bad.read_bytes()[0]!=88 else b'Y'+bad.read_bytes()[1:])
seen=[]
def sha(b):return hashlib.sha256(b).hexdigest()
class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def do_GET(self):
        start=int(self.headers.get('Range','bytes=0-')[6:-1])
        seen.append((self.path,start))
        index='/media-update/124/index'
        if self.path.startswith('/game-update/128/'):
            data=Path(self.path[1:]).read_bytes()
            if '/131/' in self.path and data==b'131':data=b'bad'
            if '/133/' in self.path and self.path.endswith('/index'):data=indices[0].read_bytes()
        elif self.path==index:
            i=sum(p==index for p,_ in seen)
            data=b'MJM1 124\n'
            if i<5:
                style=b'x'*(300 if i<3 else 400)
                data+=f'{sha(style)}\t{len(style)}\tcss/app.css\n'.encode()
            if self.headers.get('If-None-Match')=='"'+sha(data)+'"':
                self.send_response(304);self.end_headers();return
        elif self.path.startswith('/media-update/124/'):
            i=sum(p==index for p,_ in seen)
            data=b'x'*300 if i<3 else (b'y' if i==3 else b'x')*400
        elif re.fullmatch('/(update-124-12[56]\.mjd|changsha-12[567]\.apk)',self.path):
            data=Path(self.path[1:]).read_bytes()
        else:self.send_error(404);return
        self.send_response(206 if start else 200)
        if start:self.send_header('Content-Range',f'bytes {start}-{len(data)-1}/{len(data)}')
        self.send_header('Content-Length',str(len(data)-start));self.end_headers()
        if data==b'g'*150000 and not start:
            self.wfile.write(data[:9876]);self.close_connection=True;return
        try:
            for i in range(start,len(data),8192):
                self.wfile.write(data[i:i+8192])
                if self.path.endswith('125.mjd'):time.sleep(.05)
        except (BrokenPipeError,ConnectionResetError):pass

server=ThreadingHTTPServer(('127.0.0.1',18764),Handler)
threading.Thread(target=server.serve_forever,daemon=True).start()
run(*adb,'reverse','--no-rebind','tcp:18764','tcp:18764')
installed=False
try:
    assert 'Success' in run(*adb,'install','changsha-124.apk')
    installed=True
    result=run(*adb,'shell','am','instrument','-w',pkg+'/com.lixian.mahjong.UpdateQA')
    print(result[:900])
    assert 'OFFLINE_OK' in result
    assert 'SIGNED_GAME_OK' in result
    assert any(p.startswith('/game-update/128/129/') and n==9876 for p,n in seen)
    assert len([p for p,n in seen if p.startswith('/game-update/128/134/')])==2
    assert any(p.endswith('125.mjd') and n>0 for p,n in seen)
    assert not any(p.endswith('125.apk') for p,_ in seen)
    assert sum(p.startswith('/media-update/124/') for p,_ in seen)==8
finally:
    print('requests',len(seen),'resume offsets',[n for _,n in seen if n])
    run(*adb,'reverse','--remove','tcp:18764')
    if installed:run(*adb,'uninstall',pkg)
    server.shutdown()
