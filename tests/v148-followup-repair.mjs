#!/usr/bin/env node
/**
 * v148 回归测试：约定跟进引擎、等通知静音停滞误报、售后返修未闭环自动消警、版本更新说明弹窗
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const ROOT = path.resolve(import.meta.dirname, '..');
const js01 = fs.readFileSync(path.join(ROOT, 'src/app/scripts/01-data-and-config.js'), 'utf8');
const js02 = fs.readFileSync(path.join(ROOT, 'src/app/scripts/02-store-and-filters.js'), 'utf8');
const js04 = fs.readFileSync(path.join(ROOT, 'src/app/scripts/04-drawer-and-editor.js'), 'utf8');
const js06 = fs.readFileSync(path.join(ROOT, 'src/app/scripts/06-init-and-flow130.js'), 'utf8');
const visitor = fs.readFileSync(path.join(ROOT, 'src/guest/visitor.html'), 'utf8');

// v150 uses the current version panel. Retain risk and repair semantics on both roles.
assert.match(js01,/const APP_VER = 'v150'/);
assert.match(visitor,/const APP_VER = 'v150'/);
assert.ok(js06.includes('function openVersionLog146()'));
for(const src of [js02,visitor]){
  const rules=src.match(/const RISK = \{[\s\S]*?function riskLevel\(r\)\{[\s\S]*?\n\}/);
  const filter=src.match(/function filtered\(\)\{[\s\S]*?\n\}/);
  assert.ok(rules&&filter);
  const DATA=[
    {id:'below',stage:'跟进施工',silent:44},
    {id:'boundary',stage:'跟进施工',silent:45},
    {id:'pause',stage:'跟进施工',silent:60,meta:{followPause:true}},
    {id:'sleep',stage:'跟进施工',silent:200},
    {id:'sleep-pause',stage:'跟进施工',silent:200,meta:{followPause:true}},
    {id:'repair',stage:'维修',silent:5,meta:{followPause:true}},
    {id:'accept',stage:'已安装待验收',silent:200,meta:{followPause:true}},
    {id:'closed',stage:'已完成',silent:1000},
    {id:'unknown',stage:'跟进施工',silent:null},
  ];
  const ui={stages:new Set(),warnOnly:true};
  const c=vm.createContext({DATA,ui,imgList:()=>[],projectMarkCompare:()=>0,sortBy:()=>0});
  vm.runInContext(rules[0]+filter[0],c);
  assert.deepEqual(DATA.map(r=>c.riskLevel(r)),['','p1','','p3','','p0','p2','','']);
  assert.deepEqual(DATA.filter(r=>c.isStall(r)).map(r=>r.id),['boundary','sleep']);
  assert.deepEqual(Array.from(c.filtered(),r=>r.id),['boundary','sleep']);
  assert.equal(c.isSleep(DATA[4]),false);
  assert.equal(c.isFixOver(DATA[5]),true);
  assert.equal(c.missingSign(DATA[6]),true);
  assert.match(src,/const warn = DATA\.filter\(isStall\)\.length/);
  assert.match(src,/const stall = DATA\.filter\(isStall\)\.length/);
  const acts=src.match(/function wbActsHTML\(\)\{[\s\S]*?\n\}/);assert.ok(acts);
  c.esc=String;vm.runInContext(acts[0],c);const actHTML=c.wbActsHTML();
  assert.ok(actHTML.includes('缺单或停滞 ≥45 天') && actHTML.includes('全部跟进施工 · 超线＝停滞 ≥45 天'));
}
// 3. 在 VM 中测试 unclosedRepairs148（v149 已修复：填寄回单号与同店其他维修出货不再静默误消警）
const engM = js02.match(/\/\* ===== v149 返修单据逐行余额[\s\S]*?function unclosedRepairs148\(rows\)\{[\s\S]*?\n\}/);
assert.ok(engM, '未找到 v149 返修余额引擎与 unclosedRepairs148');
const repCtx = vm.createContext({
  todayStr: () => '2026-12-23',
  daysBetween: (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000),
  lgKindGroup: (k) => k === '返修收货' ? 'ret' : k === '维修出货' ? 'fix' : 'out'
});
vm.runInContext(engM[0], repCtx);
const sampleRows = [
  { id: 'R1', date: '2026-12-18', kind: '返修收货', proj: '项目A', model: '电源', qty: '2台', _done: false, returnWaybill: '' },
  { id: 'R2', date: '2026-12-19', kind: '返修收货', proj: '项目B', model: '模组', qty: '1块', _done: false, returnWaybill: 'SF99999999' },
  { id: 'R3', date: '2026-12-15', kind: '返修收货', proj: '项目C', model: '接收卡', qty: '1张', _done: false, returnWaybill: '' },
  { id: 'R4', date: '2026-12-20', kind: '维修出货', proj: '项目C', model: '接收卡', qty: '1张', _done: false },
  { id: 'R5', date: '2026-12-21', kind: '正常出货', proj: '项目D', model: '排线', qty: '5根', note: '现场缺件待补发', _done: false }
];
const unclosed = repCtx.unclosedRepairs148(sampleRows);
assert.deepEqual(Array.from(unclosed, x => x.d.id), ['R3', 'R1', 'R2', 'R5'], 'v149 修复后 R2(仅填寄回单号)和R3(仅同项目维修出货)不应静默消警');
assert.equal(unclosed.find(x => x.d.id === 'R1').days, 5);
assert.equal(unclosed.find(x => x.d.id === 'R5').hasLack, true);

// The v148 follow-bar was superseded by the v150 compact overview.
 // Preserve existing followPause data and avoid reintroducing the retired UI.
console.log('PASS v150 risk consistency and repair safeguards (v148 successor)');
