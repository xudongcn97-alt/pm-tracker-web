import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';

const syncSrc = fs.readFileSync('src/app/scripts/05-export-and-sync.js', 'utf8');

// 1. Static regression assertions: v136 UI baseline preserved & #retry103 bug fixed
assert.ok(
  /retry\.disabled=busy;retry\.onclick=\(\)=>\{[^}]*return start103\(\);/.test(syncSrc),
  '#retry103 must invoke start103() instead of returning function reference'
);
assert.ok(syncSrc.includes('SYNC_META_DB144'), 'IndexedDB sync meta store must exist');
assert.ok(syncSrc.includes('isUnmodifiedSeed105'), 'Dynamic seed detection must exist');
assert.ok(syncSrc.includes('pc144BatchRow'), 'Batch conflict resolution UI must exist inside #syncModal');
assert.ok(!fs.existsSync('src/app/scripts/09-v140-mobile-polish.js'), 'v136 UI baseline must not add mobile bottom nav');

// 2. Extract and test pure reconciliation & human-readable formatter functions in Node VM
const startIdx = syncSrc.indexOf('let waiting103=false');
const endIdx = syncSrc.indexOf('function state103()');
assert.ok(startIdx > 0 && endIdx > startIdx, 'Locate v144 reconciliation block');

const snippet = `
function scCanon(v){if(Array.isArray(v))return v.map(scCanon);if(v&&typeof v==='object'){const o=Object.create(null);for(const k of Object.keys(v).sort())o[k]=scCanon(v[k]);return o;}return v;}
async function scHash(v){return crypto.createHash('sha256').update(JSON.stringify(scCanon(v))).digest('hex');}
function l5Obj(v){return !!v&&typeof v==='object'&&!Array.isArray(v);}
function l5Clone(v){return JSON.parse(JSON.stringify(v));}
function l5Validate(v){return v;}
function logSig(d,t){return String(d||'')+'|'+String(t||'').trim();}
function STORE_BASE(){return {logs:{},stage:{},meta:{},fields:{},repair:{},rename:{},brand:{},mark:{},ledger:{devices:{add:[],patch:{},del:{},pin:{},done:{},doneEvents:{}}},hideImgs:{},logDel:{},projects:[],seq:0,trash:[],purged:[],deleted:[],lite05Conflicts:[],rc412Configs:{}};}
` + syncSrc.slice(startIdx, endIdx);

let seedObj = null;
const ls = new Map();
const localStorageMock = {
  get length(){ return ls.size; },
  key(i){ return [...ls.keys()][i] ?? null; },
  getItem(k){ return ls.has(k) ? ls.get(k) : null; },
  setItem(k, v){ ls.set(k, String(v)); },
  removeItem(k){ ls.delete(k); }
};

const sandbox = {
  crypto,
  console,
  setTimeout: () => 0,
  clearTimeout: () => {},
  localStorage: localStorageMock,
  LS_KEY: 'pm_test_ls',
  SYNC_KEY: 'pm_test_ls__officeD1',
  scMode: 'cloud',
  syncBusy: false,
  scErr: '',
  scRemote: null,
  syncState: { auto: false, aligned: false, base: null, local: null },
  DATA: [{ k: '46314|万象城大屏', no: '46314', proj: '万象城大屏', aliasKeys: [] }],
  store: { projects: [], ledger: { devices: { add: [{ id: 'd1', kind: '正常出货', proj: '万象城大屏', model: 'P2.5' }], patch: {} } } },
  l5ReadSeed: () => seedObj,
  scImageHashes: async (imgs) => imgs.map((x) => String(x)),
  rc418Guard: () => {},
  rc414Protect: () => {},
  deltaImages: async () => [],
  sc22Check: async () => {},
  l5ImportImages: async () => {},
  reloadImgs: async () => {},
  saveStore: () => true,
  rebuild: () => {},
  render: () => {},
  scLocal: async () => ({ data: {}, ih: [], signature: 'sig', g: 1 }),
  scRemoteRead: async () => ({ data: null, token: 'tok' }),
  scPush: async () => {},
  quickOn: () => {},
  scStill: () => {},
  paintSyncDot: () => {},
  renderSync: () => {},
  scRun: async (fn) => fn(),
  uiConfirm: async () => true,
};
vm.createContext(sandbox);
vm.runInContext(snippet, sandbox);

// Test A: anchor105 recovers saved base by token even when BOTH devices changed images
sandbox.syncState.base = 'tok_base_1';
sandbox.syncState.local = 'old_sig_with_old_imgs';
const baseStore = Object.assign(sandbox.STORE_BASE(), { stage: { '46314|万象城大屏': '跟进施工' } });
localStorageMock.setItem('pm_test_ls__officeD1.anchor105', JSON.stringify({ token: 'tok_base_1', data: baseStore }));
const recoveredBase = await sandbox.anchor105(
  { data: baseStore, ih: ['new_local_img_hash'] },
  { token: 'tok_remote_2', data: { ts: 2000, store: baseStore, imgManifest: [{ f: 'pm_img_v102_' + 'a'.repeat(64) + '.json', n: 1 }] } }
);
assert.ok(recoveredBase, 'anchor105 must recover base store by token match even when both image lists changed');
assert.equal(recoveredBase.stage['46314|万象城大屏'], '跟进施工');

// Test B: Fresh browser (!syncState.local) uses normalized seed as 3-way base to avoid 15 false conflicts
sandbox.syncState.base = null;
sandbox.syncState.local = null;
localStorageMock.removeItem('pm_test_ls__officeD1.anchor105');
vm.runInContext('memAnchor105 = null;', sandbox);
seedObj = {
  ts: '2026-12-18T00:00:00Z',
  store: Object.assign(sandbox.STORE_BASE(), {
    stage: { p1: '跟进施工', p2: '跟进施工', p3: '跟进施工' },
    logs: { p1: [{ date: '2026-12-18', text: '初始建档', ts: 1 }] }
  }),
  images: []
};
const localEdited = Object.assign(sandbox.STORE_BASE(), {
  stage: { p1: '跟进施工', p2: '跟进施工', p3: '跟进施工' },
  logs: { p1: [{ date: '2026-12-18', text: '初始建档', ts: 1 }, { date: '2026-12-23', text: '本机新增跟进', ts: 9 }] }
});
const cloudAdvanced = Object.assign(sandbox.STORE_BASE(), {
  stage: { p1: '已安装待验收', p2: '已完成', p3: '维修' },
  logs: { p1: [{ date: '2026-12-18', text: '初始建档', ts: 1 }] }
});
const seedBase = await sandbox.anchor105(
  { data: localEdited, ih: [] },
  { token: 'tok_cloud', data: { ts: Date.parse('2026-12-23T01:00:00Z'), store: cloudAdvanced } }
);
assert.ok(seedBase, 'Fresh browser must recover normalized seed as 3-way base');
const merged = sandbox.reconcile105(seedBase, localEdited, cloudAdvanced, new Map());
assert.equal(merged.issues.length, 0, '3-way merge with seed base must produce 0 false conflicts');
assert.equal(merged.data.stage.p1, '已安装待验收');
assert.equal(merged.data.stage.p2, '已完成');
assert.equal(merged.data.logs.p1.length, 2, 'Local new log must be preserved alongside cloud stage updates');

// Test C: Human-readable path & smart log diff formatting
const title1 = sandbox.describeIssuePath144(['meta', '46314|万象城大屏', 'planEnd'], {});
assert.equal(title1, '项目「万象城大屏 (46314)」 · 排期与负责人 · 计划完成');
const title2 = sandbox.describeIssuePath144(['ledger', 'devices', 'patch', 'd1', 'waybill'], {});
assert.equal(title2, '设备往来「正常出货 · 万象城大屏 · P2.5」 · 物流单号');
const [lLog, rLog] = sandbox.formatIssuePair144(
  ['logs', '46314|万象城大屏'],
  [{ date: '2026-12-01', text: '共同记录' }, { date: '2026-12-23', text: '本机改写A' }],
  [{ date: '2026-12-01', text: '共同记录' }, { date: '2026-12-23', text: '云端改写B' }]
);
assert.match(lLog, /两端相同 1 条/);
assert.match(lLog, /本机独有\/修改 1 条[\s\S]*本机改写A/);
assert.match(rLog, /云端独有\/修改 1 条[\s\S]*云端改写B/);

console.log('通过：#retry103 修复、双端改图基线回读、跨域名新开页零假冲突合并、可读化差异标题与日志对比。');
