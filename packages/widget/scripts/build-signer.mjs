// Bundles signer/yeet-signer.js (the Privy embedded-wallet signer the trade card loads) to dist/yeet-signer.js.
// esbuild and @privy-io/js-sdk-core come from the lock-file pinned installs of the hosted connector (a private repo),
// named by YEET_CONNECTOR_DIR; the connector's vendoring script sets it. yeet-win itself takes no Privy dependency, so
// this script is not part of `npm run build`, `npm test` or `npm run verify`.
// Usage: node scripts/build-signer.mjs        prints "yeet-signer.js <bytes> B sha256 <12 hex>"
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const CONNECTOR = process.env.YEET_CONNECTOR_DIR;
if (!CONNECTOR) {
  console.error('build-signer: set YEET_CONNECTOR_DIR to a server checkout with esbuild and @privy-io/js-sdk-core installed');
  process.exit(1);
}
const {build} = createRequire(`${CONNECTOR}/login/package.json`)('esbuild');
const here = (f) => fileURLToPath(new URL(f, import.meta.url));
mkdirSync(here('../dist/'), {recursive: true});
await build({
  entryPoints: [here('../signer/yeet-signer.js')], outfile: here('../dist/yeet-signer.js'), bundle: true, format: 'iife', target: 'es2022', minify: true,
  nodePaths: [`${CONNECTOR}/login/node_modules`, `${CONNECTOR}/node_modules`], define: {'process.env.NODE_ENV': '"production"'}, logLevel: 'warning',
});
const out = readFileSync(here('../dist/yeet-signer.js'));
console.log(`yeet-signer.js ${out.length} B sha256 ${createHash('sha256').update(out).digest('hex').slice(0, 12)}`);
