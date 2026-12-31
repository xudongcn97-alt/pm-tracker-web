import fs from 'node:fs';
import assert from 'node:assert/strict';
import {embedWenKai} from '../scripts/build.mjs';
const shell=fs.readFileSync('src/shell/index.template.html','utf8');
const app=fs.readFileSync('src/app/index.html','utf8');
const guest=fs.readFileSync('src/guest/visitor.html','utf8');
const marker='data:font/woff2;base64,__WENKAI_FONT_B64__';
const font=fs.readFileSync('test/fonts/zhixu-kai-text-v1530.woff2');
for(const html of [shell,guest]){
  const policy=html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  assert.equal(policy.match(/(?:^|; )font-src ([^;]+)/)[1],'data:');
}
for(const html of [app,guest]){
  assert.ok(html.includes('src:url("'+marker+'") format("woff2")'));
  const built=embedWenKai(html);
  assert.equal(built.includes('__WENKAI_FONT_B64__'),false);
  assert.deepEqual(Buffer.from(built.match(/data:font\/woff2;base64,([A-Za-z0-9+/=]+)"/)[1],'base64'),font);
  assert.match(html,/\.pn \.trow \.t\s*\{\s*font-family:"Zhixu Kai Text",[^;]+;\s*font-weight:400!important/);
  assert.match(html,/\.ov150ModuleGrid\{[^}]*font-style:normal;font-size:12px/);
}
console.log('v150 offline font policy and scoped typography passed');
