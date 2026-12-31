// Offline: load the production functions, substitute only DOM/IO, OCR engine and image decoding.
import {readFileSync as read} from 'node:fs'; import vm from 'node:vm'; import assert from 'node:assert/strict';
const src=n=>read(new URL('../'+n,import.meta.url),'utf8'), dir='src/app/scripts/';
const editor=src(dir+'01-data-and-config.js'),gallery=src(dir+'04-drawer-and-editor.js'),ocr=src(dir+'07-mobile-ocr-enhancements.js'),guest=src('src/guest/visitor.html');
const get=(s,a,b)=>{let i=s.indexOf(a),e=s.indexOf(b,i+1);assert.ok(i>=0&&e>i,a+'…'+b);return s.slice(i,e)};
const asJSON=x=>JSON.parse(JSON.stringify(x));const clone=x=>structuredClone(x);
class El{
 constructor(){this.nodes=new Map;this.listeners={};this.dataset={};this.isConnected=true;this.classList={toggle(){}}}
 querySelector(s){if(!this.nodes.has(s))this.nodes.set(s,new El);return this.nodes.get(s)}
 querySelectorAll(){return []}addEventListener(k,fn){this.listeners[k]=fn}after(){}scrollIntoView(){}remove(){}
}
const document={createElement:()=>new El,getElementById:()=>new El,querySelector:()=>null,activeElement:null};
const p={k:'P'}, c={document,window:{},console,URL,setTimeout:(fn,ms)=>0,clearTimeout:()=>{},ids:0, setImmediate,
  store:{rc412Configs:{},fields:{P:{spare:'项目原字段'}}},currentKey:'P',liteByRef:k=>k==='P'?p:null,
  esc:s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;'),
  scCanon:x=>x,l5Clone:x=>JSON.parse(JSON.stringify(x)),pending:{equip:[]},fixtures:new Map};
vm.createContext(c);
vm.runInContext('function l5Obj(x){return !!x&&typeof x==="object"&&!Array.isArray(x)};'+get(editor,'const RC412_FIELDS=','function rc412Merge(')+get(editor,'function rc415ConfigDigest(','function rc415ConfigManifest(')+get(editor,'function rc412Groups(','function rc412Id(')+get(editor,'function rc412AppendTo149(','function rc412PanelHTML(')+
'function rc412Id(prefix){return prefix+(++ids).toString(16).padStart(32,"0")} var canSave=true;function saveStore(){return canSave} var queue=Promise.resolve(),idle; async function start(){return {}} function stop(){}; async function resolve122(x){return x}; async function recognize136(w,s){if(!fixtures.has(s))throw Error("fixture");return l5Clone(fixtures.get(s))}'+
get(ocr,'function formatParts150(','// Adaptive contrast')+get(ocr,' function createSheet(existing=null){',' function readChat141(')+get(gallery,'function screenList137(','function equipmentGallery137(')+get(gallery,'function ov150ImageGroups(','function ov150EquipSummary('),c);
const sheetFor=k=>vm.runInContext(k?'createSheet({key:"P"})':'createSheet()',c);
const settle=()=>vm.runInContext('queue',c);
const row=(n,q)=>({name:n,w:'600',h:'337.5',unit:'mm',qty:q}), fixture=(screens,parts)=>({text:'synthetic',rows:screens,parts150:parts});
c.fixtures.set('imgA',fixture([{...row('主屏','2'),moduleH:'3',moduleV:'19'},{...row('副屏','1'),moduleH:'7',moduleV:'17'}],{rxCard:'5',psu:'2',spareMod:'0'}));
c.fixtures.set('imgB',fixture([row('主屏','1')],{rxCard:'9',spareMod:'3'}));
c.fixtures.set('imgC',fixture([],{mod:'12'}));c.fixtures.set('imgBad',fixture([row('缺数','')],{psu:'4'}));
const img=(k,id)=>({src:k,data:k,name:k+'.png',picture137:id});
const files=['imgA','imgB','imgC'].map((k,i)=>img(k,i+1)),sheet=sheetFor('P');
sheet.sync(files);await settle();assert.equal(sheet.count(),3);
const preview=sheet.host.querySelector('#items137').innerHTML;
assert.equal((preview.match(/<fieldset/g)||[]).length,3);assert.ok(preview.indexOf('图一')<preview.indexOf('副屏')&&preview.indexOf('副屏')<preview.indexOf('图二'));
assert.ok(preview.includes('data-j149="2" data-p150="rxCard" value="9"'));
const edit=(sh,group,key,value)=>sh.host.listeners.input({target:{dataset:{p150:key,j149:String(group)},value}});
sheet.host.listeners.input({target:{dataset:{k:'moduleV'},value:'20',closest:()=>({dataset:{i:'0'}})}});
edit(sheet,2,'rxCard','8');edit(sheet,3,'mod','err');
const saved=sheet.build('P');assert.equal(Object.keys(saved).length,3);
const vv=Object.values(saved);assert.deepEqual(asJSON(vv.map(v=>v.imageGroup149.screens.map(x=>x.quantity))),[['2','1'],['1'],[]]);
assert.equal(vv[0].imageGroup149.screens[0].moduleH,'3');assert.equal(vv[0].imageGroup149.screens[0].moduleV,'20');assert.equal(vv[0].imageGroup149.screens[1].moduleV,'17');assert.ok(!('moduleH' in vv[1].imageGroup149.screens[0]));
assert.ok(preview.includes('data-k="moduleH" value="3"'));
assert.equal(vv[0].imageGroup149.parts.rxCard,'5');assert.equal(vv[1].imageGroup149.parts.rxCard,'8');assert.equal(vv[0].imageGroup149.parts.spareMod,'0');assert.equal(vv[2].imageGroup149.parts.mod,'12');
assert.ok(vv.every(v=>v.data.quantity===''&&v.data.name!=='配件清单'));assert.equal(Object.keys(c.store.rc412Configs).length,0);
console.log('PASS same-image grouping, cross-image isolation, per-source editing, duplicate dimension independence, zero and parts-only; build is staged');
sheet.sync([files[1]]);await settle();assert.deepEqual(Object.values(sheet.build('P')).map(v=>v.imageGroup149.file),['imgB.png']);
const fresh=sheetFor(null);fresh.reset(true);fresh.sync(files);await settle();assert.equal(Object.keys(fresh.build('P')).length,3);
const blocked=sheetFor('P');blocked.sync([files[0],img('imgBad',4)]);await settle();assert.throws(()=>blocked.build('P'),/补全/);
const repeated=sheetFor('P');repeated.sync([files[0],{...files[0],picture137:4}]);await settle();assert.equal(repeated.count(),1);
c.store.rc412Configs=saved;const again=sheetFor('P');again.sync(files);await settle();assert.equal(again.count(),0);
console.log('PASS draft removal, new-project build, failed batch no partial map, same-image reimport');
const base=c.store.rc412Configs;const h=c.screenList137(p);assert.equal((h.match(/class="ov150SpecGroup"/g)||[]).length,3);assert.ok(h.includes('接收卡</span><b>8</b><span>张')&&h.includes('备用模组</span><b>0</b><span>张'));
const summary=c.rc412Summary(p);assert.equal(summary.length,3);assert.ok(summary[1].includes('接收卡 8 张'));assert.equal(c.ov150ExtractParts(p).legacyText,'');assert.ok(c.ov150ExtractParts(p).text.includes('接收卡 8 张'));assert.equal(c.ov150ExtractParts(p).pills.length,3);assert.ok(vv[0].data.note.includes('接收卡 5 张'));
const gs=vm.runInNewContext(get(guest,'function rc149ImageLines(','function rc149CheckImage(')+get(guest,'function rc149FigureLabel(','function rc412Summary(')+get(guest,'function ov150ImageGroups(','function ov150ExtractParts(')+get(guest,'function screenList137(','function equipmentGallery137(')+';screenList137',{rc412Groups:c.rc412Groups,esc:c.esc});assert.equal(gs(p),h);assert.ok(!h.includes('模组排列'));assert.match(h,/mm<small class="ov150ModuleGrid"><b title="模组水平×垂直">3×20<\/b><\/small><\/strong><b class="ov150SpecQty">/);assert.ok(h.includes('<b title="模组水平×垂直">3×20</b>')&&h.includes('<b title="模组水平×垂直">7×17</b>'));
const group=clone(vv[0].imageGroup149);group.parts.psu='7';group.screens[0].quantity='3';const updated=c.rc412Append(p,{...vv[0].data,name:'变更名称'},vv[0],false,group);
assert.equal(vv[0].imageGroup149.parts.psu,'2');assert.equal(updated.imageGroup149.parts.psu,'7');assert.ok(updated.data.note.includes('电源 7 个'));assert.ok(!updated.data.note.includes('电源 2 个'));assert.equal(updated.imageGroup149.stamp,vv[0].imageGroup149.stamp);
let archived=c.rc412Append(p,updated.data,updated,true);assert.ok(!c.screenList137(p).includes('变更名称'));let restored=c.rc412Append(p,archived.data,archived,false);assert.equal(restored.imageGroup149.screens[0].quantity,'3');
const invalidGrid=clone(group);invalidGrid.screens[0].moduleH='0';assert.throws(()=>c.rc412Append(p,restored.data,restored,false,invalidGrid),/正整数/);
const bad=clone(group);bad.parts.psu='-1';assert.throws(()=>c.rc412Append(p,restored.data,restored,false,bad),/配件/);
const legacy={...vv[0],data:{...vv[0].data,name:'原设备',model:'600 × 337 mm',quantity:'1',note:'整屏尺寸，数量按屏计；接收卡 2张'},origin137:vv[0].imageGroup149.stamp+':0'};delete legacy.imageGroup149;
c.store.rc412Configs={[legacy.id]:legacy};const before=JSON.stringify(c.store.rc412Configs);assert.ok(c.screenList137(p).includes('原设备'));assert.equal(gs(p),c.screenList137(p));
const oldImage=sheetFor('P');oldImage.sync([files[0]]);await settle();assert.equal(oldImage.count(),0);assert.equal(JSON.stringify(c.store.rc412Configs),before);
console.log('PASS editor/visitor saved render parity, forwarding, edit/archive/restore, invalid detail validation, legacy display and no rewrite');
c.store.rc412Configs={};const commitSheet=sheetFor('P');commitSheet.sync(files);await settle();
Object.assign(c,{draft:{key:'P',sheet:commitSheet,files:new Map(),box:{}},can130:true, syncBusy:false,davBusy:false,lite05ImportBusy:false,lite06ExportBusy:false,rc412Draft:null,infoEditKey:null,lgEdit:false,notices:[],finishes:0,refresh:()=>{},imgList:()=>[],current:()=>true});
vm.runInContext("var drafts=new Map([['P',draft]]); const toast=t=>notices.push(t); function finish(){finishes++}"+get(ocr,' function commit(d){',' function begin(key,box){'),c);
c.canSave=false;c.commit(c.draft);assert.equal(Object.keys(c.store.rc412Configs).length,0);assert.equal(c.finishes,0);
c.canSave=true;c.commit(c.draft);assert.equal(Object.keys(c.store.rc412Configs).length,3);assert.equal(c.finishes,1);assert.deepEqual(c.store.fields,{P:{spare:'项目原字段'}});
console.log('PASS real existing-project commit, failed save rollback + draft retained, successful single save, project spare unchanged');


// Use the same delegated DOM listeners as the "补录本图屏幕" button and its inputs.
c.store.rc412Configs={};const manualInImage=sheetFor('P');manualInImage.sync([files[2]]);await settle();
const fakeButton={dataset:{addScreen149:'3'},hasAttribute:k=>k==='data-add-screen149'};
manualInImage.host.listeners.click({target:{closest:()=>fakeButton}});
for(const [k,v] of Object.entries({name:'漏识别侧屏',w:'900',h:'600',qty:'2'}))manualInImage.host.listeners.input({target:{dataset:{k},value:v,closest:()=>({dataset:{i:'0'}})}});
const added=Object.values(manualInImage.build('P'));assert.equal(added.length,1);assert.equal(added[0].imageGroup149.screens[0].name,'漏识别侧屏');assert.equal(added[0].imageGroup149.parts.mod,'12');
c.store.rc412Configs=saved;
vm.runInContext(get(gallery,'function ov150EquipSummary(','function ov150PhoneOf(')+get(gallery,'function buildProjectShareText150(','function display150Field(')+'function has136(v){return !!v&&String(v).trim().length>0}',c);
const msg=c.buildProjectShareText150(Object.assign(p,{city:'演示',proj:'合成样例'}),'shipping');assert.equal((msg.match(/接收卡 8 张/g)||[]).length,1);assert.ok(msg.includes('图一')&&msg.includes('图二'));
const led=src(dir+'03-render-and-ledger.js');
vm.runInContext(get(led,'function rc419Install(','function rc414Bind(')+get(led,'function rc414ConfigRefSpec(','function rc414ConfigEventsFor('),c);
assert.ok(c.rc419Install(p).includes('<b title="模组水平×垂直">3×20</b>'));
assert.match(c.rc419Install(p),/备用模组<\/small><b>3<\/b><small>张/);assert.ok(!c.rc419Install(p).includes('配置数量</span><strong>1'));assert.ok(c.rc414ConfigRefSpec(vv[1].data).includes('接收卡 8 张'));
console.log('PASS per-image manual correction, shipping copy without double counting, install view and ledger reference detail');

// Same millisecond, descending IDs, then a different key order after sync.
c.store.rc412Configs={};
const burst=sheetFor('P');burst.sync(files);await settle();
vm.runInContext('Date.now=()=>1800000000000;rc412Id=prefix=>prefix+(10000-(++ids)).toString(16).padStart(32,"0")',c);
const batch=burst.build('P');
c.store.rc412Configs=Object.fromEntries(Object.entries(batch).reverse());
assert.deepEqual(asJSON(c.ov150ImageGroups(p).map(x=>[x.label,x.image.file])),[['图一','imgA.png'],['图二','imgB.png'],['图三','imgC.png']]);
assert.equal(gs(p),c.screenList137(p));
const ordered=c.rc412Summary(p);
assert.deepEqual(asJSON(ordered.map(x=>x.slice(0,2))),['图一','图二','图三']);
assert.equal(ordered[0].includes('接收卡 5 张'),true);
assert.deepEqual(asJSON(c.ov150ExtractParts(p).pills.map(x=>x.label)),['图一','图二','图三']);
console.log('PASS figure order across simultaneous saves, reversed IDs and sync key order');
const previous=JSON.stringify(c.store.rc412Configs);
const extra=sheetFor('P'),file=img('imgD',7);
c.fixtures.set('imgD',fixture([row('新屏','1')],{psu:'5'}));
extra.sync([file]);await settle();
assert.match(extra.host.querySelector('#items137').innerHTML,/<legend>图四<\/legend>/);
const next=extra.build('P');
assert.equal(JSON.stringify(c.store.rc412Configs),previous);
c.store.rc412Configs=next;
assert.equal(c.ov150ImageGroups(p).at(-1).label,'图四');
assert.equal(c.ov150ImageGroups(p).at(-1).image.file,'imgD.png');
c.store.rc412Configs={};
const twins=sheetFor('P'),copy={...files[0],picture137:4};
twins.sync([files[0],copy]);await settle();edit(twins,1,'psu','17');
twins.sync([copy]);await settle();
assert.equal(twins.count(),1);
assert.equal(Object.values(twins.build('P'))[0].imageGroup149.parts.psu,'17');
console.log('PASS appended figure numbering, original untouched, duplicate deselection preserves corrections');
