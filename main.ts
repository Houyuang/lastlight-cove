// LASTLIGHT COVE — make.fun entry point.
//
// What this file does, in one place: it takes the game as it stands in this
// repository (game/ plus the four submission screenshots) and assembles the
// entry directory the bounty expects, then asks make.fun's own library to
// write the dossier for it. Nothing here invents the game — the game is the
// static files under game/; this file only moves them and records them.
//
// Run it from the repository root:
//
//   MAKEFUN_OUTPUT_DIR=/tmp/lastlight-out node main.ts
//
// The output directory gets game/, screenshots/ and dossier.json. The
// scorer re-runs this same library on what is handed in, so the dossier it
// writes here must equal the dossier the scorer computes — which is why the
// caps below are the bounty's own (text_max_bytes, the four screenshots at
// 256 KiB each, and the game tree caps), not numbers chosen here.
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const repoRoot = resolve(fileURLToPath(new URL('.', import.meta.url)));
const outDir = resolve(process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

mkdirSync(outDir, { recursive: true });
for (const name of ['game', 'screenshots']) {
  const src = join(repoRoot, name);
  if (!existsSync(src)) continue;
  cpSync(src, join(outDir, name), { recursive: true });
}

writeFileSync(join(outDir, 'dossier.json'), buildDossier(outDir, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
}));

console.log(`LASTLIGHT COVE entry assembled in ${outDir}`);
