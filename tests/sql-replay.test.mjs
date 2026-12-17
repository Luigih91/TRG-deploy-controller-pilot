import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
const schema=readFileSync(new URL('../sql/replay.sql',import.meta.url),'utf8');
const sql='INSERT INTO approval_reservations VALUES (?,?,?,?) ON CONFLICT(signer,nonce) DO NOTHING';
const row=['a'.repeat(64),'b'.repeat(32),'c'.repeat(64),200];
function db(){const d=new DatabaseSync(':memory:');d.exec(schema);return d}
test('first reservation',()=>{const d=db();try{assert.equal(d.prepare(sql).run(...row).changes,1)}finally{d.close()}});
test('duplicate rejected',()=>{const d=db();try{const s=d.prepare(sql);s.run(...row);assert.equal(s.run(...row).changes,0)}finally{d.close()}});
test('changed digest cannot reuse nonce',()=>{const d=db();try{const s=d.prepare(sql);s.run(...row);assert.equal(s.run(row[0],row[1],'d'.repeat(64),200).changes,0)}finally{d.close()}});
for(const [name,index,value] of [['nonce',1,'bad'],['digest',2,'bad'],['expiry',3,-1]])test('invalid '+name,()=>{const d=db();try{const r=[...row];r[index]=value;assert.throws(()=>d.prepare(sql).run(...r))}finally{d.close()}});
test('distinct nonce',()=>{const d=db();try{const s=d.prepare(sql);s.run(...row);assert.equal(s.run(row[0],'e'.repeat(32),row[2],200).changes,1)}finally{d.close()}});
test('16 concurrent reservations',async()=>{const dir=mkdtempSync(join(tmpdir(),'synthetic-sql-'));try{const path=join(dir,'test.db');const d=new DatabaseSync(path);d.exec(schema);d.close();const code="const {DatabaseSync}=require('node:sqlite');const d=new DatabaseSync(process.argv[1]);d.exec('PRAGMA busy_timeout=10000');console.log(d.prepare(process.argv[2]).run(...JSON.parse(process.argv[3])).changes);d.close()";const results=await Promise.all(Array.from({length:16},()=>new Promise((resolve,reject)=>{const p=spawn(process.execPath,['-e',code,path,sql,JSON.stringify(row)]);let out='';p.stdout.on('data',x=>out+=x);p.on('error',reject);p.on('close',c=>c===0?resolve(Number(out.trim())):reject(Error('child failed '+c)))})));assert.equal(results.reduce((a,b)=>a+b,0),1);assert.equal(results.filter(x=>x===0).length,15)}finally{rmSync(dir,{recursive:true,force:true})}});
