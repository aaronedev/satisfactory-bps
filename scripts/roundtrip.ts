// Usage: node scripts/roundtrip.ts "<name>" : parse -> write -> parse, compare JSON.
import { readBlueprint, writeBlueprint, toJson } from './bp.ts';
const name = process.argv[2];
const a = readBlueprint(name);
writeBlueprint(a, name, 'out/rt');
const b = readBlueprint(name, 'out/rt');
const strip = (x: any) => toJson({ ...x, compressionInfo: undefined });
console.log(strip(a) === strip(b) ? 'ROUNDTRIP OK' : 'ROUNDTRIP DIFF');
