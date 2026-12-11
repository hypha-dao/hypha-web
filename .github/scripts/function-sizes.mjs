// Size guard for the Vercel build output (#2937). Run from the repo root after `vercel build`.
// Warns above WARN_MIB. When FAIL_ABOVE_MIB is set, also fails above it, or if a
// listed file is not found.
import fs from 'node:fs';
import path from 'node:path';

const OUTPUT = '.vercel/output/functions';
const WARN_MIB = 235;
const FAIL_MIB = Number(process.env.FAIL_ABOVE_MIB || Infinity);
const SHOWN = 10;
if (Number.isNaN(FAIL_MIB)) throw new Error('FAIL_ABOVE_MIB is not a number');

const mib = (bytes) => bytes / 1048576;

const walk = (dir, files = []) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p, files);
    else files.push(p);
  }
  return files;
};

// Symlinked .func directories are aliases of another function, so they are skipped.
const functionDirs = (dir, found = []) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const p = path.join(dir, entry.name);
    if (fs.existsSync(path.join(p, '.vc-config.json'))) found.push(p);
    else functionDirs(p, found);
  }
  return found;
};

// A function is its own directory plus the files listed in filePathMap.
// Each real file counts once, however many paths point at it.
const measure = (dir) => {
  const config = JSON.parse(fs.readFileSync(path.join(dir, '.vc-config.json')));
  const sizes = new Map();
  const add = (p) => {
    try {
      const real = fs.realpathSync(p);
      const stat = fs.statSync(real);
      // Directory symlinks (pnpm) exist but add no size of their own.
      if (stat.isFile()) sizes.set(real, stat.size);
      return true;
    } catch {
      return false;
    }
  };
  walk(dir).forEach(add);
  let missing = 0;
  for (const file of Object.values(config.filePathMap ?? {})) {
    const bases = ['.', 'apps/web', '.vercel/output', dir];
    if (!bases.some((base) => add(path.join(base, file)))) missing++;
  }
  return {
    name: path.relative(OUTPUT, dir).replaceAll('\\', '/'),
    size: mib([...sizes.values()].reduce((total, size) => total + size, 0)),
    missing,
  };
};

const functions = functionDirs(OUTPUT)
  .map(measure)
  .sort((a, b) => b.size - a.size);
if (functions.length === 0) throw new Error(`No functions found in ${OUTPUT}`);

const report = [
  '### Function sizes',
  '',
  `${functions.length} functions. Warn above ${WARN_MIB} MiB` +
    (FAIL_MIB === Infinity ? '.' : `, fail above ${FAIL_MIB} MiB.`),
  '',
  '| MiB | Function |',
  '|---:|---|',
  ...functions
    .slice(0, SHOWN)
    .map((f) => `| ${f.size.toFixed(1)} | \`${f.name}\` |`),
  '',
].join('\n');
console.log(report);
if (process.env.GITHUB_STEP_SUMMARY)
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);

// A listed file that cannot be found makes the size read low.
const missing = functions.reduce((total, f) => total + f.missing, 0);
if (missing) {
  const gated = FAIL_MIB !== Infinity;
  console.log(
    `::${
      gated ? 'error' : 'warning'
    }::Function sizes may be low: ${missing} listed files were not found.`,
  );
  if (gated) process.exitCode = 1;
}

for (const f of functions.filter(
  (f) => f.size > Math.min(WARN_MIB, FAIL_MIB),
)) {
  const failed = f.size > FAIL_MIB;
  console.log(
    `::${failed ? 'error' : 'warning'}::Function ${f.name} is ${f.size.toFixed(
      1,
    )} MiB; Vercel's limit is 250 (#2937).`,
  );
  if (failed) process.exitCode = 1;
}
