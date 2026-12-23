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

// 1. 版本与工作台恢复检查
assert.ok(js01.includes("const APP_VER = 'v149'"), '编辑端 APP_VER 应为 v149');
assert.ok(visitor.includes("const APP_VER = 'v149'"), '访客端 APP_VER 应为 v149');
const wbFn = js02.match(/function wbWorkbenchHTML\(\)\{[\s\S]*?\n\}/)?.[0] || '';
assert.ok(!wbFn.includes('wbFollowAndRepairHTML148'), '编辑端工作台应已移除 v148 双栏卡片');
const visWbFn = visitor.match(/function wbWorkbenchHTML\(\)\{[\s\S]*?\n\}/)?.[0] || '';
assert.ok(!visWbFn.includes('wbFollowAndRepairHTML148'), '访客端工作台应已移除 v148 双栏卡片');

// 2. 在 VM 中测试 projectPrefill149
const pfM = js03.match(/function projectPrefill149\(p\)\{[\s\S]*?\n\}/);
assert.ok(pfM, '未找到 projectPrefill149');
const ctx = vm.createContext({});
vm.runInContext(pfM[0], ctx);
const res1 = ctx.projectPrefill149({ city: '深圳', addr: '南山科技园 A 座', sup: '张工 13800138000', meta: { sitePerson: '王店长 13900139000' } });
assert.equal(res1.addr, '深圳 南山科技园 A 座');
assert.equal(res1.party, '王店长 13900139000', '优先带入现场联系人');
const res2 = ctx.projectPrefill149({ city: '', addr: '上海徐汇', sup: '李工 13700137000', meta: {} });
assert.equal(res2.addr, '上海徐汇');
assert.equal(res2.party, '李工 13700137000', '无现场联系人时回退总包联系人');

// 3. 验收单上传一键结案轻提示
assert.ok(js04.includes("kind==='sign' && n>0 && !isClosed(latestR)") && js04.includes("label:'标记已完成'"), '上传验收单应提示一键标记已完成');

// 4. 在途交付看板近 7 天折叠开关（编辑端 + 访客端）
assert.ok(js03.includes('boardDoneToggle149') && js03.includes('展开其余 '), '编辑端看板应支持近 7 天已完成折叠与切换');
assert.ok(visitor.includes('boardDoneToggle149') && visitor.includes('展开其余 '), '访客端看板应同步近 7 天已完成折叠与切换');

// 5. 台账一键带入配置与项目资料按钮
assert.ok(js03.includes('fillProjectMeta149') && js03.includes('fillAllCfg149'), '台账表单应提供一键带入地址/联系人与一键带入全部配置按钮');

console.log('PASS v149-linkage-board (5/5)');
