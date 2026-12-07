// Builds "Totals Central Storage x2": two Totals Central Storage Facility modules stacked
// properly, the upper one standing on the lower one's roof.
//
// Usage: node scripts/stack-central-storage.ts [outDir]     (default out/stacked)
//
// Source geometry (Unreal units = cm), per column x_s in {-400, 400, 1200}:
//   2 m floor (8x2 foundations) z 0..200, roof (1 m foundations) z 900..1000
//   smart splitter  (x_s, 1300, 300) yaw 270; Input1 at the back (x_s, 1400) facing +y
//   overflow lift   (x_s-400, 1300, 300), up 800 through a roof passthrough
//   display lift    (x_s-400, -1000, 700), down 700 through a floor passthrough
//
// Stacking:
//   upper module raised H = 800, so its machines (which sat on the floor top, z 200) stand on
//   the lower roof top (z 1000). Its own floor and floor passthroughs are dropped; its display
//   lifts are shortened to end on the roof. The lower roof's overflow passthroughs are dropped.
//   Lower overflow -> upper input, per column:
//     lower overflow lift rises 400 (top z 700), top turned to face +y -> port (x_s-400, 1500, 700)
//     belt: quarter turn to (x_s-200, 1700, 700) heading +x
//     new Mk4 lift at (x_s, 1700, 700) yaw 180, rising 400, top facing -y
//       -> upper smart splitter Input1 (x_s, 1400, 1100)
//   Ports sit 200 in front of a lift and 100 out from a splitter's centre.
import * as path from 'node:path';
import { readBlueprint, writeBlueprint } from './bp.ts';

const SRC = 'Totals Central Storage Facility';
const OUT_NAME = 'Totals Central Storage x2';
const H = 800;
const PRE = 'Persistent_Level:PersistentLevel.';

const bp: any = readBlueprint(SRC);
let objs: any[] = bp.objects;
const byName = () => new Map<string, any>(objs.map(o => [o.instanceName, o]));
const entityIds = objs.filter(o => o.type === 'SaveEntity').map(o => o.instanceName as string);

// --- helpers -------------------------------------------------------------------
function deepMapStrings(v: any, f: (s: string) => string): any {
  if (typeof v === 'string') return f(v);
  if (Array.isArray(v)) return v.map(x => deepMapStrings(x, f));
  if (v && typeof v === 'object' && !ArrayBuffer.isView(v) && !(v instanceof ArrayBuffer)) {
    const o: any = {};
    for (const [k, x] of Object.entries(v)) o[k] = deepMapStrings(x, f);
    return o;
  }
  return v;
}
function remapper(map: Map<string, string>) {
  return (s: string) => {
    if (!s.startsWith(PRE)) return s;
    const dot = s.indexOf('.', PRE.length);
    const ent = dot < 0 ? s : s.slice(0, dot);
    const to = map.get(ent);
    return to ? to + (dot < 0 ? '' : s.slice(dot)) : s;
  };
}
const quatYaw = (deg: number) => {
  const r = (deg * Math.PI) / 360;
  return { x: 0, y: 0, z: Math.sin(r), w: Math.cos(r) };
};
const isA = (o: any, cls: string) => o.type === 'SaveEntity' && o.typePath.endsWith(cls);
const near = (a: number, b: number) => Math.abs(a - b) < 5;
const at = (cls: string, x: number | null, y: number | null, z: number) => objs.filter(o => isA(o, cls)
  && (x === null || near(o.transform.translation.x, x))
  && (y === null || near(o.transform.translation.y, y)) && near(o.transform.translation.z, z));
const one = (cls: string, x: number, y: number, z: number) => {
  const r = at(cls, x, y, z);
  if (r.length !== 1) throw new Error(`expected one ${cls} at ${x},${y},${z}, found ${r.length}`);
  return r[0];
};

function remove(entities: any[]) {
  const gone = new Set(entities.map(e => e.instanceName));
  const isGone = (n: string) => gone.has(n.split('.').slice(0, 2).join('.'));
  for (const o of objs) {
    const cc = o.properties?.mConnectedComponent?.value?.pathName;
    if (cc && isGone(cc)) throw new Error(`${o.instanceName} is connected to removed ${cc}`);
  }
  objs = objs.filter(o => !gone.has(o.instanceName) && !gone.has(o.parentEntityName));
}

function connect(a: string, b: string) {
  const m = byName();
  const template = objs.find(o => o.properties?.mConnectedComponent)!.properties.mConnectedComponent;
  for (const [x, y] of [[a, b], [b, a]]) {
    const c = m.get(x);
    if (!c) throw new Error(`no component ${x}`);
    const p = structuredClone(template);
    p.value = { levelName: 'Persistent_Level', pathName: y };
    c.properties.mConnectedComponent = p;
  }
}

function cloneEntity(src: string, dst: string) {
  const f = remapper(new Map([[src, dst]]));
  for (const o of objs.filter(o => o.instanceName === src || o.parentEntityName === src)) {
    const c = deepMapStrings(structuredClone(o), f);
    if (c.properties) delete c.properties.mConnectedComponent;
    objs.push(c);
  }
  return byName().get(dst);
}

const setTop = (lift: any, z: number, relYaw: number) => {
  const t = lift.properties.mTopTransform.value.properties;
  t.Translation.value = { x: 0, y: 0, z };
  t.Rotation.value = quatYaw(relYaw);
};

// --- 1. upper copy -------------------------------------------------------------
const DELTA = 1_000_000;
const rename = (n: string) => n.replace(/_(\d{9,10})$/, (_m, id) => `_${Number(id) - DELTA}`);
const remapCopy = remapper(new Map(entityIds.map(n => [n, rename(n)])));
for (const o of [...objs]) {
  const c = deepMapStrings(structuredClone(o), remapCopy);
  if (c.type === 'SaveEntity') c.transform.translation.z += H;
  objs.push(c);
}

// --- 2. drop what the stack makes redundant ----------------------------------
remove([
  ...at('Build_Foundation_ConcretePolished_8x2_2_C', null, null, 100 + H), // upper floor
  ...at('Build_FoundationPassthrough_Lift_C', null, -1000, 100 + H),       // upper floor holes
  ...at('Build_FoundationPassthrough_Lift_C', null, 1300, 950),            // lower roof overflow holes
]);

// upper display lifts: end on the lower roof instead of below a floor that no longer exists
for (const x of [-800, 0, 800]) {
  const lift = one('Build_ConveyorLiftMk4_C', x, -1000, 700 + H);
  const t = lift.properties.mTopTransform.value.properties;
  t.Translation.value = { x: 0, y: 0, z: 1000 - (700 + H) }; // down to z 1000
}

// --- 3. lower overflow -> upper input -----------------------------------------
const beltTemplate = objs.find(o => isA(o, 'Build_ConveyorBeltMk4_C'))!.instanceName;
let nextId = 2145000001;
for (const xs of [-400, 400, 1200]) {
  const overflow = one('Build_ConveyorLiftMk4_C', xs - 400, 1300, 300);
  const upperSplitter = one('Build_ConveyorAttachmentSplitterSmart_C', xs, 1300, 300 + H);

  setTop(overflow, 400, 90); // actor yaw 0 -> top faces +y at z 700

  const belt = cloneEntity(beltTemplate, `${PRE}Build_ConveyorBeltMk4_C_${nextId++}`);
  belt.transform.rotation = quatYaw(0);
  belt.transform.translation = { x: xs - 400, y: 1500, z: 700 };
  const T = 314; // ~ r * pi / 2 for r = 200: near-circular quarter arc
  const pts = belt.properties.mSplineData.values;
  pts.length = 2;
  const setPt = (p: any, loc: any, tan: any) => {
    p.properties.Location.value = loc;
    p.properties.ArriveTangent.value = tan;
    p.properties.LeaveTangent.value = tan;
  };
  setPt(pts[0], { x: 0, y: 0, z: 0 }, { x: 0, y: T, z: 0 });
  setPt(pts[1], { x: 200, y: 200, z: 0 }, { x: T, y: 0, z: 0 });

  const riser = cloneEntity(overflow.instanceName, `${PRE}Build_ConveyorLiftMk4_C_${nextId++}`);
  riser.transform.rotation = quatYaw(180);
  riser.transform.translation = { x: xs, y: 1700, z: 700 };
  setTop(riser, 300 + H - 700, 90); // 180 + 90 = 270: top faces -y into the splitter

  connect(`${overflow.instanceName}.ConveyorAny1`, `${belt.instanceName}.ConveyorAny0`);
  connect(`${belt.instanceName}.ConveyorAny1`, `${riser.instanceName}.ConveyorAny0`);
  connect(`${riser.instanceName}.ConveyorAny1`, `${upperSplitter.instanceName}.Input1`);
}

// --- 4. header, config ---------------------------------------------------------
for (const c of bp.header.itemCosts) c[1] = c[1] * 2; // approximate; see README
bp.objects = objs;
bp.name = OUT_NAME;
bp.config.description = 'Two Totals Central Storage Facility modules, the upper one standing on the lower roof. '
  + 'Feed the bottom smart splitters from the back; their overflow rises at the back into the upper module, '
  + 'whose overflow exits at the top.\r\nGenerated from Totalxclipse\'s blueprint (SCIM 1435).';

const outDir = process.argv[2] ?? path.join('out', 'stacked');
writeBlueprint(bp, OUT_NAME, outDir);
console.log(`wrote ${objs.length} objects -> ${path.join(outDir, OUT_NAME)}.sbp`);
