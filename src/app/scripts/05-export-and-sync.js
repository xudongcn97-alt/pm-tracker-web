/* ============ 导出 / 备份 ============ */
function csv(){
  const rows = filtered();
  const head = ['编号','安排时间','项目','品牌','城市','产品类型','业务类型','阶段','子状态','自动识别','负责人','计划进场','计划完成','流程备注','最后更新','停滞天数','最新进展','验收单数','设备图数','现场记录数','本地新增','合并条数','维修过','总包联系人','施工地址','设备清单','备品'];
  const q = v => '"' + String(v==null?'':v).replace(/"/g,'""') + '"';
  const lines = [head.map(q).join(',')];
  rows.forEach(r=>{
    lines.push([r.no,r.date,r.proj,r.brand,r.city,r.ptype,r.biz,r.stage,r.sub||'',r.stageAuto,
      r.owner||'', (r.meta||{}).planStart||'', (r.meta||{}).planEnd||'', (r.meta||{}).note||'',
      r.lastDate, r.silent===null?'':r.silent, r.lastText,
      imgList(r,'sign').length, imgList(r,'equip').length, imgList(r,'site').length,
      r.newCount, r.mergedCount, r.repairTag?'是':'', r.sup||'', r.addr||'', r.equip, r.spare].map(q).join(','));
  });
  const blob = new Blob(['\ufeff'+lines.join('\r\n')], {type:'text/csv;charset=utf-8'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = '项目进度跟踪_' + todayStr() + '.csv';
  a.click();
  toast('已导出 ' + rows.length + ' 行');
}
/* 进展明细导出：一行一条，涵盖计划节点、备注、每条进展及其来源与识别依据。
   注意：阶段变更的历史流水没有单独记录，所以「当前阶段」是当下状态，
   「阶段来源 + 识别依据」用来说明它是怎么来的，不能当作时间轴上的变更事件。 */
function flowRowsCSVText(){
  const head = ['编号','项目','品牌','城市','产品类型','业务类型','当前阶段','子状态','阶段来源',
    '识别依据','日期','条目类型','内容','记录来源','录入时间','维修标记','待确认',
    '负责人','计划进场','计划完成','项目备注','置顶','签收单数','设备图数','现场图数'];
  const q = v => '"' + String(v==null?'':v).replace(/"/g,'""') + '"';
  const tsFmt = t => {
    if(!t) return '';
    const d = new Date(Number(t));
    if(isNaN(d.getTime())) return '';
    const p = n => String(n).padStart(2,'0');
    return d.getFullYear() + '-' + p(d.getMonth()+1) + '-' + p(d.getDate()) + ' ' +
      p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  };
  const lines = [head.map(q).join(',')];
  let n = 0;
  filtered().forEach(r=>{
    const meta = r.meta || {};
    const src = r.override ? '人工设定' : (r.stageAuto? '自动识别' : '源表');
    const base = [r.no, r.proj, r.brand, r.city, r.ptype, r.biz, r.stage, r.sub || '', src, r.stageKey || ''];
    const tail = [r.owner || '', meta.planStart || '', meta.planEnd || '', meta.note || '',
      r.pin? '是':'', imgList(r,'sign').length, imgList(r,'equip').length, imgList(r,'site').length];
    const list = flowTimeline(r).filter(x=>x.kind !== 'state');
    if(!list.length){
      /* 一条记录都没有的项目也要留痕，否则「无遗漏」不成立 */
      lines.push(base.concat(['', '', '（无进展记录）', '', '', '', '', '', '']).concat(tail).map(q).join(','));
      n++;
      return;
    }
    list.forEach(x=>{
      const kind = x.kind === 'plan'? '计划' : (x.kind === 'note'? '备注' : '进展');
      const from = x.kind === 'note'? '流程信息' : (x.local? '本机补录' : (x.kind==='plan'? '流程信息' : '源表'));
      let txt = String(x.text || '');
      if(kind === '备注' && txt.indexOf('备注：') === 0) txt = txt.slice(3);
      lines.push(base.concat([x.date || '', kind, txt, from, tsFmt(x.ts),
        x.fix? '是':'', x.pending? '是':'']).concat(tail).map(q).join(','));
      n++;
    });
  });
  return {text: lines.join('\r\n'), rows: n};
}
function flowRowsCSV(){
  const {text, rows} = flowRowsCSVText();
  const blob = new Blob(['\ufeff'+text], {type:'text/csv;charset=utf-8'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = '进展明细_' + todayStr() + '.csv';
  a.click();
  toast('已导出 ' + rows + ' 条进展明细（含计划与备注）');
}
/* ============================================================
   ⑥ 备份 / 恢复（导出单文件、导出备份、导入合并）
   ============================================================ */
function collectImgs(){
  const out = [];
  Object.keys(IMGX||{}).forEach(pk=>{
    ['sign','equip','site'].forEach(kind=>{
      ((IMGX[pk]||{})[kind]||[]).forEach(o=>{
        out.push({pkey:o.pkey, kind:o.kind, name:o.name, orig:o.orig, size:o.size, sig:o.sig, data:o.data, ts:o.ts});
      });
    });
  });
  return out;
}
function setSaveState(ok, txt){
  const el = document.getElementById('saveState');
  if(!el) return;
  const t = new Date();
  const hh = String(t.getHours()).padStart(2,'0') + ':' + String(t.getMinutes()).padStart(2,'0');
  el.textContent = txt || (ok? ('已保存到本机 '+hh) : '未保存：本地存储不可用');
  el.className = 'saveState' + (ok? '' : ' bad');
}
function rc410AssociationAudit(){const aliases=new Map(),counts={projects:DATA.length,duplicateKeys:0,linked:0,candidate:0,ambiguous:0,missing:0,unmatched:0,unlinked:0,duplicateLedgerIds:0};for(const r of DATA){for(const k of new Set([r.k,...(r.aliasKeys||[])].filter(Boolean)))aliases.set(k,(aliases.get(k)||0)+1);}counts.duplicateKeys=[...aliases.values()].filter(n=>n>1).length;const ids=new Set();for(const d of lgMerge('devices')){if(ids.has(String(d.id)))counts.duplicateLedgerIds++;ids.add(String(d.id));const state=liteLink(d).state;if(Object.hasOwn(counts,state))counts[state]++;}return counts;}
function rc410ProjectContext(form){const sel=form.querySelector('#liteProjectSelect'),panel=form.querySelector('#rc410ProjectContext');if(!sel||!panel)return;const p=liteByRef(sel.value);panel.replaceChildren();if(!p){panel.textContent='选择并确认项目后，自动引用项目资料。历史候选不会自动绑定。';return;}const title=document.createElement('b');title.textContent='已关联项目 · 当前技术资料（只读引用）';panel.appendChild(title);const line=document.createElement('div');line.textContent=[...rc412Summary(p),p.ptype,p.equip].filter(Boolean).join(' · ')||'暂无结构化设备资料';line.style.whiteSpace='pre-wrap';panel.appendChild(line);const evidence=document.createElement('div');evidence.textContent='设备清单凭证 '+imgList(p,'equip').length+' 张；无需在出货记录重复录入。';panel.appendChild(evidence);const address=document.createElement('div');address.textContent=p.addr?'项目地址：'+String(p.addr):'项目地址待补充';panel.appendChild(address);const note=document.createElement('div');note.textContent='选择设备配置后，台账保留该配置的版本快照；后续修改技术资料不会改写历史记录。';panel.appendChild(note);}
async function l7StorageAudit(){
 const result={version:APP_VER,time:new Date().toISOString(),environment:location.protocol==='file:'?'本地文件':'网页',checks:{},counts:{},notes:[]};
 const c=result.checks;result.associations=rc410AssociationAudit();result.associations.eventIdConflicts=rc411BuildIndex(lgMerge('devices')).conflicts;result.events=rc410Events.slice();result.ledgerIdAudit=lgLedgerIdAudit();result.counts.ledgerIdCollisions=result.ledgerIdAudit.count;c.noDuplicateProjectKeys=result.associations.duplicateKeys===0;c.noDuplicateLedgerIds=result.associations.duplicateLedgerIds===0;c.noBaseLedgerIdCollisions=result.ledgerIdAudit.count===0;
 try{const raw=localStorage.getItem(LS_KEY);c.diskReadable=raw!==null;const parsed=raw===null?null:l5Validate(JSON.parse(raw));c.diskSchemaValid=!!parsed;c.diskMatchesSession=raw!==null&&l5Eq(parsed,store);c.diskUnchangedSinceRead=raw===lite05DiskRaw;result.counts.diskLocalProjects=parsed?.projects?.length??null;result.counts.diskLocalLogs=parsed?Object.values(parsed.logs||{}).flat().length:null;}catch(e){c.diskReadable=false;result.notes.push('本机数据读取失败');}
 try{const images=await l6FreshImages();c.imageDatabaseReadable=true;result.counts.databaseImages=images.length;const seed=l5ReadSeed();const expected=seed?.images||[];const keys=new Set(images.map(l5ImageKey));result.counts.seedImages=expected.length;result.counts.seedImagesPresent=expected.filter(x=>keys.has(l5ImageKey(x))).length;result.notes.push('原内嵌图片未命中不必然表示丢失：可能已由用户删除或改名。');}catch(e){c.imageDatabaseReadable=false;result.notes.push('图片库读取失败');}
 c.noKnownImageWarning=!l6ImageWarning();c.noUnsavedFlag=!lite05Unsaved;c.noActiveDraft=!l6HasDraft();result.notes.push('只读诊断，不写入业务数据；不是刷新持久化、真实设备、完整恢复或并发测试的通过证明。');
 c.allSeedImagesPresent=c.imageDatabaseReadable===true&&result.counts.seedImagesPresent===result.counts.seedImages;
 c.noHistoryConflicts=result.associations.eventIdConflicts===0;
 c.referenceIntegrity=rc418Refs(store).bad.length===0;
 const labels={allSeedImagesPresent:'内嵌上传影像完整',noHistoryConflicts:'无履历 ID 冲突',referenceIntegrity:'配置引用校验',noDuplicateProjectKeys:'无重复项目关联键',noDuplicateLedgerIds:'无重复台账ID',noBaseLedgerIdCollisions:'新增台账ID未占用原始底稿ID',diskReadable:'本机存储可读',diskSchemaValid:'本机数据结构合法',diskMatchesSession:'磁盘与会话一致',diskUnchangedSinceRead:'磁盘未被其他会话修改',imageDatabaseReadable:'图片库可读',noKnownImageWarning:'无已知图片恢复警告',noUnsavedFlag:'无未保存标记',noActiveDraft:'无活动草稿'};
 const panel=document.getElementById('l7AuditResult');if(panel){panel.replaceChildren();
 c.noPendingDiff=!(store.lite05Conflicts||[]).length;
 labels.noPendingDiff='无待核对的合并差异';
 const header=document.createElement('strong');header.textContent=Object.keys(labels).every(k=>c[k]===true)?'本机检查通过 · 仅限此设备':'存在待核对项 · 暂缓正式切换';panel.appendChild(header);for(const [k,v] of Object.entries(labels)){const line=document.createElement('div');line.textContent=(c[k]===true?'✓ ':c[k]===false?'需核对：':'未验证：')+v;panel.appendChild(line);}const line=document.createElement('div');line.textContent='图片库：'+(result.counts.databaseImages??'未知')+' 张；内嵌图片命中：'+(result.counts.seedImagesPresent??'未知')+'/'+(result.counts.seedImages??'未知');panel.appendChild(line);const assoc=document.createElement('div');assoc.textContent='台账关联：已关联 '+result.associations.linked+' · 待确认 '+result.associations.candidate+' · 重名 '+result.associations.ambiguous+' · 原关联不可见 '+result.associations.missing+' · 未匹配 '+result.associations.unmatched+' · 明确不关联 '+result.associations.unlinked+' · 履历ID冲突 '+result.associations.eventIdConflicts;panel.appendChild(assoc);const note=document.createElement('div');note.textContent=result.notes.join(' ');panel.appendChild(note);const btn=document.createElement('button');btn.className='btn';btn.textContent='导出只读诊断报告';btn.onclick=()=>l5Download('Lite_RC4_只读存储诊断_'+todayStr()+'.json',result);panel.appendChild(btn);}return result;
}
function openBackup(){return openSync();}
function oldBackup106(){
  const bv = document.getElementById('bkVer');
  if(bv) bv.innerHTML = '当前版本 <b>' + APP_VER + '</b> · 构建 <span>' + APP_BUILD + '</span>' +
    ' · 导出的文件请按 <b>项目跟踪_' + APP_VER + '_' + APP_BUILD.replace(/-/g,'') + '_含数据.html</b> 命名';
  if(!lsOK){ toast('本机未保存，仍可导出当前会话备份'); }
  const imgs = collectImgs();
  const mb = (imgs.reduce((a,o)=>a+((o.data||'').length),0)/1048576).toFixed(1);
  const nLog = Object.values(store.logs||{}).reduce((a,b)=>a+b.length,0),nConfig=Object.keys(store.rc412Configs||{}).length;
  document.getElementById('bkInfo').innerHTML =
    '本机现有：<b>'+(store.projects||[]).length+'</b> 个新建项目 · <b>'+nLog+'</b> 条进展 · <b>'+nConfig+'</b> 个设备配置版本 · <b>'+
    imgs.length+'</b> 张上传影像（约 '+mb+' MB）<br>回收站：<b>'+(store.trash||[]).length+
    '</b> 个项目 · 原表已移除影像：<b>'+
    Object.keys(store.hideImgs||{}).reduce((a,k)=>a+(store.hideImgs[k]||[]).length,0)+'</b> 张';
  const bi=document.getElementById('bkInfo');
  const trial=document.createElement('div');trial.style.cssText='padding:8px 10px;background:#edf4fb;color:#234667;border-radius:8px';trial.textContent='RC2 独立本机库 · 请保留原安装文件与最新完整 JSON。首次部署不会自动带入旧平台的本机修改。';bi.prepend(trial);
  const cf=store.lite05Conflicts||[];const p=document.createElement('div');p.style.marginTop='10px';const liveIdAudit=lgLedgerIdAudit();p.innerHTML='<b>数据核对：</b>'+cf.length+' 条待核对差异（含删除指令），本机优先。'+(liveIdAudit.count?'<br><b>台账ID隔离：</b>'+liveIdAudit.count+' 处冲突新增记录已从常规列表隐藏，原始底稿不变。':'')+(l6ImageWarning()?'<br><b>图片恢复：</b>'+esc(l6ImageWarning()):'')+'<br><button class="btn" id="l5Diff">导出差异 JSON</button> <button class="btn" id="l5View">查看差异</button>';bi.appendChild(p);const audit=rc419AssociationAudit(lgMerge('devices'),store.rc412Configs),ac=audit.counts;const ap=document.createElement('div');ap.style.marginTop='10px';ap.textContent='台账关联核对（只读）：已关联 '+ac.linked+'；待确认 '+ac.candidate+'；重名 '+ac.ambiguous+'；关联不可见 '+ac.missing+'；明确不关联 '+ac.unlinked+'；未匹配 '+ac.unmatched+'；重复或无ID '+ac.duplicate+'；底稿ID冲突 '+ac.idCollision+'。设备配置 '+audit.configIds+' 套 / '+audit.versions+' 个版本，其中 '+audit.unresolvedVersions+' 个版本的项目不可见或不唯一。';bi.appendChild(ap);p.querySelector('#l5Diff').onclick=l5ExportConflicts;try{if(Object.keys(l6ImageMarkers()).some(k=>k.startsWith('incomplete-'))){const ack=document.createElement('button');ack.className='btn';ack.textContent='原始图片已人工核对';ack.onclick=async()=>{if(!await uiConfirm('仅在已核对原始完整备份、确认缺失图片已找回时使用。此操作只解除应急备份警告，不证明图片已完整恢复。继续？'))return;try{for(const k of Object.keys(l6ImageMarkers()))if(k.startsWith('incomplete-'))l6ClearImages(k);lite05ImageIssue=l6PendingIssue();openBackup();}catch(e){toast('核对标记未保存');}};p.appendChild(ack);}}catch(e){};p.querySelector('#l5View').onclick=()=>{const box=document.createElement('div');box.style.cssText='max-height:40vh;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;margin-top:8px';const persisted=cf.map(c=>c.path+'\n本机：'+JSON.stringify(c.local)+'\n导入：'+JSON.stringify(c.incoming));const live=liveIdAudit.items.map(x=>'ledger.'+x.tab+'.idCollision.'+x.id+'\n原因：'+x.reason+'\n详情：'+JSON.stringify(x));const all=persisted.concat(live);box.textContent=all.length?all.join('\n\n'):'没有待核对差异';p.querySelector('.l5diffbody')?.remove();box.className='l5diffbody';p.appendChild(box);};
  const auditBtn=document.createElement('button');auditBtn.className='btn';auditBtn.textContent='检查本机存储（只读）';auditBtn.onclick=()=>l7StorageAudit();bi.appendChild(auditBtn);const auditResult=document.createElement('div');auditResult.id='l7AuditResult';auditResult.setAttribute('role','status');auditResult.style.cssText='margin-top:8px;line-height:1.7;overflow-wrap:anywhere';bi.appendChild(auditResult);
  document.getElementById('bkModal').classList.add('on');
}
function closeBackup(){ document.getElementById('bkModal').classList.remove('on'); }
/* 把当前状态固化进单个 HTML，换设备打开即最新 */
async function exportStandalone(){
  if(lite06ExportBusy||lite05ImportBusy||l6HasDraft()){toast('请先结束编辑或恢复操作，再导出');return;}
  if(l6ImageWarning()){toast('图片库尚未完整就绪，暂不导出完整HTML；请先保留原备份');return;}
  lite06ExportBusy=true;
  try{
    const snapshot=JSON.stringify(store), images=await l6FreshImages();if(l6ImageWarning()||JSON.stringify(store)!==snapshot||l6HasDraft()||lite05ImportBusy)throw Error('导出期间数据发生变化，请重试');
    /* 收起所有浮层，避免导出后自动弹出 */
    ['dlgModal','bkModal','trashModal','delModal','newModal','lb'].forEach(id=>{
      const el = document.getElementById(id); if(el) el.classList.remove('on');
    });
    const clone = document.documentElement.cloneNode(true);
    const detail=clone.querySelector('#drawer');if(detail){clone.querySelector('#rc45Parking').appendChild(detail);detail.classList.remove('on','rc44Embedded');detail.querySelector('#dBody').replaceChildren();}clone.querySelector('#rc43Panel')?.remove();clone.querySelectorAll('.rc43Selected').forEach(el=>el.classList.remove('rc43Selected'));
    clone.querySelectorAll('#seedData,#lsBar').forEach(el=>el.remove());
    clone.querySelectorAll('.dz.active').forEach(el=>el.classList.remove('active'));

    const seedStore=JSON.parse(snapshot);const payload = { ts: Date.now(), store:seedStore, images, rc415ConfigManifest:rc415ConfigManifest(seedStore) };
    const seed = document.createElement('script');
    seed.id = 'seedData';
    seed.type = 'application/json';
    seed.textContent = JSON.stringify(payload).replace(/</g, '\\u003c');
    const body = clone.querySelector('body');
    const firstScript = body.querySelector('script');
    body.insertBefore(seed, firstScript);

    const html = '<!DOCTYPE html>\n' + clone.outerHTML;
    const blob = new Blob([html], {type:'text/html;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '项目跟踪_' + APP_VER + '_' + APP_BUILD.replace(/-/g,'') + '_含数据_' + todayStr() + '.html';
    a.style.display = 'none';
    document.body.appendChild(a); a.click();
    setTimeout(()=>{ a.remove(); URL.revokeObjectURL(url); }, 5000);
    closeBackup();
    toast('已导出单文件 ' + (html.length/1048576).toFixed(1) + ' MB');
  }catch(e){
    toast('导出失败：' + e.message);
    console.error(e);
  }finally{lite06ExportBusy=false;}
}
async function doExportBackup(){
  if(lite06ExportBusy||lite05ImportBusy){toast('请等待当前备份或恢复操作结束');return;}
  lite06ExportBusy=true;
  try{
    const storeRaw=JSON.stringify(store),generation=scGeneration;
    let images,issue=l6ImageWarning();try{images=await l6FreshImages();}catch(e){issue=issue||'无法读取完整图片库';images=collectImgs().filter(x=>!virtual122(x.data));}issue=issue||l6ImageWarning();
    if(storeRaw!==JSON.stringify(store)||generation!==scGeneration)throw Error('备份期间业务数据发生变化，请重新导出');
    if(!issue&&localStorage.getItem(LITE05_SEED_PENDING)==='1')issue='内嵌图片恢复尚未完成';
    const backupStore=JSON.parse(storeRaw);
    const payload = {
      app:'pm_track_terminal', version:2, ts:new Date().toISOString(),
      store:backupStore, images, rc415ConfigManifest:rc415ConfigManifest(backupStore),
      ...(issue?{imageRecoveryIncomplete:true,imageRecoveryNote:issue}:{})
    };
    const txt = JSON.stringify(payload);
    const blob = new Blob([txt], {type:'application/json'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'RC2_'+(issue?'进度记录应急备份_图片待核对_':'进度记录备份_') + todayStr() + '.json';
    a.style.display = 'none';
    document.body.appendChild(a);      /* 必须挂到文档上，否则部分浏览器忽略下载 */
    a.click();
    setTimeout(()=>{ a.remove(); URL.revokeObjectURL(url); }, 5000);
    closeBackup();
    const kb = txt.length/1024;
    toast((issue?'已导出应急备份（图片待核对） ':'已导出备份 ') + (kb>=1024? (kb/1024).toFixed(1)+' MB' : Math.max(1,Math.round(kb))+' KB'));
  }catch(e){
    toast('导出失败：' + e.message);
    console.error(e);
  }finally{lite06ExportBusy=false;}
}
async function importBackup(file){
 if(lite05ImportBusy||lite06ExportBusy){toast('正在处理备份');return;}lite05ImportBusy=true;
 let before=null,committed=false;
 try{if(l6HasDraft())throw Error('请先保存或取消当前编辑');l5Preflight();let raw;try{raw=JSON.parse((await file.text()).replace(/^\uFEFF/,''));}catch(e){throw Error('不是有效的 JSON 备份文件');}if(raw.app&&raw.app!=='pm_track_terminal')throw Error('非本系统备份');
   const partial=!!(raw.imageRecoveryIncomplete||raw.incomplete||raw.rc48TextOnly||!Object.hasOwn(raw,'images'));
   const envelope=raw.store?raw:{store:raw};const manifestCheck=rc415VerifyConfigManifest(envelope,'JSON备份');const o=l5Validate(raw.store||raw),images=l5ValidateImages(Object.hasOwn(raw,'images')?raw.images:[]);const source=String(raw.ts||file.name||'备份');
   before=store;const beforeText=JSON.stringify(store);let next;try{store=l5Clone(store);l5MergeStore(o,source);next=store;}finally{store=before;}
   const added=next.projects.length-before.projects.length,addedConfigs=Object.keys(next.rc412Configs||{}).filter(id=>!before.rc412Configs?.[id]).length,delta=(next.lite05Conflicts||[]).length-(before.lite05Conflicts||[]).length;const configManifestNote=manifestCheck.legacy?'旧格式备份未携带配置清单；其中配置版本仍按结构规则校验。':'设备配置版本清单校验通过。';
   const isolated=lgLedgerIdAudit(next.ledger).count;
   const blocked=(next.lite05Conflicts||[]).filter(c=>c.path?.includes?.('.idCollision.')).length-(before.lite05Conflicts||[]).filter(c=>c.path?.includes?.('.idCollision.')).length;
   if(images.length&&!DB)throw Error('图片库不可用，本次未开始合并，请保留原备份');
   if(!await uiConfirm((partial?'注意：图片备份不完整，不能作为完整恢复凭据。':'')+'将备份中的内容补充到本机，保留现有记录。请保留原备份，直到图片恢复完成。新增项目 '+added+' 个，新增设备配置版本 '+addedConfigs+' 条，新增待核对差异 '+delta+' 条，备份图片 '+images.length+' 张。'+configManifestNote+rc419ConfigImportNote(o,before)+'本次新增 ID 冲突差异 '+blocked+' 条，合并后隔离 '+isolated+' 处本机台账冲突。内容冲突时保留本机版本，不执行备份中的删除操作。',{title:'恢复备份',okText:'确认恢复'}))return;
   l5Preflight();if(store!==before||JSON.stringify(store)!==beforeText||l6HasDraft())throw Error('确认期间本机数据或编辑状态已变化，请重新导入');const batch=images.length?l6ImageBatch(images):'';if(batch)l6MarkImages(batch,source,images.length);if(partial)l6MarkImages('incomplete-'+source,source,0);store=next;
   if(!saveStore()){store=before;throw Error('项目数据保存失败，合并未提交');}committed=true;
   try{const r=await l5ImportImages(images);if(images.length){await verifyRCImages(images);await reloadImgs();lite06ImageReady=true;l6ClearImages(batch);}lite05ImageIssue=l6PendingIssue()||(!DB?'图片库不可用':'');setSaveState(lsOK,l6ImageWarning()?'图片待恢复 · 请查备份':undefined);rebuild();render();closeBackup();toast('合并完成：图片新增 '+r.added+' 张，重复 '+r.skipped+' 张，待核对 '+(store.lite05Conflicts||[]).length+' 条'+(l6ImageWarning()?'；仍有图片待核对':''));}
   catch(e){lite05ImageIssue='业务数据已保存，但图片未确认全部恢复：'+e.message+'。请保留原备份并重试。';setSaveState(lsOK,'图片待恢复 · 请查备份');rebuild();render();openBackup();toast(lite05ImageIssue);}
 }catch(e){toast('恢复未完成：'+e.message);console.warn('备份恢复保护',e.message);}finally{lite05ImportBusy=false;}
}

/* ============================================================
   ⑦ 云同步（传输层可切换：网盘目录 dir / 云端账号 cloud）
   ============================================================ */
/* 为什么不调网盘 API：坚果云 WebDAV、百度网盘开放平台、WPS 云盘都没有可在浏览器里安全使用的
   接口——跨域拿不到响应，access_token 也不能放在 HTML 里。所以这里改走另一条路：直接读写
   「网盘客户端的本地同步文件夹」里的两个文件，上传下载交给网盘客户端。
   桌面 Chrome / Edge 授权一次目录，之后每次改动自动写入；另一台设备打开同一个目录即可同步。
   没有任何服务器，也不依赖网络授权。 */
const CLOUD_CFG = {
  endpoint: '',
  publishableKey: '',
  oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth'
};
/* SDK 优先用同源副本（assets/ 里那份，71KB），拿不到再退 CDN——
   国内直连 jsdelivr 不稳，这一层是给发布域用的保险 */
const CLOUD_SDK_LOCAL = '/assets/wb-cloud-sdk.js';
const CLOUD_SDK_CDN = 'https://cdn.jsdelivr.net/npm/@tencent-ai/workbuddy-cloud-sdk@dev/lib/index.global.js';
var CLOUD = {client:null, session:null, user:null, err:'', busy:false, otp:null, otpAt:0, who:''};
/* 免登录模式：登录走不通时的应急通道。开启后请求以 anon 角色发出，
   数据库侧只放行你这一个账号的数据行。任何拿到链接的人都能读写，所以默认关闭。 */
var CLOUD_NOLOGIN = false;   /* 已按需求去掉登录：直接用共享身份读写服务器 */
var noLoginTried = false;
var curDrawerIdx = '';   /* 当前打开的项目，供时间线里的删除按钮定位 */

function cloudSdk(){
  return (window.WorkBuddyCloud && window.WorkBuddyCloud.createWorkBuddyCloud)? window.WorkBuddyCloud : null;
}
function cloudLoadSdk(){
  if(cloudSdk()) return Promise.resolve(cloudSdk());
  if(window.__cloudSdkP) return window.__cloudSdkP;
  const load = src => new Promise((res, rej)=>{
    const s = document.createElement('script');
    s.src = src; s.async = true;
    s.onload = ()=>{ cloudSdk()? res(cloudSdk()) : rej(new Error('已下载但未就绪')); };
    s.onerror = ()=>rej(new Error('加载失败：' + src));
    document.head.appendChild(s);
  });
  window.__cloudSdkP = load(CLOUD_SDK_LOCAL)

    .catch(()=>{ window.__cloudSdkP = null; throw new Error('云端组件加载失败，请检查网络后重试'); });
  return window.__cloudSdkP;
}
/* 云端要求 https 发布域，同时放行 GitHub Pages 与 WorkBuddy 双域（网络容灾同包同步） */
function cloudHostOK(){return location.origin==='https://xudongcn97-alt.github.io'||location.origin==='https://pm-tracker-09297.app.workbuddy.host';}
function cloudUsable(){ return location.protocol==='https:' && cloudHostOK(); }
async function cloudInit(){return window.pmOffice;
  if(!cloudUsable())throw Error('仅允许原 WorkBuddy 发布域连接');
  if(CLOUD.client) return CLOUD.client;
  const sdk = await cloudLoadSdk();
  CLOUD.client = sdk.createWorkBuddyCloud({
    endpoint: CLOUD_CFG.endpoint,
    oauthRelayBaseUrl: CLOUD_CFG.oauthRelayBaseUrl,
    publishableKey: CLOUD_CFG.publishableKey
  });
  return CLOUD.client;
}
function cloudWho(s){
  const u = (s && s.user) || {};
  return u.name || u.email || u.phone || '';
}
async function cloudSession(){return true;
  if(!cloudUsable()){ CLOUD.err = '当前不是从发布的网址打开的，云端账号用不了'; return null; }
  try{
    const c = await cloudInit();
    const r = await c.auth.getSession();
    if(r && r.error){ CLOUD.err = r.error.message || '登录状态读取失败'; CLOUD.session = null; return null; }
    CLOUD.session = (r && r.data) || null;
    if(!CLOUD.session && CLOUD_NOLOGIN){
      CLOUD.session = {user:{id:'nologin', name:'免登录', isAnonymous:true}, _noLogin:true};
      CLOUD.who = '免登录模式';
    } else {
      CLOUD.user = CLOUD.session? (CLOUD.session.user || null) : null;
      CLOUD.who = cloudWho(CLOUD.session);
    }
    CLOUD.err = '';
    return CLOUD.session;
  }catch(e){
    CLOUD.err = (e && e.message) || '云端连接失败';
    return null;
  }
}

/* RC4.7 — original WorkBuddy transport, explicit first connection, checked revisions. */
const SYNC_KEY=LS_KEY+'__officeD1';
const SYNC_FILE='pm_data.json', SYNC_IMGS='pm_images.json';
let syncState={auto:false,consent:false,base:null,local:null},syncBusy=false,syncTimer=0,syncBarClosed=false,scRemote=null,scErr='',scStatus='尚未连接',scGeneration=0,scConnected=false;
try{const o=JSON.parse(localStorage.getItem(SYNC_KEY)||'null');if(o&&typeof o==='object')syncState={...syncState,...o};}catch(e){}
function scSave(){if(scMode==='cloud'&&lsStale){paintSyncDot();return}remember105();if(scMode==='dir')syncState.auto=false;try{localStorage.setItem(scMode==='dir'?dirKey:SYNC_KEY,JSON.stringify(syncState));}catch(e){syncState.auto=false;scErr='同步设置未能保存，自动同步已暂停';}paintSyncDot();}
function scGuard(){if(!scTransportOK()||!scConnected)throw Error('请先连接当前同步通道');scLocalGuard();}
function scLocalGuard(){if(lite05ImportBusy||lite06ExportBusy||lite05Unsaved||l6HasDraft()||rc45FormActive()||String(document.getElementById('nText')?.value||'').trim())throw Error('请先保存或取消当前编辑，并结束备份操作');l5Preflight();if(l6ImageWarning())throw Error(l6ImageWarning());}
function scCanon(v){if(Array.isArray(v))return v.map(scCanon);if(v&&typeof v==='object'){const o=Object.create(null);for(const k of Object.keys(v).sort())o[k]=scCanon(v[k]);return o;}return v;}
async function scHash(v){const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(scCanon(v))));return Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');}
async function scImageHashes(imgs){return Promise.all(imgs.map(imageHash122));}
async function scLocal(){scGuard();const raw=JSON.stringify(store),g=scGeneration,images=await l6FreshImages(true);const data=JSON.parse(raw),ih=(await scImageHashes(images)).sort();const signature=await scHash([data,ih]);scGuard();if(raw!==JSON.stringify(store)||g!==scGeneration)throw Error('读取期间本机数据变化，请重试');return {data,raw,images,ih,signature,g};}
function scStill(s){scGuard();if(s.raw!==JSON.stringify(store)||s.g!==scGeneration)throw Error('确认期间本机数据或图片变化，请重试');}
async function scReadRowCloud(name){const officeRow=await window.pmOffice.api.read(name);return officeRow?{payload:officeRow.payload,rowts:officeRow.ts}:null;const c=await cloudInit(),r=await c.database.from('pm_files').select('payload,ts').eq('name',name).maybeSingle();if(r.error)throw Error(r.error.message||'云端读取失败');if(!r.data)return null;if(!r.data.payload||r.data.ts==null)throw Error('云端记录格式异常');return {payload:r.data.payload,rowts:r.data.ts};}
async function scInsertCloud(name,payload,ts){return window.pmOffice.api.insert(name,payload,ts);const c=await cloudInit(),r=await c.database.from('pm_files').insert({name,payload,ts});if(r.error)throw Error(r.error.message||'云端新增失败');}
async function scCASCloud(expected,payload){return window.pmOffice.api.commit(payload,expected?.rowts??expected??null);const c=await cloudInit(),ts=payload.ts;if(!expected){await scInsert(SYNC_FILE,payload,ts);return;}const r=await c.database.from('pm_files').update({payload,ts}).eq('name',SYNC_FILE).eq('ts',expected.rowts).select('name');if(r.error)throw Error(r.error.message||'云端写入失败');if(!Array.isArray(r.data)||r.data.length!==1)throw Error('云端版本已变化，已停止覆盖');}
async function scRemoteRead(){const row=await scReadRow(SYNC_FILE);if(!row)return {row:null,token:'EMPTY',data:null};const p=row.payload;if(p.app!=='pm_track_terminal'||p.kind!=='data'||!p.store)throw Error('云端不是兼容的项目跟踪备份');rc415VerifyConfigManifest(p,'个人云端');return {row,token:await scHash([row.rowts,p]),data:p};}
async function scPart(name){
 let reason,missing=false;
 for(let i=0;i<3;i++){
  if(i)await new Promise(resolve=>setTimeout(resolve,400*i));
  try{missing=false;const row=await scReadRow(name);
   if(!row){reason='未读到图片分片';missing=true;continue;}
   if(Array.isArray(row.payload?.images))return row;
   reason='图片分片格式异常';continue;
  }catch(e){
   if(!transient103(e)||/同步请求失败 429/.test(e.message)||navigator.onLine===false||i===2)throw e;
   reason='分片读取请求失败';
  }
 }
 const err=Error(reason+'：'+name+(missing?'':'（已尝试3次）')+'。请导出抢救包，暂停同步。');
 err.missing=missing;
 throw err;
}
async function scRescue(scan=false){
 const r=await scRemoteRead(),p=r.data;
 if(!p||r.token!==scRemote?.token||scMode!=='cloud')throw Error('请先读取最新云端版本');
 const parts=[],failed=[],seen=new Set();
 const list=Array.isArray(p.imgManifest)&&p.imgManifest.length?p.imgManifest:(p.counts?.images===0?[]:[{f:SYNC_IMGS}]);
 for(const m of list){
 const name=m?.f;
 try{
 if(typeof name!=='string'||!/^pm_(?:img_[A-Za-z0-9_-]+|images)\.json$/.test(name)||seen.has(name))throw Error('目录异常');
 seen.add(name);
 const row=await scPart(name),images=l5ValidateImages(row.payload.images);
 if(Number.isInteger(m.n)&&m.n!==images.length)throw Error('数量不符');
 parts.push({name,images});
 }catch(e){failed.push({name,reason:e.message});}
 }
 if((await scRemoteRead()).token!==r.token)throw Error('云端版本已变化，请重新读取后导出');
 if(scan===true)return {parts,failed};
 const count=parts.reduce((n,v)=>n+v.images.length,0);
 l5Download('云端抢救包_不可直接恢复_'+todayStr()+'.json',{kind:'rc413-rescue',incomplete:true,imageRecoveryIncomplete:true,source:p,parts,failed,count});
 scStatus='已请求下载抢救包 · 读取 '+count+' 张图，异常 '+failed.length+' 项。仅供排查，不能直接恢复或推送。';
 scErr=failed.map(x=>x.reason+' '+String(x.name)).join('；');
}
// Save a reference only. Never restore automatically or change the active sync baseline.
function lastBackup150(){
 try{
  const ref=JSON.parse(localStorage.getItem(SYNC_KEY+'.verifiedBackup'));
  if(/^pm_backup_[a-z0-9]+_[a-f0-9]{32}\.json$/.test(ref?.name)&&/^[a-f0-9]{64}$/.test(ref.digest)&&Number.isSafeInteger(ref.at))return ref
 }catch{}
 return null
}
async function exportPrior150(ref){
 if(syncBusy||davBusy||lite06ExportBusy||lite05ImportBusy||scMode!=='cloud'||!ref)return;
 syncBusy=true;
 const proof=proof102;
 try{
  progress105('读取上次推送前的备份');renderSync();
  const row=await scReadRowCloud(ref.name),p=row?.payload;
  if(!p||await scHash(p)!==ref.digest||p.app!=='pm_track_terminal'||p.kind!=='data')throw Error('未找到匹配的备份，已停止下载');
  rc415VerifyConfigManifest(p,'云端备份');
  if(!p.rc47ImageHash||!Number.isSafeInteger(p.counts?.images))throw Error('此备份无法校验图片完整性');
  const images=await scRemoteImages({data:p});
  await scBackup(p.store,images,'推送前备份_'+ref.at);
 }catch(e){toast('备份下载失败：'+e.message)}
 finally{
  proof102=proof;phase105=null;syncBusy=false;mini106();paintSyncDot();renderSync()
 }
}
async function sc101Backup(data,ts){
 const name='pm_backup_'+scId()+'.json';
 const digest=await scHash(data);
 await scInsert(name,data,ts);
 const saved=await scReadRow(name);
 if(!saved||await scHash(saved.payload)!==digest)throw Error('云端备份回读不一致，已停止更新主记录。请保留原设备并核对备份。');
 return {name,digest,at:Date.now()};
}
// Cache metadata only. A new browser session must validate the bytes again.
let proof102=null;
function stamp102(p){
 return JSON.stringify(scCanon([p.imgManifest,p.counts?.images,p.rc47ImageHash]));
}
async function metaBatches145(names,fetcher,batchSize=60,concurrency=4){
 if(!names.length)return [];
 const groups=[];
 for(let i=0;i<names.length;i+=batchSize)groups.push(names.slice(i,i+batchSize));
 const out=new Array(groups.length);
 let next=0;
 const worker=async()=>{
  while(next<groups.length){
   const idx=next++;
   out[idx]=await fetcher(groups[idx]);
  }
 };
 await Promise.all(Array.from({length:Math.min(concurrency,groups.length)},worker));
 return out.flat();
}
function isContentAddressedManifest145(p){
 const m=p?.imgManifest;
 return scMode==='cloud'&&Array.isArray(m)&&!!p.rc47ImageHash&&
   m.length===p.counts?.images&&
   m.every(x=>x?.n===1&&/^pm_img_v102_[a-f0-9]{64}(_[0-9]+)?\.json$/.test(x.f))&&
   new Set(m.map(x=>x.f)).size===m.length;
}
async function reuse102(remote,local){
 const p=remote.data,v=proof102;
 if(scMode!=='cloud'||!v||!p||v.stamp!==stamp102(p)||Date.now()<v.at||Date.now()-v.at>600000||
    p.counts.images!==local.images.length||p.rc47ImageHash!==await scHash(local.ih))return false;
 if(v.token&&remote.token&&v.token===remote.token&&Date.now()-v.at<45000)return v===proof102;
 const c=await cloudInit();
 const groups=[];
 for(let i=0;i<v.rows.length;i+=60)groups.push(v.rows.slice(i,i+60));
 let failed=false;
 let next=0;
 const worker=async()=>{
  while(next<groups.length&&!failed){
   const group=groups[next++],q=c.database.from('pm_files').select('name,ts');
   if(typeof q.in!=='function'){failed=true;return;}
   const result=await q.in('name',group.map(x=>x.name));
   if(result.error||!Array.isArray(result.data)||result.data.length!==group.length||
     group.some(x=>!result.data.some(y=>y.name===x.name&&y.ts===x.ts))){
    failed=true;return;
   }
  }
 };
 await Promise.all(Array.from({length:Math.min(4,groups.length)},worker));
 if(failed){proof102=null;return false;}
 v.at=Date.now();if(remote.token)v.token=remote.token;
 return v===proof102;
}
async function verifyRemotePartsFast145(remote,local){
 const p=remote?.data;
 if(!isContentAddressedManifest145(p))return null;
 const m=p.imgManifest;
 const remoteHashes=m.map(x=>x.f.slice(12,76));
 if(await scHash(remoteHashes.slice().sort())!==p.rc47ImageHash)return null;
 // Check whether every missing remote image was explicitly deleted in this session (removed136)
 const localPool=new Map();
 local.ih.forEach(h=>localPool.set(h,(localPool.get(h)||0)+1));
 const missingHashes=[];
 for(const h of remoteHashes){
  const n=localPool.get(h)||0;
  if(n>0)localPool.set(h,n-1);
  else missingHashes.push(h);
 }
 if(missingHashes.length){
  if(remote.token!==syncState.base)return null;
  const allowed=new Map(removed136);
  const allExplicit=missingHashes.every(h=>{
   const k=JSON.stringify([remote.token,h]),n=allowed.get(k)||0;
   allowed.set(k,n-1);
   return n>0;
  });
  if(!allExplicit)return null;
 }
 // Reuse recent proof102 stamps for the exact same remote token, else verify via concurrent meta batches
 let stampMap=null;
 const v=proof102;
 if(v&&v.stamp===stamp102(p)&&v.token&&v.token===remote.token&&Date.now()>=v.at&&Date.now()-v.at<45000&&Array.isArray(v.rows)&&v.rows.length===m.length){
  stampMap=new Map(v.rows.map(x=>[x.name,x.ts]));
 }else{
  progress105('核对图片目录');
  const rows=await metaBatches145(m.map(x=>x.f),names=>window.pmOffice.api.meta(names));
  stampMap=new Map();
  const stamps=[];
  for(const row of rows){
   if(row?.count===1&&Number.isSafeInteger(row.ts))stampMap.set(row.name,row.ts);
  }
  for(const item of m){
   const ts=stampMap.get(item.f);
   if(!Number.isSafeInteger(ts))throw Error('云端图片目录不完整，已暂停同步，请核对备份');
   stamps.push({name:item.f,ts});
  }
  proof102={at:Date.now(),token:remote.token||null,stamp:stamp102(p),rows:stamps};
 }
 return {parts:m.map(x=>({...x})),stampMap};
}
var wake104=false;
function status104(){
 if(syncState.auto&&syncState.aligned&&scMode==='cloud'){
  if(navigator.onLine===false)return syncState.pending102?'离线，已保存到本机，联网后推送':'离线，联网后核对云端';
  if(wake104&&!scErr)return syncState.pending102?'已保存到本机，等待推送':'等待核对云端';
 }
 return syncBusy?'正在同步…':scErr?scStatus:pending102();
}
function resume104(){
 if(document.hidden||!syncState.auto||!syncState.aligned||scMode!=='cloud')return;
 wake104=true;quickNext=0;paintSyncDot();renderSync();
 if(navigator.onLine!==false&&!syncBusy)scPoll(true);
}
function pending102(){
 return syncState.pending102&&syncState.auto?'已保存到本机，等待推送':scStatus;
}
function synced102(){removed136.clear();review136=null;review105=null;conflict103=false;
 syncState.pending102=false;delete syncState.partial150;partialSeen150=-1;
 syncState.last102=Date.now();
}
// Immutable, content-addressed parts only. Keep backup and repair on full reads.
async function deltaImages(remote,local,parts=null){
 const p=remote.data, m=p?.imgManifest;
 if(!isContentAddressedManifest145(p))return scRemoteImages(remote,parts);
 const byHash=new Map(), stamps=[], all=[], fetched=[];
 const hashes=await scImageHashes(local.images);
 hashes.forEach((h,i)=>{if(!byHash.has(h))byHash.set(h,[]);byHash.get(h).push(local.images[i])});
 progress105('核对图片目录');
 const metaRows=await metaBatches145(m.map(x=>x.f),names=>window.pmOffice.api.meta(names));
 const map=new Map(metaRows.map(r=>[r.name,r]));
 for(const item of m){
  const name=item.f,r=map.get(name);
  if(r?.count!==1||!Number.isSafeInteger(r.ts))throw Error('云端图片目录不完整，已暂停同步，请核对备份');
  stamps.push({name,ts:r.ts});
  const h=name.slice(12,76), image=byHash.get(h)?.pop();
  if(!image)fetched.push({name,h,index:all.length,ts:r.ts});
  all.push(image);
 }
 // Keep manifest order even when the second response arrives first.
 for(let i=0;i<fetched.length;i+=2){
  if(navigator.onLine===false)throw Error('网络断开，等待恢复');
  const batch=await Promise.allSettled(fetched.slice(i,i+2).map(async f=>{
  progress105('下载新增图片',i,fetched.length);
  const row=await scPart(f.name),imgs=l5ValidateImages(row.payload.images);
  if(row.rowts!==f.ts||imgs.length!==1||await scHash(l5ImageKey(imgs[0]))!==f.h)throw Error('图片内容不匹配，已暂停同步');
  all[f.index]=imgs[0]
  }));
  const failed=batch.find(x=>x.status==='rejected');
  if(failed)throw failed.reason;
 }
 if(await scHash((await scImageHashes(all)).sort())!==p.rc47ImageHash)throw Error('图片总校验失败，已暂停同步');
 if(parts)parts.push(...m.map(x=>({...x})));
 proof102={at:Date.now(),token:remote.token||null,stamp:stamp102(p),rows:stamps};
 return all
}
async function scRemoteImages(remote,verifiedParts=null){
 const stamps=[];if(scMode==='cloud')proof102=null;
 const p=remote.data;if(!p)return [];let all=[];const manifest=p.imgManifest;if(Array.isArray(manifest)&&manifest.length){const names=new Set(),missing=[];for(const m of manifest){if(!m||typeof m.f!=='string'||!/^pm_(?:img_[A-Za-z0-9_-]+|images)\.json$/.test(m.f)||names.has(m.f))throw Error('云端图片目录异常');names.add(m.f);progress105('读取云端图片',all.length,Number.isInteger(p.counts?.images)&&p.counts.images>all.length?p.counts.images:0);let row;try{row=await scPart(m.f);}catch(e){if(e&&e.missing){missing.push(m.f);continue;}throw e;}const part=l5ValidateImages(row.payload.images);if(Number.isInteger(m.n)&&m.n!==part.length)throw Error('云端图片分片数量不符');stamps.push({name:m.f,ts:row.rowts});all.push(...part);if(Array.isArray(verifiedParts))verifiedParts.push({...m,n:part.length});}
 if(missing.length&&p.counts?.images===all.length&&!p.rc47ImageHash){
 const error=Error('图片目录缺片且没有完整校验值，已暂停同步。请在更多操作中导出抢救包。');
 error.noImageProof=true;throw error;
 }
 if(missing.length&&(!Number.isInteger(p.counts?.images)||p.counts.images!==all.length))throw Error('缺少云端图片分片：'+missing[0]);}else if(!Array.isArray(manifest)||Number(p.counts?.images||0)>0){const row=await scReadRow(SYNC_IMGS);if(row)all=l5ValidateImages(row.payload.images);else if(Number(p.counts?.images||0)>0)throw Error('缺少云端图片文件');}if(Number.isInteger(p.counts?.images)&&p.counts.images!==all.length)throw Error('云端图片总数不符，停止同步');progress105('校验图片完整性');if(p.rc47ImageHash&&p.rc47ImageHash!==await scHash((await scImageHashes(all)).sort()))throw Error('云端图片校验失败');
 if(scMode==='cloud'&&p.rc47ImageHash&&p.counts?.images===all.length&&Array.isArray(manifest)&&
   stamps.length===manifest.length&&(stamps.length||!all.length)&&stamps.every(x=>x.ts!=null)){
  proof102={at:Date.now(),token:remote.token||null,stamp:stamp102(p),rows:stamps};
 }
 return all;}
function scId(){return Date.now().toString(36)+'_'+Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');}
// Retry only immutable image parts. Every retry reads first, including after a lost insert reply.
function transient103(e){return /同步请求失败 (408|429|500|502|503|504)\b|服务暂不可用|Load failed|failed to fetch|network|timeout|分片读取请求失败|网络/i.test(e?.message||String(e))}
async function part103(name,image,rev,ts,i,total){
 for(let attempt=0;;attempt++){
  try{
   const found=await scReadRow(name);
   if(found)return found;
   await scInsert(name,{app:'pm_track_terminal',kind:'images',v:1,rev,ts,count:1,images:[image]},ts);
   const saved=await scReadRow(name);
   return saved||await scPart(name);
  }catch(e){
   if(!transient103(e)||/同步请求失败 429/.test(e.message))throw e;
   if(attempt>=3||navigator.onLine===false)throw Error('网络中断，已核验 '+i+' / '+total+' 张，重试时将核对已上传图片');
   progress105('网络波动，正在重试',i,total);scStatus='网络波动，正在重试第 '+(i+1)+' / '+total+' 张';
   renderSync();
   await new Promise(resolve=>setTimeout(resolve,500*2**attempt));
  }
 }
}
async function scWriteImages(local,remote,rev,ts,prior){
 const ih=await scHash(local.ih),manifest=[],used=new Set(),pool=new Map(),verifiedStamps=[];
 let allVerified=scMode==='cloud';
 const hashes=await scImageHashes(local.images);
 hashes.forEach((h,i)=>{if(!pool.has(h))pool.set(h,[]);pool.get(h).push(i)});
 const stampLookup=prior?.stampMap||(proof102?.rows?new Map(proof102.rows.map(x=>[x.name,x.ts])):null);
 if(remote.data){
  if(prior?.fastParts&&Array.isArray(prior.parts)){
   for(const part of prior.parts){
    const h=part.f.slice(12,76);
    if(!pool.get(h)?.length)continue;
    used.add(pool.get(h).pop());
    manifest.push(part);
    const pts=stampLookup?.get(part.f);
    if(Number.isSafeInteger(pts))verifiedStamps.push({name:part.f,ts:pts});
    else allVerified=false;
   }
  }else{
   const parts=prior?.parts||[],images=prior?.images||await scRemoteImages(remote,parts);
   const keys=await scImageHashes(images);
   let offset=0;
   for(const part of parts){
    const need=new Map();
    for(const h of keys.slice(offset,offset+part.n))need.set(h,(need.get(h)||0)+1);
    offset+=part.n;
    if(!part.n||![...need].every(([h,n])=>pool.get(h)?.length>=n))continue;
    for(const [h,n] of need)for(let j=0;j<n;j++)used.add(pool.get(h).pop());
    manifest.push(part);
    const pts=stampLookup?.get(part.f);
    if(part.n===1&&/^pm_img_v102_[a-f0-9]{64}(_[0-9]+)?\.json$/.test(part.f)&&Number.isSafeInteger(pts))verifiedStamps.push({name:part.f,ts:pts});
    else allVerified=false;
   }
  }
 }
 const queue=local.images.filter((_,i)=>!used.has(i));
 // Reserve names in input order. Drain both requests before releasing the sync lock.
 const reserved=new Set(manifest.map(m=>m.f));
 for(let i=0;i<queue.length;i+=2){
  const pair=[];
  for(const raw of queue.slice(i,i+2)){
   const image=(await materialize122([raw]))[0],key=await scHash(l5ImageKey(image));
   let name='pm_img_v102_'+key+'.json';
   for(let copy=2;reserved.has(name);copy++)name='pm_img_v102_'+key+'_'+copy+'.json';
   reserved.add(name);pair.push({image,key,name})
  }
  progress105('上传并检查图片',i,queue.length);
  scStatus='复用 '+used.size+' 张 · 已核验 '+i+' / '+queue.length;renderSync();
  const results=await Promise.allSettled(pair.map(async({image,key,name})=>{
   const actual=await part103(name,image,rev,ts,i,queue.length);
   const check=l5ValidateImages(actual.payload.images);
   if(check.length!==1||await scHash(l5ImageKey(check[0]))!==key)throw Error('图片回读不一致，保留原版本');
   return {name,ts:actual.rowts}
  }));
  for(const result of results){
   if(result.status==='rejected')throw result.reason;
   manifest.push({f:result.value.name,n:1});
   if(Number.isSafeInteger(result.value.ts))verifiedStamps.push(result.value);
   else allVerified=false
  }
 }
 const verified=allVerified&&verifiedStamps.length===manifest.length&&manifest.length===local.images.length;
 progress105('核对图片目录');return {manifest,ih,verified,stamps:verified?verifiedStamps:null};
}
async function scBackup(data,images,label){images=await materialize122(images);l5Download('项目跟踪_'+label+'_'+todayStr()+'.json',{app:'pm_track_terminal',version:2,ts:new Date().toISOString(),store:data,images,rc415ConfigManifest:rc415ConfigManifest(data)});}
async function scApply(remote,local,mode,automatic=false){if(!remote.data)throw Error('云端暂无记录');const reuse=automatic&&await reuse102(remote,local),images=reuse?local.images:await deltaImages(remote,local),rh=reuse?local.ih:(await scImageHashes(images)).sort();scStill(local);if((await scRemoteRead()).token!==remote.token)throw Error('云端在读取期间变化，请重新核对');let next;if(mode==='merge'){const old=store;try{store=l5Clone(store);l5MergeStore(remote.data.store,'云端 '+remote.data.rev);next=store;}finally{store=old;}}else{next=Object.assign(STORE_BASE(),l5Clone(remote.data.store));for(const [id,v] of Object.entries(local.data.rc412Configs||{}))if(!rc412Equal(v,next.rc412Configs?.[id]))throw Error('云端缺少本机设备配置历史，请改用合并');rc418Guard(local.data,next);rc414Protect(local.data,next);const existing=new Set(rh);if(automatic&&!reuse)await guard136(remote,local,images,true);}
 const addedConfigs=Object.keys(next.rc412Configs||{}).filter(id=>!local.data.rc412Configs?.[id]).length;if(!automatic){const msg=mode==='merge'?'合并云端进展、台账及设备配置历史；冲突字段保留本机并记录差异。新增项目 '+(next.projects.length-local.data.projects.length)+' 个，新增设备配置版本 '+addedConfigs+' 条，新增待核对差异 '+((next.lite05Conflicts||[]).length-(local.data.lite05Conflicts||[]).length)+' 条，云端图片 '+images.length+' 张。将发起本机完整备份下载。':'使用云端业务记录作为本机版本；设备配置历史 '+addedConfigs+' 条将从云端保留，云端没有的本机图片会随备份下载后从本机移除。将发起本机完整备份下载。';if(!await uiConfirm(msg,{title:mode==='merge'?'合并云端':'以云端为准',okText:'确认'}))return false;scStill(local);if((await scRemoteRead()).token!==remote.token)throw Error('确认期间云端变化，请重新核对');await scBackup(local.data,local.images,'同步前本机备份');}
 scStill(local);if(!reuse){await l5ImportImages(images);await reloadImgs()}scStill(local);if((await scRemoteRead()).token!==remote.token)throw Error('云端已变化，已保留本机业务记录；已下载的图片不会删除');scStill(local);const old=store;store=next;syncMute47=true;try{if(!saveStore()){store=old;throw Error('本机保存失败，原业务记录未替换；已下载的图片保留');}if(!automatic&&mode!=='merge'){try{const keep=new Set(rh),all=await idbAll();let removed=0;for(const row of all){if(keep.has(await imageHash122(row)))continue;await idbDel(row.id);removed++;}if(removed){await reloadImgs();toast('已按云端移除本机多出的 '+removed+' 张图片（已随备份下载）');}}catch(e){console.warn('按云端移除多余图片失败',e);}}lite06ImageReady=true;lite05ImageIssue=l6PendingIssue();rebuild();render();}finally{syncMute47=false;}
 const after=await scLocal();
 const confirmed=await scHash([Object.assign(STORE_BASE(),l5Clone(remote.data.store)),rh]);
 scStill(after);
 syncState.base=remote.token;syncState.local=after.signature;syncState.aligned=confirmed===after.signature;syncState.auto=automatic&&syncState.aligned&&syncState.auto;scRemote=remote;scStatus=syncState.aligned?'已与云端对齐':'已合并，本机与云端仍有差异（需人工确认推送）';scSave();return true;}
let syncMute47=false;
function rc418Refs(data){
 const refs=new Map(),bad=[],versions=data.rc412Configs||{};
 for(const [tab,b] of Object.entries(data.ledger||{})){
  for(const [part,rows] of [['add',(b.add||[]).map(r=>[r.id,r])],['patch',Object.entries(b.patch||{})]]){
   for(const [id,row] of rows){
    const items=row.rc412Items?JSON.parse(row.rc412Items):[];
    const list=[];
    for(const item of items){
     if(!item.rc412Ref)continue;
     const ref=rc414RefValidate(item.rc412Ref),v=versions[ref.versionId];
     if(!v||v.projectKey!==ref.projectKey||v.configId!==ref.configId||v.ts!==ref.ts||!rc412Equal(v.data,ref.snapshot))bad.push([tab,id]);
     list.push(JSON.stringify(scCanon(ref)));
    }
    if(list.length)refs.set(JSON.stringify([tab,part,id]),list.sort());
   }
  }
 }
 return {refs,bad};
}
function rc418Guard(previous,next){
 l5Validate(next);
 const target=rc418Refs(next);
 if(target.bad.length)throw Error('设备引用与配置版本不符，请核对后再同步');
 if(lgLedgerIdAudit(next.ledger||{}).count)throw Error('目标含台账 ID 冲突，已停止覆盖');
 if(!previous)return;
 l5Validate(previous);
 if(lgLedgerIdAudit(previous.ledger||{}).count)throw Error('来源含台账 ID 冲突，已停止覆盖');
 for(const [id,v] of Object.entries(previous.rc412Configs||{})){
  if(!rc412Equal(v,next.rc412Configs?.[id]))throw Error('覆盖会丢失或改变配置历史，请先合并核对');
 }
 for(const [key,refs] of rc418Refs(previous).refs){
  const left=[...(target.refs.get(key)||[])];
  for(const r of refs){
   const i=left.indexOf(r);
   if(i<0)throw Error('既有台账配置引用发生变化，已停止覆盖，请先合并核对');
   left.splice(i,1);
  }
 }
}
function rc418Check(raw){
 if(!l5Obj(raw)||raw.app&&raw.app!=='pm_track_terminal')throw Error('请选择项目跟踪终端 JSON 备份');
 const env=Object.hasOwn(raw,'store')?raw:{store:raw},data=l5Validate(env.store);
 const check=rc415VerifyConfigManifest(env,'本机文件'),images=l5ValidateImages(Object.hasOwn(env,'images')?env.images:[]);
 const ref=rc418Refs(data);
 return {projects:(data.projects||[]).length,logs:Object.values(data.logs||{}).reduce((n,a)=>n+a.length,0),images:images.length,versions:Object.keys(data.rc412Configs||{}).length,conflicts:lgLedgerIdAudit(data.ledger||{}).count,refs:ref.bad.length,legacy:check.legacy,partial:!!(env.imageRecoveryIncomplete||env.incomplete||env.rc48TextOnly||!Object.hasOwn(env,'images'))};
}

function quickProtect(from,to){
 const ids=new Set((to.projects||[]).map(x=>x._id));
 if((from.projects||[]).some(x=>!ids.has(x._id)))throw Error('有项目被移除，请在更多操作中核对');
 for(const [k,v] of Object.entries(from.logs||{})){
  const keep=new Set((to.logs?.[k]||[]).map(x=>logSig(x.date,x.text)));
  if(v.some(x=>!keep.has(logSig(x.date,x.text))))throw Error('有历史进展被更改或移除，请核对');
 }
}
async function scPush(automatic=false,initial=null,pollSnapshot=null){if(scMode==='dir')throw Error('网盘目录已改为独立快照，禁止覆盖共享主文件');const local=pollSnapshot?.local??await scLocal();
 const current=pollSnapshot?.remote??await scRemoteRead();
 const fromPoll=automatic&&!initial&&!!pollSnapshot&&!!current.row;
 scStill(local);if(!scRemote||current.token!==scRemote.token)throw Error('云端已变化或未核对，请先读取最新版本');rc418Guard(current.data?.store,local.data);if(current.data)rc414Protect(current.data.store,local.data);if(automatic&&(!syncState.auto||!syncState.aligned||current.token!==syncState.base))throw Error('未完成同步基线核对');let prior=initial;
 const textOnly=(automatic||!!initial)&&await reuse102(current,local);
if(initial&&initial.signature!==local.signature)throw Error('本机已变化，请重新同步');
if(automatic&&current.data){
 quickProtect(current.data.store,local.data);
 if(textOnly){
  prior={parts:[],images:local.images};
 }else{
  const fast=await verifyRemotePartsFast145(current,local);
  if(fast){
   prior={fastParts:true,parts:fast.parts,stampMap:fast.stampMap};
  }else{
   const parts=[],images=await deltaImages(current,local,parts);prior={parts,images};
   await guard136(current,local,images);
  }
 }
}
if(!automatic&&!initial){const msg=current.data?'将本机版本写入原云端。旧云端主记录将另存，旧图片分片不会删除。请确认已核对云端最新数据。':'云端暂无数据。确认将本机完整业务记录和图片首次写入？';if(!await uiConfirm(msg,{title:'推送本机到云端',okText:'确认推送',danger:!!current.data}))return;scStill(local);if((await scRemoteRead()).token!==current.token)throw Error('确认期间云端变化，已停止推送');if(current.data){const parts=[],oldImages=await scRemoteImages(current,parts);prior={parts,images:oldImages};await scBackup(current.data.store,oldImages,'同步前云端备份');}}const ts=Math.max(Date.now(),Number(current.row?.rowts||0)+1,Number(current.data?.ts||0)+1),rev='RC414_'+scId();const img=textOnly?{manifest:current.data.imgManifest,ih:current.data.rc47ImageHash,verified:true,stamps:null}:await scWriteImages(local,current,rev,ts,prior);scStill(local);if(!(fromPoll&&textOnly)&&(await scRemoteRead()).token!==current.token)throw Error('上传图片期间云端发生变化，已停止发布主记录');const backupRef=current.data?await sc101Backup(rc415AttachConfigManifest(current.data,true),ts):null;scStill(local);const payload={app:'pm_track_terminal',kind:'data',v:1,rev,ts,device:APP_VER,counts:{projects:local.data.projects.length,images:local.images.length},imgManifest:img.manifest,rc47ImageHash:img.ih,store:local.data,rc415ConfigManifest:rc415ConfigManifest(local.data)};if(!textOnly){if(img.verified&&img.stamps){proof102={at:Date.now(),token:null,stamp:stamp102(payload),rows:img.stamps};}else{await deltaImages({data:payload},local);}}// Text-only saves reuse the snapshot checked by the poll. CAS still rejects any intervening cloud write.
 if(fromPoll&&textOnly)scStill(local);else await sc22Check(current,local);progress105('提交项目记录');await scCAS(current.row,payload);progress105('回读云端版本');const verified=await scRemoteRead();const skipPostImgVerify=textOnly||!!img.verified;if(img.verified&&verified.data&&proof102&&proof102.stamp===stamp102(verified.data)){proof102.token=verified.token;proof102.at=Date.now();}await rc410VerifyRemote(payload,verified,local,skipPostImgVerify);scStill(local);if((await scRemoteRead()).token!==verified.token)throw Error('云端回读期间版本变化，已停止对齐');scStill(local);if(proof102&&verified.data&&proof102.stamp===stamp102(verified.data)){proof102.token=verified.token;proof102.at=Date.now();}if(backupRef){
 try{localStorage.setItem(SYNC_KEY+'.verifiedBackup',JSON.stringify(backupRef))}
 catch{toast('云端已备份，本机未能记录备份位置')}
}
scRemote=verified;syncState.base=verified.token;syncState.local=local.signature;syncState.aligned=true;syncState.auto=automatic;synced102();scStatus='已推送并核验变更';scSave();}
let quickNext=0,quickFailures=0,quickSeen=-1,quickPing=false,quickFull=0;
function bodyCloseDetails(){document.querySelectorAll('#syBody details[open]').forEach(d=>d.open=false)}
function quickStart(){
 bodyCloseDetails();
 return scRun(async()=>{
  const local=await scLocal(),r=scRemote=await scRemoteRead();
  if(!r.data){syncState.auto=syncState.aligned=false;scSave();await scPush(false);if(scRemote?.data&&syncState.aligned)quickOn();return}
  const pn=Object.assign(STORE_BASE(),l5Clone(r.data.store));
  const parts=[],images=await reuse102(r,local)?local.images:await deltaImages(r,local,parts),rh=(await scImageHashes(images)).sort();
  await sc22Check(r,local);
  const same=await scHash([pn,rh])===local.signature;
  if(same){syncState.local=local.signature;syncState.base=r.token;quickOn();return}
  // Only append-only first uploads can start without a separate merge.
  const remaining=new Map();
  local.ih.forEach(h=>remaining.set(h,(remaining.get(h)||0)+1));
  const kept=rh.every(h=>{const n=remaining.get(h)||0;remaining.set(h,n-1);return n>0});
  const a=l5Clone(local.data),b=l5Clone(pn);
  const logsOK=Object.entries(b.logs||{}).every(([k,v])=>Array.isArray(v)&&v.every(x=>a.logs?.[k]?.some(y=>l5Eq(x,y))));
  delete a.logs;delete b.logs;
  if(kept&&logsOK&&await scHash(a)===await scHash(b)&&!(pn.lite05Conflicts||[]).length){
   await sc22Check(r,local);
   await scPush(false,{signature:local.signature,parts,images});quickOn();return
  }
  if(syncState.base&&syncState.base!==r.token)throw Error('云端有新内容，推送已暂停。请先核对两端差异。');
  quickProtect(pn,local.data);
  if(!kept)throw Error('云端有本机没有的图片，已暂停推送。请先核对合并。');
  await sc22Check(r,local);
  if(syncState.aligned&&syncState.base===r.token&&syncState.local!==local.signature){
   await scPush(false,{signature:local.signature,parts,images});quickOn();return;
  }
  await scPush(false);
  if(syncState.aligned&&syncState.base===scRemote?.token&&syncState.local===local.signature)quickOn();
 });
}
function classicPull(){
 bodyCloseDetails();
 return scRun(async()=>{
  const local=await scLocal(),r=scRemote=await scRemoteRead();
  if(!r.data)throw Error('云端暂无数据，可使用立即推送');
  const pn=Object.assign(STORE_BASE(),l5Clone(r.data.store));
  const images=await reuse102(r,local)?local.images:await deltaImages(r,local),rh=(await scImageHashes(images)).sort();
  await sc22Check(r,local);
  if(await scHash([pn,rh])===local.signature){
   syncState.local=local.signature;syncState.base=r.token;quickOn();return
  }
  if(syncState.aligned&&local.signature===syncState.local&&/^RC414_/.test(r.data.rev||'')){
   quickProtect(local.data,pn);await scApply(r,local,'replace',true);
  }else{
   syncState.auto=syncState.aligned=false;scSave();
   if(!await scApply(r,local,'merge')){scStatus='已取消更新，本机保留';return}
  }
  if(syncState.aligned)quickOn();
 });
}
function quickOn(){
 quickFailures=quickNext=0;
 syncState.quick102=true;syncState.auto=syncState.classicAuto!==false;syncState.aligned=true;
 synced102();scStatus='已同步';scSave();
}
let phase105=null;
function mini106(show=false){
 let mini=document.getElementById('mini106');
 if(!syncBusy||!phase105||scMode!=='cloud'||document.getElementById('syncModal').classList.contains('on')){
  mini?.remove();return;
 }
 if(!mini){
  if(!show)return;
  mini=document.createElement('button');mini.id='mini106';mini.type='button';
  mini.innerHTML='<span></span><strong></strong><progress></progress>';
  mini.onclick=openSync;document.body.append(mini);
 }
 const {label,done,total}=phase105,bar=mini.querySelector('progress');
 mini.querySelector('span').textContent=label;
 const count=total?done+' / '+total+' 张 · '+Math.floor(done*100/total)+'%':'同步中';
 mini.querySelector('strong').textContent=count;
 mini.setAttribute('aria-label',label+' '+count+'，点按查看云同步');
 if(total){bar.max=total;bar.value=done}else bar.removeAttribute('value');
}
function progress105(label,done=0,total=0){
 if(!syncBusy||scMode!=='cloud')return;
 phase105={label,done,total};
 draw105();
}
function draw105(){
 mini106();
 const wrap=document.getElementById('syncProgress105');
 if(!wrap)return;
 wrap.hidden=!syncBusy||!phase105||scMode!=='cloud';
 if(wrap.hidden)return;
 const {label,done,total}=phase105,bar=wrap.querySelector('progress');
 wrap.querySelector('span').textContent=label;
 bar.setAttribute('aria-label',label);
 wrap.querySelector('strong').textContent=total?done+' / '+total+' 张 · '+Math.floor(100*done/total)+'%':'';
 if(total){bar.max=total;bar.value=done}else bar.removeAttribute('value');
}
function quickPanel(body,main,more){
 const enabled=syncState.auto&&syncState.aligned;
 const box=body.querySelector('.syncBox');
 const details=document.createElement('div');details.className='syncBox';
 details.textContent=box.innerText||box.textContent;more.append(details);
 const last=syncState.last102?new Date(syncState.last102).toLocaleString('zh-CN',{hour12:false}):'尚未完成';
 box.innerHTML='<b>'+esc(status104())+'</b><div id="syncProgress105" hidden><div><span></span><strong></strong></div><progress></progress></div><br>图片按需同步 · 上次核验 '+esc(last);
 draw105();
 const button=main.firstChild;
 button.id='classicPush';button.textContent='立即推送';button.style.cssText='flex:1;min-width:90px';
 button.onclick=quickStart;
 const pull=document.createElement('button');pull.className='btn';pull.id='classicPull';pull.textContent='从云端更新本机';pull.disabled=button.disabled;pull.onclick=classicPull;main.append(pull);
 const label=document.createElement('label');label.className='autoRow';
 label.innerHTML='<input type="checkbox" id="classicAuto">改动后自动写入云端';
 const cb=label.firstChild;cb.checked=!!enabled;cb.disabled=button.disabled||!syncState.aligned;
 cb.onchange=()=>{syncState.classicAuto=cb.checked;syncState.quick102=true;syncState.auto=cb.checked&&!!syncState.aligned;scSave();renderSync();if(syncState.auto)scPoll(true)};
 if(!syncState.aligned)box.innerHTML+=syncState.classicAuto===false?'<br>请先推送或更新，完成后可手动开启自动同步':'<br>首次推送或更新成功后，自动开启';
 else if(!enabled)box.innerHTML+='<br>自动同步已暂停';
 main.before(label);
 const manual=document.createElement('button');manual.className='btn';manual.disabled=button.disabled;manual.textContent='仅核对与同步一次';manual.onclick=()=>scRun(sc22Smart);more.append(manual);
 body.querySelector('#scAuto')?.closest('.autoRow')?.remove();
}

// Only transient transport failures and interrupted snapshots can retry.
// A conflict must be reviewed against the original base before any new write.
function retry151(e) {
 const m=e?.message||'';
 if(transient103(e)) return 'network';
 if(/请先保存或取消当前编辑|本机数据或图片变化|读取期间本机数据变化/.test(m))return 'editing';
 if(/^(云端版本已变化，已停止覆盖|云端版本变化，请重新尝试|云端在读取期间变化，请重新核对|云端回读期间版本变化，已停止对齐)(?:（[^）]{1,120}）)?$/.test(m))return 'race';
 return '';
}
async function scRun(fn,quiet=false){if(syncBusy||davBusy)return;syncBusy=true;phase105=null;progress105('核对本机与云端');scErr='';rc410Log('sync','START');paintSyncDot();renderSync();try{await fn();rc410Log('sync','END');}catch(e){scErr=e.message||'同步失败';
 const reason=retry151(e),net=reason==="network";if(reason!=='race'&&/两台设备|人工核对|移除|差异|云端版本已变化|云端已变化|云端版本变化|并行|冲突/.test(scErr))conflict103=true;
 if(reason&&!conflict103&&!review105&&syncState.auto&&syncState.aligned&&scMode==='cloud'){
 quickNext=Date.now()+(net?Math.min(60000,1000*2**Math.min(6,quickFailures++)):reason==='race'?250:0);
 quickSeen=-1;
 if(!net)scErr='';
 scStatus=net?'连接中断，联网后自动重试':reason==='race'?'云端有新版本，重新核对后合并':'本机有新修改，正在等待重试';
 }else{syncState.auto=false;syncState.aligned=false;scStatus=net?'连接失败，请重试':'同步暂停，请查看详情'}
 rc410Log('sync',reason==='network'?'RETRY_NETWORK':reason==='race'?'RETRY_CAS':reason==='editing'?'WAIT_EDIT':conflict103||review105?'REVIEW_REQUIRED':'GUARD_STOP');scSave();if(!quiet&&scErr)toast('云同步：'+scErr);}finally{syncBusy=false;phase105=null;mini106();paintSyncDot();renderSync();if(wake104&&syncState.auto&&scConnected&&!scErr&&navigator.onLine!==false)setTimeout(()=>scPoll(true),100);}}
async function scConnect(shared=false){if(scMode!=='cloud'||!cloudUsable()||dirPending){toast('云端仅在原 WorkBuddy 发布网址可用');return;}await scRun(async()=>{if(shared&&!await uiConfirm('原版使用免登录共享云端。访问权限由原服务端配置决定，持有链接的人可能读写业务数据。确认连接？',{title:'连接共享云端',okText:'确认连接'}))return;if(scMode!=='cloud')throw Error('同步模式已变化');scConnected=false;scRemote=null;proof102=null;syncState.auto=false;syncState.aligned=false;CLOUD_NOLOGIN=shared;const session=await cloudSession();if(!session)throw Error(CLOUD.err||'没有可用的登录会话，请使用原版共享连接');scRemote=await scRemoteRead();scConnected=true;syncState.consent=shared;scStatus='已读取云端版本，尚未同步';scSave();});}
async function scPoll(force=false){
 if(navigator.onLine===false||force!==true&&Date.now()<quickNext)return;
 if(wake104)force=true;
 if(document.hidden)return;
 if(lsStale||lite05Unsaved)return;
 if(!scConnected&&syncState.auto&&syncState.aligned&&!syncBusy&&scMode==='cloud')return scRestore();
 if(scMode==='dir'||!syncState.auto||!syncState.aligned||!scConnected||syncBusy||davBusy||dirPending||document.visibilityState==='hidden'||lite05ImportBusy||lite06ExportBusy||l6HasDraft()||rc45FormActive()||String(document.getElementById('nText')?.value||'').trim())return;
 wake104=false;
 if(force!==true&&!syncState.pending102&&quickSeen===scGeneration&&scRemote?.row&&scRemote.token===syncState.base&&Date.now()-quickFull<60000){
  if(quickPing)return;
  quickPing=true;
  try{
   const c=await cloudInit(),res=await c.database.from('pm_files').select('ts').eq('name',SYNC_FILE).maybeSingle();
   if(!res.error&&res.data&&res.data.ts===scRemote?.row?.rowts)return;
  }catch(e){/* Full read reports and classifies the failure. */}
  finally{quickPing=false}
  if(!syncState.auto||!scConnected||syncBusy||scMode!=='cloud'||document.hidden)return;
 }
 await scRun(async()=>{const remote=await scRemoteRead();scRemote=remote;quickFull=Date.now();
 if(force!==true&&!syncState.pending102&&quickSeen===scGeneration&&remote.token===syncState.base){scStatus='已同步';quickFailures=quickNext=0;return}
 const local=await scLocal();const lc=local.signature!==syncState.local,rc=remote.token!==syncState.base;
 if(lc&&rc&&remote.data?.rc47ImageHash===await scHash(local.ih)&&await scHash(Object.assign(STORE_BASE(),l5Clone(remote.data.store)))===await scHash(local.data)){
  await deltaImages(remote,local);await sc22Check(remote,local);syncState.base=remote.token;syncState.local=local.signature;quickFailures=quickNext=0;quickOn();return;
 }
 if(rc&&(lc||hasImmutableConflict150(local.data,remote.data?.store)))return recover105(remote,local);if(rc){if(!remote.data||!String(remote.data.rev||'').match(/^RC414_/))throw Error('云端由旧版或其他客户端修改，请人工核对');quickProtect(local.data,remote.data.store);await scApply(remote,local,'replace',true);}else if(lc){await scPush(true,null,{local,remote})}
 if(syncState.aligned){quickSeen=local.g;quickFailures=quickNext=0;synced102();scStatus='已同步';scSave()}
 },true);}
function markSyncDirty(){if(syncMute47)return;scGeneration++;if(scMode==='cloud'&&!syncState.auto){syncState.pending102=true;scSave()}if(syncState.auto){clearTimeout(syncTimer);syncState.pending102=true;scStatus='本机已保存，等待联网';scSave();if(scMode==='cloud'&&!syncBusy){paintSyncDot();renderSync()}syncTimer=setTimeout(scPoll,150);}}
function dot104(){
 if(scErr)return 'err';
 if(scMode==='cloud'&&scConnected&&(navigator.onLine===false||syncState.auto&&(wake104||syncState.pending102)))return 'wait';
 return syncBusy?'busy':scConnected?(syncState.auto?'on':'wait'):'';
}
function paintSyncDot(){const dot=document.getElementById('syncDot'),btn=document.getElementById('btnSync');if(dot)dot.className='syncDot '+dot104();if(btn)btn.title=scErr||status104();paint103();}
function hideSyncBar(){const b=document.getElementById('syncBar');if(b)b.style.display='none';}
function closeSync(){document.getElementById('syncModal').classList.remove('on');if(syncBusy&&phase105)document.body.classList.remove('navOpen');mini106(true);}
function openSync(){document.getElementById('syncModal').classList.add('on');mini106();renderSync();}
async function sc22Match(p,parts,local){
 const good=parts.flatMap(v=>v.images),seen=new Set(await scImageHashes(good)),add=[];
 if(!p.rc47ImageHash||!Number.isInteger(p.counts?.images))return null;
 const hashes=await scImageHashes(local.images);
 hashes.forEach((h,i)=>{if(!seen.has(h)){seen.add(h);add.push(local.images[i])}});
 if(!add.length||good.length+add.length!==p.counts.images||await scHash((await scImageHashes(good.concat(add))).sort())!==p.rc47ImageHash)return null;
 return add;
}
async function sc22Check(r,l){
 scStill(l);
 if((await scRemoteRead()).token!==r.token)throw Error('云端版本变化，请重新尝试');
 scStill(l);
}
function sc22Logs(a,b){
 const logs=l5Clone(a.logs||{});let n=0;
 for(const [k,rows] of Object.entries(b.logs||{})){
 if(!Array.isArray(rows)||!DATA.some(x=>x.k===k)||!Object.hasOwn(logs,k)||!Array.isArray(logs[k])||a.logDel?.[k]?.length||b.logDel?.[k]?.length||b.trash?.some(t=>t.k===k)||b.purged?.includes(k))continue;
 if(/^L/.test(k)){
 const x=a.projects.find(t=>'L'+t._id===k),y=b.projects.find(t=>'L'+t._id===k);
 if(!x||!y||x.no!==y.no||x.proj!==y.proj)continue;
 }
 if(!logs[k].length||!logs[k].every(x=>rows.some(y=>l5Eq(x,y))))continue;
 for(const v of rows){
 if(!v||v.fix===true||typeof v.text!=='string'||!v.text.trim()||typeof v.date!=='string'||Object.keys(v).some(key=>!['date','text','ts','fix'].includes(key))||('ts'in v&&!Number.isFinite(v.ts)))continue;
 const sig=logSig(v.date,v.text);
 if(logs[k].some(x=>logSig(x.date,x.text)===sig)||rows.filter(x=>x&&logSig(x.date,x.text)===sig).length!==1)continue;
 logs[k].push(l5Clone(v));n++;
 }}
 return {logs,n};
}
async function sc22Smart(){
 const l=await scLocal(),r=scRemote=await scRemoteRead(),p=r.data;
 if(!p){scStatus='云端暂无数据。如需首次上传，请在更多操作中选择推送本机。';syncState.auto=syncState.aligned=false;scSave();return}
 l5Safe(p.store);
 const pn=Object.assign(STORE_BASE(),l5Clone(p.store));
 let imgs;
 try{imgs=await scRemoteImages(r)}
 catch(err){
 syncState.auto=syncState.aligned=false;scSave();
 scStatus='图片核验未通过，已暂停完整同步';if(err.noImageProof)throw err;
 if(!Array.isArray(p.imgManifest)||!p.imgManifest.length)throw err;
 const {parts,failed}=await scRescue(true);
 await sc22Check(r,l);
 if(!failed.length)throw err;
 const add=await sc22Match(p,parts,l);
 if(add){
 if(!await uiConfirm('发现 '+add.length+' 张本机图片，整组校验与云端一致。将保留旧目录和原文件，仅补传这些图片并更新目录。业务记录不变。',{title:'修复云端图片',okText:'确认补传'})){scStatus='已取消补传，图片仍待修复';scErr=err.message;return}
 await sc22Check(r,l);
 const ts=Math.max(Date.now(),Number(r.row.rowts)+1,Number(p.ts||0)+1),rev='RC414_'+scId();
 await sc101Backup(p,ts);
 const fresh=await scWriteImages({images:add,ih:(await scImageHashes(add)).sort()},{data:null},rev,ts);
 const data={...p,rev,ts,imgManifest:[...parts.map(x=>({f:x.name,n:x.images.length})),...fresh.manifest]};
 await scRemoteImages({data});await sc22Check(r,l);await scCAS(r.row,data);
 const checked=scRemote=await scRemoteRead();
 if(await scHash(checked.data)!==await scHash(data))throw Error('云端目录已提交，回读异常，请重新核验');
 await scRemoteImages(checked);scStatus='图片已补齐并核验。点击立即同步核对业务记录。';return
 }
 const {logs,n}=sc22Logs(l.data,p.store);
 scErr=failed.map(x=>x.reason).join('；')+'。无法验证完整图片，请保留原设备并导出抢救包。';
 if(n&&await uiConfirm('图片未补齐。可单独接收 '+n+' 条已有项目的新增文字进展。将发起本机备份，不改云端和图片。',{title:'仅接收文字进展？',okText:'接收进展'})){
 await sc22Check(r,l);await scBackup(l.data,l.images,'接收进展前');
 const old=store;store={...old,logs};
 try{if(!saveStore())throw Error('本机保存失败')}catch(e){store=old;throw e}
 rebuild();render();scStatus='已接收 '+n+' 条文字进展，图片仍待修复';
 }
 return
 }
 await sc22Check(r,l);
 const rh=(await scImageHashes(imgs)).sort();
 await sc22Check(r,l);
 if(await scHash([pn,rh])===l.signature){
 await sc22Check(r,l);syncState.base=r.token;syncState.local=l.signature;syncState.aligned=true;scStatus='已核对，两端一致';scSave();return
 }
 if(syncState.aligned&&syncState.base===r.token&&syncState.local!==l.signature){
 await sc22Check(r,l);return scPush(false)
 }
 const old=store;let next;
 try{store=l5Clone(l.data);l5MergeStore(p.store,'云端 '+p.rev);next=store}finally{store=old}
 if((next.lite05Conflicts||[]).length||(l.data.lite05Conflicts||[]).length||await scHash(next)!==await scHash(pn)||!l.ih.every(h=>rh.includes(h))){
 syncState.auto=syncState.aligned=false;scSave();scStatus='两端有差异，请核对后确认合并';return scApply(r,l,'merge')
 }
 await sc22Check(r,l);await scBackup(l.data,l.images,'同步前本机备份');await scApply(r,l,'merge',true)
}
function sc22Panel(body,disabled){
 if(scTab!=='cloud'||!scConnected)return;
 const row=body.querySelector('#scRead')?.parentElement;if(!row)return;
 const more=document.createElement('details');more.id='more102';more.innerHTML='<summary style="padding:12px 0;cursor:pointer">更多操作</summary>';
 const main=document.createElement('div');main.className='syncRow';
 main.innerHTML='<button class="btn primary" style="width:100%" '+disabled+'>'+(syncBusy?'正在处理…':scErr?'重新尝试':'立即同步')+'</button>';
 main.firstChild.onclick=()=>scRun(sc22Smart);
 row.before(main,more);more.append(row);row.querySelector('#scPush').classList.remove('primary');
 const warn=body.querySelector('.syncWarn');
 if(scErr&&warn){warn.innerHTML='<details style="overflow-wrap:anywhere"><summary>操作未全部完成 · 查看详情</summary>'+esc(scErr)+'</details>'}
 for(const tip of body.querySelectorAll('.syncTip'))more.append(tip);quickPanel(body,main,more);
}

function renderSyncPrimary(){const body=document.getElementById('syBody'),foot=document.getElementById('syFoot');if(!body||!foot||!document.getElementById('syncModal').classList.contains('on'))return;const disabled=syncBusy||davBusy||dirPending||!scTransportOK()?' disabled':'';const row=scRemote?.data;body.innerHTML='<div class="syncBig"><span class="syncDot '+dot104()+'"></span>个人云同步</div><div class="syncBox">'+esc(scStatus)+'<br>本机：'+esc(String(DATA.length))+' 个项目 · '+esc(String(collectImgs().length))+' 张本地影像<br>云端：'+(scRemote?(row?esc(new Date(row.ts).toLocaleString())+' · '+esc(String(row.counts?.images??'未知'))+' 张影像 · '+esc(String((row.store.projects||[]).length))+' 条新增项目记录 · '+esc(String(Object.values(row.store.logs||{}).reduce((a,v)=>a+v.length,0)))+' 条本地进展':'暂无数据'):'尚未读取')+'</div>'+(!scTransportOK()?'<div class="syncWarn">本地 HTML 或其他域名不能连接原云端。请在原 WorkBuddy 发布域运行此版本；本机保存与备份功能不受影响。</div>':'<div class="syncTip">首次连接只读取；不会自动覆盖。本设备使用办公文件授权。</div>')+(scErr?'<div class="syncWarn">'+esc(scErr)+'</div>':'')+'<div class="syncRow">'+(!scConnected?'<button class="btn primary" id="scLogin"'+disabled+'>连接个人云端</button><button class="btn" id="scShared"'+disabled+'>免登录共享连接</button>':'<button class="btn" id="scRead"'+disabled+'>读取最新版本</button><button class="btn" id="scExportRemote"'+(row?disabled:' disabled')+'>导出云端备份</button><button class="btn" id="scRescueBtn"'+(row?disabled:' disabled')+'>导出抢救包（只读）</button><button class="btn" id="scMerge"'+(row?disabled:' disabled')+'>合并云端</button><button class="btn" id="scReplace"'+(row?disabled:' disabled')+'>以云端为准</button><button class="btn primary" id="scPush"'+disabled+'>推送本机</button><button class="btn" id="scDisconnect"'+disabled+'>断开</button>')+'</div>'+(scConnected?'<label class="autoRow"><input id="scAuto" type="checkbox" '+(syncState.auto?'checked':'')+(syncState.aligned&&!syncBusy&&!davBusy&&!dirPending&&!scErr?'':' disabled')+'>对齐后自动同步（两端冲突即暂停）</label><div class="syncTip">先合并或确认云端为准，核对差异后再推送。旧版客户端修改、缺失图片或并发版本变化将阻止自动同步。</div>':'');foot.innerHTML='<button class="btn" id="scClose">关闭</button>';const bind=(id,fn)=>{const e=document.getElementById(id);if(e)e.onclick=fn;};sc22Panel(body,disabled);bind('scClose',closeSync);bind('scLogin',()=>scConnect(false));bind('scShared',()=>scConnect(true));bind('scRead',()=>scRun(async()=>{scRemote=await scRemoteRead();scStatus='已读取最新云端版本';if(scRemote.token!==syncState.base){syncState.auto=false;syncState.aligned=false;}scSave();}));bind('scRescueBtn',()=>scRun(scRescue));bind('scExportRemote',()=>scRun(async()=>{const r=scRemote;if(!r?.data)throw Error('云端暂无数据');const imgs=await scRemoteImages(r);if((await scRemoteRead()).token!==r.token)throw Error('云端版本变化，请重新读取后导出');await scBackup(r.data.store,imgs,'云端备份');toast('已发起云端备份下载');}));bind('scMerge',()=>scRun(async()=>{const local=await scLocal();if((await scRemoteRead()).token!==scRemote.token)throw Error('云端已更新，请重新读取');await scApply(scRemote,local,'merge');}));bind('scReplace',()=>scRun(async()=>{const local=await scLocal();if((await scRemoteRead()).token!==scRemote.token)throw Error('云端已更新，请重新读取');await scApply(scRemote,local,'replace');}));bind('scPush',()=>scRun(()=>scPush(false)));bind('scDisconnect',()=>{scConnected=false;scRemote=null;syncState.auto=false;syncState.consent=false;syncState.aligned=false;CLOUD.session=null;scStatus='已断开，云端及本机记录保留';scSave();renderSync();});const auto=document.getElementById('scAuto');if(auto)auto.onchange=()=>{syncState.quick102=true;syncState.auto=auto.checked;scSave();if(syncState.auto)scPoll();};}
async function scRestore(){if(scMode==='dir')return dirRestore();if(!cloudUsable()||!syncState.auto||!syncState.aligned)return;await scRun(async()=>{CLOUD_NOLOGIN=!!syncState.consent;if(!await cloudSession())throw Error(CLOUD.err||'云端会话失效');scConnected=true;scStatus=syncState.pending102?'恢复待推送记录':'已恢复连接，正在核对';});if(scConnected)await scPoll(true);}
/* RC4.9: restored transports from RC4.8 source, with isolated connection state. */
const dirKey=LS_KEY+'__dir48',davKey=LS_KEY+'__dav48',modeKey=LS_KEY+'__syncMode48';
let scMode='cloud',scTab='cloud',dirHandle=null,dirPending=false,davBusy=false,davErr='',davStatus='尚未连接',davChecked=false,davCfg={user:'',pass:'',folder:'项目进度跟踪',auto:false,last:0,sig:'',file:''};
try{if(localStorage.getItem(modeKey)==='dir')scMode=scTab='dir';const d=JSON.parse(localStorage.getItem(davKey)||'null');if(d&&typeof d==='object')davCfg={...davCfg,...d,pass:'',auto:false};if(scMode==='dir')syncState={auto:false,aligned:false,base:null,local:null,...JSON.parse(localStorage.getItem(dirKey)||'{}')};}catch(e){}
syncState.auto=!!(scMode==='cloud'&&syncState.quick102&&syncState.aligned&&syncState.auto);
function dirOK(){return typeof window.showDirectoryPicker==='function';}
function scTransportOK(){return scMode==='dir'?dirOK():cloudUsable();}
function dirKV(value){return new Promise((resolve,reject)=>{let rq;try{rq=indexedDB.open(dirKey,1);}catch(e){reject(e);return;}rq.onupgradeneeded=()=>{if(!rq.result.objectStoreNames.contains('kv'))rq.result.createObjectStore('kv');};rq.onerror=()=>reject(rq.error);rq.onsuccess=()=>{const db=rq.result;try{const tx=db.transaction('kv',value===undefined?'readonly':'readwrite'),st=tx.objectStore('kv'),r=value===undefined?st.get('dir'):value===null?st.delete('dir'):st.put(value,'dir');tx.oncomplete=()=>{db.close();resolve(r.result);};tx.onabort=tx.onerror=()=>{db.close();reject(tx.error||r.error);};}catch(e){db.close();reject(e);}};});}
async function dirReadRow(name){if(!dirHandle)throw Error('尚未选择网盘目录');let h;try{h=await dirHandle.getFileHandle(name);}catch(e){if(e.name==='NotFoundError')return null;throw e;}const f=await h.getFile();const txt=await f.text();if(!txt.trim())throw Error('目录文件为空：'+name);const p=JSON.parse(txt);if(!p||typeof p!=='object')throw Error('目录文件格式异常');return {payload:p,rowts:Number(p.ts)||f.lastModified};}
async function dirWrite(name,p,createOnly=false){if(name===SYNC_FILE||!createOnly)throw Error('禁止覆盖网盘共享文件');if(!dirHandle||await dirHandle.queryPermission({mode:'readwrite'})!=='granted')throw Error('目录写入权限失效，请重新绑定');if(createOnly&&await dirReadRow(name))throw Error('同名文件已存在，停止覆盖');const h=await dirHandle.getFileHandle(name,{create:true}),w=await h.createWritable();try{await w.write(JSON.stringify(p));await w.close();}catch(e){try{await w.abort();}catch(_){}throw e;}const read=await dirReadRow(name);if(!read||await scHash(read.payload)!==await scHash(p))throw Error('网盘目录写入后核对失败');}
async function dirCAS(expected,p){throw Error('网盘目录禁止覆盖共享主文件；请保存独立快照');}
async function scReadRow(name){return scMode==='dir'?dirReadRow(name):scReadRowCloud(name);}
async function scInsert(name,p,ts){if(scMode==='dir')throw Error('网盘目录仅支持独立完整快照');return scInsertCloud(name,p,ts);}
async function scCAS(expected,p){return scMode==='dir'?dirCAS(expected,p):scCASCloud(expected,p);}
function scSelect(mode){if(syncBusy||davBusy||dirPending)return;if(mode==='dav'){scTab='dav';renderSync();return;}if(mode!==scMode){syncState.auto=false;scSave();clearTimeout(syncTimer);scMode=mode;rc410DirFiles=[];scConnected=false;scRemote=null;scErr='';scStatus='尚未连接';let o={};try{o=JSON.parse(localStorage.getItem(mode==='dir'?dirKey:SYNC_KEY)||'{}')||{};localStorage.setItem(modeKey,mode);}catch(e){}syncState={...o,auto:false,aligned:false,base:null,local:null};scSave();}scTab=mode;renderSync();}
async function dirConnect(){if(!dirOK())return toast('请使用独立 Chrome / Edge 桌面窗口，当前浏览器不支持目录选择');if(scMode!=='dir'||syncBusy||davBusy||dirPending)return;dirPending=true;renderSync();try{const h=await window.showDirectoryPicker({mode:'readwrite',id:'pm-sync-dir',startIn:'documents'});if(!h||scMode!=='dir'||syncBusy||davBusy)return;if(await h.requestPermission({mode:'readwrite'})!=='granted')throw Error('未授予读写权限');if(scMode!=='dir'||syncBusy||davBusy)return;await scRun(async()=>{if(scMode!=='dir')throw Error('同步模式已变化');dirHandle=h;rc410DirFiles=[];scConnected=false;syncState.auto=false;syncState.aligned=false;scRemote=null;scRemote=await scRemoteRead();scConnected=true;scStatus='已绑定 '+h.name+'，首次仅核对读取';try{await dirKV(h);}catch(e){scStatus+='（句柄未能记住，下次需重选）';}scSave();});}catch(e){if(e.name!=='AbortError'){scErr=e.message;toast('网盘目录：'+scErr);}}finally{dirPending=false;renderSync();}}
function dirDisconnect(){rc410DirFiles=[];scConnected=false;scRemote=null;syncState.auto=false;syncState.aligned=false;dirHandle=null;scStatus='已断开，目录文件保留';scSave();dirKV(null).catch(()=>{});renderSync();}
async function dirRestore(){if(!scConnected||!dirHandle)throw Error('请先绑定网盘目录');await rc410ListSnapshots();scStatus='已读取快照列表，请选择快照并点击“合并到本机”；原快照不会修改';renderSync();}
function davOK(){return false;return cloudUsable();}
function davPersist(){try{localStorage.setItem(davKey,JSON.stringify({...davCfg,pass:'',auto:false}));}catch(e){}}
function davPath(name=''){const a=String(davCfg.folder||'项目进度跟踪').split('/').filter(Boolean);if(!a.length||a.some(x=>x==='.'||x==='..'||/[\\\x00-\x1f]/.test(x)))throw Error('目录名不合法');if(name&&(!/^[A-Za-z0-9_.-]+\.json$/.test(name)||name.includes('..')))throw Error('备份文件名不合法');return '/api/dav/'+a.map(encodeURIComponent).join('/')+'/'+(name?encodeURIComponent(name):'');}
function davHeaders(extra={}){if(!davOK())throw Error('仅原 WorkBuddy 发布域可使用坚果云中转');if(!davCfg.user||!davCfg.pass)throw Error('请输入坚果云账号及应用密码');const auth='Basic '+btoa(Array.from(new TextEncoder().encode(davCfg.user+':'+davCfg.pass),b=>String.fromCharCode(b)).join(''));return {'Authorization':auth,'X-Dav-Auth':auth,...extra};}
async function davReq(method,name='',extra={},body){const r=await fetch(davPath(name),{method,headers:davHeaders(extra),body,cache:'no-store',redirect:'error'});if(r.status===401||r.status===403)throw Error('认证失败或权限不足，请核对应用密码');if(r.status===502||r.status===504)throw Error('中转服务无法连接坚果云（HTTP '+r.status+'）');return r;}
async function davRead(name){const r=await davReq('GET',name);if(r.status===404)return null;if(!r.ok)throw Error('读取失败（HTTP '+r.status+'）');let p;try{p=await r.json();}catch(e){throw Error('中转未返回兼容备份 JSON');}if(p?.app!=='pm_track_terminal'||!p.store)throw Error('文件不是兼容项目备份');rc415VerifyConfigManifest(p,'坚果云备份');return p;}
/* RC4.12-dev12：真正的本机合并恢复。只追加/合并，不删除本机数据；先下载完整本机快照，再提交。 */
function rc410CountLogs(s){return Object.values(s?.logs||{}).reduce((n,a)=>n+(Array.isArray(a)?a.length:0),0);}
function rc410CountLedgerAdds(s){return Object.values(s?.ledger||{}).reduce((n,b)=>n+(Array.isArray(b?.add)?b.add.length:0),0);}
async function rc410MergeIntoLocal(payload,source,opt={}){
 if(lite05ImportBusy||lite06ExportBusy)throw Error('正在进行其他备份或恢复操作');
 if(lite05ReadFailed||lite05Unsaved)throw Error('本机存储状态异常或有未保存数据，暂停合并');
 if(l6HasDraft()||(typeof rc45FormActive==='function'&&rc45FormActive())||String(document.getElementById('nText')?.value||'').trim())throw Error('请先保存或取消当前编辑');
 l5Preflight();
 if(!payload||payload.app!=='pm_track_terminal'||!payload.store)throw Error('备份格式不兼容');
 const manifestCheck=rc415VerifyConfigManifest(payload,source);
 const incoming=l5Validate(payload.store);
 const images=l5ValidateImages(Array.isArray(opt.images)?opt.images:[]);
 if(opt.requireImages&&!Array.isArray(payload.images))throw Error('网盘快照缺少图片清单，停止恢复');
 const raw=JSON.stringify(store),generation=scGeneration,localData=l5Clone(store);
 const localImages=await l6FreshImages();
 if(raw!==JSON.stringify(store)||generation!==scGeneration)throw Error('读取期间本机数据发生变化，请重新操作');
 const imageKeys=new Set(localImages.map(l5ImageKey));
 const newImages=images.filter(x=>!imageKeys.has(l5ImageKey(x))).length;
 const oldStore=store;let next;
 try{store=l5Clone(localData);l5MergeStore(incoming,source);next=store;}finally{store=oldStore;}
 const addedProjects=(next.projects||[]).length-(localData.projects||[]).length;
 const addedLogs=rc410CountLogs(next)-rc410CountLogs(localData);
 const addedLedger=rc410CountLedgerAdds(next)-rc410CountLedgerAdds(localData);
 const addedConfigs=Object.keys(next.rc412Configs||{}).length-Object.keys(localData.rc412Configs||{}).length;
 const addedConflicts=(next.lite05Conflicts||[]).length-(localData.lite05Conflicts||[]).length;
 const textOnly=!!opt.textOnly;
 const note=textOnly?'\n\n注意：这是文字备份，不含图片。当前本机图片不会删除，但备份端图片不会从此文件恢复。':(images.length?'\n\n图片将按内容去重后追加，不删除本机已有图片。':'\n\n此快照没有上传图片；本机已有图片会保留。');
 const manifestNote=manifestCheck.legacy?'\n\n来源为旧格式备份，没有配置版本清单；其中可见配置仍通过结构校验。':'\n\n设备配置版本清单核验通过。';const message='将 '+source+' 合并到本机（合并，不替换，不删除本机记录）。\n\n新增项目 '+addedProjects+' 条；新增进展 '+addedLogs+' 条；新增台账记录 '+addedLedger+' 条；新增设备配置版本 '+addedConfigs+' 条；新增待核对差异 '+addedConflicts+' 条；待新增图片 '+newImages+' 张。'+manifestNote+'\n\n合并前会先下载本机完整备份。合并后暂停自动同步并清空旧对齐基线，需重新读取核对。'+note;
 if(!await uiConfirm(message,{title:'合并到本机',okText:'确认合并'}))return false;
 if(lite05ReadFailed||lite05Unsaved||l6HasDraft()||raw!==JSON.stringify(store)||generation!==scGeneration)throw Error('确认期间本机数据或编辑状态变化，未执行合并');
 l5Preflight();
 lite05ImportBusy=true;
 let batch='';
 try{
  const beforeIssue=l6ImageWarning();
  const pre={app:'pm_track_terminal',version:2,ts:new Date().toISOString(),store:localData,images:localImages,...(beforeIssue?{imageRecoveryIncomplete:true,imageRecoveryNote:beforeIssue}:{})};
  l5Download('项目跟踪_合并前本机完整备份_'+todayStr()+'.json',pre);
  if(images.length){batch=l6ImageBatch(images);l6MarkImages(batch,source,images.length);}
  clearTimeout(syncTimer);
  syncState.auto=false;syncState.aligned=false;syncState.base=null;syncState.local=null;scRemote=null;scSave();
  store=next;
  if(!saveStore()){
   store=oldStore;
   if(batch)try{l6ClearImages(batch);}catch(e){}
   throw Error('本机业务数据保存失败，合并未提交；合并前备份已下载');
  }
  let imageResult={added:0,skipped:0},imageError='';
  if(images.length){
   try{imageResult=await l5ImportImages(images);await reloadImgs();l6ClearImages(batch);}
   catch(e){imageError=e.message||'图片写入失败';}
  }
  lite05ImageIssue=l6PendingIssue()||(!DB?'图片库不可用':'');
  setSaveState(lsOK,l6ImageWarning()?'已保存 · 图片待核对':undefined);
  rebuild();render();
  syncState.auto=false;syncState.aligned=false;syncState.base=null;syncState.local=null;scRemote=null;
  scStatus=opt.channel==='dir'?'已从网盘快照合并到本机；原快照未修改，请重新读取核对':opt.channel==='dav'?'已从坚果云备份合并到本机；云端文件未修改，请重新读取核对':'已合并到本机；请重新读取同步源核对';
  scSave();
  if(opt.channel==='dav'){davCfg.auto=false;davCfg.last=0;davCfg.sig='';davPersist();davStatus='已合并到本机：'+source+'（原云端文件未修改）';}
  rc410Log('restore',(opt.channel||'backup').toUpperCase()+'_MERGE');
  toast(imageError?'文字数据已合并；图片恢复未完成：'+imageError:'合并完成：新增项目 '+addedProjects+'、进展 '+addedLogs+'、台账 '+addedLedger+'、图片 '+imageResult.added+'；本机原记录保留');
  return true;
 }finally{lite05ImportBusy=false;}
}
async function davMergeSelected(name){
 if(!davChecked)throw Error('请先完成 WebDAV 只读连接检查');
 if(!name||!/^[A-Za-z0-9_.-]+\.json$/i.test(name)||name.includes('..'))throw Error('请输入有效备份文件名');
 const p=await davRead(name);if(!p)throw Error('未找到该 WebDAV 备份文件');
 const textOnly=p.rc48TextOnly===true||!Array.isArray(p.images);
 const images=textOnly?[]:l5ValidateImages(p.images);
 const done=await rc410MergeIntoLocal(p,'坚果云 WebDAV '+name,{images,textOnly,channel:'dav'});
 if(done){davCfg.auto=false;davPersist();}
 return done;
}

async function davProbe(){davChecked=false;davCfg.auto=false;davStatus='正在重新检查';const r=await davReq('PROPFIND','',{Depth:'0'});if(r.status===404)throw Error('目录不存在或 /api/dav 中转不可用；请核对原站部署及目录');if(!r.ok)throw Error('连接检查失败（HTTP '+r.status+'）');const type=r.headers.get('content-type')||'';if(r.status!==207&&!/xml/i.test(type))throw Error('中转没有返回 WebDAV 目录响应');const previous=await davRead('pm_data.json');davChecked=true;davStatus='连接已读取核对 · '+(previous?'发现旧文字备份':'未发现旧 pm_data.json')+'（未写入）';}
async function davCreateFolder(){davChecked=false;davCfg.auto=false;const r=await davReq('MKCOL');if(![200,201,405].includes(r.status))throw Error('目录创建失败（HTTP '+r.status+'）');await davProbe();}
async function davSnapshot(){scLocalGuard();const raw=JSON.stringify(store),g=scGeneration,data=JSON.parse(raw),signature=await scHash(data);scLocalGuard();if(raw!==JSON.stringify(store)||g!==scGeneration)throw Error('备份期间本机发生变化');return {data,raw,g,signature};}
async function davWrite(automatic=false){if(!davChecked)throw Error('请先进行只读连接检查');const local=await davSnapshot();if(automatic&&(davCfg.sig===local.signature||Date.now()-davCfg.last<1200000))return;if(!automatic&&!await uiConfirm('仅备份业务文字记录，不含图片。将创建独立文件，不覆盖已有云端备份。确认写入？',{title:'坚果云文字备份',okText:'确认备份'}))return;scLocalGuard();if(local.raw!==JSON.stringify(store)||local.g!==scGeneration)throw Error('确认期间本机数据变化');const ts=Date.now(),name='pm_backup_'+todayStr()+'_'+scId()+'.json',p={app:'pm_track_terminal',kind:'backup',v:1,ts,device:APP_VER,counts:{projects:local.data.projects.length,images:0},store:local.data,images:[],rc415ConfigManifest:rc415ConfigManifest(local.data),incomplete:true,rc48TextOnly:true};if(await davRead(name))throw Error('备份文件同名，停止写入');const r=await davReq('PUT',name,{'Content-Type':'application/json; charset=utf-8','If-None-Match':'*'},JSON.stringify(p));if(!r.ok)throw Error('备份写入失败（HTTP '+r.status+'）');const saved=await davRead(name);if(!saved||await scHash(saved)!==await scHash(p))throw Error('坚果云备份回读不一致');davCfg.last=ts;davCfg.sig=local.signature;davCfg.file=name;davStatus='文字备份已写入并回读：'+name;davPersist();}
async function davRun(fn,quiet=false){if(syncBusy||davBusy||dirPending)return;davBusy=true;davErr='';renderSync();try{await fn();}catch(e){davErr=e.message||'坚果云失败';davCfg.auto=false;davChecked=false;davStatus='连接或操作失败，请重新检查';if(!quiet)toast('坚果云：'+davErr);}finally{davBusy=false;renderSync();}}
function davCapture(){const get=id=>document.getElementById(id)?.value||'';const next={user:get('d48User').trim(),pass:get('d48Pass'),folder:get('d48Folder').trim()||'项目进度跟踪'};if(['user','pass','folder'].some(k=>next[k]!==davCfg[k])){davChecked=false;davCfg.auto=false;davCfg.last=0;davCfg.sig='';davCfg.file='';davStatus='设置变化，请重新检查';}Object.assign(davCfg,next);davPersist();}
function davPanel(){const body=document.getElementById('syBody'),foot=document.getElementById('syFoot');const disabled=davBusy||syncBusy||dirPending||!davOK()?' disabled':'',inputLock=davBusy||syncBusy||dirPending?' disabled':'',mergeDisabled=(!davChecked||davBusy||syncBusy||dirPending||!davOK())?' disabled':'';body.innerHTML='<div class="syncBig">坚果云 WebDAV · 独立文字备份</div><div class="syncBox">'+esc(davStatus)+'</div>'+(!davOK()?'<div class="syncWarn">需要原 WorkBuddy 发布域及可用 /api/dav 同源中转。当前环境不发送凭证。</div>':'')+(davErr?'<div class="syncWarn">'+esc(davErr)+'</div>':'')+'<div class="syncRow"><input class="syInp" id="d48User" placeholder="坚果云账号" autocomplete="username" value="'+esc(davCfg.user)+'"'+inputLock+'><input class="syInp" id="d48Pass" type="password" placeholder="应用密码" autocomplete="off"'+inputLock+'></div><div class="syncRow"><input class="syInp" id="d48Folder" placeholder="备份目录" value="'+esc(davCfg.folder)+'"'+inputLock+'></div><div class="syncRow"><button class="btn" id="d48Probe"'+disabled+'>只读检查连接</button><button class="btn" id="d48Create"'+disabled+'>创建目录</button><button class="btn primary" id="d48Now"'+(davChecked?disabled:' disabled')+'>立即备份</button></div><label class="autoRow"><input type="checkbox" id="d48Auto" '+(davCfg.auto?'checked':'')+(davChecked?disabled:' disabled')+'>本次会话自动文字备份（有变化且至少20分钟）</label><div class="syncRow"><input class="syInp" id="d48Name" placeholder="备份文件名" value="'+esc(davCfg.file||'pm_data.json')+'"'+inputLock+'><button class="btn" id="d48Export"'+disabled+'>读取并导出文字备份</button><button class="btn" id="d48Merge"'+mergeDisabled+'>合并到本机</button></div><div class="syncTip">应用密码仅驻留当前页面内存。WebDAV 文件为独立备份，不覆盖原文件；文字备份不含图片。合并前会下载本机完整备份，合并后暂停自动同步。</div>';document.getElementById('d48Pass').value=davCfg.pass;foot.innerHTML='<button class="btn" id="scClose">关闭</button>';document.getElementById('scClose').onclick=closeSync;for(const id of ['d48User','d48Pass','d48Folder'])document.getElementById(id).oninput=()=>{davCapture();document.getElementById('d48Now').disabled=!davChecked||!davOK();document.getElementById('d48Auto').disabled=!davChecked||!davOK();document.getElementById('d48Auto').checked=davCfg.auto;document.getElementById('d48Merge').disabled=!davChecked||!davOK();};document.getElementById('d48Probe').onclick=()=>{davCapture();davRun(davProbe);};document.getElementById('d48Create').onclick=()=>{davCapture();davRun(async()=>{if(await uiConfirm('在坚果云创建指定备份目录？',{title:'创建目录',okText:'确认创建'}))await davCreateFolder();});};document.getElementById('d48Now').onclick=()=>{davCapture();davRun(()=>davWrite(false));};document.getElementById('d48Auto').onchange=e=>{davCapture();davCfg.auto=davChecked&&e.target.checked;davPersist();};document.getElementById('d48Export').onclick=()=>{const name=document.getElementById('d48Name').value.trim();davCapture();davRun(async()=>{const p=await davRead(name);if(!p)throw Error('该备份不存在');l5Download('坚果云_文字应急备份_'+todayStr()+'.json',{app:'pm_track_terminal',version:2,ts:new Date(p.ts||Date.now()).toISOString(),store:p.store,images:[],incomplete:true,rc48TextOnly:true});toast('已发起文字备份下载（不含图片）');});};document.getElementById('d48Merge').onclick=()=>{const name=document.getElementById('d48Name').value.trim();davCapture();davRun(()=>davMergeSelected(name));};}
let waiting103=false, conflict103=false, advanced103=false;
let review105=null,known105='',memAnchor105=null;
const canonical105=x=>JSON.stringify(scCanon(x));
const equal105=(a,b)=>canonical105(a)===canonical105(b);
const SYNC_META_DB144=LS_KEY+'__syncMeta144';
function syncMetaOpen144(){
 return new Promise((resolve,reject)=>{
  if(typeof indexedDB==='undefined')return reject(Error('no_idb'));
  let rq;try{rq=indexedDB.open(SYNC_META_DB144,1);}catch(e){return reject(e);}
  rq.onupgradeneeded=()=>{if(!rq.result.objectStoreNames.contains('kv'))rq.result.createObjectStore('kv');};
  rq.onerror=()=>reject(rq.error||Error('idb_open_failed'));
  rq.onsuccess=()=>resolve(rq.result);
 });
}
async function syncMetaGet144(key){
 let db;
 try{
  db=await syncMetaOpen144();
  return await new Promise((resolve,reject)=>{
   const tx=db.transaction('kv','readonly'),r=tx.objectStore('kv').get(key);
   tx.oncomplete=()=>resolve(r.result);
   tx.onerror=tx.onabort=()=>reject(tx.error||r.error);
  });
 }catch{return undefined;}finally{try{db?.close();}catch{}}
}
async function syncMetaPut144(key,val){
 let db;
 try{
  db=await syncMetaOpen144();
  await new Promise((resolve,reject)=>{
   const tx=db.transaction('kv','readwrite');
   tx.objectStore('kv').put(val,key);
   tx.oncomplete=()=>resolve(true);
   tx.onerror=tx.onabort=()=>reject(tx.error);
  });
  return true;
 }catch{return false;}finally{try{db?.close();}catch{}}
}
async function syncMetaPrune144(prefix,keep=5){
 let db;
 try{
  db=await syncMetaOpen144();
  const entries=await new Promise((resolve,reject)=>{
   const out=[],tx=db.transaction('kv','readonly'),cur=tx.objectStore('kv').openCursor();
   cur.onsuccess=()=>{const c=cur.result;if(c){if(String(c.key).startsWith(prefix))out.push({k:String(c.key),at:Number(c.value?.at)||0});c.continue();}};
   tx.oncomplete=()=>resolve(out);
   tx.onerror=tx.onabort=()=>reject(tx.error);
  });
  if(entries.length<=keep)return;
  entries.sort((a,b)=>b.at-a.at);
  const doomed=entries.slice(keep).map(x=>x.k);
  await new Promise((resolve,reject)=>{
   const tx=db.transaction('kv','readwrite'),st=tx.objectStore('kv');
   for(const k of doomed)st.delete(k);
   tx.oncomplete=()=>resolve(true);
   tx.onerror=tx.onabort=()=>reject(tx.error);
  });
 }catch{}finally{try{db?.close();}catch{}}
}
function purgeLegacySyncCheckpoints144(keepLatest=0){
 try{
  const prefix=SYNC_KEY+'.before105.',found=[];
  for(let i=0;i<localStorage.length;i++){
   const k=localStorage.key(i);
   if(k&&k.startsWith(prefix)){
    let at=0;try{at=Number(JSON.parse(localStorage.getItem(k)||'{}')?.at)||0;}catch{}
    found.push({k,at});
   }
  }
  found.sort((a,b)=>b.at-a.at);
  for(const x of found.slice(keepLatest))localStorage.removeItem(x.k);
 }catch{}
}
async function migrateSyncMeta144(){
 try{
  const rawAnchor=localStorage.getItem(SYNC_KEY+'.anchor105');
  if(rawAnchor){
   const parsed=JSON.parse(rawAnchor);
   if(parsed?.token&&parsed?.data){
    if(!memAnchor105)memAnchor105=parsed;
    if(await syncMetaPut144('anchor105',parsed))localStorage.removeItem(SYNC_KEY+'.anchor105');
   }
  }
 }catch{}
 try{
  const prefix=SYNC_KEY+'.before105.',legacy=[];
  for(let i=0;i<localStorage.length;i++){
   const k=localStorage.key(i);
   if(k&&k.startsWith(prefix)){
    try{const v=JSON.parse(localStorage.getItem(k)||'null');if(v)legacy.push({shortKey:k.slice(SYNC_KEY.length+1),fullKey:k,v});}
    catch{legacy.push({shortKey:'',fullKey:k,v:null});}
   }
  }
  legacy.sort((a,b)=>(Number(b.v?.at)||0)-(Number(a.v?.at)||0));
  let moved=true;
  for(const item of legacy.slice(0,3)){
   if(item.v&&item.shortKey){if(!await syncMetaPut144(item.shortKey,item.v))moved=false;}
  }
  if(moved){for(const item of legacy)localStorage.removeItem(item.fullKey);await syncMetaPrune144('before105.',5);}
  else purgeLegacySyncCheckpoints144(1);
 }catch{}
}
setTimeout(()=>{migrateSyncMeta144().catch(()=>{});},60);

function normalizeSeedStore105(seed){
 if(!seed?.store)return null;
 try{
  const st=Object.assign(STORE_BASE(),l5Clone(l5Validate(seed.store)));
  for(const k of Object.keys(st.stage||{})){
   const v=st.stage[k];
   if(['跟进中','施工中','前期对接'].includes(v)){
    st.stage[k]='跟进施工';
    st.meta[k]=Object.assign({},st.meta[k]||{},{sub:(typeof subFromOld==='function'?subFromOld(v):'')||(st.meta[k]||{}).sub||'跟进'});
   }else if(['维修完成','已维修','已验收'].includes(v))st.stage[k]='已完成';
  }
  if(Array.isArray(st.deleted)&&st.deleted.length){
   for(const k of st.deleted){
    if(!st.trash.some(t=>t.k===k)){
     const parts=String(k).split('|');
     st.trash.push({id:'legacy:'+k,k,isNew:false,no:parts[0]||'',proj:parts[1]||k,stage:'',dtime:'',logs:[],stageOverride:null,imgCount:0});
    }
   }
   st.deleted=[];
  }
  return st;
 }catch{return null;}
}
async function isUnmodifiedSeed105(local){
 if(syncState.local)return false;
 if(local.signature==='ef736d8a3504b9e5f8a21e8c688b1a34c67af16bfd0c8259dee1fc9e6364fd75')return true;
 const seed=l5ReadSeed(),norm=normalizeSeedStore105(seed);
 if(!norm||!equal105(local.data,norm))return false;
 const seedImgs=Array.isArray(seed?.images)?seed.images:[];
 const seedHashes=(await scImageHashes(seedImgs)).sort();
 return await scHash(seedHashes)===await scHash(local.ih);
}

function remember105(){
 if(scMode!=='cloud'||!syncState.aligned||!scRemote?.data||syncState.base!==scRemote.token||known105===syncState.base)return;
 const snap={token:syncState.base,localSig:syncState.local||'',at:Date.now(),data:l5Clone(scRemote.data.store),imageManifest:l5Clone(scRemote.data.imgManifest||[]),imageHash:scRemote.data.rc47ImageHash||''};
 memAnchor105=snap;known105=syncState.base;
 syncMetaPut144('anchor105',snap).then(ok=>{
  if(ok){try{localStorage.removeItem(SYNC_KEY+'.anchor105');}catch{}}
  else{purgeLegacySyncCheckpoints144(0);try{localStorage.setItem(SYNC_KEY+'.anchor105',JSON.stringify(snap));}catch{}}
 });
}
async function anchor105(local,remote){
 let saved=memAnchor105;
 if(!saved||saved.token!==syncState.base){
  const idbSaved=await syncMetaGet144('anchor105');
  if(idbSaved?.data)saved=idbSaved;
 }
 if(!saved||saved.token!==syncState.base){
  try{const lsSaved=JSON.parse(localStorage.getItem(SYNC_KEY+'.anchor105')||'null');if(lsSaved?.data)saved=lsSaved;}catch{}
 }
 if(saved?.data&&saved.token&&syncState.base&&saved.token===syncState.base){
  memAnchor105=saved;
  return Object.assign(STORE_BASE(),l5Clone(saved.data));
 }
 const seed=l5ReadSeed(),normSeed=normalizeSeedStore105(seed);
 const choices=[];
 if(saved?.data)choices.push(saved.data);
 if(normSeed)choices.push(normSeed);
 const known=syncState.local;
 if(known){
  if(known==='ef736d8a3504b9e5f8a21e8c688b1a34c67af16bfd0c8259dee1fc9e6364fd75'&&normSeed)return normSeed;
  const lists=[local.ih];
  const m=remote.data?.imgManifest;
  if(Array.isArray(m)&&m.every(x=>x.n===1&&/^pm_img_v102_[0-9a-f]{64}(_[0-9]+)?\.json$/.test(x.f)))lists.push(m.map(x=>x.f.slice(12,76)).sort());
  if(Array.isArray(seed?.images)){try{lists.push((await scImageHashes(seed.images)).sort());}catch{}}
  for(const data of choices)for(const hashes of lists){
   const normalized=Object.assign(STORE_BASE(),l5Clone(data));
   if(await scHash([normalized,hashes])===known)return normalized;
  }
 }else if(normSeed){
  const seedTs=Date.parse(seed?.ts||'')||0,remoteTs=Number(remote.data?.ts)||0;
  if(!seedTs||remoteTs>=seedTs)return normSeed;
 }
 return null;
}
function reconcile105(base,left,right,answers){
 const issues=[],trusted=!!base;
 function choose(path,l,r){
  const k=JSON.stringify(path);
  if(answers.has(k))return answers.get(k)==='here'?l:r;
  issues.push({path,k,l,r});return l
 }
 function visit(b,l,r,path){
  if(equal105(l,r))return l;
  const top=path[0],last=path.at(-1);
  if(top==='rc412Configs'&&path.length===2&&l!==undefined&&r!==undefined)return choose(path,l,r);
  if(top==='seq'&&Number.isSafeInteger(l)&&Number.isSafeInteger(r))return Math.max(l,r);
  if(path.length===1&&['trash','purged','deleted','logDel','hideImgs'].includes(top))return choose(path,l,r);
  if(top==='logs'&&path.length===2){
   const a=l||[],c=r||[],prior=b||[];
   const sig=x=>logSig(x.date,x.text);
   if(prior.some(x=>!a.some(y=>equal105(y,x))||!c.some(y=>equal105(y,x))))return choose(path,l,r);
   const out=c.slice();
   for(const x of a){
    if(c.some(y=>equal105(x,y)))continue;
    if(c.some(y=>sig(x)===sig(y)||x.ts&&x.ts===y.ts))return choose(path,l,r);
    out.push(x)
   }
   return out
  }
  if((top==='projects'&&path.length===1||top==='ledger'&&last==='add')&&Array.isArray(l)&&Array.isArray(r)){
   const key=top==='projects'?'_id':'id',lookup=(list,id)=>list?.find(x=>x[key]===id);
   const ids=new Set([...r,...l,...(b||[])].map(x=>x[key])),rows=[];
   for(const id of ids){
    const a=lookup(l,id),c=lookup(r,id),o=lookup(b,id);
    if(!a&&!c)continue;
    if(o&&(!a||!c))throw Error('有记录被移除，已暂停写入，请在备份与恢复里核对。');
    if(!a||!c){rows.push(a||c);continue}
    if(!o&&top==='projects'&&a.proj!==c.proj)throw Error('两个不同项目使用了相同编号，已保留原记录。');
    rows.push(visit(o,a,c,[...path,String(id)]))
   }
   return rows
  }
  if(trusted&&path.length&&top!=='logs'&&!(top==='rc412Configs'&&path.length===1)&&l!==undefined&&r!==undefined){
   if(equal105(b,l))return r;
   if(equal105(b,r))return l
  }
  if(l5Obj(l)&&l5Obj(r)&&(!b||l5Obj(b))){
   const out=Object.create(null);
   for(const key of new Set([...Object.keys(l),...Object.keys(r)])){
    if(['__proto__','constructor','prototype'].includes(key))throw Error('记录键名异常');
    const v=visit(b?.[key],l[key],r[key],[...path,key]);
    if(v!==undefined)out[key]=v
   }
   return out
  }
  if(!trusted||b===undefined){
   if(l===undefined)return r;
   if(r===undefined)return l
  }
  return choose(path,l,r)
 }
 const data=visit(base,left,right,[]);
 return {data,issues}
}
/* v150: retain the original anchor while a review is pending.
   Only independent existing-project text changes are eligible for partial sync.
   Config/ledger/image/deletion decisions never travel via this path. */
function hasImmutableConflict150(a,b){return Object.entries(a.rc412Configs||{}).some(([id,v])=>b?.rc412Configs?.[id]&&!equal105(v,b.rc412Configs[id]))}
const partialRoots150=['fields','meta','stage','logs','mark','repair','brand','rename'];
function partialProject150(issue,left,right){
 const [top,k]=issue.path||[];
 if(partialRoots150.includes(top)||top==='projects')return top==='projects'?'L'+k:k;
 if(top==='rc412Configs'){
  const a=left.rc412Configs?.[k]?.projectKey,b=right.rc412Configs?.[k]?.projectKey;
  return a&&b&&a===b?a:null;
 }
 if(top==='ledger'){
  const [,tab,part,id]=issue.path;
  const from=s=>part==='add'?s.ledger?.[tab]?.add?.find(x=>String(x.id)===String(id)):s.ledger?.[tab]?.patch?.[id];
  const a=from(left)?.projectKey,b=from(right)?.projectKey;
  return a&&b&&a===b?a:null;
 }
 return null;
}
function planPartial150(base,left,right,merged,issues,known){
 if(!base||!issues.length)return null;
 // Never split a deletion/restore, changed image mapping, or a project-ID collision.
 if(['trash','purged','deleted','logDel','hideImgs'].some(k=>!equal105(left[k],right[k])||!equal105(base[k],right[k])))return null;
 const blocked=new Set();
 for(const issue of issues){
  const key=partialProject150(issue,left,right);
  if(!key||key==='Lundefined')return null;
  blocked.add(String(key));
 }
 const cloud=l5Clone(right),here=l5Clone(left),keys=new Set();
 for(const key of known){
  if(blocked.has(String(key)))continue;
  // For newly created projects the ID and name must agree in all three snapshots.
  if(/^L/.test(key)){
   const find=s=>(s.projects||[]).find(x=>'L'+x._id===key);
   const a=find(base),b=find(left),c=find(right);
   if(!a||!b||!c||a.no!==b.no||a.no!==c.no||a.proj!==b.proj||a.proj!==c.proj)continue;
  }
  for(const root of partialRoots150){
   const v=merged[root]?.[key];
   if(v===undefined||equal105(v,left[root]?.[key])&&equal105(v,right[root]?.[key]))continue;
   if(!cloud[root])cloud[root]={};if(!here[root])here[root]={};
   cloud[root][key]=l5Clone(v);here[root][key]=l5Clone(v);keys.add(key);
  }
 }
 return {cloud,here,keys:[...keys],blocked:[...blocked]};
}
// Add-only closure for independent entities. No old record is replaced or renumbered.
function eligibleExistingKeys150(base,left,right,known){
 return known.filter(key=>{
  if(!/^L\d+$/.test(key))return true;
  const get=s=>(s.projects||[]).find(p=>'L'+p._id===key),a=get(base),b=get(left),c=get(right);
  return !!a&&!!b&&!!c&&a.no===b.no&&a.no===c.no&&a.proj===b.proj&&a.proj===c.proj;
 })
}
function planAdditions150(base,left,right,plan,known,identity=[]){
 const both=[left,right],cloud=plan.cloud,here=plan.here,blocked=new Set(plan.blocked);
 const allowed=new Set(eligibleExistingKeys150(base,left,right,known).filter(k=>!blocked.has(k))),newKeys=new Set(),newCfgs=[],newRows=[],imageKeys=new Set(),freshKeys=new Set(),freshRows=[];
 const existing=s=>new Map((s.projects||[]).map(p=>['L'+p._id,p]));
 const bm=existing(base),lm=existing(left),rm=existing(right);
 const normalized=v=>String(v||'').trim().toLowerCase().replace(/\s+/g,' ');
 const all=[...lm.values(),...rm.values(),...identity];
 const collision=p=>all.some(q=>String(q._id??'')!==String(p._id)&&
   (normalized(p.no)&&normalized(p.no)===normalized(q.no)||normalized(p.proj)&&normalized(p.proj)===normalized(q.proj)));
 for(const [key,p] of new Map([...lm,...rm])){
  if(bm.has(key)||blocked.has(key)||!Number.isSafeInteger(p._id)||p._id<1||!p.no||!p.proj||collision(p)||Object.values(p.imgs||{}).some(v=>!Array.isArray(v)||v.length))continue;
  const a=lm.get(key),b=rm.get(key);
  if(a&&b&&!equal105(a,b))continue;
  // Project maps may carry history from a prior deleted/colliding ID. Reject ambiguity.
  if(partialRoots150.some(root=>base[root]?.[key]!==undefined||
     a&&b&&left[root]?.[key]!==undefined&&right[root]?.[key]!==undefined&&!equal105(left[root][key],right[root][key])))continue;
  if(Object.values(base.rc412Configs||{}).some(x=>x.projectKey===key))continue;
  const row=a||b;
  for(const s of [cloud,here]){
   if(!s.projects.some(x=>'L'+x._id===key))s.projects.push(l5Clone(row));
   s.seq=Math.max(s.seq||0,left.seq||0,right.seq||0);
   for(const root of partialRoots150){
    const v=left[root]?.[key]??right[root]?.[key];if(v===undefined)continue;
    (s[root]??={})[key]=l5Clone(v);
   }
  }
  allowed.add(key);newKeys.add(key);imageKeys.add(key);if(!a||!b)freshKeys.add(key);
 }
 // Only append immutable versions for newly accepted projects, never alter an existing version.
 const cs=[left.rc412Configs||{},right.rc412Configs||{}];
 for(const [id,v] of Object.entries({...cs[0],...cs[1]})){
  if(!newKeys.has(v.projectKey)||base.rc412Configs?.[id]||cs[0][id]&&cs[1][id]&&!equal105(cs[0][id],cs[1][id]))continue;
  if(cs[0][id]&&cs[0][id].projectKey!==v.projectKey||cs[1][id]&&cs[1][id].projectKey!==v.projectKey)continue;
  if(cloud.rc412Configs?.[id]&&!equal105(cloud.rc412Configs[id],v)||here.rc412Configs?.[id]&&!equal105(here.rc412Configs[id],v))continue;
  (cloud.rc412Configs??={})[id]=l5Clone(v);(here.rc412Configs??={})[id]=l5Clone(v);newCfgs.push(id);
 }
 for(const key of newKeys)for(const v of cs.flatMap(x=>Object.values(x)).filter(x=>x.projectKey===key)){
  if(!equal105(cloud.rc412Configs?.[v.id],v)||!equal105(here.rc412Configs?.[v.id],v))throw Error('新增项目配置不完整，保留等待核对');
 }
 // Closed-over refs must match both sides. Independent ledger entries stay independent.
 const buckets=s=>s.ledger||{};
 function matchesRefs(row){
  if(!row.rc412Items)return true;
  try{return JSON.parse(row.rc412Items).every(i=>{
    if(!i.rc412Ref)return true;
    const r=i.rc412Ref,a=cloud.rc412Configs?.[r.versionId],b=here.rc412Configs?.[r.versionId];
    return !!a&&!!b&&equal105(a,b)&&a.projectKey===row.projectKey&&a.projectKey===r.projectKey;
  })}catch{return false}
 }
 const ledSeen=new Map();
 for(const s of [base,...both])for(const [tab,b] of Object.entries(buckets(s)))for(const row of b.add||[]){
  const set=ledSeen.get(row.id)||new Set();set.add(tab);ledSeen.set(row.id,set)
 }
 const occupied=(s,tab,id)=>['patch','del','pin','done','doneEvents'].some(k=>Object.hasOwn(buckets(s)[tab]?.[k]||{},id));
 for(const tab of ['devices','stock']){
  const b=buckets(base)[tab]||{},l=buckets(left)[tab]||{},r=buckets(right)[tab]||{};
  const lm=new Map((l.add||[]).map(x=>[x.id,x])),rm=new Map((r.add||[]).map(x=>[x.id,x]));
  for(const [id,row] of new Map([...lm,...rm])){
   if(!/^n[a-z0-9]+$/i.test(id)||ledSeen.get(id)?.size!==1||[base,...both].some(s=>occupied(s,tab,id)))continue;
   const a=lm.get(id),c=rm.get(id),prior=(b.add||[]).find(x=>x.id===id);
   if(a&&c&&!equal105(a,c)||prior&&(!a||!c||!equal105(prior,a)))continue;
   if(row.projectKey&&!allowed.has(row.projectKey)||row.projectUnlinked==='1'&&row.projectKey||!matchesRefs(row))continue;
   // A prior record is only eligible for new vouchers when unchanged on both sides.
   if(prior){imageKeys.add('lg:'+id);continue}
   for(const s of [cloud,here]){
    const q=(s.ledger??={})[tab]??={};q.add??=[];
    if(!q.add.some(x=>x.id===id))q.add.push(l5Clone(row));
   }
   imageKeys.add('lg:'+id);newRows.push({tab,id});if(!a||!c)freshRows.push('lg:'+id);
  }
 }
 return {cloud,here,newKeys:[...newKeys],newCfgs,newRows,allowed:[...allowed],imageKeys:[...imageKeys],freshKeys:[...freshKeys],freshRows};
}
function imageIdentity150(row){return JSON.stringify([row.pkey,row.kind,row.sig||'',row.ts||0,row.name||''])}
function planAppendedImages150(left,right,lh,rh,eligible,newEntities,baseHashes){
 // Missing base image means somebody may have deleted it. Do not resurrect it automatically.
 const verifiedBase=Array.isArray(baseHashes)&&baseHashes.every(h=>lh.includes(h)&&rh.includes(h));
 const can=row=>newEntities.has(row.pkey)||verifiedBase&&eligible.has(row.pkey);
 const allowedNew=(row,h,target,hashes)=>can(row)&&!hashes.includes(h)&&!target.some(x=>imageIdentity150(x)===imageIdentity150(row));
 const cloud=right.slice(),here=left.slice(),ch=rh.slice(),hh=lh.slice();
 left.forEach((row,i)=>{if(allowedNew(row,lh[i],cloud,ch)){cloud.push(row);ch.push(lh[i]);}});
 right.forEach((row,i)=>{if(allowedNew(row,rh[i],here,hh)){here.push(row);hh.push(rh[i]);}});
 return {cloud,here,ch,hh,cloudAdded:ch.length-rh.length,hereAdded:hh.length-lh.length};
}
async function originalImageHashes150(anchor){
 const m=anchor?.imageManifest,h=anchor?.imageHash;
 if(!Array.isArray(m)||!h||!m.every(x=>x.n===1&&/^pm_img_v102_[0-9a-f]{64}(_[0-9]+)?\.json$/.test(x.f))||new Set(m.map(x=>x.f)).size!==m.length)return null;
 const hashes=m.map(x=>x.f.slice(12,76)).sort();
 return await scHash(hashes)===h?hashes:null;
}

let partialSeen150=-1,partialNext150=0,partialFull150=0;
async function partialShadow150(){
 if(!syncState.partial150)return null;
 let x;try{x=JSON.parse(localStorage.getItem(SYNC_KEY+'.partialAnchor150')||'null')}catch{};if(!x||x.token!==syncState.base)x=await syncMetaGet144('partialAnchor150');
 if(!x||x.token!==syncState.base||!l5Obj(x.data)||typeof x.digest!=='string')return null;
 try{l5Validate(x.data)}catch{return null}
 if(Object.hasOwn(x,'imageHashes')){
  if(x.imageHashes!==null&&(!Array.isArray(x.imageHashes)||x.imageHashes.some(h=>!/^([0-9a-f]{64})$/.test(h))))return null;
  return await scHash([x.data,x.imageHashes])===x.digest?x:null;
 }
 return await scHash(x.data)===x.digest?{...x,imageHashes:null}:null;
}
async function getPartialAnchor150(base){return base&&await partialShadow150().then(x=>x?.data||base)}
async function verifiedCheckpoint150(key,snap){
 let ok=await syncMetaPut144(key,snap);
 if(ok){if(!equal105(await syncMetaGet144(key),snap))throw Error('本机恢复副本回读不一致，未确认同步');try{localStorage.removeItem(SYNC_KEY+'.'+key)}catch{};return;}
 if(!ok){
  const k=SYNC_KEY+'.'+key,raw=JSON.stringify(snap);
  try{localStorage.setItem(k,raw);ok=localStorage.getItem(k)===raw}catch{}
 }
 if(!ok)throw Error('本机恢复副本保存核验失败，未提交任何记录');
}
async function partialSync150(remote,local,originalBase,base,cloud,merged,issues){
 // Require a verified common base, not a template used to guess a first-time merge.
 if(!originalBase||!base||!syncState.base||!syncState.local)return null;
 let anchor=memAnchor105?.token===syncState.base?memAnchor105:await syncMetaGet144('anchor105');
 let trusted=anchor?.token===syncState.base&&equal105(Object.assign(STORE_BASE(),anchor.data),originalBase);
 if(!trusted){try{const x=JSON.parse(localStorage.getItem(SYNC_KEY+'.anchor105')||'null');trusted=x?.token===syncState.base&&equal105(Object.assign(STORE_BASE(),x.data),originalBase);if(trusted)anchor=x}catch{}}
 if(!trusted)return null;
 const groups=DATA.map(r=>[r.k,...(r.aliasKeys||[])].filter(Boolean));
 const issueKeys=issues.map(x=>partialProject150(x,local.data,cloud));
 if(issueKeys.some(k=>!k||!groups.some(g=>g.includes(k))))return null;
 const known=groups.filter(g=>!g.some(k=>issueKeys.includes(k))).flat();
 const plan=planPartial150(base,local.data,cloud,merged,issues,[...new Set(known)]);
 if(!plan)return null;
 // This marker never means synced; older clients still see auto=false and the old anchor.
 syncState.partial150=true;syncState.auto=false;syncState.aligned=false;syncState.pending102=true;scSave();
 partialNext150=Date.now()+5000;
 // Expand only additive, identity-safe records; if closure validation fails, retain the original text-only plan.
 let ext;
 function validate(p){rc418Guard(cloud,p.cloud);rc414Protect(cloud,p.cloud);quickProtect(cloud,p.cloud);rc418Guard(local.data,p.here);rc414Protect(local.data,p.here);quickProtect(local.data,p.here)}
 try{ext=planAdditions150(base,local.data,cloud,{...plan,cloud:l5Clone(plan.cloud),here:l5Clone(plan.here)},[...new Set(known)],(typeof RAW==='undefined'?[]:RAW));validate(ext)}catch(e){rc410Log('sync','ADD_GUARD');ext={cloud:plan.cloud,here:plan.here,newKeys:[],newCfgs:[],newRows:[],allowed:eligibleExistingKeys150(base,local.data,cloud,known),imageKeys:[],freshKeys:[],freshRows:[]};validate(ext)}
 if(!plan.keys.length&&!ext.newKeys.length&&!ext.newRows.length&&remote.data.rc47ImageHash===await scHash(local.ih)){partialSeen150=local.g;return null}
 const parts=[],remoteImages=await deltaImages(remote,local,parts),lh=await scImageHashes(local.images),rh=await scImageHashes(remoteImages);
 const freshEntities=new Set([...ext.freshKeys,...ext.freshRows]);
 // Keep a new OCR image with its device configuration. If that project's version histories still differ, no image-only append.
 const byProject=(s,key)=>Object.fromEntries(Object.entries(s.rc412Configs||{}).filter(([,v])=>v.projectKey===key));
 const eligible=new Set([...ext.allowed.filter(key=>equal105(byProject(ext.cloud,key),byProject(ext.here,key))),...ext.imageKeys.filter(key=>key.startsWith('lg:'))]);
 const originalHashes=await originalImageHashes150(anchor),shadow=await partialShadow150();
 const baseHashes=originalHashes?Array.from(new Set([...originalHashes,...(shadow?.imageHashes||[])])):null;
 const imgPlan=planAppendedImages150(local.images,remoteImages,lh,rh,eligible,freshEntities,baseHashes);
 if(!plan.keys.length&&!ext.newKeys.length&&!ext.newRows.length&&!imgPlan.cloudAdded&&!imgPlan.hereAdded){partialSeen150=local.g;return null}
 await sc22Check(remote,local);
 const snap={at:Date.now(),data:local.data,cloud,token:remote.token,images:local.ih,cloudManifest:remote.data.imgManifest};
 const cp='partial150.'+await scHash([local.signature,remote.token]);
 await verifiedCheckpoint150(cp,snap);
 scStill(local);
 let verified=remote;
 if(!equal105(cloud,ext.cloud)||imgPlan.cloudAdded){
  const ts=Math.max(Date.now(),Number(remote.row?.rowts||0)+1,Number(remote.data.ts||0)+1),rev='RC414_'+scId();
  const backupRef=await sc101Backup(rc415AttachConfigManifest(remote.data,true),ts);
  scStill(local);
  const img=imgPlan.cloudAdded?await scWriteImages({images:imgPlan.cloud,ih:imgPlan.ch.slice().sort()},remote,rev,ts,{parts,images:remoteImages}):{manifest:remote.data.imgManifest,ih:remote.data.rc47ImageHash};
  scStill(local);
  const payload={...remote.data,rev,ts,device:APP_VER,store:ext.cloud,imgManifest:img.manifest,rc47ImageHash:img.ih,
   counts:{...remote.data.counts,projects:ext.cloud.projects.length,images:imgPlan.cloud.length},rc415ConfigManifest:rc415ConfigManifest(ext.cloud)};
  await sc22Check(remote,local);await scCAS(remote.row,payload);
  verified=await scRemoteRead();
  if(!equal105(verified.data,payload))throw Error('部分同步回读未确认，将重新检查');
  if(imgPlan.cloudAdded){const imgs=await deltaImages(verified,{images:imgPlan.cloud,ih:imgPlan.ch.slice().sort()});if(await scHash((await scImageHashes(imgs)).sort())!==await scHash(imgPlan.ch.slice().sort()))throw Error('部分影像回读校验失败')}
  try{localStorage.setItem(SYNC_KEY+'.verifiedBackup',JSON.stringify(backupRef))}catch{}
  rc410Log('sync','PARTIAL_VERIFIED');
 }
 scStill(local);
 if((await scRemoteRead()).token!==verified.token)throw Error('云端版本变化，请重新核对');
 scStill(local);
 if(imgPlan.hereAdded){await l5ImportImages(imgPlan.here.slice(local.images.length));await reloadImgs();const have=(await scImageHashes(await l6FreshImages(true))).sort();if(!equal105(have,imgPlan.hh.slice().sort()))throw Error('本机影像追加核验失败；原记录仍保留')}
 scStill(local);
 if(!equal105(local.data,ext.here)){
  const prev=store;syncMute47=true;
  try{store=l5Clone(ext.here);if(!saveStore()){store=prev;throw Error('本机保存失败，已保留恢复副本')}rebuild();render()}
  finally{syncMute47=false}
 }
 // Advance only agreed keys and fully copied new entities. The original anchor remains unchanged.
 const projected=l5Clone(base);
 for(const key of [...new Set([...plan.keys,...ext.newKeys])])for(const root of partialRoots150){
  const v=ext.cloud[root]?.[key];if(v===undefined||!equal105(v,ext.here[root]?.[key]))continue;
  if(!projected[root])projected[root]={};projected[root][key]=l5Clone(v);
 }
 for(const key of ext.newKeys){const p=ext.cloud.projects.find(x=>'L'+x._id===key);if(p&&!projected.projects.some(x=>x._id===p._id))projected.projects.push(l5Clone(p))}
 projected.seq=Math.max(projected.seq||0,ext.cloud.seq||0,ext.here.seq||0);
 for(const id of ext.newCfgs)(projected.rc412Configs??={})[id]=l5Clone(ext.cloud.rc412Configs[id]);
 for(const {tab,id} of ext.newRows){const v=ext.cloud.ledger[tab].add.find(x=>x.id===id),b=(projected.ledger??={})[tab]??={};b.add??=[];if(v&&!b.add.some(x=>x.id===id))b.add.push(l5Clone(v))}
 const imageHashes=originalHashes?Array.from(new Set([...baseHashes,...imgPlan.ch.filter(h=>imgPlan.hh.includes(h))])).sort():null;
 await verifiedCheckpoint150('partialAnchor150',{token:syncState.base,data:projected,imageHashes,digest:await scHash([projected,imageHashes])});
 scRemote=verified;partialSeen150=scGeneration;
 syncMetaPrune144('partial150.',5).catch(()=>{});
 scStatus='其他项目资料已核对，冲突记录仍保留';
 return {remote:verified,local:await scLocal(),keys:plan.keys};
}
function fmtConfig150(v){
 if(!v)return '（无此版本）';
 const d=v.data||{},g=v.imageGroup149, lines=[d.name,d.model,d.quantity?'数量 '+d.quantity:''].filter(Boolean);
 if(g){for(const r of g.screens||[])lines.push(r.name+' · '+r.model+' × '+r.quantity);
 const labels={rxCard:'接收卡',psu:'电源',mod:'模组',spareMod:'备用模组'};for(const [k,n] of Object.entries(g.parts||{}))lines.push((labels[k]||k)+' '+n)}
 if(d.note)lines.push(d.note);
 return lines.join('\n')||'（设备记录）';
}
async function exportConflictCloud150(){
 if(syncBusy||scMode!=='cloud')return;
 syncBusy=true;try{
  const remote=await scRemoteRead();if(!remote.data)throw Error('尚未读取云端');
  const imgs=await scRemoteImages(remote);
  if((await scRemoteRead()).token!==remote.token)throw Error('云端版本变化，请重新下载');
  await scBackup(remote.data.store,imgs,'冲突核对_云端');rc410Log('sync','CONFLICT_BACKUP_EXPORTED')
 }catch(e){toast('下载失败：'+e.message)}finally{syncBusy=false;paintSyncDot();renderSync()}
}

async function recover105(remote,local,answer=null){
 if(!remote.data||!String(remote.data.rev||'').startsWith('RC414_'))throw Error('云端版本异常，已保留本机记录。');
 const cloud=Object.assign(STORE_BASE(),l5Clone(l5Validate(remote.data.store)));
 const id=local.signature+'|'+remote.token;
 const answers=review105?.id===id?new Map(review105.answers):new Map();
 if(answer&&answer.id!==id){review105=null;throw Error('内容刚刚变化，已取消上次选择，请重新检查。')}
 if(answer?.answersMap instanceof Map){
  for(const [ak,av] of answer.answersMap)answers.set(ak,av);
 }else if(answer?.k){
  answers.set(answer.k,answer.side);
 }
 const originalBase=await anchor105(local,remote),base=await getPartialAnchor150(originalBase);
 const allCount=reconcile105(base,local.data,cloud,new Map()).issues.length;
 const {data,issues}=reconcile105(base,local.data,cloud,answers);
 if(issues.length){
  if(!answer&&!answers.size&&scMode==='cloud'){
   const result=await partialSync150(remote,local,originalBase,base,cloud,data,issues);
   if(result){
    // Refresh the review token after our verified partial CAS, without changing the common anchor.
    return recover105(result.remote,result.local,{id:result.local.signature+'|'+result.remote.token,partialRefresh:true});
   }
  }
  const history=review105?.id===id&&Array.isArray(review105.history)?review105.history.slice():[];
  review105={id,base,left:l5Clone(local.data),right:cloud,remoteTs:Number(remote.data.ts)||0,total:Math.max(allCount,issues.length+answers.size),answers,history,issues};
  conflict103=true;
  throw Error('有 '+issues.length+' 处内容需要选择。'+(syncState.partial150?'其他项目的安全资料已单独核对；冲突记录仍保留。':'其他可合并的改动会一起保存。'))
 }
 review105=null;
 rc418Guard(local.data,data);rc418Guard(cloud,data);
 rc414Protect(local.data,data);rc414Protect(cloud,data);
 const parts=[],images=await deltaImages(remote,local,parts);
 await sc22Check(remote,local);
 const oldSnap={at:Date.now(),data:local.data,cloud,token:remote.token};
 const cpShort='before105.'+await scHash([local.signature,remote.token]);
 const idbSaved=await syncMetaPut144(cpShort,oldSnap);
 if(idbSaved){
  syncMetaPrune144('before105.',5).catch(()=>{});
  purgeLegacySyncCheckpoints144(0);
 }else{
  purgeLegacySyncCheckpoints144(0);
  const old=JSON.stringify(oldSnap),checkpoint=SYNC_KEY+'.'+cpShort;
  try{localStorage.setItem(checkpoint,old);if(localStorage.getItem(checkpoint)!==old)throw Error()}
  catch{throw Error('本机空间不足，未能留存恢复副本。未覆盖任何记录。')}
 }
 scStill(local);
 if(remote.data.rc47ImageHash!==await scHash(local.ih)){
  await l5ImportImages(images);await reloadImgs()
 }
 await sc22Check(remote,local);
 if(!equal105(local.data,data)){
  const prev=store;syncMute47=true;
  try{store=l5Clone(data);if(!saveStore()){store=prev;throw Error('本机保存失败，已停止更新云端。')}rebuild();render()}
  finally{syncMute47=false}
 }
 const after=await scLocal(),all=new Set(after.ih);
 if(!equal105(after.data,data)||local.ih.some(h=>!all.has(h))||(await scImageHashes(images)).some(h=>!all.has(h)))throw Error('保存后核验未通过，已保留恢复副本。');
 await sc22Check(remote,after);
 if(equal105(cloud,after.data)&&remote.data.rc47ImageHash===await scHash(after.ih)){
  syncState.base=remote.token;syncState.local=after.signature
 }else{
  await scPush(false,{signature:after.signature,parts,images})
 }
 conflict103=false;syncState.classicAuto=true;wake104=false;quickSeen=after.g;quickFull=Date.now();quickOn()
}
const SYNC_FIELD_LABELS144={
 stage:'当前阶段',sub:'施工子状态',subManual:'手动锁定子状态',logs:'进展记录',
 projects:'新建项目',contact:'联系人',date:'日期',fields:'项目资料',meta:'排期与负责人',
 city:'城市',info:'说明备注',prog:'进展摘要',fault:'故障描述',spare:'备件信息',
 biz:'业务类型',ptype:'产品类型',brand:'品牌',proj:'项目名称',no:'项目编号',
 owner:'安装负责人',shipper150:'发货人',planStart:'计划进场',planEnd:'计划完成',
 ledger:'业务台账',devices:'设备往来',stock:'库存台账',add:'新增记录',patch:'修改内容',
 done:'完结状态',doneEvents:'完结状态记录',del:'删除状态',pin:'置顶状态',
 kind:'流水类型',model:'设备型号',qty:'数量',party:'往来方',waybill:'物流单号',
 returnWaybill:'寄回单号',rc412Carrier:'快递公司',addr:'收发地址',note:'备注',
 nextAction:'下一步跟进',nextDate:'跟进日期',projectKey:'关联项目',projectUnlinked:'独立台账标记',
 rc412Items:'设备明细',trash:'回收站记录',purged:'彻底删除记录',deleted:'旧删除记录',
 logDel:'已删进展记录',hideImgs:'隐藏图片记录',mark:'列表标记',color:'颜色标记',
 repair:'维修过标记',rename:'项目重命名'
};
function resolveProjName144(keyOrId,ctx){
 const s=String(keyOrId??'');
 const hit=typeof DATA!=='undefined'&&Array.isArray(DATA)?DATA.find(r=>r.k===s||String(r._id)===s||(Array.isArray(r.aliasKeys)&&r.aliasKeys.includes(s))):null;
 if(hit?.proj)return '「'+hit.proj+(hit.no?' ('+hit.no+')':'')+'」';
 for(const src of [ctx?.left,ctx?.right,store]){
  const p=(src?.projects||[]).find(x=>String(x._id)===s||('L'+x._id)===s||x.k===s);
  if(p?.proj)return '「'+p.proj+(p.no?' ('+p.no+')':'')+'」';
 }
 if(s.includes('|')){const [no,nm]=s.split('|');if(nm)return '「'+nm+(no?' ('+no+')':'')+'」';}
 return s;
}
function resolveLedgerName144(tab,id,ctx){
 const sid=String(id??'');
 let row=null;
 try{if(typeof lgMerge==='function')row=lgMerge(tab).find(d=>String(d.id)===sid)||null;}catch{}
 if(!row){
  for(const src of [ctx?.left,ctx?.right,store]){
   const b=src?.ledger?.[tab];
   row=(b?.add||[]).find(d=>String(d.id)===sid)||b?.patch?.[sid]||null;
   if(row&&(row.kind||row.proj||row.model||row.party))break;
  }
 }
 const bits=[row?.kind,row?.proj||row?.party,row?.model||row?.waybill].filter(Boolean);
 return bits.length?'「'+bits.join(' · ')+'」':'#'+sid;
}
function describeIssuePath144(path,ctx){
 if(!Array.isArray(path)||!path.length)return '同步记录';
 const top=path[0];
 if(['logs','stage','meta','fields','mark','repair','rename','brand'].includes(top)&&path.length>=2){
  const head='项目'+resolveProjName144(path[1],ctx)+' · '+(SYNC_FIELD_LABELS144[top]||top);
  const rest=path.slice(2).map(x=>SYNC_FIELD_LABELS144[x]||x);
  return [head,...rest].join(' · ');
 }
 if(top==='rc412Configs'&&path.length>=2){const cfg=ctx?.left?.rc412Configs?.[path[1]]||ctx?.right?.rc412Configs?.[path[1]];return '项目'+resolveProjName144(cfg?.projectKey||path[1],ctx)+' · 设备清单历史版本（两端内容不同）'}
 if(top==='projects'&&path.length>=2){
  const head='新建项目'+resolveProjName144(path[1],ctx);
  const rest=path.slice(2).map(x=>SYNC_FIELD_LABELS144[x]||x);
  return [head,...rest].join(' · ');
 }
 if(top==='ledger'&&path.length>=2){
  const tab=path[1],tabName=SYNC_FIELD_LABELS144[tab]||tab;
  if(path.length>=4&&['add','patch','done','doneEvents','del','pin'].includes(path[2])){
   const recName=resolveLedgerName144(tab,path[3],ctx);
   const action=path[2]==='patch'?'':SYNC_FIELD_LABELS144[path[2]]||'';
   const rest=path.slice(4).map(x=>SYNC_FIELD_LABELS144[x]||x);
   return [tabName+recName,action,...rest].filter(Boolean).join(' · ');
  }
 }
 return path.map(x=>SYNC_FIELD_LABELS144[x]||x).join(' · ');
}
function fmtIssueValue144(v,path){
 if(v===undefined)return '（未填写）';
 if(v===null)return '（无）';
 if(typeof v==='boolean')return v?'是':'否';
 if(typeof v==='number')return String(v);
 if(typeof v==='string'){
  if(path?.at(-1)==='rc412Items'){
   try{const arr=JSON.parse(v);if(Array.isArray(arr))return arr.map(i=>[i.name,i.qty].filter(Boolean).join(' × ')).join('\n')||'（无明细）';}catch{}
  }
  return v||'（空白）';
 }
 if(Array.isArray(v)){
  if(!v.length)return '（空列表）';
  if(path?.length===1&&path[0]==='trash')return '共 '+v.length+' 项：'+v.map(t=>t?.proj||t?.k||t?.id||'记录').join('、');
  return v.map(x=>typeof x==='string'?x:l5Obj(x)?(x.date?x.date+' '+(x.text||''):JSON.stringify(x)):String(x)).join('\n');
 }
 if(l5Obj(v)){
  const entries=Object.entries(v);
  if(!entries.length)return '（空）';
  return entries.map(([ek,ev])=>(SYNC_FIELD_LABELS144[ek]||ek)+'：'+(typeof ev==='string'?(ev||'（空白）'):typeof ev==='boolean'?(ev?'是':'否'):JSON.stringify(ev))).join('\n');
 }
 return JSON.stringify(v);
}
function formatIssuePair144(path,l,r){
 if(path?.[0]==='logs'&&(Array.isArray(l)||Array.isArray(r))){
  const a=Array.isArray(l)?l:[],c=Array.isArray(r)?r:[];
  const onlyL=a.filter(x=>!c.some(y=>equal105(x,y)));
  const onlyR=c.filter(x=>!a.some(y=>equal105(x,y)));
  const common=Math.max(0,a.length-onlyL.length);
  const fmtLog=x=>[x?.date||'无日期',x?.text||''].filter(Boolean).join(' ');
  const leftTxt='共 '+a.length+' 条（两端相同 '+common+' 条）\n'+(onlyL.length?'【本机独有/修改 '+onlyL.length+' 条】\n'+onlyL.map(fmtLog).join('\n'):'（本机无额外记录）');
  const rightTxt='共 '+c.length+' 条（两端相同 '+common+' 条）\n'+(onlyR.length?'【云端独有/修改 '+onlyR.length+' 条】\n'+onlyR.map(fmtLog).join('\n'):'（云端无额外记录）');
  return [leftTxt,rightTxt];
 }
 return [fmtIssueValue144(l,path),fmtIssueValue144(r,path)];
}
function commitReviewAnswers144(expectedId,answersMap){
 return scRun(async()=>{
  const local=await scLocal(),remote=scRemote=await scRemoteRead();
  await recover105(remote,local,{id:expectedId,answersMap});
 },true);
}
function choices105(body){
 if(!review105||syncBusy||!scErr)return;
 const {id,issues,answers,history,total}=review105;
 if(!issues?.length)return;
 const {k,l,r,path}=issues[0];
 const totalCount=Math.max(Number(total)||0,issues.length+(answers?.size||0));
 const stepIdx=(answers?.size||0)+1;
 const card=document.createElement('div');card.className='pc103';
 const headRow=document.createElement('div');headRow.className='pc144Head';
 const badge=document.createElement('span');badge.className='pc144Step';
 badge.textContent='待核对 · 第 '+stepIdx+' / '+totalCount+' 处';
 headRow.append(badge);
 if(Array.isArray(history)&&history.length>0&&review105.left&&review105.right){
  const undo=document.createElement('button');undo.type='button';undo.className='btn sm ghost pc144Undo';
  undo.textContent='← 重选上一项';
  undo.onclick=()=>{
   if(syncBusy||!review105?.history?.length)return;
   const lastKey=review105.history.pop();
   review105.answers.delete(lastKey);
   const recomputed=reconcile105(review105.base,review105.left,review105.right,review105.answers);
   review105.issues=recomputed.issues;
   scErr='还有 '+recomputed.issues.length+' 处内容需要选择。其他可合并的改动会一起保存。';
   paintSyncDot();renderSync();
  };
  headRow.append(undo);
 }
 card.append(headRow);
 const heading=document.createElement('b');
 heading.textContent=describeIssuePath144(path,review105);
 card.append(heading);
 const [leftText,rightText]=path[0]==='rc412Configs'?[fmtConfig150(l),fmtConfig150(r)]:formatIssuePair144(path,l,r);
 const immutable150=path[0]==='rc412Configs'&&l&&r&&!equal105(l,r);
 if(immutable150){const tip=document.createElement('p');tip.className='note106';tip.textContent='这是同一设备历史版本的不同内容，不能直接覆盖。请先下载两端备份；其他可安全项目仍可核对。';card.append(tip);}
 const stepPick=side=>{
  if(syncBusy||!review105)return;
  if(review105.left&&review105.right){
   review105.answers.set(k,side);
   if(!Array.isArray(review105.history))review105.history=[];
   review105.history.push(k);
   const recomputed=reconcile105(review105.base,review105.left,review105.right,review105.answers);
   if(recomputed.issues.length>0){
    review105.issues=recomputed.issues;
    scErr='还有 '+recomputed.issues.length+' 处内容需要选择（已选 '+review105.answers.size+' / '+totalCount+' 处）。其他可合并的改动会一起保存。';
    paintSyncDot();renderSync();
    return;
   }
   commitReviewAnswers144(id,new Map(review105.answers));
   return;
  }
  const single=new Map(review105.answers);single.set(k,side);
  commitReviewAnswers144(id,single);
 };
 for(const [title,txt,side] of [['此项保留本机',leftText,'here'],['此项采用云端',rightText,'cloud']]){
  const val=document.createElement('p');
  val.className='pc144Val';
  val.style.cssText='max-height:145px;overflow:auto;overflow-wrap:anywhere;white-space:pre-wrap';
  val.textContent=txt;
  const pick=document.createElement('button');pick.type='button';pick.className='btn';pick.textContent=title;
  pick.onclick=()=>stepPick(side);
  if(immutable150){val.insertAdjacentHTML('beforeend','');const lab=document.createElement('small');lab.textContent=side==='here'?'本机版本':'云端版本';card.append(lab,val)}else card.append(val,pick);
 }
 if(immutable150){const btn=document.createElement('button');btn.className='btn';btn.textContent='下载当前云端完整备份';btn.onclick=exportConflictCloud150;card.append(btn)}
 if(issues.length>1&&!issues.some(i=>i.path[0]==='rc412Configs'&&i.l&&i.r&&!equal105(i.l,i.r))){
  const batchBox=document.createElement('div');batchBox.className='pc144Batch';
  const batchTip=document.createElement('small');
  batchTip.textContent='快捷批量处理（两端不冲突的新增记录与图片仍会自动合并保留，提交前自动留存恢复副本）：';
  const batchRow=document.createElement('div');batchRow.className='pc144BatchRow';
  for(const [bLabel,side] of [['其余 '+issues.length+' 处全用云端','cloud'],['其余 '+issues.length+' 处全留本机','here']]){
   const bb=document.createElement('button');bb.type='button';bb.className='btn sm';
   bb.textContent=bLabel;
   bb.onclick=async()=>{
    if(syncBusy||!review105||review105.id!==id)return;
    const rem=review105.issues.length;
    const sideName=side==='cloud'?'云端':'本机';
    if(!await uiConfirm('确认将剩余 '+rem+' 处待核对差异全部采用【'+sideName+'】版本？\n\n· 你前面已逐条选好的 '+(review105.answers?.size||0)+' 处保持不变\n· 两端各自新增的不冲突项目、进展、台账与图片会自动合并保留\n· 写入前自动在本机与云端留存恢复备份',{title:'批量完成核对',okText:'确认采用'+sideName}))return;
    if(syncBusy||!review105||review105.id!==id)return;
    const mergedAnswers=new Map(review105.answers);
    for(const iss of review105.issues)mergedAnswers.set(iss.k,side);
    await commitReviewAnswers144(id,mergedAnswers);
   };
   batchRow.append(bb);
  }
  batchBox.append(batchTip,batchRow);
  card.append(batchBox);
 }
 const retry=body.querySelector('#retry103');retry.hidden=true;retry.after(card);
}

function state103(){
 if(lite05Unsaved||lsStale||!lsOK)return ['本机保存失败','本机写入未通过，请先下载备份。','#ad482b'];
 if(conflict103||review105||syncState.partial150)return ['有同步冲突',syncState.partial150?'冲突记录两端保留；其他安全记录及新增影像可继续核对。':'两端记录已保留，核对后才会同步。','#ad482b'];
 if(syncState.pending102){
  if(navigator.onLine!==false&&scErr&&syncState.auto&&quickNext>Date.now())return ['本机已存 · 重试中','网络暂时异常，已保留本机修改，将自动重试。','#996000'];
  const hint=navigator.onLine===false?'离线：改动仍在本机，联网后再核对。':scErr?'云端未确认：'+scErr:syncBusy?'正在上传并回读云端，确认前请保留此设备。':'已写入本机，等待云端确认。';
  const label=navigator.onLine===false?'本机已存 · 离线':scErr?'本机已存 · 未同步':syncBusy?'本机已存 · 同步中':'本机已存 · 待同步';
  return [label,hint,'#996000'];
 }
 if(navigator.onLine===false)return ['离线待核对','上次结果不代表当前云端状态。','#996000'];
 if(syncBusy)return ['同步核对中','正在检查本机与云端。','#2364b4'];
 if(scErr&&syncState.auto&&quickNext>Date.now())return ['正在重试','云端尚未确认，连接恢复后会重新核对。','#996000'];
 if(scErr)return ['同步未确认',scErr,'#ac422b'];
 if(!scConnected||!syncState.auto||!syncState.aligned||wake104||!syncState.base||!syncState.local||scRemote?.token!==syncState.base)return ['等待核对','当前还没有可确认的云端结果。','#516582'];
 return ['已同步到云端','该版本已回读确认，可以换设备。','#10745d']
}
function paint103(){
 const b=document.getElementById('btnSync');if(!b||scMode!=='cloud')return;
 const [title,hint,color]=state103();
 b.setAttribute('aria-live','polite');b.dataset.saved=String(title==='已同步到云端');
 b.lastChild.textContent=title;b.title='保存与备份 · '+hint;b.setAttribute('aria-label','保存与备份，'+title);b.style.color=color;
 const dot=document.getElementById('syncDot');if(dot)dot.style.background=color;
}
async function start103(){
 if(scMode!=='cloud')return dirRestore();
 if(lsStale||lite05Unsaved){paintSyncDot();return}
 if(syncBusy||document.hidden||navigator.onLine===false){waiting103=true;paintSyncDot();return}
 if(lite05ImportBusy||lite06ExportBusy||l6HasDraft()||rc45FormActive()||String(document.getElementById('nText')?.value||'').trim()){
  waiting103=true;paintSyncDot();return
 }
 if(syncState.auto&&syncState.aligned&&syncState.base&&syncState.local){
  waiting103=false;conflict103=false;
  return scConnected?scPoll(true):scRestore()
 }
 waiting103=false;conflict103=false;
 await scRun(async()=>{
  scConnected=true;
  const local=await scLocal(),remote=scRemote=await scRemoteRead();
  if(!remote.data)throw Error('没有找到云端记录。请检查连接，暂不写入。');review105=null;
  const p=remote.data, data=Object.assign(STORE_BASE(),l5Clone(p.store));
  if(!String(p.rev).startsWith('RC414_'))throw Error('云端版本需要人工检查。');
  const same=await scHash(data)===await scHash(local.data)&&p.rc47ImageHash===await scHash(local.ih);
  if(same){
   await deltaImages(remote,local);await sc22Check(remote,local);
   syncState.local=local.signature;syncState.base=remote.token;
  }else if(hasImmutableConflict150(local.data,data)){return recover105(remote,local)
  }else if(local.signature===syncState.local||await isUnmodifiedSeed105(local)){
   quickProtect(local.data,data);
   await scApply(remote,local,'replace',true);
   if(!syncState.aligned)throw Error('两端仍有差异，请先检查。');
  }else if(syncState.base===remote.token&&syncState.local){
   syncState.aligned=true;syncState.auto=true;syncState.pending102=true;await scPush(true,null,{local,remote});
  }else{
   return recover105(remote,local)
  }
  syncState.classicAuto=true;wake104=false;quickSeen=local.g;quickFull=Date.now();quickOn()
 },true);
 if(scErr&&retry151({message:scErr})&&!conflict103){
  waiting103=true;
  quickNext=Date.now()+Math.min(60000,2000*2**Math.min(5,quickFailures++))
 }
}
function renderSync(){
 const modal=document.getElementById('syncModal'),body=document.getElementById('syBody');
 if(!body||!modal.classList.contains('on'))return;
 const directory=scMode==='dir';
 const [title,hint,color]=directory?['本机保存','当前使用网盘目录，尚未启用个人云端。','#365784']:state103(),busy=syncBusy||lite06ExportBusy||lite05ImportBusy;
 const time=syncState.last102?new Date(syncState.last102).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'尚未完成';
 const icon=d=>'<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.8" aria-hidden="true"><path d="'+d+'"/></svg>';
 const saved=title==='已同步到云端';
 body.innerHTML='<section class="save106"><div class="head106"><b style="color:'+color+'">'+icon(saved?'M5 12l4 4L19 6':'M12 7v5l3 2 M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0')+esc(title)+'</b><span>'+(directory?'网盘目录':'自动保存')+'</span></div><p>'+esc(saved?'上次核对　'+time:hint)+'</p><div id="syncProgress105" hidden><div><span></span><strong></strong></div><progress></progress></div></section><button class="btn primary" id="retry103">'+(syncState.pending102?'立即同步':'重新核对')+'</button><div class="actions106"><button id="download106">'+icon('M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5')+'下载备份</button><button id="restore106">'+icon('M4 5v6h6M4 11a8 8 0 1 1 1 6M12 8v5l3 2')+'恢复备份</button></div><p class="note106">备份包含本机记录和图片。恢复前会先请你确认。</p>';
 const retry=body.querySelector('#retry103');
 retry.hidden=!!review105||navigator.onLine===false;
 retry.textContent=scErr?'重试':'立即同步';
 retry.disabled=busy;retry.onclick=()=>{
  if(l6HasDraft()||rc45FormActive()||String(document.getElementById('nText')?.value||'').trim())return toast('当前还有未提交的编辑，请先保存或取消，再同步。');
  return start103();
 };
 if(directory){
  retry.hidden=false;retry.textContent='启用个人云端';
  retry.onclick=async()=>{if(await uiConfirm('保留网盘文件，改用个人云端自动保存。',{title:'启用个人云端',okText:'启用'})){scSelect('cloud');await start103()}};
 }else choices105(body);show136(body);
 const down=body.querySelector('#download106'),restore=body.querySelector('#restore106');
 down.disabled=restore.disabled=busy;
 const ref=directory?null:lastBackup150();
 if(ref){
  const previous=document.createElement('button');
  previous.className='btn';previous.disabled=busy||navigator.onLine===false;
  previous.textContent='下载推送前备份 · '+new Date(ref.at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
  previous.onclick=()=>exportPrior150(ref);
  body.append(previous)
 }
 syncLog150(body);
 const exitBtn=document.createElement('button');exitBtn.className='btn';exitBtn.textContent='返回查看';
 exitBtn.onclick=()=>document.getElementById('backRead')?.click();
 body.append(exitBtn);
 down.onclick=async()=>{if(syncBusy)return;down.disabled=restore.disabled=true;try{await doExportBackup()}finally{renderSync()}};
 restore.onclick=()=>{if(!syncBusy)document.getElementById('restoreFile').click()};
 document.getElementById('syFoot').replaceChildren();
 draw105()
}
window.addEventListener('offline',paintSyncDot);
window.addEventListener('online',()=>{paintSyncDot();if(!conflict103&&!review105&&(!syncState.auto||waiting103||syncState.pending102))start103()});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&waiting103)start103()});

window.addEventListener('beforeunload',e=>{
 if(scMode==='cloud'&&syncState.pending102){e.preventDefault();e.returnValue=''}
});

function renderLegacy103(){const body=document.getElementById('syBody');if(!body||!document.getElementById('syncModal').classList.contains('on'))return;if(scTab==='dav'){davPanel();}else{const expanded=document.getElementById('more102')?.open;renderSyncPrimary();if(expanded&&document.getElementById('more102'))document.getElementById('more102').open=true;if(scTab==='dir'){const big=body.querySelector('.syncBig');if(big)big.innerHTML='<span class="syncDot '+(scConnected?'on':'')+'"></span>网盘目录直连';const warn=body.querySelector('.syncWarn');if(warn&&!scErr)warn.textContent='请使用独立桌面 Chrome / Edge，选择实际网盘同步目录。';for(const t of body.querySelectorAll('.syncTip'))t.textContent=t.textContent.replace(/免登录共享权限取决于原服务端。/g,'').replace(/云端/g,'网盘');for(const e of body.querySelectorAll('#scRead,#scExportRemote,#scMerge,#scReplace'))e.textContent=e.textContent.replace(/云端/g,'网盘');const login=document.getElementById('scLogin');if(login){login.textContent='选择网盘目录（首次只读）';login.onclick=dirConnect;}document.getElementById('scShared')?.remove();const dis=document.getElementById('scDisconnect');if(dis)dis.onclick=dirDisconnect;const tip=document.createElement('div');tip.className='syncTip';tip.textContent='目录需由网盘客户端负责跨设备同步。';body.appendChild(tip);rc410DirectoryPanel(body);}}const tabs=document.createElement('div');tabs.className='syncTabs';for(const [k,n] of [['cloud','个人云端'],['dir','网盘目录'],['dav','坚果云 WebDAV']]){const b=document.createElement('button');b.textContent=n;b.className=scTab===k?'on':'';b.disabled=syncBusy||davBusy||dirPending;b.onclick=()=>scSelect(k);tabs.appendChild(b);}body.prepend(tabs);}
/* RC4.10: safe immutable directory backups, content verification and read-only diagnostics. */
let rc410DirFiles=[];
const rc410Events=[];
try{const a=JSON.parse(localStorage.getItem(SYNC_KEY+'.log150')||'[]');if(Array.isArray(a))rc410Events.push(...a.filter(x=>x?.module==='sync'&&typeof x.ts==='string'&&/^[-A-Z_0-9]+$/.test(x.code)).slice(-40))}catch{}
function rc410Log(module,code){rc410Events.push({ts:new Date().toISOString(),module,code});if(rc410Events.length>100)rc410Events.shift();if(module==='sync'){try{localStorage.setItem(SYNC_KEY+'.log150',JSON.stringify(rc410Events.filter(x=>x.module==='sync').slice(-40)))}catch{}}}
function syncLog150(body){
 const details=document.createElement('details');const label=document.createElement('summary');label.textContent='最近同步记录';details.className='note106';details.append(label);
 const map={START:'开始核对',END:'操作结束',RETRY_NETWORK:'网络异常，等待重试',RETRY_CAS:'云端版本变化，重新核对',WAIT_EDIT:'编辑中，等待安全保存',REVIEW_REQUIRED:'保留冲突，待核对',GUARD_STOP:'保护性停止',PARTIAL_VERIFIED:'独立项目记录已回读',ADD_GUARD:'关联保护：仅核对安全文字资料',CONFLICT_BACKUP_EXPORTED:'云端核对备份已下载'};
 for(const x of rc410Events.filter(v=>v.module==='sync').slice(-12).reverse()){const p=document.createElement('div');p.textContent=new Date(x.ts).toLocaleString('zh-CN',{hour12:false})+' · '+(map[x.code]||x.code);details.append(p)}
 body.append(details);
}

async function rc410VerifyRemote(payload,verified,local,textOnly=false){if(verified.data?.rev!==payload.rev||await scHash(verified.data)!==await scHash(payload))throw Error('云端完整内容回读不一致，已暂停同步');if(textOnly&&await reuse102(verified,local))return;const images=await deltaImages(verified,local);const hashes=(await scImageHashes(images)).sort();if(images.length!==local.images.length||await scHash(hashes)!==await scHash(local.ih))throw Error('云端影像回读不一致，已暂停同步');}
async function rc410SaveSnapshot(){if(scMode!=='dir'||!scConnected)throw Error('请先绑定网盘目录');const local=await scLocal();if(!await uiConfirm('保存独立版本快照（文字与上传图片），不覆盖旧文件、不自动合并。确认？',{title:'网盘快照',okText:'保存快照'}))return;scStill(local);const name='pm_snapshot_'+scId()+'.json';const p={app:'pm_track_terminal',version:2,ts:new Date().toISOString(),store:local.data,images:local.images,rc415ConfigManifest:rc415ConfigManifest(local.data),rc410Snapshot:true};await dirWrite(name,p,true);scStill(local);scStatus='快照已写入并回读核对；旧主文件未修改';rc410Log('directory','SNAPSHOT_VERIFIED');await rc410ListSnapshots();}
async function rc410ListSnapshots(){if(scMode!=='dir'||!dirHandle)throw Error('请先绑定网盘目录');const names=[];for await(const [name,h] of dirHandle.entries()){if(h.kind==='file'&&/^pm_snapshot_[a-z0-9_]+\.json$/i.test(name))names.push(name);}rc410DirFiles=names.sort().reverse();}
async function rc410ExportSnapshot(name){if(scMode!=='dir'||!rc410DirFiles.includes(name))throw Error('请先读取并选择快照');const row=await dirReadRow(name);const p=row?.payload;if(!p||p.app!=='pm_track_terminal'||p.rc410Snapshot!==true)throw Error('不是有效网盘快照');rc415VerifyConfigManifest(p,'网盘快照');l5ValidateImages(p.images);l5Download(name,p);rc410Log('directory','SNAPSHOT_EXPORT');}
async function rc410MergeSnapshot(name){if(scMode!=='dir'||!scConnected||!dirHandle)throw Error('请先绑定网盘目录');if(!rc410DirFiles.includes(name))throw Error('请先读取快照列表并选择文件');const row=await dirReadRow(name),p=row?.payload;if(!p||p.app!=='pm_track_terminal'||p.rc410Snapshot!==true)throw Error('不是有效的网盘完整快照');rc415VerifyConfigManifest(p,'网盘完整快照');const images=l5ValidateImages(p.images);const done=await rc410MergeIntoLocal(p,'网盘目录快照 '+name,{images,textOnly:false,channel:'dir',requireImages:true});if(done)rc410Log('directory','SNAPSHOT_MERGE');return done;}
function rc410DirectoryPanel(body){const auto=body.querySelector('.autoRow');if(auto)auto.remove();const push=body.querySelector('#scPush');if(push){push.textContent='保存独立快照';push.onclick=()=>scRun(rc410SaveSnapshot);}const tip=document.createElement('div');tip.className='syncTip';tip.textContent='网盘目录只保存独立快照，不覆盖共享主文件。选择快照后可导出或“合并到本机”；合并只追加/合并，不删除本机记录，合并前会下载本机完整备份并重置同步基线。';body.appendChild(tip);if(!scConnected)return;const row=document.createElement('div');row.className='syncRow';const list=document.createElement('button');list.className='btn';list.textContent='读取快照列表';list.disabled=syncBusy||davBusy||dirPending;list.onclick=()=>scRun(rc410ListSnapshots);row.appendChild(list);const sel=document.createElement('select');sel.className='syInp';const first=document.createElement('option');first.value='';first.textContent='选择独立快照（'+rc410DirFiles.length+'）';sel.appendChild(first);for(const name of rc410DirFiles){const opt=document.createElement('option');opt.value=name;opt.textContent=name;sel.appendChild(opt);}sel.disabled=list.disabled;row.appendChild(sel);const exp=document.createElement('button');exp.className='btn';exp.textContent='导出所选';exp.disabled=list.disabled||!sel.value;exp.onclick=()=>{const name=sel.value;if(!name)return toast('请选择快照');scRun(()=>rc410ExportSnapshot(name));};row.appendChild(exp);const merge=document.createElement('button');merge.className='btn primary';merge.textContent='合并到本机';merge.disabled=list.disabled||!sel.value;merge.onclick=()=>{const name=sel.value;if(!name)return toast('请选择快照');scRun(()=>rc410MergeSnapshot(name));};row.appendChild(merge);sel.onchange=()=>{exp.disabled=list.disabled||!sel.value;merge.disabled=list.disabled||!sel.value;};body.appendChild(row);}
setInterval(()=>{if(davCfg.auto&&davChecked&&!syncBusy&&!davBusy&&!dirPending&&document.visibilityState!=='hidden')davRun(()=>davWrite(true),true);},60000);

// A single pending marker coalesces changes. Always re-read the latest snapshot.
let partialPing150=false;
async function partialIdleCheck150(){
 if(partialPing150||syncBusy||!syncState.partial150)return;
 if(partialSeen150!==scGeneration||waiting103||!scConnected||!scRemote?.row)return start103();
 partialPing150=true;
 try{
  const rows=await window.pmOffice.api.meta([SYNC_FILE]);
  if(rows.length===1&&rows[0].name===SYNC_FILE&&rows[0].ts===scRemote?.row?.rowts&&partialSeen150===scGeneration&&!waiting103)return;
 }catch(e){/* Full read reports an actual network or integrity error. */}
 finally{partialPing150=false}
 if(syncState.partial150&&!syncBusy&&!document.hidden&&!document.getElementById('syncModal')?.classList.contains('on'))return start103();
}
let activeUntil151=Date.now()+30000, nextPoll151=0;
function active151(){activeUntil151=Date.now()+30000}
window.addEventListener('pointerdown',active151,{passive:true});
window.addEventListener('keydown',active151);
window.addEventListener('pageshow',active151);
document.addEventListener('visibilitychange',active151);
setInterval(()=>{
 if(document.hidden||syncBusy||navigator.onLine===false||scMode!=='cloud')return;
 const now=Date.now();
 if(now<quickNext)return;
 if(syncState.partial150&&!lsStale&&!lite05Unsaved&&!document.getElementById('syncModal')?.classList.contains('on')){
  if(now>=partialNext150&&(partialSeen150!==scGeneration||waiting103||now>=partialFull150)&&!lite05ImportBusy&&!lite06ExportBusy&&!l6HasDraft()&&!rc45FormActive()&&!String(document.getElementById('nText')?.value||'').trim()){
   partialNext150=now+5000;partialFull150=now+15000;partialIdleCheck150()
  }
  return
 }
 if(waiting103&&!lite05ImportBusy&&!lite06ExportBusy&&!l6HasDraft()&&!rc45FormActive()&&!String(document.getElementById('nText')?.value||'').trim()){
   if(now>=nextPoll151){nextPoll151=now+5000;start103()}
   return
 }
 if(waiting103||!syncState.auto||!syncState.aligned)return;
 if(!syncState.pending102&&!scErr&&!wake104&&now<nextPoll151)return;
 nextPoll151=now+(now<activeUntil151?2000:5000);
 scPoll()
},500);
window.addEventListener('offline',()=>{if(syncState.auto&&scMode==='cloud'){wake104=true;paintSyncDot();renderSync()}});
window.addEventListener('online',resume104);
window.addEventListener('pageshow',e=>{if(e.persisted)resume104()});
document.addEventListener('visibilitychange',resume104);
window.addEventListener('focus',()=>{if(syncState.auto){if(Date.now()-quickFull>8000)resume104();else scPoll();}});

function backup(){ openBackup(); }

async function quickAdd(){
  /* 直接给可点的结果列表：以前要「先输入关键字 → 再输入序号」，候选挤在一行里 */
  const idx = await pickProject('');
  if(idx !== null) rc45Navigate(idx, true);
}

/* 项目选择器：列表可点、方向键上下、回车打开 */
function pickProject(kw0){
  return new Promise(resolve=>{
    const box = document.getElementById('pkModal');
    const q = document.getElementById('pkQ');
    const list = document.getElementById('pkList');
    let view = [], active = 0, done = false;

    const finish = v => {
      if(done) return; done = true;
      box.hidden = true;
      document.removeEventListener('keydown', onKey, true);
      box.onclick = null; list.onclick = null; q.oninput = null;
      resolve(v);
    };
    const paint = ()=>{
      const q2 = q.value.trim().toLowerCase();
      view = DATA.filter(r=>!q2 || (String(r.proj)+String(r.no)+String(r.city)).toLowerCase().indexOf(q2) >= 0).slice(0, 30);
      if(active >= view.length) active = Math.max(0, view.length-1);
      list.innerHTML = view.length
        ? view.map((r,i)=>
            '<button class="pkRow' + (i===active? ' on':'') + '" data-i="' + i + '" role="option">' +
              '<b>' + esc(r.proj) + '</b>' +
              '<span>' + esc(r.no) + (r.city? ' · ' + esc(r.city) : '') + '</span>' +
              '<em class="badge ' + (STAGE_CLASS[r.stage]||'b-work') + '">' + esc(r.stage) + '</em>' +
            '</button>').join('')
        : '<div class="pkEmpty">没有匹配的项目</div>';
    };
    const onKey = e=>{
      if(e.key === 'Escape'){ e.preventDefault(); finish(null); }
      else if(e.key === 'ArrowDown'){ e.preventDefault(); active = Math.min(active+1, view.length-1); paint(); }
      else if(e.key === 'ArrowUp'){ e.preventDefault(); active = Math.max(active-1, 0); paint(); }
      else if(e.key === 'Enter'){
        e.preventDefault();
        if(view[active]) finish(view[active].idx);
      }
    };

    box.hidden = false;
    q.value = kw0 || '';
    paint();
    box.onclick = e=>{ if(e.target === box) finish(null); };
    list.onclick = e=>{
      const row = e.target.closest('.pkRow');
      if(row) finish(view[+row.dataset.i].idx);
    };
    q.oninput = ()=>{ active = 0; paint(); };
    document.addEventListener('keydown', onKey, true);
    setTimeout(()=>{ try{ q.focus(); }catch(e){} }, 30);
  });
}

