// Offline verifier for generated blueprints: proves the parts are physically joined and the
// result matches a spec written from the user's request. It cannot prove the game accepts it.
//
// Usage:
//   node scripts/verify.ts <spec.json>          check a blueprint against its spec (exit 1 on failure)
//   node scripts/verify.ts --bp <name> [dir]    physical checks only, no spec
//   node scripts/verify.ts --learn [dir]        relearn scripts/ports.json from in-game blueprints
//
// Checks:
//   refs      every Persistent_Level reference in any property resolves to an object
//   links     every connection is symmetric, joins an output to an input, and both port poses
//             coincide (<= TOL cm) facing each other (anti-parallel within ~3 degrees); stacked
//             lifts must share their joined end
//   overlap   no two entities of one class share position, rotation and shape
//   support   spec.supported classes stand on a foundation top (machines sit on the floor below)
//   designer  building origins and foundation corners fit header.designerDimension (8 m per
//             unit); belt points and lift ends may overhang it by 200
//   spec      counts, levels, directed paths and open-port count from the spec
//
// Port poses: belts from mSplineData (Any0 = start, Any1 = end); lifts at the actor (Any0) and
// at mTopTransform (either end), 0 to 300 forward (what the game builds); every other class from scripts/ports.json,
// learned from belt endpoints in blueprints the game built.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { readBlueprint, BP_DIR } from './bp.ts';

type V = { x: number; y: number; z: number };
type Q = V & { w: number };
type Pose = { p: V; f: V; lift?: V; end?: number };
type PortTable = Record<string, { pos: V[]; face: V }>;

const TOL = 2;
const LIFT_REACH = [0, 100, 200, 300];
const CONVEYOR_OVERHANG = 200; // in-game blueprints overhang the designer by up to 140
const PORTS_FILE = path.join(import.meta.dirname, 'ports.json');
const PRE = 'Persistent_Level:PersistentLevel.';

// --- math ---------------------------------------------------------------------
const add = (a: V, b: V): V => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const sub = (a: V, b: V): V => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const scale = (a: V, s: number): V => ({ x: a.x * s, y: a.y * s, z: a.z * s });
const len = (a: V) => Math.hypot(a.x, a.y, a.z);
const unit = (a: V) => scale(a, 1 / (len(a) || 1));
const dot = (a: V, b: V) => a.x * b.x + a.y * b.y + a.z * b.z;
const ID: Q = { x: 0, y: 0, z: 0, w: 1 };
const ZERO: V = { x: 0, y: 0, z: 0 };
const rot = (q: Q, v: V): V => {
  const { x, y, z, w } = q;
  const tx = 2 * (y * v.z - z * v.y), ty = 2 * (z * v.x - x * v.z), tz = 2 * (x * v.y - y * v.x);
  return { x: v.x + w * tx + (y * tz - z * ty), y: v.y + w * ty + (z * tx - x * tz), z: v.z + w * tz + (x * ty - y * tx) };
};
const inv = (q: Q): Q => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w });
const mul = (a: Q, b: Q): Q => ({
  w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
  y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
  z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
});
const r1 = (n: number) => Math.round(n * 10) / 10;
const fmt = (v: V) => `(${r1(v.x)}, ${r1(v.y)}, ${r1(v.z)})`;

// --- blueprint model ------------------------------------------------------------
const cls = (o: any) => (o.typePath as string).split('.').pop()!;
const entOf = (comp: string) => comp.split('.').slice(0, 2).join('.');
const portOf = (comp: string) => comp.split('.').pop()!;
const short = (n: string) => n.replace(PRE, '');
const isBelt = (c: string) => /^Build_ConveyorBelt/.test(c);
const isLift = (c: string) => /^Build_ConveyorLift/.test(c);
const isConveyorPort = (o: any) => o.typePath.endsWith('FGFactoryConnectionComponent') && !/SnapOnly/.test(o.instanceName);

function liftEnds(o: any): { bottom: { p: V; q: Q }; top: { p: V; q: Q } } {
  const t = o.transform, tt = o.properties.mTopTransform.value.properties;
  return {
    bottom: { p: t.translation, q: t.rotation },
    top: { p: add(t.translation, rot(t.rotation, tt.Translation?.value ?? ZERO)), q: mul(t.rotation, tt.Rotation?.value ?? ID) },
  };
}

// Candidate poses for one port; the facing points out of the building.
function portPoses(ent: any, port: string, table: PortTable): Pose[] | null {
  const c = cls(ent), T = ent.transform;
  if (isBelt(c)) {
    const pts = ent.properties.mSplineData.values;
    const [pt, sign] = port === 'ConveyorAny0' ? [pts[0], -1] : [pts[pts.length - 1], 1];
    const p = add(T.translation, rot(T.rotation, pt.properties.Location.value));
    return [{ p, f: unit(scale(rot(T.rotation, pt.properties.LeaveTangent.value), sign)) }];
  }
  if (isLift(c)) {
    // Either end may carry either port (top-down builds swap them). The game leaves the end
    // flush with, or 100, 200 or 300 behind the port it feeds.
    const ends = Object.values(liftEnds(ent));
    return ends.flatMap((e, end) => {
      const f = rot(e.q, { x: 1, y: 0, z: 0 });
      return LIFT_REACH.map(d => ({ p: add(e.p, scale(f, d)), f, lift: e.p, end }));
    });
  }
  const k = table[`${c}.${port}`];
  if (!k) return null;
  const f = unit(rot(T.rotation, k.face));
  return k.pos.map(lp => ({ p: add(T.translation, rot(T.rotation, lp)), f }));
}

// Flow role of a port: 'in' takes items, 'out' gives them.
const role = (c: string, port: string): 'in' | 'out' | null =>
  isBelt(c) || isLift(c) ? (port === 'ConveyorAny0' ? 'in' : 'out')
    : /^in/i.test(port) ? 'in' : /^out/i.test(port) ? 'out' : null;

// --- learning ---------------------------------------------------------------------
function learn(dir: string) {
  const votes = new Map<string, Map<string, { pos: V; face: V; n: number }>>();
  for (const name of fs.readdirSync(dir).filter(f => f.endsWith('.sbp')).map(f => f.slice(0, -4))) {
    let bp: any;
    try { bp = readBlueprint(name, dir); } catch { continue; }
    const by = new Map<string, any>(bp.objects.map((o: any) => [o.instanceName, o]));
    for (const b of bp.objects) {
      if (b.type !== 'SaveEntity' || !isBelt(cls(b))) continue;
      for (const port of ['ConveyorAny0', 'ConveyorAny1']) {
        const cc = by.get(`${b.instanceName}.${port}`)?.properties?.mConnectedComponent?.value?.pathName;
        const ent = cc && by.get(entOf(cc));
        if (!ent || isBelt(cls(ent)) || isLift(cls(ent))) continue;
        const [bp0] = portPoses(b, port, {})!;
        const q = inv(ent.transform.rotation);
        const pos = rot(q, sub(bp0.p, ent.transform.translation));
        const face = rot(q, scale(bp0.f, -1));
        const rp = { x: Math.round(pos.x), y: Math.round(pos.y), z: Math.round(pos.z) };
        const rf = { x: Math.round(face.x), y: Math.round(face.y), z: Math.round(face.z) };
        const key = `${cls(ent)}.${portOf(cc)}`, vk = JSON.stringify([rp, rf]);
        if (!votes.has(key)) votes.set(key, new Map());
        const m = votes.get(key)!;
        m.set(vk, { pos: rp, face: rf, n: (m.get(vk)?.n ?? 0) + 1 });
      }
    }
  }
  const table: PortTable = {};
  for (const [key, m] of [...votes].sort()) {
    const all = [...m.values()].sort((a, b) => b.n - a.n);
    const face = all[0].face;
    // keep positions with the dominant facing that the game produced at least twice and in at
    // least 5% of cases; rarer ones are clipping or misplaced builds
    const min = Math.max(2, all[0].n * 0.05);
    const pos = all.filter(v => v.n >= min && JSON.stringify(v.face) === JSON.stringify(face)).map(v => v.pos);
    table[key] = { pos: pos.length ? pos : [all[0].pos], face };
  }
  fs.writeFileSync(PORTS_FILE, JSON.stringify(table, null, 1) + '\n');
  console.log(`learned ${Object.keys(table).length} ports -> ${PORTS_FILE}`);
}

// --- checks -----------------------------------------------------------------------
type Spec = {
  blueprint: string;
  dir?: string;
  counts?: Record<string, number>;
  levels?: Record<string, number[]>;
  supported?: string[];
  paths?: { from: Sel; to: Sel; count?: number }[];
  openPorts?: number;
  allowUnmodeled?: boolean; // let links to classes missing from ports.json pass unchecked
};
type Sel = { class: string; port: string; z?: number };

function verify(spec: Spec) {
  const table: PortTable = JSON.parse(fs.readFileSync(PORTS_FILE, 'utf8'));
  const dir = spec.dir ?? BP_DIR;
  const bp: any = readBlueprint(spec.blueprint, dir);
  const by = new Map<string, any>(bp.objects.map((o: any) => [o.instanceName, o]));
  const ents = bp.objects.filter((o: any) => o.type === 'SaveEntity');
  const fails: string[] = [], notes: string[] = [];
  const fail = (k: string, m: string) => fails.push(`[${k}] ${m}`);

  // refs
  const walk = (v: any, owner: string) => {
    if (!v || typeof v !== 'object' || ArrayBuffer.isView(v)) return;
    // FGBlueprintProxy is the blueprint's own grouping object; the game never stores it
    if (typeof v.pathName === 'string' && v.pathName.startsWith(PRE) && !by.has(v.pathName) && !/FGBlueprintProxy/.test(v.pathName))
      fail('refs', `${short(owner)} -> missing ${short(v.pathName)}`);
    for (const x of Object.values(v)) walk(x, owner);
  };
  const names = new Set<string>();
  for (const o of bp.objects) {
    if (names.has(o.instanceName)) fail('refs', `duplicate name ${short(o.instanceName)}`);
    names.add(o.instanceName);
    walk(o.properties, o.instanceName);
    for (const c of o.components ?? []) if (!by.has(c.pathName)) fail('refs', `${short(o.instanceName)} lists missing component ${short(c.pathName)}`);
    if (o.type !== 'SaveEntity' && o.parentEntityName && !by.has(o.parentEntityName))
      fail('refs', `${short(o.instanceName)} belongs to missing ${short(o.parentEntityName)}`);
  }

  // links
  const open: string[] = [];
  const done = new Set<string>();
  let links = 0;
  const liftEnd = new Map<string, number>(); // lift port -> end (0 bottom, 1 top) it matched
  const useEnd = (comp: string, pose: Pose) => { if (pose.end !== undefined) liftEnd.set(comp, pose.end); };
  for (const o of bp.objects) {
    if (!isConveyorPort(o)) continue;
    const cc = o.properties?.mConnectedComponent?.value?.pathName;
    if (!cc) { open.push(o.instanceName); continue; }
    if (done.has(o.instanceName)) continue;
    const a = o.instanceName, label = `${short(a)} <-> ${short(cc)}`;
    done.add(a);
    if (by.get(cc)?.properties?.mConnectedComponent?.value?.pathName !== a) { fail('links', `asymmetric ${label}`); continue; }
    done.add(cc);
    if (!isConveyorPort(by.get(cc))) { fail('links', `${label}: target is not a conveyor port`); continue; }
    links++;
    const ea = by.get(entOf(a)), eb = by.get(entOf(cc));
    if (!ea || !eb) { fail('links', `no entity for ${label}`); continue; }
    const ra = role(cls(ea), portOf(a)), rb = role(cls(eb), portOf(cc));
    if (ra && rb && ra === rb) fail('links', `${ra}->${rb} (flow direction) ${label}`);
    const pa = portPoses(ea, portOf(a), table), pb = portPoses(eb, portOf(cc), table);
    if (!pa || !pb) {
      const m = `no port model for ${!pa ? cls(ea) + '.' + portOf(a) : cls(eb) + '.' + portOf(cc)}; geometry unchecked (run --learn)`;
      if (spec.allowUnmodeled) notes.push(m); else fail('links', `${label}: ${m}`);
      continue;
    }
    if (pa[0].lift && pb[0].lift) { // lifts joined through a passthrough share an end
      let j = { d: Infinity, a: pa[0], b: pb[0] };
      for (const x of pa) for (const y of pb) { const d = len(sub(x.lift!, y.lift!)); if (d < j.d) j = { d, a: x, b: y }; }
      if (j.d > TOL) fail('links', `${label}: joined lift ends ${r1(j.d)} cm apart`);
      useEnd(a, j.a); useEnd(cc, j.b);
      continue;
    }
    let best = { d: Infinity, ang: -2, a: pa[0], b: pb[0] };
    for (const x of pa) for (const y of pb) {
      const d = len(sub(x.p, y.p)), ang = -dot(x.f, y.f);
      if (d < best.d - 0.01 || (Math.abs(d - best.d) < 0.01 && ang > best.ang)) best = { d, ang, a: x, b: y };
    }
    useEnd(a, best.a); useEnd(cc, best.b);
    if (best.d > TOL || best.ang < 0.998)
      fail('links', `${label}: gap ${r1(best.d)} cm, facing off ${r1(Math.acos(Math.max(-1, Math.min(1, best.ang))) * 180 / Math.PI)} deg; ${fmt(best.a.p)} vs ${fmt(best.b.p)}`);
  }

  // a lift carries items from one end to the other: its two ports must use different ends
  for (const e of ents.filter((e: any) => isLift(cls(e)))) {
    const a0 = liftEnd.get(`${e.instanceName}.ConveyorAny0`), a1 = liftEnd.get(`${e.instanceName}.ConveyorAny1`);
    if (a0 !== undefined && a0 === a1) fail('links', `${short(e.instanceName)}: both ports attach at its ${a0 ? 'top' : 'bottom'} end`);
  }

  // overlap
  const seen = new Map<string, string>();
  for (const e of ents) {
    const t = e.transform, pr = e.properties ?? {};
    const k = JSON.stringify([cls(e), t.translation, t.rotation, pr.mTopTransform?.value, pr.mSplineData?.values, pr.mLength?.value],
      (_k, v) => typeof v === 'number' ? Math.round(v * 100) / 100 : v);
    if (seen.has(k)) fail('overlap', `${short(e.instanceName)} sits on ${short(seen.get(k)!)}`);
    else seen.set(k, e.instanceName);
  }

  // support: a foundation (Build_Foundation*_<w>x<h>*) whose top equals the entity's z and whose
  // footprint (w m square, in the foundation's own frame) contains its x,y
  const founds = ents.map((e: any) => {
    const m = cls(e).match(/^Build_Foundation[A-Za-z_]*?_(\d+)x(\d+)/) ?? (cls(e) === 'Build_FoundationGlass_01_C' ? [0, '8', '1'] : null);
    return m && { e, half: Number(m[1]) * 50, halfZ: Number(m[2]) * 50, top: e.transform.translation.z + Number(m[2]) * 50 };
  }).filter(Boolean);
  for (const c of spec.supported ?? []) for (const e of ents.filter((e: any) => cls(e) === c)) {
    const t = e.transform.translation;
    const ok = founds.some((f: any) => {
      if (Math.abs(f.top - t.z) >= TOL) return false;
      const l = rot(inv(f.e.transform.rotation), sub(t, f.e.transform.translation));
      return Math.abs(l.x) <= f.half + TOL && Math.abs(l.y) <= f.half + TOL;
    });
    if (!ok) fail('support', `${short(e.instanceName)} at ${fmt(t)} stands on no foundation`);
  }

  // designer: building origins and foundation corners must fit the designer (other building
  // sizes unknown); belt spline points and lift ends may overhang by CONVEYOR_OVERHANG, as in
  // blueprints the game built
  const dim = bp.header.designerDimension;
  const conveyor = (e: any): V[] => {
    const c = cls(e), T = e.transform;
    if (isBelt(c)) return e.properties.mSplineData.values.map((p: any) => add(T.translation, rot(T.rotation, p.properties.Location.value)));
    if (isLift(c)) return Object.values(liftEnds(e)).map(x => x.p);
    return [];
  };
  const solid: V[] = ents.filter((e: any) => !isBelt(cls(e)) && !isLift(cls(e))).flatMap((e: any) => {
    const T = e.transform;
    const f = founds.find((f: any) => f.e === e);
    if (f) return [-1, 1].flatMap(sx => [-1, 1].flatMap(sy => [-1, 1].map(sz =>
      add(T.translation, rot(T.rotation, { x: sx * f.half, y: sy * f.half, z: sz * f.halfZ })))));
    return [T.translation];
  });
  const all = [...solid, ...ents.flatMap(conveyor)];
  for (const ax of ['x', 'y', 'z'] as const) {
    const span = (vs: V[]) => vs.length ? Math.max(...vs.map(v => v[ax])) - Math.min(...vs.map(v => v[ax])) : 0;
    const max = dim[ax] * 800, s = span(solid), a = span(all);
    if (s > max + TOL) fail('designer', `${ax} span of buildings ${r1(s)} cm > designer ${max} cm`);
    else if (a > max + CONVEYOR_OVERHANG + TOL) fail('designer', `${ax} span with conveyors ${r1(a)} cm > designer ${max} + ${CONVEYOR_OVERHANG} cm`);
  }

  // spec: counts, levels
  const count = new Map<string, number>();
  for (const e of ents) count.set(cls(e), (count.get(cls(e)) ?? 0) + 1);
  for (const [c, n] of Object.entries(spec.counts ?? {}))
    if ((count.get(c) ?? 0) !== n) fail('spec', `count ${c}: ${count.get(c) ?? 0}, want ${n}`);
  for (const [c, zs] of Object.entries(spec.levels ?? {})) {
    const got = [...new Set(ents.filter((e: any) => cls(e) === c).map((e: any) => Math.round(e.transform.translation.z)))].sort((a, b) => a - b);
    if (JSON.stringify(got) !== JSON.stringify([...zs].sort((a, b) => a - b))) fail('spec', `levels ${c}: z ${got.join(',')}, want ${zs.join(',')}`);
  }

  // spec: directed paths. From each selected source port, follow connections through belts,
  // lifts and splitters/mergers (any input -> any output). Each source must reach exactly one
  // target and each target must be reached by exactly one source.
  const transit = (c: string) => isBelt(c) || isLift(c) || /^Build_ConveyorAttachment/.test(c);
  const select = (s: Sel) => ents.filter((e: any) => cls(e) === s.class && (s.z === undefined || Math.abs(e.transform.translation.z - s.z) < TOL))
    .map((e: any) => `${e.instanceName}.${s.port}`).filter((n: string) => by.has(n));
  for (const p of spec.paths ?? []) {
    const froms = select(p.from), tos = new Set(select(p.to));
    const what = `${p.from.class}.${p.from.port}${p.from.z !== undefined ? '@z' + p.from.z : ''} -> ${p.to.class}.${p.to.port}${p.to.z !== undefined ? '@z' + p.to.z : ''}`;
    if (p.count !== undefined && froms.length !== p.count) fail('spec', `path ${what}: ${froms.length} sources, want ${p.count}`);
    if (!froms.length) { fail('spec', `path ${what}: no source port`); continue; }
    const feeders = new Map<string, string[]>();
    for (const f of froms) {
      const queue = [f], visited = new Set<string>(), hits = new Set<string>();
      while (queue.length) {
        const out = queue.shift()!;
        if (visited.has(out)) continue;
        visited.add(out);
        const inn = by.get(out)?.properties?.mConnectedComponent?.value?.pathName;
        const e = inn && by.get(entOf(inn));
        if (!e || role(cls(e), portOf(inn)) !== 'in') continue;
        if (tos.has(inn)) { hits.add(inn); continue; }
        if (!transit(cls(e))) continue;
        for (const c of e.components ?? []) if (role(cls(e), portOf(c.pathName)) === 'out') queue.push(c.pathName);
      }
      if (hits.size !== 1) fail('spec', `path ${what}: ${short(f)} reaches ${hits.size} targets, want 1`);
      for (const h of hits) feeders.set(h, [...(feeders.get(h) ?? []), f]);
    }
    for (const t of tos) {
      const n = feeders.get(t)?.length ?? 0;
      if (n !== 1) fail('spec', `path ${what}: ${short(t)} fed by ${n} sources, want 1`);
    }
  }
  if (spec.openPorts !== undefined && open.length !== spec.openPorts)
    fail('spec', `open ports ${open.length}, want ${spec.openPorts}`);

  for (const n of new Set(notes)) console.log(`note: ${n}`);
  console.log(`${spec.blueprint}: ${ents.length} entities, ${links} links, ${open.length} open ports`);
  if (fails.length) { console.log(`FAIL (${fails.length})\n  ` + fails.join('\n  ')); process.exitCode = 1; }
  else console.log('PASS');
}

const args = process.argv.slice(2);
if (args[0] === '--learn') learn(args[1] ?? BP_DIR);
else if (args[0] === '--bp' && args[1]) verify({ blueprint: args[1], dir: args[2] });
else if (args[0]) verify(JSON.parse(fs.readFileSync(args[0], 'utf8')));
else { console.error('usage: node scripts/verify.ts <spec.json> | --bp <name> [dir] | --learn [dir]'); process.exitCode = 2; }
