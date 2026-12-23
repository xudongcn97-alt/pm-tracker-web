import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';

const syncSrc = fs.readFileSync('src/app/scripts/05-export-and-sync.js', 'utf8');
const ledgerSrc = fs.readFileSync('src/app/scripts/03-render-and-ledger.js', 'utf8');

// 1. Static assertions: fast path, concurrent meta, and ledger voucher removed136 registration
assert.ok(syncSrc.includes('async function metaBatches145'), 'metaBatches145 must exist');
assert.ok(syncSrc.includes('async function verifyRemotePartsFast145'), 'verifyRemotePartsFast145 must exist');
assert.ok(ledgerSrc.includes('removed136.set(key136'), 'lgDeleteVoucher must register removed136');

// 2. Unit test metaBatches145 concurrency & verifyRemotePartsFast145 behavior
const startIdx = syncSrc.indexOf('let proof102=null;');
const endIdx = syncSrc.indexOf('var wake104=false;');
assert.ok(startIdx > 0 && endIdx > startIdx, 'Locate v145 fast image verification block');

const snippet = `
function scCanon(v){if(Array.isArray(v))return v.map(scCanon);if(v&&typeof v==='object'){const o=Object.create(null);for(const k of Object.keys(v).sort())o[k]=scCanon(v[k]);return o;}return v;}
async function scHash(v){return crypto.createHash('sha256').update(JSON.stringify(scCanon(v))).digest('hex');}
` + syncSrc.slice(startIdx, endIdx);

let active = 0, maxConcurrent = 0, metaCalls = 0;
const sandbox = {
  crypto,
  console,
  scMode: 'cloud',
  syncState: { base: 'tok_1' },
  removed136: new Map(),
  progress105: () => {},
  cloudInit: async () => ({}),
  window: {
    pmOffice: {
      api: {
        async meta(names) {
          metaCalls++;
          active++;
          maxConcurrent = Math.max(maxConcurrent, active);
          await new Promise((r) => setTimeout(r, 10));
          active--;
          return names.map((name) => ({ name, count: 1, ts: 123456 }));
        },
      },
    },
  },
};
vm.createContext(sandbox);
vm.runInContext(snippet, sandbox);

// Test A: metaBatches145 runs batches concurrently and preserves order
const names = Array.from({ length: 185 }, (_, i) => 'pm_img_v102_' + String(i).padStart(64, '0') + '.json');
const rows = await sandbox.metaBatches145(names, (g) => sandbox.window.pmOffice.api.meta(g));
assert.equal(rows.length, 185);
assert.equal(metaCalls, 4, '185 items at batchSize=60 should take 4 meta calls');
assert.ok(maxConcurrent >= 2, `metaBatches145 must run concurrently (got ${maxConcurrent})`);

// Test B: verifyRemotePartsFast145 accepts explicit delete in removed136 and rejects unknown delete
const h1 = 'a'.repeat(64), h2 = 'b'.repeat(64);
const rc47ImageHash = await sandbox.scHash([h1, h2]);
const remote = {
  token: 'tok_1',
  data: {
    counts: { images: 2 },
    rc47ImageHash,
    imgManifest: [
      { f: 'pm_img_v102_' + h1 + '.json', n: 1 },
      { f: 'pm_img_v102_' + h2 + '.json', n: 1 },
    ],
  },
};
// Unknown deletion (h2 missing, NOT in removed136) -> must return null so guard136 runs!
const blocked = await sandbox.verifyRemotePartsFast145(remote, { ih: [h1] });
assert.equal(blocked, null, 'Unknown missing image must fall back to full guard136 check');

// Explicit deletion (h2 in removed136) -> fast path returns verified parts & stamps!
sandbox.removed136.set(JSON.stringify(['tok_1', h2]), 1);
metaCalls = 0;
const fast1 = await sandbox.verifyRemotePartsFast145(remote, { ih: [h1] });
assert.ok(fast1 && fast1.parts.length === 2 && fast1.stampMap.size === 2, 'Explicit delete passes fast path');
assert.equal(metaCalls, 1, 'First uncached pass performs 1 meta call');

// Second call within 45s with same token -> 0 meta calls!
metaCalls = 0;
const fast2 = await sandbox.verifyRemotePartsFast145(remote, { ih: [h1] });
assert.ok(fast2 && fast2.parts.length === 2, 'Cached fast path succeeds');
assert.equal(metaCalls, 0, 'Within 45s proof window performs 0 meta calls');

console.log('通过：并发 metaBatches145、已知删图快通道免重下原图、未知删图严格回退 guard136、台账删图登记 removed136。');
