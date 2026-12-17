import {receiveSyntheticExport} from './synthetic-handoff.mjs';
import {materializeSyntheticBuild} from './compiled-artifact.mjs';
// Usage: node local-runtime/build-cli.mjs trg-pilot /absolute/new-directory
// The only allowed stdin is the fixed synthetic export. No project source
// tree access, remote resources, credentials, or deployment.
try{
  const args=process.argv.slice(2);
  if(args.length!==2)throw Error('Two arguments required');
  const bytes=await receiveSyntheticExport(process.stdin);
  const receipt=materializeSyntheticBuild(args[0],bytes,args[1]);
  process.stdout.write(JSON.stringify(receipt)+'\n');
}catch{
  process.stderr.write('Synthetic build denied\n');
  process.exitCode=1;
}
