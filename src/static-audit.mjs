import assert from 'node:assert/strict';
import {hash} from './pilot-lifecycle.mjs';

// Mechanical checks on controlled generated markup, not an HTML parser or full
// accessibility/SEO audit. All generated hrefs use exact double-quoted paths.
export function auditStaticBuild(build){
  const files=build.files;
  const manifest=JSON.parse(build.manifest.toString('utf8'));
  assert.deepEqual(Object.keys(manifest),['version','compiler','project','target','sourceDigest','files']);
  assert.equal(manifest.version,2);assert.equal(manifest.compiler,'node-static-pilot-v1');
  assert.equal(manifest.files.length,files.size);
  assert.equal(hash(build.manifest),build.receipt.artifactDigest);
  assert.equal(manifest.project,build.receipt.project);assert.equal(manifest.target,build.receipt.target);assert.equal(manifest.sourceDigest,build.receipt.sourceDigest);
  const paths=manifest.files.map(x=>x.path);
  assert.equal(new Set(paths).size,paths.length);assert.deepEqual(paths,[...paths].sort());
  let htmlPages=0,links=0,bytes=0;
  const titles=new Set();
  for(const entry of manifest.files){
    const data=files.get(entry.path);
    assert.ok(Buffer.isBuffer(data)&&entry.size===data.length&&entry.sha256===hash(data),'Manifest mismatch');
    bytes+=data.length;
    if(!entry.path.endsWith('.html'))continue;
    htmlPages++;
    const html=data.toString('utf8');
    assert.match(html,/^<!doctype html>/);
    assert.match(html,/<html lang="(?:it|en)">/);
    assert.match(html,/<meta name="robots" content="noindex,nofollow">/);
    assert.match(html,/<meta name="viewport"/);
    assert.match(html,/<main id="main">/);
    assert.equal((html.match(/<h1>/g)??[]).length,1);
    assert.doesNotMatch(html,/<(?:script|iframe|form|object|embed)\b/i);
    assert.doesNotMatch(html,/\b(?:src|href)\s*=\s*["'](?:https?:|\/\/|data:|javascript:)/i);
    const title=html.match(/<title>([^<]+)<\/title>/)?.[1];
    // IT/EN labels may match; language is part of the title identity.
    const lang=html.match(/<html lang="([^"]+)"/)?.[1],key=lang+':'+title;
    assert.ok(title&&!titles.has(key),'Duplicate or missing page title');titles.add(key);
    for(const [,href] of html.matchAll(/href="([^"]+)"/g)){
      links++;
      if(href==='#main')continue;
      assert.ok(/^\/(?:[a-z0-9./-]*[a-z0-9./-])?$/.test(href)&&!href.includes('..')&&!href.includes('//'),'External or invalid link');
      const path=href.endsWith('/')?href.slice(1)+'index.html':href.slice(1);
      assert.ok(files.has(path),'Broken local link');
    }
  }
  assert.ok(htmlPages>0&&files.has('index.html')&&files.has('404.html')&&files.has('robots.txt')&&files.has('assets/site.css'));
  return Object.freeze({htmlPages,payloadFiles:files.size,links,bytes,artifactDigest:build.receipt.artifactDigest,brokenLinks:0,deploy:false});
}
