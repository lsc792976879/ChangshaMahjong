// Loopback only. Serve the current game with an alternate home in a private preview folder.
import {cpSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join,basename} from 'node:path';
const root=fileURLToPath(new URL('../../',import.meta.url)),demo=join(root,'tools','town');
const stage=join(root,'release','town-local'),web=join(stage,'www');
mkdirSync(web,{recursive:true});
for(const f of ['js','css','assets','game3d.html'])
  cpSync(join(root,'client',f),join(web,f),{recursive:true,filter:f=>basename(f)!=='web-entry.html'});
for(const f of ['town.js','town.css','art.js','courtyard.png'])cpSync(join(demo,f),join(web,f));
const html=readFileSync(join(root,'client','index.html'),'utf8')
  .replace(/<script>[\s\S]*?<\/script>/,'<link rel="preload" href="courtyard.png" as="image">')
  .replace(/<script type="module">[\s\S]*?<\/script>/,'<script type="module" src="town.js"></script>')
  .replace('</head>','<link rel="stylesheet" href="town.css"></head>');
writeFileSync(join(web,'index.html'),html);
process.argv=[...process.argv.slice(0,2),'--dir',web,'--logs',join(stage,'data'),'--host','127.0.0.1','--port','18956','--udp','0','--town-preview'];
await import('../../server/mj_server.mjs');
