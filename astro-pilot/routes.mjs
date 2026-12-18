import assert from 'node:assert/strict';
const mk=(route,label,lang='it',counterpart=null,kind='section')=>Object.freeze({route,label,lang,counterpart,kind});
const notFound=mk('/404.html','Pagina non trovata','it',null,'not-found');
const trg=Object.freeze([
 mk('/','Motori','it','/en/','home'),mk('/motori/f1/','Formula 1','it','/en/motorsport/f1/'),mk('/motori/motogp/','MotoGP','it','/en/motorsport/motogp/'),mk('/motori/wec/','WEC','it','/en/motorsport/wec/'),mk('/motori/rally/','Rally','it','/en/motorsport/rally/'),mk('/articoli/synthetic-example/','Esempio sintetico','it','/en/articles/synthetic-example/','article'),
 mk('/en/','Motorsport','en','/','home'),mk('/en/motorsport/f1/','Formula 1','en','/motori/f1/'),mk('/en/motorsport/motogp/','MotoGP','en','/motori/motogp/'),mk('/en/motorsport/wec/','WEC','en','/motori/wec/'),mk('/en/motorsport/rally/','Rally','en','/motori/rally/'),mk('/en/articles/synthetic-example/','Synthetic example','en','/articoli/synthetic-example/','article'),notFound
]);
const cld=Object.freeze([
 mk('/','Redazione','it',null,'home'),mk('/economia/','Economia'),mk('/sport/','Sport'),mk('/cinema/','Cinema'),mk('/teatro/','Teatro'),mk('/articoli/synthetic-example/','Esempio sintetico','it',null,'article'),mk('/ricerca/','Indice dei contenuti','it',null,'index'),mk('/podcast/','Podcast','it',null,'podcast'),notFound
]);
export function routes(project){assert.ok(project==='trg-pilot'||project==='cld-pilot','Unknown synthetic project');return project==='trg-pilot'?trg:cld}
export const routePath=route=>route.endsWith('/')?route.slice(1)+'index.html':route.slice(1);
