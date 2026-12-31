import {DatabaseSync} from 'node:sqlite';

// Only trusted server code constructs changes. One business event, one ledger
// entry, including both sides of an inventory/coin exchange.
export function openEconomy(file,catalog){
  const db=new DatabaseSync(file);
  db.exec(`
    PRAGMA busy_timeout=3000;
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS wallets(
      uid TEXT PRIMARY KEY, coins INTEGER NOT NULL CHECK(coins BETWEEN 0 AND 9007199254740991)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS inventory(
      uid TEXT NOT NULL REFERENCES wallets(uid), sku TEXT NOT NULL,
      qty INTEGER NOT NULL CHECK(qty>=0), PRIMARY KEY(uid,sku)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS journal(
      seq INTEGER PRIMARY KEY, uid TEXT NOT NULL REFERENCES wallets(uid),
      ref TEXT NOT NULL, reason TEXT NOT NULL, delta INTEGER NOT NULL,
      items TEXT NOT NULL, balance INTEGER NOT NULL, at INTEGER NOT NULL,
      UNIQUE(uid,ref)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS journal_by_player ON journal(uid,seq);
  `);
  const player=db.prepare('SELECT coins FROM wallets WHERE uid=?');
  const create=db.prepare('INSERT OR IGNORE INTO wallets VALUES(?,0)');
  const save=db.prepare('UPDATE wallets SET coins=? WHERE uid=?');
  const count=db.prepare('SELECT qty FROM inventory WHERE uid=? AND sku=?');
  const bag=db.prepare('SELECT sku,qty FROM inventory WHERE uid=? AND qty>0');
  const set=db.prepare('INSERT INTO inventory VALUES(?,?,?) ON CONFLICT(uid,sku) DO UPDATE SET qty=excluded.qty');
  const entry=db.prepare('SELECT reason,delta,items FROM journal WHERE uid=? AND ref=?');
  const record=db.prepare('INSERT INTO journal(uid,ref,reason,delta,items,balance,at) VALUES(?,?,?,?,?,?,?)');
  const list=db.prepare('SELECT seq,reason,delta,items,balance,at FROM journal WHERE uid=? ORDER BY seq DESC LIMIT 50');
  function snapshot(uid){
    return {coins:player.get(uid)?.coins??0,bag:Object.fromEntries(bag.all(uid).map(i=>[i.sku,i.qty])),
      ledger:list.all(uid).map(row=>({...row,items:JSON.parse(row.items)}))};
  }
  function post(uid,ref,{reason,coins=0,items={}}){
    if(typeof uid!=='string'||!uid||typeof ref!=='string'||!ref||ref.length>160||
       typeof reason!=='string'||!reason||!Number.isSafeInteger(coins))throw Error('无效流水');
    const changes=Object.entries(items).sort(([a],[b])=>a.localeCompare(b));
    if(!coins&&!changes.length)throw Error('空流水');
    for(const [id,n] of changes){
      if(!Object.hasOwn(catalog,id)||!Number.isSafeInteger(n)||!n)throw Error('无效物品');
    }
    const payload=JSON.stringify(Object.fromEntries(changes));
    db.exec('BEGIN IMMEDIATE');
    try{
      const old=entry.get(uid,ref);
      if(old){
        if(old.reason!==reason||old.delta!==coins||old.items!==payload)throw Error('流水号冲突');
      }else{
        create.run(uid);
        const balance=player.get(uid).coins+coins;
        if(balance<0)throw Error('金币不足');
        if(!Number.isSafeInteger(balance))throw Error('已达金币上限');
        save.run(balance,uid);
        for(const [sku,n] of changes){
          const qty=(count.get(uid,sku)?.qty??0)+n;
          if(qty<0)throw Error('物品不足');
          if(qty>catalog[sku].limit||!Number.isSafeInteger(qty))throw Error('已达持有上限');
          set.run(uid,sku,qty);
        }
        record.run(uid,ref,reason,coins,payload,balance,Date.now());
      }
      db.exec('COMMIT');
      return !old;
    }catch(error){db.exec('ROLLBACK');throw error;}
  }
  return {snapshot,post,close:()=>db.close()};
}
