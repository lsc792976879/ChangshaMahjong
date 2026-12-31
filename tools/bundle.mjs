// 把 ES module 打包成单个传统脚本（WebView 里 file:// 下不能用 type=module）
import {createHash} from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync, mkdirSync, copyFileSync, cpSync, existsSync, rmSync } from 'node:fs';
import {resourceCatalog} from '../client/js/resourcePacks.js';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from './vendor/qrcode-terminal/vendor/QRCode/index.js';
import qrLevel from './vendor/qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const client = join(root, 'client');
const dist = join(client, 'dist');
const build=JSON.parse(readFileSync(join(root,'server/release.json'),'utf8')).latest;
const versioned=html=>html.replace('<head>',`<head><meta name="mj-build" content="0.5.${build}">`);
mkdirSync(dist, { recursive: true });
mkdirSync(join(dist, 'css'), { recursive: true });

const order = ['rules.js', 'game.js', 'logic3d.js','bots.js','progression.js', 'store.js','fortune.js','feedback.js','safeArea.js','updates.js','account.js', 'profile.js', 'sound.js','chiPicker.js', 'ui.js','tableSession.js','dashboard.js','community.js','tableBack.js', 'netui.js', 'shell.js'];
order.splice(order.indexOf('account.js'),0,'resourcePacks.js');
const parts = [];
for (const f of order) {
  let code = readFileSync(join(client, 'js', f), 'utf8');
  // The small, signed entry supplies the build. A change to one table module
  // must not invalidate the whole lobby bundle just for the version string.
  if(f==='feedback.js'){
    const decl=`const clientVersion='0.5.${build}';`;
    if(!code.includes(decl))throw Error('反馈版本与发布版本不一致');
    code=code.replace(decl,`const clientVersion=document.head?.querySelector?.('meta[name="mj-build"]')?.content||'0.5.0';`);
  }
  code = code.replace(/^import[\s\S]*?from\s+['"][^'"]+['"];?/gm, '');
  code = code.replace(/^export\s*\{[^}]*\};?\s*$/gm, '');
  code = code.replace(/^export\s+(?=(const|let|class|function|async))/gm, '');
  parts.push(`// ---- ${f} ----\n${code.trim()}\n`);
}

// 可选的固定公网服务器地址（tools/public_server.txt）；写进去后 APK / 网页会自动连它
let defaultServer = '';
const cfgPath = join(here, 'public_server.txt');
if (existsSync(cfgPath)) defaultServer = readFileSync(cfgPath, 'utf8').trim().replace(/\/+$/, '');
const cfgLine = defaultServer ? `window.MJ_DEFAULT_SERVER = ${JSON.stringify(defaultServer)};\n` : '';

const bundle = `/* 澧县狂欢麻将 · 单文件包（自动生成，勿手改） */\n(function () {\n'use strict';\n${cfgLine}\n${parts.join('\n')}\n\nwindow.app = new Shell(document.getElementById('app'));\nwindow.MJPlayer?.contentLoaded?.(Number(clientVersion.split('.').pop()));\n})();\n`;

writeFileSync(join(dist, 'bundle.js'), bundle, 'utf8');

const html = readFileSync(join(client, 'index.html'), 'utf8').replace(
  /<script type="module">[\s\S]*?<\/script>/,
  '<script src="bundle.js"></script>',
);
writeFileSync(join(dist, 'index.html'), versioned(html), 'utf8');
cpSync(join(client,'css'), join(dist,'css'), {recursive:true});

// 牌面贴图 / 语音素材
// 3D 页使用独立模块，必须与大厅 bundle 和服务端同步更新。
copyFileSync(join(client, 'game3d.html'), join(dist, 'game3d.html'));
for (const file of [...order, 'render3d.js','callTiming.js','advice.js','audioPanel.js','micProcessor.js','roundPanel.js', 'diceMachine.js','dicePhysics.js','tableMedia.js','handPick.js','handLayout.js','river3d.js','riverPhysics.js','wall3d.js','table3d.js', 'theme.js', 'vendor']) {
  cpSync(join(client, 'js', file), join(dist, 'js', file), {recursive:true});
}
if (existsSync(join(client, 'assets'))) {
  // cpSync 是合并复制，退役语音不能从上一次构建混回网页清单或 APK。
  rmSync(join(dist,'assets/audio/calls'),{recursive:true,force:true});
  rmSync(join(dist,'assets/optional'),{recursive:true,force:true});
  for(const pack of resourceCatalog){
    const bytes=readFileSync(join(client,'assets/optional',pack.file));
    if(bytes.length!==pack.bytes||createHash('sha256').update(bytes).digest('hex')!==pack.hash)
      throw Error('下载中心资源与清单不一致 '+pack.file);
  }
  cpSync(join(client, 'assets'), join(dist, 'assets'), { recursive: true });
}

// 网页首屏只请求一份样式，下载条的大小随打包自动更新。APK 仍使用本地入口。
const styles=[...html.matchAll(/<link rel="stylesheet" href="(css\/[^"]+)">/g)];
const homeCSS=styles.map(([,file])=>readFileSync(join(dist,file),'utf8')).join('\n');
writeFileSync(join(dist,'css/home.css'),homeCSS);
// 整组摘要与旧版一致。分文件摘要用于校验跨版本复用和缺失文件补传。
const list=dir=>readdirSync(join(dist,dir),{recursive:true,withFileTypes:true})
  .filter(f=>f.isFile()).map(f=>join(f.parentPath,f.name).slice(dist.length+1).replaceAll('\\','/')).sort();
const scripts=list('js').filter(p=>p.endsWith('.js'));
const groups=[
 ['bundle.js','css/home.css','game3d.html',...scripts.filter(p=>!p.includes('/vendor/')),...list('css').filter(p=>p.endsWith('.css')&&!p.endsWith('home.css'))],
 scripts.filter(p=>p.includes('/vendor/')),
 list('assets/table').filter(p=>/\.(webp|svg|jpg)$|\/(back|felt|fox|panda|tiger_face)\.png$/.test(p)),
 list('assets/skins/riichi').filter(p=>/\.(png|svg|json)$/.test(p)),
 list('assets/stickers').filter(p=>/\.(png|webp|gif|jpg)$/.test(p)),
 ['assets/audio/kenney-click-001.wav','assets/audio/ui-D2.wav',...list('assets/audio').filter(p=>/\/(calls|quick)\/.+\.mp3$/.test(p))],
 ['assets/audio/river.mp3','assets/audio/kong.mp3']
];
const packs=groups.map(group=>{
 const bytes=group.map(f=>readFileSync(join(dist,f)));
 return [createHash('sha256').update(Buffer.concat(bytes)).digest('hex'),
   group.map((p,i)=>[p,bytes[i].length,createHash('sha256').update(bytes[i]).digest('hex')])];
});
const downloads={version:build,packs};
writeFileSync(join(dist,'web-cache.json'),JSON.stringify(downloads));
// 在打包时使用随项目 Node 附带的编码器，扫码不经过第三方服务。
// 只编码公开的安装包地址，不带邀请房间、浏览器登录码或当前页面参数。
const apkPath='/changsha-'+build+'.apk';
const qr=new QRCode(0,qrLevel.Q);
qr.addData('https://47.116.162.71'+apkPath);
qr.make();
const modules=qr.getModuleCount(),side=modules+8;
let pathData='';
for(let y=0;y<modules;y++){
  for(let x=0;x<modules;){
    if(!qr.isDark(y,x)){x++;continue;}
    const start=x;
    while(x<modules&&qr.isDark(y,x))x++;
    pathData+='M'+(start+4)+' '+(y+4)+'h'+(x-start)+'v1H'+(start+4)+'z';
  }
}
const svg='<svg class="apk-qr" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+side+' '+side+'" shape-rendering="crispEdges" role="img" aria-label="扫码下载长沙麻将安卓版"><rect width="100%" height="100%" fill="white"/><path fill="#24140c" d="'+pathData+'"/></svg>';
const withDownload=html=>html.replace('<!-- APK_QR -->',svg).replace('__APK_PATH__',apkPath).replace('__APK_VERSION__','0.5.'+build);
const invite=readFileSync(join(client,'assets/invite.html'),'utf8').replace(/href="\/changsha-\d+\.apk"/,'href="'+apkPath+'"');
writeFileSync(join(dist,'assets/invite.html'),withDownload(invite));
const web=withDownload(readFileSync(join(client,'web-entry.html'),'utf8'))
  .replace('__FIRST__',readFileSync(join(dist,'assets/table/first-122.webp')).toString('base64'))
  .replace('__FILES__',JSON.stringify(downloads));
writeFileSync(join(dist,'assets/web-entry.html'),versioned(web));

const hasAssets = existsSync(join(dist, 'assets'));
console.log(`bundle.js ${(bundle.length / 1024).toFixed(1)} KB${hasAssets ? ' + assets/' : ''}`);
