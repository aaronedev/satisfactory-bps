// Failure control for verify.ts: the stacked blueprint must PASS its spec, and each mutation
// below must FAIL it with the named check. Run after changing verify.ts or ports.json.
// Usage: node scripts/verify-selftest.ts   (needs out/stacked from stack-central-storage.ts)
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { readBlueprint, writeBlueprint } from './bp.ts';

const SPEC = path.join(import.meta.dirname, '../specs/totals-central-storage-x2.json');
const VERIFY = path.join(import.meta.dirname, 'verify.ts');
const spec = JSON.parse(fs.readFileSync(SPEC, 'utf8'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-selftest-'));
const RISER = 'Build_ConveyorLiftMk4_C_2145000002';

const ents = (bp: any, cls: string) => bp.objects.filter((o: any) => o.type === 'SaveEntity' && o.typePath.endsWith(cls));
const byName = (bp: any) => new Map<string, any>(bp.objects.map((o: any) => [o.instanceName, o]));
const riser = (bp: any) => bp.objects.find((o: any) => o.instanceName.endsWith(RISER));
const link = (o: any) => o.properties.mConnectedComponent.value;

const cases: [string, string, ((bp: any) => void) | null][] = [
  ['unchanged stack', 'PASS', null],
  ['riser shifted 50 cm', 'links', bp => { riser(bp).transform.translation.x += 50; }],
  ['riser ports swapped', 'links', bp => {
    const m = byName(bp), r = riser(bp).instanceName;
    const a = m.get(`${r}.ConveyorAny0`), b = m.get(`${r}.ConveyorAny1`);
    const pa = link(a).pathName, pb = link(b).pathName;
    link(a).pathName = pb; link(b).pathName = pa;
    link(m.get(pa)).pathName = `${r}.ConveyorAny1`; link(m.get(pb)).pathName = `${r}.ConveyorAny0`;
  }],
  ['riser -> upper splitter link dropped', 'spec', bp => {
    const m = byName(bp), a = m.get(`${riser(bp).instanceName}.ConveyorAny1`), b = m.get(link(a).pathName);
    delete a.properties.mConnectedComponent; delete b.properties.mConnectedComponent;
  }],
  ['dangling passthrough reference', 'refs', bp => {
    const l = bp.objects.find((o: any) => o.properties?.mSnappedPassthroughs?.values?.length);
    l.properties.mSnappedPassthroughs.values[0].pathName = 'Persistent_Level:PersistentLevel.Build_FoundationPassthrough_Lift_C_1';
  }],
  ['upper container floats 100 cm', 'support', bp => {
    ents(bp, 'StorageContainerMk2_C').find((o: any) => Math.abs(o.transform.translation.z - 1000) < 1).transform.translation.z += 100;
  }],
  ['duplicated container', 'overlap', bp => {
    const c = ents(bp, 'StorageContainerMk2_C')[0], d = structuredClone(c);
    d.instanceName = c.instanceName.replace(/\d+$/, '9');
    bp.objects.push(d);
  }],
  ['two objects share a name', 'refs', bp => {
    const [a, b] = ents(bp, 'StorageContainerMk2_C');
    b.instanceName = a.instanceName;
  }],
  ['riser collapsed to zero height', 'links', bp => {
    riser(bp).properties.mTopTransform.value.properties.Translation.value = { x: 0, y: 0, z: 0 };
  }],
  ['splitter class missing from ports.json', 'links', bp => {
    for (const o of ents(bp, 'ConveyorAttachmentSplitterSmart_C')) o.typePath = o.typePath.replace(/SplitterSmart_C$/, 'SplitterUnknown_C');
  }],
  ['belt bent 50 m upward', 'designer', bp => {
    const b = ents(bp, 'ConveyorBeltMk4_C')[0], pts = b.properties.mSplineData.values;
    pts[pts.length - 1].properties.Location.value.z += 5000;
  }],
  ['upper module raised 30 m', 'designer', bp => {
    for (const o of bp.objects) if (o.type === 'SaveEntity' && o.transform.translation.z >= 1000) o.transform.translation.z += 3000;
  }],
];

let bad = 0;
for (const [name, want, mutate] of cases) {
  let dir = spec.dir;
  if (mutate) {
    const bp = readBlueprint(spec.blueprint, spec.dir);
    mutate(bp);
    dir = path.join(tmp, String(cases.findIndex(c => c[0] === name)));
    writeBlueprint(bp, spec.blueprint, dir);
  }
  const specFile = path.join(tmp, 'spec.json');
  fs.writeFileSync(specFile, JSON.stringify({ ...spec, dir }));
  let out = '';
  try { out = execFileSync('node', [VERIFY, specFile], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); }
  catch (e: any) { out = e.stdout ?? ''; }
  const got = /^PASS$/m.test(out) ? 'PASS' : [...new Set(out.match(/^ {2}\[(\w+)\]/gm)?.map(s => s.trim().slice(1, -1)))].join(',');
  const ok = want === 'PASS' ? got === 'PASS' : got.split(',').includes(want);
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'BAD '} ${name}: want ${want}, got ${got || 'nothing'}`);
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log(bad ? `SELFTEST FAILED (${bad})` : 'SELFTEST OK');
process.exitCode = bad ? 1 : 0;
