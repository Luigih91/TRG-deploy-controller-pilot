import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {closeSync,constants,fstatSync,lstatSync,mkdirSync,mkdtempSync,openSync,readFileSync,readSync,readdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {syntheticBytes} from '../src/controller.mjs';
import {hash} from '../src/pilot-lifecycle.mjs';
import {PREVIEW_TARGET} from '../src/static-build.mjs';
import {routes,routePath} from './routes.mjs';

const root=realpathSync(fileURLToPath(new URL('.',import.meta.url)));
const compiler='astro-static-pilot-7.5.2';
const templates=['astro.config.mjs','src/components/Layout.astro','src/pages/[...slug].astro','src/pages/404.astro','public/assets/site.css','public/robots.txt'];
const storage=new WeakMap();
const MAX_FILE=32768,MAX_TOTAL=512*1024;
const sorted=a=>[...a].sort();
const readKnown=(path,sizeLimit=MAX_FILE)=>{
  const stat=lstatSync(path);assert.ok(stat.isFile()&&!stat.isSymbolicLink()&&stat.nlink===1&&stat.size>0&&stat.size<=sizeLimit,'File denied');
  const fd=openSync(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
  try{
    const before=fstatSync(fd);assert.ok(before.isFile()&&before.nlink===1&&before.dev===stat.dev&&before.ino===stat.ino&&before.size===stat.size,'File identity denied');
    const data=Buffer.alloc(before.size+1);let n=0;
    while(n<data.length){const got=readSync(fd,data,n,data.length-n,null);if(!got)break;n+=got}
    const after=fstatSync(fd);assert.ok(n===before.size&&after.size===before.size&&after.mtimeMs===before.mtimeMs&&after.ctimeMs===before.ctimeMs,'File changed');
    return data.subarray(0,n);
  }finally{closeSync(fd)}
};
function listExpected(dist,expected){
  assert.ok(lstatSync(dist).isDirectory()&&realpathSync(dist)===dist,'Invalid build root');
  const dirs=new Set();
  for(const name of expected){const parts=name.split('/');for(let i=1;i<parts.length;i++)dirs.add(parts.slice(0,i).join('/'))}
  const files=[];
  function walk(rel=''){
    const dir=join(dist,rel);assert.equal(realpathSync(dir),dir);
    for(const entry of readdirSync(dir,{withFileTypes:true})){
      const name=rel?rel+'/'+entry.name:entry.name;
      assert.ok(!entry.isSymbolicLink(),'Build symlink denied');
      if(dirs.has(name)){assert.ok(entry.isDirectory());walk(name)}
      else{assert.ok(expected.includes(name)&&entry.isFile(),'Unexpected build output');files.push(name)}
    }
  }
  walk();assert.deepEqual(sorted(files),expected,'Missing build output');
}
function audit(project,files){
  const pages=routes(project),expected=sorted([...pages.map(p=>routePath(p.route)),'assets/site.css','robots.txt']);
  assert.deepEqual(sorted(files.keys()),expected);
  assert.equal(files.get('assets/site.css'),readFileSync(join(root,'templates/public/assets/site.css'),'utf8'));
  assert.equal(files.get('robots.txt'),'User-agent: *\nDisallow:\n');
  let links=0;const titles=new Set();
  for(const page of pages){
    const html=files.get(routePath(page.route));
    assert.match(html,/^<!doctype html>/i);
    assert.ok(html.includes('<html lang="'+page.lang+'"')&&html.includes('name="robots" content="noindex,nofollow"'));
    assert.match(html,/<main id="main">/);assert.match(html,/<meta name="viewport"/);
    assert.equal((html.match(/<h1(?:\s[^>]*)?>/g)??[]).length,1);
    assert.doesNotMatch(html,/<(?:script|iframe|form|object|embed|base|img|video|audio)\b|\son[a-z]+\s*=|\b(?:src|srcset|action)\s*=/i);
    const title=html.match(/<title>([^<]+)<\/title>/)?.[1];assert.ok(title&&!titles.has(page.lang+':'+title));titles.add(page.lang+':'+title);
    for(const [,href] of html.matchAll(/href="([^"]+)"/g)){
      links++;if(href==='#main')continue;
      assert.ok(/^\/[a-z0-9./-]*$/.test(href)&&!href.includes('..')&&!href.includes('//'));
      assert.ok(files.has(routePath(href)),'Broken build link');
    }
    if(page.counterpart)assert.ok(html.includes('href="'+page.counterpart+'"'),'Missing language counterpart');
    if(page.kind==='home'||page.kind==='section'||page.kind==='index'||page.kind==='podcast')assert.ok(html.includes('href="'+page.route+'" aria-current="page"'),'Missing active navigation');
  }
  return Object.freeze({htmlPages:pages.length,files:files.size,links,brokenLinks:0,deploy:false});
}
function capture(project,dist,compilerDigest,sourceDigest){
  const expected=sorted([...routes(project).map(p=>routePath(p.route)),'assets/site.css','robots.txt']);
  listExpected(dist,expected);
  const files=new Map();let total=0;
  for(const path of expected){
    const data=readKnown(join(dist,path));
    const str=data.toString('utf8');assert.ok(Buffer.from(str).equals(data),'Non-UTF8 output');
    total+=data.length;assert.ok(total<=MAX_TOTAL);
    files.set(path,str);
  }
  const metrics=audit(project,files);
  const manifest=JSON.stringify({version:3,compiler,compilerDigest,project,target:PREVIEW_TARGET,sourceDigest,files:[...files].map(([path,str])=>({path,size:Buffer.byteLength(str),sha256:hash(Buffer.from(str))}))});
  const receipt=Object.freeze({project,target:PREVIEW_TARGET,sourceDigest,compiler,compilerDigest,artifactDigest:hash(Buffer.from(manifest))});
  // Immutable JS strings in a private map; copies are the only public bytes.
  // Caller never receives a mutable reference to payload, manifest or map.
  const snapshot=Object.freeze({receipt,metrics,manifest,paths:Object.freeze(expected),read(path){assert.ok(files.has(path),'Unknown path');return Buffer.from(files.get(path))}});
  storage.set(snapshot,{files,manifest,receipt});
  return snapshot;
}
export function trustedAstroReceipt(snapshot,project){
  const s=storage.get(snapshot);assert.ok(s&&s.receipt.project===project,'Untrusted Astro snapshot');
  const entries=JSON.parse(s.manifest).files;
  assert.equal(entries.length,s.files.size);
  for(const item of entries){const bytes=Buffer.from(s.files.get(item.path));assert.equal(bytes.length,item.size);assert.equal(hash(bytes),item.sha256)}
  assert.equal(hash(Buffer.from(s.manifest)),s.receipt.artifactDigest);
  return s.receipt;
}
export function astroReleaseProof(snapshot,project,manifest){
  const receipt=trustedAstroReceipt(snapshot,project);
  assert.ok(Buffer.isBuffer(manifest)&&manifest.length<=1024);
  return Buffer.from(JSON.stringify({audience:'synthetic-astro-release-v3',...receipt,manifestDigest:hash(manifest)}));
}
// Builds only isolated trusted templates, with exactly fixed synthetic input.
// No arbitrary input directory, inherited credentials, web server, upload or deployment.
export function buildAstroSnapshot(project,bytes){
  const pages=routes(project);
  assert.ok(Buffer.isBuffer(bytes)&&bytes.equals(syntheticBytes()),'Non-allowlisted bytes');
  const fixture=JSON.parse(bytes.toString('utf8'));
  const manifestBytes=readKnown(join(root,'package-lock.json'),512*1024);
  const pkg=readKnown(join(root,'package.json'));
  assert.equal(JSON.parse(pkg).dependencies.astro,'7.5.2');
  assert.equal(JSON.parse(manifestBytes).packages['node_modules/astro'].version,'7.5.2');
  const installed=JSON.parse(readFileSync(join(root,'node_modules/astro/package.json'),'utf8'));
  assert.equal(installed.version,'7.5.2','Locked Astro required');
  const sourceFiles=new Map(templates.map(p=>[p,readKnown(join(root,'templates',p))]));
  const sourceDigests=[...sourceFiles].map(([p,b])=>[p,hash(b)]);
  const compilerDigest=hash(Buffer.from(JSON.stringify([...sourceDigests,['routes.mjs',hash(readKnown(join(root,'routes.mjs')))],['build-snapshot.mjs',hash(readKnown(join(root,'build-snapshot.mjs')))],['package.json',hash(pkg)],['package-lock.json',hash(manifestBytes)]])));
  const work=realpathSync(mkdtempSync(join(root,'.build-')));
  try{
    for(const [rel,data] of sourceFiles){
      const path=join(work,rel);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,data,{flag:'wx'});
    }
    writeFileSync(join(work,'package.json'),pkg,{flag:'wx'});
    writeFileSync(join(work,'src/project.mjs'),`export const project=${JSON.stringify(project)};\nexport const pages=${JSON.stringify(pages)};\nexport const articleTitle=${JSON.stringify(fixture.articles[0].title)};\n`,{flag:'wx'});
    const home=join(work,'home');mkdirSync(home);
    const run=spawnSync(process.execPath,[join(root,'node_modules/astro/bin/astro.mjs'),'build','--root',work],{cwd:work,env:{PATH:process.env.PATH??'',HOME:home,USERPROFILE:home,CI:'true',NODE_ENV:'production',ASTRO_TELEMETRY_DISABLED:'1',TZ:'UTC',NO_COLOR:'1'},encoding:'utf8',timeout:90000,maxBuffer:1024*1024});
    if(run.error||run.status!==0)throw Error('Isolated Astro compilation failed: '+(run.stderr??'').slice(-2000)+' '+(run.stdout??'').slice(-2000));
    return capture(project,join(work,'dist'),compilerDigest,hash(bytes));
  }finally{rmSync(work,{recursive:true,force:true})}
}

// Export is a detached, canonical synthetic archive, never a deployment. An
// archive can only be verified against a fresh trusted in-process snapshot.
export function exportAstroArchive(snapshot,project){
  trustedAstroReceipt(snapshot,project);
  const s=storage.get(snapshot);
  return Buffer.from(JSON.stringify({version:1,manifest:s.manifest,files:[...s.files]}));
}
export function verifyAstroArchive(snapshot,project,archive){
  assert.ok(Buffer.isBuffer(archive)&&archive.length<=MAX_TOTAL*3,'Archive denied');
  assert.ok(exportAstroArchive(snapshot,project).equals(archive),'Archive mismatch');
  return trustedAstroReceipt(snapshot,project);
}
