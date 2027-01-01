/* ============ 初始化 ============ */
document.getElementById('dClose').onclick = ()=>closeDrawer();

document.addEventListener('keydown', e=>{
  if(e.key === 'Escape'){
    if(document.getElementById('dlgModal').classList.contains('on')){ dlgDone(null); return; }
    if(document.getElementById('bkModal').classList.contains('on')){ closeBackup(); return; }
    closeLB(); closeNewModal(); closeDrawer();
  }
});
document.getElementById('btnCsv').onclick = csv;
document.getElementById('btnSync').onclick = openSync;
document.getElementById('syClose').onclick = closeSync;
document.getElementById('syncBarX').onclick = ()=>{ syncBarClosed = true; hideSyncBar(); };
document.getElementById('btnQuick').onclick = ()=>{document.body.classList.remove('navOpen');return quickAdd();};
document.getElementById('btnBackup').onclick = openBackup;
document.getElementById('bkClose').onclick = closeBackup;
document.getElementById('bkExport').onclick = doExportBackup;
document.getElementById('bkStandalone').onclick = exportStandalone;
document.getElementById('bkFlowCsv').onclick = flowRowsCSV;
document.getElementById('bkImport').onclick = ()=>document.getElementById('restoreFile').click();
document.getElementById('restoreFile').onchange = e=>{
  const f = e.target.files && e.target.files[0];
  e.target.value = '';
  if(f){closeSync();importBackup(f);}
};
document.getElementById('btnNew').onclick = ()=>{document.body.classList.remove('navOpen');return openNewModal();};
document.getElementById('btnNewTop').onclick = openNewModal;
document.getElementById('dmClose').onclick = closeDelModal;
document.getElementById('dmCancel').onclick = closeDelModal;
document.getElementById('dmOk').onclick = doDelete;
document.getElementById('btnTrash').onclick = ()=>{document.body.classList.remove('navOpen');return openTrash();};
document.getElementById('tmClose').onclick = closeTrash;
document.getElementById('tmClose2').onclick = closeTrash;
document.getElementById('tmEmpty').onclick = emptyTrash;
document.getElementById('nmClose').onclick = closeNewModal;
document.getElementById('nmCancel').onclick = closeNewModal;
document.getElementById('nmSave').onclick = ()=> editKey? saveEdit() : saveNew();
document.getElementById('dlgOk').onclick = dlgSubmit;
document.getElementById('dlgCancel').onclick = ()=>dlgDone(null);
document.getElementById('dlgInput').addEventListener('keydown', e=>{
  if(e.key === 'Enter'){ e.preventDefault(); dlgSubmit(); }
});
document.getElementById('lbClose').onclick = closeLB;
document.getElementById('lbDel').onclick = ()=>{
  const c = lbCtx; closeLB();
  if(!c) return;
  const r = DATA.find(x=>x.k===curKey);
  if(!r){ toast('项目不存在或已被删除'); return; }
  if(c.dyn) delDynImg(r, c.dyn);
  else if(c.file) delStaticImg(r.k, c.file);
};
document.getElementById('lb').onclick = e=>{ if(e.target.id==='lb') closeLB(); };
document.getElementById('btnSign').onclick = ()=>{
  ui.signOnly = !ui.signOnly; if(ui.signOnly){ if(isOpenProjectScope()) ui.stages=new Set(); ui.warnOnly = false; ui.repairOnly = false; }
  render();
};
document.getElementById('btnFix').onclick = ()=>{
  ui.repairOnly = !ui.repairOnly; if(ui.repairOnly){ if(isOpenProjectScope()) ui.stages=new Set(); ui.warnOnly = false; ui.signOnly = false; }
  render();
};
/* 新建项目表单：三个拖拽区（静态节点，只绑一次） */
function initModalDrops(){
  document.querySelectorAll('#newModal [data-dz]').forEach(z=>{
    bindDrop(z, async (files)=>{
      if(z.classList.contains('busy')) return;
      z.classList.add('busy');
      try{
      const kind = z.dataset.dz;const target135=pending;
      const {ok, errs} = checkFiles(files);
      if(!ok.length){ reportErrs(errs); return; }
      let note = '';
      if(kind==='site'){
        const ans = await uiPrompt('给这批现场记录加个说明（可留空）', {title:'现场记录说明', placeholder:'可留空'});
        if(ans === null) return;
        note = (ans||'').trim();
      }
      const seen = new Set(pending[kind].map(p=>p.sig));
      let add = 0, dup = 0, idx = 0;
      for(const f of ok){
        const g = sigOf(f);
        if(seen.has(g)){ dup++; continue; }
        seen.add(g); idx++;
        try{
          const o = await shrink(f);
          const nm = note? (ok.length>1? note+' '+idx : note) : f.name.replace(/\.[^.]+$/,'');
          if(pending!==target135)return;pending[kind].push({source136:kind==='equip'?f:null,data:o.data, name:nm, sig:g, size:f.size, orig:f.name});
          add++;
        }catch(e){}
      }
      drawPending();
      let msg = '已加入 '+add+' 张'+KIND_NAME[kind];
      if(dup) msg += '，跳过 '+dup+' 张重复';
      if(errs.length) msg += '，'+errs.length+' 个不合格';
      toast(msg);
      if(errs.length) console.warn('被拒文件', errs);
      } finally{
        z.classList.remove('busy');
      }
    });
  });
}

['dragover','drop'].forEach(ev=>{
  window.addEventListener(ev, e=>{
    const t = e.target;
    if(!(t && t.closest && t.closest('[data-dz]'))) e.preventDefault();
  });
});

/* ---------- 行级悬停提示：整行都是热区，弹出放大版近期进展 ---------- */
function initRowTip(){
  const tip = document.getElementById('rowTip');
  if(!tip) return;
  let cur = null, anchor = null;
  function place(){
    if(tip.hidden || !anchor || !anchor.isConnected)return;
    const pad=12,rect=anchor.getBoundingClientRect(),vw=window.innerWidth||1200,vh=window.innerHeight||800;
    tip.classList.remove('rtClipped');
    const list=tip.querySelector('.rtList');if(list)list.style.maxHeight='';
    const full=tip.scrollHeight, below=Math.max(0,vh-rect.bottom-pad*2), above=Math.max(0,rect.top-pad*2);
    const down=below>=full || below>=above;
    const cap=Math.min(vh-2*pad,Math.max(110,down?below:above));
    if(list && full>cap){tip.classList.add('rtClipped');const head=tip.querySelector('.rtTitle'),foot=tip.querySelector('.rtFooter');list.style.maxHeight=Math.max(35,cap-(head?.offsetHeight||0)-(foot?.offsetHeight||0)-42)+'px';}
    const w=tip.offsetWidth,h=tip.offsetHeight;
    tip.style.left=Math.max(pad,Math.min(rect.left,vw-w-pad))+'px';
    tip.style.top=Math.max(pad,Math.min(down?rect.bottom+6:rect.top-h-6,vh-h-pad))+'px';
  }
  document.addEventListener('mouseover', ev=>{
    if(!window.matchMedia('(hover:hover) and (pointer:fine)').matches)return;
    const row = ev.target.closest && ev.target.closest('[data-recent]');
    if(!row || row.closest(".rc43Selected")){ hide(); return; }
    const idx = row.dataset.recent;
    if(cur === idx) return;
    cur = idx;
    const r = DATA.find(x=>String(x.idx)===String(idx));
    if(!r){ hide(); return; }
    anchor=row;
    tip.innerHTML = '<div class="rtTitle">' + esc(r.proj) + '</div>' + recentTipHTML(r) + '<div class="rtFooter">点击项目查看完整备注与进展</div>';
    tip.hidden = false;
    place();
  });
  document.addEventListener('mouseout', ev=>{
    if(!anchor || !ev.target || !anchor.contains(ev.target))return;
    if(ev.relatedTarget instanceof Node && anchor.contains(ev.relatedTarget))return;
    hide();
  });
  document.addEventListener('scroll',hide,true);
  window.addEventListener('resize',hide);
  function hide(){ cur=null;anchor=null;tip.hidden=true; }
}
/* 近期进展 HTML（比原生 title 更大更清晰） */
/* ============================================================
   完整流程合并：把「流程信息（节点/状态/备注）」与「进展记录」
   按时间合成一条统一时间线。去重、缺失标待确认、冲突留双方。
   返回数组，每项 {date, text, kind, pending}
   kind: plan(计划节点) / state(状态) / note(备注) / log(进展)
   ============================================================ */
/* 流程信息摘要：负责人 · 计划节点 · 备注字数（折叠态显示的一行） */
function flowTimeline(r){
  const out = [];
  const meta = r.meta || {};
  /* 1) 计划节点 */
  if(meta.planStart) out.push({date: meta.planStart, text:'计划进场', kind:'plan'});
  if(meta.planEnd){
    if(!meta.planStart) out.push({date: meta.planEnd, text:'计划完成（缺计划进场日期，待确认）', kind:'plan', pending:true});
    else if(meta.planEnd < meta.planStart) out.push({date: meta.planEnd, text:'计划完成（早于计划进场，待确认）', kind:'plan', pending:true});
    else out.push({date: meta.planEnd, text:'计划完成', kind:'plan'});
  }
  /* 2) 状态节点（当前阶段 + 子状态；负责人已在流程信息摘要显示，不重复） */
  const stateParts = [];
  stateParts.push('当前阶段：' + (r.stage || '未定'));
  if(r.sub) stateParts.push('子状态：' + r.sub);
  out.push({date: r.lastDate || '', text: stateParts.join(' · '), kind:'state'});
  /* 3) 备注节点 */
  if(meta.note) out.push({date:'', text:'备注：' + meta.note, kind:'note'});
  /* 4) 进展节点 */
  (r.entries||[]).forEach(e=>{
    out.push({date: e.date || '', text: e.text, kind:'log', delivery135:!!e.chain130, fix: !!e.fix, local: !!e.local, ts: e.ts, voucherSigs:e.voucherSigs});
  });
  out.push(...rc411EventsFor(r));
  out.push(...rc414ConfigEventsFor(r));
  /* 5) 排序：有日期按日期升序，无日期排最后（保持原顺序） */
  const dated = out.filter(x=>x.date).sort((a,b)=>a.date.localeCompare(b.date));
  const undated = out.filter(x=>!x.date);
  const merged = dated.concat(undated);
  /* 6) 去重：同日期 + 同文本只留一条（保留 fix/local 标记） */
  const seen = new Set(), dedup = [];
  merged.forEach(x=>{
    const sig = x.kind==='business'?JSON.stringify(['business',x.sourceId,x.configRef?'config':x.action==='设备往来'?'movement':'history',x.eventId]):JSON.stringify([x.kind,x.date||'',x.text||'']);
    if(seen.has(sig)) return;
    seen.add(sig); dedup.push(x);
  });
  return dedup;
}
/* 时间线上真正的「事件」：状态节点单独放在顶部区，不在这里重复一遍 */
/* 详情顶部交接摘要：负责人 / 阶段 / 下一步 / 时间 / 凭证，集中一处 */
function flowEntries(r){
  return flowTimeline(r).filter(x=>!['state','plan','note'].includes(x.kind));
}
function ftWeekday(d){
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || '');
  if(!m) return '';
  const dt = new Date(+m[1], +m[2]-1, +m[3]);
  return '周' + '日一二三四五六'[dt.getDay()];
}
function blocks26(items){
 const blocks=[],docs=new Map();
 for(const x of items){
  if(x.kind!=='business'||!x.sourceId){blocks.push({items:[x]});continue}
  const k=JSON.stringify([x.date||'',x.sourceId]);
  if(!docs.has(k)){const b={id:x.sourceId,items:[]};docs.set(k,b);blocks.push(b)}
  docs.get(k).items.push(x);
 }
 return blocks;
}
function open26(r,id){
 if(curKey!==r.k||rc45FormActive()||lgEdit||syncBusy||davBusy||lite05ImportBusy||lite06ExportBusy)return toast('请先结束当前操作');
 const rows=lgMerge('devices').filter(d=>String(d.id)===id);
 const link=rows.length===1&&liteLink(rows[0]);
 if(!id||!link||link.state!=='linked'||link.project!==r)return toast('原单关联已变化，请重新打开项目核对');
 liteOpenProjectLedger(r,null,id);
}
function flowTimelineHTML(r, limit, category135=0){
  curDrawerIdx = r.idx;
  const list = flowEntries(r).filter(x=>!category135||kind135(x)===category135);
  if(!list.length) return '<div class="ftEmpty">还没有进展记录。上面填一条，阶段会跟着自动识别。</div>';
  const KIND = {plan:{lab:'计划'}, note:{lab:'备注'}, log:{lab:'进展'}};
  /* 最新在上：有日期的按日期倒序（同一天内保持原录入顺序），无日期的垫底 */
  const dated = list.filter(x=>x.date).sort((a,b)=> String(b.date).localeCompare(String(a.date)));
  const undated = list.filter(x=>!x.date);
  const ordered = dated.concat(undated);
  /* 截断按「天」对齐：从最新的一天开始凑够条数，不把同一天切成两半 */
  let show = ordered, hidden = 0;
  if(limit && ordered.length > limit){
    let i = 0, n = 0;
    while(i < ordered.length && n < limit){
      const d = ordered[i].date || '';
      let j = i;
      while(j < ordered.length && (ordered[j].date || '') === d) j++;
      n += j - i;
      i = j;
    }
    show = ordered.slice(0, i);
    hidden = ordered.length - show.length;
  }
  /* 按日期分组：同一天只标一次日期，下面的条目都归它 */
  const groups = [];
  show.forEach(x=>{
    const d = x.date || '';
    const last = groups[groups.length - 1];
    if(last && last.date === d) last.items.push(x);
    else groups.push({date: d, items: [x]});
  });
  return (hidden>0? '<button class="btn sm ghost ftlMore" data-hide="'+hidden+'">展开更早的 '+hidden+' 条</button>' : '') +
    '<div class="ftl">' + groups.map(g=>{
      const n = g.items.length;
      const head = g.date
        ? '<b>'+esc(g.date)+'</b><span>'+ftWeekday(g.date)+(n>1? ' · '+n+' 条':'')+'</span>'
        : '<b class="nod">未标日期</b><span>'+(n>1? n+' 条':'')+'</span>';
      const draw26=x=>{
        const k = KIND[x.kind] || KIND.log;
        /* 类型标记只给「计划/备注」：普通进展逐条挂标签只是噪声。
           标记出现时，正文里重复的「计划」「备注：」前缀去掉，避免同一行说两遍。 */
        let txt = x.text || '';
        let badge = x.delivery135?'<i class="fevK">交付与维修</i>':'';
        if(x.kind === 'plan'){ badge = '<i class="fevK">计划</i>'; if(txt.indexOf('计划') === 0) txt = txt.slice(2); }
        else if(x.kind === 'note'){ badge = '<i class="fevK">备注</i>'; if(txt.indexOf('备注：') === 0) txt = txt.slice(3); }
        else if(x.kind === 'business'){ badge = x.configRef?'<i class="fevK" title="来自已关联台账的设备配置版本引用，只读展示">配置引用</i>':'<i class="fevK" title="来自已关联业务台账，请在原台账维护">台账引用</i>'; }
        const fix = x.fix? '<i class="pendTag fix">维修</i>' : '';
        const pend = x.pending? '<i class="pendTag">待确认</i>' : '';
        /* 标记内联在正文前：所有行正文都从同一位置起，窄屏也不浪费一列空白 */
        const del = (x.kind === 'log'&&!x.delivery135)
          ? '<button class="fevDel" data-delog="'+curDrawerIdx+'" data-sig="'+esc(logSig(x.date, x.text))+'" title="删除这条进展">×</button>'
          : '';
        const tm = (x.kind === 'log'||x.kind==='business')? hhmm(x.ts) : '';
        const tTag = tm? '<i class="fevTm">'+tm+'</i>' : '';
        if(x.configRef){
          txt=txt.replace(/^【设备配置引用】/,'');
          if(x.configStatus!=='verified')badge+='<i class="pendTag">'+(x.configStatus==='mismatch'?'快照不符':'仅有快照')+'</i>';
        }
        return '<div class="fev '+x.kind+'"><span class="fevT">'+badge+tTag+esc(txt)+fix+pend+(window.afNodeVouchersHTML?.(r,x)||'')+'</span>'+del+'</div>';
      };
      const evs=blocks26(g.items).map(b=>{
        const body=b.items.map(draw26).join('');
        if(!b.id)return body;
        const label=b.items.find(x=>x.flowKind)?.flowKind||'设备往来';
        return '<div class="doc26">'+body+'<button type="button" class="fevRefOpen" data-lite-case="'+esc(b.id)+'">查看'+esc(label)+'原单 ›</button></div>';
      }).join('');
      return '<div class="ftDay">' +
        '<div class="ftDayH"'+(g.date? ' title="'+esc(g.date)+' '+ftWeekday(g.date)+'"':'')+'>'+head+'</div>' +
        '<div class="ftDayB">'+evs+'</div>' +
      '</div>';
    }).join('') + '</div>';
}
function recentTipHTML(r){
  const list = rc411DisplayEntries(r).slice().sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))||(Number(b.ts)||0)-(Number(a.ts)||0)).slice(0,6);
  /* 备注是单独存的（流程信息里那条），不属于进展条目，单独占一行置顶 */
  const note = String(((r.meta||{}).note) || '').trim();
  const noteRow = note
    ? '<div class="rtItem rtNote"><i class="rtTag note">备注</i>' +
      '<span class="rtText">' + esc(note) + '</span></div>'
    : '';
  if(!list.length && !note) return '<div class="rtEmpty">暂无进展记录</div>';
  return '<div class="rtList">' + noteRow + list.map(e=>{
    const d = e.date? e.date : '未标注';
    const tag = e.fix? '<i class="rtTag fix">维修</i>' : (e.local? '<i class="rtTag">新增</i>' : '');
    return '<div class="rtItem"><span class="rtDate">' + esc(d) + '</span>' + tag +
      '<span class="rtText">' + esc(e.text) + '</span></div>';
  }).join('') + '</div>';
}

async function initAll(){
  lite06ImageReady=false;
  initRowTip();
  rc43Bind();
  try{ await initMediaRC2(); DB = await openDB(); await reloadImgs(); lite06ImageReady=true; }
  catch(e){ lite05ImageIssue=e.message||'图片库不可用，请保留原备份';DB=null;console.warn('图片库不可用', e); }
  initFilters();
  initModalDrops();
  render();
  /* 首次内嵌图片采用事务，成功才清除待恢复标记；失败后可重试。 */
  if((window.__SEED_IMAGES||[]).length){try{const r=await l5ImportImages(window.__SEED_IMAGES);await verifyRCImages(window.__SEED_IMAGES);await reloadImgs();lite06ImageReady=true;localStorage.removeItem(LITE05_SEED_PENDING);rebuild();render();}catch(e){lite05ImageIssue='内置图片尚未全部恢复：'+e.message;toast(lite05ImageIssue);}}

  lite05ImageIssue=lite05ImageIssue||l6PendingIssue();
  setSaveState(lsOK, lsOK? (l6ImageWarning()?'图片待恢复':'已就绪') : '存储不可用');{const ss=document.getElementById('saveState');if(ss)ss.title=lsOK?(l6ImageWarning()?'图片待恢复 · 请查备份':'已就绪 · 改动自动保存'):'本地存储不可用';}
  if(!lsOK) markStorageBanner();
  const seedTime=document.getElementById('liteSeedTime');if(seedTime){try{const t=l5ReadSeed()?.ts;seedTime.textContent=t?new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(t)):'未提供';seedTime.title='内嵌备份时间（北京时间），不代表最近本机修改';}catch(e){seedTime.textContent='未提供';}}
  const VERSION_LOG_146 = [
    {"ver":"v150","date":"2027-01-01","title":"v150 测试版：工作台性能与项目核对","groups":[{"label":"本轮改动","items":["工作台按项目键和别名查找台账，减少重复解析。访客刷新后保留重号标记，异常日期不参与排期。","维修工单：英文姓名和座机合填联系人，地址独立保存；工单号、报修日期、故障原文和待接单状态保留在备注，不误改排期。 联系人支持带区号座机和手机拨号。","文字识别与排期：新建、概览与编辑支持粘贴和听写；地址、城市区县和联系人分栏，区分总包、安装负责人及发货人；多组或含糊内容不猜填。","手机项目概览：收紧左右留白与上下间距，三项操作同排；发货人、品牌和城市按可用宽度并排，联系人右侧保留独立的拨号与复制按钮。 字段名用小号灰蓝字，正文加深。 施工地址使用完整行宽，联系人操作并排，移动端压缩留白。","设备资料：项目概览与项目资料共用「设备与配件」排版，尺寸和块数优先，识别结果按原图区分；旧资料不用重识别。 同批识别、配件摘要和发货文案按预览图序。 屏幕新增可核对的水平/垂直模组数量，按原图与屏幕保存，展示仅保留横×竖数字（如 3×9），紧跟屏幕尺寸，以小号衬线正体、字重600及适度间距与主尺寸区分；不计入屏数。 项目内业务台账单独显示施工安排、影像数量、分图安装核对、已确认关联的设备和物流记录及明确空状态。","项目与台账：统一标题字体和页面边界；台账按日期保留设备数量、往来方与物流，项目关联选填。云端无冲突时自动同步。 列表与进展小字加深，工作台统计说明精简，台账突出数量，电脑编辑正文放大，保留布局和原字体。 物流跟进统一出货分类，维修出货单列。 停滞统一为至少45天，既有等通知记录静音停滞；维修超时与缺验收单仍独立提醒。 项目摘要仅引用已确认关联的返修台账；同一回件ID内容冲突或设备行ID重复时保留版本，暂停该笔余额计算和修改。 项目列表本地计数标签统一显示为更新+N；独立台账保持原样。 手机项目列表左上菜单按钮改为与工具栏统一的圆角描边、线形图标。","侧栏天气与时间：九种极简天气示例，晴夜月牙右下有一颗小星；保留分钟翻牌，无实时天气。","同步：150ms 合并保存请求、断网重试、访客手动刷新、图片双路下载及推送前备份；共同基线可信时，冲突项目独立保留，其他安全文字、无重号新项目及新增独立台账/影像可继续核对。冲突、删除和现有设备历史不自动覆盖；最近同步记录可追踪。","按用户确认恢复原霞鹜文楷外部字库加载方式及精确许可；其他标题字重字号和字体加载方式不变。"]},{"label":"发布状态","items":["GitHub /test/ v150：项目概览、模组排列与原字库加载方式恢复；正式 /go/ 与 WorkBuddy 维持 v149。"]},{"label":"验收范围","items":["保留维修工单识别回归：英文姓名、座机和地址分栏；新建保存与回读走隔离测试库。","验证 320、390、1440px 和浅深色；以两笔已有项目模拟识别结果走保存、刷新回读，验证项目资料与概览的各图不串组；未运行真机 OCR。","未在 iPhone 真机实拨，未写入线上业务数据。","隔离云端：两个同ID设备冲突保留，其他项目文字、无重号独立新增记录和影像追加，身份/引用/删除保护；真机及实际清单待验收。","编辑与访客端停滞边界、旧等待标记、列表及工作台口径一致，模拟手机和电脑从统计点击筛选通过；新版派工文案、物流复制、安全配置引用与验收影像保存回归通过。","回件与台账：相似项目名称不串入摘要，同ID不同内容保留全部版本，重复相同事件只计一次；独立返修仍正常计算；模拟手机与电脑页面均验证冲突行回件操作锁定、正常行可用。","项目总览长地址、联系人拨号/复制、三个设备图组、项目内确认关联及空记录；390px/1440px 页面及320px暗色窄屏回归通过。 模组排列单屏文本、多栏分组、未知值、编辑保存及两端显示回归；OCR 真实原图待核。","WebKit/Chromium 字库加载历史回归；正常网络两端可用，外部字库受阻仍可能回退系统字体；iPhone 真机待确认。 模组数字字重和菜单按钮手机浅深色回归。"]}]},
    {"ver":"v149","date":"2026-12-26","title":"项目界面、设备识别与编辑体验","groups":[{"label":"v149 试行记录（未并入 v149 正式版）","items":["项目概览新增「识别信息」：粘贴并核对后，把收货地址和施工地址统一填入项目地址，把收货人与物流信息追加到流程备注，避免重复。","工作台和台账沿用项目列表的视觉基准。项目列表不改。","台账记录改用紧凑列表行：记录之间留 1 像素，保留设备型号、数量与运单号直接可见。","同步确认：文字更新减少重复云端请求；区分同步中、离线、未同步和待确认；保留云端回读与覆盖保护。","项目进展：暗黑输入框和原生日期统一深底浅字；修正占位文字、维修和进展筛选按钮对比度，浅色布局不变。","保存状态分开显示本机、云端及冲突。返修按设备行跟踪原批次与状态变更。OCR 同组展示原图与识别结果，标记待补字段。"]},{"label":"正式版已收录","items":["设备识别：签收单中区分屏幕尺寸与像素分辨率；单屏清单明确标注的屏数可自动填入。缺失或冲突仍需人工核对，同图配件继续随屏幕保存。","项目列表：放大项目名称，电脑端 16 px，手机端 17 px、极窄屏 16 px；移除卡片上的「新建」小标签，保留新建项目入口及其他标签，卡片间仍留 1 px。","项目可读性：突出施工地址、联系人、负责人和计划日期，加深设备摘要与备注；电脑列表增加卡片内部留白，保持卡片间 1 px 细缝，手机列表密度不变。","字体统一：项目详情标题、说明、设备卡和编辑分组改用与主界面一致的系统无衬线黑体。保留电脑双栏、手机单栏、进展时刻斜体和启动页文楷时钟。","项目编辑：电脑宽屏左侧放项目、阶段和排期，右侧放现场联系及其他资料；窄屏回到单列，保存字段不变。仅项目详情标题与阅读内容恢复霞鹜文楷，输入、状态和操作仍用系统字。","字体：主界面与项目详情恢复原有系统字体，不再混用宋体、等线或文楷；保留新版布局、功能和启动页原有时钟。","全站字体：正文、表格、详情与控件优先用等线，Noto Sans 作为备用；主要标题优先用华文中宋。保留进展时刻斜体和启动页文楷时钟。","编辑项目：桌面表单限制最大宽度，名称、阶段、负责人和排期优先显示；短字段并排，备注按内容调整高度；手机窄屏适配，保留全部字段与原有保存逻辑。","项目列表：项目名与主控件用黑体，补充文字改用宋体，保留进展时刻斜体；定位和回收站改为右上角成组图标，新建只留左侧；去掉「有验收单」「维修过」独立筛选入口，保留相关状态和记录；隐藏列表 CSV 导出入口。","项目概览排版：采用霞鹜文楷和浅灰蓝分区，配件名称与数量统一字号；普通设备卡只保留编辑、删除，取消「更多」、常规归档和历史入口。保留已有归档的恢复、删除回收与冲突核对。","工作台筛选：默认显示全部跟进、项目逾期、待验收，其余八项在「更多」。选择后自动收起并显示当前筛选名。主界面字体和背景不变。","设备配置清单：支持多选后一次确认、一次保存；已删除配置可清除单条或清空。清除后不可在界面恢复，原图、历史及台账引用保留。","设备配置清单：可单独删除屏幕、配件或同图成组配置，再从本项目「已删除配置」恢复；历史、原图和已关联台账保留。","项目列表顶栏：移除菜单按钮边缘露出的装饰色条；项目卡片的状态色条和筛选颜色保留。","进入页面：冷白墨蓝加载卡以霞鹜文楷突出居中的设备本地时间，日期紧随其下，加载状态保留清晰的系统字；支持浅色、暗黑和减少动效，不改变登录流程。","手机搜索与项目进展：项目搜索框用 16 px，保留双指缩放；记一条进展的日期、维修勾选和保存各占独立位置。","手机编辑：打开表单时不自动聚焦，点字段后再输入；保留双指缩放和桌面的首字段聚焦。","项目列表：手机和电脑的卡片统一留 1 px 细缝，保留轻阴影、微圆角和状态色条；展开详情仍贴合。","项目详情：四个页签等宽，当前项用圆角底色；手机切换跟手，松手减速。兼顾浅色、暗黑和桌面双栏。","手机概览与资料：收紧布局，不折叠字段；复制和编辑按钮更轻。已识别清单和已有图片优先，上传放在末尾。","识别与纠重：同一张图里的屏幕和配件归组、分别计数；确认重复后可归档和恢复，不自动合并。已优化成本表识别速度。","其他界面：补齐统计、筛选、详情与台账的深色样式；设备配置空态收紧，多分辨率布局保留。","版本记录：每个版本只显示一张卡。测试迭代只追加或归并本卡；只有正式版上线并核验后才升大版本。"]}]},
    {
      ver: 'v148', date: '2026-12-25', title: '修复工作台空白无项目的脚本报错',
      items: [
        '修复进入「工作台」时因未定义 devRows 变量触发脚本报错、导致工作台整页空白不显示项目的问题（编辑版与访客版同步修复）',
        '工作台「项目计划与台账」「返修未清余额」「最近动态」与风险预警卡恢复正常展示'
      ]
    },
    {
      ver: 'v147', date: '2026-12-25', title: '修复 iOS 暗黑模式自动黑白切换显示异常',
      items: [
        '全面适配 iOS / 浏览器深色模式：修复顶部统计卡、阶段筛选条、「更多+」按钮出现刺眼白块与白字叠白底问题',
        '修复深色模式下列表卡片项目名称变黑字难以辨认的问题，同步适配总览卡、配件条、影像直达条与版本记录弹窗的深色配色'
      ]
    },
    {
      ver: 'v146', date: '2026-12-25', title: '总览整合 · 配件识别 · 列表与移动端精修',
      items: [
        '项目与施工总览合一：内置 3 套微信一键转发模板（派工/安装、发货/物流、完整摘要），地址/电话/配件支持一键复制',
        '设备清单 OCR 自动识别接收卡、电源模组、屏体模组与备用模组数量，支持入库前微调并自动汇总到总览卡',
        '概览底部新增「影像资料」缩略图直达条，点击缩略图或按钮一键切到项目资料（支持正式版加密图异步解密预览）',
        '列表升级为独立圆角卡片行、行高随进展自动伸缩、展开区无缝衔接；168px 窄侧栏隐藏看板与「内嵌底稿」行',
        '项目切到「维修」阶段自动写入「维修过」标记，行尾「维」按钮收进 ⋯ 菜单；新增新建项目防双端离线撞号 ID',
        '移动端小屏排版与触控专项优化（防 iOS 输入框自动放大），左侧栏点击「版本」可随时查看版本更新记录'
      ]
    },
    {
      ver: 'v145', date: '2026-12-23', title: '云同步图片删改提速',
      items: [
        '45 秒同令牌窗口内删图/加图免除冗余全量目录核对，已知删图免重下原图，分片查询改为 4 路并发',
        '补齐台账删除凭证与项目画廊删图的一致性登记，零数据结构改动'
      ]
    },
    {
      ver: 'v144', date: '2026-12-23', title: '云同步减负与差异核对升级',
      items: [
        '同步基线与恢复快照迁入 IndexedDB，解除浏览器 5MB 本地存储上限',
        '消除跨设备与双域名切换假冲突，升级中文业务标题差异面板与一键批量采用'
      ]
    },
    {
      ver: 'v143', date: '2026-12-23', title: '被动识别融入原表单',
      items: [
        '八列返修表粘贴自动识别填入草稿、保留手填值，还原经典清爽界面并保留台账核心能力'
      ]
    },
    {
      ver: 'v140', date: '2026-12-22', title: '移动端底部快捷导航与等高对齐',
      items: [
        '新增小屏底部固定快捷导航栏与回顶浮钮，统一桌面与移动端控件高度'
      ]
    }
  ];
  function openVersionLog146(){
    let modal = document.getElementById('verLogModal146');
    if(!modal){
      modal = document.createElement('div');
      modal.id = 'verLogModal146';
      modal.className = 'vl146Mask';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-label', '版本更新记录');
      modal.innerHTML =
        '<div class="vl146Box">'
        + '<div class="vl146Head">'
          + '<div class="vl146TitleWrap"><h3>版本更新记录</h3><span class="vl146Now">' + esc(APP_VER) + ' · ' + esc(APP_BUILD) + '</span></div>'
          + '<div class="vl146HeadActs">'
            + '<button type="button" class="btn sm" id="vl146Copy">复制版本号</button>'
            + '<button type="button" class="vl146Close" id="vl146Close" aria-label="关闭">×</button>'
          + '</div>'
        + '</div>'
        + '<div class="vl146Body">'
          + VERSION_LOG_146.map((v, idx)=>(
              '<div class="vl146Card' + (idx===0?' cur':'') + '">'
              + '<div class="vl146Meta"><span class="vl146Tag">' + esc(v.ver) + '</span>'
              + (idx===0 ? '<span class="vl146CurPill">当前版本</span>' : '')
              + '<strong class="vl146VerTitle">' + esc(v.title) + '</strong>'
              + '<span class="vl146Date">' + esc(v.date) + '</span></div>'
              + (v.groups ? v.groups.map(g=>'<section class="vl146Group" aria-label="'+esc(g.label)+'">'
                  + '<h4 class="vl146GroupTitle">'+esc(g.label)+'</h4>'
                  + '<ul class="vl146List">'+g.items.map(it=>'<li>'+esc(it)+'</li>').join('')+'</ul></section>').join('')
                  : '<ul class="vl146List">' + v.items.map(it=>'<li>' + esc(it) + '</li>').join('') + '</ul>')
              + '</div>'
            )).join('')
        + '</div>'
        + '</div>';
      document.body.appendChild(modal);
      const close = ()=>{ modal.classList.remove('on'); };
      modal.addEventListener('click', ev=>{ if(ev.target === modal) close(); });
      modal.querySelector('#vl146Close').onclick = close;
      modal.querySelector('#vl146Copy').onclick = ()=>{
        const txt = APP_VER + ' ' + APP_BUILD;
        try{ navigator.clipboard.writeText(txt); toast('已复制：' + txt); }
        catch(e){ toast(txt); }
      };
      document.addEventListener('keydown', ev=>{
        if(ev.key === 'Escape' && modal.classList.contains('on')) close();
      });
    }
    modal.classList.add('on');
  }
  const vt = document.getElementById('verTag');
  if(vt){
    vt.textContent = APP_VER; vt.title = APP_VER + ' · 点击查看版本更新记录';
    vt.setAttribute('role', 'button'); vt.setAttribute('tabindex', '0');
    vt.onclick = openVersionLog146;
    vt.onkeydown = ev=>{ if(ev.key==='Enter'||ev.key===' '){ ev.preventDefault(); openVersionLog146(); } };
  }
  /* 发布域登录回调必须挡在一切同步逻辑之前：code 是一次性的，被别处消费就白扫了 */
  /* RC4.7 只在明确开启自动同步并已对齐后恢复连接。 */
  const statusButton=document.getElementById('btnSync');
  document.getElementById('viewTitle').after(statusButton);
  paintSyncDot();
  Promise.resolve(start103()).finally(()=>{try{paint103();renderSync()}catch{}});
  
}
window.addEventListener('beforeunload',e=>{if(lgEdit||liteDrawerDraft()||liteProgressDrafts.size){e.preventDefault();e.returnValue='';}});
const can130=true;
const steps130=['出货','到货','安装','验收','维修','修复'];
const next130={出货:'到货',到货:'安装',安装:'验收',验收:'维修',维修:'修复',修复:'维修'};
const who130={出货:'发货人',到货:'收货人',安装:'安装人员',验收:'验收人',维修:'跟进人',修复:'处理人'};
function entries130(r){
 const keys=[...new Set([r.k,...(r.aliasKeys||[])])];
 const deleted=new Set(keys.flatMap(k=>store.logDel?.[k]||[]));
 const items=keys.flatMap(k=>(store.logs[k]||[]).filter(e=>e.chain130&&!deleted.has(logSig(e.date,e.text))&&steps130.includes(e.chain130.step)).map(e=>({...e.chain130,k,date:e.date,text:e.text,ts:e.ts})));
 const prev=new Set(items.map(x=>x.prev));
 return items.sort((a,b)=>b.ts-a.ts).map(x=>({...x,head:!prev.has(x.id)}))
}
function configs130(r){return rc412Groups(r).filter(g=>g.heads.length===1&&!g.heads[0].archived).map(g=>g.heads[0])}
function model130(v){if(v.imageGroup149){const name=v.data.name+' · ',details=rc149ImageLines(v.imageGroup149),full=name+details.join('；');return full.length<=360?full:name+'同图配置（'+details.length+' 项，详见所选配置版本）'}const c=rc412Calc(v.data);return [v.data.name,v.data.model,c?c.width+'×'+c.height+' mm':''].filter(Boolean).join(' · ')}
function pending130(x){return x.head&&!['验收','修复'].includes(x.step)}
function title130(x){return [x.name,x.qty?'× '+x.qty:''].filter(Boolean).join(' ')}
function label130(x){
 if(!pending130(x))return x.step==='修复'?'已修复':x.step==='验收'?'已验收':x.step;
 return '待'+next130[x.step]+(x.due?' · '+(x.due<todayStr()?'已逾期 ':x.due===todayStr()?'今天 ': '')+x.due:'')
}
function chip130(r){
 const a=entries130(r),x=a.find(pending130)||a[0];if(!x)return '';
 const summary=[label130(x),x.bill,x.qty?'× '+x.qty:''].filter(Boolean).join(' · ');
 return '<span class="tag130" title="'+esc(summary)+'">'+esc(summary)+'</span>'
}
function actions130(r){
 const a=entries130(r),m=a.filter(pending130);
 return '<section class="flow130"><header><strong>交付与维修</strong><small>'+a.length+' 条记录'+(m.length?' · '+m.length+' 项待跟进':'')+'</small></header>'+
 (can130?'<div class="tools130"><button type="button" data-start130="出货">登记出货</button><button type="button" data-start130="安装">登记安装</button><button type="button" data-start130="维修">登记维修</button></div>':'')+
 (a.length?a.filter(x=>x.head).map(x=>card130(r,x,a)).join(''):'<p>暂无记录</p>')+'</section>'
}
function card130(r,x,all){
 const path=[],seen=new Set();let h=x;
 while(h&&!seen.has(h.id)){seen.add(h.id);path.unshift(h);h=all.find(y=>y.id===h.prev)}
 const changed=x.configId&&!configs130(r).some(v=>v.id===x.versionId);
 return '<article><div class="line130"><b>'+esc(title130(x))+'</b><small class="'+(pending130(x)&&x.due&&x.due<todayStr()?'red130':'')+'">'+esc(label130(x))+'</small></div>'+
 '<div class="steps130">'+path.map(y=>'<span>'+esc(y.step)+'<small>'+esc(y.date)+'</small></span>').join('')+'</div>'+
 (x.bill?'<div>运单 '+esc(x.bill)+'</div>':'')+(changed?'<small>原配置已变更，保留登记时的型号</small>':'')+
 (x.prev&&path[0].prev?'<small>上游记录已移除</small>':'')+
 '<details><summary>查看过程 · '+path.length+'</summary>'+path.map(y=>'<p>'+esc(y.date)+'　'+esc(y.text)+'</p>').join('')+'</details>'+
 (can130?'<div class="tools130"><button type="button" data-next130="'+esc(x.id)+'">登记'+next130[x.step]+'</button><button type="button" data-edit130="'+esc(x.id)+'">修改本次</button></div>':'')+'</article>'
}
let filter130='全部';
function due135(r){
 const all=entries130(r),pending=all.filter(pending130);
 const day=r.meta?.planStart;
 const planned=day&&!isClosed(r)&&!['已安装待验收','维修'].includes(r.stage)&&!all.some(x=>['安装','验收'].includes(x.step));
 if(planned){
  const arrival=pending.find(x=>x.step==='到货');
  if(arrival&&!arrival.due)arrival.due=day;
  if(!arrival)pending.push({planned:true,step:'到货',due:day,head:true,name:r.owner||'计划进场'});
 }
 return pending.sort((a,b)=>(a.due||'9999').localeCompare(b.due||'9999'))
}
function when135(x){
 const day=x.due,days=day?daysBetween(todayStr(),day):null;
 const label=x.shipping?'待发货':x.planned?'计划进场':'待'+next130[x.step];
 return label+(days===null?'':days<0?' · 逾期 '+(-days)+' 天':days===0?' · 今天':days===1?' · 明天':' · 还有 '+days+' 天')
}
function badge135(r){
 const x=due135(r)[0];
 if(!x)return chip130(r)||(!isClosed(r)&&r.silent>=7?'<span class="tag130 stale135">'+r.silent+' 天未跟进</span>':'');
 const text=[when135(x),x.bill,x.qty?'× '+x.qty:''].filter(Boolean).join(' · ');
 return '<span class="tag130 '+(x.due&&x.due<todayStr()?'late135':'')+'" title="'+esc(text)+'">'+esc(text)+'</span>'
}
function board130(){
 const day=todayStr(),tasks=[];
 for(const d of lgMerge('devices')){
  if(d.kind!=='出货')continue;
  const state=rc420State(d);
  if(state.label!=='待发货'||state.conflict)continue;
  const link=liteLink(d);if(link.state!=='linked'||!link.project)continue;
  const x={due:state.follow,name:d.model||d.name||'出货单',qty:d.qty,shipping:true};
  tasks.push({r:link.project,x,key:'待发货',label:when135(x)})
 }
 for(const r of DATA){
  const items=due135(r);
  for(const x of items)tasks.push({r,x,key:'待'+next130[x.step],label:when135(x)});
  if(!isClosed(r)&&r.silent>=7)tasks.push({r,x:{name:r.lastText||'暂无新记录',quiet:true},key:'未跟进',label:r.silent+' 天未跟进'});
 }
 tasks.sort((a,b)=>(a.x.due||'9999').localeCompare(b.x.due||'9999')||Number(!!a.x.quiet)-Number(!!b.x.quiet)||(b.r.silent||0)-(a.r.silent||0));
 const group=['全部','已逾期','今天','待发货','待到货','待安装','待验收','待修复','未跟进'];
 const hit=(t,k)=>k==='全部'||k==='今天'&&t.x.due===day||k==='已逾期'&&t.x.due&&t.x.due<day||t.key===k;
 const filtered=tasks.filter(t=>hit(t,filter130));
 const menus=group.map(k=>'<button type="button" aria-pressed="'+(filter130===k)+'" data-filter130="'+k+'">'+k+' <b>'+tasks.filter(t=>hit(t,k)).length+'</b></button>').join('');
 const row=({r,x,label})=>'<button type="button" class="task130" '+(x.shipping?'data-ticket135':x.quiet||x.planned?'data-track135':'data-goto130')+'="'+r.idx+'"><b>'+esc(r.proj)+'</b><span>'+esc(title130(x))+'</span><small class="'+(x.due&&x.due<day?'red130':'')+'">'+esc(label)+(x.due?' · '+esc(x.due.slice(5)):'')+'</small></button>';
 return '<section id="due130" class="flow130"><header><strong>交付与跟进</strong><small>按事项统计 · 未跟进 ≥ 7 天</small></header><div class="tools130">'+menus+'</div>'+(filtered.length?filtered.slice(0,5).map(row).join(''):'<p>当前条件下没有待办</p>')+(filtered.length>5?'<details><summary>其余 '+(filtered.length-5)+' 项</summary>'+filtered.slice(5).map(row).join('')+'</details>':'')+'</section>'
}
function ribbon135(r){
 const list=due135(r);
 return '<div class="ribbon135">'+list.map(x=>'<div class="'+(x.due&&x.due<todayStr()?'late135':'')+'"><strong>'+esc(when135(x))+'</strong><span>'+esc([x.due,title130(x),x.bill].filter(Boolean).join(' · '))+'</span></div>').join('')+
 '<nav>'+(can130?'<button type="button" data-photo135>＋ 现场图片</button>':'')+'<button type="button" data-files135>项目资料 · '+rc43Files(r).length+'</button></nav></div>'
}
function timeline135(r){
 const cats=['全部','跟进','交付','维修','台账'];
 return '<div class="switch135">'+cats.map((x,i)=>'<button type="button" data-kind135="'+i+'" aria-pressed="'+(!i)+'">'+x+'</button>').join('')+'</div><div id="log135">'+flowTimelineHTML(r,0)+'</div>'
}
function kind135(x){
 if(x.kind==='business')return 4;
 if(x.fix||/^【维修】|^【修复】/.test(x.text))return 3;
 return x.delivery135?2:1
}
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-ticket135],[data-track135],[data-photo135],[data-files135],[data-kind135]');if(!b)return;
 e.stopPropagation();e.preventDefault();
 if(b.hasAttribute('data-ticket135'))return rc45Navigate(b.dataset.ticket135,false,'records');
 if(b.hasAttribute('data-track135'))return rc45Navigate(b.dataset.track135,false,'progress');
 const r=DATA.find(x=>x.k===curKey);if(!r)return;
 if(b.hasAttribute('data-files135'))return rc44SetTab('photos');
 if(b.hasAttribute('data-photo135')&&can130)return pickImages(files=>{if(files.length&&curKey===r.k)uploadToProject(r,'site',files,b,false)});
 if(b.hasAttribute('data-kind135')){
  b.parentNode.querySelectorAll('button').forEach(t=>t.setAttribute('aria-pressed',String(b===t)));
  const n=Number(b.dataset.kind135);
  document.getElementById('log135').innerHTML=n&&!flowEntries(r).some(x=>kind135(x)===n)?'<div class="ftEmpty">暂无此类记录</div>':flowTimelineHTML(r,0,n)
 }
},true);
document.addEventListener('click',e=>{
 const filter=e.target.closest('[data-filter130]');
 if(filter){filter130=filter.dataset.filter130;const el130=document.getElementById('due130');if(el130)el130.outerHTML=board130();return}
 const b=e.target.closest('[data-goto130],[data-start130],[data-next130],[data-edit130]');if(!b)return;
 e.preventDefault();e.stopPropagation();
 if(b.hasAttribute('data-goto130')){rc45Navigate(b.dataset.goto130,false,'overview');requestAnimationFrame(()=>document.querySelector('#rc412Equip .flow130')?.scrollIntoView({block:'center'}));return}
 if(!can130)return;
 const r=DATA.find(r=>r.k===curKey);if(!r)return;
 const src=entries130(r).find(x=>x.id===(b.dataset.next130||b.dataset.edit130));
 if(!src&&!b.dataset.start130)return toast('记录已变化，请重新打开');
 form130(r,src,b.dataset.start130,!!b.dataset.edit130)
},true);
function form130(r,src,first,edit){
 if(lgEdit||liteDrawerDraft()||syncBusy||liteByRef(r.k)!==r)return toast('请先完成编辑或等待同步结束');
 const modal=document.createElement('dialog');modal.className='modal130';modal.id='op130';
 const configs=configs130(r),ledger=liteProjectRows(r),all=entries130(r);
 const kind=first||(edit?src.step:next130[src.step]),prior=edit?all.find(x=>x.id===src.prev):src;
 const option=(value,label)=>'<option value="'+esc(value)+'">'+esc(label)+'</option>';
 const field=(id,label,val='',type='text',full=false)=>'<label '+(full?'class="wide130"':'')+'><span>'+label+'</span><input type="'+type+'" name="'+id+'" maxlength="180" value="'+esc(String(val||''))+'"></label>';
 modal.innerHTML='<form><header><b>'+esc(r.proj)+'</b><button type="button" id="close130" aria-label="关闭">×</button></header><div class="grid130">'+
 '<label>环节<select name="step" '+(src?'disabled':'')+'>'+steps130.map(s=>option(s,s)).join('')+'</select></label>'+
 field('date','发生日期',edit?src.date:todayStr(),'date')+
 (!src&&ledger.length?'<label class="wide130">从本项目台账带入<select name="link">'+option('','选择已有往来记录')+ledger.map((d,i)=>option(String(i),[d.date,d.kind,d.name||d.model,d.waybill].filter(Boolean).join(' · '))).join('')+'</select></label>':'')+
 (!src?'<label class="wide130">引用设备配置<select name="cfg">'+option('','手动填写或从台账带入')+configs.map(v=>option(v.id,model130(v))).join('')+'</select></label>':'')+
 field('device','设备名称与型号',src?.name,'text',true)+field('qty','数量',src?.qty,'number')+field('person',who130[kind],edit?src.person:kind==='安装'?r.owner:kind==='出货'?r.meta?.shipper150:'')+
 field('bill','物流及单号',src?.bill)+field('due','下次跟进',edit?src.due:'','date')+
 '<label class="wide130">备注<textarea name="note" rows="2" maxlength="600" placeholder="填写本次现场情况或下一步安排">'+esc(edit?src.note||'':'')+'</textarea></label></div>'+
 '<div class="hint130" role="status"></div><footer><button type="button" id="cancel130">取消</button><button type="submit" id="save130">保存</button></footer></form>';
 document.body.append(modal);
 const form=modal.querySelector('form'),f=form.elements,msg=modal.querySelector('.hint130');
 let dirty=false,link=src?.link||'',busy=false;
 const dismiss=()=>{if(!dirty||confirm('放弃未保存的修改？'))modal.close()};
 modal.oncancel=e=>{e.preventDefault();dismiss()};modal.onclose=()=>modal.remove();
 modal.querySelector('#close130').onclick=modal.querySelector('#cancel130').onclick=dismiss;
 form.oninput=()=>{dirty=true};
 f.qty.min=1;f.qty.max=1000000;f.qty.step=1;f.device.required=true;f.date.required=true;f.date.max=todayStr();
 f.step.value=kind;f.device.maxLength=360;
 function labels(){
  const k=f.step.value;
  f.person.previousElementSibling.textContent=who130[k];
  f.due.parentElement.hidden=['验收','修复'].includes(k);
  msg.classList.remove('red130');msg.textContent=prior?'沿用上一步的设备、数量和运单，可按实际情况调整。':'写入项目进展，不改变项目阶段或库存。'
 }
 let manual135=false;f.person.addEventListener('input',()=>manual135=true);
 f.step.onchange=()=>{if(!manual135)f.person.value=f.step.value==='安装'?r.owner||'':'';labels()};labels();
 if(f.cfg){
  f.cfg.onchange=()=>{
   const v=configs.find(v=>v.id===f.cfg.value);
   if(v){f.device.value=model130(v);f.qty.value=v.data.quantity||''}
  };
  if(configs.length===1){f.cfg.value=configs[0].id;f.cfg.onchange()}
 }
 if(f.link)f.link.onchange=()=>{
  const x=ledger[f.link.value];link=x?.id||'';
  if(!x)return;
  f.cfg.value='';f.device.value=[x.name,x.model].filter(Boolean).join(' · ');f.qty.value=x.qty||'';f.bill.value=x.waybill||'';
  if(x.date&&x.date<=todayStr())f.date.value=x.date;
 };
 form.onsubmit=e=>{
  e.preventDefault();if(busy)return;
  try{
   const live=liteByRef(r.k);
   if(!live||syncBusy||lsStale||lite05Unsaved)throw Error('请等待同步完成，并核对当前项目');
   const current=entries130(live);
   if(src&&!current.some(x=>x.id===src.id&&x.head&&x.ts===src.ts&&x.text===src.text))throw Error('记录已变化，请重新打开');
   const v=configs.find(x=>x.id===f.cfg?.value);
   if(v&&!configs130(live).some(x=>x.id===v.id))throw Error('设备配置已更新，请重新选择');
   if(link&&!src&&!liteProjectRows(live).some(x=>x.id===link))throw Error('台账关联已变化');
   const date=f.date.value,step=f.step.value;
   const rec={id:edit?src.id:rc412Id('evt_'),prev:edit?src.prev||'':src?.id||'',step,configId:v?.configId||src?.configId||'',versionId:v?.id||src?.versionId||'',link,
    name:f.device.value.trim(),qty:f.qty.value,bill:f.bill.value.trim(),person:f.person.value.trim(),due:f.due.parentElement.hidden?'':f.due.value,note:f.note.value.trim()};
   if(!rec.name)throw Error('请填写设备名称');
   if(prior&&date<prior.date)throw Error('发生日期不能早于上一步');
   if(rec.due&&rec.due<date)throw Error('跟进日期不能早于发生日期');
   const text=['【'+step+'】'+title130(rec),rec.bill&&'物流 '+rec.bill,rec.person&&who130[step]+' '+rec.person,rec.due&&'下次跟进 '+rec.due,rec.note].filter(Boolean).join(' · ');
   const sig=logSig(date,text),keys=[...new Set([live.k,...(live.aliasKeys||[])])];
   if(keys.some(k=>(store.logDel?.[k]||[]).includes(sig)))throw Error('此记录已被删除，请补充备注以区分');
   if(keys.some(k=>(store.logs[k]||[]).some(x=>logSig(x.date,x.text)===sig&&x.chain130?.id!==rec.id)))throw Error('当日已有相同记录');
   const k=edit?src.k:live.k,old=store.logs[k],list=(old||[]).slice();
   const entry={date,text,ts:Date.now(),fix:['维修','修复'].includes(step),chain130:rec};
   if(edit){const i=list.findIndex(o=>o.chain130?.id===src.id);if(i<0)throw Error('原记录已不存在');list[i]=entry}else list.push(entry);
   busy=true;store.logs[k]=list;
   if(!saveStore()){if(old)store.logs[k]=old;else delete store.logs[k];busy=false;throw Error('未保存，输入内容已保留')}
   modal.close();modal.remove();const tab=rc43Tab;
   closeDrawer(true);rebuild();render();const item=liteByRef(k);
   if(item)rc45Navigate(item.idx,false,tab);
   toast('已保存到项目进展')
  }catch(err){msg.textContent=err.message;msg.classList.add('red130')}
 };
 modal.showModal()
}

function position126(){
 const panel=document.getElementById('rc43Panel');
 return {key:panel?curKey:null,tab:rc43Tab,query:document.getElementById('q').value,
   filters:{...ui,stages:[...ui.stages]},scroll:liteScrollSnapshot(),
   offset:panel?.getBoundingClientRect().top,ledger:{lgTab,lgQ,lgFilter,lgGroup,lgDone,liteDueOnly,open:[...lgOpen]}};
}
function return126(s){
 if(!s?.filters||!Array.isArray(s.filters.stages))return;
 const f=s.filters;
 if(!Object.hasOwn(VIEW_NAME,f.view))return;
 for(const k of Object.keys(ui))if(typeof f[k]===typeof ui[k]&&['boolean','string'].includes(typeof f[k]))ui[k]=f[k];
 ui.stages=new Set(f.stages.filter(v=>STAGES.includes(v)));ui.noOwner=!!f.noOwner;
 document.getElementById('q').value=s.query||'';
 for(const k of ['brand','type','city','owner','sort']){
  const el=document.getElementById('f'+k[0].toUpperCase()+k.slice(1));
  if(el)el.value=k==='owner'&&ui.noOwner?'__none':ui[k]
 }
 if(s.ledger){
  ({lgQ,lgFilter,lgGroup,lgDone,liteDueOnly}=s.ledger);
  lgTab=lgTabOf(s.ledger.lgTab).k;lgOpen.clear();for(const id of s.ledger.open)lgOpen.add(id)
 }
 render();
 const item=s.key&&DATA.find(r=>r.k===s.key||r.aliasKeys?.includes(s.key));
 if(item&&ui.view==='list')rc45Navigate(item.idx,false,s.tab);
 const place=()=>{
  const panel=document.getElementById('rc43Panel');
  if(panel&&item&&Number.isFinite(s.offset))window.scrollBy(0,panel.getBoundingClientRect().top-s.offset);
  else if(s.scroll)liteScrollRestore(s.scroll)
 };
 requestAnimationFrame(()=>requestAnimationFrame(place));
}
initAll().then(()=>{const b=document.createElement('button');b.className='btn sm';b.textContent='返回查看';b.id='backRead';b.onclick=()=>{if(syncBusy||syncState.pending102||liteDrawerDraft()||lgEdit||liteProgressDrafts.size||lite05Unsaved||lsStale)return toast('请先保存修改或取消编辑');try{sessionStorage.setItem('pm.nav126',JSON.stringify(position126()))}catch{}window.leaveUpdate125()};if(typeof window.leaveUpdate125==='function')document.getElementById('btnSync').after(b);return126(window.resumeProject123);window.addEventListener("pagehide",()=>{try{if(localStorage.getItem("pm.update.v125"))sessionStorage.setItem("pm.nav126",JSON.stringify(position126()))}catch{}})});

/* 顶栏实际高度写入 --topbar-h：粘性表头据此对齐，不靠估算值 */
(function(){
  const bar = document.querySelector('.topbar');
  if(!bar) return;
  const set = () => document.documentElement.style.setProperty(
    '--topbar-h', Math.round(bar.getBoundingClientRect().height) + 'px');
  set();
  if(window.ResizeObserver){ try{ new ResizeObserver(set).observe(bar); }catch(e){} }
  window.addEventListener('resize', set);
  window.addEventListener('load', set);
})();


