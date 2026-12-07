// Shared helpers: read/write Satisfactory blueprints with @etothepii/satisfactory-file-parser.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Parser } from '@etothepii/satisfactory-file-parser';

export const BP_DIR = path.join(process.env.HOME!,
  '.local/share/Steam/steamapps/compatdata/526870/pfx/drive_c/users/steamuser/AppData/Local/FactoryGame/Saved/SaveGames/blueprints/desertDwellerz');

const ab = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);

export function readBlueprint(name: string, dir = BP_DIR) {
  const main = fs.readFileSync(path.join(dir, `${name}.sbp`));
  const cfg = fs.readFileSync(path.join(dir, `${name}.sbpcfg`));
  return Parser.ParseBlueprintFiles(name, ab(main) as ArrayBuffer, ab(cfg) as ArrayBuffer, { throwErrors: true } as any);
}

export function writeBlueprint(bp: any, name: string, dir: string) {
  let header: Uint8Array | undefined; const chunks: Uint8Array[] = [];
  const summary = Parser.WriteBlueprintFiles(bp, (h: Uint8Array) => { header = h; }, (c: Uint8Array) => { chunks.push(c); });
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${name}.sbp`), Buffer.concat([header!, ...chunks]));
  fs.writeFileSync(path.join(dir, `${name}.sbpcfg`), new Uint8Array(summary.configFileBinary));
}

export const toJson = (o: unknown) => JSON.stringify(o, (_k, v) => typeof v === 'bigint' ? v.toString() : v, 1);
