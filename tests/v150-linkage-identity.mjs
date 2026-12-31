import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const read=p=>fs.readFileSync(p,'utf8');
const edit02=read('src/app/scripts/02-store-and-filters.js'), edit03=read('src/app/scripts/03-render-and-ledger.js'), edit04=read('src/app/scripts/04-drawer-and-editor.js'), guest=read('src/guest/visitor.html');
const event={eventId:'evt-one',lineId:'line-one',type:'qualified',qty:3,unit:'张',occurredAt:'2026-12-23'};
const changed={...event,qty:2};
const reordered={qty:3,eventId:'evt-one',lineId:'line-one',type:'qualified',unit:'张',occurredAt:'2026-12-23'};
const row={id:'test-ret',date:'2026-12-12',kind:'返修收货',proj:'测试甲店',projectKey:'key-a',rp149Dir:'client_to_us',rc412Items:JSON.stringify([{lineId:'line-one',name:'模组',qty:'3张'}])};
for(const [role,src,ledger,share] of [['editor',edit02,edit03,edit04],['visitor',guest,guest,guest]]){
 const DATA=[{k:'key-a',proj:'测试甲店',stage:'维修'},{k:'key-b',proj:'测试甲店二期',stage:'维修'},{k:'key-c',proj:'测试甲店',stage:'维修'}];
 const rows=[{...row,rp149Events:'[]'}, {...row,id:'test-2',projectKey:'key-b',proj:'测试甲店二期'}, {...row,id:'test-independent',projectKey:'',proj:'测试甲店'}, {...row,id:'test-same-name',projectKey:'key-c',proj:'测试甲店'}, {...row,id:'test-rename',projectKey:'key-a',proj:'旧门店名'}];
 const c=vm.createContext({DATA,lgMerge:()=>rows,todayStr:()=> '2026-12-31',daysBetween:(a,b)=>(Date.parse(b)-Date.parse(a))/86400000,lgKindGroup:k=>k==='返修收货'?'ret':'out',
   has136:v=>String(v??'').trim().length>0,ov150EquipSummary:()=>({text:''}),ov150ExtractParts:()=>({legacyText:''})});
 let engine=src.match(/function parseQtyUnit149\(raw\)\{[\s\S]*?function unclosedRepairs148\(rows\)\{[\s\S]*?\n\}/)?.[0];
 let link=ledger.slice(ledger.indexOf('function liteRef(r)'),ledger.indexOf('/* RC4.12-dev14:'));
 let copy=share.match(/function buildProjectShareText150\(r, mode\)\{[\s\S]*?\n\}/)?.[0];
 assert.ok(engine&&link&&copy,role);vm.runInContext(engine+'\n'+link+'\n'+copy,c);
 const normal=c.computeRepairBalances149([{...row,rp149Events:JSON.stringify([event,reordered,event])}]).byId.get(row.id);
 assert.equal(normal.status,'pending_close',role+' identical event retry');assert.equal(normal.lines[0].qualifiedQty,3);
 const merged=c.mergeRepairEvents149(JSON.stringify([event]),JSON.stringify([changed]));
 assert.equal(JSON.parse(merged).length,2,role+' same-ID divergent variants retained');
 const blocked=c.computeRepairBalances149([{...row,rp149Events:merged,_done:true}]).byId.get(row.id);
 assert.equal(blocked.status,'review');assert.equal(blocked.identityBlocked,true);assert.equal(blocked.lines[0].remainingQty,null);
 const independent=c.computeRepairBalances149([{...row,rp149Events:merged},{...row,id:'test-normal',rp149Events:JSON.stringify([event])}]);
 assert.equal(independent.byId.get('test-normal').status,'pending_close');
 const rev={eventId:'reversal-one',type:'reversal',reversesId:event.eventId,occurredAt:'2026-12-24'};
 const noChoice=c.computeRepairBalances149([{...row,rp149Events:JSON.stringify([event,changed,rev])}]).byId.get(row.id);
 assert.equal(noChoice.identityBlocked,true);assert.equal(noChoice.reversedIds.size,0);
 const missing=c.computeRepairBalances149([{...row,rp149Events:JSON.stringify([{...event,eventId:''}])}]).byId.get(row.id);
 assert.equal(missing.status,'review');assert.equal(missing.lines[0].remainingQty,null);
 const duplicateLine=c.computeRepairBalances149([{...row,rc412Items:JSON.stringify([{lineId:'line-one',name:'模组',qty:'3张'},{lineId:'line-one',name:'另一设备',qty:'1台'}]),rp149Events:JSON.stringify([event])}]).byId.get(row.id);
 assert.equal(duplicateLine.status,'review');assert.equal(duplicateLine.identityBlocked,true);
 const full=c.buildProjectShareText150(DATA[0],'full');
 const copyLine=full.split('\n').find(x=>x.startsWith('返修未清：'))||'';
 assert.equal((copyLine.match(/返修件/g)||[]).length,2,role+' only explicitly linked repair rows, including old names');
 // Actual renderer: no irreversible action buttons when identity is ambiguous, both variants visible.
 let bar=ledger.match(new RegExp('function '+(role==='editor'?'rp149BalanceBarHTML':'rp149VisitorBalanceHTML')+'\\(d, bal\\)\\{[\\s\\S]*?\\n\\}'))?.[0];
 assert.ok(bar);
 c.esc=String;c.rp149EventLabel=t=>t;c.rp149OpenReturnId=null;c.rp149ReturnFormHTML=()=>{throw Error('must not open ambiguous form')};
 vm.runInContext(bar,c);
 const html=role==='editor'?c.rp149BalanceBarHTML(row,blocked):c.rp149VisitorBalanceHTML(row,blocked);
 assert.ok(html.includes('2 个待核对版本')&&html.includes('暂停余额计算')&&html.includes('× 3')&&html.includes('× 2'));
 for(const a of ['data-rp149-open=','data-rp149-next=','data-rp149-undo=','data-rp149-confirm-close='])assert.ok(!html.includes(a),a);
 // A stale UI cannot bypass the current guard to register a new event.
 let patch=ledger.match(/function rp149PatchEvents\(id, mutator\)\{[\s\S]*?\n\}/)?.[0];
 assert.ok(patch);let calls=0;c.lgMerge=()=>[{...row,rp149Events:merged}];c.toast=()=>{};c.lgBucket=()=>{calls++;throw Error('no write')};
 vm.runInContext(patch,c);assert.equal(c.rp149PatchEvents(row.id,()=>{throw Error('must not mutate')}),false);assert.equal(calls,0);
 if(role==='editor'){
  // Verify real backup field merger keeps both immutable variants, along with conflict record.
  const fields=ledger.match(/function l5Fields\(a,b,path,source\)\{[^\n]*\}/)?.[0];assert.ok(fields);
  let conflicts=0;c.l5Clone=v=>JSON.parse(JSON.stringify(v));c.l5Eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);c.l5Conflict=()=>conflicts++;
  vm.runInContext(fields,c);
  const imported=c.l5Fields({rp149Events:JSON.stringify([event])},{rp149Events:JSON.stringify([changed])},'fixture','backup');
  assert.equal(JSON.parse(imported.rp149Events).length,2);assert.equal(conflicts,1);
  const protect=ledger.match(/function rc414Protect\(local,incoming\)\{[\s\S]*?\n\}/)?.[0];assert.ok(protect);
  vm.runInContext(protect,c);
  const data=v=>({ledger:{devices:{add:[{...row,rp149Events:v}]}}});
  c.rc414Protect(data(JSON.stringify([event])),data(merged));c.rc414Protect(data(JSON.stringify([changed])),data(merged));c.rc414Protect(data(merged),data(merged));
  assert.throws(()=>c.rc414Protect(data(merged),data(JSON.stringify([event]))),/缺少或改写/);
  assert.throws(()=>c.rc414Protect(data(merged),data(JSON.stringify([changed]))),/缺少或改写/);
 }
 console.log('PASS',role,'repair identity, stale UI guard, confirmed project projection');
}
