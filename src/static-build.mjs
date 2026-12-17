import assert from 'node:assert/strict';
import {syntheticBytes} from './controller.mjs';
import {hash} from './pilot-lifecycle.mjs';

export const PREVIEW_TARGET='synthetic-preview-only';
export const MANIFEST_FILE='build-manifest.json';
export const PROJECTS=Object.freeze(['trg-pilot','cld-pilot']);
const COMPILER='node-static-pilot-v1';
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const cmp=(a,b)=>a<b?-1:a>b?1:0;
const pagePath=route=>route==='/'?'index.html':route.slice(1)+'index.html';
const routeFile=route=>route.endsWith('/')?pagePath(route):route.slice(1);
const mk=(route,label,lang='it',counterpart=null,kind='section')=>Object.freeze({route,label,lang,counterpart,kind});

// Explicit synthetic-only route maps. No source tree, draft, CMS, runtime API,
// environment variable, URL fetch, real logo or real editorial content.
const TRG=[
 mk('/','Motori','it','/en/','home'),
 mk('/motori/f1/','Formula 1','it','/en/motorsport/f1/'),
 mk('/motori/motogp/','MotoGP','it','/en/motorsport/motogp/'),
 mk('/motori/wec/','WEC','it','/en/motorsport/wec/'),
 mk('/motori/rally/','Rally','it','/en/motorsport/rally/'),
 mk('/articoli/synthetic-example/','Esempio sintetico','it','/en/articles/synthetic-example/','article'),
 mk('/en/','Motorsport','en','/','home'),
 mk('/en/motorsport/f1/','Formula 1','en','/motori/f1/'),
 mk('/en/motorsport/motogp/','MotoGP','en','/motori/motogp/'),
 mk('/en/motorsport/wec/','WEC','en','/motori/wec/'),
 mk('/en/motorsport/rally/','Rally','en','/motori/rally/'),
 mk('/en/articles/synthetic-example/','Synthetic example','en','/articoli/synthetic-example/','article'),
 mk('/404.html','Pagina non trovata','it',null,'not-found')
];
const CLD=[
 mk('/','Redazione', 'it',null,'home'),
 mk('/economia/','Economia'),
 mk('/sport/','Sport'),
 mk('/cinema/','Cinema'),
 mk('/teatro/','Teatro'),
 mk('/articoli/synthetic-example/','Esempio sintetico','it',null,'article'),
 mk('/404.html','Pagina non trovata','it',null,'not-found')
];
const maps=Object.freeze({'trg-pilot':Object.freeze(TRG),'cld-pilot':Object.freeze(CLD)});
const branding=Object.freeze({'trg-pilot':{name:'The Room Garage — pilot',accent:'#982b25'},'cld-pilot':{name:'CLDivulgo — pilot',accent:'#76601f'}});
const css=accent=>`:root{color-scheme:light;--accent:${accent};--ink:#17202b;--muted:#4b5563;--line:#d6dbe2}
*{box-sizing:border-box}body{margin:0;color:var(--ink);background:#fafafa;font:1rem/1.6 system-ui,sans-serif}
header,main,footer{max-width:68rem;margin:auto;padding:1.2rem}header,footer{border-block-end:1px solid var(--line)}
header strong{display:block;color:var(--accent);font-size:1.2rem}nav ul{display:flex;flex-wrap:wrap;gap:.45rem 1rem;list-style:none;padding:0}
a{color:var(--accent);text-decoration:underline;text-underline-offset:.18em}a:focus-visible{outline:3px solid var(--ink);outline-offset:.25rem}
a[aria-current=page]{font-weight:700}h1{font-size:clamp(1.7rem,5vw,2.7rem);line-height:1.15}
.skip{position:absolute;left:.5rem;top:.5rem;transform:translateY(-200%);background:white;padding:.5rem}.skip:focus{transform:none}
article{max-width:44rem}footer{border-block-start:1px solid var(--line);border-block-end:0;color:var(--muted)}
@media(max-width:40rem){header,main,footer{padding:1rem}nav ul{gap:.65rem}}
`;
function render(project,page,fixture){
  const en=page.lang==='en',brand=branding[project],all=maps[project];
  const nav=all.filter(p=>p.lang===page.lang&&['home','section'].includes(p.kind));
  const links=nav.map(p=>`<li><a href="${p.route}"${p.route===page.route?' aria-current="page"':''}>${escape(p.label)}</a></li>`).join('');
  const counterpart=page.counterpart?`<a href="${page.counterpart}" lang="${en?'it':'en'}" hreflang="${en?'it':'en'}">${en?'Italiano':'English'}</a>`:'';
  const article=all.find(p=>p.lang===page.lang&&p.kind==='article');
  const home=nav.find(p=>p.kind==='home');
  const notice=en?'Local synthetic preview. No editorial content or publication.':'Anteprima sintetica locale. Nessun contenuto editoriale reale o pubblicazione.';
  const title=page.kind==='article'?fixture.articles[0].title:page.label;
  const body=page.kind==='not-found'?`<p><a href="${home.route}">${en?'Return to home':'Torna alla pagina iniziale'}</a></p>`:
    page.kind==='article'?`<article><p>${en?'Fixed synthetic fixture for build and approval testing.':'Elemento sintetico fisso per verificare compilazione e approvazione.'}</p></article>`:
    `<p>${notice}</p><p><a href="${article.route}">${en?'Open the synthetic article':'Apri l’articolo sintetico'}</a></p>`;
  return `<!doctype html>
<html lang="${page.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="description" content="${escape(notice)}"><title>${escape(title)} | ${escape(brand.name)}</title><link rel="stylesheet" href="/assets/site.css"></head>
<body><a class="skip" href="#main">${en?'Skip to content':'Vai al contenuto'}</a><header><strong>${escape(brand.name)}</strong><nav aria-label="${en?'Main navigation':'Navigazione principale'}"><ul>${links}</ul></nav>${counterpart}</header>
<main id="main"><h1>${escape(title)}</h1>${body}</main><footer>${escape(notice)}</footer></body></html>
`;
}
function add(files,path,content){
  assert.ok(/^[a-z0-9][a-z0-9./-]*$/.test(path)&&!path.split('/').some(s=>s===''||s==='.'||s==='..'));
  assert.ok(!files.has(path)&&path!==MANIFEST_FILE);
  const bytes=Buffer.from(content,'utf8');assert.ok(bytes.length>0&&bytes.length<=16384);
  files.set(path,bytes);
}
// This is an actual compiler of fixed synthetic static pages, not an Astro
// build or a copy of either original site. Output is deterministic and portable.
export function compileSynthetic(project,bytes){
  assert.ok(PROJECTS.includes(project),'Unknown synthetic project');
  assert.ok(Buffer.isBuffer(bytes)&&bytes.equals(syntheticBytes()),'Non-allowlisted bytes');
  const fixture=JSON.parse(bytes.toString('utf8')),files=new Map();
  for(const p of maps[project])add(files,p.route.endsWith('/')?pagePath(p.route):routeFile(p.route),render(project,p,fixture));
  add(files,'assets/site.css',css(branding[project].accent));
  // The local output is never served remotely. noindex is deliberately visible
  // to a crawler; neither it nor robots.txt is a privacy/access control.
  add(files,'robots.txt','User-agent: *\nDisallow:\n');
  const entries=[...files].sort(([a],[b])=>cmp(a,b)).map(([path,data])=>({path,size:data.length,sha256:hash(data)}));
  const sourceDigest=hash(bytes);
  const manifest=Buffer.from(JSON.stringify({version:2,compiler:COMPILER,project,target:PREVIEW_TARGET,sourceDigest,files:entries}));
  const receipt=Object.freeze({project,target:PREVIEW_TARGET,sourceDigest,artifactDigest:hash(manifest)});
  const ordered=new Map([...files].sort(([a],[b])=>cmp(a,b)));
  return {files:ordered,manifest,receipt};
}
