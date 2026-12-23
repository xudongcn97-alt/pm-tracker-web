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

// 1. 版本号与内置更新摘要
assert.ok(/const APP_VER = 'v14[89]'/.test(js01), '编辑端 APP_VER 应 >= v148');
assert.ok(js01.includes('APP_CHANGELOG_148') && js01.includes('NEXT_VERSION_PLAN_148'), '应内置版本更新清单与下版方向');
assert.ok(js06.includes('function openChangelogModal148()'), '应包含版本更新弹窗函数');
assert.ok(/const APP_VER = 'v14[89]'/.test(visitor), '访客端应同步 >= v148');

// 2. 在 VM 中测试 riskLevel 尊重 followPause（等通知静音停滞，但不静音超期维修）
const riskM = js02.match(/function riskLevel\(r\)\{[\s\S]*?\n\}/);
assert.ok(riskM, '未找到 riskLevel');
const rCtx = vm.createContext({
  isFixOver: (r) => r.stage === '维修' && r.silent > 2,
  isSleep: (r) => r.stage !== '已完成' && r.silent > 180,
  isStall: (r) => r.stage !== '已完成' && r.silent >= 45,
  missingSign: (r) => r.stage === '已安装待验收' && !r.hasSign
});
vm.runInContext(riskM[0], rCtx);
assert.equal(rCtx.riskLevel({ stage: '跟进施工', silent: 60, meta: {} }), 'p1', '普通停滞项目应报警 p1');
assert.equal(rCtx.riskLevel({ stage: '跟进施工', silent: 60, meta: { followPause: true } }), '', '设为等通知的停滞项目应静音');
assert.equal(rCtx.riskLevel({ stage: '跟进施工', silent: 200, meta: { followPause: true } }), '', '设为等通知的沉睡项目应静音');
assert.equal(rCtx.riskLevel({ stage: '维修', silent: 5, meta: { followPause: true } }), 'p0', '超期维修仍应强制报警 p0');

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

// 4. 在 VM 中测试 followBarHTML148 渲染
const fbM = js04.match(/function followBarHTML148\(r\)\{[\s\S]*?\n\}/);
assert.ok(fbM, '未找到 followBarHTML148');
const fbCtx = vm.createContext({ esc: (s) => String(s ?? '') });
vm.runInContext(fbM[0], fbCtx);
const html1 = fbCtx.followBarHTML148({ meta: { followDate: '2026-12-26' } });
assert.ok(html1.includes('下次跟进 2026-12-26') && html1.includes('data-fb148="tmr"') && html1.includes('data-fb148="pause"'));
const html2 = fbCtx.followBarHTML148({ meta: { followPause: true } });
assert.ok(html2.includes('等通知（已静音停滞）'));

console.log('PASS v148-followup-repair (4/4)');
