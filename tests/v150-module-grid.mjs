import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
const s=fs.readFileSync(new URL('../src/app/scripts/07-mobile-ocr-enhancements.js',import.meta.url),'utf8');
const get=(a,b)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)+1));
const c=vm.createContext({});vm.runInContext(get('function extractModuleGrid150(','// Adaptive contrast'),c);
const json=x=>JSON.parse(JSON.stringify(x));
assert.deepEqual(json(c.extractModuleGrid150('水平模组张数：3\n垂直模组数量 19')), {moduleH:'3',moduleV:'19'});
assert.deepEqual(json(c.extractModuleGrid150('模组水平：７\n模组垂直 １７')), {moduleH:'7',moduleV:'17'});
assert.deepEqual(json(c.extractModuleGrid150('横向单元板 8 张 纵向单元板 12 张')), {moduleH:'8',moduleV:'12'});
assert.deepEqual(json(c.extractModuleGrid150('水平模组尺寸 320 mm\n模组垂直 160mm\n模组 57 张')),{});
assert.deepEqual(json(c.extractModuleGrid150('水平模组 0\n垂直模组 -12')),{});
assert.deepEqual(json(c.extractModuleGrid150('水平模组 3\n水平模组 7\n垂直模组 19\n垂直模组 17')),{});
assert.deepEqual(json(c.applyModuleGrid150([{name:'a'},{name:'b'}],'水平模组 3\n垂直模组 19')),[{name:'a'},{name:'b'}]);
assert.equal(c.applyModuleGrid150([],'水平模组 3')[0].moduleH,'3');
assert.equal(c.extractParts150('水平模组 3\n垂直模组 19').mod,'57');
assert.equal(c.extractParts150('模组水平 3\n模组垂直 19\n模组 60 张').mod,'60');
assert.equal(c.extractParts150('横向模组 3 张').mod,'');
assert.match(get('async function recognize136(','// One local worker'),/rows\[j\]\.moduleH=String\(info\.hm\)/);
assert.match(get('async function recognize136(','// One local worker'),/rows\[j\]\.moduleV=String\(info\.vm\)/);
console.log('PASS explicit module axes, ambiguity, grid vs total, per-column binding, unknowns and single screen review');

for(const file of ['../src/app/index.html','../src/guest/visitor.html']){
 const html=fs.readFileSync(new URL(file,import.meta.url),'utf8');
 assert.match(html,/\.ov150ModuleGrid\{[^}]*font-family:Georgia,[^}]*font-style:normal;\s*font-size:12px/);
 assert.match(html,/\.ov150ModuleGrid\{[^}]*margin-inline-start:12px/);
 assert.match(html,/\.ov150ModuleGrid b\{[^}]*font-weight:600/);
}
