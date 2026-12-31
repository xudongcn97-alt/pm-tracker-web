import fs from 'node:fs';
import assert from 'node:assert/strict';
const shell=fs.readFileSync('src/shell/index.template.html','utf8');
const app=fs.readFileSync('src/app/index.html','utf8');
const guest=fs.readFileSync('src/guest/visitor.html','utf8');
const url='https://xudongcn97-alt.github.io/pm-tracker-web/test/fonts/zhixu-kai-text-v1530.woff2';
for(const html of [shell,guest]){
  const policy=html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  assert.equal(policy.match(/(?:^|; )font-src ([^;]+)/)[1],'data: '+url);
}
for(const html of [app,guest]){
  assert.ok(html.includes('src:url("./fonts/zhixu-kai-text-v1530.woff2") format("woff2")'));
  assert.match(html,/\.pn \.trow \.t\s*\{\s*font-family:"Zhixu Kai Text",[^;]+;\s*font-weight:400!important/);
  assert.match(html,/\.ov150ModuleGrid\{[^}]*font-style:normal;font-size:12px/);
}
// Menu styling is scoped to the mobile project list; the legacy glyph remains elsewhere.
const menuStyle=html=>html.match(/<style id="listMenuPolish150">([\s\S]*?)<\/style>/)[1];
assert.equal(menuStyle(app),menuStyle(guest));
for(const html of [app,guest]){
  assert.match(html,/<button[^>]*id="navToggle"[^>]*aria-label="菜单"[^>]*>[\s\S]*?class="pmMenuIcon150"/);
  assert.match(menuStyle(html),/body:has\(#viewSeg \[data-v="list"\]\.on\) \.main #navToggle/);
}
console.log('v150 font policy and scoped typography passed');
