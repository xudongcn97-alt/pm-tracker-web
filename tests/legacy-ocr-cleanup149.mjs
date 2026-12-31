// Synthetic fixtures only. Run from a checkout containing the real editor and visitor sources.
import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync as read} from 'node:fs';
const src=p=>read(new URL('../'+p,import.meta.url),'utf8'), ledger=src('src/app/scripts/04-drawer-and-editor.js'),core=src('src/app/scripts/01-data-and-config.js'),visitor=src('src/guest/visitor.html');
const slice=(s,a,b)=>{let i=s.indexOf(a),j=s.indexOf(b,i+1);assert.ok(i>=0&&j>i,a);return s.slice(i,j)};
const project={k:'P'},db={rc412Configs:{},logs:{}},bucket={patch:{},add:[]},base=[];
let answer=true,prompts=[],messages=[],writes=0,saveOK=true,whileConfirm=()=>{};
const c={store:db,liteByRef:k=>k==='P'?project:null,lgBaseArr:()=>base,lgBucket:()=>bucket,can130:true,curKey:'P',syncBusy:false,davBusy:false,lsStale:false,lite05Unsaved:false,lite05ImportBusy:false,lite06ExportBusy:false,lgEdit:null,rc45FormActive:()=>false,scCanon:x=>x,l5Obj:x=>!!x&&typeof x==='object'&&!Array.isArray(x),esc:x=>String(x??'').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;'),refresh:()=>{},toast:s=>messages.push(s),uiConfirm:async(msg)=>{prompts.push(msg);whileConfirm();return answer},saveStore:()=>{writes++;return saveOK},rc412Id:(p)=>p+(++serial).toString(16).padStart(32,'0')};
let serial=100;
vm.createContext(c);vm.runInContext(slice(core,'const RC412_FIELDS=','function rc412Merge(')+slice(core,'function rc412Groups(','function rc412Summary(')+slice(core,'function rc412AppendTo149(','function rc412PanelHTML(')+slice(ledger,'function ov150ImageGroups(','function ov150ExtractParts(')+slice(ledger,'function screenList137(','function equipmentGallery137('),c);
const gv=vm.runInNewContext(slice(visitor,'function rc149FigureLabel(','function rc412Summary(')+slice(visitor,'function ov150ImageGroups(','function ov150ExtractParts(')+slice(visitor,'function screenList137(','function equipmentGallery137(')+';screenList137',{rc412Groups:c.rc412Groups,esc:c.esc,rc149ImageLines:c.rc149ImageLines});
const desc='接收卡 5张 · 电源 12个 · 模组 72张 · 备用模组 1张';
const id=(p,n)=>p+n.toString(16).padStart(32,'0');
function rec(n,detail=desc,origin='',more={}){const d=c.rc412Normalize({name:'配件清单',type:'其他',model:detail,note:detail,quantity:'4',...more});
const v={id:id('cfgv_',n),configId:id('cfg_',n),projectKey:'P',ts:n,parents:[],archived:false,data:d,screen137:true,...(origin?{origin137:origin}:{})};db.rc412Configs[v.id]=v;return v}
function reset(){db.rc412Configs={};db.logs={};bucket.patch={};bucket.add=[];base.length=0;answer=true;whileConfirm=()=>{};saveOK=true;writes=0;messages=[];prompts=[];c.can130=true;c.curKey='P';}
const live=()=>c.legacyOcrRows149(project),act=(a,v,k)=>c.legacyOcrAction149(project,a,v.id,k?.id||'');
reset();const a=rec(1),b=rec(2);assert.equal(live()[1].keep.v.id,a.id);assert.equal(writes,0);assert.ok(c.legacyOcrManage149(live()).includes('核对并归档重复项'));
answer=false;await act('duplicate',b,a);assert.equal(writes,0);assert.equal(live().length,2);answer=true;await act('duplicate',b,a);assert.equal(writes,1);assert.equal(live().filter(x=>!x.v.archived).length,1);assert.equal(db.rc412Configs[b.id].archived,false);assert.ok(prompts.at(-1).includes('只有你确认它们来自同一张图'));
assert.equal(gv(project),c.screenList137(project));assert.equal((gv(project).match(/接收卡 5张/g)||[]).length,1);
await act('restore',live().find(x=>x.v.archived).v);assert.equal(live().filter(x=>!x.v.archived).length,2);assert.equal((gv(project).match(/接收卡 5张/g)||[]).length,2);
console.log('PASS screenshot fixture, explicit confirmation/cancel, one archive, reversible and visitor parity');
reset();rec(1,desc,'A:0');rec(2,desc,'B:0');rec(3,desc.replace('5张','6张'),'A:0');rec(4,desc,'');assert.ok(live().every(x=>!x.keep));
reset();const la=rec(1),lb=rec(2);bucket.patch.x={rc412Items:JSON.stringify([{rc412Ref:{configId:lb.configId}}])};assert.ok(live().find(x=>x.v===lb).linked);await act('archive',lb);assert.equal(writes,0);assert.equal(prompts.length,0);
bucket.patch={};db.logs.P=[{chain130:{versionId:lb.id}}];await act('duplicate',lb,la);assert.equal(writes,0);
db.logs={};whileConfirm=()=>{bucket.add=[{rc412Items:[{rc412Ref:{versionId:lb.id}}]}]};await act('duplicate',lb,la);assert.equal(prompts.length,1);assert.equal(writes,0);
console.log('PASS differing source, quantity, unknown/known origin, ledger/flow references, reference added during confirmation');
reset();const protectedA=rec(1),protectedB=rec(2);c.can130=false;await act('duplicate',protectedB,protectedA);assert.equal(prompts.length,0);c.can130=true;whileConfirm=()=>{c.curKey='X'};await act('duplicate',protectedB,protectedA);assert.equal(writes,0);
reset();const fa=rec(1),fb=rec(2);saveOK=false;const original=JSON.stringify(db.rc412Configs);await act('duplicate',fb,fa);assert.equal(JSON.stringify(db.rc412Configs),original);
reset();const sg=rec(1);sg.imageGroup149={file:'foo'};assert.equal(live().length,0);
reset();const sq=rec(1),par={...sq,id:id('cfgv_',81)};db.rc412Configs[par.id]=par;assert.equal(live().length,0);
console.log('PASS visitor cannot invoke, stale project, failed-save rollback, no grouped or conflict record mistaken for a legacy row');
reset();const screen=rec(1,'','',{name:'主屏',model:'1200 × 600 mm',quantity:'2',note:'整屏尺寸，数量按屏计；'+desc});assert.equal(live()[0].noteParts,desc);await act('strip',screen);const after=live()[0];assert.equal(after.v.archived,false);assert.equal(after.v.data.name,'主屏');assert.equal(after.v.data.quantity,'2');assert.equal(after.v.data.model,'1200 × 600 mm');assert.equal(after.v.data.note,'整屏尺寸，数量按屏计');assert.ok(after.prevNote.includes('电源'));assert.equal(gv(project),c.screenList137(project));await act('undo-strip',after.v);assert.equal(live()[0].v.data.note,screen.data.note);
reset();const free=rec(1,'','',{name:'侧屏',note:'整屏尺寸，数量按屏计；备用模组 1张，后天发货'});assert.equal(live()[0].noteParts,'');await act('strip',free);assert.equal(writes,0);
console.log('PASS separate embedded-note cleanup and recovery without archiving screens; free-form notes untouched');
