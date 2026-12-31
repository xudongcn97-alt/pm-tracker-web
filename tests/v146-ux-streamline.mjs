#!/usr/bin/env node
/**
 * v146 回归测试：界面瘦身、就地滑出抽屉、高密度台账与一键复制
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const ROOT = path.resolve(import.meta.dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'src/app/index.html'), 'utf8');
const visitor = fs.readFileSync(path.join(ROOT, 'src/guest/visitor.html'), 'utf8');
const css06 = fs.readFileSync(path.join(ROOT, 'src/app/styles/06-voucher-only.css'), 'utf8');
const js01 = fs.readFileSync(path.join(ROOT, 'src/app/scripts/01-data-and-config.js'), 'utf8');
const js03 = fs.readFileSync(path.join(ROOT, 'src/app/scripts/03-render-and-ledger.js'), 'utf8');
const js04 = fs.readFileSync(path.join(ROOT, 'src/app/scripts/04-drawer-and-editor.js'), 'utf8');
const js05 = fs.readFileSync(path.join(ROOT, 'src/app/scripts/05-export-and-sync.js'), 'utf8');
const js06 = fs.readFileSync(path.join(ROOT, 'src/app/scripts/06-init-and-flow130.js'), 'utf8');

// v150 supersedes the v146 DOM shape. Verify current entry points and semantic behavior instead.
assert.match(html, /<button[^>]*id="btnNew"[^>]*hidden/);
assert.match(html, /#btnNew\{display:none!important\}/);
assert.ok(html.includes('id="btnNewTop"') && js06.includes("getElementById('btnNewTop').onclick = openNewModal"));
assert.ok(html.includes('id="btnQuick"') && js06.includes('return quickAdd()') && js05.includes('async function quickAdd()'));
assert.ok(html.includes('id="bkStandalone"') && html.includes('id="bkFlowCsv"') && js06.includes('exportStandalone') && js06.includes('flowRowsCSV'));
assert.match(js01,/const APP_VER = 'v150'/);
assert.match(visitor,/const APP_VER = 'v150'/);
assert.ok(visitor.includes('lgCompact146'));
assert.ok(js03.includes('function rc44Mount(r,focus)') && js03.includes('function rc43ToggleRow(idx)'));
assert.ok(js06.includes('function openVersionLog146()'));

// Current copy function has separate dispatch/shipping/full modes; do not force the old text template.
const dispatchMatch = js04.match(/function buildProjectShareText150\(r, mode\)\{[\s\S]*?\n\}/);
assert.ok(dispatchMatch);
const ctx = vm.createContext({
  ov150EquipSummary: r=>({text:r.equip||''}),
  ov150ExtractParts: ()=>({legacyText:''}),
  has136: v=>String(v??'').trim().length>0
});
vm.runInContext(dispatchMatch[0],ctx);
const sample={proj:'演示门店',city:'演示城市',brand:'示例品牌',addr:'示例路10号',sup:'示例联系人 13800138000',owner:'示例安装负责人',equip:'屏幕 12块',meta:{planStart:'2027-01-02'}};
const dispatch=ctx.buildProjectShareText150(sample,'dispatch');
assert.ok(dispatch.includes('演示门店') && dispatch.includes('地址：示例路10号') && dispatch.includes('总包：示例联系人 13800138000') && dispatch.includes('计划：进场 2027-01-02') && dispatch.includes('设备：屏幕 12块'));
const ship=ctx.buildProjectShareText150(sample,'shipping');
assert.ok(ship.includes('收货地址：示例路10号') && ship.includes('收货人：示例联系人 13800138000') && !ship.includes('安装负责人'));
const minimal=ctx.buildProjectShareText150({proj:'极简测试项目',meta:{}},'dispatch');
assert.equal(minimal,'【安装派工】极简测试项目');

// 5. 在 VM 中实测 rc412TicketHTML 空字段收缩与单号复制按钮
const ticketMatch = js03.match(/function rc412TicketHTML\(d,expanded,editing\)\{[\s\S]*?\n\}/);
assert.ok(ticketMatch, '未找到 rc412TicketHTML');
const tCtx = vm.createContext({
  esc: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
  liteLink: () => ({ state: 'unlinked', project: null }),
  rc414Items: (d) => [{ name: d.model || 'P2.5 模组', qty: d.qty || '10块' }],
  rc414ConfigRefsFor: () => null,
  liteHistory: () => [],
  rc420State: () => ({ label: '', follow: '' }),
  lgTag: (k) => `<span>${k}</span>`,
  rc412TicketName: (d) => d.proj || '测试项目',
  rc414TicketItemTraceHTML: () => '',
  lgVoucherList: () => [],
  lgVoucherSectionHTML: () => '',
  lgKindGroup: k=>k==='返修收货'?'ret':'out',
  lgEdit: null
});
vm.runInContext(ticketMatch[0], tCtx);

const sparseHtml = tCtx.rc412TicketHTML({
  id: 'L1', date: '2026-12-23', kind: '正常出货', proj: '上海测试店',
  model: 'P2.5 模组', qty: '10块', waybill: '', returnWaybill: '', rc412Carrier: '', party: '', addr: '', note: ''
}, false, false);
assert.ok(sparseHtml.includes('lgCompact146'), '台账卡片应带有 lgCompact146');
assert.ok(sparseHtml.includes('未填物流信息') && !sparseHtml.includes('data-copy146='), '空物流信息仅保留简洁提示，不生成虚假单号');
assert.ok(!sparseHtml.includes('快递单号') && !sparseHtml.includes('寄回单号') && !sparseHtml.includes('备注'), '空字段不应渲染占位行');

const richHtml = tCtx.rc412TicketHTML({
  id: 'L2', date: '2026-12-23', kind: '返修收货', proj: '上海测试店',
  model: '电源', qty: '2台', waybill: 'SF1234567890', returnWaybill: 'KY99887766', rc412Carrier: '顺丰', party: '华创', addr: '上海徐汇', note: '急件'
}, false, false);
assert.ok(richHtml.includes('data-copy146="SF1234567890"'), '非空快递单号应渲染一键复制按钮');
assert.ok(richHtml.includes('data-copy146="KY99887766"'), '非空寄回单号应渲染一键复制按钮');
assert.ok(richHtml.includes('急件'), '非空备注应正常显示');

console.log('PASS v150 current UX, copy, and ledger (v146 successor)');
