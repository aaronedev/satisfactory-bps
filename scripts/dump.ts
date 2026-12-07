// Usage: node scripts/dump.ts "<blueprint name>"  -> out/<name>.json
import * as fs from 'node:fs';
import { readBlueprint, toJson } from './bp.ts';
const name = process.argv[2];
const bp = readBlueprint(name);
fs.writeFileSync(`out/${name}.json`, toJson(bp));
console.log(`objects: ${bp.objects.length}`);
