#!/usr/bin/env node
/**
 * v149 返修逐行余额与分批回件自动化回归测试（覆盖 R01–R12 及访客端只读一致性）
 * 全量使用合成脱敏数据，零网络请求，不触碰生产数据。
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const ROOT = path.resolve(import.meta.dirname, '..');
const js02 = fs.readFileSync(path.join(ROOT, 'src/app/scripts/02-store-and-filters.js'), 'utf8');
const js03 = fs.readFileSync(path.join(ROOT, 'src/app/scripts/03-render-and-ledger.js'), 'utf8');
const visitor = fs.readFileSync(path.join(ROOT, 'src/guest/visitor.html'), 'utf8');

const engM = js02.match(/\/\* ===== v149 返修单据逐行余额[\s\S]*?function unclosedRepairs148\(rows\)\{[\s\S]*?\n\}/);
assert.ok(engM, '未找到编辑端 v149 返修余额引擎');

const vEngM = visitor.match(/function parseQtyUnit149\(raw\)\{[\s\S]*?function unclosedRepairs148\(rows\)\{[\s\S]*?\}/);
assert.ok(vEngM, '未找到访客端 v149 返修余额引擎');

function makeCtx(code) {
  const ctx = vm.createContext({
    todayStr: () => '2026-12-23',
    daysBetween: (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000),
    lgKindGroup: (k) => k === '返修收货' || k === '返修' ? 'ret' : k === '维修出货' ? 'fix' : 'out'
  });
  vm.runInContext(code, ctx);
  return ctx;
}

const edit = makeCtx(engM[0]);
const guest = makeCtx(vEngM[0]);

// R01: 同店两笔返修独立核算，另笔维修出货绝不串单消警
{
  const rows = [
    {
      id: 'SYN-A', date: '2026-12-10', kind: '返修收货', proj: '合成门店-甲',
      rp149Dir: 'client_to_us',
      rc412Items: JSON.stringify([{ lineId: 'ln_a1', name: 'P2.5模组', qty: '6张' }]),
      rp149Events: JSON.stringify([{ eventId: 'ev_a1', lineId: 'ln_a1', type: 'qualified', qty: 1, unit: '张', occurredAt: '2026-12-11' }])
    },
    {
      id: 'SYN-B', date: '2026-12-10', kind: '返修收货', proj: '合成门店-甲',
      rp149Dir: 'client_to_us',
      rc412Items: JSON.stringify([{ lineId: 'ln_b1', name: 'P2.5模组', qty: '6张' }])
    },
    { id: 'SYN-SHIP', date: '2026-12-12', kind: '维修出货', proj: '合成门店-甲', model: 'P2.5模组', qty: '1张' }
  ];
  const res = edit.computeRepairBalances149(rows, '2026-12-23');
  assert.equal(res.openCount, 2, 'R01: 两笔返修应均保持未清');
  assert.equal(res.byId.get('SYN-A').lines[0].remainingQty, 5, 'R01: SYN-A 应尚缺 5 张');
  assert.equal(res.byId.get('SYN-B').lines[0].remainingQty, 6, 'R01: SYN-B 应独立保持尚缺 6 张');
  // 访客端同结果
  const gRes = guest.computeRepairBalances149(rows, '2026-12-23');
  assert.equal(gRes.byId.get('SYN-A').lines[0].remainingQty, 5);
  assert.equal(gRes.byId.get('SYN-B').lines[0].remainingQty, 6);
}

// R02: 仅填 returnWaybill 绝不消警
{
  const rows = [{
    id: 'SYN-R2', date: '2026-12-15', kind: '返修收货', proj: '合成门店-乙',
    rp149Dir: 'us_to_vendor', returnWaybill: 'SF00000001',
    rc412Items: JSON.stringify([{ lineId: 'ln_r2', name: '接收卡', qty: '6张' }]),
    rp149Events: JSON.stringify([{ eventId: 'ev_r2', lineId: 'ln_r2', type: 'qualified', qty: 5, unit: '张', waybill: 'SF00000001', occurredAt: '2026-12-18' }]),
    note: '已发5张，仍缺1张'
  }];
  const res = edit.computeRepairBalances149(rows, '2026-12-23');
  assert.equal(res.openCount, 1, 'R02: 填寄回单号但尚缺 1 张必须继续未清');
  assert.equal(res.byId.get('SYN-R2').lines[0].remainingQty, 1);
}

// R03: 否定句「无缺件」「不缺件」「已补齐缺件」不误报；矛盾描述进入待核对
{
  const rNeg = edit.computeRepairBalances149([
    { id: 'SYN-R3A', date: '2026-12-18', kind: '出货', proj: '合成门店-丙', model: '电源', qty: '2台', note: '已验收，无缺件' },
    { id: 'SYN-R3B', date: '2026-12-18', kind: '出货', proj: '合成门店-丙', model: '电源', qty: '2台', note: '不缺件，现场正常' },
    { id: 'SYN-R3C', date: '2026-12-18', kind: '出货', proj: '合成门店-丙', model: '电源', qty: '2台', note: '已补齐缺件' }
  ], '2026-12-23');
  assert.equal(rNeg.openCount, 0, 'R03: 否定句不应误报为缺件未清');

  const rContra = edit.computeRepairBalances149([
    { id: 'SYN-R3D', date: '2026-12-18', kind: '出货', proj: '合成门店-丙', model: '电源', qty: '2台', note: '原以为无缺件，复核后仍缺1台' }
  ], '2026-12-23');
  assert.equal(rContra.openCount, 1);
  assert.equal(rContra.byId.get('SYN-R3D').status, 'review', 'R03: 矛盾描述应进入 review 待核对');
}

// R04: 分批回件（6 张：先 5 张合格，再 1 张合格 -> 待确认结案，不自动关单）
{
  const row = {
    id: 'SYN-R4', date: '2026-12-10', kind: '返修收货', proj: '合成门店-丁',
    rp149Dir: 'us_to_vendor',
    rc412Items: JSON.stringify([{ lineId: 'ln_4', name: '模组', qty: '6张' }]),
    rp149Events: JSON.stringify([
      { eventId: 'ev_4_1', lineId: 'ln_4', type: 'qualified', qty: 5, unit: '张', occurredAt: '2026-12-14' }
    ])
  };
  let r = edit.computeRepairBalances149([row], '2026-12-23').byId.get('SYN-R4');
  assert.equal(r.lines[0].remainingQty, 1);
  assert.equal(r.status, 'open');

  row.rp149Events = JSON.stringify([
    { eventId: 'ev_4_1', lineId: 'ln_4', type: 'qualified', qty: 5, unit: '张', occurredAt: '2026-12-14' },
    { eventId: 'ev_4_2', lineId: 'ln_4', type: 'qualified', qty: 1, unit: '张', occurredAt: '2026-12-16' }
  ]);
  r = edit.computeRepairBalances149([row], '2026-12-23').byId.get('SYN-R4');
  assert.equal(r.lines[0].remainingQty, 0);
  assert.equal(r.status, 'pending_close', 'R04: 全部清零后应为 pending_close，等待用户手动确认结案');

  row._done = true;
  r = edit.computeRepairBalances149([row], '2026-12-23').byId.get('SYN-R4');
  assert.equal(r.status, 'closed', 'R04: 用户确认结案后应为 closed');
}

// R05: 在途与已签收待检不扣减余额
{
  const row = {
    id: 'SYN-R5', date: '2026-12-12', kind: '返修收货', proj: '合成门店-戊',
    rp149Dir: 'us_to_vendor',
    rc412Items: JSON.stringify([{ lineId: 'ln_5', name: '模组', qty: '6张' }]),
    rp149Events: JSON.stringify([
      { eventId: 'ev_5_1', lineId: 'ln_5', type: 'in_transit', qty: 4, unit: '张', waybill: 'SF111', occurredAt: '2026-12-15' },
      { eventId: 'ev_5_2', lineId: 'ln_5', type: 'received_pending', qty: 2, unit: '张', waybill: 'SF222', occurredAt: '2026-12-16' }
    ])
  };
  const r = edit.computeRepairBalances149([row], '2026-12-23').byId.get('SYN-R5');
  assert.equal(r.lines[0].remainingQty, 6, 'R05: 在途和待检绝不扣减余额');
  assert.equal(r.lines[0].inTransitQty, 4);
  assert.equal(r.lines[0].pendingCheckQty, 2);
  assert.equal(r.status, 'open');
}

// R06: 检测异常不扣减余额并标异常（4 合格 + 1 异常 -> 仍缺 2 且报异常）
{
  const row = {
    id: 'SYN-R6', date: '2026-12-12', kind: '返修收货', proj: '合成门店-己',
    rp149Dir: 'us_to_vendor',
    rc412Items: JSON.stringify([{ lineId: 'ln_6', name: '模组', qty: '6张' }]),
    rp149Events: JSON.stringify([
      { eventId: 'ev_6_1', lineId: 'ln_6', type: 'qualified', qty: 4, unit: '张', occurredAt: '2026-12-16' },
      { eventId: 'ev_6_2', lineId: 'ln_6', type: 'defective', qty: 1, unit: '张', occurredAt: '2026-12-16', note: '亮线需重修' }
    ])
  };
  const r = edit.computeRepairBalances149([row], '2026-12-23').byId.get('SYN-R6');
  assert.equal(r.lines[0].remainingQty, 2, 'R06: 异常件不扣减余额');
  assert.equal(r.lines[0].defectiveQty, 1);
  assert.equal(r.status, 'review');
  assert.ok(r.anomalies.some(a => a.includes('检测异常')));
}

// R07: 混单位隔离（箱/张不相加；单位不匹配进异常）
{
  const row = {
    id: 'SYN-R7', date: '2026-12-12', kind: '返修收货', proj: '合成门店-庚',
    rp149Dir: 'client_to_us',
    rc412Items: JSON.stringify([
      { lineId: 'ln_7a', name: '箱体', qty: '2箱' },
      { lineId: 'ln_7b', name: '接收卡', qty: '6张' }
    ]),
    rp149Events: JSON.stringify([
      { eventId: 'ev_7_1', lineId: 'ln_7a', type: 'qualified', qty: 1, unit: '箱', occurredAt: '2026-12-15' },
      { eventId: 'ev_7_2', lineId: 'ln_7b', type: 'qualified', qty: 2, unit: '箱', occurredAt: '2026-12-15' } // 单位不匹配！
    ])
  };
  const r = edit.computeRepairBalances149([row], '2026-12-23').byId.get('SYN-R7');
  assert.equal(r.lines[0].remainingQty, 1, 'R07: 箱体行独立扣减为 1 箱');
  assert.equal(r.lines[1].remainingQty, 6, 'R07: 接收卡行因单位不匹配不应被扣减');
  assert.ok(r.anomalies.some(a => a.includes('单位不匹配')), 'R07: 应提示单位不匹配异常');
  assert.ok(r.summaryText.includes('箱') && r.summaryText.includes('张'));
}

// R08: 同一 eventId 重复提交幂等去重
{
  const ev = { eventId: 'ev_idem_1', lineId: 'ln_8', type: 'qualified', qty: 3, unit: '张', occurredAt: '2026-12-15' };
  const row = {
    id: 'SYN-R8', date: '2026-12-12', kind: '返修收货', proj: '合成门店-辛',
    rp149Dir: 'us_to_vendor',
    rc412Items: JSON.stringify([{ lineId: 'ln_8', name: '模组', qty: '6张' }]),
    rp149Events: JSON.stringify([ev, ev, Object.assign({}, ev)])
  };
  const r = edit.computeRepairBalances149([row], '2026-12-23').byId.get('SYN-R8');
  assert.equal(r.lines[0].qualifiedQty, 3, 'R08: 重复 eventId 只能计一次');
  assert.equal(r.lines[0].remainingQty, 3);
}

// R09: 双端并发回件并集合并，超额冲抵严禁截断为 0，必须进入待核对
{
  const devA = JSON.stringify([{ eventId: 'ev_devA', lineId: 'ln_9', type: 'qualified', qty: 4, unit: '张', occurredAt: '2026-12-15' }]);
  const devB = JSON.stringify([{ eventId: 'ev_devB', lineId: 'ln_9', type: 'qualified', qty: 4, unit: '张', occurredAt: '2026-12-15' }]);
  const merged = edit.mergeRepairEvents149(devA, devB);
  const row = {
    id: 'SYN-R9', date: '2026-12-10', kind: '返修收货', proj: '合成门店-壬',
    rp149Dir: 'us_to_vendor',
    rc412Items: JSON.stringify([{ lineId: 'ln_9', name: '模组', qty: '6张' }]),
    rp149Events: merged
  };
  const r = edit.computeRepairBalances149([row], '2026-12-23').byId.get('SYN-R9');
  assert.equal(r.lines[0].qualifiedQty, 8, 'R09: 双端事件并集应保留全部 8 张');
  assert.equal(r.lines[0].remainingQty, -2, 'R09: 严禁截断负余额，应真实保留 -2');
  assert.equal(r.status, 'review');
  assert.ok(r.anomalies.some(a => a.includes('超额冲抵')));
}

// R10: 撤销（reversal 冲销事件）保留历史并立即恢复余额
{
  const row = {
    id: 'SYN-R10', date: '2026-12-10', kind: '返修收货', proj: '合成门店-癸',
    rp149Dir: 'client_to_us',
    rc412Items: JSON.stringify([{ lineId: 'ln_10', name: '模组', qty: '6张' }]),
    rp149Events: JSON.stringify([
      { eventId: 'ev_10_1', lineId: 'ln_10', type: 'qualified', qty: 5, unit: '张', occurredAt: '2026-12-15' },
      { eventId: 'ev_10_rev', type: 'reversal', reversesId: 'ev_10_1', occurredAt: '2026-12-16', note: '录错数量' }
    ])
  };
  const r = edit.computeRepairBalances149([row], '2026-12-23').byId.get('SYN-R10');
  assert.equal(r.lines[0].qualifiedQty, 0, 'R10: 撤销后合格数归 0');
  assert.equal(r.lines[0].remainingQty, 6, 'R10: 余额完整恢复为 6');
  assert.equal(r.lines[0].events.length, 1, 'R10: 原事件历史仍保留');
  assert.equal(r.lines[0].events[0].reversed, true, 'R10: 原事件标记为 reversed');
}

// R11: 历史数据兼容（无 lineId、无 rp149Dir、独立无项目关联、模糊数量）
{
  const rows = [
    { id: 'LEG-1', date: '2026-11-01', kind: '返修收货', party: '供应商X', model: '旧模组', qty: '3块' },
    { id: 'LEG-2', date: '2026-11-02', kind: '返修收货', party: '供应商Y', model: '电源', qty: '一批' }
  ];
  const res = edit.computeRepairBalances149(rows, '2026-12-23');
  assert.equal(res.openCount, 2);
  const leg1 = res.byId.get('LEG-1');
  assert.equal(leg1.lines[0].lineId, 'legacy:LEG-1:0');
  assert.equal(leg1.lines[0].remainingQty, 3);
  assert.equal(leg1.status, 'review', 'R11: 未指定方向的历史返修单应标为方向待核对');
  const leg2 = res.byId.get('LEG-2');
  assert.equal(leg2.lines[0].expectedQty, null);
  assert.ok(leg2.anomalies.some(a => a.includes('原送修数量未明确')));
}

// R12: 导出/恢复 JSON 往返及 l5Fields 合并保留 rp149Dir、rp149Events、lineId
{
  assert.ok(js03.includes("if(k==='rp149Events')"), 'R12: l5Fields 应支持 rp149Events 并集合并');
  assert.ok(js03.includes('v.rp149Events&&!q.rp149Events'), 'R12: rc414Protect 应保护 rp149Events 不被云端静默覆盖');
  const snapshot = {
    id: 'SYN-R12', kind: '返修收货', rp149Dir: 'us_to_vendor',
    rc412Items: JSON.stringify([{ lineId: 'ln_12', name: '发送卡', qty: '2张' }]),
    rp149Events: JSON.stringify([{ eventId: 'ev_12_1', lineId: 'ln_12', type: 'qualified', qty: 1, unit: '张' }])
  };
  const roundTrip = JSON.parse(JSON.stringify(snapshot));
  const r = edit.computeRepairBalances149([roundTrip], '2026-12-23').byId.get('SYN-R12');
  assert.equal(r.lines[0].lineId, 'ln_12');
  assert.equal(r.lines[0].remainingQty, 1);
  assert.equal(r.direction, 'us_to_vendor');
}

// 访客端严格只读检查（源码静态检查：visitor.html 不含记回件/撤销/确认结案写入按钮）
{
  assert.ok(visitor.includes('function rp149VisitorBalanceHTML'), '访客端应包含只读余额条');
  assert.ok(!visitor.includes('data-rp149-open'), '访客端严禁包含记回件按钮');
  assert.ok(!visitor.includes('data-rp149-undo'), '访客端严禁包含撤销按钮');
  assert.ok(!visitor.includes('data-rp149-save'), '访客端严禁包含保存回件按钮');
  assert.ok(!visitor.includes('data-rp149-confirm-close'), '访客端严禁包含确认结案按钮');
}

console.log('PASS v149-repair-balance (R01-R12 + visitor read-only parity)');
