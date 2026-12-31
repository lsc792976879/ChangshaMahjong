import {randomBytes} from 'node:crypto';
export function sharedMedia(db){
  db.exec('CREATE TABLE IF NOT EXISTS pictures(id TEXT PRIMARY KEY,uid TEXT NOT NULL,kind TEXT NOT NULL,mime TEXT,bytes BLOB)');
  const pic=db.prepare('SELECT mime,bytes FROM pictures WHERE id=?');
  const sticker=db.prepare("SELECT 1 FROM pictures WHERE id=? AND kind='sticker'");
  function save(uid,kind,image){
    if(!['avatar','sticker'].includes(kind)||typeof image!=='string'||image.length>60000)throw Error('图片过大');
    const parts=/^data:image\/(webp|png);base64,([a-zA-Z0-9+/]+=*)$/.exec(image);
    if(!parts)throw Error('请上传 WebP 或 PNG');
    const b=Buffer.from(parts[2],'base64'),png=parts[1]==='png';
    if(b.length<30)throw Error('图片不完整');
    let w,h;
    if(png&&b.subarray(0,8).toString('hex')==='89504e470d0a1a0a'){
      w=b.readUInt32BE(16);h=b.readUInt32BE(20);
    }else if(!png&&b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP'){
      const type=b.toString('ascii',12,16);
      if(type==='VP8 '){w=b.readUInt16LE(26)&16383;h=b.readUInt16LE(28)&16383;}
      if(type==='VP8X'){w=b.readUIntLE(24,3)+1;h=b.readUIntLE(27,3)+1;}
      if(type==='VP8L'){w=(b.readUInt32LE(21)&16383)+1;h=((b.readUInt32LE(21)>>>14)&16383)+1;}
    }
    if(!w||!h||w>256||h>256)throw Error('无效的缩略图');
    const id=randomBytes(16).toString('hex');
    if(kind==='sticker'&&db.prepare("SELECT count(*) n FROM pictures WHERE uid=? AND kind='sticker'").get(uid).n>=24)
      throw Error('每位玩家最多共享 24 张表情');
    db.prepare('INSERT INTO pictures VALUES (?,?,?,?,?)').run(id,uid,kind,'image/'+parts[1],b);
    if(kind==='avatar')db.prepare("DELETE FROM pictures WHERE uid=? AND kind='avatar' AND rowid NOT IN (SELECT rowid FROM pictures WHERE uid=? AND kind='avatar' ORDER BY rowid DESC LIMIT 4)").run(uid,uid);
    return '/media/'+id;
  }
  return {save,get:id=>pic.get(id),
    isSticker:url=>typeof url==='string'&&/^\/media\/[0-9a-f]{32}$/.test(url)&&!!sticker.get(url.slice(7)),
    owns:(uid,url)=>typeof url==='string'&&/^\/media\/[0-9a-f]{32}$/.test(url)&&!!db.prepare("SELECT 1 FROM pictures WHERE uid=? AND id=? AND kind='avatar'").get(uid,url.slice(7)),
    list:uid=>db.prepare("SELECT id,uid FROM pictures WHERE kind='sticker' ORDER BY (uid=?) DESC,rowid DESC LIMIT 96").all(uid).map(r=>({url:'/media/'+r.id,mine:r.uid===uid})),
    remove:(uid,url)=>db.prepare("DELETE FROM pictures WHERE uid=? AND kind='sticker' AND id=?").run(uid,String(url).slice(7)).changes>0};
}
