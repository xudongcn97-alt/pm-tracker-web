#!/usr/bin/env node
/**
 * v149 回归测试：工作台恢复干净原貌、台账一键带入项目资料/配置、验收单上传结案轻提示、在途交付看板
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const ROOT = path.resolve(import.meta.dirname, '..');
const js01 = fs.readFileSync(path.join(ROOT, 'src/app/scripts/01-data-and-config.js'), 'utf8');
const js02 = fs.readFileSync(path.join(ROOT, 'src/app/scripts/02-store-and-filters.js'), 'utf8');
const js03 = fs.readFileSync(path.join(ROOT, 'src/app/scripts/03-render-and-ledger.js'), 'utf8');
const js04 = fs.readFileSync(path.join(ROOT, 'src/app/scripts/04-drawer-and-editor.js'), 'utf8');
const visitor = fs.readFileSync(path.join(ROOT, 'src/guest/visitor.html'), 'utf8');

// v150 replaced the visible board, mandatory bulk prefill, and earlier approval prompt.
// Assert the current workbench and safer opt-in ledger rules instead of restoring obsolete UI.
for(const src of [js02,visitor]){
 const wbFn = src.match(/function wbWorkbenchHTML\(\)\{[\s\S]*?\n\}/)?.[0] || '';
 assert.ok(wbFn.includes('liteWbMain') && wbFn.includes('computeRepairBalances149'));
 assert.ok(!wbFn.includes('wbFollowAndRepairHTML148'));
}
assert.match(js01,/const APP_VER = 'v150'/);
assert.match(visitor,/const APP_VER = 'v150'/);

for(const src of [js03,visitor]){
 const fn=src.match(/function rc419Draft\(p,kind,groups\)\{[\s\S]*?\n\}/);
 assert.ok(fn);
 const c=vm.createContext({lgKindGroup:k=>({'出货':'out','返修收货':'ret','维修出货':'fix','进货':'in'}[k]),liteRef:p=>p.k,l5Clone:x=>JSON.parse(JSON.stringify(x))});
 vm.runInContext(fn[0],c);
 const project={k:'test-project'};
 const v={id:'version-test',configId:'config-test',projectKey:project.k,ts:123,data:{name:'屏幕',model:'示例',quantity:'99'}};
 const groups=[{heads:[v]}];
 const item=c.rc419Draft(project,'出货',groups);
 assert.equal(item.name,'屏幕 · 示例');
 assert.equal(item.qty,'','实际出货数量不得由技术配置默认复制');
 assert.equal(item.rc412Ref.versionId,v.id);
 assert.notEqual(item.rc412Ref.snapshot,v.data);
 assert.equal(c.rc419Draft(null,'出货',groups),null);
 assert.equal(c.rc419Draft(project,'进货',groups),null);
 assert.equal(c.rc419Draft(project,'出货',[{heads:[{...v,projectKey:'other'}]}]),null);
 assert.equal(c.rc419Draft(project,'出货',[{heads:[v,{...v,id:'other-version'}]}]),null);
 assert.equal(c.rc419Draft(project,'出货',[{heads:[{...v,archived:true}]}]),null);
 assert.equal(c.rc419Draft(project,'出货',[...groups,...groups]),null);
}
assert.ok(js03.includes('liteSelectHTML(d)') && js03.includes('从当前项目配置引用（实际数量自行填写）'));
assert.ok(js03.includes("field('addr','收发地址'") && js03.includes("field('party','往来方'"));

// Uploading an acceptance image preserves the project stage; a real user may close it separately.
const upload=js04.match(/async function uploadToProject\(r, kind, files, zone, auto\)\{[\s\S]*?\n\}/);
assert.ok(upload);
const imgs=[];let saved=0,dirty=0;
const u=vm.createContext({checkFiles:f=>({ok:f,errs:[]}),idbAll:async()=>[],sigOf:f=>f.name,
 shrink:async()=>({data:'synthetic'}),idbAdd:async x=>{imgs.push(x);return 'photo-test'},
 reloadImgs:async()=>{},refresh:()=>{},setSaveState:()=>saved++,markSyncDirty:()=>dirty++,
 KIND_NAME:{sign:'验收单'},toast:()=>{},window:{}});
vm.runInContext(upload[0],u);
const project={k:'project-test',stage:'已安装待验收'};
await u.uploadToProject(project,'sign',[{name:'check.png',size:12}],{classList:{contains:()=>false,add:()=>{},remove:()=>{}}},false);
assert.equal(imgs.length,1);assert.equal(imgs[0].kind,'sign');assert.equal(imgs[0].pkey,project.k);
assert.equal(project.stage,'已安装待验收');assert.equal(saved,1);assert.equal(dirty,1);
console.log('PASS v150 workbench, explicit ledger references and acceptance safety (v149 successor)');
