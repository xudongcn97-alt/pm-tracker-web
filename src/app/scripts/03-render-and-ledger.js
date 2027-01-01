/* ============ 渲染 ============ */
function refreshOwnerOptions(){
  const el = document.getElementById('fOwner');
  if(!el) return;
  const cur = el.value;
  const list = options23(DATA.map(r=>r.owner));
  el.innerHTML = '<option value="">全部负责人</option>' +
    '<option value="__none">未指派</option>' +
    list.map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join('');
  if(ui.noOwner) el.value = '__none';
  else if(list.includes(cur)) el.value = cur;
  else { el.value = ''; if(ui.owner) ui.owner = ''; }
}
/* ============================================================
   附属台账视图 v2
   —— 设备进出 / 库存台账 可编辑；物流发货 仍为只读快照
   —— 存储：源表（RAW_EXTRA）当底稿 + store.ledger 覆盖层
        store.ledger[tab] = { add:[记录], patch:{ id:{改动字段} }, del:{ id:1 },
                              pin:{ id:置顶时间 }, done:{ id:完结时间 } }
      · pin / done 是状态标记，不进「本机改动」计数，「还原改动」也不会清掉
      · 源表数据永不修改，所以任何编辑都可回退
      · 走 saveStore()，与项目数据同一份 localStorage / 云端同步
   ============================================================ */
/* 页面只开放「设备进出」一张表。stock / logistics 的定义与数据保留（云端同步、
   备份恢复、CSV 导出仍按它们读写），只是不再给入口，避免多页签分散注意力 */
const LG_TABS = [
  {k:'devices',   n:'设备进出', edit:true},
  {k:'stock',     n:'库存台账', edit:true,  hidden:true},
  {k:'logistics', n:'物流发货', edit:false, hidden:true}
];
const LG_KINDS = ['进货/入库','正常出货','返修收货','维修出货','返修','借用','出货','进货','送样','维修','其他'];
function lgKindGroup(k){
  const s = String(k || '').trim();
  if(['进货/入库','进货','收货','入库'].includes(s)) return 'in';
  if(['正常出货','出货'].includes(s)) return 'out';
  if(['返修收货','返修'].includes(s)) return 'ret';
  if(['维修出货','维修'].includes(s)) return 'fix';
  return 'other';
}
const LG_FIELDS = {
  devices: [
    {k:'date',    label:'日期',          type:'date'},
    {k:'kind',    label:'类型',          type:'select', opts:LG_KINDS},
    {k:'proj',    label:'项目',          type:'text'},
    {k:'party',   label:'进出方',        type:'text'},
    {k:'model',   label:'型号',          type:'text'},
    {k:'qty',     label:'数量',          type:'text'},
    {k:'waybill', label:'发货 / 寄出物流单号', type:'text'},
    {k:'returnWaybill', label:'寄回物流单号（维修）', type:'text'},
    {k:'addr',    label:'地址',          type:'textarea', span:2},
    {k:'reason',  label:'返修 / 借用原因', type:'textarea'},
    {k:'result',  label:'结果',          type:'textarea'},
    {k:'note',    label:'备注',          type:'textarea'},
    {k:'nextAction', label:'下一步（选填）', type:'text', span:2},
    {k:'nextDate', label:'下次跟进（选填）', type:'date'}
  ],
  stock: [
    {k:'date',  label:'日期',        type:'date'},
    {k:'place', label:'位置',        type:'text'},
    {k:'proj',  label:'项目',        type:'text'},
    {k:'co',    label:'公司',        type:'text'},
    {k:'brand', label:'品牌 / 型号',  type:'text'},
    {k:'qty',   label:'数量',        type:'text'},
    {k:'note',  label:'备注',        type:'textarea', span:2}
  ]
};
let lgTab = 'devices', lgQ = '', lgFilter = '', lgGroup = 1, lgEdit = null;
/* 完结筛选：all 全部 / open 未完结 / done 已完结 —— 与项目列表「阶段筛选」同一套思路 */
let lgDone = 'all';
let liteDueOnly = false;
/* 日期列：排序方向 + 起止区间（点表头「日期」弹层设置） */
let lgDateSort = 'desc', lgDateFrom = '', lgDateTo = '';
const lgOpen = new Set();
let liteProjectFilter='', liteReturn=null, liteViewScroll={}, liteNavSeq=0;
const liteProgressDrafts=new Map();
function liteRef(r){return r?String(r.k||''):'';}
// DATA is replaced in place by buildData. Repeated keys on one row count once.
var liteProjectIndex;
function liteProjectName(name){return String(name||'').trim().replace(/\s+/g,' ').toLowerCase();}
function liteProjects(){
 if(liteProjectIndex && liteProjectIndex.size===DATA.length)return liteProjectIndex;
 const refs=new Map();
 function add(k,r){
  if(!k)return;
  const previous=refs.get(k);
  refs.set(k,previous===undefined||previous===r?r:null);
 }
 for(const r of DATA){
  add(r.k,r);
  for(const k of r.aliasKeys||[])add(k,r);
 }
 return liteProjectIndex={refs,size:DATA.length};
}
function liteByRef(ref){return ref?liteProjects().refs.get(ref)||null:null;}
function liteProjectMatches(name){
 const n=liteProjectName(name);
 if(!n)return [];
 const index=liteProjects();
 if(!index.names){
  const names=new Map();
  for(const r of DATA){
   const key=liteProjectName(r.proj);
   if(!names.has(key))names.set(key,[]);
   names.get(key).push(r);
  }
  index.names=names;
 }
 return index.names.get(n)?.slice()||[];
}
function liteLink(d){if(d.projectKey){const project=liteByRef(d.projectKey);return {project,state:project?'linked':'missing'};}if(String(d.projectUnlinked||'')==='1'||d.projectUnlinked===true)return {project:null,state:'unlinked'};const a=liteProjectMatches(d.proj);return {project:a.length===1?a[0]:null,state:a.length===1?'candidate':a.length>1?'ambiguous':'unmatched'};}
function rc4ConfirmedKey(d){const l=liteLink(d);return l.state==='linked'?liteRef(l.project):'';}

/* RC4.12-dev14: read-only reverse trace from a confirmed ledger row to its exact device-config version.
   No automatic project matching, no data writes, and no inventory/status side effects. */
function rc414ConfigRefsFor(r){
  const target=liteRef(r);
  if(!target)return {items:[],warnings:[]};
  const rows=lgMerge('devices'),counts=new Map(),items=[],warnings=[];
  rows.forEach(d=>{const id=String(d.id||'');if(id)counts.set(id,(counts.get(id)||0)+1);});
  const groups=rc412Groups(r);
  for(const d of rows){
    const id=String(d.id||'');
    if(!id||counts.get(id)!==1){
      if(id&&counts.get(id)>1&&liteLink(d).project===r)warnings.push({record:d,reason:'台账记录 ID 重复，已停止反向追溯'});
      continue;
    }
    const link=liteLink(d);
    if(link.state!=='linked'||!link.project||liteRef(link.project)!==target)continue;
    if(!d.rc412Items)continue;
    let a;
    try{a=JSON.parse(d.rc412Items);}catch(e){warnings.push({record:d,reason:'设备明细无法解析，未生成配置引用'});continue;}
    if(!Array.isArray(a)){warnings.push({record:d,reason:'设备明细不是有效列表，未生成配置引用'});continue;}
    a.forEach((item,itemIndex)=>{
      if(!item||typeof item!=='object'||!Object.hasOwn(item,'rc412Ref'))return;
      const ref=item.rc412Ref;
      try{rc414RefValidate(ref);}catch(e){warnings.push({record:d,itemIndex,reason:e.message||'设备配置引用格式异常'});return;}
      if(ref.projectKey!==String(d.projectKey||'')||liteByRef(ref.projectKey)!==r){warnings.push({record:d,itemIndex,reason:'配置引用所属项目键与台账项目键不一致，已停止追溯'});return;}
      const version=(store.rc412Configs||{})[ref.versionId]||null;
      const chainState=version
        ? (version.id===ref.versionId&&version.configId===ref.configId&&version.projectKey===ref.projectKey&&Number(version.ts)===Number(ref.ts)&&rc412Equal(version.data,ref.snapshot)?'verified':'mismatch')
        : 'snapshot-only';
      const group=groups.find(g=>g.versions.some(v=>v.configId===ref.configId));
      let headState='not-found';
      if(group){
        if(group.heads.length!==1)headState='parallel';
        else if(group.heads[0].id!==ref.versionId)headState=group.heads[0].archived?'archived-newer':'updated';
        else headState=group.heads[0].archived?'archived':'current';
      }
      items.push({record:d,item,itemIndex,ref,version,chainState,headState});
    });
  }
  return {items,warnings};
}
function rc414ConfigRefStatus(x){
  if(x.chainState==='mismatch')return '本机版本记录与票据快照不一致 · 待核对';
  if(x.chainState==='snapshot-only')return '本机未找到完整配置版本链 · 票据快照仍保留';
  if(x.headState==='parallel')return '当前配置存在并行版本 · 待核对';
  if(x.headState==='updated')return '配置已有新版本 · 本次历史引用保持不变';
  if(x.headState==='archived-newer')return '当前配置已归档 · 本次历史引用保持不变';
  if(x.headState==='archived')return '该配置已归档 · 历史引用保留';
  if(x.headState==='not-found')return '未找到配置历史分组 · 票据快照仍保留';
  return '配置版本链与票据快照一致';
}
function rc414ConfigRefSpec(s){
  if(s.type==='LED'){
    const c=rc412Calc(s);
    return [s.model,s.pitch?'P'+s.pitch:'',s.width+'×'+s.height+' mm/箱',s.px+'×'+s.py+' px/箱',s.cols+'×'+s.rows+' 箱',c?('总尺寸 '+c.width+'×'+c.height+' mm · '+c.px+'×'+c.py+' px'):''].filter(Boolean).join(' · ');
  }
  return [s.model,s.quantity?'配置数量 '+s.quantity:'',s.note].filter(Boolean).join(' · ');
}
function rc414ConfigEventsFor(r){
  return rc414ConfigRefsFor(r).items.map(x=>{
    const s=x.ref.snapshot,detail=rc414ConfigRefSpec(s),versionDate=new Date(x.ref.ts).toLocaleDateString();
    const text='【设备配置引用】'+(s.name||x.item.name||'设备配置')+(detail?' · '+detail:'')+(x.item.qty?' · 本次数量 '+x.item.qty:'')+' · 配置版本 '+versionDate;
    return {date:LG_ISO.test(String(x.record.date||''))?String(x.record.date):'',text,kind:'business',fix:false,ts:Number(x.record.ts)||Number(x.ref.ts)||0,sourceId:String(x.record.id),eventId:'configref:'+String(x.record.id)+':'+x.ref.versionId+':'+x.itemIndex,configRef:true,configStatus:x.chainState};
  });
}
function rc414TraceHTML(r){
  const result=rc414ConfigRefsFor(r),items=result.items.slice().sort((a,b)=>String(b.record.date||'').localeCompare(String(a.record.date||''))||(Number(b.record.ts)||0)-(Number(a.record.ts)||0));
  const warningHTML=result.warnings.map(w=>'<div class="rc414TraceWarn">'+esc(w.reason)+' · '+esc(w.record?.kind||'台账记录')+' #'+esc(w.record?.id||'—')+'</div>').join('');
  if(!items.length&&!result.warnings.length)return '<div class="rc414Trace"><div class="rc414TraceHead"><b>设备配置引用追溯</b><small>0 条 · 只读</small></div><div class="rc414TraceEmpty">暂无已确认的设备配置引用。历史手工台账不会自动补关联。</div></div>';
  const cards=items.map(x=>{
    const s=x.ref.snapshot,d=x.record,versionDate=new Date(x.ref.ts).toLocaleString();
    const spec=rc414ConfigRefSpec(s);
    return '<article class="rc414TraceItem"><div class="rc414TraceTop"><b>'+esc(s.name||x.item.name||'设备配置')+'</b><span>'+esc(d.date||'日期未填')+' · '+esc(d.kind||'台账记录')+'</span></div><div class="rc414TraceSpec">'+esc(spec||s.type||'设备配置')+'</div><div class="rc414TraceMeta">'+esc([x.item.qty?'本次数量 '+x.item.qty:'',d.waybill?'物流 '+d.waybill:'',d.party?'往来方 '+d.party:''].filter(Boolean).join(' · ')||'未填写数量或物流信息')+'</div><div class="rc414TraceFoot"><span title="'+esc(x.ref.versionId)+'">配置版本 '+esc(versionDate)+' · '+esc(x.ref.versionId.slice(-8))+'</span><em class="'+(x.chainState==='mismatch'?'warn':'')+'">'+esc(rc414ConfigRefStatus(x))+'</em></div><button type="button" class="btn sm ghost" data-lite-case="'+esc(d.id)+'">查看原台账记录 ›</button></article>';
  }).join('');
  return '<details class="rc414Trace"'+(items.length<=2?' open':'')+'><summary><span><b>设备配置引用追溯</b><small>'+items.length+' 条 · 只读，不推进项目状态</small></span><i>▾</i></summary><div class="rc414TraceList">'+cards+warningHTML+'</div></details>';
}

/* RC4.11: read-only business-event projection. No duplicated persisted progress rows. */
var rc411Index=null;
function rc411BuildIndex(rows){
  const index=new Map(), ids=new Map(), conflicts=new Set();
  for(const d of rows){const id=String(d.id||'');ids.set(id,(ids.get(id)||0)+1);}
  for(const d of rows){const id=String(d.id||'');if(!id||ids.get(id)!==1)continue;const link=liteLink(d);if(link.state!=='linked'||!link.project)continue;const k=liteRef(link.project);if(!k)continue;
    const history=liteHistory(d), entries=new Map();
    for(const e of history){if(!e||!e.action||!e.flowKind||!(LITE_EVENTS[e.flowKind]||[]).includes(e.action)&&!(e.action==='节点：'+e.node&&(RC4_NODES[e.flowKind]||[]).includes(e.node)))continue;
      if(e.projectKey&&liteByRef(e.projectKey)?.k!==k)continue;
      const eventId=String(e.id||'');if(!eventId)continue;const sig=JSON.stringify(e);if(entries.has(eventId)&&entries.get(eventId).sig!==sig)conflicts.add(id+'|'+eventId);else if(!entries.has(eventId))entries.set(eventId,{e,sig});
    }
    if(!index.has(k))index.set(k,[]);
    if(d.rc412Movement==='1'){const detail=[d.model,d.qty,d.waybill?'单号 '+d.waybill:''].filter(Boolean).join(' · ');index.get(k).push({date:LG_ISO.test(String(d.date||''))?d.date:'',text:'【设备往来】'+(d.kind||'记录')+(detail?' · '+detail:''),kind:'business',fix:['ret','fix'].includes(lgKindGroup(d.kind)),ts:Number(d.ts)||0,sourceId:id,eventId:'movement:'+id,action:'设备往来',flowKind:d.kind});}
    for(const [eventId,{e}] of entries){if(conflicts.has(id+'|'+eventId))continue;const date=LG_ISO.test(String(e.date||''))?String(e.date):'';
      const text='【'+e.flowKind+'】'+e.action.replace(/^节点：/,'')+(e.result?' · '+e.result:'');
      index.get(k).push({date,text,kind:'business',fix:['维修','返修'].includes(e.flowKind),ts:Number(e.ts)||0,sourceId:id,eventId,action:e.action,flowKind:e.flowKind});
    }
  }
  return {index,conflicts:conflicts.size};
}
function rc411EventsFor(r){if(!rc411Index)rc411Index=rc411BuildIndex(lgMerge('devices'));return rc411Index.index.get(liteRef(r))||[];}
function rc411DisplayEntries(r){return [...(r.entries||[]),...rc411EventsFor(r)];}
function rc411LatestDate(r){return [r.lastDate||'',...rc411EventsFor(r).map(e=>e.date)].filter(Boolean).sort().pop()||'';}
function rc411NextHint(r,rows){return rc420Hint(r,rows);}
function liteProjectRows(r){return lgMerge('devices').filter(d=>rc4ConfirmedKey(d)===liteRef(r));}
function liteSelectHTML(rec){const link=liteLink(rec);const ref=String(liteRef(liteByRef(rec.projectKey))||rec.projectKey||'');const label=link.state==='candidate'?'待确认：'+link.project.proj:link.state==='ambiguous'?'重名，请人工选择':link.state==='missing'?'原关联项目不可见':'未确认关联';const options=DATA.slice().sort((a,b)=>String(a.proj).localeCompare(String(b.proj),'zh-CN')).map(r=>'<option value="'+esc(liteRef(r))+'"'+(ref===liteRef(r)?' selected':'')+'>'+esc((r.noLabel||r.no||'无编号')+' · '+r.proj+' · '+(r.city||''))+'</option>').join('');return '<label class="lgFld span2 liteAssoc"><span>关联项目（可选）</span><select id="liteProjectSelect" aria-label="关联项目"><option value=""'+(!ref&&String(rec.projectUnlinked||'')!=='1'?' selected':'')+'>'+esc(label)+'</option><option value="__none"'+(String(rec.projectUnlinked||'')==='1'?' selected':'')+'>明确不关联项目</option>'+(ref&&!liteByRef(ref)?'<option selected value="'+esc(ref)+'">保留原关联（项目不可见）</option>':'')+options+'</select>'+(link.state==='candidate'?'<button type="button" class="btn sm ghost" id="liteConfirmCandidate" data-ref="'+esc(liteRef(link.project))+'">确认关联此项目</button>':'')+'</label>';}
function liteDrawerDraft(){return !!(rc412Draft||document.getElementById('drawer')?.classList.contains('on')&&(infoEditKey&&infoDirty||flowEditKey||String(document.getElementById('nText')?.value||'').trim()));}
function liteRememberDraft(){const t=document.getElementById('nText');if(curKey&&t&&document.getElementById('drawer')?.classList.contains('on')){if(t.value.trim())liteProgressDrafts.set(curKey,{text:t.value,date:document.getElementById('nDate')?.value,fix:!!document.getElementById('nFix')?.checked});else liteProgressDrafts.delete(curKey);}}
function liteScrollSnapshot(){return {view:ui.view,y:window.scrollY,x:document.getElementById('board')?.scrollLeft||0};}
function liteScrollRestore(s){if(!s)return;const token=++liteNavSeq;const apply=()=>{if(ui.view!==s.view||token!==liteNavSeq)return;window.scrollTo(0,s.y||0);if(s.view==='board')document.getElementById('board').scrollLeft=s.x||0;};requestAnimationFrame(apply);}
function liteProjectLedgerHTML(r){
 const rows=liteRef(r)?liteProjectRows(r):[],m=r.meta||{};
 const fact=(label,value)=>'<div class="pr152Fact"><span>'+esc(label)+'</span><b>'+esc(value||'未填写')+'</b></div>';
 const metrics=[['已关联',rows.length],['出货',rows.filter(d=>lgKindGroup(d.kind)==='out').length],['进货 / 收货',rows.filter(d=>lgKindGroup(d.kind)==='in').length],['维修 / 返修',rows.filter(d=>['ret','fix'].includes(lgKindGroup(d.kind))).length]];
 const summary='<div class="pr152Summary"><div class="pr152Facts">'+fact('当前阶段',r.stage)+fact('安装负责人',r.owner)+fact('计划进场',m.planStart||'待定')+fact('计划完成',m.planEnd||'待定')+fact('现场记录',imgList(r,'site').length+' 张')+fact('验收单',imgList(r,'sign').length+' 张')+'</div></div>';
 const cards=rows.map(d=>{
  const devices=rc414Items(d).map(i=>'<span class="pr152RowItem">'+esc(i.name||'设备未填')+'<b>'+esc(i.qty||'数量未填')+'</b></span>').join('');
  const bits=[d.waybill?'寄出 '+d.waybill:'',d.returnWaybill?'寄回 '+d.returnWaybill:'',d.party?'往来方 '+d.party:''].filter(Boolean);
  const status=rc420State(d).label||'查看';
  return '<button type="button" class="liteProjectRow pr152Row" data-lite-case="'+esc(d.id)+'"><span class="pr152RowMain"><span class="pr152RowTop"><b>'+esc(d.kind||'设备往来')+'</b><time>'+esc(d.date||'日期未填')+'</time></span><span class="pr152RowDevices">'+devices+'</span>'+(bits.length?'<small>'+esc(bits.join(' · '))+'</small>':'')+(d.note?'<small>'+esc(d.note)+'</small>':'')+'</span><span class="liteRowState">'+esc(status)+' ›</span></button>';
 }).join('');
 return '<section class="sec liteProjectLedger pr152Ledger"><h4><span class="hT">项目业务台账</span><i class="hRule"></i><span class="secN">'+rows.length+' 笔</span></h4>'+summary+rc419Install(r)
 +'<div class="pr152Flow"><div class="pr152SectionHead"><strong>设备往来记录</strong><small>仅已确认关联</small></div><div class="pr152Metrics">'+metrics.map(([label,n])=>'<div><span>'+esc(label)+'</span><b>'+n+'</b></div>').join('')+'</div><div class="liteProjectActions"><button class="btn sm primary" data-lite-addkind="出货">＋ 记录出货</button><button class="btn sm ghost" data-lite-addkind="进货">＋ 记录进货</button><button class="btn sm ghost" data-lite-addkind="维修">＋ 记录维修</button><button class="btn sm ghost" id="liteProjectAll">查看全部</button></div>'
 +'<div class="pr152Rows">'+(cards||'<div class="pr152Empty"><b>暂无已关联的设备往来</b><small>上方安装安排和配置仍可核对；独立台账不会自动归入本项目。</small></div>')+'</div></div>'
 +(entries130(r).length?actions130(r):'')+(rows.length?rc414TraceHTML(r):'')+'</section>';
}
function liteOpenProjectLedger(r,kind,id){if(lgEdit||liteDrawerDraft()){toast('请先保存或取消当前编辑');return;}liteReturn={snapshot:liteScrollSnapshot(),tab:rc43Tab,ref:liteRef(r),drawerY:document.getElementById('dBody')?.scrollTop||0};closeDrawer(true);liteProjectFilter=liteRef(r);ui.view='ledger';lgTab='devices';lgFilter='';lgDone='all';lgQ='';lgDateFrom='';lgDateTo='';liteDueOnly=false;lgOpen.clear();render();window.scrollTo(0,0);if(kind)lgStartAdd({date:todayStr(),kind,proj:r.proj,projectKey:liteRef(r)});else if(id)rc411LedgerOpen(id,false);}
function liteReturnProject(){if(lgEdit){toast('请先保存或取消台账编辑');return;}const s=liteReturn;liteReturn=null;liteProjectFilter='';if(!s){lgRenderBody();return;}ui.view=s.snapshot.view;render();liteScrollRestore(s.snapshot);const r=liteByRef(s.ref);if(r){rc45Navigate(r.idx,false,s.tab||'records');liteScrollRestore(s.snapshot);requestAnimationFrame(()=>{const d=document.getElementById('dBody');if(d)d.scrollTop=s.drawerY;});}}

const LG_ISO = /^\d{4}-\d{2}-\d{2}$/;

function lgExtra(){
  return (typeof RAW_EXTRA === 'undefined')
    ? {devices:[], stock:[], logistics:[], deviceNotes:[]}
    : RAW_EXTRA;
}
function lgTabOf(k){ return LG_TABS.filter(t=>t.k===k)[0] || LG_TABS[0]; }
function lgTabEditable(k){ return !!(lgTabOf(k || lgTab).edit); }
function lgNorm(s){ return String(s==null?'':s).replace(/[\s·・\-—_（）()店]/g,'').toLowerCase(); }

/* ---------- 覆盖层：读 / 初始化 ---------- */
function lgEmptyBucket(){ return {add:[], patch:{}, del:{}, pin:{}, done:{}, doneEvents:{}}; }
function lgBucket(tab, create){
  if(!store.ledger || typeof store.ledger !== 'object' || Array.isArray(store.ledger)){
    if(!create) return lgEmptyBucket();
    store.ledger = {};
  }
  let b = store.ledger[tab];
  if(!b || typeof b !== 'object' || Array.isArray(b)){
    if(!create) return lgEmptyBucket();
    b = store.ledger[tab] = lgEmptyBucket();
  }
  if(!Array.isArray(b.add)){ if(!create) return lgEmptyBucket(); b.add = []; }
  if(!b.patch || typeof b.patch !== 'object' || Array.isArray(b.patch)){ if(!create) return lgEmptyBucket(); b.patch = {}; }
  if(!b.del || typeof b.del !== 'object' || Array.isArray(b.del)){ if(!create) return lgEmptyBucket(); b.del = {}; }
  /* 置顶表 { 记录id: 置顶时间 }：老数据没有这个字段时补空表，避免读到 undefined */
  if(!b.pin || typeof b.pin !== 'object' || Array.isArray(b.pin)){ if(!create) return lgEmptyBucket(); b.pin = {}; }
  /* 完结表 { 记录id: 完结时间 }：和项目列表的「已完成」一个意思，老数据补空表 */
  if(!b.done || typeof b.done !== 'object' || Array.isArray(b.done)){ if(!create) return lgEmptyBucket(); b.done = {}; }
  return b;
}
function lgModCount(tab){
  const b = lgBucket(tab, false);
  return b.add.length + Object.keys(b.patch).length + Object.keys(b.del).length;
}
function lgBaseArr(tab){
  const E = lgExtra();
  return (tab === 'devices' ? (E.devices||[]) : (E.stock||[]));
}
function lgBaseRow(tab, id){
  const arr = lgBaseArr(tab);
  for(let i=0;i<arr.length;i++){
    const rid = 'r' + (arr[i].row != null ? arr[i].row : i);
    if(rid === String(id)) return arr[i];
  }
  return null;
}
/* 日期归一化：源表里混着「2026-01-21」和「6月26」两种写法，排序/筛选统一按 YYYY-MM-DD 比。
   只有月日没有年份的，按当前年份补（跨年数据请直接写成 YYYY-MM-DD）。 */
function lgDateKey(v){
  const s = String(v == null ? '' : v).trim();
  const p = n => String(n).padStart(2, '0');
  let m = s.match(/^(\d{4})[-\/.年](\d{1,2})[-\/.月](\d{1,2})/);
  if(m) return m[1] + '-' + p(m[2]) + '-' + p(m[3]);
  m = s.match(/^(\d{1,2})[月\/.\-](\d{1,2})/);
  if(m) return new Date().getFullYear() + '-' + p(m[1]) + '-' + p(m[2]);
  return '';
}

/* 合并：新增优先置顶 → 源表（应用 patch、剔除已删） */
function rc419AssociationAudit(rows,configs){const counts={linked:0,candidate:0,ambiguous:0,missing:0,unlinked:0,unmatched:0,duplicate:0,idCollision:0};const ids=new Map();for(const d of rows){const id=String(d.id||'');ids.set(id,(ids.get(id)||0)+1);}for(const d of rows){const id=String(d.id||'');if(!id||ids.get(id)!==1){counts.duplicate++;continue;}counts[liteLink(d).state]++;}const idAudit=lgLedgerIdAudit();counts.idCollision=idAudit.count;const versions=Object.values(configs||{});return {counts,idCollisions:idAudit.items,versions:versions.length,configIds:new Set(versions.map(v=>v.configId)).size,unresolvedVersions:versions.filter(v=>!liteByRef(v.projectKey)).length};}
function rc419ConfigImportNote(incoming,local){const localCount=Object.keys(local.rc412Configs||{}).length;if(!Object.hasOwn(incoming,'rc412Configs'))return '；此备份未包含结构化设备配置字段，本机已有 '+localCount+' 个配置版本将保留，不能据此确认完整配置迁移。';const n=Object.keys(incoming.rc412Configs||{}).length;return '；备份含 '+n+' 个设备配置版本，本机 '+localCount+' 个版本，按版本ID合并，不覆盖冲突内容。';}
/* RC4.12-dev12：底稿行ID（r+row）与本机新增记录ID分属不同命名空间。
   冲突记录只进入核对报告，不自动重编号、不覆盖底稿；正常台账列表不展示冲突新增行。 */
function lgLedgerIdAudit(ledger){
  const source=ledger||store.ledger||{},items=[];
  for(const tab of ['devices','stock']){
    const base=lgBaseArr(tab),baseMap=new Map();
    base.forEach((row,i)=>{const id='r'+(row.row!=null?row.row:i);if(!baseMap.has(id))baseMap.set(id,row);});
    const adds=Array.isArray(source[tab]?.add)?source[tab].add:[],groups=new Map();
    for(const row of adds){const id=String(row?.id||'');if(!id)continue;if(!groups.has(id))groups.set(id,[]);groups.get(id).push(row);}
    for(const [id,rows] of groups){
      if(baseMap.has(id)){
        const baseRow=baseMap.get(id);
        items.push({tab,id,reason:'新增记录ID占用原始底稿ID',base:{row:baseRow.row??null,proj:baseRow.proj||'',date:baseRow.date||''},add:rows.map(r=>({id:r.id,proj:r.proj||'',date:r.date||'',kind:r.kind||'',model:r.model||'',qty:r.qty||''}))});
      }
      if(rows.length>1){
        items.push({tab,id,reason:'本机新增记录内部ID重复',add:rows.map(r=>({id:r.id,proj:r.proj||'',date:r.date||'',kind:r.kind||'',model:r.model||'',qty:r.qty||''}))});
      }
    }
  }
  return {count:items.length,items};
}
function lgNewRecordId(tab){
  for(let i=0;i<64;i++){
    const id='n'+Date.now().toString(36)+Math.random().toString(36).slice(2,10);
    const bucket=lgBucket(tab,false),used=(bucket.add||[]).some(r=>String(r.id)===id)||!!lgBaseRow(tab,id);
    if(!used)return id;
  }
  throw Error('无法生成不冲突的台账记录ID，请稍后重试');
}
function lgMerge(tab){
  const b = lgBucket(tab, false);
  const out = [];
  const idAudit=lgLedgerIdAudit({[tab]:b});
  const blockedIds=new Set(idAudit.items.map(x=>String(x.id)));
  (b.add||[]).forEach(function(d){
    const id=String(d.id);
    if(blockedIds.has(id))return;
    out.push(Object.assign({}, d, {id:id, _new:true}));
  });
  lgBaseArr(tab).forEach(function(d, i){
    const id = 'r' + (d.row != null ? d.row : i);
    if(b.del && b.del[id]) return;
    const p = b.patch ? b.patch[id] : null;
    const rec = Object.assign({}, d, {id:id});
    if(p){
      Object.keys(p).forEach(function(k){ rec[k] = p[k]; });
      rec._edited = true;
    }
    out.push(rec);
  });
  /* 置顶 + 完结：与项目列表口径一致 —— 置顶排最前，未完结在前、已完结沉底，
     同组内保持原顺序 */
  const pinMap = b.pin || {}, doneMap = b.done || {};
  out.forEach(function(d, i){
    const id = String(d.id);
    d._pin = !!pinMap[id];
    d._done = !!doneMap[id];
    d._doneTs = Number(doneMap[id]) || 0;
    d._d = lgDateKey(d.date);
    d._ord = i;
  });
  out.sort(function(x, y){
    const px = x._pin ? 1 : 0, py = y._pin ? 1 : 0;
    if(px !== py) return py - px;
    const dx = tab==='devices'?0:x._done ? 1 : 0, dy = tab==='devices'?0:y._done ? 1 : 0;
    if(dx !== dy) return dx - dy;
    /* 日期排序：用户点了表头「日期」才生效；没有日期的始终沉底 */
    if(lgDateSort||tab==='devices'){
      const ax = x._d || '', ay = y._d || '';
      if(ax !== ay){
        if(!ax) return 1;
        if(!ay) return -1;
        return lgDateSort !== 'asc' ? (ax < ay ? 1 : -1) : (ax > ay ? 1 : -1);
      }
    }
    return x._ord - y._ord;
  });
  return out;
}

/* ---------- 关联项目（保守匹配，命中才给链接） ---------- */
function lgFindProj(name){const a=liteProjectMatches(name);return a.length===1?a[0]:null;}
function lgProjCell(value){
 const d=typeof value==='object'?value:{proj:value}, s=String(d.proj||'').trim(), link=liteLink(d), r=link.project;
 const linkedName=r&&link.state==='linked'&&r.proj!==s?'<small class="liteLinkHint">关联：'+esc(r.proj)+'</small>':'';
 const jump=r?'<button class="lgLink icon" data-lgopen="'+esc(r.idx)+'" title="'+esc(link.state==='candidate'?'名称唯一匹配，待确认关联':'打开关联项目')+'" aria-label="打开项目">↗</button>':'';
 const label=link.state==='candidate'?'待确认':link.state==='ambiguous'?'重名待核对':link.state==='missing'?'关联项目不可见':'';
 return '<td class="lgProj" title="'+esc(s)+'">'+(s?esc(s):'<span class="lgDash">—</span>')+jump+linkedName+(label?'<small class="liteLinkHint">'+label+'</small>':'')+'</td>';
}
function lgCell(v, cls){
  const s = String(v == null ? '' : v).trim();
  return '<td' + (cls ? ' class="' + cls + '"' : '') + (s ? ' title="' + esc(s) + '"' : '') + '>' +
    (s ? esc(s) : '<span class="lgDash">—</span>') + '</td>';
}
function lgDateCell(d){
  const s = String(d.date == null ? '' : d.date).trim();
  let tag = '';
  if(d._new) tag += '<i class="lgSrc add">新增</i>';
  else if(d._edited) tag += '<i class="lgSrc edit">已改</i>';
  if(d._done) tag += '<i class="lgSrc done">已完结</i>';
  return '<td class="lgDate" data-d="' + (d._d || '') + '">' + (s ? esc(s) : '<span class="lgDash">—</span>') + tag + '</td>';
}
function lgVoucherKey(id){ return 'lg:' + String(id || ''); }
function lgVoucherList(id){
  if(!id) return [];
  const k = lgVoucherKey(id);
  const rows = ((typeof IMGX !== 'undefined' && IMGX && IMGX[k] && IMGX[k].equip) || []);
  return rows.map(x => ({ id: x.id, src: x.data, cap: x.name || '单据凭证', pkey: k }));
}
function lgVoucherSectionHTML(id, editable){
  const list = lgVoucherList(id), sid = esc(String(id || ''));
  const cards = list.map((x, idx) =>
    '<div class="lgVoucherCard138" data-lgv-open="' + sid + '" data-lgv-idx="' + idx + '" title="' + esc(x.cap || '查看凭证原图') + '">' +
      '<img data-lgv-src="' + esc(x.src) + '" alt="' + esc(x.cap || '单据凭证') + '" loading="lazy" decoding="async">' +
      (editable && x.id != null ? '<button type="button" class="lgVoucherDel138" data-lgv-del="' + esc(String(x.id)) + '" data-lgv-rec="' + sid + '" title="移除此凭证" aria-label="移除此凭证">×</button>' : '') +
    '</div>'
  ).join('');
  return '<section class="lgVoucherSec138" data-lgv-drop="' + sid + '">' +
    '<div class="lgVoucherHead138">' +
      '<h5>单据凭证 <small>' + (list.length ? '已绑定 ' + list.length + ' 张（点击查看大图）' : (editable ? '上传或拖入图片' : '暂无凭证图')) + '</small></h5>' +
      (editable ? '<button type="button" class="btn sm" data-lgv-add="' + sid + '">＋ 上传凭证</button>' : '') +
    '</div>' +
    '<div class="lgVoucherGrid138">' + (cards || '<span class="lgVoucherEmpty138">可添加物流底单、发货单或维修照</span>') + '</div>' +
  '</section>';
}
async function lgUploadVouchers(id, files){
  if(!id || !files || !files.length) return;
  const {ok, errs} = checkFiles(files);
  if(!ok.length){ reportErrs(errs); return; }
  const pkey = lgVoucherKey(id);
  let existing = new Set();
  try{
    const all = await idbAll();
    all.filter(o => o.pkey === pkey && o.kind === 'equip').forEach(o => existing.add(o.sig || ((o.orig || o.name || '') + '|' + (o.size || 0))));
  }catch(e){}
  const uniq = [], dup = [], seen = new Set();
  ok.forEach(f => {
    const g = sigOf(f);
    if(existing.has(g) || seen.has(g)){ dup.push(f); return; }
    seen.add(g); uniq.push(f);
  });
  if(!uniq.length){ toast('这 ' + dup.length + ' 张凭证已存在，未重复上传'); return; }
  let n = 0, fail = 0;
  for(const f of uniq){
    try{
      const o = await shrink(f);
      const nm = (f.name || '单据凭证').replace(/\.[^.]+$/, '') || '单据凭证';
      await idbAdd({ pkey, kind: 'equip', name: nm, orig: (f.__orig || f.name || nm), size: f.size, sig: sigOf(f), data: o.data, ts: Date.now() });
      n++;
    }catch(e){ fail++; }
  }
  await reloadImgs();
  setSaveState(true);
  try{ markSyncDirty(); }catch(e){}
  if(lgEdit && String(lgEdit.id) === String(id)) lgEdit.draft = lgReadForm();
  lgRenderBody();
  let msg = '已绑定 ' + n + ' 张单据凭证';
  if(dup.length) msg += '，跳过 ' + dup.length + ' 张重复';
  if(errs.length) msg += '，' + errs.length + ' 个不合格';
  if(fail) msg += '，' + fail + ' 张处理失败';
  toast(msg);
}
async function lgDeleteVoucher(recId, imgId){
  if(!await uiConfirm('确认移除这张单据凭证？', {title:'移除凭证', okText:'确认移除', danger:true})) return;
  try{
    let rec = null;
    try{
      const all = await idbAll();
      rec = all.find(o => o.id === Number(imgId)) || null;
    }catch(e){}
    let key136 = '';
    if(rec && typeof imageHash122 === 'function' && typeof removed136 !== 'undefined' && typeof syncState !== 'undefined'){
      try{ key136 = JSON.stringify([syncState.base, await imageHash122(rec)]); }catch(e){}
    }
    await idbDel(Number(imgId));
    if(key136) removed136.set(key136, (removed136.get(key136) || 0) + 1);
    await reloadImgs();
    setSaveState(true);
    try{ markSyncDirty(); }catch(e){}
    if(lgEdit && String(lgEdit.id) === String(recId)) lgEdit.draft = lgReadForm();
    lgRenderBody();
    toast('已移除凭证');
  }catch(e){ toast('移除失败：' + (e.message || e)); }
}
async function lgCleanupDraftVouchers(id){
  if(!id || typeof idbAll !== 'function') return;
  const pkey = lgVoucherKey(id);
  try{
    const all = await idbAll();
    const doomed = all.filter(o => o.pkey === pkey && o.kind === 'equip' && o.id != null);
    if(!doomed.length) return;
    for(const o of doomed) await idbDel(o.id);
    await reloadImgs();
  }catch(e){}
}
function lgHydrateVouchers(root, editable){
  if(!root) return;
  root.querySelectorAll('img[data-lgv-src]').forEach(img => {
    const src = img.dataset.lgvSrc;
    if(!src) return;
    if(typeof thumb122 === 'function'){
      thumb122(src).then(u => { if(img.isConnected) img.src = u; }).catch(() => { if(img.isConnected) img.alt = '凭证加载失败'; });
    }else{
      img.src = src;
    }
  });
  root.querySelectorAll('[data-lgv-open]').forEach(el => {
    el.onclick = ev => {
      if(ev.target.closest('[data-lgv-del]')) return;
      ev.stopPropagation();
      const list = lgVoucherList(el.dataset.lgvOpen);
      const item = list[Number(el.dataset.lgvIdx)];
      if(item && typeof openLB === 'function') openLB(item.src, item.cap || '单据凭证');
    };
  });
  if(!editable) return;
  root.querySelectorAll('[data-lgv-add]').forEach(btn => {
    btn.onclick = ev => {
      ev.stopPropagation();
      const id = btn.dataset.lgvAdd;
      pickImages(async files => { if(!files.length)return; const form=document.getElementById('lgForm'); if(form&&String(lgEdit?.id)===String(id))await window.pmRecognizeImages143?.(files,form); if(String(lgEdit?.id)===String(id))await lgUploadVouchers(id,files); });
    };
  });
  root.querySelectorAll('[data-lgv-del]').forEach(btn => {
    btn.onclick = ev => {
      ev.stopPropagation();
      lgDeleteVoucher(btn.dataset.lgvRec, btn.dataset.lgvDel);
    };
  });
  root.querySelectorAll('[data-lgv-drop]').forEach(zone => {
    let depth = 0;
    zone.addEventListener('dragenter', e => { e.preventDefault(); e.stopPropagation(); depth++; zone.classList.add('drag'); });
    zone.addEventListener('dragover', e => { e.preventDefault(); e.stopPropagation(); if(e.dataTransfer) e.dataTransfer.dropEffect = 'copy'; zone.classList.add('drag'); });
    zone.addEventListener('dragleave', e => { e.preventDefault(); e.stopPropagation(); depth--; if(depth <= 0){ depth = 0; zone.classList.remove('drag'); } });
    zone.addEventListener('drop', e => {
      e.preventDefault(); e.stopPropagation(); depth = 0; zone.classList.remove('drag');
      const files = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
      if(files.length){const id=zone.dataset.lgvDrop;const form=document.getElementById('lgForm');(async()=>{if(form&&String(lgEdit?.id)===String(id))await window.pmRecognizeImages143?.(files,form);if(String(lgEdit?.id)===String(id))await lgUploadVouchers(id,files)})();}
    });
  });
}
function lgTag(kind){
  const map = {'返修':'r','借用':'b','出货':'o','进货':'i','送样':'s','维修':'f','进货/入库':'i','正常出货':'o','返修收货':'r','维修出货':'f','收货':'i','入库':'i'};
  return '<span class="lgTag k-' + (map[kind] || 'x') + '">' + esc(kind || '—') + '</span>';
}
function lgHit(o, q){
  const norm=v=>String(v??'').normalize('NFKC').toLowerCase().trim();
  const raw=norm(q);
  if(!raw)return true;
  if(lgTab!=='devices')return Object.keys(o).some(k=>norm(o[k]).includes(raw));
  const confirmed=o.projectKey?liteByRef(o.projectKey):null;
  const inView=[confirmed?.proj||o.proj||o.party||o.model,o.date,o.kind,o.party,o.addr,
    o.note,o.rc412Carrier,o.waybill,o.returnWaybill,
    ...rc414Items(o).flatMap(x=>[x.name,x.qty])].map(norm);
  const bills=[o.waybill,o.returnWaybill].map(v=>norm(v).replace(/[\s-]+/g,''));
  return raw.split(/\s+/).every(q=>inView.some(v=>v.includes(q))||
    (/[a-z0-9]/i.test(q)&&/^[a-z0-9-]+$/i.test(q)&&bills.some(v=>v.includes(q.replace(/-/g,'')))));
}
/* 操作列：与项目列表同款四个按钮（顶 / 完结 / ＋ / ⋯），位置与样式完全复用 .acts */
function lgOpsCell(d){
  const pinned = !!d._pin, done = !!d._done;
  return '<td><div class="acts lgOps">' +
    '<button class="pin2' + (pinned ? ' on' : '') + '" data-lgpin="' + d.id + '"' +
      ' title="' + (pinned ? '取消置顶' : '置顶这条') + '" aria-label="' + (pinned ? '取消置顶' : '置顶') + '">顶</button>' +
    '<button class="fix2 done' + (done ? ' on' : '') + '" data-lgdone="' + d.id + '"' +
      ' title="' + (done ? '取消完结' : '标记完结') + '" aria-label="' + (done ? '取消完结' : '标记完结') + '">完</button>' +
    '<button class="add liteEdit" data-lgedit="' + esc(d.id) + '" title="编辑 / 跟进" aria-label="编辑 / 跟进">记</button>' +
    (lgTab==='devices'?'<button class="add rc4View" data-rc4-view="'+esc(d.id)+'" title="查看设备业务详情" aria-label="查看设备业务详情">'+(lgOpen.has(d.id)?'−':'详')+'</button>':'')+ '<button class="del2" data-lgmenu="' + d.id + '" aria-label="更多操作"' +
      ' title="更多：' + (lgTab === 'devices' ? '详情 / ' : '') + (lgTabEditable() ? '编辑 / 删除' : '仅查看') + '">⋯</button>' +
    '</div></td>';
}

/* 台账行尾「⋯」：和项目列表同一套模式，低频操作收进文字菜单，
   避免「编辑 / 删除」两个按钮常驻在窄列里挤成一团 */
function lgRowMenu(btn){
  document.querySelectorAll('.rowMenu').forEach(function(x){ x.remove(); });
  const id = btn.dataset.lgmenu;
  const tab = lgTab;
  const rec = lgMerge(tab).filter(function(d){ return String(d.id) === String(id); })[0];
  if(!rec) return;
  const m = document.createElement('div');
  m.className = 'rowMenu';
  m.innerHTML = (tab === 'devices' ? '<button data-act="view">' + (lgOpen.has(id) ? '收起详情' : '查看详情') + '</button>' : '') +
    (lgTabEditable() ? '<button data-act="edit">编辑记录…</button>' +
      '<button data-act="del" class="danger">删除记录</button>' : '');
  document.body.appendChild(m);
  const box = btn.getBoundingClientRect();
  const w = m.offsetWidth || 132;
  m.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, box.right - w)) + 'px';
  m.style.top = Math.max(6,box.bottom+4+m.offsetHeight>innerHeight-8?box.top-4-m.offsetHeight:box.bottom+4)+'px';
  const v = m.querySelector('[data-act="view"]');
  if(v) v.onclick = function(){
    m.remove();
    if(lgOpen.has(id)) lgOpen.delete(id); else lgOpen.add(id);
    lgRenderBody();
  };
  const e = m.querySelector('[data-act="edit"]');
  if(e) e.onclick = function(){
    m.remove();
    lgOpen.delete(id);
    lgEdit = {tab: tab, id: id, isNew: false, rec: rec};
    lgRenderBody();
    const first = document.querySelector('#lgForm [data-f]');
    if(first) first.focus();
  };
  const dl = m.querySelector('[data-act="del"]');
  if(dl) dl.onclick = function(){ m.remove(); lgDeleteRow(tab, id); };
  setTimeout(function(){
    const close = function(ev){ if(!m.contains(ev.target)){ m.remove(); document.removeEventListener('click', close); } };
    document.addEventListener('click', close);
  }, 0);
}

/* ---------- 行内编辑表单 ---------- */

/* Lite03: 业务事件仅在明确选择操作并保存后追加；旧结果及完结标记独立。 */
const LITE_EVENTS={ '出货':['记录发货','更新物流','确认到货','补充说明'], '返修':['记录寄出','维修跟进','记录寄回','确认收货','复测结果','补充说明'], '维修':['记录寄出','维修跟进','记录寄回','确认收货','复测结果','补充说明'], '借用':['记录借出','借用跟进','记录归还','补充说明'], '进货':['更新物流','确认到货','补充说明'], '送样':['记录寄出','客户反馈','补充说明'], '其他':['补充说明'] };
const RC4_NODES={'出货':['待发货','已发货','运输中','到货确认','签收完结'],'返修':['待寄出','已寄出','检测维修','已寄回','收货复测','完结'],'维修':['待安排','已安排','现场维修','测试确认','完结'],'借用':['待借出','已借出','使用中','待归还','归还确认'],'进货':['待收货','运输中','到货确认','验收完结'],'送样':['待送样','已寄出','客户确认','结果确认']};
function liteHistory(d){try{const a=JSON.parse(d?.liteHistory||'[]');return Array.isArray(a)?a.filter(x=>x&&typeof x==='object'):[];}catch(e){return [];}}
function liteLatest(d){const a=liteHistory(d);return a.length?a[a.length-1]:null;}
function rc4Node(d){return liteHistory(d).slice().reverse().find(e=>e.flowKind===d.kind&&RC4_NODES[d.kind]?.includes(e.node))||null;}
function liteLatestText(d){const e=liteLatest(d);return e?[e.action,e.result,e.qty?'本次 '+e.qty:'',e.batch?'批次 '+e.batch:''].filter(Boolean).join(' · '):'';}
function liteHistoryHTML(d){const a=liteHistory(d);if(!a.length)return '<div class="rc4Empty">暂无跟进履历，历史节点不会自动补录。</div>';return '<details class="liteHistory span2" open><summary>处理履历 · '+a.length+' 条</summary>'+a.slice().reverse().map(e=>'<div class="liteEventRow"><b>'+esc(e.date||'实际日期未填')+' · '+esc(e.action||'')+'</b><div>'+esc([e.result,e.bill?'物流 '+e.bill:'',e.party?'往来方 '+e.party:'',e.position?'位置 '+e.position:'',e.follow?'下次跟进 '+e.follow:'',e.batch?'批次 '+e.batch:'',e.qty?'本次数量 '+e.qty:''].filter(Boolean).join(' · ')||'已记录')+'</div></div>').join('')+'</details>';}
function rc4Steps(kind,selected,interactive){return (RC4_NODES[kind]||[]).map((n,i)=>'<'+(interactive?'button type="button" data-rc4-node="'+esc(n)+'"':'span')+' class="rc4Step'+(selected===n?' on':'')+'"><i>'+(i+1)+'</i>'+esc(n)+'</'+(interactive?'button':'span')+'>').join('');}
function rc4Detail(d,detail){const node=rc4Node(d);return '<div class="rc4Details"><section class="rc4Panel"><h4>设备业务凭证</h4><div class="lgDetail">'+(detail||'<span class="lgDash">暂无更多凭证</span>')+'</div></section>'+(RC4_NODES[d.kind]?'<section class="rc4Panel"><div class="rc4Header"><h4>'+esc(d.kind)+'业务流程 <span class="rc4State">'+esc(node?.node||'待补录')+'</span></h4></div><div class="rc4Steps">'+rc4Steps(d.kind,node?.node,false)+'</div><p class="rc4Hint">只确认真实节点，未知日期留空；业务节点不自动改变完结状态。</p>'+liteHistoryHTML(d)+'</section>':liteHistoryHTML(d))+'</div>';}
function liteEventHTML(d){const supported=!!LITE_EVENTS[d.kind];const action=d.__eventAction||'';const isNode=action.startsWith('节点：');return '<div class="liteEventBox span2" id="liteEventBox"'+(supported?'':' hidden')+'><div class="liteEventHead"><b>记录本次进展</b><small>选填 · 不强制推进状态</small></div><details class="rc4NodeBox" id="rc4NodeBox"'+(d.__rc4Professional||isNode?' open':'')+'><summary>专业业务流程 · '+esc(rc4Node(d)?.node||'待补录')+'</summary><div id="rc4Steps" class="rc4Steps">'+rc4Steps(d.kind,isNode?action.slice(3):'',true)+'</div><p class="rc4Hint">点击实际节点，保存后确认；无需依次补录。实际日期可留空。</p></details><label class="lgFld"><span>本次操作</span><select id="liteEventAction"><option value="">仅编辑资料（不新增履历）</option>'+[...(LITE_EVENTS[d.kind]||[]),...(RC4_NODES[d.kind]||[]).map(n=>'节点：'+n)].map(a=>'<option'+(action===a?' selected':'')+'>'+esc(a)+'</option>').join('')+'</select></label><div id="liteEventFields" class="liteFieldGrid"'+(action?'':' hidden')+'><label class="lgFld"><span>实际发生日期（选填）</span><input id="liteEventDate" type="date" value="'+esc(d.__eventDate||'')+'"></label><label class="lgFld"><span>本次物流单号（选填）</span><input id="liteEventBill" value="'+esc(d.__eventBill||'')+'"></label><label class="lgFld"><span>本次物流方向</span><select id="liteEventDirection">'+[['','不更新主物流字段'],['out','寄出 / 发货'],['back','寄回 / 归还']].map(([v,l])=>'<option value="'+v+'"'+(d.__eventDirection===v?' selected':'')+'>'+l+'</option>').join('')+'</select></label><label class="lgFld"><span>本次业务往来方（选填）</span><input id="liteEventParty" value="'+esc(d.__eventParty||'')+'"></label><label class="lgFld span2"><span>当前设备位置（选填）</span><input id="liteEventPosition" value="'+esc(d.__eventPosition||'')+'"></label><label class="lgFld span2"><span>本次跟进 / 处理结果 / 更正说明</span><textarea id="liteEventResult" rows="2">'+esc(d.__eventResult||'')+'</textarea></label><details class="liteMoreFields span2"'+(d.__eventBatch||d.__eventQty?' open':'')+'><summary>分批处理 · 按需启用</summary><div class="liteFieldGrid"><label class="lgFld"><span>批次名称</span><input id="liteEventBatch" placeholder="如 第1批" value="'+esc(d.__eventBatch||'')+'"></label><label class="lgFld"><span>本次数量及单位</span><input id="liteEventQty" placeholder="如 2张" value="'+esc(d.__eventQty||'')+'"></label></div><small>每次记录独立留存，不推算库存、剩余量或完结。</small></details></div></div>'+liteHistoryHTML(d);}
function liteEventBind(form){const kind=form.querySelector('[data-f=kind]'),box=form.querySelector('#liteEventBox'),sel=form.querySelector('#liteEventAction'),fields=form.querySelector('#liteEventFields'),steps=form.querySelector('#rc4Steps'),dir=form.querySelector('#liteEventDirection');if(!kind||!box||!sel||!fields)return;const sync=()=>{fields.hidden=!sel.value;steps.innerHTML=rc4Steps(kind.value,sel.value.startsWith('节点：')?sel.value.slice(3):'',true);};sel.addEventListener('change',sync);steps.addEventListener('click',e=>{const b=e.target.closest('[data-rc4-node]');if(!b)return;sel.value='节点：'+b.dataset.rc4Node;dir.value='';sel.dispatchEvent(new Event('change',{bubbles:true}));});kind.addEventListener('change',()=>{const prev=sel.value,choices=[...(LITE_EVENTS[kind.value]||[]),...(RC4_NODES[kind.value]||[]).map(n=>'节点：'+n)];box.hidden=!choices.length;sel.replaceChildren(new Option('仅编辑资料（不新增履历）',''),...choices.map(a=>new Option(a,a)));sel.value=choices.includes(prev)?prev:'';dir.value='';sync();});sync();}
function liteEventPrepare(vals,prev){const action=vals.__eventAction||'',node=action.startsWith('节点：')?action.slice(3):'',direction=vals.__eventDirection||'';const event={id:globalThis.crypto?.randomUUID?.()||('e'+Date.now()+Math.random().toString(36).slice(2)),ts:Date.now(),action,date:vals.__eventDate||'',bill:vals.__eventBill||'',result:vals.__eventResult||'',batch:vals.__eventBatch||'',qty:vals.__eventQty||'',party:vals.__eventParty||'',position:vals.__eventPosition||'',follow:vals.nextDate||'',flowKind:vals.kind,node,direction};for(const k of Object.keys(vals))if(k.startsWith('__event')||k==='__rc4Professional')delete vals[k];if(!action)return true;if(!(node?RC4_NODES[vals.kind]?.includes(node):(LITE_EVENTS[vals.kind]||[]).includes(action))||(event.date&&!LG_ISO.test(event.date))||!['','out','back'].includes(direction)){toast('请选择有效的业务操作及实际日期');return false;}let history;try{history=JSON.parse(prev?.liteHistory||'[]');if(!Array.isArray(history))throw Error();}catch(e){toast('原处理履历格式异常，请先备份核对');return false;}if(vals.projectKey)event.projectKey=vals.projectKey;history.push(event);vals.liteHistory=JSON.stringify(history);if(event.bill){const target=direction==='back'?'returnWaybill':direction==='out'?'waybill':!node&&action==='记录寄回'?'returnWaybill':!node&&['记录发货','记录寄出','更新物流'].includes(action)?'waybill':'';if(target)vals[target]=event.bill;}return true;}
function liteHistoryMerge(local,incoming){if(!local)return incoming;if(!incoming)return local;try{const a=JSON.parse(local),b=JSON.parse(incoming);if(!Array.isArray(a)||!Array.isArray(b))return local;const out=a.slice(),seen=new Set(a.map(e=>JSON.stringify(e)));for(const e of b){const k=JSON.stringify(e);if(!seen.has(k)){seen.add(k);out.push(e);}}out.sort((x,y)=>(Number(x?.ts)||0)-(Number(y?.ts)||0));return JSON.stringify(out);}catch(e){return local;}}

function lgFormHTML(tab, rec, isNew){
  if(tab==='devices')return rc414Form(rec,isNew);
  const F = LG_FIELDS[tab] || [];
  const renderFields = fields => fields.map(function(f){
    const raw = rec[f.k] == null ? '' : String(rec[f.k]);
    const cls = 'lgFld' + (f.span ? ' span2' : '');
    let input;
    if(f.type === 'select'){
      const opts = (f.opts || []).slice();
      if(raw && opts.indexOf(raw) < 0) opts.push(raw);
      input = '<select data-f="' + f.k + '">' + opts.map(function(o){
        return '<option' + (o === raw ? ' selected' : '') + '>' + esc(o) + '</option>';
      }).join('') + '</select>';
    }else if(f.type === 'textarea'){
      input = '<textarea data-f="' + f.k + '" rows="2">' + esc(raw) + '</textarea>';
    }else if(f.type === 'date'){
      const ok = LG_ISO.test(raw);
      input = '<input data-f="' + f.k + '" type="date" value="' + (ok ? esc(raw) : '') + '">' +
        (raw && !ok ? '<i class="lgFldRaw">原值 ' + esc(raw) + '（留空则保留）</i>' : '');
    }else{
      input = '<input data-f="' + f.k + '" type="text" value="' + esc(raw) + '">';
    }
    return '<label class="' + cls + '"><span>' + f.label + '</span>' + input + (f.k==='kind'&&raw.includes('�')?'<small class="rc4Hint">源文件类型乱码，请人工确认后修改。</small>':'') + '</label>';
  }).join('');
  const primary = rec.kind==='出货'?['kind','proj','date','party','waybill','nextAction','nextDate','result']:['kind','proj','date','model','qty','party','nextAction','nextDate','result'];
  const cells = tab === 'devices' ? renderFields(F.filter(f=>primary.includes(f.k))) + '<details class="liteMoreFields span2"><summary>物流、地址、原因与备注（按需填写）</summary><div class="liteFieldGrid">'+renderFields(F.filter(f=>!primary.includes(f.k)))+'</div></details>' : renderFields(F);
  return '<div class="lgForm" id="lgForm">' + (tab==='devices'?liteSelectHTML(rec)+'<div id="rc410ProjectContext" class="syncTip span2" aria-live="polite"></div>':'') + cells +
    '<div class="lgFormAct">' +
      '<button class="lgSave" data-lgsave="1">' + (isNew ? '新增这条' : '保存') + '</button>' +
      '<button class="lgCancel" data-lgcancel="1">取消</button>' +
      (isNew || tab==='devices' ? '' : '<button class="lgDelBtn" data-lgdelnow="1">删除</button>') +
      '<span class="lgFormHint">只改本机覆盖层，源表不动 · Esc 取消</span>' +
    '</div></div>';
}

function lgReadForm(){
  const box = document.getElementById('lgForm');
  const out = {};
  if(!box) return out;
  if(lgEdit?.tab==='devices')return rc414Read(box,lgEdit.rec||{},lgEdit.isNew);
  if(lgEdit?.quick && lgEdit.tab==='devices'){
    const rec=lgEdit.rec||{};
    for(const f of LG_FIELDS.devices)out[f.k]=rec[f.k]==null?'':String(rec[f.k]);
    out.projectKey=rec.projectKey||'';out.projectUnlinked=rec.projectUnlinked||'';
    for(const f of ['Action','Date','Bill','Result','Batch','Qty','Direction','Party','Position']){const el=box.querySelector('#liteEvent'+f);if(el)out['__event'+f]=String(el.value||'').trim();}
    return out;
  }
  (LG_FIELDS[(lgEdit||{}).tab] || []).forEach(function(f){
    const el = box.querySelector('[data-f="' + f.k + '"]');
    out[f.k] = el ? String(el.value).trim() : '';
  });
  for(const f of ['Action','Date','Bill','Result','Batch','Qty','Direction','Party','Position']){const el=box.querySelector('#liteEvent'+f);if(el)out['__event'+f]=String(el.value||'').trim();}
  const select=box.querySelector('#liteProjectSelect');if(select){out.projectKey=select.value==='__none'?'':select.value;out.projectUnlinked=select.value==='__none'?'1':'';}
  return out;
}
function lgBillKey141(value){
  return String(value||'').normalize('NFKC').replace(/[\s-]+/g,'').toUpperCase();
}
function lgDuplicate141(row,exclude){
  const keys=[row.waybill,row.returnWaybill].map(lgBillKey141).filter(Boolean);
  if(!keys.length)return null;
  return lgMerge('devices').find(d=>String(d.id)!==String(exclude)&&[d.waybill,d.returnWaybill].some(v=>keys.includes(lgBillKey141(v))));
}
function lgAllow141(row,exclude){
  const old=lgDuplicate141(row,exclude);
  return !old||confirm('单号已存在于 '+[old.date,old.proj,old.model].filter(Boolean).join(' · ')+'。同一包裹确需多笔登记时，点确定继续。');
}
function lgSaveForm(){
  if(!lgEdit || !document.getElementById('lgForm')) return;
  const tab = lgEdit.tab, isNew = lgEdit.isNew, id = String(lgEdit.id);
  if(isNew){
    const b=lgBucket(tab,false),base=lgBaseRow(tab,id),duplicate=(b.add||[]).some(r=>String(r.id)===id);
    if(base||duplicate){toast('新增记录ID与已有台账记录冲突，已阻止保存；请取消后重新新增。');return;}
  }
  let vals;try{vals=lgReadForm();if(tab==='devices')rc414Check(vals,isNew||lgEdit.rec?.rc412Movement==='1');}catch(e){toast(e.message);return;}
  if(lgEdit.quick&&(!vals.__eventAction||!(vals.__eventResult||vals.__eventBill||vals.__eventDate||vals.__eventAction.startsWith('节点：')||!['补充说明','维修跟进','更新物流','借用跟进','客户反馈'].includes(vals.__eventAction)))){toast('请选择实际进展并填写必要信息');return;}
  if(tab === 'devices' && !vals.proj && !vals.model && !vals.party){ toast('请至少填写项目、型号或进出方之一'); return; }
  if(tab==='devices'&&(isNew||['waybill','returnWaybill'].some(k=>lgBillKey141(vals[k])!==lgBillKey141(lgEdit.rec?.[k])))&&!lgAllow141(vals,id))return;
  const orig = isNew ? {} : (lgBaseRow(tab, id) || {});
  /* 日期非 ISO（如「6月26」）用 date 控件会显示空：留空即保留原值，避免丢失 */
  (LG_FIELDS[tab] || []).forEach(function(f){
    if(f.k === 'date' && !vals[f.k]){
      const prev = String((lgEdit.rec || orig || {})[f.k] || orig[f.k] || '');
      if(prev) vals[f.k] = prev;
    }
  });
  if(tab==='devices'){
    const prior=lgEdit.rec||orig, previous=liteLink(prior), next=liteByRef(vals.projectKey);
    if(vals.projectKey&&!next&&vals.projectKey!==prior.projectKey){toast('项目关联无法唯一识别，请重新选择');return;}
    if(previous.state==='linked'&&(liteHistory(prior).length||prior.rc412Movement==='1'||rc414Items(vals).some(i=>i.rc412Ref))&&(!next||liteRef(next)!==liteRef(previous.project))){toast('已有业务履历或设备配置引用，不能直接迁移或解除项目关联；请保留原记录并新建正确记录');return;}
    if(next){vals.projectKey=liteRef(next);if(isNew||!prior.proj)vals.proj=next.proj;else if(previous.state==='linked')vals.proj=prior.proj;vals.projectUnlinked='';}
  }
  const eventDraft=Object.assign({},vals);
  if(tab==='devices'&&!liteEventPrepare(vals,lgEdit.rec||orig))return;
  const b = lgBucket(tab, true);
  const beforeBucket=JSON.parse(JSON.stringify(b));
  if(isNew){
    b.add.unshift(Object.assign({id: id, ts: Date.now()}, vals));
  }else{
    /* 新增但还没同步的记录活在 b.add 里，patch 只对源表行（r 开头）生效。
       以前一律写 patch，导致「改新增记录」保存后表格不变 —— 直接改 add 本身。 */
    const ai = (b.add || []).findIndex(function(x){ return String(x.id) === String(id); });
    if(ai >= 0){
      const keep = b.add[ai];
      b.add[ai] = Object.assign({}, keep, vals, {id: keep.id, ts: keep.ts});
    }else{
      const diff = {};
      Object.keys(vals).forEach(function(k){
        if(String(orig[k] == null ? '' : orig[k]) !== String(vals[k] == null ? '' : vals[k])) diff[k] = vals[k];
      });
      const nextPatch = Object.assign({}, b.patch[id] || {});
      Object.keys(vals).forEach(k=>delete nextPatch[k]); Object.assign(nextPatch,diff);
      if(Object.keys(nextPatch).length) b.patch[id] = nextPatch; else delete b.patch[id];
    }
  }
  const pendingEdit=lgEdit; lgEdit = null;
  /* saveStore 会返回 false（本地存储不可用/写不进去）时不能再报「已保存」，
     否则用户以为记上了，刷新就没了。 */
  const wrote = (typeof saveStore === 'function') ? saveStore() : true;
  if(!wrote){store.ledger[tab]=beforeBucket;lgEdit=pendingEdit;lgEdit.draft=eventDraft;lgRenderBody();
    toast('保存失败，已保留编辑内容，请备份或重试');
  }else{
    if(tab==='devices'){lgOpen.clear();lgOpen.add(id);}lgRenderBody();toast(isNew ? '已新增 1 条记录' : '已保存');
  }
}
/* 台账置顶：与项目列表的「顶」同一套心智——置顶的排最前，不改变数据本身 */
function lgTogglePin(tab, id){
  const b = lgBucket(tab, true);
  b.pin = b.pin || {};
  const k = String(id);
  const oldPin=b.pin[k];const on = !oldPin;
  if(on) b.pin[k] = Date.now(); else delete b.pin[k];
  if(!saveStore()){if(on)delete b.pin[k];else b.pin[k]=oldPin;lgRenderBody();toast('置顶状态未保存');return;}
  lgRenderBody();
  toast(on ? '已置顶' : '已取消置顶');
}
/* 完结 / 取消完结：跟项目列表「已完成」同一含义，只改状态，不动记录内容 */
function lgToggleDone(tab,id,{repairOnly=false}={}){if(tab==='devices'){if(!repairOnly)return toast('设备往来不设完结状态');const x=computeRepairBalances149(lgMerge('devices')).byId.get(String(id));if(!x?.isRet||!['pending_close','closed'].includes(x.status))return toast('请先核对返修余额');}const before=l5Clone(store.ledger);const b=lgBucket(tab,true),k=String(id),on=!b.done[k];b.doneEvents=b.doneEvents||{};const ts=Math.max(Date.now(),Number(b.doneEvents[k]?.ts||0)+1,Number(b.done[k]||0)+1);b.doneEvents[k]={on,ts};if(on)b.done[k]=ts;else delete b.done[k];if(!saveStore()){store.ledger=before;lgRenderBody();toast('完结状态未保存');return;}if(on)burst113();lgRenderBody();toast(on?'已标记完结':'已取消完结');}

function lgDeleteRow(tab, id){
  const b = lgBucket(tab, true);
  const snap = JSON.parse(JSON.stringify(b));
  const isNew = String(id).charAt(0) === 'n';
  if(isNew){ b.add = b.add.filter(function(x){ return String(x.id) !== String(id); }); b.del[String(id)]=Date.now(); }
  else { b.del[id] = 1; delete b.patch[id]; }
  lgEdit = null;
  if(!saveStore()){store.ledger[tab]=snap;lgRenderBody();toast('删除未保存');return;}
  lgRenderBody();
  toast('已删除 1 条记录', {label:'撤销', fn:function(){
    store.ledger[tab] = snap;
    if(typeof saveStore === 'function') saveStore();
    lgRenderBody();
  }});
}
async function lgResetTab(tab){
  const n = lgModCount(tab);
  if(!n){ toast('本表没有本机改动'); return; }
  if(!await uiConfirm('还原会移除本表新增、编辑和删除记录。请先导出备份，确定继续？')) return;
  const snap = lgBucket(tab, true);
  const copy = JSON.parse(JSON.stringify(snap));
  /* 「还原改动」只还原数据（新增/修改/删除）；置顶和完结是状态标记，不能跟着被清掉 */
  const keepPin = JSON.parse(JSON.stringify(snap.pin || {}));
  const keepDone = JSON.parse(JSON.stringify(snap.done || {}));
  store.ledger[tab] = lgEmptyBucket();
  store.ledger[tab].pin = keepPin;
  store.ledger[tab].done = keepDone;
  store.ledger[tab].doneEvents = l5Clone(snap.doneEvents||{});
  lgEdit = null;
  if(!saveStore()){store.ledger[tab]=copy;lgRenderBody();toast('还原未保存');return;}
  lgRenderBody();
  toast('已还原 ' + n + ' 处改动', {label:'撤销', fn:function(){
    store.ledger[tab] = copy;
    if(typeof saveStore === 'function') saveStore();
    lgRenderBody();
  }});
}

/* 备份恢复：台账按「表 + 记录 id」合并 —— 本机新增的追加、字段改动本机优先、
   置顶 / 完结按时间取较新一份。不合并就等于恢复一次把台账改动和完结状态全丢了 */
function l5Conflict(path,local,incoming,source){const list=store.lite05Conflicts=store.lite05Conflicts||[];const item={path,local:l5Clone(local),incoming:l5Clone(incoming),source:source||'',ts:Date.now()};if(!list.some(x=>x.path===path&&l5Eq(x.local,local)&&l5Eq(x.incoming,incoming)))list.push(item);}
function l5Fields(a,b,path,source){const out=l5Clone(a||{});for(const [k,v] of Object.entries(b||{})){if(!Object.hasOwn(out,k)){out[k]=l5Clone(v);continue;}if(l5Eq(out[k],v))continue;if(k==='liteHistory'){const merged=liteHistoryMerge(out[k],v);l5Conflict(path+'.'+k,out[k],v,source);out[k]=merged;continue;}if(k==='rp149Events'){const merged=typeof mergeRepairEvents149==='function'?mergeRepairEvents149(out[k],v):out[k];l5Conflict(path+'.'+k,out[k],v,source);out[k]=merged;continue;}l5Conflict(path+'.'+k,out[k],v,source);}return out;}
function lgMergeImport(src,source){if(!src)return 0;let n=0;for(const [tab,s] of Object.entries(src)){const d=lgBucket(tab,true);d.doneEvents=d.doneEvents||{};const duplicates=new Set([...lgLedgerIdAudit({[tab]:s}).items,...lgLedgerIdAudit({[tab]:d}).items].map(x=>x.id));
 const safe={...s};
 for(const key of ['patch','del','pin','done','doneEvents']){
   safe[key]={...(s[key]||{})};
   for(const id of duplicates)if(Object.hasOwn(safe[key],id)){
     l5Conflict('ledger.'+tab+'.idCollision.'+id+'.'+key,d[key]?.[id]??null,safe[key][id],source);
     delete safe[key][id];
   }
 }
for(const r of s.add||[]){
 if(duplicates.has(String(r.id))){l5Conflict('ledger.'+tab+'.idCollision.'+r.id,{source:'导入ID冲突，已隔离'},r,source);continue;}
 const rid=String(r.id||''),base=lgBaseRow(tab,rid);
 if(base){l5Conflict('ledger.'+tab+'.idCollision.'+rid,{id:rid,source:'原始底稿',row:base.row??null,proj:base.proj||'',date:base.date||''},r,source);continue;}
 const same=d.add.filter(x=>String(x.id)===rid);
 if(same.length>1){l5Conflict('ledger.'+tab+'.idCollision.'+rid,{id:rid,source:'本机新增记录',count:same.length},r,source);continue;}
 const i=d.add.findIndex(x=>String(x.id)===rid);if(i<0){if(d.del[rid]){l5Conflict('ledger.'+tab+'.deleted.'+rid,d.del[rid],r,source);continue;}d.add.push(l5Clone(r));n++;}else{d.add[i]=l5Fields(d.add[i],r,'ledger.'+tab+'.add.'+rid,source);}}
 for(const [id,v] of Object.entries(safe.patch||{}))d.patch[id]=l5Fields(d.patch[id],v,'ledger.'+tab+'.patch.'+id,source);
 for(const [id,v] of Object.entries(safe.del||{})){if(!d.del[id])l5Conflict('ledger.'+tab+'.del.'+id,null,v,source);}
 for(const [id,v] of Object.entries(safe.pin||{})){if(!Object.hasOwn(d.pin,id))d.pin[id]=v;else if(!l5Eq(d.pin[id],v))l5Conflict('ledger.'+tab+'.pin.'+id,d.pin[id],v,source);}
 const events={};for(const [id,t] of Object.entries(safe.done||{}))if(Number(t)>0)events[id]={on:true,ts:Number(t)};for(const [id,e] of Object.entries(safe.doneEvents||{}))if(!events[id]||e.ts>=events[id].ts)events[id]=e;
 for(const [id,e] of Object.entries(events)){const cur=d.doneEvents[id]||(d.done[id]?{on:true,ts:Number(d.done[id])}:null);if(!cur||e.ts>cur.ts){if(cur&&cur.on!==e.on)l5Conflict('ledger.'+tab+'.done.'+id,cur,e,source);d.doneEvents[id]=l5Clone(e);if(e.on)d.done[id]=e.ts;else delete d.done[id];n++;}else if(!l5Eq(cur,e))l5Conflict('ledger.'+tab+'.done.'+id,cur,e,source);}
 }return n;}
function l5MergeStore(o,source){
 const idmap=new Map(store.projects.map(p=>[p._id,p]));for(const p of o.projects||[]){const q=idmap.get(p._id);if(q&&(q.no!==p.no||q.proj!==p.proj))throw Error('同一项目ID对应不同名称或编号：L'+p._id+'，请先人工核对原备份');}
 for(const [k,v] of Object.entries(o.logs||{})){const a=store.logs[k]||[],seen=new Set(a.map(x=>logSig(x.date,x.text)));for(const e of v){const sig=logSig(e.date,e.text);if(!seen.has(sig)){a.push(l5Clone(e));seen.add(sig);}else{const q=a.find(x=>logSig(x.date,x.text)===sig);if(!l5Eq(q,e))l5Conflict('logs.'+k+'.'+sig,q,e,source);}}store.logs[k]=a;}
 for(const k of ['stage','repair','rename','brand'])store[k]=l5Fields(store[k],o[k],k,source);
 for(const k of ['meta','fields','mark'])for(const [id,v] of Object.entries(o[k]||{}))store[k][id]=l5Fields(store[k][id],v,k+'.'+id,source);
 for(const p of o.projects||[]){const i=store.projects.findIndex(x=>x._id===p._id);if(i<0){if((store.trash||[]).some(t=>t.k==='L'+p._id)||(store.purged||[]).includes('L'+p._id)){l5Conflict('projects.deleted.L'+p._id,null,p,source);continue;}store.projects.push(l5Clone(p));}else store.projects[i]=l5Fields(store.projects[i],p,'projects.L'+p._id,source);}
 store.seq=Math.max(store.seq||0,o.seq||0,...store.projects.map(p=>p._id));
 // Destructive import instructions require manual review; never silently hide current records.
 for(const k of ['trash','purged','deleted'])for(const v of o[k]||[])if(!(store[k]||[]).some(x=>l5Eq(x,v)))l5Conflict(k,null,v,source);
 for(const k of ['hideImgs','logDel'])for(const [id,values] of Object.entries(o[k]||{}))for(const v of values)if(!(store[k][id]||[]).includes(v))l5Conflict(k+'.'+id,null,v,source);
 lgMergeImport(o.ledger,source);
 store.rc412Configs=rc412Merge(store.rc412Configs,o.rc412Configs);
 for(const c of o.lite05Conflicts||[])if(l5Obj(c)&&typeof c.path==='string')l5Conflict(c.path,c.local,c.incoming,c.source||source);
 for(const k of Object.keys(o))if(!['logs','stage','repair','rename','brand','meta','fields','mark','projects','seq','trash','purged','deleted','hideImgs','logDel','ledger','lite05Conflicts','rc412Configs'].includes(k)){if(!Object.hasOwn(store,k))store[k]=l5Clone(o[k]);else if(!l5Eq(store[k],o[k]))l5Conflict(k,store[k],o[k],source);}
}

/* 当前台账子页是否可编辑（物流发货是源表快照，只读） */
function lgEditable(){
  const t = LG_TABS.filter(function(x){ return x.k === lgTab; })[0];
  return !(t && t.edit === false);
}

/* ---------- 外壳 / 工具栏（与项目列表同一套 toolbar / chips / btn 组件） ---------- */
function lgShellHTML(){
  return '<div class="lgWrap">' +
    '<section class="lgSlip150">' +
      '<div id="liteProjectScope" class="liteProjectScope lgSlipProject150" hidden></div>' +
      '<div class="lgSlipTop150">' +
        '<div class="kpis lgSlipCols150" id="lgKpis"></div>' +
        '<div class="lgSlipActs150">' +
          '<span class="scopeNow lgSlipScope150" id="lgScope"></span>' +
          '<button type="button" class="btn sm ghost lgSlipBtn150" id="lgCsv" title="导出本表为 CSV">导出</button>' +
          '<button type="button" class="btn sm lgSlipAdd150" id="lgAdd" title="新增一条设备进出记录">＋ 记一笔</button>' +
          '<div class="lgSlipMoreWrap150">' +
            '<button type="button" class="btn sm ghost lgSlipMoreBtn150" id="lgMoreBtn" aria-expanded="false" title="更多操作与说明">⋯</button>' +
            '<div class="lgSlipMenu150" id="lgMoreMenu" hidden>' +
              '<button type="button" class="lgSlipMenuItem150" id="lgFootBtn" aria-expanded="false"><span>数据来源与同步说明</span><span>▾</span></button>' +
              '<div class="lgFootMore lgSlipInfo150" id="lgFootMore" hidden>' +
                '底稿来自源表「设备 进出」工作表。<br>' +
                '· 改动写在本机覆盖层，源表不动，随时「还原改动」。<br>' +
                '· 本机保存；云同步按需开启，与项目数据一起进入「导出备份」和单文件。' +
              '</div>' +
              '<div class="lgSlipMenuDiv150"></div>' +
              '<button type="button" class="lgSlipMenuItem150 danger" id="lgReset" title="还原本表的全部改动">还原改动</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="lgSlipTear150" aria-hidden="true"></div>' +
      '<div class="toolbar lgSlipBottom150">' +
        '<div class="search lgSlipSearch150">' +
          '<span class="ico" aria-hidden="true"><svg fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="1.5" viewBox="0 0 16 16">' +
            '<circle cx="7" cy="7" r="4.1"/><path d="M10.2 10.2 13.3 13.3"/></svg></span>' +
          '<input id="lgQ" type="text" placeholder="搜索项目、设备、单号、往来方…">' +
          '<button type="button" class="lgSlipClearQ150" id="lgClearQ" title="清空搜索" hidden>×</button>' +
        '</div>' +
        '<div class="chips lgSlipChips150" id="lgKindChips"></div>' +
        '<div class="lgSlipFilters150">' +
          '<button type="button" class="btn sm ghost liteDueBtn" id="liteDue">到期跟进</button>' +
          '<button type="button" class="btn sm ghost lgSlipDate150" id="liteDate">日期</button>' +
          '<select class="f" id="lgDone" title="按完结状态筛选">' +
            '<option value="all">全部状态</option>' +
            '<option value="open">未完结</option>' +
            '<option value="done">已完结</option>' +
          '</select>' +
          '<button type="button" class="btn sm ghost lgSlipResetF150" id="lgSlipResetF" hidden>清空筛选</button>' +
        '</div>' +
      '</div>' +
    '</section>' +
    '<div class="lgBody" id="lgBody"></div>' +
  '</div>';
}
function lgFilterOptions(tab){
  const rows = lgMerge(tab);
  if(tab === 'devices') return Array.from(new Set(rows.map(function(d){ return d.kind; }).filter(Boolean)));
  if(tab === 'stock')   return Array.from(new Set(rows.map(function(d){ return d.place; }).filter(Boolean)));
  return (lgExtra().logistics || []).map(function(g, i){ return String(i + 1); });
}
function lgLabel(v){
  if(lgTab === 'logistics'){
    const g = (lgExtra().logistics || [])[Number(v) - 1];
    return '第 ' + v + ' 组 · ' + (g && g.addr ? g.addr.slice(0, 16) + '…' : '');
  }
  return v;
}

/* ---------- 主体渲染 ---------- */
function rc420Actions(kind){
 const g=lgKindGroup(kind);
 if(g==='out')return ['记录发货','更新物流','确认到货'];
 if(g==='ret'||g==='fix')return ['记录寄出','维修跟进','记录寄回','确认收货','复测结果','节点：完结'];
 if(g==='in')return ['更新物流','确认入库'];
 return [];
}
function rc420Day(s){
 if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s||''))return false;
 const t=new Date(s+'T00:00:00Z');return !isNaN(t)&&t.toISOString().slice(0,10)===s;
}
function rc420State(d){
 const g=lgKindGroup(d.kind),repair=(g==='ret'||g==='fix'),seen=new Map();
 let event=null,conflict=false;
 for(const e of liteHistory(d)){
  if(!e.id||e.flowKind!==d.kind||e.projectKey&&e.projectKey!==d.projectKey)continue;
  const sig=JSON.stringify(scCanon(e));
  if(seen.has(e.id)&&seen.get(e.id)!==sig)conflict=true;
  seen.set(e.id,sig);
  if(!rc420Actions(d.kind).includes(e.action)&&!(e.node&&e.action==='节点：'+e.node&&RC4_NODES[d.kind]?.includes(e.node)))continue;
  if(e.action==='节点：完结'&&e.node!=='完结')continue;
  if(!event||String(e.date||'')>String(event.date||'')||e.date===event.date&&Number(e.ts)>Number(event.ts))event=e;
 }
 const action=conflict?'':event?.action||'';
 const closed=repair&&!conflict&&!!(d._done||action==='节点：完结');
 const arrived=(g==='out'&&['确认到货','节点：到货确认','节点：签收完结'].includes(action))||(g==='in'&&['确认入库','确认到货','节点：到货确认','节点：验收完结'].includes(action));
 const label=conflict?'履历待核对':closed?'维修已完结':arrived?(g==='in'?'已确认入库':'已确认到货'):({'记录发货':'已发货','更新物流':'物流更新','记录寄出':'已寄出','记录寄回':'已寄回','确认收货':'已收货','确认入库':'已入库','复测结果':'已记录复测'})[action]||action.replace(/^节点：/,'')||(g==='out'?'出货记录':g==='in'?'进货记录':g==='ret'?'返修收货':g==='fix'?'维修出货':'');
 return {label,closed,arrived,repair,conflict,follow:!closed&&!arrived&&!conflict&&rc420Day(d.nextDate)?d.nextDate:''};
}
function rc420Editor(d){
 const acts=rc420Actions(d.kind||'出货');
 return '<section class="r20editor" '+(acts.length?'':'hidden')+'><label>本次进展<select data-r20-action><option value="">仅保存资料</option>'+acts.map(a=>'<option value="'+esc(a)+'" '+(d.__eventAction===a?'selected':'')+'>'+esc(a==='节点：完结'?'确认维修完结':a)+'</option>').join('')+'</select></label><label>实际日期<input type="date" data-r20-date value="'+esc(d.__eventDate||'')+'"></label><label>下次跟进<input type="date" data-r20-next value="'+esc(d.nextDate||'')+'"></label></section>';
}
function rc420Bind(form){
 const kind=form.querySelector('[data-f="kind"]'),box=form.querySelector('.r20editor');
 if(!kind||!box)return;
 kind.addEventListener('change',()=>{
  const sel=box.querySelector('[data-r20-action]'),acts=rc420Actions(kind.value);
  box.hidden=!acts.length;sel.replaceChildren(new Option('仅保存资料',''));
  for(const a of acts)sel.add(new Option(a==='节点：完结'?'确认维修完结':a,a));
  box.querySelector('[data-r20-date]').value='';
  if(lgEdit)lgEdit.draft=lgReadForm();
 });
}
function rc420Read(box,out,prior){
 const section=box.querySelector('.r20editor');if(!section||section.hidden)return;
 out.__eventAction=section.querySelector('[data-r20-action]').value;
 out.__eventDate=section.querySelector('[data-r20-date]').value;
 const next=section.querySelector('[data-r20-next]').value;
 if(next||rc420Day(prior.nextDate))out.nextDate=next;
}
function rc420Hint(r,rows){
 const stats=rows.map(rc420State),fix=stats.filter(s=>s.repair&&!s.closed&&!s.conflict).length;
 const ship=rows.filter(d=>lgKindGroup(d.kind)==='out').length,received=stats.filter(s=>s.arrived).length;
 return [fix?'维修跟进 '+fix+' 笔':'',ship?'出货 '+ship+' 笔 · 已确认到货 '+received+' 笔':'',stats.some(s=>s.conflict)?'履历待核对':''].filter(Boolean).join('　');
}

function liteIsDue(d){const day=rc420State(d).follow;return !!day&&day<=todayStr();}
function liteLedgerDue(){ return lgMerge('devices').filter(liteIsDue).sort((a,b)=>String(a.nextDate).localeCompare(String(b.nextDate))); }
function liteActionText(d){ return [d.nextDate ? '跟进 '+d.nextDate : '', d.nextAction||''].filter(Boolean).join(' · '); }
function liteEditRow(id,professional=false){
  if(lgEdit){toast('请先完成当前编辑');return;}
  const rec=lgMerge(lgTab).find(d=>String(d.id)===String(id)); if(!rec) return;
  lgOpen.clear(); lgOpen.add(String(id)); lgEdit={tab:lgTab,id:String(id),isNew:false,rec,professional,quick:false}; lgRenderBody();
  const el=document.getElementById('lgForm'); if(el) el.scrollIntoView({block:'nearest'});
}
function liteWorkbenchDevices(){const rows=lgMerge('devices');return '<div class="wbCard liteDeviceWork" style="margin-top:12px"><div class="wbCardH"><h3>设备往来</h3><button class="btn sm ghost" data-lite-device="all">'+rows.length+' 笔 · 查看台账</button></div>'+rows.slice(0,5).map(d=>'<button class="wbTd" data-lite-device="'+esc(d.id)+'"><span class="wbTdN">'+esc(d.proj||d.party||'设备记录')+'</span><span class="wbTdS">'+esc([d.kind,d.model,d.qty].filter(Boolean).join(' · '))+'</span><span class="wbTdD">'+esc(d.date||'')+'</span></button>').join('')+'</div>';}
function liteOpenDevice(id){
 if(lgEdit||liteDrawerDraft()){toast('请先完成当前编辑');return;}liteViewScroll[ui.view]=liteScrollSnapshot();liteProjectFilter='';liteReturn=null;ui.view='ledger'; lgTab='devices'; lgFilter=''; lgDone='all'; lgQ=''; lgDone='all'; lgDateFrom='';lgDateTo='';liteDueOnly=false; lgEdit=null; lgOpen.clear(); render();
 const q=document.getElementById('lgQ');if(q)q.value=''; if(id!=='all')rc411LedgerOpen(id,false);
}
function rc411LedgerTitle(d,on){const l=liteLink(d),r=l.project;const name=r&&l.state==='linked'?r.proj:d.proj||d.model||d.party||'未命名记录';const hint=l.state==='candidate'?'待确认关联':l.state==='ambiguous'?'重名待核对':l.state==='missing'?'关联不可见':'';return '<td class="lgProj rc411LgTitle"><button type="button" class="rc411LgToggle" data-lgexpand="'+esc(d.id)+'" aria-expanded="'+String(on)+'"><span>'+esc(name)+'</span><i aria-hidden="true">'+(on?'⌃':'⌄')+'</i></button>'+(hint?'<small class="liteLinkHint">'+esc(hint)+'</small>':'')+'</td>';}
function rc411LedgerActions(d){const l=liteLink(d);return '<div class="rc411LgActions"><div class="rc411LgActionMain"><button type="button" class="btn sm primary" data-rc4-flow="'+esc(d.id)+'">＋ 追加进展</button><button type="button" class="btn sm" data-lgedit="'+esc(d.id)+'">编辑资料</button><button type="button" class="btn sm" data-lgdone="'+esc(d.id)+'">'+(d._done?'取消完结':'标记完结')+'</button><button type="button" class="btn sm" data-lgpin="'+esc(d.id)+'">'+(d._pin?'取消置顶':'置顶')+'</button>'+(l.state==='linked'?'<button type="button" class="btn sm ghost" data-lgopen="'+esc(l.project.idx)+'">关联项目 ↗</button>':'')+'</div><button type="button" class="btn sm danger" data-lgdelete="'+esc(d.id)+'">删除记录</button><button type="button" class="btn sm ghost" data-lgexpand="'+esc(d.id)+'" aria-expanded="true">收起</button></div>';}
function rc412TicketName(d){const link=liteLink(d);return link.state==='linked'?link.project.proj:d.proj||d.model||d.party||'未命名记录';}
function rc412TicketStatus(d){return d._done?'已完结':liteIsDue(d)?'跟进到期':'未完结';}
function rc412TicketFields(d){const rows=[['往来方',d.party],['发货 / 寄出物流',d.waybill],['寄回物流',d.returnWaybill],['下一步',d.nextAction],['下次跟进',d.nextDate],['地址',d.addr],['型号',d.model],['数量（历史或选填）',d.qty],['原因',d.reason],['处理结果',d.result],['备注',d.note]];return '<dl class="rc412TicketFacts">'+rows.filter(x=>x[1]).map(x=>'<div><dt>'+esc(x[0])+'</dt><dd>'+esc(x[1])+'</dd></div>').join('')+'</dl>';}
function rc412QuickHTML(d){const a=d.__eventAction||'补充说明',options=[...(LITE_EVENTS[d.kind]||[]),...(RC4_NODES[d.kind]||[]).map(n=>'节点：'+n)];return '<div class="rc412Quick lgForm" id="lgForm"><div class="rc412QuickHead"><b>记录进展</b><small>只记录本次发生的事情</small></div><div class="rc412QuickGrid"><label class="lgFld"><span>进展类型</span><select id="liteEventAction">'+options.map(x=>'<option'+(x===a?' selected':'')+'>'+esc(x)+'</option>').join('')+'</select></label><label class="lgFld"><span>实际日期（选填）</span><input type="date" id="liteEventDate" value="'+esc(d.__eventDate||'')+'"></label></div><label class="lgFld"><span>本次进展</span><textarea id="liteEventResult" rows="3" placeholder="例如：已联系店长，确认明日上午到货">'+esc(d.__eventResult||'')+'</textarea></label><details class="liteMoreFields"'+(d.__eventBill||d.__eventParty||d.__eventPosition||d.__eventDirection||d.__eventBatch||d.__eventQty?' open':'')+'><summary>补充物流 / 其他信息（选填）</summary><div class="rc412QuickGrid"><label class="lgFld"><span>物流单号</span><input id="liteEventBill" value="'+esc(d.__eventBill||'')+'"></label><label class="lgFld"><span>物流方向</span><select id="liteEventDirection">'+[['','默认'],['out','发货 / 寄出'],['back','寄回']].map(([v,t])=>'<option value="'+v+'"'+(d.__eventDirection===v?' selected':'')+'>'+t+'</option>').join('')+'</select></label>'+[['Party','往来方'],['Position','设备位置'],['Batch','批次（选填）'],['Qty','数量（选填）']].map(([k,t])=>'<label class="lgFld"><span>'+t+'</span><input id="liteEvent'+k+'" value="'+esc(d['__event'+k]||'')+'"></label>').join('')+'</div></details><div class="lgFormAct"><button class="lgSave" data-lgsave="1">保存进展</button><button class="lgCancel" data-lgcancel="1">取消</button></div></div>';}
function rc412TicketTimeline(d){const a=liteHistory(d).slice().reverse();return a.length?'<ol class="rc412TicketTimeline">'+a.map(e=>'<li><div class="rc412TimelineMeta"><time>'+esc(e.date||'实际日期未填')+'</time><b>'+esc(e.action||'业务进展')+'</b></div><div class="rc412TimelineText">'+esc(e.result||'已记录')+'</div>'+([e.bill?'物流 '+e.bill:'',e.party?'往来方 '+e.party:'',e.position?'位置 '+e.position:'',e.follow?'下次跟进 '+e.follow:'',e.batch?'批次 '+e.batch:'',e.qty?'数量 '+e.qty:''].filter(Boolean).length?'<small>'+esc([e.bill?'物流 '+e.bill:'',e.party?'往来方 '+e.party:'',e.position?'位置 '+e.position:'',e.follow?'下次跟进 '+e.follow:'',e.batch?'批次 '+e.batch:'',e.qty?'数量 '+e.qty:''].filter(Boolean).join(' · '))+'</small>':'')+'</li>').join('')+'</ol>':'<div class="rc4Empty">暂无进展记录'+(d.result?' · 原有处理结果已保留在业务资料':'')+'</div>';}
/* RC4.12-dev4: equipment movement ledger; strings keep existing backup/merge compatibility. */
let rp149OpenReturnId = null;
function genLineId149(){ return 'ln_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7); }
function genEventId149(idx){ return 'ev_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6) + (idx != null ? ('_' + idx) : ''); }
function rp149EventLabel(t){
  return ({ qualified:'检测合格', in_transit:'已寄回在途', received_pending:'已签收待检', defective:'检测异常', waived:'免归还核销', reversal:'已撤销' })[t] || t || '回件';
}
function rp149PatchEvents(id, mutator){
  const rows = lgMerge('devices');
  const matches = rows.filter(x => String(x.id) === String(id));
  if(matches.length!==1)return false;
  const cur=matches[0];
  if(computeRepairBalances149([cur]).byId.get(String(id))?.identityBlocked){toast('回件批次或设备行身份待核对，已保留历史并暂停修改');return false;}
  const curEvents = typeof parseRepairEvents149 === 'function' ? parseRepairEvents149(cur.rp149Events) : [];
  const nextEvents = mutator(curEvents.slice(), cur);
  if(!nextEvents) return false;
  const serialized = JSON.stringify(nextEvents);
  if(computeRepairBalances149([{...cur,rp149Events:serialized}]).byId.get(String(id))?.identityBlocked){toast('检测到回件身份冲突，未保存本次修改');return false;}
  const b=lgBucket('devices',true);
  const before=JSON.parse(JSON.stringify(b));
  const ai = (b.add || []).findIndex(x => String(x.id) === String(id));
  if(ai >= 0){
    b.add[ai] = Object.assign({}, b.add[ai], { rp149Events: serialized });
  }else{
    b.patch[id] = Object.assign({}, b.patch[id] || {}, { rp149Events: serialized });
  }
  const wrote = typeof saveStore === 'function' ? saveStore() : true;
  if(!wrote){ store.ledger.devices = before; toast('保存失败，请备份或重试'); return false; }
  return true;
}
function rp149ReturnFormHTML(d, bal){
  const id = esc(d.id);
  const openLines = bal.lines.filter(l => l.remainingQty === null || l.remainingQty > 0 || l.defectiveQty > 0);
  const doneLines = bal.lines.filter(l => l.remainingQty === 0 && !l.defectiveQty);
  const lineRow = (l) => {
    const remTxt = l.remainingQty === null ? '数量待核对' : ('尚缺 ' + l.remainingQty + (l.unit || ''));
    const defVal = l.remainingQty !== null && l.remainingQty > 0 ? String(l.remainingQty) : '';
    return '<div class="rp149RetLine" data-rp149-line="' + esc(l.lineId) + '" data-rp149-rem="' + esc(l.remainingQty ?? '') + '" data-rp149-unit="' + esc(l.unit || '') + '">' +
      '<div class="rp149RetName"><b>' + esc(l.name) + '</b><small>' + esc(remTxt) + '</small></div>' +
      '<div class="rp149RetQty"><input type="number" min="0" step="any" data-rp149-qty value="' + esc(defVal) + '" placeholder="本次数量" aria-label="本次回件数量"><span>' + esc(l.unit || '') + '</span></div>' +
      '<div class="rp149RetPrev" data-rp149-prev></div>' +
    '</div>';
  };
  return '<div class="rp149Panel" data-rp149-panel="' + id + '">' +
    '<div class="rp149PanelH"><b>登记回件批次</b><button type="button" class="btn sm ghost" data-rp149-close="' + id + '">收起</button></div>' +
    '<div class="rp149PanelGrid">' +
      '<label class="lgFld"><span>回件状态</span><select data-rp149-type>' +
        '<option value="qualified">检测合格（扣减余额）</option>' +
        '<option value="in_transit">已寄回在途（不扣余额）</option>' +
        '<option value="received_pending">已签收待检（不扣余额）</option>' +
        '<option value="defective">检测异常待重修（不扣余额）</option>' +
        '<option value="waived">免归还/报废核销（扣减余额）</option>' +
      '</select></label>' +
      '<label class="lgFld"><span>回件日期</span><input type="date" data-rp149-date value="' + esc(todayStr()) + '"></label>' +
      '<label class="lgFld"><span>回件快递单号（选填）</span><input type="text" data-rp149-waybill placeholder="本批共用单号"></label>' +
      '<label class="lgFld"><span>备注（选填）</span><input type="text" data-rp149-note placeholder="如：首批5张复测正常"></label>' +
    '</div>' +
    '<div class="rp149RetLines">' +
      (openLines.length ? openLines.map(lineRow).join('') : '<div class="rp149Empty">当前全部明细已清零，如需追加请展开已清项</div>') +
      (doneLines.length ? '<details class="rp149DoneLines"><summary>已清零明细（' + doneLines.length + ' 项）</summary>' + doneLines.map(lineRow).join('') + '</details>' : '') +
    '</div>' +
    '<div class="rp149PanelAct">' +
      '<button type="button" class="btn sm ghost" data-rp149-close="' + id + '">取消</button>' +
      '<button type="button" class="btn sm primary" data-rp149-save="' + id + '">保存回件</button>' +
    '</div>' +
  '</div>';
}
function rp149BalanceBarHTML(d, bal){
  if(!bal) return '';
  const id = esc(d.id);
  const stMap = { open:['未清','open'], pending_close:['待确认结案','ok'], review:['待核对','warn'], closed:['已结案','done'] };
  const [stLabel, stCls] = stMap[bal.status] || ['未清','open'];
  const nonRevEvents = bal.events.filter(e => e.type !== 'reversal'||bal.identityBlocked).slice().reverse();
  const lineNameById = new Map(bal.lines.map(l => [l.lineId, l.name]));
  const tlHTML = nonRevEvents.length
    ? '<details class="rp149Timeline"' + (bal.status !== 'closed' ? ' open' : '') + '><summary>回件批次（' + nonRevEvents.length + (bal.identityBlocked?' 个待核对版本':' 笔') + '）</summary><ol class="rp149EvList">' +
        nonRevEvents.map(ev => {
          const isRev = bal.reversedIds.has(String(ev.eventId));
          const superseded=bal.superseded.has(String(ev.eventId));
          const ln = lineNameById.get(String(ev.lineId || '')) || (!ev.lineId&&bal.lines.length===1?bal.lines[0].name:'未匹配设备');
          const wb = ev.waybill ? ('<span class="rp149EvWb">单号 ' + esc(ev.waybill) + '<button type="button" class="copyBill146" data-copy146="' + esc(ev.waybill) + '">复制</button></span>') : '';
          return '<li class="rp149Ev' + (isRev ? ' reversed' : '') + '">' +
            '<span class="rp149EvTag ' + esc(ev.type) + '">' + esc(rp149EventLabel(ev.type)) + '</span>' +
            '<span class="rp149EvMain"><b>' + esc(ln) + ' × ' + esc(String(ev.qty ?? '')) + esc(ev.unit || '') + '</b>' +
              (ev.occurredAt ? ' <time>' + esc(ev.occurredAt) + '</time>' : '') + wb +
              (ev.note ? ' <em>' + esc(ev.note) + '</em>' : '') +
            '</span>' +
            (!bal.identityBlocked&&!isRev&&!superseded&&ev.lineId&&lineNameById.has(String(ev.lineId))?
              ['received_pending','qualified','defective'].filter(n=>rp149CanAdvance(ev.type,n)).map(n=>'<button type="button" class="btn sm" data-rp149-next="'+id+'" data-event="'+esc(ev.eventId)+'" data-next="'+n+'">'+({received_pending:'确认收货',qualified:'转检测合格',defective:'标记不合格'}[n])+'</button>').join(''):'') +
            (bal.identityBlocked?'<span class="rp149EvRevTag">待核对</span>':superseded?'<span class="rp149EvRevTag">状态已更新</span>':isRev
              ? '<span class="rp149EvRevTag">已撤销</span>'
              : '<button type="button" class="btn sm ghost rp149UndoBtn" data-rp149-undo="' + id + '|' + esc(ev.eventId) + '">撤销</button>') +
          '</li>';
        }).join('') +
      '</ol></details>'
    : '';
  const anomHTML = bal.anomalies.length
    ? '<div class="rp149Anoms">' + bal.anomalies.map(a => '<span class="rp149Anom">⚠ ' + esc(a) + '</span>').join('') + '</div>'
    : '';
  const closeBtn = bal.isRet && bal.status === 'pending_close'
    ? '<button type="button" class="btn sm primary" data-rp149-confirm-close="' + id + '">确认结案</button>'
    : (bal.isRet && bal.status === 'closed' ? '<button type="button" class="btn sm ghost" data-rp149-confirm-close="' + id + '">重新打开</button>' : '');
  return '<div class="rp149Box ' + stCls + '" data-rp149-box="' + id + '">' +
    '<div class="rp149Bar">' +
      '<div class="rp149Info">' +
        '<span class="rp149St ' + stCls + '">' + esc(stLabel) + '</span>' +
        '<span class="rp149Dir">' + esc(bal.directionLabel) + '</span>' +
        '<span class="rp149Sum">' + esc(bal.summaryText) + '</span>' +
      '</div>' +
      '<div class="rp149Acts">' +
        (bal.identityBlocked?'':('<button type="button" class="btn sm" data-rp149-open="' + id + '">＋ 记回件</button>')) +
        closeBtn +
      '</div>' +
    '</div>' +
    anomHTML +
    (!bal.identityBlocked && rp149OpenReturnId === String(d.id) ? rp149ReturnFormHTML(d, bal) : '') +
    tlHTML +
  '</div>';
}
function rc414Protect(local,incoming){
 const a=local.ledger?.devices||{},b=incoming.ledger?.devices||{};
 function history(old,next){
  const known=parseRepairEvents149(old), fresh=new Set(parseRepairEvents149(next).map(rp149EventSig));
  if(known.some(e=>!fresh.has(rp149EventSig(e))))throw Error('云端缺少或改写返修回件历史，请人工核对');
 }
 for(const v of a.add||[]){
  if(v.rc412Movement!=='1'&&!v.rc412Items&&!v.rp149Events)continue;
  const q=(b.add||[]).find(x=>x.id===v.id);
  if(!q&&!b.del?.[v.id]||q&&((v.rc412Movement==='1'&&q.rc412Movement!=='1')||(v.rc412Items&&!q.rc412Items)||(v.rp149Events&&!q.rp149Events)))throw Error('云端缺少设备往来明细或回件记录，请人工核对');
  if(q)history(v.rp149Events,q.rp149Events);
 }
 for(const [id,v] of Object.entries(a.patch||{})){
  const q=b.patch?.[id];
  if((v.rc412Items&&!q?.rc412Items||v.rp149Events&&!q?.rp149Events)&&!b.del?.[id])throw Error('云端缺少设备往来明细或回件记录，请人工核对');
  if(q)history(v.rp149Events,q.rp149Events);
 }
}
function rc414Items(d){if(d.rc412Items){try{const a=JSON.parse(d.rc412Items);if(Array.isArray(a)&&a.length&&a.every(x=>x&&typeof x.name==='string'&&typeof x.qty==='string'))return a;}catch(e){}}return [{name:String(d.model||''),qty:String(d.qty||'')}];}
function rc414RefLineHTML(ref){if(!ref)return '';const label=ref.snapshot?.name||'设备配置',date=Number(ref.ts)>0?new Date(ref.ts).toLocaleDateString():'';return '<div class="rc414RefLine"><small>引用配置 · '+esc(label)+(date?' · 版本 '+esc(date):'')+'</small><button type="button" class="btn sm ghost" data-rc414-unlink>解除引用</button></div>';}
function rc414SetRef(row,ref){row.dataset.rc412Ref=ref?JSON.stringify(ref):'';row.querySelector('.rc414RefLine')?.remove();if(ref)row.insertAdjacentHTML('beforeend',rc414RefLineHTML(ref));}
function rc414ItemHTML(i){const ref=i.rc412Ref?JSON.stringify(i.rc412Ref):'';const lid=i.lineId||('line_'+(crypto.randomUUID?.()||genEventId149('line')));return '<div class="rc414EditItem" data-line-id="'+esc(lid)+'" data-rc412-ref="'+esc(ref)+'"><textarea rows="1" data-rc414-name aria-label="设备名称 / 型号" placeholder="设备名称 / 型号">'+esc(i.name)+'</textarea><textarea rows="1" data-rc414-qty aria-label="数量及单位" placeholder="数量 / 单位">'+esc(i.qty)+'</textarea><button type="button" class="btn sm ghost" data-rc414-remove aria-label="移除设备">×</button>'+rc414RefLineHTML(i.rc412Ref)+'</div>';}
function rc414Form(d,isNew){
  const field=(k,label,type='text',ph='')=>'<label class="lgFld rc415Field rc418Field rc418Field-'+k+'"><span>'+label+'</span>'+(type==='textarea'?'<textarea data-f="'+k+'" rows="2" placeholder="'+esc(ph)+'">'+esc(d[k]||'')+'</textarea>':'<input data-f="'+k+'" type="'+type+'" placeholder="'+esc(ph)+'" value="'+esc(type==='date'&&!LG_ISO.test(d[k]||'')?'':d[k]||'')+'">')+'</label>';
  const kinds=[...new Set([...LG_KINDS,'收货',d.kind||'出货'])];
  const curKind=d.kind||'出货';
  return '<div class="lgForm rc414Form rc415Form rc418Form lgEditSlip150" id="lgForm">' +
    '<div class="rc418Paper">' +
      '<header class="lgEditTop150">' +
        '<div class="lgEditTitle150">' +
          '<span class="lgEditBadge150">'+(isNew?'新增流水':'编辑记录')+'</span>' +
          '<span class="rc418No">NO. '+esc(d.waybill||'未填单号')+'</span>' +
        '</div>' +
        '<div class="lgEditTopActs150">' +
          '<button type="button" class="lgCancel" data-lgcancel="1">取消</button>' +
          '<button type="button" class="lgSave" data-lgsave="1">'+(isNew?'记下这笔':'保存修改')+'</button>' +
        '</div>' +
      '</header>' +
      '<div class="rc418Body">' +
        '<section class="rc418Row rc418Basics">' +
          field('date','交易日期','date') +
          '<label class="lgFld rc415Field rc418Field"><span>交易类型</span><select data-f="kind">'+kinds.map(k=>'<option'+(k===curKind?' selected':'')+'>'+esc(k)+'</option>').join('')+'</select></label>' +
          field('proj','项目 / 门店名称','text','输入项目或门店') +
          liteSelectHTML(d) +
        '</section>' +
        '<section class="rc418Row rc418DeviceRow">' +
          field('party','往来方','text','客户 / 供应商 / 联系人') +
          '<div class="rc418DeviceBox"><label class="lgFld"><span>设备明细（型号与数量）</span></label><div id="rc414Rows">'+rc414Items(d).map((i,n)=>rc414ItemHTML({...i,lineId:i.lineId||(d.id?'legacy:'+d.id+':'+n:'')})).join('')+'</div><div class="rc418DeviceActions"><button type="button" class="btn sm" data-rc414-add>＋ 增加设备</button><div id="rc414ConfigPicker"></div></div></div>' +
        '</section>' +
        '<section class="rc418Row rc418Logistics">' +
          field('rc412Carrier','快递公司','text','顺丰 / 跨越 / 京东') +
          field('waybill','快递单号','text','输入或粘贴单号') +
          field('returnWaybill','寄回单号（选填）','text','返修寄回单号') +
        '</section>' +
        '<section class="rc418Row lgEditTextPair150">' +
          field('addr','收发地址','textarea','详细地址与收件人电话') +
          field('note','备注','textarea','故障说明或补充备注') +
        '</section>' +
        '<details class="rc415Ref rc418Ref"><summary>单据凭证</summary>'+lgVoucherSectionHTML(lgEdit?.id||d.id,true)+'</details>' +
        rc420Editor(d) +
        '<details class="rc415Ref rc418Ref"><summary>关联技术资料</summary><div id="rc410ProjectContext" class="syncTip"></div></details>' +
      '</div>' +
      '<div class="lgFormAct rc418Actions lgEditFoot150">' +
        '<span class="lgEditHint150">快捷键：Ctrl/⌘+Enter 保存 · Esc 取消</span>' +
        '<div style="display:inline-flex;gap:6px">' +
          '<button type="button" class="lgCancel" data-lgcancel="1">取消</button>' +
          '<button type="button" class="lgSave" data-lgsave="1">'+(isNew?'记下这笔':'保存修改')+'</button>' +
        '</div>' +
      '</div>' +
    '</div>' +
  '</div>';
}
function rc414Read(box,prior,isNew){const out={};for(const k of ['date','kind','proj','party','rc412Carrier','waybill','returnWaybill','note','addr']){const el=box.querySelector('[data-f="'+k+'"]');if(el)out[k]=String(el.value).trim();}const rows=Array.from(box.querySelectorAll('.rc414EditItem')).map(r=>{const item={name:r.querySelector('[data-rc414-name]').value.trim(),qty:r.querySelector('[data-rc414-qty]').value.trim(),lineId:r.dataset.lineId};const raw=String(r.dataset?.rc412Ref||'');if(raw){try{item.rc412Ref=JSON.parse(raw);}catch(e){throw Error('设备配置引用格式异常，请重新选择');}}return item;});const old=rc414Items(prior);const norm=a=>a.map(i=>({name:String(i.name||'').trim(),qty:String(i.qty||'').trim(),...(i.rc412Ref?{rc412Ref:i.rc412Ref}:{})}));const same=JSON.stringify(norm(rows))===JSON.stringify(norm(old))&&rows.every((r,n)=>r.lineId===(old[n]?.lineId||'legacy:'+prior.id+':'+n));if(!isNew&&same){out.model=prior.model||'';out.qty=prior.qty||'';if(prior.rc412Items)out.rc412Items=prior.rc412Items;}else{out.rc412Items=JSON.stringify(rows);out.model=rows.map(i=>i.name).filter(Boolean).join('；');out.qty=rows.map(i=>i.qty).join('；');}if(isNew)out.rc412Movement='1';const sel=box.querySelector('#liteProjectSelect');if(sel){out.projectKey=sel.value==='__none'?'':sel.value;out.projectUnlinked=sel.value==='__none'?'1':'';}const history=parseRepairEvents149(prior.rp149Events);
 if(history.length&&!isNew){
  const locked=new Set(history.filter(ev=>ev.type!=='reversal').map(ev=>String(ev.lineId||'')).filter(Boolean));
  if([...locked].some(id=>!rows.some(r=>r.lineId===id))||out.projectKey!==undefined&&String(out.projectKey||'')!==String(prior.projectKey||''))out.__repairLinkError=true;
 }
 rc420Read(box,out,prior);return out;}
function rc414Check(v,isNew){
 if(v.__repairLinkError)throw Error('此流水已有回件历史，请保留原设备行及项目关联');
 if(v.__eventAction&&(!rc420Actions(v.kind).includes(v.__eventAction)||!rc420Day(v.__eventDate)||v.__eventDate>todayStr()))throw Error('请填写本次进展的有效实际日期，不能晚于今天');
 if(v.__eventAction&&['节点：完结','确认到货','确认入库'].includes(v.__eventAction))v.nextDate='';
 const a=v.rc412Items?JSON.parse(v.rc412Items):rc414Items(v);if(v.rc412Items&&(a.length>100||a.some(i=>!l5Obj(i)||typeof i.name!=='string'||typeof i.qty!=='string'||i.name.length>300||i.qty.length>80)))throw Error('设备明细过长或格式异常');for(const item of a)if(Object.hasOwn(item,'rc412Ref')){rc414RefValidate(item.rc412Ref);if(!v.projectKey||v.projectUnlinked==='1'||item.rc412Ref.projectKey!==v.projectKey)throw Error('设备配置引用与当前项目不一致，请解除引用或重新选择项目');}if(isNew&&(!LG_ISO.test(v.date)||!a.length||a.some(i=>!i.name||!i.qty)))throw Error('请填写实际日期及每项设备名称、数量');if(!isNew&&v.rc412Items&&a.some(i=>!i.name&&i.qty))throw Error('请补充设备名称或移除该行');}
function rc419Draft(p,kind,groups){
 if(!p||!['out','ret','fix'].includes(lgKindGroup(kind)))return null;
 const active=groups.filter(g=>g.heads.length!==1||!g.heads[0].archived);
 if(active.length!==1||active[0].heads.length!==1)return null;
 const v=active[0].heads[0];
 if(v.projectKey!==liteRef(p)||v.archived)return null;
 return {name:[v.data.name,v.data.model].filter(Boolean).join(' · '),qty:'',rc412Ref:{configId:v.configId,versionId:v.id,projectKey:v.projectKey,ts:v.ts,snapshot:l5Clone(v.data)}};
}
function rc419Suggest(form,host,sel,remember,recap){
 if(!lgEdit?.isNew||!sel)return;
 const type=form.querySelector('[data-f="kind"]');
 const apply=()=>{
  if(host.children.length!==1)return;
  const row=host.children[0],name=row.querySelector('[data-rc414-name]'),qty=row.querySelector('[data-rc414-qty]');
  if(!name||!qty||qty.value.trim())return;
  if(row.dataset.auto19&&row.dataset.auto19===row.dataset.rc412Ref){
   const old=JSON.parse(row.dataset.auto19);
   if(name.value!==[old.snapshot.name,old.snapshot.model].filter(Boolean).join(' · '))return;
   name.value='';rc414SetRef(row,null);delete row.dataset.auto19;
  }
  if(name.value.trim()||row.dataset.rc412Ref)return;
  const p=liteByRef(sel.value),item=p&&rc419Draft(p,type?.value,rc412Groups(p));
  if(item){
   name.value=item.name;rc414SetRef(row,item.rc412Ref);row.dataset.auto19=row.dataset.rc412Ref;
   const label=row.querySelector('.rc414RefLine small');
   if(label)label.textContent='已带入项目配置 · 请填写实际数量';
  }
  remember();recap();
 };
 sel.addEventListener('change',apply);type?.addEventListener('change',apply);apply();
}
function rc419Install(r){
 const groups=rc412Groups(r),labels=rc149FigureLabels(r,groups);
 const order=rc150OrderedFigures(groups,labels),parts=[];
 const units=[['rxCard','接收卡','张'],['psu','电源','个'],['mod','模组','张'],['spareMod','备用模组','张']];
 for(const g of order){
  if(g.heads.length!==1){parts.push('<div class="pr152Config pr152Warning">配置存在并行版本，请核对</div>');continue;}
  const v=g.heads[0];if(v.archived)continue;
  const d=v.data,c=rc412Calc(d),image=v.imageGroup149;
  const label=image?(labels.get(v.configId)||'图'):(d.name||'设备配置');
  const title='<div class="pr152ConfigHead"><b>'+esc(label)+'</b>'+(image?'':'<span>'+esc(d.model||d.type||'')+'</span>')+'</div>';
  let body='';
  if(image){
   const single=image.screens.length===1&&/^屏幕\s*[1１一]$/.test(String(image.screens[0].name).trim());
   body=image.screens.map(x=>'<div class="pr152Screen">'+(single?'':'<span>'+esc(x.name)+'</span>')+'<strong>'+esc(x.model)+((x.moduleH||x.moduleV)?'<small class="ov150ModuleGrid"><b title="模组水平×垂直">'+esc(x.moduleH||'—')+'×'+esc(x.moduleV||'—')+'</b></small>':'')+'</strong><b>× '+esc(x.quantity)+' 块</b></div>').join('');
   const cells=units.filter(([k])=>Object.hasOwn(image.parts,k)).map(([k,n,u])=>'<span><small>'+n+'</small><b>'+esc(image.parts[k])+'</b><small>'+u+'</small></span>').join('');
   if(cells)body+='<div class="pr152Parts">'+cells+'</div>';
  }else if(c){
   body='<div class="pr152Screen"><span>总尺寸</span><strong>'+esc(c.width+' × '+c.height+' mm')+'</strong><b>'+esc(d.cols+' × '+d.rows+' 箱')+'</b></div><div class="pr152Sub">'+esc(c.px+' × '+c.py+' px'+(c.pitchMismatch?' · 点间距待核对':''))+'</div>';
  }else {
   body='<div class="pr152Screen"><span>配置数量</span><strong>'+esc(d.quantity||'未填')+'</strong></div>'+(d.note?'<div class="pr152Sub">'+esc(d.note)+'</div>':'');
  }
  parts.push('<article class="pr152Config">'+title+body+'</article>');
 }
 if(!parts.length&&String(r.equip||'').trim())parts.push('<article class="pr152Config"><div class="pr152ConfigHead"><b>原设备规格</b><span>尚未结构化</span></div><div class="pr152Sub">'+esc(r.equip)+'</div></article>');
 return '<section class="pr152Install"><div class="pr152SectionHead"><strong>安装核对</strong><small>仅供施工核对，不等同实际安装数量</small></div><div class="pr152Configs">'+(parts.join('')||'<div class="pr152Empty">暂无设备配置，可在项目资料中查看或完善。</div>')+'</div></section>';
}

function rc414Bind(form){const host=form.querySelector('#rc414Rows');if(!host)return;const remember=()=>{if(lgEdit)lgEdit.draft=lgReadForm();};const picker=form.querySelector('#rc414ConfigPicker'),sel=form.querySelector('#liteProjectSelect');const refresh=()=>{if(!picker)return;const p=liteByRef(sel?.value);const list=p?rc412Groups(p).filter(g=>g.heads.length===1&&!g.heads[0].archived&&g.heads[0].projectKey===liteRef(p)).map(g=>g.heads[0]):[];picker.replaceChildren();if(!p)return;if(!list.length){const note=document.createElement('small');note.className='ghint';note.textContent='当前项目暂无可引用的有效设备配置';picker.appendChild(note);}else{const label=document.createElement('label');label.className='lgFld';label.textContent='从当前项目配置引用（实际数量自行填写）';const choose=document.createElement('select');choose.add(new Option('选择设备…',''));choices25(list).forEach((label,i)=>choose.add(new Option(label,list[i].id)));label.appendChild(choose);picker.appendChild(label);choose.onchange=()=>{const v=list.find(x=>x.id===choose.value);if(!v)return;const ref={configId:v.configId,versionId:v.id,projectKey:liteRef(p),ts:v.ts,snapshot:l5Clone(v.data)};const first=Array.from(host.children).find(r=>!r.querySelector('[data-rc414-name]').value.trim()&&!r.querySelector('[data-rc414-qty]').value.trim()&&!r.dataset.rc412Ref);const name=[v.data.name,v.data.model].filter(Boolean).join(' · ');if(first){first.querySelector('[data-rc414-name]').value=name;rc414SetRef(first,ref);}else if(host.children.length<100)host.insertAdjacentHTML('beforeend',rc414ItemHTML({name,qty:'',rc412Ref:ref}));else return toast('最多100项');choose.value='';remember();recap();};}host.querySelectorAll('.rc414EditItem').forEach(row=>{const raw=row.dataset.rc412Ref;if(!raw)return;try{const ref=JSON.parse(raw),line=row.querySelector('.rc414RefLine small');if(line&&ref.projectKey!==liteRef(p))line.textContent='原配置来自其他项目，请解除引用后再保存';}catch(e){}});};sel?.addEventListener('change',()=>{refresh();remember();});refresh();form.querySelector('[data-rc414-add]').onclick=()=>{if(host.children.length>=100)return toast('最多100项');host.insertAdjacentHTML('beforeend',rc414ItemHTML({name:'',qty:''}));remember();};host.addEventListener('click',e=>{const unlink=e.target.closest('[data-rc414-unlink]');if(unlink){const row=unlink.closest('.rc414EditItem');if(row)rc414SetRef(row,null);remember();recap();return;}const b=e.target.closest('[data-rc414-remove]');if(!b)return;if(host.children.length<=1)return toast('至少保留一项');b.closest('.rc414EditItem').remove();remember();});const recap=()=>{const val=k=>form.querySelector('[data-f="'+k+'"]')?.value||'—';const write=(q,v)=>{const e=form.querySelector(q);if(e)e.textContent=v;};write('.rc418No','NO. '+val('waybill'));write('[data-rc418-summary]',Array.from(host.children).map(r=>[r.querySelector('[data-rc414-name]')?.value,r.querySelector('[data-rc414-qty]')?.value].filter(Boolean).join(' × ')).filter(Boolean).join('；')||'—');write('[data-rc418-party]',val('party'));write('[data-rc418-bill]',val('waybill'));write('[data-rc418-addr]',val('addr'));};form.addEventListener('input',e=>{const target=e.target;if(target.matches?.('[data-rc414-name]')){const row=target.closest('.rc414EditItem'),raw=row?.dataset.rc412Ref;if(raw){try{const ref=JSON.parse(raw),expected=[ref.snapshot?.name,ref.snapshot?.model].filter(Boolean).join(' · ');if(target.value.trim()!==expected)rc414SetRef(row,null);}catch(e){rc414SetRef(row,null);}}}recap();});form.addEventListener('change',()=>{recap();});new MutationObserver(recap).observe(host,{childList:true});recap();rc419Suggest(form,host,sel,remember,recap);}

function rc414TicketItemTraceHTML(d,item,index,trace){
  if(!item?.rc412Ref)return '';
  const ref=item.rc412Ref,s=ref.snapshot||{},x=trace?.items?.find(v=>String(v.record.id)===String(d.id)&&v.itemIndex===index);
  const status=x?rc414ConfigRefStatus(x):(trace?.warnings?.length?'引用存在异常，待核对':'台账项目尚未确认或本机未找到版本链，票据快照仍保留');
  const spec=rc414ConfigRefSpec(s),date=Number(ref.ts)>0?new Date(ref.ts).toLocaleString():'版本时间未记录';
  return '<details class="rc414TicketRef"><summary>配置引用 · '+esc(date)+' · 查看快照</summary><div>'+esc(spec||s.type||'设备配置')+'</div><small title="'+esc(ref.versionId)+'">版本 ID · '+esc(ref.versionId)+'</small><em class="'+(x?.chainState==='mismatch'?'warn':'')+'">'+esc(status)+'</em></details>';
}
function rc412TicketHTML(d,expanded,editing){
  const link=liteLink(d),id=esc(d.id);
  if(editing)return '<article class="rc412Ticket rc414Ticket rc415Ticket expanded rc415Editing" data-rc414-id="'+id+'">'+rc414Form(Object.assign({},d,lgEdit.draft||{}),false)+'</article>';
  const click=(k,label,v)=>'<button type="button" class="rc415Value" data-lgedit="'+id+'" data-rc415-focus="'+k+'" aria-label="编辑'+label+'">'+esc(v||'—')+'</button>';
  const fact=(k,label,v,copyable)=>{
    const txt=String(v||'').trim();
    if(!txt)return '';
    if(copyable){
      const prefix=k==='returnWaybill'?'<em class="rc415CopyPre150">寄回</em>':'';
      return '<div class="rc415Fact rc415FactBill150"><div class="rc415ValRow146 rc415BillPill150">'+prefix+click(k,label,txt)+'<button type="button" class="copyBill146" data-copy146="'+esc(txt)+'" title="复制'+label+'">复制</button></div></div>';
    }
    return '<div class="rc415Fact"><span>'+label+'：</span><div class="rc415ValRow146">'+click(k,label,txt)+'</div></div>';
  };
  const items=rc414Items(d),trace=link.state==='linked'?rc414ConfigRefsFor(link.project):null,historical=liteHistory(d).filter(e=>e.bill&&e.bill!==d.waybill&&e.bill!==d.returnWaybill||e.qty&&e.qty!==d.qty).map(e=>[e.date,e.bill?'物流 '+e.bill:'',e.qty?'数量 '+e.qty:''].filter(Boolean).join(' · '));
  const rowState149=rc420State(d),hintTxt=[rowState149.label,rowState149.follow?'跟进 '+d.nextDate:''].filter(Boolean).join(' · ');
  const staticHint149=!rowState149.follow&&['出货记录','进货记录','返修收货','维修出货'].includes(hintTxt);
  const logiHTML=fact('rc412Carrier','快递',d.rc412Carrier,false)+fact('waybill','单号',d.waybill,true)+fact('returnWaybill','寄回',d.returnWaybill,true);
  const partyHTML=((d.proj||link.state==='linked')?fact('party','往来',d.party,false):'')+fact('addr','地址',d.addr,false);
  const noteHTML=String(d.note||'').trim()?fact('note','备注',d.note,false):'';
  const metaSections='<section class="rc415Section rc415Meta146 rc415Ship149 lgTicketStub151" aria-label="物流票根"><span class="lgTicketStubTitle151">物流票根</span>'+(logiHTML||'<span class="lgTicketMissing151">未填物流信息</span>')+'</section>';
  const subline149=partyHTML||noteHTML?'<div class="lgRowSubline149">'+
    (partyHTML?'<section class="rc415Section rc415Meta146 rc415Party149">'+partyHTML+'</section>':'')+
    (noteHTML?'<div class="rc415Bottom rc415NoteRow150">'+noteHTML+'</div>':'')+'</div>':'';
  const actionsMenu='<div class="rc415RowActs150"><button type="button" class="btn sm rc415EditBtn" data-lgedit="'+id+'" aria-label="编辑记录">编辑</button><details class="rc415More150"><summary class="btn sm rc415MoreBtn150" title="更多操作" aria-label="更多操作">⋯</summary><footer class="rc415Actions">'+(link.state==='linked'?'<button type="button" class="btn sm ghost" data-lgopen="'+esc(link.project.idx)+'">关联项目 ↗</button>':'<button type="button" class="btn sm ghost" data-lgedit="'+id+'" data-rc415-focus="association">关联项目</button>')+'<button type="button" class="btn sm" data-rc414-repeat="'+id+'">再记一笔</button><button type="button" class="btn sm ghost" data-lgpin="'+id+'">'+(d._pin?'取消置顶':'置顶')+'</button><button type="button" class="btn sm ghost rc415Delete" data-lgdelete="'+id+'">删除</button></footer></details></div>';
  return '<article class="rc412Ticket rc414Ticket rc415Ticket lgCompact146 lgProjectRecord149 lgTicketRecord151 expanded'+(expanded?' target26':'')+'" data-rc414-id="'+id+'" data-rc415-kind="'+esc(d.kind)+'" data-lg-group149="'+esc(lgKindGroup(d.kind))+'">'+
    '<div class="lgTicketMain151"><div class="lgTicketHeading151"><div class="rc415Date">'+click('date','日期',d.date||'日期未填')+'</div><button type="button" class="rc415Type" data-lgedit="'+id+'" data-rc415-focus="kind">'+lgTag(d.kind)+'</button><div class="rc415Project">'+click('proj','项目名称',link.state==='linked'?link.project.proj:(d.proj||d.party||d.model||'未命名往来'))+(d._pin?'<span class="pinTag">置顶</span>':'')+'</div>'+actionsMenu+'</div>'+(hintTxt?'<span class="r20hint r20Inline146"'+(staticHint149?' data-ledger-static149':'')+'>'+esc(hintTxt)+'</span>':'')+
    '<section class="rc415Section rc415Items146"><span class="rc415DevLab150">设备：</span><div class="rc414Items">'+items.map((i,n)=>'<div class="rc414Item"><button type="button" class="rc415Device" data-lgedit="'+id+'" data-rc415-focus="name:'+n+'">'+esc(i.name||'设备未填写')+(i.rc412Ref?'<small class="rc415RefBadge"> · 引用配置</small>':'')+'</button><span class="rc415Mul150">×</span><button type="button" class="rc415Qty" data-lgedit="'+id+'" data-rc415-focus="qty:'+n+'"><b>'+esc(i.qty||'—')+'</b></button>'+rc414TicketItemTraceHTML(d,i,n,trace)+'</div>').join('')+'</div></section>'+
    subline149+'</div>'+metaSections+
    (historical.length?'<details class="rc414Archive"><summary>历史物流及数量补充</summary>'+esc(historical.join('\n'))+'</details>':'')+
    (lgVoucherList(d.id).length?lgVoucherSectionHTML(d.id,false):'')+
    (typeof computeRepairBalances149==='function' && typeof rp149BalanceBarHTML==='function' ? (function(){ const _b=computeRepairBalances149([d], todayStr()).byId.get(String(d.id)); return _b ? rp149BalanceBarHTML(d, _b) : ''; })() : '') +
  '</article>';
}

function rc411LedgerOpen(id,toggle=true){if(lgEdit){toast('请先保存或取消当前台账编辑');return false;}id=String(id);const already=lgOpen.has(id);lgOpen.clear();if(!toggle||!already)lgOpen.add(id);lgRenderBody();if(lgTab==='devices')requestAnimationFrame(()=>Array.from(document.querySelectorAll('[data-rc414-id]')).find(el=>el.dataset.rc414Id===id)?.scrollIntoView({block:'center'}));return true;}
function rc411LedgerBind(root){root.querySelectorAll('[data-lgexpand]').forEach(b=>b.onclick=e=>{e.stopPropagation();const id=b.dataset.lgexpand;if(rc411LedgerOpen(id)){Array.from(root.querySelectorAll('.rc411LgToggle')).find(x=>x.dataset.lgexpand===id)?.focus({preventScroll:true});}});root.querySelectorAll('[data-lgrow]').forEach(row=>row.onclick=e=>{if(e.target.closest('button,a,input,select,textarea,label'))return;if(globalThis.getSelection?.()?.toString())return;rc411LedgerOpen(row.dataset.lgrow);});root.querySelectorAll('[data-lgdelete]').forEach(b=>b.onclick=async e=>{e.stopPropagation();if(lgEdit)return;const tab=lgTab,id=b.dataset.lgdelete;if(!await uiConfirm('确认删除此条台账记录？关联视图将同步更新。',{title:'删除台账记录',okText:'确认删除',danger:true}))return;if(lgEdit||lgTab!==tab||!lgMerge(tab).some(d=>String(d.id)===id))return;lgDeleteRow(tab,id);});}
function lgRenderBody(){
  const E = lgExtra(), q = lgQ.trim().toLowerCase();
  if(lgTab==='devices'){lgDone='all';liteDueOnly=false;}
  for(const id of ['liteDue','lgDone']){const el=document.getElementById(id);if(el)el.style.display=lgTab==='devices'?'none':'';}
  const projectScope=document.getElementById('liteProjectScope');if(projectScope){const p=liteByRef(liteProjectFilter);projectScope.hidden=!p;projectScope.innerHTML=p?'<b>'+esc(p.proj)+'</b><button class="btn sm ghost" id="liteReturnProject">返回项目</button><button class="btn sm ghost" id="liteClearProject">全部台账</button>':'';if(p){projectScope.querySelector('#liteReturnProject').onclick=liteReturnProject;projectScope.querySelector('#liteClearProject').onclick=()=>{if(lgEdit){toast('请先完成当前编辑');return;}liteProjectFilter='';lgRenderBody();};}}
  const editable = lgTabEditable();
  /* 顶部指标条：与项目列表同一个 .kpi 组件，点一下就筛 */
  const kpBox = document.getElementById('lgKpis');
  const dOk = (lgDone === 'open' || lgDone === 'done') ? lgDone : 'all';
  const dueBtn=document.getElementById('liteDue'); if(dueBtn){dueBtn.textContent='到期跟进 '+liteLedgerDue().length;dueBtn.classList.toggle('on',liteDueOnly);dueBtn.setAttribute('aria-pressed',String(liteDueOnly));}
  if(kpBox){
    const allK = lgMerge(lgTab).filter(d=>!liteProjectFilter||rc4ConfirmedKey(d)===liteProjectFilter);
    const openK = allK.filter(function(d){ return !d._done; }).length;
    const fixK=allK.filter(d=>['ret','fix'].includes(lgKindGroup(d.kind))&&!d._done).length;
    const borK=allK.filter(d=>lgKindGroup(d.kind)==='out'&&!d._done).length;
    const on = lgTab==='devices' ? {
      all:    !lgFilter,
      out:    lgFilter==='出货',
      in:     lgFilter==='__in',
      repair: lgFilter==='__repair'
    } : {
      open:   dOk === 'open' && !lgFilter,
      done:   dOk === 'done' && !lgFilter,
      fix: lgFilter==='__repair'&&dOk==='open',
      borrow: lgFilter==='出货'&&dOk==='open'
    };
    const items = lgTab==='devices'?[{id:'all',lab:'往来流水',val:allK.length,sub:'累计记录',c:'#2a5db0'},{id:'out',lab:'出货',val:allK.filter(d=>lgKindGroup(d.kind)==='out').length,sub:'记录笔数',c:'#2e5192'},{id:'in',lab:'进货 / 收货',val:allK.filter(d=>lgKindGroup(d.kind)==='in').length,sub:'记录笔数',c:'#1a7040'},{id:'repair',lab:'维修 / 返修',val:allK.filter(d=>['ret','fix'].includes(lgKindGroup(d.kind))).length,sub:'记录笔数',c:'#7048e8'}]:[
      {id:'open',   lab:'未完结', val:openK, sub:'全部 ' + allK.length + ' 条', c:'#2a5db0'},
      {id:'done',   lab:'已完结', val:allK.length - openK, sub:'可随时取消', c:'#1a7040'},
      {id:'fix',    lab:'维修 / 返修', val:fixK, sub:'未完结', c:'#7048e8'},
      {id:'borrow', lab:'出货', val:borK, sub:'未完结', c:'#2e5192'}
    ];
    kpBox.innerHTML = items.map(function(i){
      return '<button class="kpi' + (on[i.id] ? ' on' : '') + '" data-lgkpi="' + i.id + '"' +
        ' title="' + i.lab + ' ' + i.val + ' · ' + i.sub + '">' +
        '<div class="lab"><span class="dot" style="background:' + i.c + '"></span>' + i.lab + '</div>' +
        '<div class="val">' + i.val + '</div>' +
        '<div class="sub">' + i.sub + '</div></button>';
    }).join('');
    kpBox.querySelectorAll('[data-lgkpi]').forEach(function(b){
      b.onclick = function(){
        const k = b.dataset.lgkpi; liteDueOnly=false;
        if(lgTab==='devices'){if(lgEdit)return;const v={all:'',out:'出货',in:'__in',repair:'__repair'}[k]||'';lgFilter=lgFilter===v?'':v;lgRenderBody();return;}
        if(k === 'open'){ lgFilter = ''; lgDone = (lgDone === 'open') ? 'all' : 'open'; }
        else if(k === 'done'){ lgFilter = ''; lgDone = (lgDone === 'done') ? 'all' : 'done'; }
        else {
          const kind = (k === 'fix') ? '__repair' : '出货';
          if(lgFilter === kind && lgDone === 'open'){ lgFilter = ''; lgDone = 'all'; }
          else { lgFilter = kind; lgDone = 'open'; }
        }
        lgRenderBody();
      };
    });
  }
  /* 类型筛选条：和项目列表的阶段 chips 同一套组件（全部 / 各类别 + 条数） */
  const chipsBox = document.getElementById('lgKindChips');
  if(chipsBox){
    const allRows = lgMerge(lgTab).filter(d=>!liteProjectFilter||rc4ConfirmedKey(d)===liteProjectFilter);
    const kinds = Array.from(new Set(allRows.map(function(d){ return d.kind; }).filter(Boolean)));
    const cntKind = function(k){ return allRows.filter(function(d){ return d.kind === k; }).length; };
    chipsBox.innerHTML =
      '<button class="chip' + (lgFilter ? '' : ' on') + '" data-lgk="">全部<span class="n">' + allRows.length + '</span></button>' +
      kinds.map(function(k){
        return '<button class="chip' + (lgFilter === k ? ' on' : '') + '" data-lgk="' + esc(k) + '">' +
          esc(k) + '<span class="n">' + cntKind(k) + '</span></button>';
      }).join('');
    chipsBox.querySelectorAll('[data-lgk]').forEach(function(b){
      b.onclick = function(){ if(lgEdit)return toast('请先保存或取消当前编辑');lgFilter = b.dataset.lgk || ''; lgRenderBody(); };
    });
  }
  /* 完结筛选：换页签/切状态后把下拉切回当前值，避免显示与数据不一致 */
  const selD = document.getElementById('lgDone');
  const doneOk = (lgDone === 'open' || lgDone === 'done') ? lgDone : 'all';
  if(selD) selD.value = doneOk;
  const passDone = function(d){
    if(doneOk === 'open') return !d._done;
    if(doneOk === 'done') return !!d._done;
    return true;
  };
  /* 日期区间筛选：按归一化后的 YYYY-MM-DD 比较，缺日期的在设了区间时排除 */
  const passDate = function(d){
    if(!lgDateFrom && !lgDateTo) return true;
    const s = d._d || '';
    if(!s) return false;
    if(lgDateFrom && s < lgDateFrom) return false;
    if(lgDateTo && s > lgDateTo) return false;
    return true;
  };

  let head = '', body = '', total = 0, shown = 0, addr = '', countPrefix = '', cols = null, openN = 0;
  const tr = function(cells, attrs){ return '<tr' + (attrs || '') + '>' + cells + '</tr>'; };
  const adding = lgEdit && lgEdit.tab === lgTab && lgEdit.isNew;

  if(lgTab === 'devices'){
    const all = lgMerge('devices').filter(d=>!liteProjectFilter||rc4ConfirmedKey(d)===liteProjectFilter||lgEdit&&String(d.id)===String(lgEdit.id)); total = all.length;
    openN = all.filter(function(d){ return !d._done; }).length;
    const list = all.filter(function(d){ return (lgEdit&&!lgEdit.isNew&&String(d.id)===String(lgEdit.id))||((!liteDueOnly || liteIsDue(d)) && (!lgFilter || d.kind === lgFilter || (lgFilter==='出货'&&lgKindGroup(d.kind)==='out') || (lgFilter==='__repair'&&['ret','fix'].includes(lgKindGroup(d.kind))) || (lgFilter==='__in'&&lgKindGroup(d.kind)==='in')) && passDone(d) && passDate(d) && lgHit(d, q)); });
    shown = list.length;
    cols = [null,null,null,null,null];
    const dtOn = !!(lgDateSort || lgDateFrom || lgDateTo);
    head = '<tr><th colspan="5" class="lgProjectHeadCell149"><div class="lgProjectHead149"><div class="thDt' + (dtOn ? ' on' : '') + '">' +
        '<button class="thSort" data-dtopen="1" title="按日期排序 / 筛选">日期' +
        '<i class="thCaret">' + (lgDateSort === 'desc' ? '↓' : lgDateSort === 'asc' ? '↑' : '▾') + '</i></button></div>' +
      '<span>往来记录 · 设备与数量</span><span>物流单号</span></div></th></tr>';
    body = list.map(function(d, i){
      const on = lgOpen.has(String(d.id));
      const editing = lgEdit && lgEdit.tab === lgTab && !lgEdit.isNew && String(lgEdit.id) === String(d.id);
      return tr('<td colspan="5" class="rc412TicketCell">'+rc412TicketHTML(d,on,editing)+'</td>', ' class="rc412TicketRow"');
    }).join('');
    if(adding) body = tr('<td colspan="5" class="lgEditCell">' + lgFormHTML(lgTab, Object.assign({},lgEdit.rec||{date:todayStr()},lgEdit.draft||{}), true) + '</td>', ' class="lgEditRow lgAddRow"') + body;
    if(E.deviceNotes && E.deviceNotes.length && !q && !lgFilter && doneOk === 'all'){
      body += tr('<td colspan="5" class="lgNotes"><b>原表盘库 / 备注行</b>' +
        E.deviceNotes.map(function(n){ return esc(n.text); }).join(' ／ ') + '</td>', '');
    }
  }else if(lgTab === 'stock'){
    const all = lgMerge('stock'); total = all.length;
    openN = all.filter(function(d){ return !d._done; }).length;
    const list = all.filter(function(d){ return (!lgFilter || d.place === lgFilter) && passDone(d) && lgHit(d, q); });
    shown = list.length;
    cols = [100,104,180,84,180,88,null,132];
    head = '<tr><th>日期</th><th>位置</th><th>项目</th><th>公司</th><th>品牌 / 型号</th><th>数量</th><th>备注</th><th>操作</th></tr>';
    body = list.map(function(d){
      const editing = lgEdit && lgEdit.tab === lgTab && !lgEdit.isNew && String(lgEdit.id) === String(d.id);
      const main = tr(
        lgDateCell(d) + lgCell(d.place, '') + lgProjCell(d.proj) + lgCell(d.co, '') +
        lgCell(d.brand, 'lgModel') + lgCell(d.qty, 'lgQty') + lgCell(d.note, 'lgRes') + lgOpsCell(d),
        ' class="lgRow' + (editing ? ' editing' : '') + (d._pin ? ' pinned' : '') + (d._done ? ' done' : '') + '"');
      const editRow = editing ? tr('<td colspan="8" class="lgEditCell">' + lgFormHTML(lgTab, Object.assign({},d,lgEdit.draft||{}), false) + '</td>', ' class="lgEditRow"') : '';
      return main + editRow;
    }).join('');
    if(adding) body = tr('<td colspan="8" class="lgEditCell">' + lgFormHTML(lgTab, Object.assign({},lgEdit.rec||{date:todayStr()},lgEdit.draft||{}), true) + '</td>', ' class="lgEditRow lgAddRow"') + body;
  }else{
    const groups = E.logistics || [];
    const gi = Math.min(groups.length - 1, Math.max(0, (lgGroup || 1) - 1));
    const g = groups[gi] || {addr:'', items:[]};
    addr = g.addr || '';
    const all = g.items || []; total = all.length;
    const list = all.filter(function(d){ return lgHit(d, q); });
    shown = list.length;
    countPrefix = '第 ' + (gi + 1) + ' 组 / 共 ' + groups.length + ' 组 · ';
    cols = [56,120,null,56,64,160];
    head = '<tr><th>序号</th><th>品类</th><th>规格描述</th><th>单位</th><th>数量</th><th>物流单号</th></tr>';
    body = list.map(function(d){
      return tr(lgCell(d.no, 'lgQty') + lgCell(d.cat, '') + lgCell(d.spec, 'lgModel') +
        lgCell(d.unit, 'lgQty') + lgCell(d.qty, 'lgQty') + lgCell(d.waybill, ''), ' class="lgRow"');
    }).join('');
  }

  const box = document.getElementById('lgBody');
  if(box){
    /* 固定列宽：否则跨 8 列的编辑表单会把 auto 布局的列宽挤变形，点编辑时整张表会跳 */
    const colHtml = cols ? '<colgroup>' + cols.map(function(w){
      return w ? '<col style="width:' + w + 'px">' : '<col>';
    }).join('') + '</colgroup>' : '';
    box.innerHTML = (addr ? '<div class="lgAddr"><b>收货地址</b>' + esc(addr) + '</div>' : '') +
      '<div class="lgScroll"><table class="lgTbl'+(lgTab==='devices'?' rc411LgTable':'')+'">' + colHtml + '<thead>' + head + '</thead><tbody>' +
      (body || '<tr><td class="lgEmpty" colspan="8">' + ((q || lgFilter || doneOk !== 'all') ? '没有匹配的记录' : '还没有记录') + '</td></tr>') +
      '</tbody></table></div>';
  }

  const mod = lgModCount(lgTab);
  /* 与项目列表同一个位置、同一套文案：筛选条件 + 命中条数 */
  const scope = document.getElementById('lgScope');
  if(scope){
    const parts = [];
    if(liteDueOnly) parts.push('到期跟进');
    if(lgFilter) parts.push(lgFilter==='__repair'?'维修 / 返修':lgFilter==='__in'?'进货 / 收货':lgFilter);
    if(doneOk === 'open') parts.push('未完结');
    if(doneOk === 'done') parts.push('已完结');
    if(lgDateSort) parts.push('日期' + (lgDateSort === 'desc' ? '↓' : '↑'));
    if(lgDateFrom || lgDateTo) parts.push((lgDateFrom || '…') + '~' + (lgDateTo || '…'));
    scope.textContent = (parts.length ? '筛选：' + parts.join(' · ') + ' → ' : '共 ') + shown + ' 条' +
      (parts.length||lgTab==='devices' ? '' : ' · 未完结 ' + openN);
  }
  const addB = document.getElementById('lgAdd');
  if(addB) addB.style.display = editable ? '' : 'none';
  const resetB = document.getElementById('lgReset');
  if(resetB){
    resetB.style.display = editable ? '' : 'none';
    resetB.textContent = mod ? ('还原改动 ' + mod) : '还原改动';
    resetB.disabled = !mod;
    resetB.classList.toggle('off', !mod);
  }
  const csvB = document.getElementById('lgCsv');
  if(csvB) csvB.style.display = (lgTab === 'logistics') ? 'none' : '';
  const clrQ = document.getElementById('lgClearQ');
  if(clrQ) clrQ.hidden = !lgQ.trim();
  const dateB = document.getElementById('liteDate');
  if(dateB){
    const dtActive = !!(lgDateFrom || lgDateTo || lgDateSort);
    dateB.classList.toggle('on', dtActive);
    dateB.textContent = (lgDateFrom || lgDateTo) ? ((lgDateFrom||'…').slice(5)+'~'+(lgDateTo||'…').slice(5)) : (lgDateSort==='asc'?'日期↑':lgDateSort==='desc'?'日期↓':'日期');
  }
  const rstF = document.getElementById('lgSlipResetF');
  if(rstF) rstF.hidden = !(lgQ.trim() || lgFilter || lgDateFrom || lgDateTo || lgDateSort || liteDueOnly || (lgTab!=='devices' && doneOk!=='all'));

  /* 本视图内的交互（每次重渲染都要重绑） */
  const rootEl = document.getElementById('ledger');
  if(rootEl){
    rc411LedgerBind(rootEl);lgHydrateVouchers(rootEl,editable&&(typeof can130==="undefined"||can130));
    rootEl.querySelectorAll('[data-rc414-repeat]').forEach(b=>b.onclick=()=>{if(lgEdit)return;const d=lgMerge('devices').find(x=>String(x.id)===b.dataset.rc414Repeat);if(!d)return;const l=liteLink(d);lgStartAdd({kind:d.kind,proj:l.state==='linked'?l.project.proj:d.proj,projectKey:l.state==='linked'?liteRef(l.project):'',projectUnlinked:d.projectUnlinked||'',party:d.party||''});});
    rootEl.querySelectorAll('[data-dtopen]').forEach(function(b){
      b.onclick = function(ev){ ev.stopPropagation(); if(lgEdit)return toast('请先保存或取消当前编辑');openDatePop(b); };
    });
    rootEl.querySelectorAll('[data-lgedit]').forEach(b=>b.onclick=ev=>{ev.stopPropagation();if(lgEdit){toast('请先完成当前编辑');return;}const focus=b.dataset.rc415Focus;liteEditRow(b.dataset.lgedit);if(!focus)return;const form=document.getElementById('lgForm');if(!form)return;let target;if(focus==='association')target=form.querySelector('#liteProjectSelect');else if(/^(name|qty):\d+$/.test(focus)){const [key,n]=focus.split(':');target=form.querySelectorAll('[data-rc414-'+key+']')[Number(n)];}else target=Array.from(form.querySelectorAll('[data-f]')).find(el=>el.dataset.f===focus);target?.focus({preventScroll:true});});
    rootEl.querySelectorAll('[data-rc4-view]').forEach(b=>b.onclick=()=>{if(lgEdit)return;const id=b.dataset.rc4View;if(lgOpen.has(id))lgOpen.delete(id);else lgOpen.add(id);lgRenderBody();});
    rootEl.querySelectorAll('[data-rc4-flow]').forEach(b=>b.onclick=()=>liteEditRow(b.dataset.rc4Flow,true));
    rootEl.querySelectorAll('[data-lgmenu]').forEach(function(b){
      b.onclick = function(ev){ ev.stopPropagation(); lgRowMenu(b); };
    });
    rootEl.querySelectorAll('[data-lgpin]').forEach(function(b){
      b.onclick = function(ev){ ev.stopPropagation(); if(lgEdit)return toast('请先保存或取消当前编辑');lgTogglePin(lgTab, b.dataset.lgpin); };
    });
    rootEl.querySelectorAll('[data-lgdone]').forEach(function(b){
      b.onclick = function(ev){ ev.stopPropagation(); lgToggleDone(lgTab, b.dataset.lgdone); };
    });
    rootEl.querySelectorAll('[data-lgnew]').forEach(function(b){
      b.onclick = function(ev){ ev.stopPropagation(); lgStartAdd(); };
    });
    rootEl.querySelectorAll('[data-rp149-open]').forEach(function(b){
      b.onclick = function(ev){
        ev.stopPropagation();
        if(lgEdit){ toast('请先完成当前编辑'); return; }
        const id = String(b.dataset.rp149Open || '');
        rp149OpenReturnId = (rp149OpenReturnId === id) ? null : id;
        lgRenderBody();
      };
    });
    rootEl.querySelectorAll('[data-rp149-close]').forEach(function(b){
      b.onclick = function(ev){ ev.stopPropagation(); rp149OpenReturnId = null; lgRenderBody(); };
    });
    rootEl.querySelectorAll('.rp149Panel').forEach(function(panel){
      const updatePrev = function(){
        const typ = panel.querySelector('[data-rp149-type]')?.value || 'qualified';
        const deduct = typ === 'qualified' || typ === 'waived';
        panel.querySelectorAll('.rp149RetLine').forEach(function(row){
          const prev = row.querySelector('[data-rp149-prev]');
          const qtyEl = row.querySelector('[data-rp149-qty]');
          if(!prev || !qtyEl) return;
          const remRaw = row.dataset.rp149Rem;
          const unit = row.dataset.rp149Unit || '';
          const val = Number(qtyEl.value);
          if(remRaw === '' || !Number.isFinite(Number(remRaw))){
            prev.textContent = Number.isFinite(val) && val > 0 ? ('本次 ' + val + unit) : '';
            return;
          }
          const rem = Number(remRaw);
          if(!Number.isFinite(val) || val <= 0){ prev.textContent = '保持尚缺 ' + rem + unit; return; }
          if(!deduct){ prev.textContent = '不扣余额 · 仍缺 ' + rem + unit; return; }
          const next = +(rem - val).toFixed(4);
          prev.textContent = next < 0
            ? ('⚠ 超额 ' + Math.abs(next) + unit + '（将进待核对）')
            : ('预计尚缺 ' + rem + ' → ' + next + unit);
          prev.classList.toggle('warn', next < 0);
        });
      };
      panel.addEventListener('input', updatePrev);
      panel.addEventListener('change', updatePrev);
      updatePrev();
    });
    rootEl.querySelectorAll('[data-rp149-save]').forEach(function(b){
      b.onclick = function(ev){
        ev.stopPropagation();
        const id = String(b.dataset.rp149Save || '');
        const panel = rootEl.querySelector('.rp149Panel[data-rp149-panel="' + id + '"]');
        if(!panel) return;
        const type = panel.querySelector('[data-rp149-type]')?.value || 'qualified';
        const occurredAt = String(panel.querySelector('[data-rp149-date]')?.value || todayStr()).trim();
        const waybill = String(panel.querySelector('[data-rp149-waybill]')?.value || '').trim();
        const note = String(panel.querySelector('[data-rp149-note]')?.value || '').trim();
        const batchId = 'b_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
        const newEvs = [];
        panel.querySelectorAll('.rp149RetLine').forEach(function(row, idx){
          const val = Number(row.querySelector('[data-rp149-qty]')?.value);
          if(!Number.isFinite(val) || val <= 0) return;
          newEvs.push({
            eventId: genEventId149(idx),
            batchId,
            lineId: String(row.dataset.rp149Line || ''),
            type,
            qty: val,
            unit: String(row.dataset.rp149Unit || ''),
            waybill,
            occurredAt,
            note
          });
        });
        if(!newEvs.length){ toast('请至少填写一项大于 0 的回件数量'); return; }
        const ok = rp149PatchEvents(id, function(list){
          const seen = new Set(list.map(x => String(x.eventId || '')));
          for(const e of newEvs){ if(!seen.has(e.eventId)){ list.push(e); seen.add(e.eventId); } }
          return list;
        });
        if(ok){
          rp149OpenReturnId = null;
          lgRenderBody();
          toast('已登记 ' + newEvs.length + ' 项回件（' + rp149EventLabel(type) + '）');
        }
      };
    });
    rootEl.querySelectorAll('[data-rp149-next]').forEach(b=>{
      b.onclick=async ev=>{
        ev.stopPropagation();
        const id=b.dataset.rp149Next, prev=b.dataset.event, next=b.dataset.next;
        if(!await uiConfirm('更新这笔完整回件批次的状态，数量与设备不变。原状态仍保留在历史中。',{title:'更新回件状态',okText:'确认更新'}))return;
        const row=lgMerge('devices').find(d=>String(d.id)===id);
        const bal=row&&computeRepairBalances149([row]).byId.get(id);
        const old=bal?.events.find(e=>String(e.eventId)===prev);
        if(!old||bal.superseded.has(prev)||bal.reversedIds.has(prev)||!rp149CanAdvance(old.type,next)||!bal.lines.some(l=>l.lineId===old.lineId)){
          toast('这笔批次已变化，请重新查看');return;
        }
        if(rp149PatchEvents(id,list=>list.concat({...old,eventId:genEventId149('state'),supersedesId:prev,type:next,occurredAt:todayStr(),note:'更新回件状态'}))){
          lgRenderBody();toast('回件状态已更新，原记录保留');
        }
      };
    });
    rootEl.querySelectorAll('[data-rp149-undo]').forEach(function(b){
      b.onclick = function(ev){
        ev.stopPropagation();
        const raw = String(b.dataset.rp149Undo || '');
        const sep = raw.indexOf('|');
        if(sep < 0) return;
        const id = raw.slice(0, sep), targetId = raw.slice(sep + 1);
        const ok = rp149PatchEvents(id, function(list){
          if(list.some(x => x.type === 'reversal' && String(x.reversesId) === targetId)) return list;
          list.push({
            eventId: genEventId149('rev'),
            type: 'reversal',
            reversesId: targetId,
            occurredAt: todayStr(),
            note: '撤销原回件批次'
          });
          return list;
        });
        if(ok){ lgRenderBody(); toast('已撤销该笔回件，余额已恢复'); }
      };
    });
    rootEl.querySelectorAll('[data-rp149-confirm-close]').forEach(function(b){
      b.onclick = function(ev){
        ev.stopPropagation();
        if(lgEdit){ toast('请先完成当前编辑'); return; }
        lgToggleDone('devices', b.dataset.rp149ConfirmClose,{repairOnly:true});
      };
    });
    rootEl.querySelectorAll('[data-lgopen]').forEach(function(b){
      b.onclick = function(ev){
        ev.stopPropagation();
        const r = DATA.filter(function(x){ return String(x.idx) === String(b.dataset.lgopen); })[0];
        if(lgEdit){toast('请先完成当前编辑');return;}if(r) rc45Navigate(r.idx,false,'records'); else toast('未找到对应项目');
      };
    });
    const form=rootEl.querySelector('#lgForm');if(form){
      liteEventBind(form);rc420Bind(form);rc414Bind(form);
      const remember=()=>{if(lgEdit)lgEdit.draft=lgReadForm();};form.addEventListener('input',remember);form.addEventListener('change',remember);
      const select=form.querySelector('#liteProjectSelect');const update=()=>{const p=liteByRef(select.value);if(p&&(lgEdit?.isNew||!form.querySelector('[data-f=proj]').value.trim()))form.querySelector('[data-f=proj]').value=p.proj;remember();};if(select){const refresh=()=>{update();rc410ProjectContext(form);remember();};select.addEventListener('change',refresh);rc410ProjectContext(form);}
      const confirm=form.querySelector('#liteConfirmCandidate');if(confirm)confirm.onclick=()=>{select.value=confirm.dataset.ref;update();rc410ProjectContext(form);remember();confirm.remove();};
    }
    const search=rootEl.querySelector('#lgQ');if(search)search.disabled=!!lgEdit;const done=rootEl.querySelector('#lgDone');if(done)done.disabled=!!lgEdit;
    rootEl.querySelectorAll('[data-lgsave]').forEach(sv=>{ sv.onclick = lgSaveForm; });
    rootEl.querySelectorAll('[data-lgcancel]').forEach(cc=>{ cc.onclick = function(){ if(lgEdit?.isNew)lgCleanupDraftVouchers(lgEdit.id); lgEdit = null; lgRenderBody(); }; });
    rootEl.querySelectorAll('[data-copy146]').forEach(b=>b.onclick=ev=>{
      ev.stopPropagation();
      const v=b.dataset.copy146||''; if(!v)return;
      if(navigator.clipboard?.writeText) navigator.clipboard.writeText(v).then(()=>toast('已复制：'+v),()=>toast('复制失败，请手动复制'));
      else { const ta=document.createElement('textarea'); ta.value=v; document.body.appendChild(ta); ta.select(); try{document.execCommand('copy');toast('已复制：'+v);}catch(e){} ta.remove(); }
    });
    const dn = rootEl.querySelector('[data-lgdelnow]');
    if(dn) dn.onclick = function(){ if(lgEdit) lgDeleteRow(lgEdit.tab, lgEdit.id); };
  }
}

/* ---------- 导出本表 ---------- */
function lgExportCsv(tab){
  const rows = lgMerge(tab);
  let head, line;
  if(tab === 'devices'){
    head = ['日期','类型','项目','进出方','型号','数量','物流单号','地址','原因','结果','备注','下一步','下次跟进（历史）','状态（历史）','来源','寄回物流单号','处理履历(JSON)','快递公司','设备明细(JSON)'];
    line = function(d){
      return [d.date, d.kind, d.proj, d.party, d.model, d.qty, d.waybill, d.addr, d.reason, d.result, d.note,d.nextAction,d.nextDate,
        d.rc412Movement==='1'?'':d._done ? '已完结' : '未完结',
        d._new ? '新增' : (d._edited ? '已改' : '源表'),d.returnWaybill,d.liteHistory,d.rc412Carrier,d.rc412Items];
    };
  }else{
    head = ['日期','位置','项目','公司','品牌/型号','数量','备注','状态','来源'];
    line = function(d){ return [d.date, d.place, d.proj, d.co, d.brand, d.qty, d.note,
      d._done ? '已完结' : '未完结',
      d._new ? '新增' : (d._edited ? '已改' : '源表')]; };
  }
  const q = function(v){ return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
  const lines = [head.map(q).join(',')];
  rows.forEach(function(d){ lines.push(line(d).map(q).join(',')); });
  const blob = new Blob(['\ufeff' + lines.join('\r\n')], {type:'text/csv;charset=utf-8'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = '台账_' + (tab === 'devices' ? '设备进出' : '库存台账') + '_' + todayStr() + '.csv';
  a.click();
  toast('已导出 ' + rows.length + ' 行');
}

/* 日期列表头弹层：排序方向 + 起止日期，跟表格类工具的用法一致 */
function openDatePop(btn){
  document.querySelectorAll('.dtPop, .rowMenu').forEach(function(x){ x.remove(); });
  const m = document.createElement('div');
  m.className = 'dtPop';
  m.innerHTML =
    '<button class="dtOpt' + (lgDateSort === 'desc' ? ' on' : '') + '" data-sort="desc"><i>↓</i>时间从新到旧排序</button>' +
    '<button class="dtOpt' + (lgDateSort === 'asc' ? ' on' : '') + '" data-sort="asc"><i>↑</i>时间从旧到新排序</button>' +
    '<div class="dtRange">' +
      '<input type="date" data-dt="from" value="' + esc(lgDateFrom) + '" title="开始日期">' +
      '<span>~</span>' +
      '<input type="date" data-dt="to" value="' + esc(lgDateTo) + '" title="结束日期">' +
    '</div>' +
    '<div class="dtFoot">' +
      '<button class="btn sm ghost" data-dtact="reset">重置</button>' +
      '<button class="btn sm primary" data-dtact="ok">确定</button>' +
    '</div>';
  document.body.appendChild(m);
  const box = btn.getBoundingClientRect();
  const w = m.offsetWidth || 224;
  m.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, box.left)) + 'px';
  m.style.top = (box.bottom + 6) + 'px';
  m.querySelectorAll('[data-sort]').forEach(function(b){
    b.onclick = function(){ lgDateSort = b.dataset.sort; m.remove(); lgRenderBody(); };
  });
  m.querySelector('[data-dtact="reset"]').onclick = function(){
    lgDateSort = ''; lgDateFrom = ''; lgDateTo = ''; m.remove(); lgRenderBody();
  };
  m.querySelector('[data-dtact="ok"]').onclick = function(){
    lgDateFrom = m.querySelector('[data-dt="from"]').value || '';
    lgDateTo   = m.querySelector('[data-dt="to"]').value || '';
    m.remove(); lgRenderBody();
  };
  setTimeout(function(){
    const close = function(ev){ if(!m.contains(ev.target)){ m.remove(); document.removeEventListener('click', close); } };
    document.addEventListener('click', close);
  }, 0);
}

/* 新增一条记录：工具栏的「＋ 新增记录」和每行操作列的「＋」都走这里 */
function lgStartAdd(prefill={}){
  if(!lgTabEditable()||lgEdit){toast('请先完成当前编辑');return;}
  const linked=liteByRef(liteProjectFilter);if(linked)prefill=Object.assign({proj:linked.proj,projectKey:liteRef(linked)},prefill);
  liteDueOnly=false; lgDone='all'; lgFilter=''; lgQ=''; lgDateFrom=''; lgDateTo=''; const q=document.getElementById('lgQ');if(q)q.value='';
  let newId;try{newId=lgNewRecordId(lgTab);}catch(e){toast(e.message);return;}
  lgEdit = {tab: lgTab, id:newId,
            isNew: true, rec: Object.assign({date:todayStr(),kind:'出货'},prefill)};
  lgOpen.clear();
  lgRenderBody();
  const first = document.querySelector('#lgForm [data-f]');
  if(first) first.focus();
}

/* ---------- 绑定（外壳只建一次） ---------- */
function lgBind(){
  const rootEl = document.getElementById('ledger');
  rootEl.addEventListener('click',e=>{if(lgEdit&&!e.target.closest('#lgForm')&&e.target.closest('button,select,input')){e.preventDefault();e.stopImmediatePropagation();toast('请先保存或取消当前台账编辑');}},true);
  rootEl.querySelectorAll('#lgTabs button').forEach(function(b){
    b.onclick = function(){
      lgTab = b.dataset.lgtab; lgFilter = ''; lgQ = ''; lgGroup = 1; lgDone = 'all';
      lgOpen.clear(); lgEdit = null;
      rootEl.querySelectorAll('#lgTabs button').forEach(function(x){ x.classList.toggle('on', x === b); });
      const qi = document.getElementById('lgQ'); if(qi) qi.value = '';
      lgRenderBody();
    };
  });
  const dueBtn=document.getElementById('liteDue'); if(dueBtn)dueBtn.onclick=()=>{liteDueOnly=!liteDueOnly;if(liteDueOnly){lgDone='open';lgFilter='';lgDateFrom='';lgDateTo='';}lgRenderBody();};
  const dateBtn=document.getElementById('liteDate');if(dateBtn)dateBtn.onclick=()=>openDatePop(dateBtn);
  const qi = document.getElementById('lgQ');
  if(qi) qi.oninput = function(e){ lgQ = e.target.value; lgRenderBody(); };
  const fi = document.getElementById('lgFilter');
  if(fi) fi.onchange = function(e){
    const v = e.target.value;
    if(lgTab === 'logistics') lgGroup = v ? Number(v) : 1;
    else lgFilter = v;
    lgRenderBody();
  };
  const addB = document.getElementById('lgAdd');
  if(addB) addB.onclick = function(){ lgStartAdd(); };
  const dsel = document.getElementById('lgDone');
  if(dsel) dsel.onchange = function(e){ liteDueOnly=false; lgDone = e.target.value || 'all'; lgRenderBody(); };
  const fb = document.getElementById('lgFootBtn');
  if(fb) fb.onclick = function(){
    const box = document.getElementById('lgFootMore');
    if(!box) return;
    const open = box.hasAttribute('hidden');
    if(open) box.removeAttribute('hidden'); else box.setAttribute('hidden', '');
    fb.setAttribute('aria-expanded', open ? 'true' : 'false');
  };
  const resetB = document.getElementById('lgReset');
  if(resetB) resetB.onclick = function(){ lgResetTab(lgTab); };
  const csvB = document.getElementById('lgCsv');
  if(csvB) csvB.onclick = function(){ lgExportCsv(lgTab); };
  const clrQ = document.getElementById('lgClearQ');
  if(clrQ) clrQ.onclick = function(){ if(lgEdit)return; lgQ = ''; const qEl = document.getElementById('lgQ'); if(qEl){ qEl.value = ''; qEl.focus(); } lgRenderBody(); };
  const rstF = document.getElementById('lgSlipResetF');
  if(rstF) rstF.onclick = function(){ if(lgEdit)return; lgQ = ''; lgFilter = ''; lgDateFrom = ''; lgDateTo = ''; lgDateSort = ''; liteDueOnly = false; lgDone = 'all'; const qEl = document.getElementById('lgQ'); if(qEl) qEl.value = ''; lgRenderBody(); };
  const moreB = document.getElementById('lgMoreBtn'), moreM = document.getElementById('lgMoreMenu');
  if(moreB && moreM){
    moreB.onclick = function(ev){ ev.stopPropagation(); const open = moreM.hasAttribute('hidden'); if(open) moreM.removeAttribute('hidden'); else moreM.setAttribute('hidden',''); moreB.setAttribute('aria-expanded', open?'true':'false'); };
    document.addEventListener('click', function(ev){ if(!moreM.hasAttribute('hidden') && !ev.target.closest('.lgSlipMoreWrap150')){ moreM.setAttribute('hidden',''); moreB.setAttribute('aria-expanded','false'); } });
  }
  /* Esc 取消编辑；Ctrl/⌘+Enter 保存 */
  rootEl.addEventListener('keydown', function(e){
    if(e.key === 'Escape'){
      if(lgEdit){ e.preventDefault(); lgEdit = null; lgRenderBody(); return; }
      if(moreM && !moreM.hasAttribute('hidden')){ moreM.setAttribute('hidden',''); if(moreB) moreB.setAttribute('aria-expanded','false'); }
      rootEl.querySelectorAll('.rc415RowMenu150:not([hidden])').forEach(function(m){ m.setAttribute('hidden',''); });
      return;
    }
    if(lgEdit && e.key === 'Enter' && (e.ctrlKey || e.metaKey)){ e.preventDefault(); lgSaveForm(); }
  });
}

function renderLedger(){
  const box = document.getElementById('ledger');
  if(!box) return;
  const tb = document.querySelector('.toolbar');
  if(tb){
    Array.prototype.forEach.call(tb.children, function(ch){
      if(ch.id !== 'viewSeg') ch.style.display = 'none';
    });
    tb.classList.add('wb-min');
  }
  const kp = document.getElementById('kpis'); if(kp) kp.style.display = 'none';
  const lw = document.getElementById('listWrap'); if(lw){ lw.hidden = true; lw.style.display = 'none'; }
  const bd = document.getElementById('board');    if(bd){ bd.hidden = true; bd.style.display = 'none'; }
  /* 工作台靠 hidden 控制，不能设 inline display:none，否则切回去就显示不出来 */
  const wb = document.getElementById('workbench'); if(wb) wb.hidden = true;
  box.hidden = false; box.style.display = '';
  if(box.dataset.built !== '1'){
    box.innerHTML = lgShellHTML();
    box.dataset.built = '1';
    lgBind();
  }
  lgRenderBody();
}
const VIEW_NAME = {workbench:'工作台', list:'项目列表', board:'项目看板', ledger:'台账'};
function syncShell(){
  if(ui.view==='workbench'||ui.view==='ledger')document.body.dataset.primary149=ui.view;
  else delete document.body.dataset.primary149;
  document.body.classList.toggle('liteLedgerMode',ui.view==='ledger');
  const t = document.getElementById('viewTitle');
  if(t && t.textContent !== (VIEW_NAME[ui.view] || '项目列表')) t.textContent = VIEW_NAME[ui.view] || '项目列表';
  const nav = document.getElementById('viewSeg');
  if(nav) [...nav.querySelectorAll('button')].forEach(b=>b.classList.toggle('on', b.dataset.v === ui.view));
  document.body.classList.remove('navOpen');
}

/* RC4.5: single project editor, parked in a hidden container only while not mounted. */
let rc43Key=null,rc43Tab='overview',rc45Temporary=null,rc45Excluded=null;
const rc43Tabs=[['overview','项目概览'],['progress','项目进展'],['photos','项目资料'],['records','业务台账']];
function rc43Files(r){return ['sign','equip','site'].flatMap(kind=>imgList(r,kind).map(x=>({...x,kind})));}
function rc45FormActive(){return !!(infoEditKey||flowEditKey||rc412Draft);}
function rc44Park(){const d=document.getElementById('drawer');if(!d||!d.classList.contains('rc44Embedded'))return false;document.getElementById('rc45Parking').appendChild(d);d.classList.remove('rc44Embedded');return true;}
function rc44SetTab(tab,fromSwipe=false){
  if(rc45FormActive()&&tab!==rc43Tab){toast('请先保存或取消当前编辑');return;}
  if(tab==='contacts')tab='overview';
  let index=rc43Tabs.findIndex(x=>x[0]===tab);
  if(index<0){index=0;tab='overview';}
  const d=document.getElementById('drawer');
  const oldIndex=rc43Tabs.findIndex(x=>x[0]===d?.dataset.rc44Tab);
  rc43Tab=tab;
  if(d)d.dataset.rc44Tab=tab;
  const nav=document.querySelector('#rc43Panel .pm149DetailTabs');
  if(nav){
    if(!fromSwipe)nav.style.removeProperty('--pt-duration');
    nav.style.setProperty('--pt-index',index);
    nav.querySelectorAll('[data-rc43-tab]').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.rc43Tab===tab)));
  }
  if(tab==='photos'||tab==='overview')autosizeIe();
  if(nav&&d?.classList.contains('rc44Embedded')&&oldIndex>=0&&oldIndex!==index
      &&!matchMedia('(prefers-reduced-motion: reduce)').matches){
    const body=d.querySelector('#dBody');
    if(body?.animate){
      body._pm149TabMotion?.cancel();
      body._pm149TabMotion=body.animate([
        {opacity:.92,transform:'translateX('+(index>oldIndex?5:-5)+'px)'},
        {opacity:1,transform:'translateX(0)'}
      ],{duration:185,easing:'cubic-bezier(.22,.78,.25,1)'});
    }
  }
}
function pm149BindDetailSwipe(panel){
  if(!panel||panel.dataset.ptSwipe)return;
  const nav=panel.querySelector('.pm149DetailTabs');
  if(!nav)return;
  panel.dataset.ptSwipe='1';
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  let gesture=null,frame=0;
  const interactive='button,a,input,select,textarea,label,[contenteditable],[role="button"],[role="tab"],[role="dialog"],img,svg,figure,table,.gal,.dz,.lgBody,.lgTbl,.rc415Ticket';
  const busy=()=>rc45FormActive()||(typeof lgEdit!=='undefined'&&!!lgEdit)||
    (typeof liteDrawerDraft==='function'&&!!liteDrawerDraft());
  function finish(next){
    const g=gesture;
    gesture=null;
    if(frame){cancelAnimationFrame(frame);frame=0;}
    if(g?.dragging){
      const delta=(next===undefined?0:g.slot*(next-g.index))-g.painted;
      nav.style.setProperty('--pt-duration',Math.round(Math.min(270,Math.max(130,115+Math.abs(delta)*1.55)))+'ms');
      nav.style.removeProperty('--pt-drag');
      delete nav.dataset.ptDragging;
    }
    if(next!==undefined&&rc43Tabs[next])rc44SetTab(rc43Tabs[next][0],true);
  }
  panel.addEventListener('touchstart',event=>{
    if(gesture)finish();
    const node=event.target,t=event.touches[0];
    if(event.touches.length!==1||!t||!node.closest||!node.closest('#drawer.rc44Embedded #dBody')||
      node.closest(interactive)||busy()||!matchMedia('(pointer:coarse)').matches||
      t.clientX<24||t.clientX>innerWidth-24||!window.getSelection()?.isCollapsed)return;
    for(let cur=node;cur&&cur!==panel;cur=cur.parentElement){
      if(cur.scrollWidth>cur.clientWidth+3&&/^(auto|scroll)$/.test(getComputedStyle(cur).overflowX))return;
    }
    const a=nav.querySelector('[data-rc43-tab="overview"]');
    const b=nav.querySelector('[data-rc43-tab="progress"]');
    if(!a||!b)return;
    const slot=b.getBoundingClientRect().left-a.getBoundingClientRect().left;
    const index=rc43Tabs.findIndex(x=>x[0]===rc43Tab);
    if(slot<=0||index<0)return;
    const at=performance.now();
    gesture={id:t.identifier,x:t.clientX,y:t.clientY,at,tab:rc43Tab,index,slot,
      locked:false,dragging:false,dragStart:0,painted:0,dx:0,samples:[{x:t.clientX,at}]};
  },{passive:true});
  panel.addEventListener('touchmove',event=>{
    const g=gesture,t=event.touches[0];
    if(!g)return;
    if(event.touches.length!==1||t.identifier!==g.id||g.tab!==rc43Tab||busy()){finish();return;}
    const dx=t.clientX-g.x,dy=t.clientY-g.y;
    if(!g.locked){
      if(Math.abs(dy)>12&&Math.abs(dy)>Math.abs(dx)*.82){finish();return;}
      if(Math.abs(dx)<10||Math.abs(dx)<Math.abs(dy)*1.42)return;
      g.locked=true;
      if(!reduce.matches){
        const x=getComputedStyle(nav,'::before').transform;
        g.dragStart=(x==='none'?g.slot*g.index:new DOMMatrixReadOnly(x).m41)-g.slot*g.index;
        g.painted=g.dragStart;g.dragging=true;
      }
    }
    const at=performance.now();
    g.samples.push({x:t.clientX,at});
    g.samples=g.samples.filter((v,i,all)=>at-v.at<=110||i===all.length-1);
    g.dx=dx;
    if(!g.dragging||frame)return;
    frame=requestAnimationFrame(()=>{
      frame=0;
      if(gesture!==g)return;
      const low=g.index===0?0:-g.slot,high=g.index===rc43Tabs.length-1?0:g.slot;
      const offset=Math.min(high,Math.max(low,g.dragStart-g.dx*.92));
      g.painted=offset;
      nav.dataset.ptDragging='1';
      nav.style.setProperty('--pt-drag',offset+'px');
    });
  },{passive:true});
  panel.addEventListener('touchcancel',()=>finish(),{passive:true});
  panel.addEventListener('touchend',event=>{
    const g=gesture;
    if(!g)return;
    const t=Array.from(event.changedTouches).find(item=>item.identifier===g.id);
    if(!t||!g.locked||event.touches.length||busy()||g.tab!==rc43Tab||!window.getSelection()?.isCollapsed){finish();return;}
    const at=performance.now(),dx=t.clientX-g.x,dy=t.clientY-g.y;
    const sample=g.samples.find(v=>at-v.at>=24&&at-v.at<=130);
    const velocity=sample?(t.clientX-sample.x)/(at-sample.at):0;
    const quick=Math.abs(dx)>=34&&Math.sign(velocity)===Math.sign(dx)&&Math.abs(velocity)>=.52;
    const far=Math.abs(dx)>=Math.min(60,Math.max(44,g.slot*.67));
    if((!far&&!quick)||Math.abs(dx)<Math.abs(dy)*1.48){finish();return;}
    const index=g.index+(dx<0?1:-1);
    finish(rc43Tabs[index]?index:undefined);
  },{passive:true});
}
function rc43PanelHTML(r){const photos=rc43Files(r).length;return '<section class="rc43Panel" id="rc43Panel" aria-label="'+esc(r.proj)+' 项目详情"><div class="rc43Tabs"><div class="pm149DetailTabs" role="tablist" aria-label="项目详情" style="--pt-index:'+Math.max(0,rc43Tabs.findIndex(x=>x[0]===rc43Tab))+'">'+rc43Tabs.map(([k,label])=>'<button type="button" class="rc43Tab" role="tab" aria-selected="'+(rc43Tab===k)+'" data-rc43-tab="'+k+'"'+(k==='photos'?' aria-label="项目资料，'+photos+' 张"':'')+'>'+label+(k==='photos'?'<span class="pm149TabCount" aria-hidden="true" title="'+photos+' 张照片"> '+(photos>99?'99+':photos)+'</span>':'')+'</button>').join('')+'</div><button type="button" class="btn sm ghost rc43Full" data-rc44-close aria-label="收起项目详情" title="收起项目详情"><span class="pm149CloseLabel">收起</span><svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="m4 10 4-4 4 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div>'+(rc45Temporary===r.k?'<div class="rc45Temp">临时定位：此项目不在当前筛选范围内，收起后恢复原列表。</div>':'')+'<div class="rc44Mount" id="rc44Mount"></div></section>';}
function rc44Attach(){const d=document.getElementById('drawer'),m=document.getElementById('rc44Mount');if(!d||!m)return false;m.appendChild(d);d.classList.add('rc44Embedded','on');pm149BindDetailSwipe(m.closest('.rc43Panel'));rc44SetTab(rc43Tab);return true;}
function rc43Apply(){const root=document.getElementById('rows');if(!root)return;rc44Park();root.querySelector('#rc43Panel')?.remove();let matched=false;root.querySelectorAll('.row[data-open]').forEach(el=>{const r=DATA.find(x=>String(x.idx)===el.dataset.open);const on=!!(r&&r.k===rc43Key);el.classList.toggle('rc43Selected',on);el.querySelector('.rc43Toggle')?.setAttribute('aria-expanded',String(on));if(on){matched=true;el.insertAdjacentHTML('afterend',rc43PanelHTML(r));}});const d=document.getElementById('drawer');if(matched&&d.classList.contains('on')&&curKey===rc43Key)rc44Attach();else if(!matched){if(rc43Key){liteRememberDraft();rc45Excluded=rc43Key;}rc43Key=null;rc43Tab='overview';rc45Temporary=null;d.classList.remove('on');curKey=null;}}
function rc44Mount(r,focus){const root=document.getElementById('rows');const row=ui.view==='list'&&root?.querySelector('.row[data-open="'+r.idx+'"]');if(!row)return false;if(rc43Key!==r.k){rc43Key=r.k;rc43Tab='overview';rc43Apply();}else if(!document.getElementById('rc44Mount'))rc43Apply();if(focus)rc43Tab='progress';return rc44Attach();}
function rc45Reveal(r,focus){const row=document.querySelector('#rows .row[data-open="'+r.idx+'"]');if(row){const top=row.getBoundingClientRect().top;const head=document.querySelector('.topbar')?.getBoundingClientRect().bottom||0;if(top<head||top>innerHeight-100)row.scrollIntoView({block:'start'});}if(focus){const field=document.getElementById('nText');field?.focus();field?.scrollIntoView({block:'nearest'});}}
function rc45Navigate(idx,focus=false,tab='overview'){if(focus)tab='progress';const r=DATA.find(x=>String(x.idx)===String(idx));if(!r)return;if(lgEdit||rc45FormActive()&&curKey!==r.k){toast('请先保存或取消当前编辑');return;}if(rc43Key===r.k&&curKey===r.k&&document.getElementById('drawer').classList.contains('rc44Embedded')){rc44SetTab(tab);rc45Reveal(r,focus);return;}liteRememberDraft();if(curKey&&curKey!==r.k)closeDrawer(true);rc45Excluded=null;if(ui.view!=='list'){liteViewScroll[ui.view]=liteScrollSnapshot();ui.view='list';resetProjectListFilters();}rc45Temporary=filtered().some(x=>x.k===r.k)?null:r.k;rc43Key=r.k;rc43Tab=tab;render();openDrawer(r.idx,focus);rc44SetTab(tab);requestAnimationFrame(()=>rc45Reveal(r,focus));}
function rc43ToggleRow(idx){const r=DATA.find(x=>String(x.idx)===String(idx));if(!r)return;if(lgEdit||rc45FormActive()){toast('请先保存或取消当前资料编辑');return;}const tip=document.getElementById('rowTip');if(tip)tip.hidden=true;if(rc43Key===r.k&&document.getElementById('drawer').classList.contains('rc44Embedded')){closeDrawer();return;}rc45Navigate(r.idx);}
function rc43Bind(){const root=document.getElementById('rows');if(!root)return;root.addEventListener('click',ev=>{const b=ev.target.closest?.('#rc43Panel button');if(!b)return;if(b.dataset.rc43Tab){rc44SetTab(b.dataset.rc43Tab);}else if(b.hasAttribute('data-rc44-close'))closeDrawer();});}

function render(){window.adapt109?.();
  rc411Index=null;
  const rc44Was=rc44Park();
  if(rc44Was&&ui.view!=='list'){liteRememberDraft();document.getElementById('drawer').classList.remove('on');curKey=null;rc43Key=null;rc43Tab='overview';rc45Temporary=null;}
  syncShell();
  renderStageChips();
  renderKPI();
  refreshOwnerOptions();
  updateTrashBadge();

  /* 附属台账只读视图：独立渲染后早退，不触碰项目列表/看板/工作台的绑定 */
  const lgBox = document.getElementById('ledger');
  if(ui.view === 'ledger'){ renderLedger(); return; }
  if(lgBox){ lgBox.hidden = true; lgBox.style.display = 'none'; }
  const rows = filtered();
  renderScope(rows.length);
  if(ui.view==='list'&&rc43Key&&!rows.some(x=>x.k===rc43Key)&&(rc45Temporary===rc43Key||rc45FormActive())){const target=DATA.find(x=>x.k===rc43Key);if(target){rc45Temporary=target.k;rows.unshift(target);}}
  else if(rc45Temporary&&rows.some(x=>x.k===rc45Temporary))rc45Temporary=null;
  const wbBox = document.getElementById('workbench');
  const kpiBox = document.getElementById('kpis');
  const tbBox = document.querySelector('.toolbar');
  /* 视图切换按钮 #viewSeg 长在 .toolbar 里：整条隐藏会把用户关在工作台里出不来，
     所以只在工作台藏掉筛选控件本身，seg 保留（否则连「列表 / 看板」都点不到） */
  if(tbBox){
    const wbMode = (ui.view === 'workbench');
    Array.prototype.forEach.call(tbBox.children, ch=>{
      if(ch.id === 'viewSeg') return;
      ch.style.display = wbMode ? 'none' : '';
    });
    tbBox.classList.toggle('wb-min', wbMode);
  }
  if(ui.view === 'workbench'){
    /* 工作台自带指标与筛选入口：Top 的 KPI 与筛选条要收起，否则同屏两套数字 */
    document.getElementById('listWrap').hidden = true;
    document.getElementById('listWrap').style.display = 'none';
    document.getElementById('board').hidden = true;
    document.getElementById('board').style.display = 'none';
    if(kpiBox) kpiBox.style.display = 'none';
    const wasHidden = wbBox.hidden;
    wbBox.hidden = false;
    wbBox.innerHTML = wbWorkbenchHTML();
    if(wasHidden){ wbBox.classList.remove('wb-in'); void wbBox.offsetWidth; wbBox.classList.add('wb-in'); }
    wbBind();
  }else{
    document.getElementById('listWrap').hidden = false;
    if(kpiBox) kpiBox.style.display = '';
    wbBox.hidden = true;
    wbBox.classList.remove('wb-in');
  }
  if(ui.view==='list'){
    document.getElementById('listWrap').style.display = '';
    document.getElementById('board').hidden = true;
    document.getElementById('board').style.display = 'none';
    document.getElementById('rows').innerHTML = rows.length
      ? rows.map(rowHTML).join('')
      : '<div class="empty">没有符合条件的项目</div>';
    rc43Apply();

  }else if(ui.view==='board'){
    document.getElementById('listWrap').hidden = true;
    document.getElementById('listWrap').style.display = 'none';
    document.getElementById('board').hidden = false;
    document.getElementById('board').style.display = 'grid';
    document.getElementById('board').innerHTML = STAGES.map(s=>{
      const items = rows.filter(r=>r.stage===s);
      return `<div class="col"><h3>${s}<span>${items.length}</span></h3>${items.map(cardHTML).join('')||'<div style="font-size:11.5px;color:#98a1ac;padding:6px 2px">—</div>'}</div>`;
    }).join('');
  }
  document.querySelectorAll('[data-open]').forEach(el=>{
    el.onclick = ev=>{
      if(ev.target.closest('[data-add]') || ev.target.closest('[data-fix]') || ev.target.closest('[data-more]') || ev.target.closest('[data-edit]') || ev.target.closest('[data-del]') || ev.target.closest('[data-stage]') || ev.target.closest('[data-brand]') || ev.target.closest('[data-pin]') || ev.target.closest('[data-color]')) return;
      if(ui.view==='list' && el.matches('#rows .row')){rc43ToggleRow(el.dataset.open);return;}
      rc45Navigate(el.dataset.open);
    };
  });
  /* 行尾只剩「记录进展」「删除」这类就地操作；编辑统一走详情 → 项目信息 → 编辑项目 */
  /* 置顶切换 */
  document.querySelectorAll('[data-pin]').forEach(el=>{
    el.onclick = ev=>{
      ev.stopPropagation();
      const r = DATA.find(x=>String(x.idx)===String(el.dataset.pin));
      if(!r){ toast('项目不存在'); rebuild(); render(); return; }
      togglePin(r);
    };
  });
  /* 颜色标记：点色点弹调色板 */
  document.querySelectorAll('[data-color]').forEach(el=>{
    el.onclick = ev=>{
      ev.stopPropagation();
      const r = DATA.find(x=>String(x.idx)===String(el.dataset.color));
      if(!r){ toast('项目不存在'); rebuild(); render(); return; }
      inlineColorMenu(el, r);
    };
  });
  document.querySelectorAll('[data-fix]').forEach(el=>{
    el.onclick = ev=>{
      ev.stopPropagation();
      const r = DATA.find(x=>String(x.idx)===String(el.dataset.fix));
      if(!r){ toast('项目不存在'); rebuild(); render(); return; }
      toggleRepair(r);
    };
  });
  document.querySelectorAll('[data-add]').forEach(el=>{
    el.onclick = ev=>{ ev.stopPropagation(); rc45Navigate(el.dataset.add, true); };
  });
  document.querySelectorAll('[data-del]').forEach(el=>{
    el.onclick = ev=>{
      ev.stopPropagation();
      const r = DATA.find(x=>String(x.idx)===String(el.dataset.del));
      if(r) openDelModal(r.k);
      else { toast('项目不存在或已被删除'); rebuild(); render(); }
    };
  });
  /* 行尾「⋯」：编辑项目 / 删除项目收进带文字的菜单，删除不再紧邻「记录进展」 */
  document.querySelectorAll('[data-more]').forEach(el=>{
    el.onclick = ev=>{ ev.stopPropagation(); rowMoreMenu(el); };
  });
  /* 项目名保持内联改名能力，但入口收进行尾的 ⋯ 菜单（单击名字是打开详情） */
  /* 品牌内联编辑：双击修改品牌 */
  document.querySelectorAll('[data-brand]').forEach(el=>{
    el.ondblclick = ev=>{
      ev.stopPropagation();
      const r = DATA.find(x=>String(x.idx)===String(el.dataset.brand));
      if(!r) return;
      inlineBrand(el, r);
    };
  });
  /* 阶段内联修改：点击弹出阶段菜单 */
  document.querySelectorAll('[data-stage]').forEach(el=>{
    el.onclick = ev=>{
      ev.stopPropagation();
      const r = DATA.find(x=>String(x.idx)===String(el.dataset.stage));
      if(!r) return;
      inlineStageMenu(el, r);
    };
  });
  if(ui.view==='list'&&rc44Was&&rc43Key&&curKey===rc43Key&&!liteDrawerDraft()&&!rc45FormActive()){const r=DATA.find(x=>x.k===curKey);if(r)openDrawer(r.idx);}
}

/* 行尾「⋯」：把低频操作（改名、删除）收成带文字菜单，避免删除紧挨着记进展 */
let projectMenu24=null;
function rowMoreMenu(btn){
  const same=projectMenu24?.btn===btn;
  projectMenu24?.close();
  if(same)return;
  document.querySelectorAll('.rowMenu').forEach(x=>x.remove());
  const idx = btn.dataset.more;
  const r = DATA.find(x=>String(x.idx)===String(idx));
  if(!r) return;
  const m = document.createElement('div');
  m.className = 'rowMenu project24';
  m.innerHTML = '<button data-act="edit">编辑项目</button>' +
                '<button data-act="repair">' + (r.repairTag ? '取消维修过标记' : '标记为维修过') + '</button>' +
                '<button data-act="del" class="danger">删除项目</button>';
  const ac=new AbortController(),opts={capture:true,signal:ac.signal};
  function close(){
    ac.abort();m.remove();btn.setAttribute('aria-expanded','false');
    if(projectMenu24?.btn===btn)projectMenu24=null;
  }
  projectMenu24={btn,close};
  btn.setAttribute('aria-expanded','true');
  m.setAttribute('role','group');m.setAttribute('aria-label','项目操作');
  document.body.appendChild(m);
  const outside=e=>{if(!btn.contains(e.target)&&!m.contains(e.target))close()};
  document.addEventListener('pointerdown',outside,opts);
  document.addEventListener('focusin',outside,opts);
  window.addEventListener('resize',close,opts);
  window.addEventListener('scroll',e=>{if(e.target!==m)close()},opts);
  window.addEventListener('keydown',e=>{
    if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();close();btn.focus({preventScroll:true});return}
    if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return;
    e.preventDefault();e.stopImmediatePropagation();
    const buttons=[...m.querySelectorAll('button')],n=buttons.length;
    const pos=buttons.indexOf(document.activeElement);
    buttons[e.key==='Home'?0:e.key==='End'?n-1:(pos+n+(e.key==='ArrowUp'?-1:1))%n].focus({preventScroll:true});
  },opts);
  const box = btn.getBoundingClientRect();
  const w = m.offsetWidth || 128;
  m.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, box.right - w)) + 'px';
  m.style.top = Math.max(6,box.bottom+4+m.offsetHeight>innerHeight-8?box.top-4-m.offsetHeight:box.bottom+4)+'px';
  m.querySelector('[data-act="edit"]').onclick=()=>{
    close();if(rc45FormActive()||lgEdit)return toast('请先结束当前编辑');
    rc45Navigate(r.idx);if(curKey===r.k){document.getElementById('fxEdit')?.click();requestAnimationFrame(()=>document.getElementById('ieForm')?.scrollIntoView({block:'nearest'}));}
  };
  m.querySelector('[data-act="repair"]').onclick = ()=>{ close(); toggleRepair(r); };
  m.querySelector('[data-act="del"]').onclick = ()=>{ close(); openDelModal(r.k); };
  m.querySelector('button').focus({preventScroll:true});
}
/* 录入时间 → HH:MM；源表条目没有 ts，返回空 */
function hhmm(ts){
  const t = Number(ts) || 0;
  if(!t) return '';
  const d = new Date(t);
  if(isNaN(d.getTime())) return '';
  const p = n => String(n).padStart(2, '0');
  return p(d.getHours()) + ':' + p(d.getMinutes());
}
/* 「最新进展」列：显示最后一天的所有进展（最多 3 条），而不是只留最后一句。
   同一天陆续记了好几条时，前面那些会被一条盖掉，看不到当天到底做了什么。 */
function lastDayList(r){
  const d = rc411LatestDate(r);
  if(!d) return [];
  /* 按录入时刻倒序：同一天可能补记，数组顺序不一定等于时间顺序；
     源表条目没有 ts，保持在原位置（稳定排序） */
  return rc411DisplayEntries(r).filter(e=>e.date === d)
    .map((e,i)=>({e, i}))
    .sort((a,b)=>((Number(b.e.ts)||0) - (Number(a.e.ts)||0)) || (a.i - b.i))
    .map(x=>x.e);
}
/* 一条进展一行（超长省略），保证当天几条都露头；完整的看 title 或详情 */
function lastDayHTML(r){
  const list = lastDayList(r);
  if(!list.length) return esc(r.lastText || '（暂无进展记录）');
  const show = list.slice(0, 3);               /* 已按时刻倒序，最新的在前 */
  const more = list.length - show.length;
  return show.map(e=>{
    const t = hhmm(e.ts);
    return '<div class="ldLine">' + (t? '<i class="ldT">' + t + '</i>' : '') +
      esc(String(e.text||'').trim()) + '</div>';
  }).join('') + (more > 0 ? '<div class="ldMore">…当天还有 ' + more + ' 条</div>' : '');
}
function lastDayText(r){
  const list = lastDayList(r);
  if(!list.length) return r.lastText || '（暂无进展记录）';
  const show = list.slice(0, 3);
  const more = list.length - show.length;
  return show.map(e=>String(e.text||'').trim()).join('\n') +
    (more > 0 ? '\n…当天还有 ' + more + ' 条' : '');
}
function lastDayTip(r){
  const list = lastDayList(r);
  if(!list.length) return r.lastText || '';
  const head = rc411LatestDate(r) + '（共 ' + list.length + ' 条）';
  return head + '\n' + list.map((e,i)=>{
    const t = hhmm(e.ts);
    return (i+1) + '. ' + (t? t + ' ' : '') + String(e.text||'').trim();
  }).join('\n');
}
/* 合并列的日期行：日期 + 相对时间（时刻留给下面的每一条） */
function updHead(r){
  return r.lastDate || '—';
}
/* 行内操作图标：与搜索框同一套 1.5px 线宽，颜色跟 currentColor 走 */
const IC_EDIT = '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.4 2.6l2 2L5.9 12.1l-2.7.6.6-2.7 7.6-7.4z"/><path d="M10.3 3.7l2 2"/></svg>';
const IC_TRASH = '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.8 4.6h10.4"/><path d="M6.4 4.6V2.9h3.2v1.7"/><path d="M4.4 4.6l.6 8.5h6l.6-8.5"/><path d="M6.6 7v3.7M9.4 7v3.7"/></svg>';

function rowHTML(r){
  const warn = isStall(r);
  const sd = r.futureDate? '计划'
    : (r.silent===null? '无记录' : (r.silent===0? '今天' : r.silent + '天前'));
  const sN = imgList(r,'sign').length;
  const col = r.color || '';
  return `<div class="row ${warn?'warn':''} ${isClosed(r)?'done-row':''} ${r.pin?'pinned':''}" data-open="${r.idx}">
    ${col?`<i class="cbar" style="background:${esc(col)}"></i>`:''}
    <div class="no c-no"><button type="button" class="rc43Toggle" aria-expanded="false" aria-label="展开或收起 ${esc(r.proj)} 快速详情"><svg viewBox="0 0 12 12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 2l4 4-4 4"/></svg>${esc(r.noLabel || r.no)}</button></div>
    <div class="pn c-pn">
      <span class="trow">
        <button class="sw ${col?'on':''}" data-color="${r.idx}" title="${esc(projectMarkTitle(r)+' · 点击设置')}" aria-label="${esc(projectMarkTitle(r)+' · 设置重要度')}"
          style="${col?'background:'+esc(col):''}"></button>
        <span class="t" data-rename="${r.idx}" title="单击打开详情">${esc(r.proj)}</span>
      </span>
      <span class="s">${badge135(r)}${r.pin?'<i class="pinTag">置顶</i>':''}${esc(r.city||'—')} · ${esc(r.ptype||'—')}${r.repairTag?` · <span class="signTag fix">维修过</span>`:''}${r.mergedCount>1?` · <span class="signTag" style="background:var(--amber-soft);color:var(--amber)">合并${r.mergedCount}条</span>`:''}${sN?` · <span class="signTag">验收单×${sN}</span>`:''}${r.newCount?` · <i class="tagLocal">更新+${r.newCount}</i>`:''}</span></div>
    <div class="brand c-brand" data-brand="${r.idx}" title="双击改品牌">${esc(r.brand||'—')}</div>
    <div class="c-type"><span class="type">${esc(r.biz||r.ptype||'—')}</span></div>
    <div class="c-stage"><span class="badge ${STAGE_CLASS[r.stage]||'b-work'} stagePick" data-stage="${r.idx}" title="点击改阶段${r.override?' · 当前阶段为人工设定':''}">${esc(r.stage)}${r.sub?' · '+esc(r.sub):''}${r.override?'<i class="ovr" title="人工设定">✎</i>':''}</span></div>
    <div class="upd c-upd" data-recent="${r.idx}" aria-label="${esc(lastDayTip(r))}">
      <div class="updH">${esc(updHead(r))}<span class="sd ${warn?'hot':''}">${esc(sd)}</span></div>
      ${lastDayHTML(r)}
    </div>
    <div class="upd own-col c-own" title="${esc((r.owner||'未指派')+' · '+(r.contact||'').replace(/\n/g,' / '))}">
      <span class="own ${r.owner?'':'none'}"><i class="odot"></i>${esc(r.owner||'未指派')}</span>
      <span class="ownsub">${esc(contactBrief(r.sup || r.contact))}</span>
    </div>
    <div class="acts c-acts">
      <button class="pin2 ${r.pin?'on':''}" data-pin="${r.idx}" aria-label="${r.pin?'取消置顶':'置顶'}" title="${r.pin?'取消置顶':'置顶这个项目'}"
        style="${r.pin? 'border-color:'+(col||'var(--accent)')+';background:'+(col||'var(--accent)')+';color:#fff' : (col? 'border-color:'+esc(col)+';color:'+esc(col):'')}">顶</button>
      <button class="add" data-add="${r.idx}" aria-label="记录进展" title="记录进展">＋</button>
      <button class="del2" data-more="${r.idx}" aria-expanded="false" aria-label="更多操作：编辑项目、维修过标记、删除项目" title="更多：编辑项目 / 维修过标记 / 删除项目">⋯</button>
    </div>
  </div>`;
}
/* 卡片进度：按阶段给区间，再用进展条数在区间内微调。
   口径写死在这里，界面上悬停可看，不做「看着像」的假数字。 */
function progressPct(r){
  const n = (r.entries||[]).length;
  const bonus = Math.min(n, 8) * 3;
  if(r.stage === '已完成') return 100;
  if(r.stage === '已安装待验收') return Math.min(95, 85 + Math.round(bonus / 3));
  if(r.stage === '维修') return Math.min(70, 45 + bonus);
  return (r.sub === '施工') ? Math.min(80, 50 + bonus) : Math.min(45, 15 + bonus);
}
const PCT_NOTE = '按阶段估算：跟进 15–45 · 施工 50–80 · 待验收 85–95 · 完成 100（进展越多越靠上）';
/* 卡片标签配色：按阶段走。
   源表里 biz 几乎全是「采购/安装」，按类型配色等于全同色，起不到区分作用。 */
const STAGE_TAG = {
  '跟进施工':    ['#eaf1ff','#2a5db0'],
  '已安装待验收': ['#fff3e0','#b26a00'],
  '已完成':      ['#eaf7ef','#1e7a45'],
  '维修':        ['#f2ecfd','#6b3fa0']
};
function cardHTML(r){
  const warn = isStall(r);
  const col = r.color || '';
  const shadow = [warn? 'inset 3px 0 0 var(--red)' : '', col? 'inset 3px 0 0 '+col : ''].filter(Boolean).join(',');
  /* 估算值一律取整到 5%：71%、89% 这种精度会让人误以为是真实交付进度 */
  const pctRaw = progressPct(r);
  const pct = pctRaw === 100 ? 100 : Math.round(pctRaw / 5) * 5;
  const [tbg, tfg] = STAGE_TAG[r.stage] || ['#eef1f5','#67707c'];
  const done = r.stage === '已完成';
  return `<div class="card ${r.pin?'pinned':''} ${done?'done':''}" data-open="${r.idx}" style="${shadow?'box-shadow:'+shadow:''}">
    <div class="ct">${r.pin?'<i class="pinTag">置顶</i>':''}${esc(r.proj)}${r.repairTag?'<i class="fixTag">维修过</i>':''}</div>
    ${badge135(r)}<div class="cm">
      <span class="ctag" style="background:${tbg};color:${tfg}">${esc(r.biz||r.ptype||'—')}</span>
      <span class="cpct">${done?'<b class="cok">✓</b>':'<i class="cest">估算</i>'}${pct}%</span>
    </div>
    <div class="cprog" title="${PCT_NOTE}"><i style="width:${pct}%${done?';background:var(--green)':''}"></i></div>
    <div class="cl">${esc(lastDayText(r)||'（暂无进展）')}</div>
  </div>`;
}

/* 把源表混在一起的“总包联系人 + 施工地址”拆成两段（正则写在函数内，避免初始化顺序问题） */
function splitContact(text){
  const t = String(text||'').trim();
  if(!t) return {sup:'', addr:''};
  const ADDR_HINT = /[省市区县路街号幢层室铺位商场广场大厦中心店]/;
  const PERSON_HINT = /联系人|负责人|收货人|电话|手机|座机|传真|经理|师傅/;
  const lines = t.split('\n').map(x=>x.trim()).filter(Boolean);
  const sup = [], addr = [];
  lines.forEach(line=>{
    const desk = /^(?:(?:[A-Za-z][A-Za-z.'’ -]{1,55}|[\u4e00-\u9fff·]{2,8})\s*)?(?:\+?86[- ]?)?0\d{2,3}[-－–]\d{7,8}$/;
    const isPerson = PERSON_HINT.test(line) || desk.test(line) || /1[3-9]\d{8,9}/.test(line) || /^[\u4e00-\u9fa5]{2,4}$/.test(line);
    const isAddr = ADDR_HINT.test(line) || /^(施工地址|项目地址|收货地址|地址)/.test(line);
    if(isAddr && !isPerson) addr.push(line);
    else if(isPerson) sup.push(line);
    else if(line.length <= 12) sup.push(line);
    else addr.push(line);
  });
  return {sup: sup.join('\n'), addr: addr.join('\n')};
}

/* 总包联系人精简：从"联系人+地址+单号"混杂文本里只挑人，取不到就明确说未填 */
const CONTACT_NOISE = /电话|手机|师傅|联系|总包|店铺|负责|地址|单号|微信|施工|项目|物流|维修|安装/g;
const NAME_BAD = /^(施工|地址|项目|负责|联系|电话|手机|总包|店铺|收货|物流|单号|维修|安装|维保)$/;
function contactBrief(s){
  const t = String(s||'');
  if(!t.trim()) return '未填总包';
  const clean = w => (w||'').replace(CONTACT_NOISE, '').trim();
  /* 1. 电话：优先联系人附近的手机号，再退到全文手机号、固话 */
  let phone = '';
  const near = t.match(/(?:总包联系人|店铺负责人|联系人|负责人|收货人)[^1]{0,12}(1[3-9]\d{8,9})/);
  if(near) phone = near[1];
  if(!phone){
    const mp = t.match(/1[3-9]\d{8,9}/) || t.match(/0\d{2,3}-\d{7,8}/);
    if(mp) phone = mp[0];
  }
  /* 2. 姓名 */
  let name = '';
  const nm = t.match(/(?:总包联系人|店铺负责人|联系人|负责人|收货人|总包)\s*[:：]?\s*([\u4e00-\u9fa5]{2,4})/);
  if(nm) name = clean(nm[1]);
  if(!name && phone){
    const before = t.slice(0, t.indexOf(phone)).replace(/[\s:：]+$/,'');
    name = clean((before.match(/([\u4e00-\u9fa5]{2,4})$/) || [])[1] || '');
  }
  if(name.length < 2 || NAME_BAD.test(name)) name = '';
  /* 3. 拼装 */
  if(name && phone) return name + ' ' + phone;
  if(phone) return phone;
  if(name) return name;
  return '未填总包';
}

