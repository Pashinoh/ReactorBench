/**
 * Bundle budget guard.
 *
 * Gzips every built asset and compares the total with the 250 KB budget from
 * AGENTS.md. CI runs this after the production build.
 */

import { gzipSync } from 'node:zlib';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const BUDGET_BYTES = 250 * 1024;
const DIST_DIR = 'dist';

function listFiles(directory) {
  const entries = readdirSync(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...listFiles(path));
    } else {
      files.push(path);
    }
  }
  return files;
}

let assets;
try {
  assets = listFiles(DIST_DIR).filter((path) => statSync(path).isFile());
} catch {
  console.error(`bundle check: ${DIST_DIR}/ not found. Run "npm run build" first.`);
  process.exit(1);
}

if (assets.length === 0) {
  console.error(`bundle check: ${DIST_DIR}/ is empty. Run "npm run build" first.`);
  process.exit(1);
}

let total = 0;
const rows = assets.map((path) => {
  const gzipped = gzipSync(readFileSync(path), { level: 9 }).length;
  total += gzipped;
  return { path: relative(DIST_DIR, path).replaceAll('\\', '/'), gzipped };
});

for (const row of rows.sort((a, b) => b.gzipped - a.gzipped)) {
  console.log(`${(row.gzipped / 1024).toFixed(2).padStart(8)} KB  ${row.path}`);
}

const totalKb = total / 1024;
console.log(`total ${totalKb.toFixed(2)} KB gzipped, budget ${BUDGET_BYTES / 1024} KB`);

if (total > BUDGET_BYTES) {
  console.error(`bundle check: over budget by ${((total - BUDGET_BYTES) / 1024).toFixed(2)} KB`);
  process.exit(1);
}
