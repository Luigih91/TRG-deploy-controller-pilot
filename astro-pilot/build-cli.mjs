import {receiveSyntheticExport} from '../local-runtime/synthetic-handoff.mjs';
import {buildAstroSnapshot} from './build-snapshot.mjs';
try{
  const args=process.argv.slice(2);
  if(args.length!==1)throw Error('One project required');
  const snapshot=buildAstroSnapshot(args[0],await receiveSyntheticExport(process.stdin));
  process.stdout.write(JSON.stringify({...snapshot.receipt,...snapshot.metrics})+'\n');
}catch{process.stderr.write('Synthetic Astro build denied\n');process.exitCode=1}
