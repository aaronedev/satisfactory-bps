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
node scripts/verify.ts specs/<spec>.json      # physical + spec check, exit 1 on failure
node scripts/verify.ts --bp "<name>" [dir]    # physical checks only
node scripts/verify-selftest.ts               # every verify check must catch its mutation
node scripts/verify.ts --learn [dir]          # relearn scripts/ports.json from in-game blueprints
```

## Verifying a generated blueprint

Write the spec from the request **before** writing the generator, so it states what was asked,
not what the code does. Then build and run `verify.ts` until it prints `PASS`. A spec
(`specs/totals-central-storage-x2.json` is the example) holds:

- `blueprint`, `dir`: what to read; `_request`: the request in one sentence.
- `counts`: entities per class. `levels`: the exact set of z values per class, which proves
  layers exist and nothing was left on a dropped floor.
- `supported`: classes that must stand on a foundation top (catches floating upper layers).
- `paths`: directed flows by class, port and z, e.g. lower overflow `Output3@z300` reaches upper
  `Input1@z1100`. Each source reaches exactly one target and each target is fed by exactly one
  source; `count` fixes the number of sources.
- `openPorts`: exact number of unconnected belt ports.
- `allowUnmodeled`: let links to a class missing from `ports.json` pass unchecked (default: fail).

Without a spec (`--bp`) the physical checks still run: every reference resolves and names are
unique, every link is symmetric, joins an output to an input and its two ports meet (<= 2 cm, facing
each other), a lift's two ports use different ends, no duplicate entities, and building origins and
foundation corners fit `designerDimension` (8 m per unit). Belts and lifts may overhang it by 2 m;
in-game blueprints overhang by up to 1.4 m, and the x2 risers overhang by 1 m. Port positions of
splitters and machines come from `scripts/ports.json`, learned from belt endpoints in blueprints the
game built; lift ends may sit 0 to 300 behind the port they feed, as the game builds them. 143 of
the 187 in-game blueprints pass with no spec; the rest are compact designs that clip lifts into
splitters on purpose, or use classes `ports.json` cannot learn (lift mergers).

This is offline evidence. It does not prove the game accepts the blueprint: load it in the
blueprint designer for that.

Blueprints are read from the `desertDwellerz` blueprint folder (`scripts/bp.ts`, `BP_DIR`).
Connections are `mConnectedComponent` on both `FGFactoryConnectionComponent`s; belt geometry is
`mSplineData` in actor-local cm; lifts use `mTopTransform` relative to the actor. Ports sit 100
out from a splitter's center; a lift end sits 0 to 300 behind the port it feeds.
