"""Isolated Android WebView integration: a QA app, QA key and loopback server only."""
import os, sys, tempfile, shutil, threading, subprocess, time, zipfile, json, re
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from pathlib import Path

root=Path('C:/mjroot')
assert root.resolve()==Path(__file__).resolve().parents[2]
sys.path.insert(0,str(root/'tools'))
from hot_updates import manifest
sdk=root/'tools/sdk'
bt=sdk/'build-tools/34.0.0'
platform=sdk/'platforms/android-34/android.jar'
adb=[sdk/'platform-tools/adb.exe','-s',sys.argv[1]]
pkg='com.lixian.hotqa'
port=18765
host='http://127.0.0.1:'+str(port)
def run(*args,data=None):
    return subprocess.run(list(map(str,args)),stdout=subprocess.PIPE,input=data,check=True,timeout=100).stdout.decode('utf8','replace')
if pkg in run(*adb,'shell','pm','list','packages',pkg) or str(port) in run(*adb,'reverse','--list'):
    raise SystemExit('QA target in use')
if 'com.lixian.mahjong' in run(*adb,'shell','ps','-A'):
    raise SystemExit('Game running on this instance')
wd=Path(tempfile.mkdtemp(prefix='hot-webview-',dir=root/'release'))
os.chdir(wd)
print(wd)
for sub in ['classes','gen','dex']:Path(sub).mkdir()
src=root/'android/src/com/lixian/mahjong'
app=(src/'MainActivity.java').read_text(encoding='utf8')
app=app.replace('https://47.116.162.71',host).replace('getString("nickname","")','getString("nickname","QA")')
app=app.replace('String path = url.getPath();','''String path = url.getPath();
                if(CLOUD.equals(origin) && ("/bundle.js".equals(path)||"/".equals(path)))new PlayerChoice().report("path "+path);
''')
app=app.replace('view.setPadding(0,0,0,bottom);','edge=Math.round(getResources().getDisplayMetrics().widthPixels*54f/1280f);view.setPadding(0,0,0,bottom);')
app=app.replace('new WebChromeClient(){','''new WebChromeClient(){
            @Override public boolean onConsoleMessage(ConsoleMessage message){
                new PlayerChoice().report("console "+message.lineNumber()+" "+message.message().substring(0,Math.min(150,message.message().length())));
                return true;
            }
''')
app=app.replace('private final class PlayerChoice {','''private final class PlayerChoice {
        @JavascriptInterface public void report(String msg){
            try(FileOutputStream o=openFileOutput("qa",MODE_APPEND)){o.write((msg+"\\n").getBytes());}catch(Exception ignored){}
        }
''')
base=json.loads((root/'server/release.json').read_text(encoding='utf8'))['latest']
target=base+1
build=root/f'build_apk_05{base}'
policy=json.dumps(dict(latest=target,minimum=126,hotBase=base,history=[dict(build=target,items=["QA"])]))
app=app.replace('String path = url.getPath();','''String path = url.getPath();
                if("/app-version.json".equals(path)){
                    WebResourceResponse r=new WebResourceResponse("application/json","UTF-8",new ByteArrayInputStream(
                        '''+json.dumps(policy)+'''.getBytes()));
                    r.setResponseHeaders(java.util.Collections.singletonMap("Access-Control-Allow-Origin","*"));
                    return r;
                }
                if(!CLOUD.equals(origin)&&!LOCAL.equals(origin))return unavailable();
''')
Path('MainActivity.java').write_text(app,encoding='utf8')
xml=(root/'android/AndroidManifest.xml').read_text(encoding='utf8').replace('package="com.lixian.mahjong"',f'package="{pkg}"')
xml=xml.replace('android:name=".','android:name="com.lixian.mahjong.').replace('android:usesCleartextTraffic="false"','android:usesCleartextTraffic="true" android:debuggable="true"')
xml=xml.replace('android:scheme="changshamj"','android:scheme="mj-hotqa"')
Path('AndroidManifest.xml').write_text(xml,encoding='utf8')
shutil.copytree(build/'assets','assets')
bundle=Path('assets/www/bundle.js')
old=bundle.read_text(encoding='utf8')
entry=Path('assets/www/index.html').read_text(encoding='utf8')
assert f'content="0.5.{base}"' in entry
bundle.write_text(old+"""
window.MJPlayer.report('HOME '+window.MJPlayer.buildCode());
const tickQA=setInterval(()=>{
 const button=document.querySelector('.update-panel .report-send');
 if(button&&!button.disabled){
  clearInterval(tickQA);
  const edge=parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--native-side'));
  const side=window.MJPlayer.safeSidePixels();
  if(side>0 && Math.abs(edge*devicePixelRatio-side)<=devicePixelRatio && Math.abs(screen.width-innerWidth)<3)
    window.MJPlayer.report('SAFE_AREA_OK '+edge+' '+innerWidth);
  window.MJPlayer.report('BUTTON '+button.textContent+' '+document.querySelector('.update-percent').textContent);
  if(button.textContent==='立即生效')setTimeout(()=>button.click(),1300);
 }
},100);
""",encoding='utf8')
new=old+"""
window.MJPlayer.report('BOOT '+window.MJPlayer.buildCode()+' BASE '+window.MJPlayer.baseBuild()+' '+location.hostname);
if(location.hostname==='appassets.androidplatform.net'){
 setTimeout(()=>document.querySelector('[data-view="net"]').click(),300);
}else{
 fetch('/table-v'+window.MJPlayer.buildCode()+'/js/content-test.js').then(r=>r.text()).then(s=>window.MJPlayer.report('CLOUD '+s));
}
"""
run(bt/'aapt2.exe','link','-o','base.apk','-I',platform,'--manifest','AndroidManifest.xml','-R',build/'res.zip','--auto-add-overlay','-A','assets','--java','gen')
run('javac','-source','11','-target','11','-encoding','UTF-8','-classpath',platform,'-d','classes','MainActivity.java',*[p for p in src.glob('*.java') if p.name!='MainActivity.java'],*Path('gen').rglob('*.java'))
run(bt/'d8.bat','--min-api','26','--lib',platform,'--output','dex',*Path('classes').rglob('*.class'))
with zipfile.ZipFile('base.apk','a',zipfile.ZIP_DEFLATED) as z:z.write('dex/classes.dex','classes.dex')
run(bt/'zipalign.exe','-f','4','base.apk','aligned.apk')
run('keytool','-genkeypair','-alias','qa','-keyalg','RSA','-dname','CN=HotQA','-keystore','qa.jks','-storepass','testonly','-validity','2')
run(bt/'apksigner.bat','sign','--ks','qa.jks','--ks-pass','pass:testonly','--out','qa.apk','aligned.apk')
folder=Path(f'game-update/{base}/{target}')
raw=manifest({},{'index.html':entry.replace(f'0.5.{base}',f'0.5.{target}').encode(),'bundle.js':new.encode(),'js/content-test.js':b'PATCH_OK'},base,target,folder)
(folder/'index').write_bytes(raw)
run('java',root/'tools/SignContent.java','qa.jks','qa',folder/'index',data=b'testonly\n')
bootstrap=re.search("html='(<!doctype html>.*gameEntry.*)';",(root/'server/mj_server.mjs').read_text(encoding='utf8'))[1].encode()
requests=[]
class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def do_GET(self):
        requests.append(self.path)
        if self.path=='/':print('UA',self.headers.get('User-Agent','')[-38:])
        if self.path=='/' and f'ChangshaMJ/{target} MJHot/{base}' in self.headers.get('User-Agent',''):
            data=bootstrap
            mime='text/html'
        elif re.fullmatch(rf'/game-update/{base}/{target}/(index|[a-f0-9]{{64}})',self.path):
            data=Path(self.path[1:]).read_bytes()
            mime='application/octet-stream'
        else:self.send_error(404);return
        self.send_response(200)
        self.send_header('Content-Length',str(len(data)))
        self.send_header('Content-Type',mime)
        self.end_headers()
        self.wfile.write(data)
server=ThreadingHTTPServer(('127.0.0.1',port),Handler)
threading.Thread(target=server.serve_forever,daemon=True).start()
run(*adb,'reverse','--no-rebind',f'tcp:{port}',f'tcp:{port}')
installed=False
try:
    assert 'Success' in run(*adb,'install','qa.apk')
    installed=True
    run(*adb,'shell','am','start','-n',pkg+'/com.lixian.mahjong.MainActivity')
    output=''
    for n in range(25):
        time.sleep(.45)
        result=run(*adb,'shell','run-as',pkg,'sh','-c',"'if test -f files/qa; then cat files/qa; fi'")
        if result!=output:
            output=result
            print(result)
        if 'CLOUD PATCH_OK' in result:break
    print('requests',len(requests),[r[:28] for r in requests[:8]])
    assert 'BUTTON 立即生效 100%' in output and f'BOOT {target} BASE {base} appassets.androidplatform.net' in output
    assert 'CLOUD PATCH_OK' in output
    assert 'SAFE_AREA_OK' in output
    print('WEBVIEW_INSTALL_FREE_OK')
finally:
    run(*adb,'reverse','--remove',f'tcp:{port}')
    if installed:run(*adb,'uninstall',pkg)
    server.shutdown()
