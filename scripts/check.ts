// Usage: node scripts/check.ts "<name>" [dir] : re-parse and validate references + connections.
import { readBlueprint } from './bp.ts';
const [name, dir] = process.argv.slice(2);
const bp: any = readBlueprint(name, dir);
const names = new Set(bp.objects.map((o: any) => o.instanceName));
let bad = 0, asym = 0; const open: string[] = [];
const byName = new Map(bp.objects.map((o: any) => [o.instanceName, o]));
for (const o of bp.objects) {
  for (const c of o.components ?? []) if (!names.has(c.pathName)) { bad++; console.log('missing component', c.pathName); }
  const cc = o.properties?.mConnectedComponent?.value?.pathName;
  if (cc) {
    if (!names.has(cc)) { bad++; console.log('dangling', o.instanceName, '->', cc); }
    else if ((byName.get(cc) as any).properties?.mConnectedComponent?.value?.pathName !== o.instanceName) { asym++; console.log('asymmetric', o.instanceName, cc); }
  } else if (o.typePath.endsWith('FGFactoryConnectionComponent') && !/SnapOnly/.test(o.instanceName)) open.push(o.instanceName.split('.').slice(-2).join('.'));
}
const ents = bp.objects.filter((o: any) => o.type === 'SaveEntity');
const z = ents.map((o: any) => o.transform.translation.z), y = ents.map((o: any) => o.transform.translation.y);
console.log(`objects ${bp.objects.length}, entities ${ents.length}, dangling ${bad}, asymmetric ${asym}`);
console.log(`z ${Math.min(...z)}..${Math.max(...z)}  y ${Math.min(...y)}..${Math.max(...y)}`);
console.log(`open ports (${open.length}):\n  ` + open.sort().join('\n  '));
