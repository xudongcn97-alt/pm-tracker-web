/* ============ 数据构建 ============ */
const DATA = [];
function sources(){
  const dead = new Set();
  (store.trash||[]).forEach(t=>{ dead.add(t.k); (t.aliasKeys||[]).forEach(x=>dead.add(x)); });
  (store.deleted||[]).forEach(k=>dead.add(k));
  (store.purged||[]).forEach(k=>dead.add(k));
  const local = (store.projects||[]).map(p=>Object.assign({}, p, {isNew:true}));
  return RAW.concat(local).filter(r=>!dead.has(key(r)));
}
function buildData(){
  rc411Index=null;
  DATA.length = 0;
  const groups = new Map();
  sources().forEach(r=>{
    const n = normName(r.proj) || key(r);
    if(!groups.has(n)) groups.set(n, []);
    groups.get(n).push(r);
  });
  let i = 0;
  groups.forEach(list=>{
    try{
    const m = mergeGroup(list);
    const aliasKeys = m.aliasKeys || [m.k];
    /* 本机新增进展：按组聚合后去重 */
    let extra = [];
    aliasKeys.forEach(k=>{
      /* ts（录入时间）必须一起带上：最近动态按它排序，日期可以被手写成未来 */
      extra = extra.concat((store.logs[k]||[]).map(e=>({date:e.date, text:e.text, local:true,
        chain130:!!e.chain130, fix:!!e.fix, ts: Number(e.ts)||0,
        nodeTag: e.nodeTag || '', voucherSigs: Array.isArray(e.voucherSigs) ? e.voucherSigs : undefined})));
    });
    const seen = new Set(), entries = [];
    /* 删过的条目：源表改不动，靠这张墓碑表挡住；本机补录的会直接从 logs 里清掉 */
    const gone = new Set();
    aliasKeys.forEach(k=>{(store.logDel||{})[k] && (store.logDel[k]||[]).forEach(x=>gone.add(x));});
    (m.entries||[]).concat(extra).forEach(e=>{
      const sig = (e.date||'') + '|' + normText(e.text);
      if(seen.has(sig) || gone.has(sig)) return;
      seen.add(sig); entries.push(e);
    });
    /* 无日期的行继承上一条的日期，保持原文顺序，避免被顶到最新 */
    let lastK = '';
    const keyed = entries.map((e,i)=>{
      const k = e.date || lastK;
      if(e.date) lastK = e.date;
      return {e, k, i};
    });
    keyed.sort((a,b)=> a.k.localeCompare(b.k) || a.i - b.i);
    entries.length = 0;
    keyed.forEach(x=>entries.push(x.e));
    /* 人工状态：组内最后一个非空覆盖生效 */
    let ov = '';
    aliasKeys.forEach(k=>{ if(store.stage[k]) ov = store.stage[k]; });
    /* 流程元数据（负责人/子状态/计划节点/备注）：组内合并，后者覆盖前者 */
    const meta = {};
    aliasKeys.forEach(k=>{ Object.assign(meta, (store.meta||{})[k]||{}); });
    /* 项目信息覆盖：用户在终端里改过的字段优先于源表 */
    const fo = {};
    aliasKeys.forEach(k=>{ Object.assign(fo, (store.fields||{})[k]||{}); });
    /* 置顶 / 颜色标记：组内任一别名键有值即生效，后者覆盖前者 */
    const mk = {};
    aliasKeys.forEach(k=>{ if((store.mark||{})[k]) Object.assign(mk, store.mark[k]||{}); });
    /* 总包联系人 / 施工地址：源表未拆，先拆再叠用户覆盖 */
    const baseContact = (fo.contact !== undefined)? fo.contact : (m.contact||'');
    const sp0 = splitContact(baseContact);
    const origFields = {
      contact: baseContact,
      city: m.city||'',
      sup: sp0.sup, addr: sp0.addr,
      equip: m.equip||'', fault: m.fault||'', spare: m.spare||'', info: m.info||'',
      /* 编辑项目时用来判断"改回原值"，所以必须记源表值 */
      ptype: m.ptype||'', date: m.date||'', biz: normBiz(m.biz)||''
    };
    const m2 = Object.assign({}, m);
    m2.biz = normBiz(m.biz);
    /* 项目名覆盖：改名只改显示，不改 key(no|proj) 主键，避免打乱合并/同步 */
    const renamed = aliasKeys.map(kk=>(store.rename||{})[kk]).filter(Boolean);
    if(renamed.length) m2.proj = renamed[renamed.length-1];
    const brandOv = aliasKeys.map(kk=>(store.brand||{})[kk]).filter(Boolean);
    if(brandOv.length) m2.brand = brandOv[brandOv.length-1];
    m2.sup  = (fo.sup  !== undefined)? fo.sup  : sp0.sup;
    m2.addr = (fo.addr !== undefined)? fo.addr : sp0.addr;
    /* 城市：源表可能没有，建档后可在此补录；空字符串表示"清空"，同样要生效 */
    m2.city = (fo.city !== undefined)? fo.city : (m.city||'');
    /* 编辑项目弹窗里能改的另外三项：产品类型 / 安排时间 / 业务类型 */
    if(fo.ptype !== undefined) m2.ptype = fo.ptype;
    if(fo.date  !== undefined) m2.date  = fo.date;
    if(fo.biz   !== undefined) m2.biz   = normBiz(fo.biz);
    ['equip','fault','spare','info'].forEach(f=>{
      if(fo[f] !== undefined) m2[f] = fo[f];
    });
    /* 老版本若覆盖过整段 contact，仍以拆分为准 */
    if(fo.contact !== undefined){ m2.contact = fo.contact; }
    const det = detectStage(entries);
    /* 售后/维修类单据：源表若还停在首阶段，按「维修」处理（已完成/待验收不动） */
    const rawSrc = normStage(m.stage || '');
    const srcStage = (isRepairBiz(m.biz) && rawSrc === '跟进施工') ? '维修' : rawSrc;
    let autoStage = srcStage;
    if(det){
      const oDet = STAGE_ORDER[det.stage] || 0, oSrc = STAGE_ORDER[srcStage] || 0;
      /* 本机录入的进展说了算；历史文本只允许把阶段往前推，避免旧话术把状态拉回去 */
      /* 维修单（阶段「维修」）一旦出现维修完成类进展，直接进终态「已完成」；
         本地新记的进展本就优先（det.local），这里再放宽到「维修→已完成」这一条单向通道 */
      autoStage = (det.local || (srcStage==='维修' && det.stage==='已完成') || oDet >= oSrc)
        ? normStage(det.stage) : srcStage;
    }
    autoStage = normStage(autoStage);
    const stage = normStage(ov || autoStage || '跟进施工');
    /* 子状态：默认听文本识别的（进度里出现「进场/发货/施工」就是施工）。
       只有用户在「流程信息」里手动存过（meta.subManual）才以他为准，
       否则早期自动写进去的「跟进」会把后来的「已进场」永远盖住。 */
    const subAuto = (det && det.sub) || m.sub || '跟进';
    const subMeta = meta.sub || '';
    const sub = (stage === '跟进施工')
      ? (meta.subManual
          ? (subMeta || subAuto)
          : ((SUB_ORDER[subMeta] || 0) > (SUB_ORDER[subAuto] || 0) ? subMeta : subAuto))
      : '';
    const stageFrom = ov ? 'manual' : (det ? 'auto' : 'source');
    const dates = entries.map(e=>e.date).filter(Boolean).sort();
    const lastDate = dates.length? dates[dates.length-1] : '';
    const last = entries.length? entries[entries.length-1] : null;
    DATA.push(Object.assign({}, m2, {
      k: m.k, aliasKeys, entries, stage, sub, meta, fieldsOv: fo, origFields,
      stageFrom, stageHit: det? det.from : '', stageKey: det? (det.hit || '') : '',
      owner: meta.owner || '',
      stageAuto: normStage(m.stage || ''),
      override: ov,
      lastDate, lastText: last? last.text : '',
      /* 当天最新一条的录入时刻：和「最新进展」第一行用同一个时刻，两列对得上 */
      lastTs: (function(){
        let mx = 0;
        entries.forEach(e=>{ if(e.date === lastDate && Number(e.ts) > mx) mx = Number(e.ts); });
        return mx;
      })(),
      /* 「维修过」标记：手动开关优先（1=是 / 0=否），无手动记录时退回进展 fix 或当前「维修」阶段推断 */
      repairTag: aliasKeys.some(kk=>((store.repair||{})[kk])===1)
        ? true
        : (aliasKeys.some(kk=>((store.repair||{})[kk])===0)
            ? false
            : (entries.some(e=>!!e.fix) || stage === '维修')),
      /* 未来日期是「计划」不是「已发生」：不算停滞、不参与「今天更新」 */
      futureDate: !!(lastDate && lastDate > todayStr()),
      silent: (lastDate && lastDate <= todayStr())
        ? Math.max(0, daysBetween(lastDate, todayStr()))
        : null,
      newCount: extra.length, idx: i,
      /* 置顶与颜色标记（只影响列表呈现，不改项目数据本身） */
      pin: !!mk.pin, color: MARK_COLOR_OK(mk.color)? mk.color : '', markAt: mk.ts || 0,
      imgs: m.imgs || {sign:[], equip:[], site:[]}
    }));
    i++;
    }catch(err){
      console.error('跳过异常项目：', (list[0]||{}).proj, err);
    }
  });
}
buildData();
/* 同编号的项目（如 46314 有两条）加序号后缀，编号本身仍保留原值 */
function labelDupNumbers(){
  const byNo = {};
  DATA.forEach(r=>{ (byNo[r.no] = byNo[r.no] || []).push(r); });
  Object.keys(byNo).forEach(no=>{
    const arr = byNo[no];
    arr.forEach((r,i)=>{ r.noLabel = arr.length > 1 ? (r.no + '·' + (i+1)) : r.no; });
  });
}
labelDupNumbers();
/* 已验收是里程碑、已完成是终态，两者都不再催「停滞」 */
function isClosed(r){ return r.stage==='已完成'; }

/* ============================================================
   ⑤ 渲染：KPI / 列表 / 看板 / 抽屉 / 弹窗
   ============================================================ */
/* 当前生效的筛选 + 命中数：跨视图保留筛选时，至少让人知道在看什么范围 */
/* 仅调整显示文案，不更改选项 value、筛选状态或数据。 */
function compactProjectFilterLabels(){
  const compact = typeof window.matchMedia === 'function' && window.matchMedia('(max-width:760px)').matches;
  const labels = {fBrand:['全部品牌','品牌'],fType:['全部产品','产品'],fCity:['全部城市','城市'],fOwner:['全部负责人','负责人']};
  for(const [id,pair] of Object.entries(labels)){
    const o = document.querySelector('#'+id+' option[value=""]');
    if(o && o.textContent !== pair[+compact]) o.textContent = pair[+compact];
  }
  const sorts = {recent:['按最后更新','更新'],silent:['按停滞天数','停滞'],no:['按编号倒序','编号'],proj:['按项目名','名称']};
  for(const [v,pair] of Object.entries(sorts)){
    const o = document.querySelector('#fSort option[value="'+v+'"]');
    if(o && o.textContent !== pair[+compact]) o.textContent = pair[+compact];
  }
}
function renderScope(n){
  compactProjectFilterLabels();
  const el = document.getElementById('scopeNow');
  if(!el) return;
  const bits = [];
  if(isOpenProjectScope()) bits.push('未完成');
  else if(ui.stages.size) bits.push([...ui.stages].join(' / '));
  if(ui.noOwner) bits.push('未指派');
  else if(ui.owner) bits.push('负责人 ' + ui.owner);
  if(ui.brand) bits.push(ui.brand);
  if(ui.type) bits.push(ui.type);
  if(ui.city) bits.push(ui.city);
  if(ui.warnOnly) bits.push('停滞 ≥45 天');
  if(ui.noSignOnly) bits.push('缺验收单');
  if(ui.fixOverOnly) bits.push('维修超时');
  if(ui.overdueOnly) bits.push('计划逾期');
  if(ui.signOnly) bits.push('有验收单');
  if(ui.repairOnly) bits.push('维修过');
  if(ui.q) bits.push('搜索「' + ui.q + '」');
  el.textContent = bits.length
    ? '筛选：' + bits.join(' · ') + ' → ' + n + ' 个'
    : '全部 ' + n + ' 个';
  el.classList.toggle('on', bits.length > 0);
}
/* 阶段筛选的数量必须和指标、结果区用同一份 DATA：
   以前只在 initFilters 里算一次，同步拉到新数据后就「指标变了、筛选没变」。 */
function renderStageChips(){
  const box = document.getElementById('stageChips');
  if(!box) return;
  box.innerHTML = STAGES.map(st=>{
    const n = DATA.filter(r=>r.stage===st).length;
    return '<button class="chip' + (ui.stages.has(st)? ' on':'') + '" data-s="' + st + '">' +
      st + '<span class="n">' + n + '</span></button>';
  }).join('');
  box.querySelectorAll('.chip').forEach(el=>{
    el.onclick = ()=>{
      const st = el.dataset.s;ui.signOnly=ui.repairOnly=ui.warnOnly=false;
      if(st==='已完成' && isOpenProjectScope()) ui.stages = new Set([st]);
      else ui.stages.has(st)? ui.stages.delete(st) : ui.stages.add(st);
      render();
    };
  });
}
function choose136(k){
 const stage={sign:'已安装待验收',fix:'维修'}[k];
 const active=stage?ui.stages.size===1&&ui.stages.has(stage):k==='open'?isOpenProjectScope():k==='warn'?ui.warnOnly:k==='history'?ui.repairOnly:ui.signOnly;
 ui.warnOnly=ui.signOnly=ui.repairOnly=ui.noSignOnly=ui.fixOverOnly=ui.riskOnly=ui.weekOnly=false;
 ui.stages=new Set();
 if(!active){
  if(stage)ui.stages.add(stage);
  else if(k==='open')ui.stages=openProjectStages();
  else if(k==='warn')ui.warnOnly=true;
  else if(k==='history')ui.repairOnly=true;
  else ui.signOnly=true;
 }
 render()
}
function renderKPI(){
  const by = s => DATA.filter(r=>r.stage===s).length;
  const subN = v => DATA.filter(r=>r.stage==='跟进施工' && r.sub===v).length;
  const warn = DATA.filter(isStall).length;
  const week = DATA.reduce((a,r)=>a+(store.logs[r.k]||[]).filter(e=>e.date && daysBetween(e.date,todayStr())<=7 && daysBetween(e.date,todayStr())>=0).length,0);
  const signN = DATA.filter(r=>imgList(r,'sign').length).length;
  /* 只放「异常类」指标：阶段的数量交给下面的阶段筛选条，避免同一个数字在一屏里出现两次 */
  const items = [
    {id:'warn', lab:'停滞预警', val:warn, sub:'≥45 天无更新', c:'#b3261e'},
    {id:'sign', lab:'待验收', val:by('已安装待验收'), sub:'已安装待验收', c:'#6244a8'},
    {id:'fix',  lab:'维修中',   val:by('维修'), sub:'当前处于维修阶段', c:'#6b3fa0'},
    {id:'open', lab:'未完成',   val:DATA.filter(r=>!isClosed(r)).length, sub:isOpenProjectScope()?'再次点击看全部':'点击看未完成', c:'#2a5db0'}
  ];
  items.sort((a,b)=>Number(b.id==='open')-Number(a.id==='open'));document.getElementById('kpis').innerHTML = items.map(i=>`
    <button class="kpi ${ui.stages.has(i.id)||(i.id==='warn'&&ui.warnOnly)||(ui.stages.size===1&&((i.id==='sign'&&ui.stages.has('已安装待验收'))||(i.id==='fix'&&ui.stages.has('维修'))))||(i.id==='open'&&isOpenProjectScope())?'on':''}" title="${i.lab} ${i.val} · ${i.sub}" data-k="${i.id}">
      <div class="lab"><span class="dot" style="background:${i.c}"></span>${i.lab}</div>
      <div class="val">${i.val}</div>
      <div class="sub">${i.sub}</div>
    </button>`).join('');
  document.querySelectorAll('#kpis .kpi').forEach(el=>{
    el.onclick = ()=>{
      const k = el.dataset.k;
      choose136(k);
    };
  });
  document.getElementById('srcCount').textContent = DATA.length;
  document.getElementById('signN').textContent = signN;
  const fixN = DATA.filter(r=>r.repairTag).length;
  document.getElementById('fixN').textContent = fixN;
}

/* ============ 筛选 ============ */
function resetProjectListFilters(){
  ui = {q:'', stages:ui.view==='list'?openProjectStages():new Set(), brand:'', type:'', city:'', owner:'', sort:'recent', view:ui.view, signOnly:false, warnOnly:false, weekOnly:false, repairOnly:false, noSignOnly:false, fixOverOnly:false, riskOnly:false};
  document.getElementById('q').value = '';
  ['fBrand','fType','fCity','fOwner'].forEach(id=>document.getElementById(id).value='');
  document.getElementById('fSort').value = 'recent';
}
function initFilters(){
  const compactQuery = typeof window.matchMedia === 'function' ? window.matchMedia('(max-width:760px)') : null;
  if(compactQuery && compactQuery.addEventListener) compactQuery.addEventListener('change', compactProjectFilterLabels);
  else if(compactQuery && compactQuery.addListener) compactQuery.addListener(compactProjectFilterLabels);
  renderStageChips();
  const fill = (id, label, values) => {
    document.getElementById(id).innerHTML =
      `<option value="">${label}</option>` + values.map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join('');
  };
  const uniq = options23;
  fill('fBrand','全部品牌', uniq(DATA.map(r=>r.brand)).sort());
  fill('fType','全部产品', uniq(DATA.map(r=>r.ptype)).sort());
  fill('fCity','全部城市', uniq(DATA.map(r=>r.city)).sort());
  fill('fOwner','全部负责人', uniq(DATA.map(r=>r.owner)).sort());
  document.getElementById('fSort').innerHTML = `
    <option value="recent">按最后更新</option>
    <option value="silent">按停滞天数</option>
    <option value="no">按编号倒序</option>
    <option value="proj">按项目名</option>`;
  ['fBrand','fType','fCity','fOwner','fSort'].forEach(id=>{
    document.getElementById(id).onchange = e=>{
      const v = e.target.value;
      if(id === 'fOwner' && v === '__none'){
        ui.noOwner = true; ui.owner = '';
      }else{
        if(id === 'fOwner') ui.noOwner = false;
        ui[{fBrand:'brand',fType:'type',fCity:'city',fOwner:'owner',fSort:'sort'}[id]] = v;
      }
      render();
    };
  });
  document.getElementById('q').oninput = e=>{ ui.q = e.target.value.trim().toLowerCase(); render(); };
  document.getElementById('btnReset').onclick = ()=>{
    resetProjectListFilters();
    render();
    toast('已重置为默认未完成视图');
  };
  /* 视图记忆：只有用户主动切过才记住，没记过就是列表（默认值不动） */
  const savedView = wbLS('wb.view');
  if(WB_VIEWS.indexOf(savedView) >= 0 && savedView !== 'board') ui.view = savedView;
  if(ui.view!=='list') ui.stages = new Set();
  document.querySelectorAll('#viewSeg button').forEach(x=>x.classList.toggle('on', x.dataset.v === ui.view));
  const nt = document.getElementById('navToggle');
  if(nt) nt.onclick = ()=> document.body.classList.toggle('navOpen');
  const sm = document.getElementById('sideMask');
  if(sm) sm.onclick = ()=> document.body.classList.remove('navOpen');
  document.querySelectorAll('#viewSeg button').forEach(b=>{
    b.onclick = ()=>{
      if(lgEdit||liteDrawerDraft()){toast('请先保存或取消当前编辑');return;}
      liteViewScroll[ui.view]=liteScrollSnapshot();
      const previousView = ui.view;
      ui.view = b.dataset.v;
      if(ui.view==='list') resetProjectListFilters();
      else if(ui.view==='board' && previousView==='list' && isOpenProjectScope()) ui.stages = new Set();
      if(ui.view==='ledger'){liteProjectFilter='';liteReturn=null;}
      wbLS('wb.view', ui.view);
      document.body.classList.remove('navOpen');
      document.querySelectorAll('#viewSeg button').forEach(x=>x.classList.toggle('on', x===b));
      render();liteScrollRestore(liteViewScroll[ui.view]||{view:ui.view,y:0,x:0});
    };
  });
}

function filtered(){
  let out = DATA.filter(r=>{
    if(ui.stages.size && !ui.stages.has(r.stage)) return false;
    if(ui.brand && optionKey23(r.brand)!==optionKey23(ui.brand)) return false;
    if(ui.type && optionKey23(r.ptype)!==optionKey23(ui.type)) return false;
    if(ui.city && optionKey23(r.city)!==optionKey23(ui.city)) return false;
    if(ui.owner && optionKey23(r.owner)!==optionKey23(ui.owner)) return false;
    if(ui.noOwner && String(r.owner||'').trim()) return false;
    if(ui.signOnly && !imgList(r,'sign').length) return false;
    /* 工作台「缺验收单」：要的是「没有」验收单的待验收项目，signOnly 筛的恰好是补集 */
    if(ui.noSignOnly && !missingSign(r)) return false;
    /* 工作台「维修超时」：维修单且距上次更新超 SLA（repairOnly 是「维修过」历史标记，语义不同） */
    if(ui.fixOverOnly && !isFixOver(r)) return false;
    /* 工作台「在列表中查看全部风险」：维修超时 / 沉睡 / 停滞 / 缺单 的并集 */
    if(ui.riskOnly && !riskLevel(r)) return false;
    if(ui.repairOnly && !r.repairTag) return false;
    if(ui.warnOnly && !isStall(r)) return false;
    if(ui.weekOnly){
      const has = (store.logs[r.k]||[]).some(e=>e.date && daysBetween(e.date,todayStr())<=7 && daysBetween(e.date,todayStr())>=0);
      if(!has) return false;
    }
    if(ui.q){
      const hay = [entries130(r).map(x=>x.text).join(' '),rc412Summary(r).join(' '),r.no,r.proj,r.brand,r.city,r.ptype,r.biz,r.prog,r.contact,r.spare,r.fault,r.info,
                   r.repairTag?'维修过 维修':'', (r.stage||'')].join(' ').toLowerCase();
      if(!hay.includes(ui.q)) return false;
    }
    return true;
  });
  /* 手动置顶优先；颜色组内排序；同一颜色沿用用户选择的排序方式。 */
  out.sort((a,b)=>projectMarkCompare(a,b)||sortBy(a,b,ui.sort));
  return out;
}
/* 排序键：recent=最后更新、no=编号、proj=项目名、silent=停滞天数（无记录排最后） */
function sortBy(a, b, key){
  if(key==='no')    return (b.no||'').localeCompare(a.no||'');
  if(key==='proj')  return (a.proj||'').localeCompare(b.proj||'','zh');
  if(key==='silent'){
    const av = a.silent===null? -1 : a.silent, bv = b.silent===null? -1 : b.silent;
    return bv-av;
  }
  return (b.lastDate||'0').localeCompare(a.lastDate||'0');
}

/* ============================================================
   ⑤-0 工作台：指标口径（唯一判定，别处不要重写）
   四个数字 / 风险区 / 动作清单全部走这一套，避免各写一份对不上
   ============================================================ */
const RISK = { stall:45, sleep:180, fixHours:48 };
function ageDays(r){ return r.silent===null? null : r.silent; }              /* silent 已是距今天数 */
function isFixOver(r){ return r.stage==='维修' && r.silent!==null && r.silent*24 > RISK.fixHours; }
function isStall(r){ return r.stage!=='已完成' && r.meta?.followPause!==true && r.silent!==null && r.silent>=RISK.stall; }
function isSleep(r){ return r.stage!=='已完成' && r.meta?.followPause!==true && r.silent!==null && r.silent>RISK.sleep; }
function missingSign(r){ return r.stage==='已安装待验收' && !imgList(r,'sign').length; }
/* 优先级：维修超时 > 沉睡 > 停滞 > 缺单 */
function riskLevel(r){
  if(isFixOver(r)) return 'p0';
  if(isSleep(r))   return 'p3';
  if(isStall(r))   return 'p1';
  if(missingSign(r)) return 'p2';
  return '';
}

/* ============================================================
   ⑤-1 工作台：视图渲染
   ============================================================ */
const WB_LV = {
  p0:{name:'危险', verb:'催师傅',   why:'维修 · 超 SLA 未更新',   dot:'p0'},
  p1:{name:'停滞', verb:'定进场',   why:'停滞 · 距上次更新过久', dot:'p1'},
  p2:{name:'缺单', verb:'催验收单', why:'待验收 · 缺验收单',     dot:'p2'},
  p3:{name:'沉睡', verb:'归档',     why:'沉睡 · 超 180 天无更新', dot:'p3'}
};
const WB_STAGE_C = {'跟进施工':'var(--accent)','已安装待验收':'var(--amber)','已完成':'var(--green)','维修':'var(--purple)'};
const WB_VIEWS = ['list','board','workbench','ledger'];

/* 展开状态只在本次进工作台有效，不落盘 */
let wbRiskOpen = false, wbSleepOpen = true;   /* 展开态必须真渲染 74 行，否则底栏数字与可见行数矛盾 */

function wbLS(k, v){
  try{
    if(v === undefined) return localStorage.getItem(k);
    localStorage.setItem(k, v);
  }catch(e){ return null; }
  return v;
}

/* 加权轮询取样：每轮每组最多取 weight 条；空组跳过，名额顺延到后续轮次
   （当前折叠/展开走的是固定配额 1/4/1 与全量展开，此函数保留给「按权重取样」方案复用） */
function interleave(groups, weights, n){
  const out = [], cur = groups.map(()=>0);
  let guard = 0;
  while(out.length < n && guard++ < 500){
    let added = 0;
    for(let i=0;i<groups.length;i++){
      const w = Math.max(1, weights[i] || 1);
      for(let t=0;t<w && out.length<n;t++){
        if(cur[i] >= groups[i].length) break;
        out.push(groups[i][cur[i]++]);
        added++;
      }
    }
    if(!added) break;
  }
  return out;
}

function wbRiskGroups(){
  const g = {p0:[], p1:[], p2:[], p3:[]};
  DATA.forEach(r=>{ const lv = riskLevel(r); if(lv) g[lv].push(r); });
  Object.keys(g).forEach(k=>g[k].sort((a,b)=>{
    const as = a.silent===null? -1 : a.silent, bs = b.silent===null? -1 : b.silent;
    if(bs !== as) return bs - as;
    return a.idx - b.idx;
  }));
  return g;
}

/* 天数列：维修看小时，超 SLA 换成「超 N 天」；其余一律「N 天」 */
/* 天数列：维修 3 天及以内显示小时（可与 48h SLA 直接比较），超过则显示裸天数。
   silent 恒为整数天，不做任何取整 —— 取整只会制造「超 N 天」这类假话。
   注意 HOUR_UNIT_MAX_DAYS 是显示常量，不是判定阈值；不与 RISK 耦合，
   否则有人调 fixHours 时会静默改变单位切换点。 */
const HOUR_UNIT_MAX_DAYS = 3;

function wbDayText(r){
  if(r.silent === null) return '—';
  if(r.stage === '维修' && r.silent <= HOUR_UNIT_MAX_DAYS) return (r.silent * 24) + 'h';
  return r.silent + ' 天';
}

function wbRowHTML(r, lv){
  const M = WB_LV[lv] || WB_LV.p1;
  const owner = r.owner ? '<span class="wbOw"><i></i>' + esc(r.owner) + '</span>' : '';
  const brand = r.brand ? '<span class="br">' + esc(r.brand) + '</span>' : '';
  const lab = M.name + '：' + (r.proj || '—') + '，' + M.why + '，' + wbDayText(r) +
    '，动作 ' + M.verb + '。打开详情';
  return '<div class="wbRl lv-' + lv + '" data-open="' + r.idx + '" role="button" tabindex="0" ' +
      'aria-label="' + esc(lab) + '">' +
    '<span class="wbBar" aria-hidden="true"></span>' +
    '<div class="wbPrj" aria-hidden="true"><span class="nm">' + esc(r.proj || '—') + '</span>' + brand + owner + '</div>' +
    '<div class="wbWhy" aria-hidden="true">' + esc(M.why) + '</div>' +
    '<div class="wbDay" aria-hidden="true">' + esc(wbDayText(r)) + '</div>' +
    '<div class="wbAct" aria-hidden="true">' + esc(M.verb) + '</div>' +
    '<div class="wbArr" aria-hidden="true">›</div>' +
  '</div>';
}

function wbGroupHead(lv, list, foldable){
  const M = WB_LV[lv];
  const maxD = list.reduce((a,r)=>Math.max(a, r.silent || 0), 0);
  const txt = '<span class="wbGd ' + M.dot + '"></span>' + M.name + ' <b>' + list.length + '</b>' +
    (maxD ? ' · 最长 ' + maxD + ' 天' : '');
  if(foldable){
    return '<button class="wbGh wbGhBtn" data-wb="sleep">' + txt +
      '<span class="wbGhT">' + (wbSleepOpen ? '收起' : '展开') + '</span></button>';
  }
  return '<div class="wbGh">' + txt + '</div>';
}

/* 风险区：默认 6 条（第 7 条起不写进 DOM），展开后 12 条；p3 单独收起、不计入红色 */
function wbRiskHTML(){
  const g = wbRiskGroups();
  const redN = g.p0.length + g.p1.length + g.p2.length;
  const total = redN + g.p3.length;
  let rows = '';
  if(!wbRiskOpen){
    /* 折叠态配额：1 危 / 4 警 / 1 办，不足则顺延给下一档 */
    const plan = [['p0', g.p0, 1], ['p1', g.p1, 4], ['p2', g.p2, 1]];
    const out = [], spare = [];
    plan.forEach(([lv, list, q])=>{
      list.slice(0, q).forEach(r=>out.push({lv, r}));
      list.slice(q).forEach(r=>spare.push({lv, r}));
    });
    let i = 0;
    while(out.length < 6 && i < spare.length) out.push(spare[i++]);
    rows = out.slice(0, 6).map(x=>wbRowHTML(x.r, x.lv)).join('');
  }else{
    /* 展开 = 全部 74 行，四组常显；组头只作吸顶锚点，不可折叠 */
    ['p0','p1','p2','p3'].forEach(lv=>{
      const items = g[lv];
      if(!items.length) return;
      rows += wbGroupHead(lv, items, false) + items.map(r=>wbRowHTML(r, lv)).join('');
    });
  }
  const more = wbRiskOpen
    ? '<div class="wbBar2"><button class="wbMore" data-wb="risk-less">收起 ▴</button>' +
      '<button class="wbMore" data-wb="risk-all">在列表中查看全部 ' + total + ' 条 →</button></div>'
    : '<button class="wbMore" data-wb="risk-more">展开全部 ' + total + ' 条' +
      '<span class="wbMoreN">（危险 ' + g.p0.length + ' · 警告 ' + g.p1.length +
      ' · 待办 ' + g.p2.length + ' · 沉睡 ' + g.p3.length + '）</span> ▾</button>';

  return '<div class="wbCardH"><h3>要出事的</h3>' +
      '<span class="wbSub">共 ' + redN + ' 条待处理 · 另 ' + g.p3.length + ' 条沉睡可归档</span></div>' +
    '<div class="wbRiskBody' + (wbRiskOpen ? ' eb' : '') + '">' + rows + '</div>' + more;
}

function wbMetricHTML(){
  const total = DATA.length;
  const done  = DATA.filter(r=>r.stage === '已完成').length;
  const unf   = total - done;
  const stall = DATA.filter(isStall).length;
  const sleep = DATA.filter(isSleep).length;
  const fixOver = DATA.filter(isFixOver).length;
  const fixN  = DATA.filter(r=>r.stage === '维修').length;
  const maxFix = DATA.filter(r=>r.stage === '维修' && r.silent !== null)
    .reduce((a,r)=>Math.max(a, r.silent), 0);
  const noSign = DATA.filter(missingSign).length;
  const waitN = DATA.filter(r=>r.stage === '已安装待验收').length;

  const m = [
    {k:'m-unfinished', cls:'',     lab:'未完成',   val:unf,     sub:done + ' / ' + total + ' 已完成'},
    {k:'m-stall',      cls:'a',    lab:'停滞',     val:stall,   sub:'占未完 ' + (unf? Math.round(stall/unf*100) : 0) + '%'},
    {k:'m-fixover',    cls:'r',    lab:'维修超时', val:fixOver, sub:fixN + '单 · 最长' + maxFix + '天'},
    {k:'m-nosign',     cls:'b',    lab:'缺验收单', val:noSign,  sub:'待验收 ' + waitN}
  ];
  return '<div class="wbMetrics">' + m.map(x=>
    '<button class="wbM ' + x.cls + '" data-wb="' + x.k + '">' +
      '<div class="wbMl"><span class="dot" style="background:' +
        (x.k==='m-stall' ? 'var(--amber)' : x.k==='m-fixover' ? 'var(--red)' : x.k==='m-nosign' ? 'var(--accent)' : 'var(--tx-3)') +
      '"></span>' + x.lab + '</div>' +
      '<div class="wbMv">' + x.val + '</div>' +
      '<div class="wbMs">' + esc(x.sub) + '</div>' +
    '</button>').join('') + '</div>';
}

function wbStagesHTML(){
  const n = s => DATA.filter(r=>r.stage === s).length;
  const strip = STAGES.map(s=>{
    const v = n(s);
    return '<i style="flex:' + v + ' 1 0;background:' + (WB_STAGE_C[s] || 'var(--tx-3)') + ';' +
      (s === '已完成' ? 'opacity:.6;' : '') + '" title="' + esc(s) + ' ' + v + '"></i>';
  }).join('');
  const legend = STAGES.map(s=>
    '<button class="wbLg" data-wb="s-' + esc(s) + '"><i style="background:' + (WB_STAGE_C[s] || 'var(--tx-3)') +
    '"></i>' + esc(s) + ' <b>' + n(s) + '</b></button>').join('');
  return '<div class="wbStages"><div class="wbStrip">' + strip + '</div>' +
    '<div class="wbLegend">' + legend + '</div></div>';
}

function wbGapHTML(){
  if(wbLS('wb.gap') === '1') return '';
  const noOwner = DATA.filter(r=>r.stage !== '已完成' && !r.owner).length;
  const noLog = DATA.filter(r=>r.silent === null).length;
  if(!noOwner && !noLog) return '';
  return '<div class="wbGap" id="wbGap">' +
    '<span class="wbGapT">' + noOwner + ' 个未完成项目没有负责人 · ' + noLog + ' 个项目没有任何更新记录</span>' +
    '<button class="wbGapGo" data-wb="gap-go">去指派 ›</button>' +
    '<button class="wbGapX" data-wb="gap-x" title="不再提示">×</button>' +
  '</div>';
}

function wbActsHTML(){
  const n = s => DATA.filter(r=>r.stage === s).length;
  const fixN = n('维修'), waitN = n('已安装待验收'), startN = n('跟进施工'), doneN = n('已完成');
  const fixOver = DATA.filter(isFixOver).length;
  const noSign = DATA.filter(missingSign).length;
  const startStall = DATA.filter(r=>r.stage === '跟进施工' && isStall(r)).length;
  const risk = DATA.filter(r=>riskLevel(r));
  const crossOf = st => risk.filter(r=>r.stage === st).length;
  const rows = [
    {k:'a-fix',   v:'v-red',   name:'催师傅', val:fixN,   cross:crossOf('维修'),
      sub:'全部维修单 · 超线＝距上次更新超 48 小时'},
    {k:'a-sign',  v:'v-amber', name:'催验收', val:waitN,  cross:crossOf('已安装待验收'),
      sub:'全部待验收 · 超线＝缺单或停滞 ≥45 天'},
    {k:'a-start', v:'v-dark',  name:'定进场', val:startN, cross:crossOf('跟进施工'),
      sub:'全部跟进施工 · 超线＝停滞 ≥45 天'},
    {k:'a-done',  v:'v-light', name:'归档',   val:doneN,  cross:null,
      sub:'全部已完成 · 可批量归档'}
  ];
  return '<div class="wbCardH"><h3>下一步动作</h3><span class="wbSub">四个阶段 · 合计 ' +
      (fixN + waitN + startN + doneN) + ' 个项目</span></div>' +
    '<div class="wbActs">' + rows.map(x=>
      '<button class="wbA ' + x.v + '" data-wb="' + x.k + '">' +
        '<div class="wbAn">' + x.name + '<span>' + esc(x.sub) + '</span></div>' +
        '<div class="wbAv"><b>' + x.val + '</b><em>个</em></div>' +
        '<div class="wbAx">' + (x.cross === null
          ? '<i>仅归档</i>'
          : (x.cross > 0? '超线 <b>' + x.cross + '</b>' : '超线 0 · 正常')) + '</div>' +
        '<div class="wbAa">›</div>' +
      '</button>').join('') + '</div>';
}

/* 最近动态：展平 entries，按日期倒序取前 8 条；同一天只在首条显示日期 */
function wbFeedHTML(){
  const all = [];
  DATA.forEach(r=>{
    const es = rc411DisplayEntries(r).filter(e=>e && e.text);
    if(es.length){
      es.forEach(e=>all.push({idx:r.idx, proj:r.proj, date:e.date || '', text:e.text,
        fix:!!e.fix, ts:e.ts || 0, future:!!(e.date && e.date > todayStr())}));
    }else if(r.lastText){
      all.push({idx:r.idx, proj:r.proj, date:r.lastDate || '', text:r.lastText, fix:false});
    }
  });
  /* 按录入时间倒序：手写日期填成未来的条目不会因为日期大而排到最前 */
  all.sort((a,b)=> (b.ts - a.ts) || (b.date || '').localeCompare(a.date || '') || (a.idx - b.idx));
  const top = all.slice(0, 8);
  if(!top.length) return '<div class="wbEmpty">还没有任何进展记录</div>';
  const groups = [];
  top.forEach(it=>{
    const last = groups[groups.length - 1];
    if(last && last.date === it.date) last.items.push(it);
    else groups.push({date:it.date, items:[it]});
  });
  return '<div class="ftl">' + groups.map(g=>{
    const head = g.date
      ? '<b>' + esc(g.date.slice(5)) + '</b><span>' + esc(ftWeekday(g.date)) + '</span>'
      : '<b class="nod">未标日期</b><span></span>';
    const evs = g.items.map(it=>
      '<div class="fev' + (it.fix ? ' fix' : '') + '" data-open="' + it.idx + '" title="' + esc((it.proj || '') + ' · ' + it.text) + '">' +
        '<span class="fevT"><span class="wbFeP">' + esc(it.proj || '—') + '</span>' + esc(it.text) +
          (it.future? '<i class="wbFeFut" title="这条记录的日期在将来，请核对">计划日期</i>' : '') + '</span>' +
      '</div>').join('');
    return '<div class="ftDay"><div class="ftDayH">' + head + '</div>' +
      '<div class="ftDayB">' + evs + '</div></div>';
  }).join('') + '</div>';
}

let liteWbAllProjects=false, liteWbScope='all';
/* Read-only project projection. Explicit links only; no automatic data writes. */
const scopes27=[['all','全部跟进'],['today','今日到期'],['late','项目逾期'],['week','未来 7 天'],['waiting','等反馈'],['shipping','物流跟进'],['repair','维修 / 售后'],['install','计划进场'],['accept','待验收'],['due','到期 / 风险'],['device','设备往来']];
function wait27(text){
 return String(text||'').split(/[。；;\n]/).map(t=>t.trim()).find(t=>/(?:等候|等待|等|待)(?:总包|客户|甲方|店长|门店|业主|施工方|对方|安装方|现场|厂家|供应商)?(?:反馈|回复|答复|回电)/.test(t)&&!/(?:无需|不用|不再|不等|不用再|无需再|取消|已收到|已回复|已反馈|已确认|已解决|不必)/.test(t))||'';
}
function plan27(x,today){
 const r=x.r,live=!isClosed(r),start=live&&r.stage==='跟进施工'&&r.sub!=='施工'&&rc420Day(r.meta?.planStart)?r.meta.planStart:'';
 const end=live&&rc420Day(x.pe)?x.pe:'';
 const last=(r.entries||[]).slice().sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))||Number(b.ts||0)-Number(a.ts||0))[0];
 const wait=live?wait27(last?.text):'';
 const docs=x.active.map(d=>{const s=rc420State(d);return {d,date:s.follow,status:s.label,wait:!s.conflict&&wait27(d.nextAction),ship:lgKindGroup(d.kind)==='out',repair:s.repair}});
 const dates=[start,end,...docs.map(a=>a.date)].filter(Boolean).sort();
 return {...x,start,end,wait,docs,dates,date:dates[0]||'',accept:live&&r.stage==='已安装待验收'};
}
function date27(k,d,today){
 if(!d)return false;
 if(k==='today')return d===today;
 if(k==='late')return d<today;
 if(k==='week')return d>today&&daysBetween(today,d)<=7;
 return k==='due'?d<=today:true;
}
function scopesFor27(today){
 return {all:()=>true,today:x=>x.dates.includes(today),late:x=>x.dates.some(d=>d<today),week:x=>x.dates.some(d=>date27('week',d,today)),waiting:x=>!!x.wait||x.docs.some(a=>a.wait),shipping:x=>x.docs.some(a=>a.ship),repair:x=>x.repair,install:x=>!!x.start,accept:x=>x.accept,due:x=>x.risk||x.dates.some(d=>d<=today),device:x=>x.docs.length>0};
}
function detail27(x,today,k){
 const when=d=>d?(d<today?'逾期 ':d===today?'今日 ':'')+d:'';
 const dates=[[x.start,'计划进场'],[x.end,'计划完成']].filter(([d])=>date27(k,d,today)).map(([d,l])=>'<span class="'+(d<today?'late27':d===today?'now27':'')+'">'+l+' '+esc(when(d))+'</span>');
 const rows=x.docs.filter(a=>k==='shipping'?a.ship:k==='repair'?a.repair:k==='waiting'?a.wait:['today','late','week','due'].includes(k)?date27(k,a.date,today):true).sort((a,b)=>(a.date||'9999').localeCompare(b.date||'9999'));
 return (dates.length?'<div class="dates27">'+dates.join('')+'</div>':'')+(x.wait?'<div class="wait27">反馈线索 · '+esc(x.wait)+'</div>':'')+rows.map(({d,date,status})=>{
 const info=[d.nextAction,d.model,d.qty,d.waybill].filter(Boolean).join(' · ')||d.note||'查看记录';
 return '<button type="button" class="doc27" data-lite-device="'+esc(d.id)+'"><b>'+esc(d.kind||'往来')+'</b><span>'+esc(info)+'</span><small class="'+(date&&date<today?'late27':date===today?'now27':'')+'">'+esc([status,when(date)].filter(Boolean).join(' · '))+' ›</small></button>';
 }).join('');
}
function liteWbModel(projects,devices,today){
 const map=new Map(), unlinked=[];
 for(const d of devices){const l=liteLink(d);if(l.state==='linked'&&l.project){const k=liteRef(l.project);if(!map.has(k))map.set(k,[]);map.get(k).push(d);}else if(liteIsDue(d))unlinked.push(d);}
 const dates=ds=>ds.filter(d=>rc420State(d).follow).sort((a,b)=>a.nextDate.localeCompare(b.nextDate));
 const activity=d=>{const e=liteLatest(d);return [String(e?.date||d._d||''),Number(e?.ts||d.ts||0)];};
 const recent=(a,b)=>{const x=activity(a),y=activity(b);return y[0].localeCompare(x[0])||y[1]-x[1]||String(a.id).localeCompare(String(b.id));};
 const rows=projects.map(r=>{
  const ds=map.get(liteRef(r))||[], active=ds.filter(d=>{const s=rc420State(d);return !s.closed&&!s.arrived}), scheduled=dates(ds), due=scheduled.filter(d=>d.nextDate<=today), future=scheduled.filter(d=>d.nextDate>today);
  const pe=!isClosed(r)&&rc420Day(r.meta?.planEnd)?r.meta.planEnd:'';
  const plannedDue=!!pe&&pe<=today;
  const date=[pe,...scheduled.map(d=>d.nextDate)].filter(Boolean).sort()[0]||'';
  const openFix=active.filter(d=>rc420State(d).repair).sort(recent);const repair=projectMarkRank(r)===3||r.stage==='维修'||openFix.length>0;
  const risk=!isClosed(r)&&!!riskLevel(r)&&riskLevel(r)!=='p3';
  const soon=[pe,...future.map(d=>d.nextDate)].some(d=>d&&d>today&&daysBetween(today,d)<=7);
  return {r,ds,active,due,future,pe,date,repair,openFix,risk,soon,plannedDue,latest:[...ds].sort(recent)[0]||null,focus:due[0]||openFix[0]||future[0]||[...active].sort(recent)[0]||[...ds].sort(recent)[0]||null};
 }).map(x=>plan27(x,today)).filter(x=>!isClosed(x.r)||x.dates.length||x.openFix.length||x.docs.some(a=>a.ship||a.wait));
 const scopes=scopesFor27(today);
 const rank=x=>scopes.late(x)?0:scopes.today(x)?1:x.risk?2:x.date?3:4;
 rows.sort((a,b)=>rank(a)-rank(b)||(a.date||'9999').localeCompare(b.date||'9999')||projectMarkCompare(a.r,b.r)||String(b.r.lastDate||'').localeCompare(String(a.r.lastDate||''))||a.r.idx-b.r.idx);
 const counts=Object.fromEntries(Object.entries(scopes).map(([k,f])=>[k,rows.filter(f).length]));
 return {rows,counts,scopes,unlinked:unlinked.sort((a,b)=>String(a.nextDate).localeCompare(String(b.nextDate)))};
}
function liteWbProjectHTML(x,today){
 const {r,ds,active,due,future,pe,focus}=x;
 const tag='';
 const mark=r.color?'<i class="liteWbMark" style="--mark-color:'+esc(r.color)+'" title="'+esc(projectMarkTitle(r))+'" aria-label="'+esc(projectMarkTitle(r))+'"></i>':'';
 const repair=x.repair&&r.stage!=='维修'?' <i class="liteWbRepair">维修/售后</i>':'';
 const risk=x.risk?'<i class="liteWbRisk">'+esc(WB_LV[riskLevel(r)]?.why||'风险')+'</i>':'';
 const displayDate=rc411LatestDate(r);const meta=[displayDate?'更新 '+displayDate.slice(5):'暂无更新',r.owner||''].filter(Boolean).join(' · ');
  const hint=rc411NextHint(r,ds);
 const device=detail27(x,today,liteWbScope);
 return '<div class="liteWbProject"><div class="liteWbProjectMain" data-open="'+esc(r.idx)+'" role="button" tabindex="0" aria-label="打开项目 '+esc(r.proj)+'"><div class="liteWbHead"><b>'+(r.pin?'<i class="liteWbPin" title="已置顶">顶</i>':'')+mark+esc(r.proj)+repair+'</b><span>'+esc(r.stage)+'</span></div><div class="liteWbProgress" data-recent="'+esc(r.idx)+'">'+esc(lastDayText(r)||'暂无进展')+'</div><div class="liteWbMeta"><span>'+esc(meta)+'</span>'+(tag?'<span class="'+(pe<today?'liteWbLate':pe===today?'liteWbToday':'')+'">'+esc(tag)+'</span>':'')+risk+'</div></div>'+device+(hint?'<div class="r20hint'+(x.openFix.length?' fix':'')+'">'+esc(hint)+'</div>':'')+'</div>';
}
/* ===== v149 返修单据逐行余额与分批回件纯函数引擎（编辑端/访客端/工作台/台账共用） ===== */
function parseQtyUnit149(raw){
  const s = String(raw ?? '').normalize('NFKC').trim();
  if(!s) return { num: null, unit: '', raw: '' };
  const m = s.match(/^(\d+(?:\.\d+)?)\s*([\u4e00-\u9fffA-Za-z]+)?$/);
  if(!m) return { num: null, unit: '', raw: s };
  const num = Number(m[1]);
  if(!Number.isFinite(num) || num < 0) return { num: null, unit: '', raw: s };
  return { num, unit: (m[2] || '').trim(), raw: s };
}
function analyzeLackText149(text){
  const s = String(text || '').normalize('NFKC').trim();
  if(!s) return { hasLack: false, contradiction: false };
  const negRe = /(?:无|不|未发现|没有|不存在|已补齐|已补发完毕|已全部补齐)\s*(?:缺件|漏发|待补发|未返回|未寄回)/g;
  const hasNeg = negRe.test(s);
  const stripped = s.replace(negRe, ' ');
  const posRe = /缺件|漏发|待补发|未返回|未寄回|仍缺|尚缺|少发/;
  const hasPos = posRe.test(stripped);
  return { hasLack: hasPos, contradiction: hasNeg && hasPos };
}
function parseRepairEvents149(raw){
  if(!raw) return [];
  if(Array.isArray(raw)) return raw.filter(e => e && typeof e === 'object');
  try{
    const a = JSON.parse(String(raw));
    return Array.isArray(a) ? a.filter(e => e && typeof e === 'object') : [];
  }catch(e){ return []; }
}
// Compare complete event content, independent of JSON object key ordering.
function rp149EventSig(value){
  const canon=v=>Array.isArray(v)?v.map(canon):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canon(v[k])])):v;
  return JSON.stringify(canon(value));
}
function rp149EventVariants(rows){
  const byId=new Map(),events=[],seen=new Set();let missing=false;
  for(const ev of rows){
    const id=String(ev.eventId||'').trim(),sig=rp149EventSig(ev);
    if(seen.has(sig))continue;
    seen.add(sig);events.push(ev);
    if(!id){missing=true;continue;}
    if(!byId.has(id))byId.set(id,new Set());
    byId.get(id).add(sig);
  }
  return {events,missing,ambiguous:[...byId.values()].some(v=>v.size>1)};
}
function mergeRepairEvents149(localRaw, remoteRaw){
  // Never pick a winner for diverging versions of an existing event.
  const {events}=rp149EventVariants([...parseRepairEvents149(localRaw),...parseRepairEvents149(remoteRaw)]);
  const merged=events.sort((x,y)=>String(x.occurredAt||'').localeCompare(String(y.occurredAt||''))||String(x.eventId||'').localeCompare(String(y.eventId||''))||rp149EventSig(x).localeCompare(rp149EventSig(y)));
  return merged.length?JSON.stringify(merged):'';
}
function parseRepairLines149(d){
  let rawItems = [];
  if(d.rc412Items){
    try{
      const parsed = JSON.parse(d.rc412Items);
      if(Array.isArray(parsed) && parsed.length) rawItems = parsed;
    }catch(e){}
  }
  if(!rawItems.length) rawItems = [{ name: String(d.model || ''), qty: String(d.qty || '') }];
  return rawItems.map((it, idx) => {
    const lineId = String(it.lineId || ('legacy:' + d.id + ':' + idx));
    const parsed = parseQtyUnit149(it.qty);
    return {
      lineId,
      name: String(it.name || '').trim() || '未命名设备',
      rawQty: String(it.qty || '').trim(),
      expectedQty: parsed.num,
      unit: String(it.unit || parsed.unit || '').trim()
    };
  });
}
function rp149CanAdvance(old, next){
  return ({in_transit:['received_pending'],received_pending:['qualified','defective'],defective:['qualified']}[old]||[]).includes(next);
}
function computeRepairBalances149(rows, today){
  const list = Array.isArray(rows) ? rows : (typeof lgMerge === 'function' ? lgMerge('devices') : []);
  const nowDay = today || (typeof todayStr === 'function' ? todayStr() : '');
  const items = [];
  const byId = new Map();

  for(const d of list){
    const g = typeof lgKindGroup === 'function' ? lgKindGroup(d.kind) : '';
    const isRet = d.kind === '返修收货' || d.kind === '返修' || g === 'ret';
    const textAll = [d.note, d.reason, d.result, d.nextAction].filter(Boolean).join(' ');
    const lack = analyzeLackText149(textAll);
    const hasEvents = parseRepairEvents149(d.rp149Events).length > 0;
    if(!isRet && !lack.hasLack && !hasEvents) continue;

    const direction = d.rp149Dir === 'client_to_us' || d.rp149Dir === 'us_to_vendor' ? d.rp149Dir : '';
    const directionLabel = direction === 'client_to_us' ? '客户送修（我方交还）'
      : direction === 'us_to_vendor' ? '送供应商维修（供应商归还）'
      : '方向待核对';
    const rawEvents = parseRepairEvents149(d.rp149Events);

    // Exact retries count once. A conflicting identity blocks only this repair record.
    const variants=rp149EventVariants(rawEvents),events=variants.events;
    const baseLines=parseRepairLines149(d);
    const duplicateLine=new Set(baseLines.map(l=>l.lineId)).size!==baseLines.length;
    const identityBlocked=variants.ambiguous||variants.missing||duplicateLine;
    const activeEvents=identityBlocked?[]:events;

    // 2. 收集有效冲销（reversal）目标
    const reversedIds = new Set();
    for(const ev of activeEvents){
      if(ev.type === 'reversal' && ev.reversesId) reversedIds.add(String(ev.reversesId));
    }

    const lineMap = new Map();
    const lines = baseLines.map(l => {
      const obj = {
        lineId: l.lineId,
        name: l.name,
        rawQty: l.rawQty,
        expectedQty: l.expectedQty,
        unit: l.unit,
        qualifiedQty: 0,
        waivedQty: 0,
        inTransitQty: 0,
        pendingCheckQty: 0,
        defectiveQty: 0,
        remainingQty: l.expectedQty,
        anomalies: [],
        events: []
      };
      lineMap.set(l.lineId, obj);
      return obj;
    });

    const anomalies = [];
    if(variants.ambiguous)anomalies.push('同一回件批次 ID 内容不一致，所有版本均保留，暂停余额计算');
    if(variants.missing)anomalies.push('回件批次 ID 缺失，暂停余额计算');
    if(duplicateLine)anomalies.push('设备明细行 ID 重复，暂停余额计算');
    if(isRet && !direction) anomalies.push('物流方向未明确（客户送修 / 送供应商），请核对');
    if(lack.contradiction) anomalies.push('备注同时含否定与缺件描述，请人工核对');

    // 同一批次更新状态：保留原事件，仅在验证通过后取消旧状态的余额影响。
    const eventById = new Map(activeEvents.map(e=>[String(e.eventId),e]));
    const superseded = new Set(), replacements = new Map(), rejected = new Set();
    const lineFor = ev => {
      const k=String(ev.lineId||'').trim();
      return k ? lineMap.get(k) : lines.length===1 ? lines[0] : null;
    };
    for(const ev of activeEvents){
      const id=String(ev.eventId), prev=String(ev.supersedesId||'');
      if(!prev||reversedIds.has(id))continue;
      const old=eventById.get(prev), l=lineFor(ev);
      if(!old||!l||lineFor(old)!==l||reversedIds.has(prev)||!rp149CanAdvance(old.type,ev.type)
        ||!Number.isFinite(Number(ev.qty))||Number(ev.qty)<=0||Number(old.qty)!==Number(ev.qty)
        ||String(old.unit||'')!==String(ev.unit||'')||(l.unit&&ev.unit&&l.unit!==ev.unit)){
        rejected.add(id);anomalies.push('回件状态更新与原批次不匹配，请核对');continue;
      }
      if(!replacements.has(prev))replacements.set(prev,[]);
      replacements.get(prev).push(id);
    }
    for(const successors of replacements.values())if(successors.length>1){
      successors.forEach(id=>rejected.add(id));anomalies.push('同一回件批次存在并行状态更新，请核对');
    }
    let changed=true;
    while(changed){changed=false;for(const ev of activeEvents){
      const id=String(ev.eventId),prev=String(ev.supersedesId||'');
      if(prev&&rejected.has(prev)&&!rejected.has(id)){rejected.add(id);changed=true}
    }}
    for(const [prev,next] of replacements)if(next.length===1&&!rejected.has(next[0]))superseded.add(prev);

    // 3. 归集事件到对应设备行
    for(const ev of activeEvents){
      const isRev = reversedIds.has(String(ev.eventId));
      if(ev.type === 'reversal') continue;
      const targetLine = lineFor(ev);
      if(!targetLine){
        if(!isRev) anomalies.push('事件 ' + ev.eventId + ' 未匹配到设备行');
        continue;
      }
      targetLine.events.push(Object.assign({}, ev, { reversed: isRev, superseded:superseded.has(String(ev.eventId)) }));
      if(isRev || superseded.has(String(ev.eventId)) || rejected.has(String(ev.eventId))) continue;

      const evQty = Number(ev.qty);
      const evUnit = String(ev.unit || '').trim();
      if(!Number.isFinite(evQty) || evQty <= 0){
        targetLine.anomalies.push('回件数量无效');
        continue;
      }
      if(targetLine.unit && evUnit && targetLine.unit !== evUnit){
        targetLine.anomalies.push('单位不匹配（原 ' + targetLine.unit + ' vs 回件 ' + evUnit + '）');
        continue;
      }
      if(ev.type === 'in_transit') targetLine.inTransitQty += evQty;
      else if(ev.type === 'received_pending') targetLine.pendingCheckQty += evQty;
      else if(ev.type === 'defective') targetLine.defectiveQty += evQty;
      else if(ev.type === 'qualified') targetLine.qualifiedQty += evQty;
      else if(ev.type === 'waived') targetLine.waivedQty += evQty;
    }

    // 4. 计算逐行余额（严禁截断负数，超额冲抵进异常）
    for(const l of lines){
      if(identityBlocked){l.remainingQty=null;continue;}
      if(l.expectedQty === null){
        l.remainingQty = null;
        if(isRet) l.anomalies.push('原送修数量未明确（' + (l.rawQty || '空') + '）');
      }else{
        l.remainingQty = +(l.expectedQty - l.qualifiedQty - l.waivedQty).toFixed(4);
        if(l.remainingQty < 0){
          l.anomalies.push('超额冲抵（超出 ' + Math.abs(l.remainingQty) + (l.unit || '') + '），请核对重复或并发回件');
        }
      }
      if(l.defectiveQty > 0){
        l.anomalies.push('检测异常 ' + l.defectiveQty + (l.unit || '') + ' 待重修/换新');
      }
      for(const a of l.anomalies) anomalies.push(l.name + '：' + a);
    }

    const hasRemaining = lines.some(l => l.remainingQty !== null && l.remainingQty > 0);
    const hasDefective = lines.some(l => l.defectiveQty > 0);
    const allZero = lines.length > 0 && lines.every(l => l.remainingQty === 0);

    if(allZero&&lines.some(l=>l.pendingCheckQty>0||l.inTransitQty>0))anomalies.push('余额已清零，但仍有在途或待检批次，请先核对同批状态');
    const oldLackResolved=isRet&&allZero&&lines.every(l=>l.qualifiedQty===l.expectedQty&&!l.pendingCheckQty&&!l.inTransitQty&&!l.defectiveQty);
    const unresolvedLack=lack.hasLack&&!oldLackResolved;
    let status = 'open';
    if(d._done){
      status = (anomalies.length || hasRemaining || hasDefective || unresolvedLack) ? 'review' : 'closed';
    }else if(anomalies.length){
      status = 'review';
    }else if(isRet && allZero && !hasDefective && !unresolvedLack){
      status = 'pending_close';
    }else if(hasRemaining || hasDefective || unresolvedLack){
      status = 'open';
    }else{
      status = 'closed';
    }

    // 5. 生成逐行可读摘要（不同单位绝不相加）
    const parts = lines.map(l => {
      const u = l.unit || '';
      if(l.expectedQty === null) return l.name + ' 数量待核对';
      const segs = [];
      if(lines.length > 1) segs.push(l.name);
      segs.push('送修 ' + l.expectedQty + u,'合格回件 ' + l.qualifiedQty + u);
      if(l.waivedQty>0)segs.push('核销 '+l.waivedQty+u);
      if(l.remainingQty > 0) segs.push('尚缺 ' + l.remainingQty + u);
      else if(l.remainingQty < 0) segs.push('超额 ' + Math.abs(l.remainingQty) + u);
      if(l.inTransitQty > 0) segs.push('在途 ' + l.inTransitQty + u);
      if(l.pendingCheckQty > 0) segs.push('待检 ' + l.pendingCheckQty + u);
      if(l.defectiveQty > 0) segs.push('异常 ' + l.defectiveQty + u);
      return segs.join(' · ');
    });
    if(lack.hasLack && !isRet) parts.push('备注含缺件/待补发');
    const summaryText = identityBlocked?'回件记录身份冲突 · 余额待核对（未自动扣减）':parts.join('；');
    const days = d.date && nowDay && typeof daysBetween === 'function' ? Math.max(0, daysBetween(d.date, nowDay)) : null;

    const rec = {
      id: String(d.id),
      d,
      isRet,
      hasLack: unresolvedLack,
      direction,
      directionLabel,
      status,
      lines,
      events,
      identityBlocked,
      reversedIds,
      superseded,
      anomalies,
      summaryText,
      days
    };
    items.push(rec);
    byId.set(rec.id, rec);
  }
  const openItems = items.filter(x => x.status !== 'closed');
  openItems.sort((a, b) => (b.days ?? -1) - (a.days ?? -1));
  return {
    items,
    openItems,
    openCount: openItems.length,
    anomalyCount: items.filter(x => x.anomalies.length > 0).length,
    byId
  };
}
function unclosedRepairs148(rows){
  return computeRepairBalances149(rows).openItems;
}
function wbFollowAndRepairHTML148(today){
  const follows = [];
  for(const r of DATA){
    if(isClosed(r)) continue;
    const fd = r.meta && r.meta.followDate;
    if(!fd) continue;
    const diff = daysBetween(today, fd);
    if(diff <= 7) follows.push({ r, fd, diff });
  }
  follows.sort((a, b) => a.fd.localeCompare(b.fd));
  const dueCount = follows.filter(x => x.diff <= 0).length;
  const repairs = unclosedRepairs148(typeof lgMerge === 'function' ? lgMerge('devices') : []);

  const followRows = follows.length
    ? follows.slice(0, 6).map(({ r, fd, diff }) => {
        const cls = diff < 0 ? 'over' : diff === 0 ? 'today' : 'soon';
        const badge = diff < 0 ? ('逾期 ' + (-diff) + ' 天') : diff === 0 ? '今天' : (diff + ' 天后');
        return '<button type="button" class="wbActRow148" data-open-prog="' + esc(r.idx) + '">' +
          '<span class="wbActName148">' + esc(r.proj || '—') + '</span>' +
          '<span class="wbActSub148">' + esc(lastDayText(r) || r.stage) + '</span>' +
          '<span class="wbActTag148 ' + cls + '">' + esc(badge) + ' · ' + esc(fd.slice(5)) + '</span>' +
        '</button>';
      }).join('')
    : '<div class="wbActEmpty148">暂无近 7 天约定跟进 · 在项目进展里可一键设「明天 / 3天后 / 等通知」</div>';

  const repairRows = repairs.length
    ? repairs.slice(0, 6).map(({ d, hasLack, days }) => {
        const tag = hasLack ? '缺件/待补发' : '返修未寄回';
        const dayTxt = days !== null ? (days + ' 天') : '';
        return '<button type="button" class="wbActRow148" data-lite-device="' + esc(d.id) + '">' +
          '<span class="wbActName148">' + esc(d.proj || d.party || '独立设备记录') + '</span>' +
          '<span class="wbActSub148">' + esc([d.model, d.qty].filter(Boolean).join(' × ') || d.kind) + '</span>' +
          '<span class="wbActTag148 over">' + esc(tag) + (dayTxt ? ' · ' + esc(dayTxt) : '') + '</span>' +
        '</button>';
      }).join('')
    : '<div class="wbActEmpty148">当前无返修未寄回或缺件待补发记录</div>';

  return '<div class="wbActionDeck148" id="wbFollow148">' +
    '<div class="wbCard wbDeckCard148"><div class="wbCardH"><h3>约定跟进</h3><span class="wbSub">' +
      (dueCount ? ('今日/逾期 ' + dueCount + ' 项 · ') : '') + '近 7 天共 ' + follows.length + ' 项</span></div>' +
      '<div class="wbActList148">' + followRows + '</div></div>' +
    '<div class="wbCard wbDeckCard148"><div class="wbCardH"><h3>售后返修未闭环</h3><span class="wbSub">' +
      (repairs.length ? (repairs.length + ' 笔待寄回 / 缺件') : '全部已闭环') + '</span></div>' +
      '<div class="wbActList148">' + repairRows + '</div></div>' +
  '</div>';
}
function wbWorkbenchHTML(){
 const today=todayStr(), devRows=lgMerge('devices'), model=liteWbModel(DATA,devRows,today), {counts,scopes,unlinked}=model;
 const open=model.rows.filter(scopes[liteWbScope]||scopes.all), visible=liteWbAllProjects?open:open.slice(0,6);
 const rows=visible.map(x=>liteWbProjectHTML(x,today)).join('');
 const favorites=['all','late','accept'];
 const scopeButton=([k,label])=>'<button type="button" class="liteWbFilter'+(liteWbScope===k?' on':'')+'" data-wb="lite-scope-'+k+'" aria-pressed="'+String(liteWbScope===k)+'">'+label+' <b>'+counts[k]+'</b></button>';
 const extraScopes=scopes27.filter(([k])=>!favorites.includes(k));
 const selectedExtra=extraScopes.find(([k])=>k===liteWbScope);
 const filters='<div class="liteWbFilters" role="group" aria-label="常用项目跟进筛选">'+favorites.map(k=>scopeButton(scopes27.find(s=>s[0]===k))).join('')+
  '<button type="button" class="liteWbFilter liteWbMoreFilter'+(selectedExtra?' on':'')+'" data-wb="lite-filter-more" aria-controls="liteWbMoreOptions" aria-expanded="false"'+(selectedExtra?' aria-label="更多筛选，当前：'+esc(selectedExtra[1])+'"':'')+'>'+(selectedExtra?esc(selectedExtra[1]):'更多 '+extraScopes.length)+' <span aria-hidden="true">▾</span></button></div>'+
  '<div class="liteWbMoreOptions" id="liteWbMoreOptions" role="group" aria-label="更多项目跟进筛选" hidden>'+extraScopes.map(scopeButton).join('')+'</div>';
 const unlinkedHTML=unlinked.length?'<div class="wbCard liteWbUnlinked"><div class="wbCardH"><h3>独立设备跟进</h3><span class="wbSub">'+unlinked.length+' 条到期 · 未确认项目关联</span></div><div class="wbTodo">'+unlinked.map(d=>'<button class="wbTd" data-lite-device="'+esc(d.id)+'"><span class="wbTdN">'+esc(d.proj||d.model||d.kind)+'</span><span class="wbTdS">'+esc((liteLink(d).state==='candidate'?'待确认关联 · ':'')+(d.nextAction||liteLatestText(d)||'跟进'))+'</span><span class="wbTdD '+(d.nextDate<today?'over':'today')+'">'+esc(d.nextDate)+'</span></button>').join('')+'</div></div>':'';
 const rpBal=typeof computeRepairBalances149==='function'?computeRepairBalances149(devRows,today):{openItems:[],openCount:0,anomalyCount:0};
 const repairBalHTML=rpBal.openCount?'<div class="wbCard rp149WbCard" id="wbRepair149"><div class="wbCardH"><h3>返修未清余额</h3><span class="wbSub">'+rpBal.openCount+' 笔未清'+(rpBal.anomalyCount?' · '+rpBal.anomalyCount+' 笔待核对':'')+'</span></div><div class="wbTodo">'+rpBal.openItems.slice(0,6).map(x=>'<button type="button" class="wbTd" data-lite-device="'+esc(x.id)+'"><span class="wbTdN">'+esc(x.d.proj||x.d.party||'返修单')+'</span><span class="wbTdS">'+esc(x.summaryText)+'</span><span class="wbTdD '+(x.anomalies.length?'over':'today')+'">'+esc(x.status==='pending_close'?'待结案':x.anomalies.length?'待核对':(x.days!==null?x.days+'天':'未清'))+'</span></button>').join('')+'</div></div>':'';
 return '<div class="wbOverview">'+wbMetricHTML()+wbStagesHTML()+'</div>'+wbGapHTML()+'<div class="wbGrid liteWbGrid"><div class="wbCard liteWbMain" id="wbTodoBox"><div class="wbCardH"><h3>项目计划与台账</h3><span class="wbSub">'+esc(today)+' · '+open.length+' / '+counts.all+' 个项目</span></div>'+filters+'<details class="wbScopeNote149"><summary>统计口径</summary><p>'+(liteWbScope==='waiting'?'仅匹配最新手动进展及有效台账下一步中的明确待回复文字，请核对原文。':'按项目计数，可跨组。排期取计划进场、计划完成及台账跟进日。')+'</p></details><div class="liteWbRows">'+(rows||'<div class="wbEmpty">当前筛选无项目</div>')+'</div>'+(open.length>6?'<button class="wbMore" data-wb="lite-project-toggle" aria-expanded="'+String(liteWbAllProjects)+'">'+(liteWbAllProjects?'收起项目 ▴':'展开全部 '+open.length+' 个项目 ▾')+'</button>':'')+'</div><div class="liteWbSide"><div class="wbCard" id="wbActs">'+wbActsHTML()+'</div>'+repairBalHTML+unlinkedHTML+'<div class="wbCard" id="wbFeed"><div class="wbCardH"><h3>最近动态</h3><span class="wbSub">全项目最新 8 条进展</span></div><div class="wbFeed">'+wbFeedHTML()+'</div></div></div><div class="wbCard" id="wbRisk">'+wbRiskHTML()+'</div></div>';
}

/* 待办：未完结项目按「计划完成」远近排，逾期置顶。只读 meta.planEnd，不改数据结构 */
function wbTodoHTML(){
  const today = todayStr();
  const open = DATA.filter(r=>!isClosed(r));
  const planned = open
    .map(r=>({r, pe:(r.meta||{}).planEnd || ''}))
    .filter(x=>x.pe)
    .sort((a,b)=> a.pe.localeCompare(b.pe));

  /* 有排期就按计划完成日期；一个都没填就退回「最久没更新」，别让卡片空着 */
  const byPlan = planned.length > 0;
  const rows = byPlan
    ? planned.slice(0, 6).map(x=>{
        const d = daysBetween(today, x.pe);
        const cls = d < 0? 'over' : (d === 0? 'today' : (d <= 3? 'soon' : ''));
        const txt = d < 0? ('逾期 ' + (-d) + ' 天') : (d === 0? '今天' : ('剩 ' + d + ' 天'));
        return {r:x.r, cls, txt, right:x.pe.slice(5), rightCls:''};
      })
    : open
        .filter(r=>r.silent !== null)
        .sort((a,b)=> b.silent - a.silent)
        .slice(0, 6)
        .map(r=>({
          r, cls: isStall(r) ? 'over' : (r.silent > 14 ? 'soon' : ''),
          txt: r.silent === 0? '今天更新' : ('停滞 ' + r.silent + ' 天'),
          right: r.lastDate? r.lastDate.slice(5) : '', rightCls:''
        }));

  const sub = byPlan
    ? '按计划完成日期 · ' + planned.length + ' 个在排期'
    : '按停滞天数 · 建议给项目补「计划完成」';
  return '<div class="wbCardH"><h3>待办</h3><span class="wbSub">' + sub + '</span></div>' +
    '<div class="wbTodo">' + rows.map(x=>
      '<button class="wbTd" data-open="' + x.r.idx + '">' +
        '<span class="wbTdN">' + esc(x.r.proj) + '</span>' +
        '<span class="wbTdS">' + esc(x.r.stage) + (x.r.sub? ' · ' + esc(x.r.sub) : '') + '</span>' +
        '<span class="wbTdD ' + x.cls + '">' + x.txt + '</span>' +
        '<span class="wbTdP">' + x.right + '</span>' +
      '</button>').join('') + '</div>';
}

/* 交互契约：先复位 ui 全字段 → 再赋值 → 回列表 → 重渲染 → 回到顶部 */
function wbNav(fn){
  ui.q = '';
  ui.stages = new Set();
  ui.brand = ''; ui.type = ''; ui.city = ''; ui.owner = ''; ui.noOwner = false;
  ui.sort = 'recent';
  ui.signOnly = false; ui.warnOnly = false; ui.weekOnly = false;
  ui.repairOnly = false; ui.noSignOnly = false; ui.fixOverOnly = false; ui.riskOnly = false;
  if(fn) fn();
  ui.view = 'list';
  const q = document.getElementById('q'); if(q) q.value = '';
  ['fBrand','fType','fCity','fOwner'].forEach(id=>{
    const el = document.getElementById(id); if(el) el.value = '';
  });
  const fs = document.getElementById('fSort'); if(fs) fs.value = 'recent';
  document.querySelectorAll('#viewSeg button').forEach(x=>x.classList.toggle('on', x.dataset.v === 'list'));
  render();
  window.scrollTo(0, 0);
}

/* 只重画风险卡：展开/收起时不动整页，避免滚动位置跳走 */
function wbPaintRisk(){
  const box = document.getElementById('wbRisk');
  if(!box) return;
  box.innerHTML = wbRiskHTML();
  const body = box.querySelector('.wbRiskBody');
  if(body) body.classList.add('swap');
  wbBind(box);
}

function wbBind(scope){
  const box = scope || document.getElementById('workbench');
  if(!box) return;
  box.querySelectorAll('[data-open]').forEach(el=>{
    el.onclick = ev=>{ ev.stopPropagation(); rc45Navigate(el.dataset.open); };
  });
  box.querySelectorAll('.liteWbProjectMain').forEach(el=>el.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();rc45Navigate(el.dataset.open);}});
  box.querySelectorAll('[data-lite-device]').forEach(el=>el.onclick=e=>{e.stopPropagation();liteOpenDevice(el.dataset.liteDevice);});
  box.querySelectorAll('[data-wb]').forEach(el=>{
    el.onclick = ev=>{
      ev.preventDefault(); ev.stopPropagation();
      const k = el.dataset.wb;
      if(k==='lite-filter-more'){
        const extras=box.querySelector('#liteWbMoreOptions');if(!extras)return;
        extras.hidden=!extras.hidden;el.setAttribute('aria-expanded',String(!extras.hidden));return;
      }
      if(k.startsWith('lite-scope-')){
        const next=k.slice(11);if(!scopes27.some(([key])=>key===next))return;
        const y=window.scrollY,w=document.getElementById('workbench');
        liteWbScope=next;liteWbAllProjects=false;w.innerHTML=wbWorkbenchHTML();wbBind(w);
        const active=w.querySelector('.liteWbFilters [data-wb="'+k+'"]')||w.querySelector('[data-wb="lite-filter-more"]');
        window.scrollTo(0,y);active?.focus({preventScroll:true});return;
      }
      if(k==='lite-project-toggle'){
        const y=window.scrollY,w=document.getElementById('workbench');liteWbAllProjects=!liteWbAllProjects;
        w.innerHTML=wbWorkbenchHTML();wbBind(w);
        if(!liteWbAllProjects)document.getElementById('wbTodoBox').scrollIntoView({block:'nearest'});else window.scrollTo(0,y);return;
      }
      if(k === 'risk-more'){ wbRiskOpen = true; wbPaintRisk(); return; }
      if(k === 'risk-less'){ wbRiskOpen = false; wbSleepOpen = false; wbPaintRisk(); return; }
      /* 「全部风险」= riskLevel 命中的并集（74），不能用 warnOnly：那是停滞口径（72） */
      if(k === 'risk-all'){ wbNav(()=>{ ui.riskOnly = true; }); return; }
      if(k === 'sleep'){ wbSleepOpen = !wbSleepOpen; wbPaintRisk(); return; }
      if(k === 'gap-x'){ wbLS('wb.gap', '1'); const g = document.getElementById('wbGap'); if(g) g.hidden = true; return; }
      if(k === 'gap-go'){
        /* 横幅说的是「未完成且没负责人」，点进来就必须只看到这一批 */
        wbNav(()=>{ ui.stages = new Set(['跟进施工','已安装待验收','维修']); ui.noOwner = true; });
        return;
      }
      if(k === 'm-unfinished'){
        wbNav(()=>{ ui.stages = new Set(['跟进施工','已安装待验收','维修']); }); return;
      }
      if(k === 'm-stall'){ wbNav(()=>{ ui.warnOnly = true; }); return; }
      if(k === 'm-fixover'){ wbNav(()=>{ ui.stages = new Set(['维修']); ui.fixOverOnly = true; }); return; }
      if(k === 'm-nosign'){ wbNav(()=>{ ui.stages = new Set(['已安装待验收']); ui.noSignOnly = true; }); return; }
      if(k === 'a-fix'){ wbNav(()=>{ ui.stages = new Set(['维修']); }); return; }
      if(k === 'a-sign'){ wbNav(()=>{ ui.stages = new Set(['已安装待验收']); }); return; }
      if(k === 'a-start'){ wbNav(()=>{ ui.stages = new Set(['跟进施工']); }); return; }
      if(k === 'a-done'){ wbNav(()=>{ ui.stages = new Set(['已完成']); }); return; }
      if(k.indexOf('s-') === 0){ const st = k.slice(2); wbNav(()=>{ ui.stages = new Set([st]); }); return; }
    };
  });
}

