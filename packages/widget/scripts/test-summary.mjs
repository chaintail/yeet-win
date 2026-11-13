// Builds the cards, runs every widget test, prints one line: "PASS|FAIL widget tests <pass>/<total> (<fail> failed)"
// and, on failure, the names of the failing tests. Usage: node scripts/test-summary.mjs
import {spawnSync} from 'node:child_process';
import {readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const dir = fileURLToPath(new URL('../', import.meta.url));
const b = spawnSync(process.execPath, ['build.mjs'], {cwd: dir, encoding: 'utf8'});
if (b.status !== 0) { console.log(`FAIL widget build: ${(b.stderr || b.stdout).split('\n').find((l) => /Error/.test(l)) ?? 'exit ' + b.status}`); process.exit(1); }
const files = readdirSync(new URL('../test/', import.meta.url)).filter((f) => f.endsWith('.test.mjs')).map((f) => `test/${f}`);
const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...files], {cwd: dir, encoding: 'utf8', maxBuffer: 64 << 20});
const n = (k) => Number((new RegExp(`^# ${k} (\\d+)`, 'm').exec(r.stdout) ?? [])[1] ?? NaN);
const pass = n('pass'), fail = n('fail'), total = n('tests');
const failed = [...r.stdout.matchAll(/^\s*not ok \d+ - (.+)$/gm)].map((m) => m[1]).filter((t) => !/^test\//.test(t));
const ok = r.status === 0 && fail === 0;
console.log(`${ok ? 'PASS' : 'FAIL'} widget tests ${pass}/${total} (${fail} failed)${failed.length ? ': ' + failed.slice(0, 5).join(' | ') : ''}`);
process.exit(ok ? 0 : 1);
