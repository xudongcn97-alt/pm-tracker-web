import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const read=p=>fs.readFileSync(p,'utf8');
const app=read('src/app/scripts/03-render-and-ledger.js'),drawer=read('src/app/scripts/04-drawer-and-editor.js'),guest=read('src/guest/visitor.html'),html=read('src/app/index.html');
const group=(i,num)=>({heads:[{configId:'c'+i,data:{name:'图片'+i},imageGroup149:{screens:[{name:'屏幕 1',model:num+' × 3040 mm',quantity:'1'}],parts:{rxCard:'4',psu:'10',mod:'57',spareMod:i===2?'33':'0'}}}],versions:[{configId:'c'+i}]});
const r={k:'sample',stage:'跟进施工',owner:'示例负责人',meta:{planStart:'2027-01-02',planEnd:'2027-01-05'}},rows=[{id:'test-a',kind:'出货',date:'2026-12-31',model:'接收卡',qty:'8张',waybill:'TEST100',party:'示例往来方'},{id:'test-b',kind:'返修收货',model:'模组',qty:'2张'}];
for(const [l,s,h] of [[app,drawer,html],[guest,guest,guest]]){
 const find=(src,fn)=>{const re=new RegExp('function '+fn+'\\([^\\n]*?\\)\\{[\\s\\S]*?\\n\\}');const m=src.match(re);assert.ok(m,fn);return m[0]};
 const c=vm.createContext({esc:v=>String(v??'').replaceAll('<','&lt;'),has136:v=>!!String(v||'').trim(),liteRef:p=>p.k,liteProjectRows:p=>p.k==='sample'?rows:[],lgKindGroup:k=>k==='出货'?'out':k==='返修收货'?'ret':'other',imgList:()=>[],rc414Items:d=>[{name:d.model,qty:d.qty}],rc420State:()=>({label:'已记录'}),entries130:()=>[],rc414TraceHTML:()=>'',rc412Groups:p=>p.k==='sample'?[group(2,'2240'),group(1,'960')]:[],rc149FigureLabels:()=>new Map([['c1','图一'],['c2','图二']]),rc150OrderedFigures:g=>g.slice().reverse(),rc412Calc:()=>null});
 vm.runInContext(find(l,'liteProjectLedgerHTML')+'\n'+find(l,'rc419Install')+'\n'+find(s,'ov152ContactField'),c);
 const view=c.liteProjectLedgerHTML(r);
 for(const v of ['2027-01-02','2027-01-05','当前阶段','验收单','960 × 3040 mm','2240 × 3040 mm','TEST100','接收卡','8张','图一','图二'])assert.ok(view.includes(v),v);
 assert.ok(view.indexOf('图一')<view.indexOf('图二'));assert.equal((view.match(/data-lite-case=/g)||[]).length,2);
 assert.ok(c.liteProjectLedgerHTML({k:'empty',equip:'旧规格',meta:{}}).includes('暂无已关联的设备往来'));
 assert.ok(c.liteProjectLedgerHTML({k:'empty',equip:'旧规格',meta:{}}).includes('旧规格'));
 const contact=c.ov152ContactField('Wen Example 021-63331136','','02163331136');
 assert.ok(contact.includes('href="tel:02163331136"')&&contact.includes('data-ov-copy-val="02163331136"')&&contact.includes('Wen Example 021-63331136'));
 assert.ok(l.includes('更新+${r.newCount}')&&!l.includes('本地+${r.newCount}'));
 assert.ok(h.includes('id="projectDetail152"'));
}
console.log('PASS project-only address, reference projection, empty state, label, display parity');
