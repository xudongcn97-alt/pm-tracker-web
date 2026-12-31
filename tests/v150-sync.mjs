import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
const src=fs.readFileSync('src/app/scripts/05-export-and-sync.js','utf8')
const chunk=(a,b)=>{const i=src.indexOf(a),j=src.indexOf(b,i);assert(i>=0&&j>i);return src.slice(i,j)}
const noop=()=>{}
const code=[
 chunk('function scGuard()', 'function scCanon('),
 chunk('async function scLocal()', 'async function scReadRowCloud'),
 chunk('function transient103(', 'async function part103('),
 chunk('function retry151(', 'async function scConnect'),
 chunk('async function scPoll(', 'function dot104('),
 chunk('async function scWriteImages(', 'async function scBackup(')
].join('\n')
function make(){
 const s={document:{hidden:false,getElementById:()=>null},navigator:{onLine:true},syncState:{auto:true,aligned:true,pending102:true,local:'A',base:'v1'},scMode:'cloud',scConnected:true,scRemote:{token:'v1'},store:{name:'B'},scGeneration:1,scTransportOK:()=>true,lite05ImportBusy:false,lite06ExportBusy:false,lite05Unsaved:false,lsStale:false,l6HasDraft:()=>false,rc45FormActive:()=>false,l5Preflight:noop,l6ImageWarning:()=>false,scImageHashes:async()=>[],l6FreshImages:async()=>[],scHash:async d=>d[0].name,syncBusy:false,davBusy:false,dirPending:false,quickNext:0,quickFailures:0,quickSeen:-1,quickFull:0,wake104:false,conflict103:false,review105:null,scErr:'',syncMute47:false,rc410Log:noop,paintSyncDot:noop,renderSync:noop,mini106:noop,progress105:noop,scSave:noop,toast:noop,setTimeout:noop,clearTimeout:noop,syncTimer:0,scRemoteRead:async()=>({token:'v1',data:{}}),push:0,scPush:async(_,__,snapshot)=>{s.push++;s.sent=snapshot.local.data.name},synced102:()=>s.syncState.pending102=false}
 vm.runInNewContext(code,s);return s
}
for(const status of [408,429,500,502,503,504,401,409,413,422]){
 const s=make(),retry=[408,429,500,502,503,504].includes(status)
 await s.scRun(async()=>{throw Error('同步请求失败 '+status+'（meta）')},true)
 assert.equal(s.syncState.auto,retry);assert.equal(s.syncState.aligned,retry)
 assert.equal(s.syncState.pending102,true)
 await s.scPoll();assert.equal(s.push,0)
 s.quickNext=0;await s.scPoll();assert.equal(s.push,Number(retry))
}
const s=make(),read=s.scRemoteRead
s.scRemoteRead=async()=>{s.rc45FormActive=()=>true;return read()}
await s.scPoll(true)
assert.equal(s.syncState.auto,true);assert.equal(s.syncState.pending102,true)
s.rc45FormActive=()=>false;s.scRemoteRead=read;s.store.name='C';s.markSyncDirty()
s.document.hidden=true;await s.scPoll();assert.equal(s.push,0)
s.document.hidden=false;await s.scPoll(true);assert.equal(s.push,1);assert.equal(s.sent,'C')
const a=make()
let running=0,peak=0
Object.assign(a,{proof102:null,scHash:async x=>x,materialize122:async x=>x,l5ImageKey:x=>x,l5ValidateImages:x=>x,
 part103:async(name,image)=>{peak=Math.max(peak,++running);await new Promise(r=>setTimeout(r,5));running--;if(image==='bad')throw Error('bad image');return {rowts:1,payload:{images:[image]}}}})
const images=list=>a.scWriteImages({images:list,ih:list},{data:null},'r',1,null)
const ok=await images(['a','a','c'])
assert.equal(peak,2);assert.equal(ok.verified,true);assert.equal(new Set(ok.manifest.map(x=>x.f)).size,3)
await assert.rejects(images(['bad','b']),/bad image/);assert.equal(running,0)
const shell=fs.readFileSync('src/shell/index.template.html','utf8')
const events=[],messages=[]
let revision=1
const ctx={result:{revision},frame:{isConnected:true,contentWindow:{postMessage:m=>messages.push(m)}},document:{hidden:false,addEventListener:noop},window:{addEventListener:(n,h)=>events[n]=h},setTimeout:noop,clearTimeout:noop,requestRole:async()=>{if(revision<0)throw Error('timeout');return {revision,view:{raw:[],ids:[]}}}}
vm.runInNewContext('let ids;'+shell.slice(shell.indexOf(' let rev=result.revision'),shell.indexOf('\n\n}',shell.indexOf(' let rev=result.revision'))),ctx)
revision=-1;await ctx.update();assert.equal(messages.at(-1).checked151,false)
revision=2;await ctx.update();await ctx.update();assert.equal(messages.filter(m=>m.refresh).length,1);assert.equal(messages.at(-1).checked151,true)
console.log('PASS: retry, hold, resume latest, paired images, visitor recovery')
// A fresh tab must compare the saved local baseline before any upload.
const boot=make()
vm.runInNewContext(chunk('async function scRestore()', 'let scMode=').split('\n')[0],boot)
let reads=0
Object.assign(boot,{scConnected:false,cloudUsable:()=>true,cloudSession:async()=>true,
 scRemoteRead:async()=>{reads++;return {token:'v1',data:{}}}})
boot.navigator.onLine=false;await boot.scPoll();assert.equal(reads,0)
boot.navigator.onLine=true;await boot.scPoll()
assert.equal(reads,1);assert.equal(boot.sent,'B')
boot.lsStale=true;boot.markSyncDirty();await boot.scPoll(true)
assert.equal(reads,1);assert.equal(boot.push,1)
const image=make()
vm.runInNewContext(chunk('async function scPart(', 'async function scRescue(')+chunk('async function deltaImages(', 'async function scRemoteImages('),image)
let calls=0
image.scReadRow=async()=>{calls++;throw Error('设备未授权，请重新登录')}
await assert.rejects(image.scPart('pic'),/未授权/);assert.equal(calls,1)
const parts=['x','y','z'].map(h=>({f:'pm_img_v102_'+h.repeat(64)+'.json',n:1}))
let inflight=0,max=0
Object.assign(image,{scImageHashes:async v=>v,scHash:async x=>Array.isArray(x)?'ok':x,
 l5ValidateImages:x=>x,l5ImageKey:x=>x,isContentAddressedManifest145:()=>true,
 stamp102:()=>1,metaBatches145:async names=>names.map(name=>({name,count:1,ts:1})),
 scReadRow:async name=>{max=Math.max(max,++inflight);await new Promise(r=>setTimeout(r,name===parts[0].f?12:1));inflight--;return {rowts:1,payload:{images:[name.slice(12,76)]}}}})
const loaded=await image.deltaImages({data:{imgManifest:parts,rc47ImageHash:'ok'}},{images:[]})
assert.deepEqual([...loaded],parts.map(x=>x.f.slice(12,76)));assert.equal(max,2)
const bk=make()
vm.runInNewContext(chunk('function lastBackup150()', 'async function sc101Backup('),bk)
const rec={app:'pm_track_terminal',kind:'data',counts:{images:1},rc47ImageHash:'ok',store:{name:'previous'}}
let count=0
Object.assign(bk,{proof102:'original',mini106:noop,scReadRowCloud:async()=>({payload:rec}),
 scHash:async()=> 'hash',rc415VerifyConfigManifest:noop,scRemoteImages:async()=>['pic'],
 scBackup:async data=>{assert.equal(data.name,'previous');count++}})
await bk.exportPrior150({digest:'wrong'});assert.equal(count,0)
await bk.exportPrior150({digest:'hash'});assert.equal(count,1)
assert.equal(bk.store.name,'B');assert.equal(bk.proof102,'original');assert.equal(bk.syncBusy,false)
assert.equal(bk.syncState.pending102,true)
console.log('PASS: offline reopen, stale tab, auth, ordered parallel download, verified backup export')
