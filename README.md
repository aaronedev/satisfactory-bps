# satisfactory-blueprints

Programmatic Satisfactory blueprint editing with
[`@etothepii/satisfactory-file-parser`](https://github.com/etothepii4/satisfactory-file-parser)
(TypeScript, run directly by Node's type stripping; no build step).

```bash
npm install --ignore-scripts
node scripts/dump.ts "<name>"                 # blueprint -> out/<name>.json
node scripts/roundtrip.ts "<name>"            # parse -> write -> parse must match
node scripts/check.ts "<name>" [dir]          # dangling/asymmetric links, open ports
node scripts/stack-central-storage.ts [dir]   # builds "Totals Central Storage x2"
```

Blueprints are read from the `desertDwellerz` blueprint folder (`scripts/bp.ts`, `BP_DIR`).
Connections are `mConnectedComponent` on both `FGFactoryConnectionComponent`s; belt geometry is
`mSplineData` in actor-local cm; lifts use `mTopTransform` relative to the actor. Ports sit 200 in
front of a lift and 100 out from a splitter's center.
