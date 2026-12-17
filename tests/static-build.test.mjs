import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,rmSync,readFileSync,writeFileSync,existsSync,unlinkSync,symlinkSync,linkSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createServer,request} from 'node:http';
import {compileSynthetic,MANIFEST_FILE} from '../src/static-build.mjs';
import {auditStaticBuild} from '../src/static-audit.mjs';
import {materializeSyntheticBuild,verifyCompiledDirectory} from '../local-runtime/compiled-artifact.mjs';
import {syntheticBytes} from '../src/controller.mjs';
import {hash} from '../src/pilot-lifecycle.mjs';

const fixture=readFileSync(new URL('../fixtures/synthetic-export.json',import.meta.url));
const projects=['trg-pilot','cld-pilot'];
const build=p=>compileSynthetic(p,fixture);
function dir(t){
  const root=realpathSync(mkdtempSync(join(tmpdir(),'trg-static-test-')));
  t.after(()=>rmSync(root,{recursive:true,force:true}));return root;
}
for(const [project,want] of [['trg-pilot',{htmlPages:13,payloadFiles:15,links:114}],['cld-pilot',{htmlPages:7,payloadFiles:9,links:55}]]){
  test(project+' actual static build is reproducible and every payload byte is manifested',()=>{
    const a=build(project),b=build(project),audit=auditStaticBuild(a);
    for(const [key,value] of Object.entries(want))assert.equal(audit[key],value);
    assert.ok(a.manifest.equals(b.manifest));assert.equal(a.receipt.artifactDigest,b.receipt.artifactDigest);
    const m=JSON.parse(a.manifest);assert.equal(m.version,2);assert.equal(m.project,project);assert.equal(m.sourceDigest,hash(fixture));
    assert.equal(m.files.length,a.files.size);
    for(const f of m.files){const bytes=a.files.get(f.path);assert.equal(bytes.length,f.size);assert.equal(hash(bytes),f.sha256);assert.ok(bytes.equals(b.files.get(f.path)))}
    assert.equal(audit.brokenLinks,0);assert.equal(audit.deploy,false);
  });
  test(project+' materializes actual new files and verifies exact manifest',t=>{
    const root=join(dir(t),'site'),r=materializeSyntheticBuild(project,fixture,root);
    assert.equal(r.totalFiles,want.payloadFiles+1);assert.equal(r.verifiedArtifact,true);assert.equal(r.htmlPages,want.htmlPages);
    assert.ok(readFileSync(join(root,MANIFEST_FILE)).equals(build(project).manifest));
    assert.deepEqual(verifyCompiledDirectory(project,root),r);
  });
}
test('distinct projects have distinct artifact digests and common source digest',()=>{
  const a=build(projects[0]),b=build(projects[1]);assert.equal(a.receipt.sourceDigest,b.receipt.sourceDigest);assert.notEqual(a.receipt.artifactDigest,b.receipt.artifactDigest);
  assert.notDeepEqual([...a.files.keys()],[...b.files.keys()]);
});
test('TRG has paired bilingual routes and four motorsport sections',()=>{
  const a=build('trg-pilot');
  for(const [it,en] of [['','en/'],['motori/f1/','en/motorsport/f1/'],['motori/motogp/','en/motorsport/motogp/'],['motori/wec/','en/motorsport/wec/'],['motori/rally/','en/motorsport/rally/'],['articoli/synthetic-example/','en/articles/synthetic-example/']]){
    const i=a.files.get(it+'index.html').toString(),e=a.files.get(en+'index.html').toString();
    assert.ok(i.includes('<html lang="it">')&&e.includes('<html lang="en">'));
    assert.ok(i.includes('href="/'+en+'" lang="en" hreflang="en"'));
    assert.ok(e.includes('href="/'+it+'" lang="it" hreflang="it"'));
  }
});
test('CLD independent skeleton contains four section routes and no backend/API dependency',()=>{
  const b=build('cld-pilot');
  for(const route of ['economia','sport','cinema','teatro'])assert.ok(b.files.has(route+'/index.html'));
  assert.ok(b.files.has('articoli/synthetic-example/index.html'));
  assert.ok([...b.files.keys()].every(p=>!p.includes('api/')&&!p.endsWith('.js')));
  for(const [path,data] of b.files)if(path.endsWith('.html'))assert.doesNotMatch(data.toString(),/<script\b|https?:\/\/|\/api\//i);
});
test('all generated HTML includes synthetic noindex and accessible structural landmarks',()=>{
  for(const project of projects)for(const [path,data] of build(project).files)if(path.endsWith('.html')){
    const s=data.toString();assert.match(s,/<meta name="robots" content="noindex,nofollow">/);
    assert.match(s,/<main id="main">/);assert.match(s,/<nav aria-label=/);assert.match(s,/<a class="skip" href="#main">/);
  }
});
test('non-allowlisted data, arbitrary project and traversal are denied before output exists',t=>{
  const root=join(dir(t),'out');
  assert.throws(()=>materializeSyntheticBuild('trg-pilot',Buffer.from('not the fixture'),root),/Non-allowlisted/);
  assert.throws(()=>materializeSyntheticBuild('../real',fixture,root),/Unknown/);
  assert.equal(existsSync(root),false);
});
test('existing output directory is never overwritten',t=>{
  const root=join(dir(t),'site');mkdirSync(root);const sentinel=join(root,'sentinel.txt');writeFileSync(sentinel,'synthetic sentinel');
  assert.throws(()=>materializeSyntheticBuild('trg-pilot',fixture,root));assert.equal(readFileSync(sentinel,'utf8'),'synthetic sentinel');
});
test('extra file, extra empty directory, missing file and project mismatch denied',t=>{
  const root=join(dir(t),'site');materializeSyntheticBuild('trg-pilot',fixture,root);
  assert.throws(()=>verifyCompiledDirectory('cld-pilot',root));
  const extra=join(root,'unexpected.txt');writeFileSync(extra,'synthetic');assert.throws(()=>verifyCompiledDirectory('trg-pilot',root),/Unexpected/);unlinkSync(extra);
  const empty=join(root,'extraneous');mkdirSync(empty);assert.throws(()=>verifyCompiledDirectory('trg-pilot',root),/Unexpected/);rmSync(empty,{recursive:true});
  unlinkSync(join(root,'assets','site.css'));assert.throws(()=>verifyCompiledDirectory('trg-pilot',root),/Missing/);
});
test('same-length changed artifact file denied, even with old manifest',t=>{
  const root=join(dir(t),'site');materializeSyntheticBuild('cld-pilot',fixture,root);
  const path=join(root,'index.html'),bytes=readFileSync(path);bytes[0]^=1;writeFileSync(path,bytes);
  assert.throws(()=>verifyCompiledDirectory('cld-pilot',root),/Artifact bytes changed/);
});
test('changed manifest denied even if all payload files unchanged',t=>{
  const root=join(dir(t),'site');materializeSyntheticBuild('cld-pilot',fixture,root);
  const path=join(root,MANIFEST_FILE),bytes=readFileSync(path);bytes[0]^=1;writeFileSync(path,bytes);
  assert.throws(()=>verifyCompiledDirectory('cld-pilot',root),/Artifact bytes changed/);
});
test('symlink file, symlink directory, symlink root, hard link denied',t=>{
  const base=dir(t),root=join(base,'site');materializeSyntheticBuild('cld-pilot',fixture,root);
  const real=join(base,'original.html');writeFileSync(real,readFileSync(join(root,'index.html')));
  unlinkSync(join(root,'index.html'));symlinkSync(real,join(root,'index.html'));assert.throws(()=>verifyCompiledDirectory('cld-pilot',root),/symlink/);unlinkSync(join(root,'index.html'));
  linkSync(real,join(root,'index.html'));assert.throws(()=>verifyCompiledDirectory('cld-pilot',root),/file type/);unlinkSync(join(root,'index.html'));
  writeFileSync(join(root,'index.html'),readFileSync(real));
  const external=join(base,'external');mkdirSync(external);symlinkSync(external,join(root,'outside'));assert.throws(()=>verifyCompiledDirectory('cld-pilot',root),/symlink/);
  const alias=join(base,'alias');symlinkSync(root,alias);assert.throws(()=>verifyCompiledDirectory('cld-pilot',alias),/real directory/);
});
test('CLI receives exactly the allowlisted stream and does not create directory for invalid input',t=>{
  const cli=fileURLToPath(new URL('../local-runtime/build-cli.mjs',import.meta.url)),base=dir(t),out=join(base,'site');
  const bad=spawnSync(process.execPath,[cli,'trg-pilot',out],{input:Buffer.concat([fixture,Buffer.from('x')]),encoding:'utf8',timeout:10000});
  assert.equal(bad.status,1);assert.equal(bad.stdout,'');assert.equal(bad.stderr,'Synthetic build denied\n');assert.equal(existsSync(out),false);
  const good=spawnSync(process.execPath,[cli,'trg-pilot',out],{input:fixture,encoding:'utf8',timeout:10000});
  assert.equal(good.status,0,good.stderr);assert.deepEqual(JSON.parse(good.stdout),verifyCompiledDirectory('trg-pilot',out));
});
test('mechanical audit rejects modified output or duplicate manifest entries',()=>{
  const a=build('cld-pilot');const first=a.files.get('index.html');first[0]^=1;assert.throws(()=>auditStaticBuild(a),/Manifest mismatch/);
  const b=build('cld-pilot'),m=JSON.parse(b.manifest);m.files[1]=m.files[0];b.manifest=Buffer.from(JSON.stringify(m));b.receipt={...b.receipt,artifactDigest:hash(b.manifest)};assert.throws(()=>auditStaticBuild(b));
});
// Isolated loopback HTTP smoke test; serves only the generated in-memory map,
// not the working directory. No public listener, credentials, or deployment.
for(const project of projects)test(project+' portable output serves every page/assets over loopback HTTP',async t=>{
  const b=build(project);
  const routes=new Map([...b.files].map(([p,data])=>['/'+(p.endsWith('index.html')?p.slice(0,-'index.html'.length):p),data]));
  const server=createServer((req,res)=>{
    const data=req.method==='GET'?routes.get(req.url):undefined;
    const type=req.url?.endsWith('.css')?'text/css; charset=utf-8':req.url==='/robots.txt'?'text/plain; charset=utf-8':'text/html; charset=utf-8';
    res.writeHead(data?200:404,{'Content-Type':data?type:'text/html; charset=utf-8','Cache-Control':'no-store'});
    res.end(data??b.files.get('404.html'));
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const get=path=>new Promise((resolve,reject)=>{const req=request({hostname:'127.0.0.1',port:server.address().port,path,method:'GET',agent:false},res=>{const parts=[];res.on('data',x=>parts.push(x));res.on('end',()=>resolve({status:res.statusCode,bytes:Buffer.concat(parts),type:res.headers['content-type']}))});req.on('error',reject);req.end()});
  for(const [path,data] of routes){
    const r=await get(path);assert.equal(r.status,200);assert.ok(r.bytes.equals(data));
    if(path.endsWith('/'))assert.match(r.type,/text\/html/);
  }
  assert.equal((await get('/assets/site.css')).type,'text/css; charset=utf-8');
  assert.equal((await get('/missing-synthetic-route/')).status,404);
  assert.equal((await get('/build-manifest.json')).status,404);
  assert.equal((await get('/../package.json')).status,404);
});
