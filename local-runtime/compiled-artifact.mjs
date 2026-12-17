import assert from 'node:assert/strict';
import {closeSync,constants,fstatSync,lstatSync,mkdirSync,openSync,readSync,readdirSync,realpathSync,writeFileSync} from 'node:fs';
import {dirname,isAbsolute,join,normalize} from 'node:path';
import {compileSynthetic,MANIFEST_FILE} from '../src/static-build.mjs';
import {auditStaticBuild} from '../src/static-audit.mjs';
import {syntheticBytes} from '../src/controller.mjs';
import {approveEditorial} from '../src/editorial-release.mjs';

function expected(project,bytes){
  const build=compileSynthetic(project,bytes);
  const audit=auditStaticBuild(build);
  const files=new Map(build.files);
  files.set(MANIFEST_FILE,build.manifest);
  return {files,receipt:build.receipt,audit};
}
function rootPath(path){
  assert.ok(typeof path==='string'&&isAbsolute(path)&&normalize(path)===path,'Absolute normalized local artifact directory required');
  assert.ok(realpathSync(dirname(path))===dirname(path),'Artifact parent must be canonical');
}
function directories(files){
  const dirs=new Set();
  for(const name of files.keys()){
    const parts=name.split('/');
    for(let i=1;i<parts.length;i++)dirs.add(parts.slice(0,i).join('/'));
  }
  return dirs;
}
const filePath=(root,relative)=>join(root,...relative.split('/'));
function compareFile(path,bytes){
  const initial=lstatSync(path);
  assert.ok(initial.isFile()&&!initial.isSymbolicLink()&&initial.nlink===1&&initial.size===bytes.length,'Artifact file type or size mismatch');
  // O_NOFOLLOW is supported on POSIX. Identity/size checks still apply where
  // that flag is unavailable. The directory is a trusted local test location.
  const fd=openSync(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
  try{
    const before=fstatSync(fd);
    assert.ok(before.isFile()&&before.nlink===1&&before.size===bytes.length&&before.dev===initial.dev&&before.ino===initial.ino,'Artifact identity mismatch');
    // At most the expected length plus one byte, even if a file grows concurrently.
    const actual=Buffer.alloc(bytes.length+1);let used=0;
    while(used<actual.length){const n=readSync(fd,actual,used,actual.length-used,null);if(n===0)break;used+=n}
    const after=fstatSync(fd);
    assert.ok(used===bytes.length&&after.size===before.size&&after.mtimeMs===before.mtimeMs&&after.ctimeMs===before.ctimeMs&&actual.subarray(0,used).equals(bytes),'Artifact bytes changed');
  }finally{closeSync(fd)}
}
// Materialize only a new local directory. Failures never overwrite an existing
// path and never recursively delete caller-owned data.
export function materializeSyntheticBuild(project,bytes,root){
  rootPath(root);
  const b=expected(project,bytes);
  mkdirSync(root,{mode:0o700});
  const dirs=[...directories(b.files)].sort((a,b)=>a.split('/').length-b.split('/').length||(a<b?-1:a>b?1:0));
  for(const d of dirs)mkdirSync(filePath(root,d),{mode:0o700});
  for(const [name,data] of b.files)writeFileSync(filePath(root,name),data,{flag:'wx',mode:0o600});
  return verifyCompiledDirectory(project,root);
}
// Enumerate names/types before reading any expected file; unexpected paths,
// symlinks, hard links and extra files fail with generic errors. Nothing from
// an unknown file is logged or transferred.
export function verifyCompiledDirectory(project,root){
  rootPath(root);
  const b=expected(project,syntheticBytes());
  const dirs=directories(b.files),seenFiles=new Set(),seenDirs=new Set();
  assert.ok(lstatSync(root).isDirectory()&&realpathSync(root)===root,'Artifact root must be a real directory');
  function walk(dir,relative=''){
    for(const entry of readdirSync(dir,{withFileTypes:true})){
      const name=relative?relative+'/'+entry.name:entry.name;
      assert.ok(!entry.isSymbolicLink(),'Artifact symlink denied');
      if(dirs.has(name)){
        assert.ok(entry.isDirectory(),'Artifact directory type mismatch');
        const p=filePath(root,name);
        assert.ok(realpathSync(p)===p,'Artifact directory identity mismatch');
        seenDirs.add(name);walk(p,name);
      }else{
        assert.ok(b.files.has(name)&&entry.isFile(),'Unexpected artifact path or type');
        seenFiles.add(name);
      }
    }
  }
  walk(root);
  assert.equal(seenDirs.size,dirs.size,'Missing artifact directory');
  assert.equal(seenFiles.size,b.files.size,'Missing artifact file');
  for(const [name,data] of b.files)compareFile(filePath(root,name),data);
  return Object.freeze({...b.audit,...b.receipt,totalFiles:b.files.size,verifiedArtifact:true,deploy:false});
}
// Artifact directory and project are chosen by the trusted local caller.
// The receipt-only gate remains unit-test-only; this gate verifies the actual
// compiled output around the guarded/D1 approval. No deployment handoff.
export async function approveCompiledEditorial(input,{project,host,trustedPublicKey,artifactDirectory}){
  assert.equal(input?.project,project,'Project mismatch');
  const before=verifyCompiledDirectory(project,artifactDirectory);
  let checkedWithinCommit=false;
  const completionGuard=()=>{
    const current=verifyCompiledDirectory(project,artifactDirectory);
    assert.equal(current.artifactDigest,before.artifactDigest,'Artifact changed during approval');
    checkedWithinCommit=true;return true;
  };
  const result=await approveEditorial(input,{project,host,trustedPublicKey,completionGuard});
  assert.ok(checkedWithinCommit,'Compiled approval requires guarded completion');
  assert.equal(result.artifactDigest,before.artifactDigest,'Signed artifact mismatch');
  const after=verifyCompiledDirectory(project,artifactDirectory);
  assert.equal(after.artifactDigest,before.artifactDigest,'Artifact changed during approval');
  return Object.freeze({project:result.project,target:result.target,sourceDigest:result.sourceDigest,artifactDigest:result.artifactDigest,htmlPages:after.htmlPages,totalFiles:after.totalFiles,verifiedArtifact:true,decision:result.decision,deploy:false});
}
