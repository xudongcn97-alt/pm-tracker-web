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

// 1. 顶栏与侧栏精简校验
assert.ok(!html.includes('id="btnNew"'), '侧栏重复的 #btnNew 应已移除');
assert.ok(html.includes('id="btnNewTop"'), '顶栏唯一主按钮 #btnNewTop 应保留');
assert.ok(!html.includes('id="btnSign"'), '顶栏重复筛选按钮 #btnSign 应已移除');
assert.ok(!html.includes('id="btnFix"'), '顶栏重复筛选按钮 #btnFix 应已移除');
assert.ok(!html.includes('id="btnQuick"'), '顶栏冗余 #btnQuick 应已移除');
assert.ok(!html.includes('id="btnBackup"'), '顶栏独立 #btnBackup 应已并入云同步与备份');
assert.ok(html.includes('sfCompact146'), '侧栏底部应使用紧凑单行样式 sfCompact146');
assert.ok(/const APP_VER = 'v14[6-9]'/.test(js01), '编辑端 APP_VER 应 >= v146');
assert.ok(/const APP_VER = 'v14[6-9]'/.test(visitor), '访客端 APP_VER 应 >= v146');
assert.ok(visitor.includes('lgCompact146'), '访客端应同步紧凑台账样式 lgCompact146');

// 2. 同步与备份合并入口 & 快捷键
assert.ok(js05.includes('bkStandalone146') && js05.includes('bkFlowCsv146'), '云同步弹窗应包含合并后的高级导出入口');
assert.ok(js06.includes("String(e.key||'').toLowerCase() === 'k'"), '应支持 Ctrl/Cmd+K 快速聚焦搜索');

// 3. 就地滑出抽屉校验
assert.ok(js03.includes('function ensureDrawerSheet146()'), '应包含非列表视图就地抽屉创建函数');
assert.ok(js03.includes('function rc44MountSheet146('), '应包含就地抽屉挂载函数');
assert.ok(js03.includes('sheetToList146'), '就地抽屉应提供在列表中定位按钮');
assert.ok(css06.includes('.drawerSheet146'), '06-voucher-only.css 应包含就地抽屉样式');

// 4. 在 VM 中实测 buildDispatchText146 与 rc412TicketHTML
const dispatchMatch = js04.match(/function buildDispatchText146\(r\)\{[\s\S]*?\n\}/);
assert.ok(dispatchMatch, '未找到 buildDispatchText146');
const ctx = vm.createContext({
  rc412Groups: (r) => r._cfgs || []
});
vm.runInContext(dispatchMatch[0], ctx);

const dispatchOut = ctx.buildDispatchText146({
  proj: '深圳演示门店主屏',
  noLabel: 'P2026-08',
  city: '深圳',
  addr: '南山区科技园 A 座 1F',
  sup: '张工 13800138000',
  owner: '李师傅',
  meta: { sitePerson: '王店长 13900139000', planStart: '2026-12-26' },
  _cfgs: [{ heads: [{ archived: false, data: { name: '门头主屏', model: 'P2.5 室内', quantity: '12' } }] }]
});
assert.ok(dispatchOut.includes('项目：深圳演示门店主屏（P2026-08）'));
assert.ok(dispatchOut.includes('地址：深圳 南山区科技园 A 座 1F'));
assert.ok(dispatchOut.includes('现场联系人：王店长 13900139000'));
assert.ok(dispatchOut.includes('总包联系人：张工 13800138000'));
assert.ok(dispatchOut.includes('设备：门头主屏 P2.5 室内 ×12'));

// 空字段自动跳过
const dispatchMin = ctx.buildDispatchText146({ proj: '极简测试项目', meta: {} });
assert.equal(dispatchMin, '项目：极简测试项目');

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
  lgEdit: null
});
vm.runInContext(ticketMatch[0], tCtx);

const sparseHtml = tCtx.rc412TicketHTML({
  id: 'L1', date: '2026-12-23', kind: '正常出货', proj: '上海测试店',
  model: 'P2.5 模组', qty: '10块', waybill: '', returnWaybill: '', rc412Carrier: '', party: '', addr: '', note: ''
}, false, false);
assert.ok(sparseHtml.includes('lgCompact146'), '台账卡片应带有 lgCompact146');
assert.ok(sparseHtml.includes('singleCol146'), '物流和往来全空时应自动收缩为单列');
assert.ok(!sparseHtml.includes('快递单号') && !sparseHtml.includes('寄回单号') && !sparseHtml.includes('备注'), '空字段不应渲染占位行');

const richHtml = tCtx.rc412TicketHTML({
  id: 'L2', date: '2026-12-23', kind: '返修收货', proj: '上海测试店',
  model: '电源', qty: '2台', waybill: 'SF1234567890', returnWaybill: 'KY99887766', rc412Carrier: '顺丰', party: '华创', addr: '上海徐汇', note: '急件'
}, false, false);
assert.ok(richHtml.includes('data-copy146="SF1234567890"'), '非空快递单号应渲染一键复制按钮');
assert.ok(richHtml.includes('data-copy146="KY99887766"'), '非空寄回单号应渲染一键复制按钮');
assert.ok(richHtml.includes('急件'), '非空备注应正常显示');

console.log('PASS v146-ux-streamline (5/5)');
