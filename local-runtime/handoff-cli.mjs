import {receiveSyntheticExport} from './synthetic-handoff.mjs';
try{
  const bytes=await receiveSyntheticExport(process.stdin);
  process.stdout.write(bytes); // Only exact allowlisted output, no newline.
}catch{
  process.stderr.write('Synthetic handoff denied\n');
  process.exitCode=1;
}
