// Kawah Kart hand-in program (Node 22, standard library only).
//
// The game itself is the static site under game/ — open game/index.html in a
// desktop browser and it races offline: three.js is vendored under
// game/vendor/, every texture is painted on a canvas at load, and all sound
// is synthesised, so the page makes no network request at all.
//
// This program is the courier. It copies game/ and screenshots/ from beside
// this file into the output directory (/output in the grader, or
// $MAKEFUN_OUTPUT_DIR locally) and writes dossier.json there using the kit's
// vendored buildDossier, which summarises the entry for the judge.
//
//   node serve.ts                                  play it locally
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts   rehearse hand-in

import { cpSync, existsSync, lstatSync, mkdirSync, openSync, closeSync, readSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildDossier, DOSSIER_MAX_BYTES, DOSSIER_MAX_IMAGES, DossierError,
  GAME_PATH_MAX_BYTES, INDEX_HTML_MAX_BYTES, type DossierCaps,
} from './vendor/makefun-game.ts';

const repoRoot = fileURLToPath(new URL('.', import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The caps the scorer enforces. text_max_bytes shapes the dossier text; the
// rest mirror refusals the scorer would make anyway (too many or oversized
// screenshots, too many game files, an over-long path), so a local rehearsal
// fails here with a readable reason instead of failing silently at grading.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

mkdirSync(outputDir, { recursive: true });
cpSync(join(repoRoot, 'game'), join(outputDir, 'game'), { recursive: true });
mkdirSync(join(outputDir, 'screenshots'), { recursive: true });
if (existsSync(join(repoRoot, 'screenshots'))) {
  cpSync(join(repoRoot, 'screenshots'), join(outputDir, 'screenshots'), { recursive: true });
}

try {
  writeFileSync(join(outputDir, 'dossier.json'), buildDossier(outputDir, caps));
  console.log('main.ts: game/, screenshots/ and dossier.json written to', outputDir);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  // buildDossier stops at the first problem it meets; list every problem we
  // can find ourselves so one fix pass can clear them all.
  const problems = collectRefusals(outputDir, caps);
  if (problems.length === 0) {
    console.error(`main.ts: no dossier.json written: ${err.message}`);
  } else {
    console.error(
      `main.ts: no dossier.json written: ${problems.length} problem(s) to fix:\n` +
      problems.map((p) => `  ${p}`).join('\n') +
      `\n(buildDossier stopped at the first: ${err.message})`,
    );
  }
  process.exitCode = 1;
}

// Walk the copied tree the way buildDossier does and report each cap or rule
// it breaks: file counts, byte totals, path lengths, screenshot count, size
// and format, and the presence of game/index.html.
function collectRefusals(dir: string, caps: DossierCaps): string[] {
  const problems: string[] = [];
  const num = (v: number): string => v.toLocaleString('en-US');
  const isDir = (path: string): boolean => {
    try { return lstatSync(path).isDirectory(); } catch { return false; }
  };
  const list = (path: string, shown: string) => {
    try { return readdirSync(path, { withFileTypes: true }); }
    catch { problems.push(`dossier: ${shown} cannot be read`); return []; }
  };

  const gameDir = join(dir, 'game');
  if (!isDir(gameDir)) {
    problems.push('dossier: game/ is missing or not a directory (it holds the static game, index.html at its root)');
  } else {
    const files: { path: string; bytes: number }[] = [];
    let entries = 0;
    const stack = [''];
    while (stack.length > 0) {
      const rel = stack.pop()!;
      for (const entry of list(rel === '' ? gameDir : join(gameDir, rel), rel === '' ? 'game/' : `game/${rel}/`)) {
        const path = rel === '' ? entry.name : `${rel}/${entry.name}`;
        entries++;
        if (Buffer.byteLength(path) > (caps.game_path_max_bytes ?? GAME_PATH_MAX_BYTES)) {
          problems.push(`dossier cap: game/${path} is a path of ${num(Buffer.byteLength(path))} bytes (max ${num(caps.game_path_max_bytes ?? GAME_PATH_MAX_BYTES)})`);
        }
        const st = lstatSync(join(gameDir, path));
        if (st.isDirectory()) stack.push(path);
        else if (st.isFile()) files.push({ path, bytes: st.size });
        else problems.push(`dossier: game/${path} is a symbolic link or special file (game/ holds plain files and directories only)`);
      }
    }
    if (entries > (caps.game_max_files ?? Infinity)) {
      problems.push(`dossier cap: game/ has ${num(entries)} files and directories (max ${num(caps.game_max_files!)})`);
    }
    const total = files.reduce((sum, f) => sum + f.bytes, 0);
    if (total > (caps.game_max_bytes ?? Infinity)) {
      problems.push(`dossier cap: game/ files come to ${num(total)} bytes (max ${num(caps.game_max_bytes!)})`);
    }
    const index = files.find((f) => f.path === 'index.html');
    if (!index) problems.push('dossier: game/index.html is missing (the page a browser opens, at game/ root)');
    else if (index.bytes > INDEX_HTML_MAX_BYTES) {
      problems.push(`dossier cap: game/index.html is ${num(index.bytes)} bytes (max ${num(INDEX_HTML_MAX_BYTES)})`);
    }
  }

  const shotsDir = join(dir, 'screenshots');
  const maxShots = Math.min(caps.screenshots?.max ?? DOSSIER_MAX_IMAGES, DOSSIER_MAX_IMAGES);
  const maxShotBytes = Math.min(caps.screenshots?.max_bytes ?? DOSSIER_MAX_BYTES, DOSSIER_MAX_BYTES);
  if (!isDir(shotsDir)) {
    problems.push('dossier: screenshots/ is missing or not a directory (it holds the PNG/JPEG screenshots, first by name is the cover)');
  } else {
    const shots = list(shotsDir, 'screenshots/')
      .filter((e) => e.isFile() && !e.name.startsWith('.'))
      .map((e) => e.name).sort();
    if (shots.length === 0) problems.push('dossier: screenshots/ holds no image (the first by name is the cover)');
    if (shots.length > maxShots) {
      problems.push(`dossier cap: screenshots/ has ${shots.length} files (max ${maxShots}): ${shots.join(', ')}`);
    }
    const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    for (const name of shots) {
      const path = join(shotsDir, name);
      if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name)) {
        problems.push(`dossier: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters, not starting with . or -`);
      }
      const bytes = lstatSync(path).size;
      if (bytes > maxShotBytes) {
        problems.push(`dossier cap: screenshots/${name} is ${num(bytes)} bytes (max ${num(maxShotBytes)})`);
      }
      const head = Buffer.alloc(8);
      const fd = openSync(path, 'r');
      try { readSync(fd, head, 0, 8, 0); } finally { closeSync(fd); }
      const isJpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
      if (!head.equals(pngMagic) && !isJpeg) {
        problems.push(`dossier: screenshots/${name} is neither a PNG nor a JPEG`);
      }
    }
  }
  return problems;
}
