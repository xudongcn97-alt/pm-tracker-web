/* ============ 拖拽上传 ============ */
const MAX_IMG_MB = 10;
const OK_IMG_TYPES = ['image/jpeg','image/png','image/webp','image/gif','image/bmp'];
const KIND_NAME = {sign:'验收单', equip:'设备清单', site:'现场记录'};

function dropZone(kind, label, n){
  return `<div class="dz" data-dz="${kind}" tabindex="0">
    <span class="pz">Ctrl+V 粘贴到这里</span>
    <div class="dzi">⤓</div>
    <div class="dzt">${label}${n? ` <span class="dzc">${n}</span>` : ''}</div>
    <div class="thumbs"></div>
  </div>`;
}
function sigOf(f){ return f.__sig || ((f.name||'') + '|' + (f.size||0)); }

/* 格式 / 空文件 / 体积校验 */
function checkFiles(files){
  const ok = [], errs = [];
  files.forEach(f=>{
    if(!OK_IMG_TYPES.includes(f.type)){ errs.push(f.name+'：格式不支持'); return; }
    if(!f.size){ errs.push(f.name+'：空文件'); return; }
    if(f.size > MAX_IMG_MB*1024*1024){
      errs.push(f.name+'：'+(f.size/1048576).toFixed(1)+'MB，超过 '+MAX_IMG_MB+'MB');
      return;
    }
    ok.push(f);
  });
  return {ok, errs};
}
function reportErrs(errs){
  if(!errs.length) return;
  const head = errs.slice(0,3).join('；');
  toast('未通过校验：'+head+(errs.length>3? ` 等 ${errs.length} 个文件`:''));
  console.warn('被拒文件', errs);
}

/* 拖拽绑定：进入/离开高亮，落下回调 */
const IS_TOUCH = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
/* A touch editor opens without stealing focus or summoning the keyboard. */
function pm149DesktopEditFocus(){
  return !IS_TOUCH && !matchMedia('(max-width:760px)').matches;
}
/* 微信内置浏览器 / 手机端判定：决定登录方式的主次（微信扫码只在电脑可用） */
const IS_WECHAT = /MicroMessenger/i.test(navigator.userAgent || '');
const IS_MOBILE = IS_TOUCH || /Android|iPhone|iPod|Windows Phone|Mobile/i.test(navigator.userAgent || '')
  || (window.innerWidth || 999) < 760;
function pickImages(cb){
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'image/*'; inp.multiple = true;
  inp.onchange = ()=>cb(Array.from(inp.files||[]));
  inp.click();
}
function setActiveDz(zone){
  const scope = zone.closest('#newModal') || zone.closest('#dBody') || document;
  document.querySelectorAll('.dz.active').forEach(z=>{
    const zs = z.closest('#newModal') || z.closest('#dBody') || document;
    if(zs === scope) z.classList.remove('active');
  });
  zone.classList.add('active');
}
function currentPasteZone(){
  const modal = document.getElementById('newModal');
  const drawer = document.getElementById('drawer');
  if(modal && modal.classList.contains('on')){
    return modal.querySelector('[data-dz].active') || modal.querySelector('[data-dz="site"]');
  }
  if(drawer && drawer.classList.contains('on')&&drawer.dataset.rc44Tab==='photos'){
    const z = drawer.querySelector('[data-dz].active') || drawer.querySelector('[data-dz="site"]');
    return z;
  }
  return null;
}
function bindDrop(el, onFiles){
  let depth = 0;
  el.addEventListener('click', ()=>{
    setActiveDz(el);
    if(IS_TOUCH||el.matches('#dBody .photoAdd150 [data-dz]')) pickImages(files=>{ if(files.length) onFiles(files, el); });
  });
  el.addEventListener('focus', ()=>setActiveDz(el));
  const on = ()=>el.classList.add('drag');
  const off = ()=>{ depth = 0; el.classList.remove('drag'); };
  el.addEventListener('dragenter', e=>{ e.preventDefault(); e.stopPropagation(); depth++; on(); });
  el.addEventListener('dragover', e=>{ e.preventDefault(); e.stopPropagation(); if(e.dataTransfer) e.dataTransfer.dropEffect='copy'; on(); });
  el.addEventListener('dragleave', e=>{
    e.preventDefault(); e.stopPropagation();
    depth--; if(depth<=0) off();
  });
  el.addEventListener('drop', e=>{
    e.preventDefault(); e.stopPropagation();
    off();
    const files = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
    if(!files.length){ toast('没有检测到文件，请拖入图片'); return; }
    onFiles(files, el);
  });
}
/* 把图片文件写进某个项目的某类影像 */
async function uploadToProject(r, kind, files, zone, auto){
  if(zone.classList.contains('busy')) return;      /* 防止连拖两次并发写入 */
  zone.classList.add('busy');
  try{
  const {ok, errs} = checkFiles(files);
  if(!ok.length){ reportErrs(errs); return; }
  /* 重复判定：同名同大小视为已存在 */
  let existing = new Set();
  try{
    const all = await idbAll();
    all.filter(o=>o.pkey===r.k).forEach(o=>{
      existing.add(o.sig || ((o.orig||o.name||'')+'|'+(o.size||0)));
    });
  }catch(e){}
  const dup = [], uniq = [], seen = new Set();
  ok.forEach(f=>{
    const g = sigOf(f);
    if(existing.has(g) || seen.has(g)){ dup.push(f); return; }
    seen.add(g); uniq.push(f);
  });
  if(!uniq.length){
    toast('这 '+dup.length+' 张已经添加过了，未重复上传');
    return;
  }
  let note = '';
  if(kind==='site' && !auto){
    const ans = await uiPrompt('给这批现场记录加个说明（可留空，留空则用文件名）',
      {title:'现场记录说明', label:'例：进场卸货 / 屏体安装完成 / 调试现场', placeholder:'可留空'});
    if(ans === null) return;
    note = (ans||'').trim();
  }
  const files137=new Map();let n = 0, fail = 0, idx = 0;
  for(const f of uniq){
    idx++;
    try{
      const o = await shrink(f);
      const nm = note? (uniq.length>1? note+' '+idx : note) : f.name.replace(/\.[^.]+$/,'');
      const photoId137=await idbAdd({pkey:r.k, kind, name:nm, orig:(f.__orig||f.name), size:f.size, sig:sigOf(f), data:o.data, ts:Date.now()});
      if(kind==='equip')files137.set(photoId137,f);
      n++;
    }catch(e){ fail++; }
  }
  await reloadImgs();
  refresh();
  setSaveState(true);
  try{ markSyncDirty(); }catch(e){}
  if(files137.size)window.Equipment137?.uploaded(r.k,files137);let msg = '已添加 '+n+' 张'+KIND_NAME[kind];
  if(dup.length) msg += '，跳过 '+dup.length+' 张重复';
  if(errs.length) msg += '，'+errs.length+' 个不合格';
  if(fail) msg += '，'+fail+' 张处理失败';
  toast(msg);
  } finally{
    zone.classList.remove('busy');
  }
}

/* 粘贴到新建表单的待提交列表 */
async function pasteToPending(kind, files){const target135=pending;
  const zone = document.querySelector('#newModal [data-dz="'+kind+'"]');
  if(zone && zone.classList.contains('busy')) return;
  if(zone) zone.classList.add('busy');
  try{
    const {ok, errs} = checkFiles(files);
    if(!ok.length){ reportErrs(errs); return; }
    const seen = new Set(pending[kind].map(p=>p.sig));
    let add = 0, dup = 0;
    for(const f of ok){
      const g = sigOf(f);
      if(seen.has(g)){ dup++; continue; }
      seen.add(g);
      try{
        const o = await shrink(f);
        if(pending!==target135)return;pending[kind].push({source136:kind==='equip'?f:null,data:o.data, name:f.name.replace(/\.[^.]+$/,''), sig:g, size:f.size, orig:(f.__orig||f.name)});
        add++;
      }catch(e){}
    }
    drawPending();
    let msg = '已粘贴 '+add+' 张'+KIND_NAME[kind];
    if(dup) msg += '，跳过 '+dup+' 张重复';
    if(errs.length) msg += '，'+errs.length+' 个不合格';
    toast(msg);
  } finally{
    if(zone) zone.classList.remove('busy');
  }
}

/* 把剪贴板里的图片文件改名成可读的名字 */
function wrapPasted(files){
  const d = new Date();
  const p = n => String(n).padStart(2,'0');
  const stamp = p(d.getHours())+p(d.getMinutes())+p(d.getSeconds());
  return files.map((f,i)=>{
    let ext = '.png';
    const m = (f.name||'').match(/\.[a-z0-9]+$/i);
    if(m) ext = m[0];
    const nm = '粘贴_'+stamp + (files.length>1? '_'+(i+1) : '') + ext;
    try{
      const nf = new File([f], nm, {type:f.type||'image/png', lastModified:Date.now()});
      nf.__sig = sigOf(f);      /* 用原图签名做重复判定 */
      nf.__orig = f.name || '';
      return nf;
    }
    catch(e){
      try{ f.__sig = sigOf(f); }catch(_){}
      return f;
    }
  });
}

/* 全局 Ctrl+V */
document.addEventListener('paste', async e=>{
  const dt = e.clipboardData;
  if(!dt) return;
  const files = [];
  Array.from(dt.items || []).forEach(it=>{
    if(it.kind === 'file' && /^image\//.test(it.type)){
      const f = it.getAsFile();
      if(f) files.push(f);
    }
  });
  if(!files.length) return;                 /* 普通文字粘贴不拦截 */
  const zone = currentPasteZone();
  if(!zone){ toast('先打开一个项目或点「新建项目」，再按 Ctrl+V 粘贴'); return; }
  e.preventDefault();
  const kind = zone.dataset.dz;
  const wrapped = wrapPasted(files);
  if(zone.closest('#newModal')){
    await pasteToPending(kind, wrapped);
  }else{
    const r = DATA.find(x=>x.k===curKey);
    if(!r){ toast('项目不存在或已被删除'); return; }
    setActiveDz(zone);
    await uploadToProject(r, kind, wrapped, zone, true);
  }
});

/* ============ 影像画廊 ============ */
let gallery103=[],observer103=null;
const previews103=new Map();
async function preview103(src){
 if(!src?.startsWith('data:image/'))return src;
 const k=await scHash(src);
 if(previews103.has(k))return previews103.get(k);
 const im=new Image();im.src=src;await im.decode();
 const ratio=Math.min(1,300/Math.max(im.naturalWidth,im.naturalHeight));
 if(ratio===1)return src;
 const canvas=document.createElement('canvas');
 canvas.width=Math.max(1,Math.round(im.naturalWidth*ratio));canvas.height=Math.max(1,Math.round(im.naturalHeight*ratio));
 const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
 ctx.drawImage(im,0,0,canvas.width,canvas.height);
 const preview=canvas.toDataURL('image/jpeg',.72);
 if(previews103.size>=100)previews103.delete(previews103.keys().next().value);
 previews103.set(k,preview);return preview
}
function lazy103(wrap){
 observer103?.disconnect();
 const images=wrap.querySelectorAll('figure[data-preview] img');
 const load=async el=>{
  const src=gallery103[el.closest('figure').dataset.preview];
  try{el.src=await thumb122(src)}catch{el.alt='图片暂不可用，点击重试'}
 };
 if(!window.IntersectionObserver){images.forEach(load);return}
 observer103=new IntersectionObserver(rows=>{for(const row of rows)if(row.isIntersecting){observer103.unobserve(row.target);load(row.target)}},{rootMargin:'120px'});
 images.forEach(el=>observer103.observe(el))
}

function gallery(items, label, rk){
  if(!items.length) return '';
  const head = `<div class="sec"${label==='设备清单'?' id="equipGallery137"':''}><h4><span class="hT">${label}</span><i class="hRule"></i><span class="secN">${items.length} 张</span></h4>`;
  return head + `<div class="gal">${items.map((x,i)=>`
      <figure class="gi" data-preview="${gallery103.push(x.src)-1}" data-cap="${rc149FigureLabel(i+1)}"
        data-deldyn="${x.del!==null? x.del : ''}" data-delfile="${x.file? esc(x.file) : ''}">
        <img loading="lazy" decoding="async" alt="${rc149FigureLabel(i+1)}">
        <button class="del" title="${x.raw?'从终端移除这张图':'删除这张图'}">×</button>
        <figcaption>${rc149FigureLabel(i+1)}</figcaption>
      </figure>`).join('')}</div>
    <div class="ghint">点击放大查看 · 每张图右上角 × 可删除${items.some(x=>x.raw)?'（原表影像仅从终端移除，源文件不动）':''}</div>
  </div>`;
}

/* ============ 抽屉 ============ */
let curKey = null;
/* 阶段步骤条：主链三步 + 维修侧枝。节点可点，切换后进度条带动画、当前节点脉冲 */
const MAIN_STEPS = ['跟进施工','已安装待验收','已完成'];
/* 下一步提示：标签与正文分开排，不在正文里堆「阶段 · 下一步：」这种重复前缀 */
function stageNextHTML(r){
  const d = r.lastDate? Math.max(0, daysBetween(r.lastDate, todayStr())) : null;
  let stay = (d!==null && d>0)? d : 0;
  let lab, tx;
  if(r.stage === '维修'){ lab = '下一步'; tx = '派师傅上门，修好后标记「已完成」'; }
  else if(r.stage === '已安装待验收'){ lab = '下一步'; tx = imgList(r,'sign').length?'核对验收单，确认完成':'跟进验收单并上传'; }
  else if(r.stage === '已完成'){ lab = '收尾'; tx = '可归档复盘；若门店报修，勾「维修过」并记一条维修进展'; stay = 0; }
  else if(r.sub === '施工'){ lab = '下一步'; tx = '完工后标记「已安装待验收」'; }
  else { lab = '下一步'; tx = '确认报价 / 订单，约进场时间'; }
  return '<i class="stpNxLab">' + lab + '</i>' +
    '<span class="stpNxTx">' + esc(tx) + '</span>' +
    (['已安装待验收','已完成'].includes(r.stage)?'<span class="stpNxStay">验收单 '+imgList(r,'sign').length+' 张</span>':'')+
    (stay? '<span class="stpNxStay">已停留 ' + stay + ' 天</span>' : '');
}
function stageStepperHTML(r){
  const isFix = r.stage === '维修';
  const idx = Math.max(0, MAIN_STEPS.indexOf(r.stage));
  const pct = isFix? 0 : (idx === 0? 8 : (idx === 1? 54 : 100));
  return '<div class="stepper" id="stagePick">' +
    '<div class="stpTrack"><i class="stpFill" style="width:'+pct+'%"></i></div>' +
    MAIN_STEPS.map((st,i)=>{
      const on = st === r.stage;
      const done = !isFix && i < idx;
      return '<button class="stp '+(on?'on':'')+' '+(done?'done':'')+'" data-set="'+st+'">' +
        '<span class="stpDot">'+(done? '✓' : (i+1))+'</span>' +
        '<span class="stpLab">'+st+'</span>' +
      '</button>';
    }).join('') +
    '<button class="stp stpFix '+(isFix?'on':'')+'" data-set="维修" title="售后/维修单">' +
      '<span class="stpDot">修</span><span class="stpLab">维修</span>' +
    '</button>' +
  '</div>';
}

function openDrawer(idx, focus){
  const r = DATA.find(x=>String(x.idx)===String(idx)); if(!r) return;
  const k = r.k;
  if(lgEdit){toast('请先保存或取消台账编辑');return;}
  if(rc45Excluded===k&&rc43Key!==k)return;
  if(ui.view!=='list'||!document.querySelector('#rows .row[data-open="'+r.idx+'"]')){rc45Navigate(r.idx,!!focus);return;}
  if(curKey&&curKey!==k&&rc45FormActive()){toast('请先保存或取消当前项目编辑');return;}
  if(curKey===k&&rc412Draft)return;
  if(curKey===k&&((infoEditKey===k&&document.getElementById('ieForm'))||(flowEditKey===k&&document.getElementById('flowInfoForm'))))return;
  liteRememberDraft();
  if(infoEditKey && infoEditKey !== k){
    toast('请先保存或取消当前的项目信息编辑');
    return;
  }
  curKey = k;
  document.getElementById('dTitle').textContent = r.proj;
  const dEd = document.getElementById('dEdit');
  if(dEd) dEd.onclick = ()=> document.getElementById('fxEdit')?.click();
  document.getElementById('dMeta').innerHTML = `
        ${r.repairTag?'<span class="badge b-fix">维修过</span>':''}
    <span>编号 ${esc(r.noLabel || r.no)}</span>
    <span>${esc(r.ptype||'—')} · ${esc(r.biz||'—')}</span>

    <span>安排 ${esc(r.date||'—')}</span>
    ${r.mergedCount>1?`<span style="color:var(--amber)">已合并 ${r.mergedCount} 条重复记录</span>`:''}`;
  /* v25 排版：状态 → 项目信息 → 流程信息 → 进展记录 → 追加进展 → 影像 → 危险操作
     进展默认只显示最近 5 条，更早的折叠，避免长历史把操作区顶出屏幕 */
  const shownFrom = Math.max(0, r.entries.length - 5);
  document.getElementById('dBody').innerHTML = `

    <div class="sec">

      ${stageStepperHTML(r)}
      <div class="stpNext" id="stpNext">${stageNextHTML(r)}</div>
      <div class="ghint">${
        r.override
          ? '已人工设定 · <a href="#" id="nReset" style="color:var(--accent);text-decoration:none">恢复自动识别</a>'
          : (r.stageFrom === 'auto'
              ? '自动识别 · 命中「'+esc(r.stageKey||'—')+'」· 原文「'+esc(String(r.stageHit||'').slice(0,20))+(String(r.stageHit||'').length>20?'…':'')+'」'
              : '源表初始阶段 · 暂无进展可识别，追加一条进展后会自动更新')
      }</div>
    </div>
    ${infoSectionHTML(r)}
    ${rc412PanelHTML(r)}
    ${liteProjectLedgerHTML(r)}
    <div class="sec">
      <h4><span class="hT">项目进展</span><i class="hRule"></i><span class="secN">${flowEntries(r).length} 条记录</span></h4>
      ${ribbon135(r)}<div class="qa">
        <div class="qaTop">
          <span class="qaT">记一条进展</span>
          <span class="qaH">回车即保存 · Shift+回车换行 · 日期可改</span>
        </div>
        <div class="qaRow">
          <div class="qaDateField"><input type="date" id="nDate" value="${todayStr()}" title="日期"></div>
          <textarea id="nText" rows="2" placeholder="例：与总包确认 11/22 进场" title="进展内容"></textarea>
          <label class="fixChk" title="勾选后这条标记为维修记录"><input type="checkbox" id="nFix"><span class="fixChkTxt">维修</span></label>
          <button class="btn primary sm" id="nSave">保存</button>
        </div>
      </div>
      ${timeline135(r)}
    </div>
    <div id="galWrap" class="photoContent150"></div>
    <div class="sec photoAdd150" aria-label="添加项目资料">
      <h4><span class="hT">添加资料</span><i class="hRule"></i></h4>
      <div class="dzRow">
        ${dropZone('sign','验收单', imgList(r,'sign').length)}
        ${dropZone('equip','设备清单', imgList(r,'equip').length)}
        ${dropZone('site','现场记录', imgList(r,'site').length)}
      </div>
      <div class="ghint">${IS_TOUCH
        ? '点选类别添加图片 · JPG/PNG/WEBP · 单张 ≤10MB'
        : '拖入图片即可；或点选类别后按 <b>Ctrl+V</b> 粘贴 · JPG/PNG/WEBP/GIF/BMP · 单张 ≤10MB'}</div>
    </div>
    <div class="dangerRow">
      <button class="btn sm danger" id="delProj">删除此项目</button>
    </div>
    `;
  group23(r);
  if(!rc44Mount(r,focus)){document.getElementById('drawer').classList.remove('on');curKey=null;return;}
  const more = document.getElementById('tlMore');
  if(more) more.onclick = ()=>{
    document.querySelectorAll('#dBody .tl .ev.hide').forEach(el=>el.classList.remove('hide'));
    more.remove();
  };
  /* 完整流程时间线：展开更早节点（全量重渲染） */
  const fm = document.querySelector('#dBody .ftlMore');
  if(fm) fm.onclick = ()=>{
    /* 只替换时间线部分，保留顶部 quickAdd 输入框 */
    const full = flowTimelineHTML(DATA.find(x=>x.k===k), 0);
    const tmp = document.createElement('div');
    tmp.innerHTML = full;
    const newFtl = tmp.querySelector('.ftl');
    const oldFtl = fm.closest('.sec').querySelector('.ftl');
    if(newFtl && oldFtl) oldFtl.replaceWith(newFtl);
    fm.remove();
    document.querySelectorAll('#dBody [data-delog]').forEach(el=>el.onclick=ev=>{ev.preventDefault();ev.stopPropagation();deleteLogEntry(el.dataset.delog,el.dataset.sig);});
  };
  document.getElementById('nSave').onclick = ()=>doSave(k);
  document.querySelectorAll('#dBody [data-delog]').forEach(el=>{
    el.onclick = ev=>{
      ev.preventDefault(); ev.stopPropagation();
      deleteLogEntry(el.dataset.delog, el.dataset.sig);
    };
  });
  /* 输入框里按回车等同点保存：少一次抬手 */
  const ntx = document.getElementById('nText');
  if(ntx){
    ntx.onkeydown = e=>{
      /* 回车 = 保存；Shift+回车 = 换行，便于写多行进展 */
      if(e.key === 'Enter' && !e.isComposing && !e.shiftKey){ e.preventDefault(); doSave(k); }
    };
    /* 随内容长高，最高 190px 后自己滚动 */
    ntx.oninput = ()=>{
      ntx.style.height = 'auto';
      ntx.style.height = Math.min(ntx.scrollHeight, 190) + 'px';
    };
  }
  /* 流程信息：折叠 + 就地编辑（统一走 bindFlowInfo） */
  bindFlowInfo(r);
  bindInfoSection(r);
  rc412Render(r);
  document.querySelectorAll('[data-lite-addkind]').forEach(b=>b.onclick=()=>liteOpenProjectLedger(r,b.dataset.liteAddkind));
  document.querySelectorAll('[data-lite-case]').forEach(b=>b.onclick=()=>open26(r,b.dataset.liteCase));
  document.getElementById('liteProjectAll').onclick=()=>liteOpenProjectLedger(r);
  const draft=liteProgressDrafts.get(k);if(draft){document.getElementById('nText').value=draft.text;if(draft.date)document.getElementById('nDate').value=draft.date;document.getElementById('nFix').checked=draft.fix;}
  document.querySelectorAll('#stagePick .stp').forEach(b=>{
    b.onclick = ()=>setStage(k, b.dataset.set);
  });
  const rst = document.getElementById('nReset');
  if(rst) rst.onclick = ev=>{
    if(ev) ev.preventDefault();
    if(infoEditKey||flowEditKey){toast('请先保存或取消当前编辑');return;}
    const _r = DATA.find(x=>x.k===k);
    stageKeysOf(_r).forEach(kk=>{ delete store.stage[kk]; });
    saveStore(); rebuild(); render();
    const rr = DATA.find(x=>x.k===k); if(rr) openDrawer(rr.idx);
    toast('已恢复自动识别阶段');
  };
  const dp = document.getElementById('delProj');
  if(dp) dp.onclick = ()=>openDelModal(k);
  renderGallery(r);
  const dz0 = document.querySelector('#dBody [data-dz="site"]');
  if(dz0)setActiveDz(document.getElementById('screen137')?document.querySelector('#dBody [data-dz="equip"]'):dz0);
  if(focus) setTimeout(()=>document.getElementById('nText')?.focus(), 100);
}
/* ============ 项目信息编辑 ============ */
let infoEditKey = null, infoDirty = false;
const INFO_FIELDS = [
  ['city','城市', 30, '如：上海'],
  ['sup','总包联系人', 120, '姓名 + 电话，如：张工 000-0000-0000'],
  ['addr','施工地址', 300, '商场地址 + 铺位号'],
  ['equip','设备清单', 600, '品牌型号、尺寸、箱体、音响、播放盒等'],
  ['fault','售后 / 故障', 300, '报修、维修、更换记录'],
  ['spare','备品', 200, '备用模组、数量、存放位置'],
  ['info','项目信息', 300, '屏体规格、开业时间、注意事项']
];
/* ---------- 项目字段统一落盘（弹窗与抽屉内联编辑共用） ---------- */
function commitProjectEdit(k, data){
  const r = DATA.find(x=>x.k===k);
  const keys = (r && r.aliasKeys && r.aliasKeys.length)? r.aliasKeys : [k];
  const orig = (r && r.origFields) || {};
  /* 撤销快照：只覆盖本次会碰的四个映射 */
  const snap = {
    rename: keys.map(kk=>[kk, (store.rename||{})[kk]]),
    brand:  keys.map(kk=>[kk, (store.brand||{})[kk]]),
    stage:  keys.map(kk=>[kk, (store.stage||{})[kk]]),
    repair: keys.map(kk=>[kk, (store.repair||{})[kk]]),
    fields: keys.map(kk=>[kk, JSON.parse(JSON.stringify((store.fields||{})[kk] || null))])
  };
  if(r && data.proj !== undefined && String(data.proj) !== String(r.proj)){
    store.rename = store.rename || {};
    keys.forEach(kk=>{ store.rename[kk] = data.proj; });
  }
  /* 品牌留空视为不改（清空会回落到源表，反而看不出效果） */
  const brand = String(data.brand === undefined ? '' : data.brand).trim();
  if(brand && brand !== ((r && r.brand) || '')){
    store.brand = store.brand || {};
    keys.forEach(kk=>{ store.brand[kk] = brand; });
  }
  /* 阶段：手动换过才冻结，没动就继续跟随进展推导 */
  const stVal = String(data.stage === undefined ? '' : data.stage);
  if(stVal && r && stVal !== r.stage){
    store.stage = store.stage || {};
    keys.forEach(kk=>{ store.stage[kk] = stVal; });
    if(stVal === '维修'){
      store.repair = store.repair || {};
      keys.forEach(kk=>{ store.repair[kk] = 1; });
    }
  }
  /* 其余字段：与源表一致就撤销覆盖，保证「改回去」是真的回退；
     没动过的字段不写覆盖，避免只打开一次就留下「已修改」 */
  const FIELDS = ['city','sup','addr','equip','fault','spare','info','ptype','date','biz'];
  store.fields = store.fields || {};
  keys.forEach(kk=>{
    const cur = Object.assign({}, store.fields[kk] || {});
    delete cur.contact;                       /* 旧版整段覆盖作废，拆成 sup/addr */
    FIELDS.forEach(f=>{
      if(!(f in data)) return;                /* 没传这个字段 → 不动 */
      const val = String(data[f] === undefined ? '' : data[f]);
      if(orig[f] !== undefined){
        if(val !== String(orig[f])) cur[f] = val; else delete cur[f];
      }else{
        /* 源表没有这一列（城市/类型/日期）：只有真的改了才写 */
        if(val !== String((r && r[f]) || '')){
          if(val === '') delete cur[f]; else cur[f] = val;
        }
      }
    });
    if(Object.keys(cur).length) store.fields[kk] = cur;
    else delete store.fields[kk];
  });
  return snap;
}

/* ---------- 抽屉内的编辑卡片 ---------- */
/* 多行字段按内容自适应高度：售后/故障这种长文本不再被 54px 截断 */
function autosizeIe(){
  document.querySelectorAll('.ieForm textarea').forEach(el=>{
    el.style.height = 'auto';
    const compact = el.closest('#ieForm');
    const floor = compact ? (matchMedia('(max-width:740px)').matches ? 38 : 34) : 54;
    el.style.height = Math.ceil(Math.min(260, Math.max(floor, compact && !el.value ? floor : el.scrollHeight + 2))) + 'px';
  });
}

/* 就地保存/取消后重开详情：保留滚动位置，不把人甩回顶部 */
function reopenDrawerKeepScroll(k){
  const b = document.getElementById('dBody');
  const keep = b ? b.scrollTop : 0;
  const r = DATA.find(x=>x.k===k);
  if(r) openDrawer(r.idx);
  const b2 = document.getElementById('dBody');
  if(b2) b2.scrollTop = keep;
}

function inlineEditHTML(r){
  const opt = (list, cur) => list.map(v=>`<option value="${esc(v)}"${String(cur||'')===v?' selected':''}>${esc(v)}</option>`).join('');
  /* 下拉选项直接复用新建弹窗里那份，避免两处各写一遍以后不同步 */
  const listOf = sel => {
    const el = document.querySelector('#newModal ' + sel);
    return el ? [...el.options].map(o=>o.value) : [];
  };
  const f = (id, label, val, ph, wide, tag) => `<label class="ieF${wide?' '+wide:''}"><span>${label}</span>${
    tag==='ta' ? `<textarea id="${id}" placeholder="${ph||''}" rows="1">${esc(val||'')}</textarea>`
    : `<input id="${id}" value="${esc(val||'')}" placeholder="${ph||''}" autocomplete="off">`}</label>`;
  const m = r.meta || {};
  return `<div class="ieForm" id="ieForm">
    <div id="iePasteMount150"></div>
    <div class="ieColumns149">
    <section class="ieGrid iePriority149 ov150Core" aria-labelledby="ieTitleSupport149">
      <div class="ieGroupTitle fw" id="ieTitleSupport149">现场与联系</div>
      ${f('ie_addr','施工地址', r.addr, '省市区 + 商场 + 铺位号', 'fw', 'ta')}
      ${f('ie_sup','总包联系人', r.sup, '姓名和电话', 'ieWide ieMobileFull', 'ta')}
      ${f('ie_owner','安装负责人', r.owner, '未指派', 'ieWide ieMobileFull')}
      <label class="ieF"><span>计划进场</span><input type="date" id="ie_planStart" value="${esc(m.planStart||'')}"></label>
      <label class="ieF"><span>计划完成</span><input type="date" id="ie_planEnd" value="${esc(m.planEnd||'')}"></label>
      ${f('ie_shipper','发货人', m.shipper150, '姓名或发货联系人', 'ieWide ieMobileFull')}
      <label class="ieF fw"><span>流程备注</span><textarea id="ie_flowNote" rows="1" placeholder="待确认事项、施工备注">${esc(m.note||'')}</textarea></label>
    </section>
    <section class="ieGrid ieSupport149" aria-labelledby="ieTitleCore149">
      <div class="ieGroupTitle fw" id="ieTitleCore149">项目资料与状态</div>
      ${f('ie_proj','项目名称', r.proj, '品牌 + 门店 / 商场', 'fw')}
      <label class="ieF"><span>当前阶段</span><select id="ie_stage">${opt(STAGES, r.stage)}</select></label>
      <label class="ieF"><span>子状态</span><select id="ie_sub" ${r.stage==='跟进施工'?'':'disabled title="仅「跟进施工」阶段可用"'}>${SUB_STAGES.map(v=>`<option value="${v}"${(r.sub||'跟进')===v?' selected':''}>${v}</option>`).join('')}</select></label>
      <label class="ieF"><span>安排时间</span><input type="date" id="ie_date" value="${esc(r.date||'')}"></label>
      ${f('ie_district','区县', m.area150?.address===String(r.addr||'').trim()?m.area150.district:'', '如：浦东新区', '')}
      ${f('ie_brand','品牌', r.brand, '品牌名')}
      ${f('ie_city','城市', r.city, '如：上海')}
      <label class="ieF"><span>产品类型</span><select id="ie_ptype">${opt(listOf('#fPtype'), r.ptype)}</select></label>
      <label class="ieF"><span>业务类型</span><select id="ie_biz">${opt(listOf('#fBiz'), r.biz)}</select></label>
      ${f('ie_equip','设备清单', r.equip, '型号、尺寸、数量…', 'ieWide ieMobileFull', 'ta')}
      ${f('ie_fault','售后/故障', r.fault, '故障现象、更换记录…', 'ieWide ieMobileFull', 'ta')}
      ${f('ie_spare','备品', r.spare, '留在门店的备用件', 'ieThird ieMobileFull', 'ta')}
      ${f('ie_info','项目信息', r.info, '屏体规格、开业时间等', 'ieTwoThirds ieMobileFull', 'ta')}
    </section>
    </div>
    <div class="ieActs">
      <button class="btn primary sm" id="ieSave">保存修改</button>
      <button class="btn sm" id="ieCancel">取消</button>
      <span class="hint">Esc 取消 · Ctrl/⌘+Enter 保存</span>
    </div>
  </div>`;
}

async function saveInlineEdit(k){
  const r = DATA.find(x=>x.k===k);
  if(!r){ toast('项目不存在或已被删除'); {const was113=DATA.find(x=>x.k===k)?.stage;rebuild();if((wrote)&&was113&&was113!=="已完成"&&DATA.find(x=>x.k===k)?.stage==="已完成")burst113();} render(); return; }
  const v = id => ((document.getElementById(id)||{}).value || '').trim();
  const proj = v('ie_proj');
  if(!proj){ toast('请填写项目名称'); const el=document.getElementById('ie_proj'); if(el) el.focus(); return; }
  /* 同名会被合并成一条，先拦住 */
  if(normName(proj) !== normName(r.proj)){
    const dup = DATA.find(x=>x.k!==k && normName(x.proj)===normName(proj));
    if(dup){ toast('已有同名项目「' + dup.proj + '」，改名后会被合并；请换一个名字'); return; }
  }

  const next = {
    proj, date: v('ie_date'), stage: v('ie_stage'),
    ptype: v('ie_ptype'), biz: v('ie_biz'),
    brand: v('ie_brand'), city: v('ie_city'), sup: v('ie_sup'),
    addr: v('ie_addr'), equip: v('ie_equip'), fault: v('ie_fault'),
    spare: v('ie_spare'), info: v('ie_info')
  };
  const m0 = r.meta || {};
  const nextFlow = {
    owner: v('ie_owner'), shipper150: v('ie_shipper'),
    sub: v('ie_sub') || '',
    planStart: v('ie_planStart'),
    planEnd: v('ie_planEnd'),
    note: v('ie_flowNote')
  };
  if(nextFlow.planStart && nextFlow.planEnd && nextFlow.planStart > nextFlow.planEnd){
    toast('计划进场不能晚于计划完成'); return;
  }

  /* 一点没改就别写盘 */
  const nrm = t => String(t === undefined || t === null ? '' : t)
    .replace(/\r\n/g, '\n').replace(/[ \t\u3000]+/g, ' ').trim();
  const baseSame = Object.keys(next).every(f=> nrm(r[f]) === nrm(next[f]));
  const previousDistrict=m0.area150?.address===String(r.addr||'').trim()?String(m0.area150.district||''):'';
  const enteredDistrict=v('ie_district');
  const district=next.addr?(next.addr!==String(r.addr||'').trim()&&enteredDistrict===previousDistrict?overviewRegion150(next.addr).district:enteredDistrict):'';
  const areaChanged=district!==previousDistrict||!!district&&next.addr!==String(r.addr||'').trim();
  const flowSame = !areaChanged && nrm(m0.shipper150)===nrm(nextFlow.shipper150) && nrm(r.owner) === nrm(nextFlow.owner)
    && (next.stage !== '跟进施工' || nrm(r.sub || '跟进') === nrm(nextFlow.sub || '跟进'))
    && nrm(m0.planStart) === nrm(nextFlow.planStart)
    && nrm(m0.planEnd) === nrm(nextFlow.planEnd)
    && nrm(m0.note) === nrm(nextFlow.note);
  if(baseSame && flowSame){
    infoEditKey = null; infoDirty = false;
    reopenDrawerKeepScroll(k);
    toast('没有检测到修改');
    return;
  }

  /* 把信息字段整组清空属于破坏性操作：确认一次，并列出具体清掉哪几项 */
  const willClear = INFO_FIELDS
    .filter(([f])=> !next[f] && String(r[f]||'').trim())
    .map(([,label])=> label);
  const allEmpty = INFO_FIELDS.every(([f])=> !next[f]);
  if(allEmpty && willClear.length){
    const ok = await uiConfirm(
      '这次保存会清空 ' + willClear.length + ' 项：' + willClear.join('、') + '。\n\n清空后在本机生效，可用提示条上的「撤销」找回。',
      {title:'清空项目信息', okText:'清空', cancelText:'取消', danger:true});
    if(!ok) return;
  }

  const snap = commitProjectEdit(k, next);
  const metaKeys = r.aliasKeys || [k];
  const metaSnap = metaKeys.map(kk => [kk, store.meta && Object.prototype.hasOwnProperty.call(store.meta, kk) ? Object.assign({}, store.meta[kk]) : undefined]);
  if(!flowSame){
    store.meta = store.meta || {};
    const metaPatch = {
      owner: nextFlow.owner,
      shipper150: nextFlow.shipper150,
      ...(areaChanged?{area150:district?{district,address:next.addr}:null}:{}),
      planStart: nextFlow.planStart,
      planEnd: nextFlow.planEnd,
      note: nextFlow.note
    };
    if(next.stage === '跟进施工'){
      metaPatch.sub = nextFlow.sub || '跟进';
      metaPatch.subManual = 1;
    }
    metaKeys.forEach(kk=>{ store.meta[kk] = Object.assign({}, store.meta[kk]||{}, metaPatch); });
  }
  const wrote = saveStore();
  infoEditKey = null; infoDirty = false;
  rebuild(); render();
  reopenDrawerKeepScroll(k);
  toast((!wrote
    ? '已更新（仅本次会话，刷新会丢）'
    : (lsStale ? '已更新，但没写进本地存储：可能另一个窗口同时改过，请刷新后重试' : '项目已更新')
  ), {label:'撤销', fn:()=>{
    snap.rename.forEach(([kk,vv])=>{ if(vv===undefined) delete (store.rename||{})[kk]; else store.rename[kk] = vv; });
    snap.brand.forEach(([kk,vv])=>{ if(vv===undefined) delete (store.brand||{})[kk]; else store.brand[kk] = vv; });
    snap.stage.forEach(([kk,vv])=>{ if(vv===undefined) delete (store.stage||{})[kk]; else store.stage[kk] = vv; });
    (snap.repair||[]).forEach(([kk,vv])=>{ if(vv===undefined) delete (store.repair||{})[kk]; else { store.repair = store.repair || {}; store.repair[kk] = vv; } });
    snap.fields.forEach(([kk,vv])=>{ if(vv===null) delete (store.fields||{})[kk]; else store.fields[kk] = vv; });
    metaSnap.forEach(([kk,vv])=>{ if(vv===undefined) delete (store.meta||{})[kk]; else { store.meta = store.meta || {}; store.meta[kk] = vv; } });
    saveStore(); rebuild(); render();
    reopenDrawerKeepScroll(k);
    toast('已撤销修改');
  }});
}

function rows23(cells){
 const missing=[],filled=[];
 for(const [label,value,wide,action] of cells){
  const text=String(value??'');
  if(!text.trim()){missing.push('<dt>'+esc(label)+'</dt>');continue}
  filled.push({label,text,wide,action});
 }
 let paired=false;
 const rows=filled.map(({label,text,wide,action},i)=>{
  const half=paired||(!wide&&i+1<filled.length&&!filled[i+1].wide);
  paired=half&&!paired;
  const cls=half?'pair23':'full23'+(text.length>16||text.includes('\n')?' long24':'');
  return '<div class="'+cls+'"><dt>'+esc(label)+'</dt><dd>'+esc(text)+(action||'')+'</dd></div>';
 });
 if(missing.length)rows.push('<div class="full23 missing28">'+missing.join('')+'<dd>未填写</dd></div>');
 return '<dl class="rows23">'+rows.join('')+'</dl>';
}
function has136(v){return String(v??'').trim().length>0}
function display136(label,value,empty='',kind=''){
 const ok=has136(value);
 if(!ok&&!empty)return '';
 const phone=kind==='person'&&ov150PhoneOf(value);
 if(kind==='person'&&(phone||String(value||'').length>9))kind+=' longPerson';
 const dial=phone?' <a class="telLink" href="tel:'+phone+'">拨号</a>':'';
 return '<div class="pm136Field '+kind+'"><dt>'+label+'</dt><dd'+(ok?'':' class="pm136Empty"')+'>'+esc(String(ok?value:empty))+dial+'</dd></div>';
}
/* Address components stay separate from contact text. No location lookup or network. */
function overviewRegion150(value){
 const raw=String(value||'').trim().replace(/^(?:中国|中华人民共和国)\s*/,'');
 const province=/^(?:内蒙古|广西|西藏|宁夏|新疆)(?:壮族|回族|维吾尔)?自治区\s*|^[\u4e00-\u9fff]{2,5}省\s*/;
 let text=raw.replace(province,'');
 const municipal=text.match(/^(北京|上海|天津|重庆)(?:市)?(?=[\s\u4e00-\u9fff]|$)/);
 let city='',district='';
 if(municipal){city=municipal[1];text=text.slice(municipal[0].length);}
 else{
  const explicit=text.match(/^([\u4e00-\u9fff]{2,14}?)(市|自治州|地区|盟)(?!中心|场|民|内|政|区号)/);
  const common=text.match(/^(哈尔滨|乌鲁木齐|呼和浩特|石家庄|郑州|杭州|宁波|温州|绍兴|南京|苏州|无锡|常州|合肥|芜湖|济南|青岛|深圳|广州|东莞|佛山|珠海|惠州|福州|厦门|泉州|成都|绵阳|武汉|长沙|南昌|南宁|桂林|昆明|贵阳|西安|兰州|银川|西宁|拉萨|沈阳|大连|长春|海口|三亚)(?=[\s\u4e00-\u9fff]|$)/);
  const m=explicit||common;
  if(m){city=m[1]+(explicit&&explicit[2]!=='市'?explicit[2]:'');text=text.slice(m[0].length);}
 }
 text=text.replace(/^[\s，,]+/,'');
 if(city||!province.test(raw)){
  const d=text.match(/^([\u4e00-\u9fff]{2,12}?(?:自治县|新区|开发区|工业园区|区|县|旗|市))(?!域|民|内|政|中心|场)/);
  if(d&&!/(?:商场|大厦|园区内|路|街|镇|村|店铺)/.test(d[1]))district=d[1];
 }
 return {city,district};
}
function overviewAddressLike150(text){
 if(!/(?:路|街|巷|道|弄|号|楼|层|室|铺|大厦|广场|店铺)/.test(text))return false;
 const region=overviewRegion150(text);
 return !!(region.city||region.district)&&!/^(?:收货人|电话|手机|快递|运单|物流|备注)/.test(text);
}
function splitOverviewAddressContact150(input){
 const phone='(?:1[3-9]\\d{9}|0\\d{2,3}[-－]\\d{7,8})';
 const person='[\u4e00-\u9fff]{2,4}';
 const isName=t=>!/(?:地址|门店|收货|电话|送达|快递|物流|到货|进场|联系|商场|广场|大厦|安装|附近|旁边|号楼|南门|北门|西门|东门|[栋室铺层店]$)/.test(t);
 const clean=t=>t.replace(/^\s*(?:(?:项目|施工|收货|收件|安装|现场|送货|到货)?地址)\s*[:：]\s*/,'');
 const head=new RegExp('^('+person+')\\s*('+phone+')[\\s，,；;。]+(.+)$');
 const phFirst=new RegExp('^('+phone+')\\s*[,，]?\\s*('+person+')[\\s，,；;。]+(.+)$');
 const tail=new RegExp('^(.+?)[\\s，,；;。]+('+person+')[\\s，,]*('+phone+')$');
 const tailName=new RegExp('^(.+?)[，,；;。]+\\s*('+person+')$');
 const barePhone=new RegExp('^'+phone+'$');
 const pair=new RegExp('^(?:('+person+')\\s*[,，]?\\s*('+phone+')|('+phone+')\\s*[,，]?\\s*('+person+'))$');
 const chunks=input.split('\n');
 const result=[]; let foundExplicit=false;
 for(let i=0;i<chunks.length;i++){
  const s=chunks[i].trim();
  const m=s.match(head);
  if(m&&isName(m[1])&&overviewAddressLike150(clean(m[3]))){result.push('收货人：'+m[1]+' '+m[2],m[3]);foundExplicit=true;continue;}
  const second=s.match(phFirst);
  if(second&&isName(second[2])&&overviewAddressLike150(clean(second[3]))){result.push('收货人：'+second[2]+' '+second[1],second[3]);foundExplicit=true;continue;}
  const t=s.match(tail);
  if(t&&isName(t[2])&&overviewAddressLike150(clean(t[1]))){result.push(t[1],'收货人：'+t[2]+' '+t[3]);foundExplicit=true;continue;}
  const n=s.match(tailName),next=chunks[i+1]?.trim()||'';
  if(n&&isName(n[2])&&barePhone.test(next)&&overviewAddressLike150(clean(n[1]))){result.push(n[1],'收货人：'+n[2]+' '+next);foundExplicit=true;i++;continue;}
  result.push(chunks[i]);
 }
 const locations=result.filter(s=>overviewAddressLike150(clean(s)));
 if(!foundExplicit&&locations.length===1&&!result.some(s=>/^\s*(?:[👤]\s*)?(?:总包|收件人|收货人|联系人)\s*[:：]/u.test(s))){
  const matches=result.map((s,i)=>[s.trim().match(pair),i]).filter(([m])=>m&&isName(m[1]||m[4]));
  if(matches.length===1){
   const [m,i]=matches[0];result[i]='收货人：'+(m[1]||m[4])+' '+(m[2]||m[3]);
  }else if(!matches.length){
   const names=result.map((s,i)=>[s.trim(),i]).filter(([s])=>/^[\u4e00-\u9fff]{2,4}$/.test(s)&&isName(s));
   const phones=result.map((s,i)=>[s.trim(),i]).filter(([s])=>barePhone.test(s));
   if(names.length===1&&phones.length===1&&result.filter(x=>x.trim()).length===3){
    result[names[0][1]]='收货人：'+names[0][0]+' '+phones[0][0];result[phones[0][1]]='';
   }
  }
 }
 return result.join('\n');
}

/* Dictation does not require punctuation or a prescribed field order. */
function overviewDictation150(raw){
 const address='(?:(?:施工|项目|安装|现场|收货|收件|送货|到货)?地址)';
 const marker=new RegExp('^'+address+'\\s*[:：]?\\s*(?:(?:在|是|为)\\s*)?(.+)$');
 const namedPhone='[\u4e00-\u9fff]{2,4}\\s*(?:1[3-9]\\d{9}|0\\d{2,3}[-－]\\d{7,8})';
 const prefix=new RegExp('^('+namedPhone+')\\s*(?='+address+')');
 const small='(?:\\d{1,2}|[一二两三四五六七八九十]{1,3})';
 const day=small+'\\s*[号日]', month=small+'\\s*月\\s*';
 const date='(?:(?:\\d{4}\\s*年\\s*)?(?:'+month+')?'+day+'|\\d{4}-\\d{1,2}-\\d{1,2}|今天|明天|后天)';
 const monthDay='(?:(?:\\d{4}\\s*年\\s*)?'+month+day+'|\\d{4}-\\d{1,2}-\\d{1,2})';
 const event='(?:(?:计划|预计|左右|大概)\\s*)?(?:进场|到货|安装|开工|送达)';
 const separator=new RegExp('[，,、；;。 \\t]+(?='+date+'\\s*'+event+')','g');
 const joinedDate=new RegExp('([号栋室楼层铺])(?='+monthDay+'\\s*'+event+')','g');
 const joinedEvent=new RegExp('(进场|到货|送达)(?='+date+'\\s*'+event+')','g');
 const addressEdge=new RegExp('[，,；;。\\s]+(?='+address+'(?:[:：在是为\\s]|[\u4e00-\u9fff]))','g');
 const phoneEdge=new RegExp('[，,；;。]+\\s*(?='+namedPhone+'(?:[，,；;。\\s]|$))','g');
 return raw.split('\n').map(line=>{
  // Keep a labeled free-text note and corrections intact for the existing ambiguity checks.
  if(/^(?:[📝]\s*)?(?:流程备注|备注|附言)\s*[:：]/u.test(line.trim())||/(?:说错|写错|不对|不是|改成|改为|改到|别填|不要填|先别用|不确定|待确认|暂定|不用填|或者|二选一)/.test(line))return line;
  if(!new RegExp(date+'\\s*'+event).test(line))return line;
  const marked=line.match(new RegExp(address+'\\s*[:：]?\\s*(?:(?:在|是|为)\\s*)?(.+)'));
  const addressPart=marked?.[1]||line;
  if(!overviewAddressLike150(addressPart))return line;
  const s=line.trim().replace(prefix,'$1\n').replace(addressEdge,'\n')
   .replace(phoneEdge,'\n').replace(separator,'\n').replace(joinedDate,'$1\n').replace(joinedEvent,'$1\n');
  return s.split('\n').map(piece=>{
   const m=piece.trim().match(marker);
   return m&&overviewAddressLike150(m[1])?'地址：'+m[1].trim():piece.trim();
  }).join('\n');
 }).join('\n');
}

/* Project overview paste utility. No network and no clipboard permission required. */
function parseOverviewPaste149(raw){
 const out={}, rest=[], ambiguous=new Set(), options={};
 const tags={
  project:'项目名称|项目名|工程名称|项目',
  address:'施工地址|项目地址|安装地址|现场地址|收货地址|收件地址|送货地址|到货地址|地址',
  person:'到货收货人|收货联系人|收货人|收件人|签收人|总包联系人|总包|现场联系人|联系人',
  owner:'安装负责人|项目负责人|施工负责人|负责人|负责',
  shipper:'发货联系人|发货人|寄件人',
  phone:'收货人电话|收件人电话|收货电话|收件电话|收件手机号|收货手机号|手机号码|手机|电话|联系电话|座机',
  carrier:'快递公司|物流公司|承运商',bill:'快递单号|物流单号|运单号码|运单号|快递号|单号',
  courier:'快递员电话|快递电话|物流电话|司机电话',eta:'预计到货|到货时间|到货日期',
  note:'流程备注|备注|附言'
 };
 const labels=Object.fromEntries(Object.entries(tags).flatMap(([k,v])=>v.split('|').map(n=>[n,k])));
 const tokens=Object.keys(labels).sort((a,b)=>b.length-a.length).join('|');
 const ticket=typeof repairImport150==='function'?repairImport150(raw):{text:String(raw??''),notes:[]};
 const input=splitOverviewAddressContact150(overviewDictation150(ticket.text.replace(/\r\n?/g,'\n').replace(/[Ａ-Ｚａ-ｚ０-９]/g,c=>String.fromCharCode(c.charCodeAt(0)-0xFEE0)).replace(/[\u00a0\u3000]/g,' ')));
 // Delimit only recognizable field or schedule clauses, not ordinary address commas.
 const spoken='(?:收货地址|收件地址|项目地址|施工地址|安装地址|现场地址|到货地址|收货人|收件人|总包联系人|总包|联系人|安装负责人|项目负责人|负责人|负责|发货联系人|发货人|寄件人|收货电话|收件电话|快递电话|快递单号|运单号|物流单号)';
 const schedule='(?:(?:\\d{1,4}年)?(?:\\d{1,2}月)?\\d{1,2}[号日]|\\d{4}-\\d{1,2}-\\d{1,2}|明天|后天|本周[一二三四五六日天]|下周[一二三四五六日天])[^，,；;。\\n]{0,24}(?:进场|到货|安装|送达|验收)';
 const field=new RegExp('^('+tokens+')(?:[ \\t]*[:：][ \\t]*|[ \\t]+)(.+)$');
 const oralField=new RegExp('^('+spoken+')(?:是|为)(.+)$');
 const compactBill=/^(快递单号|运单号|物流单号)\s*([A-Z]{1,5}\d{8,24})[。.]?$/i;
 const splitLine=new RegExp('([\\t ，,；;。]+)(?=(?:(?:'+tokens+')\\s*[:：]|'+spoken+'(?:是|为)|'+schedule+'))','g');
 const stripGlyph=t=>t.replace(/^[\s•·▪]*(?:[📍👤🛠📅🖥📝📦☎📞][\uFE0E\uFE0F]?\s*)?/u,'');
 const repeatedAddress=/(.+?(?:省|市|区|县|路|街|道|号|楼).+?)(?=(?:项目地址|施工地址|收货地址|收件地址|地址)\s*[:：])/;
 // Some old address fields stored a project heading, address and contact on one line.
 const legacyHeading=/^([^：:，,；;。]{2,50}?)[ \t]+(?=(?:项目地址|施工地址|收货地址|收件地址|地址)\s*[:：])/;
 const split=input.split('\n').flatMap(line=>{
  const t=stripGlyph(line), m=t.match(legacyHeading);
  if(m&&!overviewAddressLike150(m[1])&&overviewAddressLike150(t.slice(m[0].length).replace(/^[^：:]+[:：]\s*/,'')))return [m[1],t.slice(m[0].length)];
  return [t];
 }).map(t=>{
  if(!(field.test(t)||oralField.test(t)))return t;
  return labels[t.match(field)?.[1]||t.match(oralField)?.[1]]==='address'
   ?t.replace(repeatedAddress,'$1\n').replace(splitLine,'\n')
   :t.replace(splitLine,'\n');}).join('\n');
 const correction=/(?:不是|不对|说错了?|写错了?|改(?:成|为|到)|(?:还)?不确定|待确认|暂定|先别用|别填|不要填|不用填|或者|二选一)/;
 const correctionKeys={address:/地址|地点/,person:/收[货件]人|签收人|总包/,owner:/负责人|负责/,shipper:/发货联系人|发货人|寄件人/,phone:/收[货件].{0,2}(?:电话|手机)/,bill:/单号/,courier:/(?:快递|司机).{0,2}电话/};
 const held=new Set();
 const phone=/(?:\+?86[ -]?)?(?:1[3-9](?:[ -]?\d){9}|0\d{2,3}-\d{7,8})(?!\d)/;
 function add(k,val,label){
  val=val.trim();
  if(!val)return;
  if(!options[k])options[k]=[];
  if(!options[k].some(x=>x.value.replace(/\s+/g,'')===val.replace(/\s+/g,''))) options[k].push({value:val,label});
 }
 const freeContact=[],adjacentPhones=[],genericContacts=[];
 let previousAddress=null, previousPerson='';
 for(const s0 of split.split('\n')){
  const s=s0.trim();
  if(!s){previousAddress=null;previousPerson='';continue;}
  const prior=previousAddress;
  const priorPerson=previousPerson;
  previousAddress=null;previousPerson='';
  const m=s.match(field)||s.match(oralField)||s.match(compactBill);
  if(m){
   const k=labels[m[1]], val=(k==='note'?m[2]:m[2].replace(/[。；]+$/,'')).trim(), tel=val.match(phone);
   if(k!=='note'&&correction.test(val)){
    held.add(k);if(k==='person'&&tel)held.add('phone');rest.push(s);continue;
   }
   if(k==='address'){
    const tail=val.match(/^(.+?)[。；;]\s*([\u4e00-\u9fff]{2,4})\s*((?:1[3-9]\d{9}|0\d{2,3}-\d{7,8}))$/);
    add('address',tail?tail[1]:val,m[1]);
    if(options.address?.length===1)previousAddress=options.address[0];
    if(tail){
     const text=tail[2]+' '+tail[3];freeContact.push({i:rest.length,contact:[text,tail[2],tail[3]]});rest.push(text);
    }
   }else if(m[1]==='联系人'||m[1]==='现场联系人'){
    genericContacts.push({val,tel,i:rest.length});rest.push(s);
    previousPerson=tel?'':val;
   }else if(k==='person'&&tel&&tel.index>0){
    add('person',val.slice(0,tel.index).replace(/[，,\s]+$/,''),m[1]);
    add('phone',tel[0],'收货电话');
    const tail=val.slice(tel.index+tel[0].length).replace(/^[，,\s]+/,'');
    if(tail)rest.push(tail);
   }else if(k==='phone'&&!/^收[件货]/.test(m[1])){
    // A generic phone is only paired with the immediately preceding named recipient in a single address block.
    if(priorPerson&&tel&&tel[0]===val)adjacentPhones.push({i:rest.length,person:priorPerson,value:val});
    rest.push(s);
   }else if(k==='bill' && !/^[A-Z0-9][A-Z0-9 -]{4,38}$/i.test(val))rest.push(s);
   else if(k==='note')rest.push(val);
   else{
    add(k,val,m[1]);
    if(k==='person')previousPerson=val;
   }
   continue;
  }
  if(correction.test(s)){
   for(const [k,re] of Object.entries(correctionKeys))if(re.test(s)){held.add(k);if(k==='person')held.add('phone');}
   rest.push(s);continue;
  }
  const courier=s.match(/^(?:快递单号(?:外)?加)?(?:快递员?电话|物流电话|司机电话)\s*[:：]?\s*(1[3-9]\d{9})$/);
  if(courier){add('courier',courier[1],'快递电话');continue;}
  const tracking=s.match(/^(顺丰|京东物流|中通|圆通|申通|韵达|极兔|德邦|跨越速运|邮政|EMS)\s*[:：]?\s*([A-Z]{0,5}\d{8,24}[A-Z]?)$/i);
  if(tracking){add('carrier',tracking[1],'快递公司'); add('bill',tracking[2],'运单号');continue;}
  if(/^(?:SF|JD|JT|YT|STO|ZTO|YTO|YD|DB|KY|EMS)\d{8,24}$/i.test(s)){add('bill',s,'运单号');continue;}
  if(overviewAddressLike150(s)){add('address',s,'地址');if(options.address?.length===1)previousAddress=options.address[0];continue;}
  if(prior && /^(?:[A-Z]\d{1,6}(?:铺|店|室)?|\d{1,4}(?:楼|层|室|铺|号楼|单元|栋|座|F)[\u4e00-\u9fffA-Z0-9、 -]{0,25})$/i.test(s)){
   prior.value+=' '+s;previousAddress=prior;continue;
  }
  const contact=s.match(/^([\u4e00-\u9fff]{2,4})[ ,，]+((?:\+?86[ -]?)?1[3-9]\d{9})$/);
  if(contact){freeContact.push({i:rest.length,contact});}
  rest.push(s);
 }
 if(genericContacts.length===1&&options.address?.length===1&&!options.person?.length&&!freeContact.length&&!held.has('person')){
  const {val,tel,i}=genericContacts[0];
  const name=(tel?val.slice(0,tel.index):val).replace(/[，,\s]+$/,'');
  const suffix=tel?val.slice(tel.index+tel[0].length).replace(/^[\s，,]+/,''):'';
  if(/^(?:[\u4e00-\u9fff·]{2,8}|[A-Za-z][A-Za-z.'’ -]{1,55})$/.test(name)&&!/(?:物流|快递|司机|安装|发货|仓库)/.test(name)&&!suffix){
   add('person',name,'联系人');
   if(tel)add('phone',tel[0],'收货电话');
   // Preserve array offsets used by the adjacent-phone handler below.
   rest[i]='';
  }
 }
 if(adjacentPhones.length===1&&options.address?.length===1&&options.person?.length===1&&!options.phone?.length&&!freeContact.length){
  const q=adjacentPhones[0];
  if(q.person===options.person[0].value){add('phone',q.value,'收货电话');rest.splice(q.i,1);}
 }
 if(options.address?.length>1)for(const k of ['person','phone','owner','shipper'])if(options[k]?.length)held.add(k);
 if(freeContact.length===1 && options.address?.length===1 && !options.person?.length && !options.phone?.length){
  const {i,contact}=freeContact[0];
  add('person',contact[1],'收货人');add('phone',contact[2],'收货电话');rest.splice(i,1);
 }
 for(const [k,vals] of Object.entries(options)){
  if(held.has(k)){if(k!=='address')rest.push(...vals.map(x=>x.label+'：'+x.value));continue;}
  if(vals.length===1)out[k]=vals[0].value;
  else{
   ambiguous.add(k);
   if(k!=='address')rest.push(...vals.map(x=>x.label+'：'+x.value));
  }
 }
 for(const k of held)ambiguous.add(k);
 return {out,rest:[...rest.filter(Boolean),...ticket.notes],ambiguous};
}
function validOverviewPlan150(y,m,d){
 if(!Number.isInteger(y)||y<1900||y>2199||!Number.isInteger(m)||m<1||m>12||!Number.isInteger(d)||d<1)return false;
 const leap=y%4===0&&(y%100!==0||y%400===0);
 return d<=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31][m-1];
}
function overviewDispatchSchedule150(lines){
 const parts=lines.join('\n').split(/[，,；;。！？!?\n]+/).map(s=>s.trim());
 const starts=[],ends=new Set();
 let unmatched=false;
 // Only the structured line emitted by the dispatch template is treated as a pair.
 // Free-text completion targets remain notes, never writable plan fields.
 const pair=/^计划\s*[:：]\s*进场\s+(\d{4}-\d{1,2}-\d{1,2})\s*[/／]\s*完成\s+(\d{4}-\d{1,2}-\d{1,2})$/;
 for(const part of parts){
  const m=part.match(pair);
  if(!m){starts.push(part);continue;}
  const [a,b]=m.slice(1).map(t=>{
   const [year,month,day]=t.split('-').map(Number);
   return overviewPlanValue150({year,month,day});
  });
  if(!a||!b||a>b){unmatched=true;continue;}
  starts.push('进场 '+a);ends.add(b);
 }
 const completionNote=ends.size>0&&parts.some(p=>!pair.test(p)&&/(?:完工|施工完成|安装完成|竣工)/.test(p));
 if(ends.size>1)unmatched=true;
 return {starts, end:ends.size===1?[...ends][0]:'', completionNote, unmatched};
}
function overviewPlanSuggestion150(lines){
 const d=overviewDispatchSchedule150(lines);
 if(d.unmatched)return {review:true};
 return overviewStartSuggestion150(d.starts);
}
function overviewStartSuggestion150(lines){
 const num=t=>{
  const digit=d=>'零一二三四五六七八九'.indexOf(d==='两'?'二':d);
  if(t==='十')return '10';
  if(t.includes('十')){const [a,b]=t.split('十');return String((a?digit(a):1)*10+(b?digit(b):0));}
  return String(digit(t));
 };
 const clauses=lines.join('\n').replace(/([一二两三四五六七八九十]{1,3})(?=\s*[月日号])/g,(_,t)=>num(t)).split(/[，,；;。！？!?\n]+/).map(s=>s.trim()).filter(Boolean);
 const candidates=[];
 let blocked=false;
 const stop=/(不(?:进场|是|确定|算|作为|安排|用|对)|(?:待|未|再)确认|尚未|暂定|暂缓|取消|延期|推迟|改[成到为]|说错|或者|还是|二选一|可能|预计能否|如果|看能不能|先去看|勘察|踩点|已经|已进场|实际进场|进场了|计划不变|不变更)/;
 const date='(?:(\\d{4})\\s*年\\s*)?(\\d{1,2})\\s*月\\s*(\\d{1,2})\\s*(?:日|号)|(?:(\\d{4})-)(\\d{1,2})-(\\d{1,2})';
 const before=new RegExp('^('+date+')\\s*(?:(?:计划|安排|正式|施工|可以)\\s*)*进场(?:施工|安装)?$');
 const after=new RegExp('^(?:计划进场(?:时间|日期)?|进场(?:时间|日期|安排)?)[：:\\s]*(?:是|为|定在)?\\s*('+date+')$');
 const normalize=t=>t.replace(/^[\s“”]+|[\s“”]+$/g,'')
  .replace(/^(?:确定|确认|计划|安排|我们|咱们|那就)\s*/,'');
 for(let i=0;i<clauses.length;i++){
  const part=clauses[i];
  if(!part.includes('进场'))continue;
  if(stop.test(part)||/^(?:不对|不过|等等|改[成到为]|不是|先别|再确认|待确认)/.test(clauses[i+1]||'')){blocked=true;continue;}
  const m=normalize(part).match(before)||normalize(part).match(after);
  if(!m){blocked=true;continue;}
  const y=Number(m[2]||m[5]||0),mo=Number(m[3]||m[6]),d=Number(m[4]||m[7]);
  if(!validOverviewPlan150(y||2000,mo,d)){blocked=true;continue;}
  candidates.push({year:y,month:mo,day:d});
 }
 const uniq=[...new Map(candidates.map(x=>[[x.year,x.month,x.day].join('-'),x])).values()];
 return blocked||uniq.length>1?{review:true}:uniq[0]||null;
}
function overviewPlanValue150(x,typedYear){
 if(!x||x.review)return '';
 const y=x.year||(/^\d{4}$/.test(String(typedYear))?Number(typedYear):0);
 return validOverviewPlan150(y,x.month,x.day)?
  y+'-'+String(x.month).padStart(2,'0')+'-'+String(x.day).padStart(2,'0'):'';
}
function overviewPlanAction150(plan,year,current,end){
 const value=overviewPlanValue150(plan,year);
 if(!plan)return {value,kind:'none'};
 if(plan.review)return {value,kind:'unclear'};
 if(!value)return {value,kind:'year'};
 if(value===current)return {value,kind:'same'};
 if(end&&value>end)return {value,kind:'late'};
 return {value,kind:current?'replace':'fill'};
}
function overviewPasteNote149(existing, lines){
 const initial=String(existing||'').replace(/\r\n?/g,'\n');
 const norm=t=>t.trim().replace(/[ \t　]+/g,'').replace(/:/g,'：');
 const seen=new Set(initial.split('\n').map(norm));
 const extra=[];
 for(const piece of lines.flatMap(x=>String(x||'').split('\n'))){
  const key=norm(piece);
  if(key&&!seen.has(key)){seen.add(key);extra.push(piece.trim());}
 }
 return extra.length ? (initial ? initial.replace(/\n+$/,'')+'\n\n' : '')+extra.join('\n') : initial;
}
function openOverviewPaste149(k, trigger, intoEditor=false){
 const wrongEditor=()=>intoEditor?infoEditKey!==k:!!infoEditKey;
 if(wrongEditor()||flowEditKey||rc412Draft){toast('请先保存或取消当前编辑');return;}
 const r=DATA.find(x=>x.k===k);
 if(!r||!trigger.isConnected||document.getElementById('ovPaste149'))return;
 const inputOf=id=>document.getElementById('ie_'+id);
 const source=(id,value)=>String(intoEditor?inputOf(id)?.value||'':value||'').trim();
 const oldAddr=source('addr',r.addr);
 const oldPlan=source('planStart',r.meta?.planStart), oldEnd=source('planEnd',r.meta?.planEnd);
 const oldContact=source('sup',r.sup);
 const oldOwner=source('owner',r.owner);
 const oldShipper=source('shipper',r.meta?.shipper150);
 const oldCity=source('city',r.city);
 const oldDistrict=String(r.meta?.area150?.address===oldAddr?r.meta.area150.district:'');
 const dialog=document.createElement(intoEditor?'section':'dialog'); dialog.id='ovPaste149';
 if(intoEditor)dialog.className='ovPasteInline150';
 dialog.setAttribute('aria-labelledby','ovPasteTitle149');
 dialog.innerHTML=`<header><div class="ovPasteTitleBlock149"><span class="ovPasteGlyph149" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M8 4H4v4m12-4h4v4m0 8v4h-4M4 16v4h4M8 10h8m-8 4h8"/></svg></span><div><h2 id="ovPasteTitle149">识别信息</h2><p id="ovPasteProject149"></p></div></div><button class="btn sm" type="button" id="ovPasteClose149" aria-label="关闭">×</button></header>
 <section class="ovPasteContents149">
 <div class="ovPasteSource149">
 <button type="button" id="ovPasteSourceToggle149" aria-expanded="false" aria-controls="ovPasteSourceFields149"><span class="ovPasteSourceDot149" aria-hidden="true"></span><span>原文</span><span id="ovPasteToggleLabel149">查看</span><svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m6 4 4 4-4 4"/></svg></button>
 <div id="ovPasteSourceFields149">
 <label class="ovPasteStep149" for="ovPasteText149"><span>01</span> 输入原文</label>
 <p class="ovPasteSub149">粘贴聊天、派工或物流信息，也可以听写。</p>
 <textarea id="ovPasteText149" rows="4" maxlength="8000" placeholder="例如：安装负责人、联系电话、收货地址及计划进场日期"></textarea>
 </div></div>
 <div class="ovPasteReview149">
 <h3 class="ovPasteStep149" id="ovPasteReviewTitle149"><span>02</span> 确认要保存的内容</h3>
 <div id="ovPasteEmpty149" class="ovPasteEmpty149"><p>输入文字后，点「识别文本」。</p><p>${intoEditor?'结果可以改。先填入表单，再保存修改。':'结果可以改，点保存才生效。'}</p></div>
 <div id="ovPastePreview149" hidden>
   <div id="ovPasteReceiver150" hidden>
     <label for="ovPasteReceiverName149">总包联系人（收货人）</label>
     <input id="ovPasteReceiverName149" type="text" maxlength="120" autocomplete="off" placeholder="姓名和电话号码">
     <p id="ovPasteReceiverHint149"></p>
   </div>
   <div id="ovPasteOwner150" hidden><label for="ovPasteOwner149">安装负责人</label><input id="ovPasteOwner149" maxlength="120" autocomplete="off" placeholder="填写负责人"><p id="ovPasteOwnerHint149"></p></div>
   <div id="ovPasteShipper150" hidden><label for="ovPasteShipper149">发货人</label><input id="ovPasteShipper149" maxlength="120" autocomplete="off" placeholder="填写发货人"><p id="ovPasteShipperHint149"></p></div>
   <div id="ovPasteAddress149" hidden><label for="ovPasteAddr149">项目地址</label><textarea id="ovPasteAddr149" rows="2" maxlength="300" placeholder="留空则保持原地址"></textarea><p id="ovPasteAddrHint149"></p></div>
   <div id="ovPasteRegion150" hidden><div><label for="ovPasteCity149">城市</label><input id="ovPasteCity149" maxlength="36" autocomplete="off" placeholder="未识别"></div><div><label for="ovPasteDistrict149">区县</label><input id="ovPasteDistrict149" maxlength="36" autocomplete="off" placeholder="未识别"></div></div>
   <div id="ovPastePlan149" hidden>
     <p id="ovPastePlanHint149"></p>
     <p id="ovPasteFinishHint149" hidden></p>
     <label id="ovPastePlanYearWrap149" for="ovPastePlanYear149" hidden>填写年份 <input id="ovPastePlanYear149" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="例如 2027"></label>
     <label id="ovPastePlanUseWrap149" for="ovPastePlanUse149" hidden><input type="checkbox" id="ovPastePlanUse149"> 替换原进场日期</label>
   </div>
   <label for="ovPasteNotes149">追加到流程备注</label><textarea id="ovPasteNotes149" rows="3"></textarea>
 </div>
 </div></section>
 <footer><p id="ovPasteStatus149" role="status"></p><div class="ovPasteButtons149"><button class="btn sm" type="button" id="ovPasteAnalyze149">识别文本</button><button class="btn primary sm" type="button" id="ovPasteSave149" hidden>${intoEditor?'填入表单':'保存到项目'}</button></div></footer>`;
 if(intoEditor){
  const mount=document.getElementById('iePasteMount150'); if(!mount)return;
  mount.append(dialog);trigger.setAttribute('aria-expanded','true');
 }else document.body.append(dialog);
 const el=id=>dialog.querySelector('#ovPaste'+id+'149');
 el('Project').textContent=r.proj;
 const raw=el('Text'), address=el('Addr'), notes=el('Notes'), preview=el('Preview'), save=el('Save'), status=el('Status');
 const sourceToggle=el('SourceToggle');
 const setSourceOpen=open=>{
  dialog.dataset.sourceOpen=open?'1':'0';
  sourceToggle.setAttribute('aria-expanded',open?'true':'false');
  el('ToggleLabel').textContent=open?'收起':'查看';
 };
 sourceToggle.onclick=()=>setSourceOpen(dialog.dataset.sourceOpen!=='1');
 const receiver=el('ReceiverName'),receiverBox=dialog.querySelector('#ovPasteReceiver150');
 const ownerInput=el('Owner'),ownerBox=dialog.querySelector('#ovPasteOwner150');
 const shipperInput=el('Shipper'),shipperBox=dialog.querySelector('#ovPasteShipper150');
 const regionBox=dialog.querySelector('#ovPasteRegion150'), cityInput=el('City'),districtInput=el('District');
 function updateRegion(text){
  const g=overviewRegion150(text);
  cityInput.value=g.city;districtInput.value=g.district;
  regionBox.hidden=!text;
 }
 address.oninput=()=>updateRegion(address.value.trim());
 let plan=null;
 const planUse=el('PlanUse'),planYear=el('PlanYear'),planHint=el('PlanHint');
 let planAction;
 const updatePlanHint=()=>{
  planAction=overviewPlanAction150(plan,planYear.value,oldPlan,oldEnd);
  const {kind,value}=planAction;
  planUse.disabled=kind!=='replace';
  planUse.checked=false;
  el('PlanUseWrap').hidden=kind!=='replace';
  el('PlanYearWrap').hidden=!plan||!!plan.year||!!plan.review||!['year','fill','replace','late','same'].includes(kind);
  planHint.hidden=kind==='none'||kind==='same';
  const when=plan&&!plan.review?plan.month+' 月 '+plan.day+' 日':'';
  planHint.textContent=({
   unclear:'进场时间不确定，先留在备注。',
   year:'进场：'+when+'。不补年份就只存备注。',
   fill:'进场：'+value+'，保存后填入项目。',
   replace:'进场：'+oldPlan+'（原） → '+value+'（新）',
   late:'进场 '+value+' 晚于项目完工日期，先留在备注。'
  })[kind]||'';
  return kind;
 };
 planYear.oninput=()=>{updatePlanHint();};
 const labels={project:'项目名称',carrier:'快递公司',bill:'运单号',courier:'快递电话',eta:'到货时间'};
 const close=()=>{
  if(!intoEditor){dialog.close();return;}
  dialog.remove();trigger.setAttribute('aria-expanded','false');
  if(trigger.isConnected)trigger.focus({preventScroll:true});
 };
 el('Close').onclick=close;
 if(intoEditor&&oldAddr){
  const recover=document.createElement('button');
  recover.type='button';recover.className='btn sm';recover.id='ovPasteExisting150';recover.textContent='识别原地址里的信息';
  el('Analyze').before(recover);
  recover.onclick=()=>{
   if(raw.value.trim()&&raw.value.trim()!==oldAddr){status.textContent='已有输入，请先清空原文，避免覆盖。';return;}
   raw.value=oldAddr;el('Analyze').click();
  };
 }
 dialog.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();}else if(e.key==='Enter')e.stopPropagation();});
 dialog.addEventListener('close',()=>{dialog.remove();if(trigger.isConnected)trigger.focus({preventScroll:true});});
 raw.oninput=()=>{delete dialog.dataset.reviewReady;setSourceOpen(true);preview.hidden=true;el('Empty').hidden=false;save.hidden=true;status.textContent='点击「识别文本」更新预览。';};
 el('Analyze').onclick=()=>{
  if(!raw.value.trim()){status.textContent='请先粘贴或听写内容。';raw.focus();return;}
  const {out,rest,ambiguous}=parseOverviewPaste149(raw.value);
  const addrConflict=ambiguous.has('address');
  const oversized=Boolean(out.address&&out.address.length>300);
  const addrText=oversized?'':(out.address||'');
  address.value=addrText;updateRegion(addrText);
  el('Address').hidden=!(addrText||addrConflict||oversized);
  el('AddrHint').textContent=addrConflict?'地址有冲突或未确认，请在这里填一个。留空不改已有地址。':oversized?'识别到的地址超过 300 字，请检查原文并填入需要的地址。':oldAddr&&oldAddr!==addrText?'原地址：'+oldAddr:'';
  const contactFound=Boolean(out.person||out.phone)&&!ambiguous.has('person')&&!ambiguous.has('phone');
  receiverBox.hidden=!contactFound;
  receiver.value=contactFound?[out.person,out.phone].filter(Boolean).join(' '):'';
  el('ReceiverHint').textContent=contactFound?(oldContact?(oldContact.replace(/\s+/g,'')===receiver.value.replace(/\s+/g,'')?'与当前总包联系人一致。':'原联系人：'+oldContact):''):'';
  ownerBox.hidden=!out.owner;
  ownerInput.value=out.owner||'';
  shipperBox.hidden=!out.shipper;shipperInput.value=out.shipper||'';
  el('ShipperHint').textContent=out.shipper&&oldShipper&&oldShipper!==out.shipper?'原发货人：'+oldShipper:'';
  el('OwnerHint').textContent=out.owner&&oldOwner&&oldOwner!==out.owner?'原负责人：'+oldOwner+'。留空不改。':'';
  if(!contactFound&&(out.person||out.phone)){
   if(out.person)rest.push('收货人：'+out.person);
   if(out.phone)rest.push('收货电话：'+out.phone);
  }
  const sameProject=out.project===String(r.proj||'').trim();
  const lines=Object.entries(labels).filter(([f])=>out[f]&&!(f==='project'&&sameProject)).map(([f,l])=>l+'：'+out[f]);
  const notesRest=rest.filter(line=>{
   if(!sameProject)return true;
   const m=line.match(/^(品牌|业务类型)\s*[:：]\s*(.+)$/);
   return !m||m[2].trim()!==String(m[1]==='品牌'?r.brand||'':r.biz||'').trim();
  });
  raw.scrollTop=0;
  notes.value=[...lines,...notesRest].join('\n');
  notes.rows=Math.max(3,Math.min(matchMedia('(max-width:680px)').matches?4:6,notes.value.split('\n').length));
  plan=overviewPlanSuggestion150(rest);
  const dispatch=overviewDispatchSchedule150(rest),finish=el('FinishHint');
  finish.hidden=!dispatch.end;
  const noteMonthEnd=dispatch.completionNote&&rest.some(t=>/月底完工|月底完成/.test(t));
  finish.textContent=dispatch.end?(noteMonthEnd?'完工有两个说法：'+dispatch.end+' / 月底。先不改。':dispatch.completionNote?'完工：'+dispatch.end+'。备注另有说法，先不改。':'完工：'+dispatch.end+'，只记在备注。'):'';
  planYear.value='';
  const kind=updatePlanHint();
  el('Plan').hidden=(kind==='none'||kind==='same')&&!dispatch.end;
  preview.hidden=false;el('Empty').hidden=true;save.hidden=false;
  dialog.dataset.reviewReady='1';setSourceOpen(false);
  if(matchMedia('(max-width: 680px)').matches)dialog.querySelector('.ovPasteContents149').scrollTop=0;
  status.textContent=addrConflict||oversized?'地址待确认，留空就不改。':ambiguous.size?'有不确定的信息，先留在备注。':'';
 };
 save.onclick=()=>{
  if(preview.hidden)return;
  const current=DATA.find(x=>x.k===k);
  if(!current||!trigger.isConnected||wrongEditor()||flowEditKey||rc412Draft){status.textContent='当前项目或编辑状态已变更，请关闭后重试。';return;}
  const newAddr=preview.hidden||el('Address').hidden?'':address.value.trim();
  const contact=receiverBox.hidden?'':receiver.value.trim();
  const owner=ownerBox.hidden?'':ownerInput.value.trim();
  const shipper=shipperBox.hidden?'':shipperInput.value.trim();
  const newCity=newAddr&&!regionBox.hidden?cityInput.value.trim():'';
  const newDistrict=newAddr&&!regionBox.hidden?districtInput.value.trim():'';
  const chosen=(planAction?.kind==='fill'||(planAction?.kind==='replace'&&planUse.checked))?planAction.value:'';
  const setNote=before=>overviewPasteNote149(before,[notes.value]);
  if(intoEditor){
   if(chosen&&inputOf('planEnd')?.value&&chosen>inputOf('planEnd').value){status.textContent='进场不能晚于完工，请先核对日期。';return;}
   const patch={sup:contact,owner,shipper,addr:newAddr,city:newCity,planStart:chosen};
   if(newAddr)patch.district=newDistrict;
   const note=setNote(inputOf('flowNote')?.value||'');
   if(note)patch.flowNote=note;
   for(const [id,val] of Object.entries(patch)){
    const target=inputOf(id);
    if(!target||(!val&&id!=='district')||target.value===val)continue;
    target.value=val;target.dispatchEvent(new Event('input',{bubbles:true}));
   }
   close();toast('已填到表单，确认后点保存修改');return;
  }
  const currentAddr=String(current.addr||'').trim();
  if(newAddr&&currentAddr!==oldAddr){status.textContent='项目地址已被其他操作修改，请重新核对。';return;}
  const currentContact=String(current.sup||'').trim();
  const contactChanged=!!contact&&contact!==currentContact;
  if(contactChanged&&currentContact!==oldContact){
   status.textContent='总包联系人已被其他操作修改，请关闭后重新核对。';return;
  }
  const currentOwner=String(current.owner||'').trim();
  const ownerChanged=!!owner&&owner!==currentOwner;
  if(ownerChanged&&currentOwner!==oldOwner){status.textContent='安装负责人已被其他操作修改，请关闭后重新核对。';return;}
  const currentShipper=String(current.meta?.shipper150||'').trim(), shipperChanged=!!shipper&&shipper!==currentShipper;
  if(shipperChanged&&currentShipper!==oldShipper){status.textContent='发货人已被其他操作修改，请关闭后重新核对。';return;}
  const cityChanged=!!newCity&&newCity!==String(current.city||'').trim();
  const districtChanged=!!newDistrict&&(newDistrict!==oldDistrict||newAddr!==oldAddr);
  if(cityChanged&&String(current.city||'').trim()!==oldCity){status.textContent='项目城市已被其他操作修改，请关闭后重新核对。';return;}
  const currentPlan=String(current.meta?.planStart||'');
  if(chosen&&currentPlan!==oldPlan){status.textContent='计划进场已被其他操作修改，请关闭后重新核对。';return;}
  if(chosen&&current.meta?.planEnd&&chosen>current.meta.planEnd){status.textContent='计划进场不能晚于计划完成。请取消勾选或先修改现有排期。';return;}
  const planChanged=!!chosen&&chosen!==currentPlan;
  const prev=String(current.meta?.note||'');
  const next=setNote(prev);
  if((!newAddr||newAddr===currentAddr)&&next===prev&&!planChanged&&!contactChanged&&!ownerChanged&&!shipperChanged&&!cityChanged&&!districtChanged){status.textContent='没有新内容，未重复写入。';return;}
  try{l5Preflight();}catch(e){status.textContent='本机未能保存：'+e.message;return;}
  const projectPatch={};
  if(newAddr&&newAddr!==currentAddr)projectPatch.addr=newAddr;
  if(contactChanged)projectPatch.sup=contact;
  if(cityChanged)projectPatch.city=newCity;
  if(Object.keys(projectPatch).length)commitProjectEdit(k,projectPatch);
  if(next!==prev||planChanged||ownerChanged||shipperChanged||districtChanged){
   store.meta=store.meta||{};
   for(const kk of current.aliasKeys?.length?current.aliasKeys:[k]) store.meta[kk]={...store.meta[kk],...(next!==prev?{note:next}:{}),...(planChanged?{planStart:chosen}:{}),...(ownerChanged?{owner}:{}),...(shipperChanged?{shipper150:shipper}:{}),...(districtChanged?{area150:{district:newDistrict,address:newAddr}}:{})};
  }
  const ok=saveStore();
  dialog.close();rebuild();render();reopenDrawerKeepScroll(k);
  if(ok)toast('信息已填入并保存到本机');
 };
 if(intoEditor)raw.focus({preventScroll:true});
 else{dialog.showModal();el('Close').focus({preventScroll:true});}
}

function ov150CopyText(txt, label){
  const s = String(txt || '').trim();
  if(!s){ toast('暂无可复制的内容'); return; }
  const done = ()=> toast(label ? '已复制' + label : '已复制到剪贴板');
  if(typeof copyText146 === 'function'){
    copyText146(s, label || '项目信息');
    return;
  }
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(s).then(done).catch(()=>{
      try{ const ta=document.createElement('textarea'); ta.value=s; ta.style.cssText='position:fixed;opacity:0;left:-9999px'; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); done(); }catch(e){ toast('复制失败，请手动选中复制'); }
    });
  }else{
    try{ const ta=document.createElement('textarea'); ta.value=s; ta.style.cssText='position:fixed;opacity:0;left:-9999px'; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); done(); }catch(e){ toast('复制失败，请手动选中复制'); }
  }
}
function ov150ImageGroups(r){
  const groups=rc412Groups(r), labels=rc149FigureLabels(r,groups);
  return groups.filter(g=>g.heads.length===1&&!g.heads[0].archived&&g.heads[0].imageGroup149).map(g=>{
    const v=g.heads[0],image=v.imageGroup149;
    return {label:labels.get(v.configId)||'图',order:[...labels.keys()].indexOf(v.configId),image};
  }).sort((a,b)=>a.order-b.order);
}
function ov150ImageSpecsHTML(groups,copyText,extraSpecs='',extraParts=[]){
  if(!groups.length&&!extraSpecs&&!extraParts.length)return '';
  const parts=[['rxCard','接收卡','张'],['psu','电源','个'],['mod','模组','张'],['spareMod','备用模组','张']];
  const cards=groups.map(({label,image})=>{
    const standardScreen=image.screens.length===1&&/^屏幕\s*[1１一]$/.test(String(image.screens[0].name).trim());
    const screens=image.screens.map(s=>'<div class="ov150SpecScreen'+(standardScreen?' ov150SpecStandard':'')+'"><span class="ov150SpecScreenName">'+esc(s.name)+'</span><strong>'+esc(s.model)+'</strong><b class="ov150SpecQty">× '+esc(s.quantity)+' 块</b>'+((s.moduleH||s.moduleV)?'<small class="ov150ModuleGrid" style="grid-column:1/-1">'+[s.moduleH?'水平模组 <b>'+esc(s.moduleH)+'</b> 张':'',s.moduleV?'垂直模组 <b>'+esc(s.moduleV)+'</b> 张':''].filter(Boolean).join(' · ')+'</small>':'')+'</div>').join('');
    const cells=parts.filter(([k])=>Object.hasOwn(image.parts,k)).map(([k,name,unit])=>
      '<span class="ov150SpecPart"><span>'+name+'</span><b>'+esc(image.parts[k])+'</b><span>'+unit+'</span></span>').join('');
    return '<div class="ov150SpecGroup"><div class="ov150SpecTop"><b class="ov150SpecFigure">'+esc(label)+'</b><div class="ov150SpecScreens">'+(screens||'<span class="ov150SpecNoScreen">仅配件</span>')+'</div></div>'
      +(cells?'<div class="ov150SpecParts">'+cells+'</div>':'')+'</div>';
  }).join('');
  const details=(extraSpecs?'<div class="ov150SpecExtraText"><span>'+(groups.length?'其他设备':'设备规格')+'</span><div>'+esc(extraSpecs)+'</div></div>':'')
    +(extraParts.length?'<div class="ov150SpecParts ov150SpecPartsOther"><span class="ov150SpecExtraLabel">'+(groups.length?'其他配件':'关键配件')+'</span>'+extraParts.map(p=>'<span class="ov150SpecPart"><span>'+esc(p.label)+'</span><b>'+esc(p.val)+'</b></span>').join('')+'</div>':'');
  const extra=details?'<div class="ov150SpecGroup ov150SpecExtra">'+details+'</div>':'';
  return '<section class="ov150Specs" aria-label="设备与配件"><div class="ov150SpecsHead"><strong>设备与配件</strong>'
    +(groups.length?'<span>'+groups.length+' 组</span>':'')
    +(copyText?'<button type="button" class="ov150MiniCopy" data-ov-copy-val="'+esc(copyText)+'" data-ov-copy-lbl="配件数量" aria-label="复制配件数量">'+ov150ActionIcon('copy')+'复制配件</button>':'')
    +'</div><div class="ov150SpecsGroups">'+cards+extra+'</div></section>';
}

function ov150ExtractParts(r){
  const texts = [], imagePills=[];
  try{
    if(typeof rc412Groups === 'function'){
      const groups=rc412Groups(r),labels=rc149FigureLabels(r,groups);
      for(const g of rc150OrderedFigures(groups,labels)){
        const v = g.heads && g.heads[0];
        if(v?.imageGroup149){
          if(g.heads.length===1&&!v.archived){const g=v.imageGroup149,detail=rc149ImageLines({...g,screens:[]}).join(' · ');
           if(detail)imagePills.push({label:labels.get(v.configId)||'图',val:detail})}
          continue;
        }
        if(v && !v.archived && v.data){ // Grouped screens and parts already travel together in the equipment summary.
          if(v.data.note) texts.push(v.data.note);
          if(v.data.model) texts.push(v.data.model);
        }
      }
    }
  }catch(e){}
  const m = r.meta || {};
  [r.equip, r.spare, r.info, m.note].forEach(x=>{ if(x) texts.push(String(x)); });
  const joined = texts.join('\n').normalize('NFKC').replace(/[＊✕✖]/g,'*');
  const pick = (re, src=joined)=>{
    const mm = src.match(re);
    if(!mm) return '';
    const n = Number(mm[1]);
    return Number.isFinite(n) && n > 0 && n <= 100000 ? String(Math.round(n)) : '';
  };
  const spareMod = pick(/(?:备用|备品|备件)(?:\s*LED)?\s*(?:电源)?模组(?:数量|张数|块数)?\s*[:：=×*xX]?\s*(\d{1,5})\s*(?:张|块|片|个|套|pcs)?/i)
    || pick(/(?:模组|单元板)\s*(?:备用|备品|备板)\s*[:：=×*xX]?\s*(\d{1,5})\s*(?:张|块|片|个|pcs)?/i)
    || pick(/备板(?:数量|张数|块数)?\s*[:：=×*xX]?\s*(\d{1,5})\s*(?:张|块|片|个|pcs)?/i);
  const noSpare = joined.replace(/(?:备用|备品|备件)\s*(?:LED\s*)?(?:接收卡|电源(?:模组)?|模组|单元板|备板)\s*[:：=×*xX]?\s*\d{1,5}\s*(?:张|块|片|个|台|套|pcs)?/gi,' ');
  const rxCard = pick(/(?:接收卡|诺瓦卡|卡莱特卡|控制卡)(?:数量|张数|数)?\s*[:：=×*xX]?\s*(\d{1,5})\s*(?:张|块|个|片|pcs)?/i, noSpare);
  const psu = pick(/(?:开关|超薄|集中)?电源(?:模组|模块)?(?:数量|个数|台数|数)?\s*[:：=×*xX]?\s*(\d{1,5})\s*(?:个|台|块|张|套|pcs)?/i, noSpare);
  const noAxis = noSpare.replace(/(?:水平|垂直|电源)\s*模组(?:数|数量|张数|块数)?\s*[:：=×*xX]?\s*\d{1,5}\s*(?:张|块|片|个|台|套|pcs)?/gi,' ');
  let mod = pick(/(?:总|整屏|显示|LED)?\s*模组(?:总数|数量|张数|块数)?\s*[:：=×*xX]?\s*(\d{1,6})\s*(?:张|块|片|个|pcs)?/i, noAxis);
  if(!mod){
    const hm = joined.match(/水平模组(?:数|数量)?\s*[:：=]?\s*(\d{1,4})/i);
    const vm = joined.match(/垂直模组(?:数|数量)?\s*[:：=]?\s*(\d{1,4})/i);
    if(hm && vm){ const tot = Number(hm[1]) * Number(vm[1]); if(tot > 0 && tot <= 100000) mod = String(tot); }
  }
  const pills = [];
  if(rxCard) pills.push({ label:'接收卡', val: rxCard + '张' });
  if(psu) pills.push({ label:'电源', val: psu + '个' });
  if(mod) pills.push({ label:'模组', val: mod + '张' });
  if(spareMod) pills.push({ label:'备用模组', val: spareMod + '张' });
  const legacyText=pills.map(x=>x.label+' '+x.val).join(' · ');
  return {rxCard,psu,mod,spareMod,pills:[...imagePills,...pills],legacyPills:pills,text:[...imagePills.map(x=>x.label+'：'+x.val),legacyText].filter(Boolean).join('；'),legacyText};
}
function ov150EquipSummary(r){
  let structured = [];
  try{
    if(typeof rc412Summary === 'function') structured = rc412Summary(r) || [];
  }catch(e){}
  if(structured.length) return { text: structured.join('；'), fromConfig: true };
  const raw = String(r.equip || '').trim();
  return { text: raw, fromConfig: false };
}
function ov150PhoneOf(v){
  const text=String(v||'').normalize('NFKC').replace(/[‐‑‒–—−]/g,'-').replace(/\((0\d{2,3})\)[ \t]*/g,'$1-');
  // Mainland mobile or an area-code-prefixed landline, not short extensions or fragments.
  const m=text.match(/(?<![\d+])(?:(\+86)[ -]?)?(1[3-9]\d(?:[ -]?\d{4}){2}|0(?:10|2\d|[3-9]\d{2})[ -]\d{7,8}|(?<=\+86[ -])(?:10|2\d|[3-9]\d{2})[ -]\d{7,8})(?!\d)/);
  if(!m)return '';
  const digits=m[2].replace(/\D/g,'');
  return m[1]?'+86'+digits.replace(/^0/,''):digits;
}
function buildProjectShareText150(r, mode){
  const m = r.meta || {};
  const titleParts = [r.city, r.brand || r.proj].filter(Boolean);
  let headTitle = titleParts.join(' · ') || r.proj || ('项目 #' + (r.no || ''));
  if(r.proj && r.brand && !headTitle.includes(r.proj)) headTitle += '（' + r.proj + '）';
  const eq = ov150EquipSummary(r).text;
  const partsTxt = ov150ExtractParts(r).legacyText; // Grouped components already appear beside their screens in eq.
  const noteParts = [m.note, r.info].map(x=>String(x||'').trim()).filter(Boolean);
  const noteJoined = [...new Set(noteParts)].join('\n');
  const planParts = [];
  if(has136(m.planStart)) planParts.push('进场 ' + m.planStart);
  if(has136(m.planEnd)) planParts.push('完成 ' + m.planEnd);

  if(mode === 'shipping'){
    const lines = ['【发货信息】' + headTitle];
    if(has136(r.addr)) lines.push('收货地址：' + r.addr);
    if(has136(r.sup)) lines.push('收货人：' + r.sup);
    if(has136(m.shipper150)) lines.push('发货人：' + m.shipper150);
    if(has136(eq)) lines.push('货品规格：' + eq);
    if(has136(partsTxt)) lines.push('配件明细：' + partsTxt);
    if(has136(r.spare)) lines.push('备品清单：' + r.spare);
    if(planParts.length) lines.push('时间要求：' + planParts.join(' / '));
    const shippingNote = noteJoined.split('\n').filter(line=>!/^\s*(?:收货人|收件人|收货电话|收件电话|总包联系人)\s*[:：]/.test(line)).join('\n').trim();
    if(has136(shippingNote)) lines.push('到货/批次要求：' + shippingNote.replace(/\n+/g, '；'));
    return lines.join('\n');
  }

  if(mode === 'full'){
    const st = r.stage + (r.stage==='跟进施工' && r.sub ? '·' + r.sub : '');
    const lines = ['【项目摘要】' + (r.no ? '#' + r.no + ' ' : '') + (r.proj || headTitle) + '（' + st + '）'];
    if(has136(r.addr)) lines.push('施工地址：' + r.addr);
    if(has136(r.sup)) lines.push('总包联系人：' + r.sup);
    if(has136(r.owner)) lines.push('安装负责人：' + r.owner);
    if(has136(m.shipper150)) lines.push('发货人：' + m.shipper150);
    if(planParts.length) lines.push('施工计划：' + planParts.join(' / '));
    if(has136(eq)) lines.push('设备规格：' + eq);
    if(has136(partsTxt)) lines.push('配件数量：' + partsTxt);
    if(has136(r.spare)) lines.push('备品：' + r.spare);
    if(has136(r.fault)) lines.push('售后/故障：' + r.fault);
    if(has136(noteJoined)) lines.push('流程/项目备注：' + noteJoined.replace(/\n+/g, '；'));
    const ents = (r.entries || []).filter(x=>x && x.text);
    if(ents.length){
      const last = ents[ents.length - 1];
      lines.push('最新进展：' + (last.date ? last.date + ' ' : '') + String(last.text).replace(/\s+/g, ' ').trim());
    }
    try{
      if(typeof computeRepairBalances149 === 'function'){
        const rp = computeRepairBalances149(null, todayStr());
        const target=liteRef(r);
        const hits = target?(rp.openItems || []).filter(x=>x.d&&rc4ConfirmedKey(x.d)===target):[];
        if(hits.length){
          lines.push('返修未清：' + hits.map(x => (x.d?.item || '返修件') + '（' + x.summaryText + '）').join('；'));
        }
      }
    }catch(e){}
    return lines.join('\n');
  }

  // Default: dispatch (派工 / 安装版)
  const lines = ['【安装派工】' + headTitle];
  if(has136(r.addr)) lines.push('📍 地址：' + r.addr);
  if(has136(r.sup)) lines.push('👤 总包：' + r.sup);
  if(has136(r.owner)) lines.push('🛠 负责：' + r.owner);
  if(planParts.length) lines.push('📅 计划：' + planParts.join(' / '));
  if(has136(eq)) lines.push('🖥 设备：' + eq);
  if(has136(partsTxt)) lines.push('🔌 配件：' + partsTxt);
  if(has136(r.spare)) lines.push('📦 备品：' + r.spare);
  if(has136(noteJoined)) lines.push('📝 备注：' + noteJoined.replace(/\n+/g, '；'));
  return lines.join('\n');
}
function ov150ActionIcon(kind){
  const line = {
    copy:'<rect x="7" y="7" width="7.5" height="7.5" rx="1.4"/><path d="M5 11H3.5A1.5 1.5 0 0 1 2 9.5v-6A1.5 1.5 0 0 1 3.5 2h6A1.5 1.5 0 0 1 11 3.5V5"/>',
    edit:'<path d="m3 10.7-.7 3 3-.7 8-8a1.5 1.5 0 0 0-2.1-2.1L3 10.7Zm6.8-6.1 2 2"/>',
    down:'<path d="m4 6 4 4 4-4"/>',
    right:'<path d="m6 4 4 4-4 4"/>'
  }[kind];
  return '<svg class="ov150ActionIcon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'+line+'</svg>';
}
function display150Field(label, value, empty, kind, copyVal, copyTitle){
  const ok = has136(value);
  if(!ok && !empty) return '';
  const phone = kind==='person' ? ov150PhoneOf(value) : '';
  if(kind==='person' && (phone || String(value||'').length>9)) kind += ' longPerson';
  const dial = phone ? ' <a class="telLink" href="tel:'+phone+'">拨号</a>' : '';
  const cpTarget = copyVal !== undefined ? copyVal : (phone || (ok ? String(value) : ''));
  const cpBtn = (ok && cpTarget && copyTitle) ? ' <button type="button" class="ov150MiniCopy" data-ov-copy-val="'+esc(cpTarget)+'" data-ov-copy-lbl="'+esc(copyTitle)+'" aria-label="复制'+esc(copyTitle)+'">复制</button>' : '';
  return '<div class="pm136Field '+kind+'"><dt>'+label+'</dt><dd'+(ok?'':' class="pm136Empty"')+'>'+esc(String(ok?value:empty))+(dial || cpBtn ? ' <span class="ov150PersonActs">'+dial+cpBtn+'</span>' : '')+'</dd></div>';
}
function ov152ContactField(value,empty,phone){
 const ok=has136(value);if(!ok&&!empty)return '';
 const target=phone||(ok?String(value):'');
 const title=phone?'总包电话':'总包联系人';
 const dial=phone?'<a class="telLink" href="tel:'+esc(phone)+'">拨号</a>':'';
 const copy=target?'<button type="button" class="ov150MiniCopy" data-ov-copy-val="'+esc(target)+'" data-ov-copy-lbl="'+esc(title)+'" aria-label="复制'+esc(title)+'">复制</button>':'';
 return '<div class="pm136Field person longPerson ov152Contact"><dt>总包联系人</dt><dd'+(ok?'':' class="pm136Empty"')+'><span class="ov152PersonValue">'+esc(ok?String(value):empty)+'</span>'+(dial||copy?'<span class="ov150PersonActs">'+dial+copy+'</span>':'')+'</dd></div>';
}
function infoSectionHTML(r){
  const editing = infoEditKey === r.k;
  const m = r.meta || {}, active = r.stage === '跟进施工';
  const stageBadge = r.stage === '跟进施工'
    ? '<span class="pm136Stage">' + esc(r.sub || '跟进') + '</span>'
    : '<span class="pm136Stage pm136StageMuted">' + esc(r.stage || '') + '</span>';

  const warn = m.planEnd && (!m.planStart || m.planEnd < m.planStart)
    ? (!m.planStart ? '计划进场日期待确认' : '计划完成早于计划进场，请核对')
    : (m.planEnd && r.stage !== '已完成' && m.planEnd < todayStr()
        ? '计划完成已逾期 ' + daysBetween(m.planEnd, todayStr()) + ' 天' : '');

  let body = '';
  if(editing){
    body = inlineEditHTML(r);
  }else{
    const addrRow = has136(r.addr)
      ? '<div class="ov150AddrRow ov152Address"><span class="ov150AddrLbl">施工地址</span><span class="ov150AddrVal">' + esc(r.addr) + '</span><button type="button" class="ov150MiniCopy" data-ov-copy-val="' + esc(r.addr) + '" data-ov-copy-lbl="施工地址" aria-label="复制地址">' + ov150ActionIcon('copy') + '复制</button></div>'
      : '';
    const phone = ov150PhoneOf(r.sup);
    const coreGrid = '<dl class="ov150Grid">'
      + ov152ContactField(r.sup, active ? '未填' : '', phone)
      + display150Field('安装负责人', r.owner, active ? '未指派' : '', 'person')
      + display150Field('计划进场', m.planStart, active ? '待定' : '', 'pm136Date')
      + display150Field('计划完成', m.planEnd, active ? '待定' : '', 'pm136Date')
      + '</dl>';

    const imageSpecs = ov150ImageGroups(r), hasImageSpecs=imageSpecs.length>0;
    const manualSpecs=hasImageSpecs?rc412Summary(r,false).join('；'):'';
    const extraSpecs=hasImageSpecs?manualSpecs:ov150EquipSummary(r).text;
    const metaFields = display150Field('发货人', m.shipper150, '', 'person')
      + display150Field('品牌', r.brand, '', 'short')
      + display150Field('城市', r.city, '', 'short')
      + display150Field('区县', m.area150?.address===String(r.addr||'').trim()?m.area150.district:'', '', 'short')
      + display150Field('备品', r.spare, '', '')
      + display150Field('售后 / 故障', r.fault, '', 'wide')
      + display150Field('项目备注', r.info, '', 'wide');
    const partsInfo = ov150ExtractParts(r);
    const groupPartsText=imageSpecs.map(({label,image})=>{
      const detail=rc149ImageLines({...image,screens:[]}).join(' · ');
      return detail?label+'：'+detail:'';
    }).filter(Boolean).join('；');
    const copyParts=[groupPartsText,partsInfo.legacyText?(hasImageSpecs?'其他配件：':'')+partsInfo.legacyText:''].filter(Boolean).join('；');
    const groupedSpecs=ov150ImageSpecsHTML(imageSpecs,copyParts,extraSpecs,partsInfo.legacyPills);
    const metaBlock = (metaFields ? '<dl class="pm136Info ov150Meta">' + metaFields + '</dl>' : '') + groupedSpecs;
    const noteStrip = has136(m.note)
      ? '<div class="ov150NoteStrip"><span class="ov150NoteLbl">流程备注</span><div class="ov150NoteVal">' + esc(m.note) + '</div></div>'
      : '';
    const warnHtml = warn ? '<div class="warn23">' + esc(warn) + '</div>' : '';
    const eqImgs151 = imgList(r, 'equip'), stImgs151 = imgList(r, 'site'), sgImgs151 = imgList(r, 'sign');
    const allImgs151 = eqImgs151.concat(stImgs151, sgImgs151);
    const totalImgs151 = allImgs151.length;
    const imgBreak151 = [
      eqImgs151.length ? ('设备清单 ' + eqImgs151.length) : '',
      stImgs151.length ? ('现场 ' + stImgs151.length) : '',
      sgImgs151.length ? ('验收单 ' + sgImgs151.length) : ''
    ].filter(Boolean).join(' · ');
    const thumbs151 = totalImgs151
      ? '<div class="ov151Thumbs">'
        + allImgs151.slice(0, 4).map((im, idx)=>'<button type="button" class="ov151Thumb" data-ov-go-photos="1" title="' + esc(rc149FigureLabel(idx+1)) + '"><img data-ov-src="' + esc(im.src) + '" alt="" loading="lazy"></button>').join('')
        + (totalImgs151 > 4 ? '<button type="button" class="ov151ThumbMore" data-ov-go-photos="1">+' + (totalImgs151 - 4) + '</button>' : '')
        + '</div>'
      : '';
    const mediaStrip151 = '<div class="ov151MediaStrip">'
      + '<div class="ov151MediaMeta"><span class="ov151MediaLbl">影像资料</span>'
      + '<span class="ov151MediaSum">' + (totalImgs151 ? ('共 ' + totalImgs151 + ' 张' + (imgBreak151 ? '（' + esc(imgBreak151) + '）' : '')) : '暂无影像资料') + '</span></div>'
      + thumbs151
      + '<button type="button" class="ov150MiniCopy ov151GoPhotos" data-ov-go-photos="1">' + (totalImgs151 ? '查看资料' : '前往资料') + ov150ActionIcon('right') + '</button>'
      + '</div>';
    body = '<div class="ov150Body"><div class="ov150Core">' + addrRow + coreGrid + warnHtml + '</div>' + metaBlock + noteStrip + mediaStrip151 + '</div>';
  }

  const merged = r.mergedCount > 1 ? '<div class="specNote">合并来源 · ' + esc((r.aliasNos || []).join(' / ')) + '</div>' : '';
  const copyUI = editing ? '' : (
    '<div class="ov150CopyWrap" id="ov150CopyWrap">'
      + '<button type="button" id="ov150Copy" class="btn sm ov150CopyMain" title="点击直接复制派工/安装版文本">' + ov150ActionIcon('copy') + '复制信息</button>'
      + '<button type="button" id="ov150CopyToggle" class="btn sm ov150CopyDrop" aria-expanded="false" aria-haspopup="menu" title="选择转发模板" aria-label="选择转发模板">' + ov150ActionIcon('down') + '</button>'
      + '<div class="ov150CopyMenu" id="ov150CopyMenu" hidden role="menu">'
        + '<button type="button" class="ov150CopyItem" data-ov-tpl="dispatch" role="menuitem"><strong>派工 / 安装版</strong><span>发安装师傅：地址、总包电话、时间、设备与备注</span></button>'
        + '<button type="button" class="ov150CopyItem" data-ov-tpl="shipping" role="menuitem"><strong>发货 / 物流版</strong><span>发仓库快递：收货地址、收货人、规格与批次要求</span></button>'
        + '<button type="button" class="ov150CopyItem" data-ov-tpl="full" role="menuitem"><strong>完整项目摘要</strong><span>发内部售后：含阶段、全部信息、最新进展与未清返修</span></button>'
      + '</div>'
    + '</div>'
  );
  const action = editing ? '<div class="ov150Acts"><button type="button" class="btn sm" id="ieRecognize150" aria-expanded="false" aria-controls="iePasteMount150">'+ov150ActionIcon('edit')+'粘贴 / 听写</button></div>' : '<div class="ov150Acts">' + copyUI + '<button type="button" id="ovPasteOpen149" class="btn sm"><svg class="ov150ActionIcon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M8 4H4v4m12-4h4v4m0 8v4h-4M4 16v4h4M8 10h8m-8 4h8"/></svg>识别信息</button><button type="button" id="fxEdit" class="btn sm">' + ov150ActionIcon('edit') + '编辑项目</button></div>';
  return '<div class="sec ov150Card" id="infoSec"><div class="secHead"><h4>项目与施工总览' + stageBadge + '</h4>' + action + '</div>' + body + merged + '</div>';
}
function flowInfoBodyHTML(r){
 const m=r.meta||{},editing=flowEditKey===r.k,active=r.stage==='跟进施工';
 const warn=m.planEnd&&(!m.planStart||m.planEnd<m.planStart)?(!m.planStart?'计划进场日期待确认':'计划完成早于计划进场，请核对'):m.planEnd&&r.stage!=='已完成'&&m.planEnd<todayStr()?'计划完成已逾期 '+daysBetween(m.planEnd,todayStr())+' 天':'';
 const dates=editing?'':display136('计划进场',m.planStart,active?'待定':'','pm136Date')+display136('计划完成',m.planEnd,active?'待定':'','pm136Date');
 const people=(infoEditKey===r.k?'':display136('总包联系人',r.sup,'','person'))+(editing?'':display136('安装负责人',r.owner,active?'未指派':'','person'));
 const line=(s,cls)=>s?'<dl class="'+cls+'">'+s+'</dl>':'';
 const grid=dates||people?'<div class="pm136Summary">'+line(dates,'pm136Dates')+line(people,'pm136People')+'</div>':'';
 const note=editing?flowInfoFormHTML(r):line(display136('流程备注',m.note),'pm136Note');
 return grid+note+(warn&&!editing?'<div class="warn23">'+esc(warn)+'</div>':'');
}

function group23(r){
 const b=document.getElementById('dBody');
 const nodes=[...b.children];
 const add=cls=>{const el=document.createElement('div');el.className=cls;b.append(el);return el;};
 const status=add('rc45Status'),left=add('rc44Left'),right=add('rc44Right'),photos=add('rc44Photos'),danger=add('rc44Danger');
 const sheet=document.createElement('div');
 sheet.className='pm136Overview';
 left.append(sheet);
 for(const el of nodes){
  if(el.querySelector('#stagePick')){el.dataset.rc44Part='stage';status.append(el);}
  else if(el.id==='infoSec'){el.dataset.rc44Part='info';sheet.append(el);}
  else if(el.id==='rc412Equip'){el.dataset.rc44Part='equipment';left.append(el);}
  else if(el.id==='flowInfoSec'){el.dataset.rc44Part='flow';sheet.prepend(el);}
  else if(el.matches('.liteProjectLedger')){el.dataset.rc44Part='ledger';right.append(el);}
  else if(el.querySelector('#nText')){el.dataset.rc44Part='progress';right.append(el);}
  else if(el.querySelector('.dzRow')||el.id==='galWrap')photos.append(el);
  else if(el.matches('.dangerRow'))danger.append(el);
  else left.append(el);
 }
}
function optionKey23(x){return String(x??'').trim().replace(/\s+/g,' ')}
function options23(values){return [...new Set(values.map(optionKey23).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'zh-CN'))}

function bindInfoSection(r){
  const k = r.k;

  const ovCopy = document.getElementById('ov150Copy');
  const ovToggle = document.getElementById('ov150CopyToggle');
  const ovMenu = document.getElementById('ov150CopyMenu');
  const ovCloseMenu = ()=>{ if(ovMenu){ ovMenu.hidden = true; if(ovToggle) ovToggle.setAttribute('aria-expanded','false'); } };
  const paste149 = document.getElementById('ovPasteOpen149');
  if(paste149) paste149.onclick = ev=>{ ev.stopPropagation(); ovCloseMenu(); openOverviewPaste149(k,paste149); };
  if(ovCopy) ovCopy.onclick = ev=>{
    ev.stopPropagation();
    ovCloseMenu();
    ov150CopyText(buildProjectShareText150(r, 'dispatch'), '「派工/安装版」');
  };
  if(ovToggle && ovMenu){
    ovToggle.onclick = ev=>{
      ev.stopPropagation();
      const willOpen = ovMenu.hidden;
      ovMenu.hidden = !willOpen;
      ovToggle.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    };
    ovMenu.querySelectorAll('[data-ov-tpl]').forEach(btn=>{
      btn.onclick = ev=>{
        ev.stopPropagation();
        const mode = btn.dataset.ovTpl || 'dispatch';
        const names = { dispatch:'「派工/安装版」', shipping:'「发货/物流版」', full:'「完整项目摘要」' };
        ovCloseMenu();
        ov150CopyText(buildProjectShareText150(r, mode), names[mode] || '项目信息');
      };
    });
    if(window._ov150DocClose) document.removeEventListener('click', window._ov150DocClose);
    window._ov150DocClose = ev=>{ if(!ev.target.closest || !ev.target.closest('#ov150CopyWrap')) ovCloseMenu(); };
    document.addEventListener('click', window._ov150DocClose);
    if(window._ov150EscClose) document.removeEventListener('keydown', window._ov150EscClose, true);
    window._ov150EscClose = ev=>{
      if(ev.key !== 'Escape' || !ovMenu.isConnected || !ovToggle.getClientRects().length || ovMenu.hidden) return;
      ev.preventDefault(); ev.stopImmediatePropagation();
      ovCloseMenu(); ovToggle.focus({preventScroll:true});
    };
    document.addEventListener('keydown', window._ov150EscClose, true);
  }
  document.querySelectorAll('#infoSec [data-ov-copy-val]').forEach(btn=>{
    btn.onclick = ev=>{
      ev.stopPropagation();
      ov150CopyText(btn.dataset.ovCopyVal, btn.dataset.ovCopyLbl || '');
    };
  });
  document.querySelectorAll('#infoSec [data-ov-go-photos]').forEach(btn=>{
    btn.onclick = ev=>{
      ev.stopPropagation();
      if(typeof rc44SetTab === 'function'){
        rc44SetTab('photos');
        requestAnimationFrame(()=>document.getElementById('rc43Panel')?.scrollIntoView({behavior:'smooth', block:'nearest'}));
      }
    };
  });
  document.querySelectorAll('#infoSec img[data-ov-src]').forEach(img=>{
    const raw = img.dataset.ovSrc;
    if(!raw) return;
    if(typeof thumb122 === 'function'){
      thumb122(raw).then(u=>{ if(img.isConnected) img.src = u; }).catch(()=>{ if(img.isConnected) img.closest('.ov151Thumb')?.classList.add('err'); });
    }else{
      img.src = raw;
    }
  });
  const e = document.getElementById('fxEdit');
  if(e) e.onclick = ()=>{
    if(rc412Draft||flowEditKey){toast('请先保存或取消当前编辑');return;}
    infoEditKey = k; infoDirty = false;
    openDrawer(r.idx);
    if(pm149DesktopEditFocus())setTimeout(()=>{
      const el=document.getElementById('ie_proj');
      if(infoEditKey===k&&el&&pm149DesktopEditFocus()&&!document.activeElement?.matches('input,textarea,select,[contenteditable]')){
        el.focus({preventScroll:true});el.select();
      }
    },80);
  };
  const pasteEditor=document.getElementById('ieRecognize150');
  if(pasteEditor) pasteEditor.onclick=()=>{const close=document.querySelector('#iePasteMount150 #ovPasteClose149');if(close)close.click();else openOverviewPaste149(k,pasteEditor,true);};
  const sv0 = document.getElementById('ieSave');
  if(sv0) sv0.onclick = ()=> saveInlineEdit(k);
  const cc0 = document.getElementById('ieCancel');
  if(cc0) cc0.onclick = ()=> cancelInfoEdit(k);
  document.querySelectorAll('#infoSec .ieF input, #infoSec .ieF select, #infoSec .ieF textarea').forEach(el=>{
    el.oninput = ()=>{ infoDirty = true; autosizeIe(); };
    el.onchange = ()=>{ infoDirty = true; };
  });
  const ieStage = document.getElementById('ie_stage'), ieSub = document.getElementById('ie_sub');
  if(ieStage && ieSub){
    ieStage.addEventListener('change', ()=>{
      const on = ieStage.value === '跟进施工';
      ieSub.disabled = !on;
      ieSub.title = on ? '' : '仅「跟进施工」阶段可用';
    });
  }
  const ieFormEl = document.getElementById('ieForm');
  if(ieFormEl){
    ieFormEl.onkeydown = ev=>{
      if(ev.key === 'Escape'){ ev.preventDefault(); cancelInfoEdit(k); return; }
      if(ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)){ ev.preventDefault(); saveInlineEdit(k); }
    };
  }
  /* 展开后先按内容撑一次高度 */
  autosizeIe();
  const sv = document.getElementById('fxSave');
  if(sv) sv.onclick = ()=>saveInfoFields(k);
  const cc = document.getElementById('fxCancel');
  if(cc) cc.onclick = ()=>cancelInfoEdit(k);
  INFO_FIELDS.forEach(([f,,max])=>{
    const el = document.getElementById('fx_'+f);
    if(!el) return;
    el.oninput = ()=>{
      infoDirty = true;
      const c = document.querySelector('.flc[data-for="'+f+'"]');
      if(c) c.textContent = el.value.length + '/' + max;
    };
  });
}
function collectInfo(){
  const v = id => (document.getElementById('fx_'+id)||{}).value || '';
  const out = {};
  INFO_FIELDS.forEach(([f])=>{ out[f] = v(f).trim(); });
  return out;
}
function cancelInfoEdit(k){
  const go = ()=>{
    infoEditKey = null; infoDirty = false;
    reopenDrawerKeepScroll(k);
  };
  if(!infoDirty){ go(); return; }
  uiConfirm('放弃未保存的修改？', {title:'放弃修改', okText:'放弃', cancelText:'继续编辑', danger:true})
    .then(ok=>{ if(ok) go(); });
}
async function saveInfoFields(k){
  const r = DATA.find(x=>x.k===k);
  if(!r){ toast('项目不存在或已被删除'); return; }
  const val = collectInfo();
  /* 校验 1：长度（maxlength 已限，这里兜底防粘贴越界） */
  for(const [f,label,max] of INFO_FIELDS){
    if(val[f].length > max){ toast(label+' 超出 '+max+' 字上限（当前 '+val[f].length+' 字）'); return; }
  }
  /* 校验 2：总包/地址里写了电话就必须含数字 */
  if(/电话|手机|联系方式/.test(val.sup) && !/\d/.test(val.sup)){
    toast('总包联系人里写了联系方式，但没有号码，请补充或删掉该词'); return;
  }
  /* 校验 3：没有实际修改 */
  /* 「有没有改动」必须按 INFO_FIELDS 的真实字段比：
     以前这里用了 contact（早被拆成 sup/addr），cur.contact 恒为空，
     于是「改了没有」和「是否全空」两处判断都跟真实字段对不上。 */
  const cur = {};
  INFO_FIELDS.forEach(([f])=>{ cur[f] = r[f] || ''; });
  const changed = INFO_FIELDS.some(([f])=> val[f] !== cur[f]);
  if(!changed){
    infoEditKey = null; infoDirty = false;
    openDrawer(r.idx); toast('没有检测到修改'); return;
  }
  /* 校验 4：把七项全部清空才二次确认，并列出实际会清掉哪几项；
     有内容不会被误判成「都为空」，也不会拿空表去覆盖。 */
  if(INFO_FIELDS.every(([f])=> !val[f])){
    const willClear = INFO_FIELDS.filter(([f])=> String(cur[f]||'').trim()).map(([,label])=>label);
    if(!willClear.length){
      infoEditKey = null; infoDirty = false;
      openDrawer(r.idx); toast('七项本来就是空的，没有可清的内容'); return;
    }
    if(!(await uiConfirm('这次保存会清空 ' + willClear.length + ' 项：' + willClear.join('、') + '。\n\n清空后在本机生效。',
      {title:'清空项目信息', okText:'清空', danger:true}))) return;
  }
  const keys = r.aliasKeys || [k];
  const orig = r.origFields || {};
  const prev = {};
  keys.forEach(kk=>{ prev[kk] = JSON.parse(JSON.stringify((store.fields||{})[kk] || {})); });
  store.fields = store.fields || {};
  keys.forEach(kk=>{
    const cur = Object.assign({}, store.fields[kk] || {});
    delete cur.contact;                                  /* 已拆成 sup / addr，旧的整段覆盖作废 */
    INFO_FIELDS.forEach(([f])=>{
      if(val[f] !== (orig[f] || '')) cur[f] = val[f];   /* 与原表不同 → 记覆盖 */
      else delete cur[f];                               /* 改回原值 → 撤销该字段覆盖 */
    });
    if(Object.keys(cur).length) store.fields[kk] = cur;
    else delete store.fields[kk];
  });
  /* 落盘：先看写没写进去，再决定要不要回读校验。
     以前不管写入成没成，都直接去回读，于是把「存储不可用」误报成
     「保存失败：写入本地存储未生效」，还把用户刚改的值撤掉了。 */
  const wrote = saveStore();
  if(!wrote){
    /* 内存里已经改好：不回滚，标明"只在本次会话有效" */
    infoEditKey = null; infoDirty = false;
    rebuild(); render();
    const rw = DATA.find(x=>x.k===k); if(rw) openDrawer(rw.idx);
    toast('已改（仅本次会话）：本地存储不可用，刷新会丢');
    return;
  }
  let readbackOK = true;
  try{
    const raw = JSON.parse(localStorage.getItem(LS_KEY) || '{}');
    const got = JSON.stringify((raw.fields||{})[k] || null);
    const want = JSON.stringify((store.fields||{})[k] || null);
    readbackOK = (got === want);
  }catch(e){ readbackOK = false; }
  if(!readbackOK){
    /* 写成功但回读不一致：多半是另一个标签页同时改过本地数据。
       改动已在内存生效，不回滚；提示刷新后重新保存。 */
    infoEditKey = null; infoDirty = false;
    rebuild(); render();
    const rr = DATA.find(x=>x.k===k); if(rr) openDrawer(rr.idx);
    toast('已改，但没写进本地存储：可能另一个窗口同时改过，请刷新后重试');
    return;
  }
  infoEditKey = null; infoDirty = false;
  rebuild(); render();
  const r2 = DATA.find(x=>x.k===k);
  if(r2) openDrawer(r2.idx);
  toast('项目信息已保存', {label:'撤销', fn:()=>{
    keys.forEach(kk=>{
      if(Object.keys(prev[kk]).length) store.fields[kk] = prev[kk];
      else delete store.fields[kk];
    });
    saveStore(); rebuild(); render();
    const r3 = DATA.find(x=>x.k===k);
    if(r3) openDrawer(r3.idx);
    toast('已撤销修改');
  }});
}
function restoreInfoFields(k){
  const r = DATA.find(x=>x.k===k); if(!r) return;
  const keys = r.aliasKeys || [k];
  keys.forEach(kk=>{ delete (store.fields||{})[kk]; });
  saveStore(); rebuild(); render();
  reopenDrawerKeepScroll(k);
  toast('已恢复源表内容');
}

function closeDrawer(force){
  if(rc412Draft){toast("请先保存或取消设备配置编辑");return;}
  if(!force&&flowEditKey){toast('请先保存或取消流程信息编辑');return;}
  liteRememberDraft();
  if(!force && infoEditKey && infoDirty){
    uiConfirm('项目信息还有未保存的修改，确定放弃？',
      {title:'放弃修改', okText:'放弃', cancelText:'继续编辑', danger:true})
      .then(ok=>{ if(ok){ infoEditKey = null; infoDirty = false; closeDrawer(true); } });
    return;
  }
  infoEditKey = null; infoDirty = false;
  const temporary=rc45Temporary;rc44Park();
  document.getElementById('drawer').classList.remove('on');
  rc43Key=null;rc43Tab='overview';curKey=null;rc45Temporary=null;rc45Excluded=null;
  if(ui.view==='list'){if(temporary)render();else rc43Apply();}
}
// Read the same current versions as the project overview, including screens created in dev3.
function screenList137(r){
 const heads=rc412Groups(r).filter(g=>g.heads.length===1&&!g.heads[0].archived&&
   g.versions.some(v=>v.screen137===true||v.data.note==='整屏尺寸，数量按屏计'))
   .sort((a,b)=>a.versions.at(-1).ts-b.versions.at(-1).ts).map(g=>g.heads[0]);
 const imageSpecs=ov150ImageSpecsHTML(ov150ImageGroups(r),'');
 const grouped=imageSpecs?'<div class="saved137 ov150GallerySpecs">'+imageSpecs+'</div>':'';
 const active=heads.filter(v=>!v.imageGroup149).map(v=>v.data);
 if(!active.length)return grouped;
 const isParts=it=>it&&(it.name==='配件清单'||it.model==='接收卡/电源/模组');
 const partsDetail=it=>(it.model&&it.model!=='接收卡/电源/模组'?it.model:(it.note||'')).trim();
 const extractNoteParts=note=>{
  const s=String(note||'').replace(/^整屏尺寸，数量按屏计[；;，,\s]*/,'').trim();
  return /(?:接收卡|电源|模组|备用模组)/.test(s)?s:'';
 };
 const screens=active.filter(it=>!isParts(it));
 const partsRows=active.filter(isParts);
 const noteParts=!partsRows.length?screens.map(it=>extractNoteParts(it.note)).filter(Boolean):[];
 const hasParts=partsRows.length>0||noteParts.length>0;
 const total=screens.length&&screens.every(it=>+it.quantity>0)?screens.reduce((n,it)=>n+Number(it.quantity),0):null;
 const countBadge=(txt)=>{const n=String(txt||'').split(/[·；;]+/).map(s=>s.trim()).filter(Boolean).length;return n?n+' 项':'—'};
 const headerStat=screens.length
  ?(screens.length+' 行'+(total?' · '+total+' 块':'')+(hasParts?' · 含配件':''))
  :('配件 '+countBadge(partsDetail(partsRows[0])));
 const screenHtml=screens.map(it=>'<div class="config137"><span>'+esc(it.name)+'</span><span>'+esc(it.model||'—')+'</span><b>'+esc(it.quantity?it.quantity+' 块':'—')+'</b></div>').join('');
 const partsHtml=(partsRows.length
  ?partsRows.map(it=>{const d=partsDetail(it);return '<div class="config137"><span>'+esc(it.name||'配件清单')+'</span><span>'+esc(d||'—')+'</span><b>'+esc(countBadge(d))+'</b></div>'})
  :noteParts.map(d=>'<div class="config137"><span>配件清单</span><span>'+esc(d)+'</span><b>'+esc(countBadge(d))+'</b></div>')
 ).join('');
 return grouped+'<section class="saved137"><div><strong>'+(hasParts?'屏幕与配件清单':'屏幕清单')+'</strong><b>'+esc(headerStat)+'</b></div>'+screenHtml+partsHtml+'</section>'
}
// Repair a legacy OCR list by appending a single archive/restore revision.
// Suggestions never merge rows, sum quantities, rewrite references, or run automatically.
function legacyOcrNoteParts149(v){
 const d=v?.data||{};if(d.name==='配件清单'||d.model==='接收卡/电源/模组')return '';
 const m=/^整屏尺寸，数量按屏计[；;](.+)$/.exec(d.note||'');if(!m)return '';
 const a=m[1].split(/\s*[·；;]\s*/);
 return a.length&&a.every(x=>/^(接收卡|电源|模组|备用模组)\s*\d{1,6}\s*(张|个|块|台|片)$/.test(x.trim()))?m[1]:''
}
function legacyOcrRows149(r){
 const groups=rc412Groups(r),rows=[];
 for(const g of groups){
  if(g.heads.length!==1||g.versions.some(v=>v.imageGroup149)||!g.versions.some(v=>v.screen137===true||v.data?.note==='整屏尺寸，数量按屏计'))continue;
  const v=g.heads[0];if(v.deleted149||v.projectKey!==r.k)continue;
  const origins=[...new Set(g.versions.map(x=>x.origin137).filter(Boolean))];
  const prev=v.parents.length===1?g.versions.find(p=>p.id===v.parents[0]):null;
  const noteParts=legacyOcrNoteParts149(v);
  const prevNote=v.data.note==='整屏尺寸，数量按屏计'&&prev&&!prev.archived&&RC412_FIELDS.filter(k=>k!=='note').every(k=>prev.data[k]===v.data[k])&&legacyOcrNoteParts149(prev)?prev.data.note:'';
  rows.push({v,noteParts,prevNote,configId:v.configId,birth:Math.min(...g.versions.map(x=>x.ts)),origins,ids:g.versions.map(x=>x.id),linked:false,keep:null});
 }
 if(!rows.length)return rows;
 // Scan both the original and edited ledger, including hidden/deleted and ambiguous rows.
 // IDs are exact stable keys. Never infer that a name match means a business reference.
 let refs;try{
  refs=new Set();
  const collect=x=>{for(const id of (typeof x==='string'?x:JSON.stringify(x||'')).match(/(?:cfgv|cfg)_[0-9a-f]{32}(?![0-9a-f])/g)||[])refs.add(id)};
  const bucket=lgBucket('devices',false);
  for(const item of [...lgBaseArr('devices'),...(bucket?.add||[]),...Object.values(bucket?.patch||{})])collect(item?.rc412Items);
  for(const logs of Object.values(store.logs||{}))for(const item of logs||[]){collect(item?.chain130?.configId);collect(item?.chain130?.versionId)}
 }catch{refs=null} // Fail closed if a reference source cannot be checked.
 const buckets=new Map();
 rows.sort((a,b)=>a.birth-b.birth||a.configId.localeCompare(b.configId));
 for(const row of rows){
  row.linked=!refs||refs.has(row.configId)||row.ids.some(id=>refs.has(id));
  if(row.v.archived||row.origins.length>1)continue;
  const signature=JSON.stringify([row.origins[0]||null,...RC412_FIELDS.map(k=>row.v.data[k]??'')]);
  const peers=buckets.get(signature)||[];peers.push(row);buckets.set(signature,peers)
 }
 for(const peers of buckets.values()){
  // A matching row already used by the business is not eligible for either side of this shortcut.
  const eligible=peers.filter(p=>!p.linked);for(const p of eligible.slice(1))p.keep=eligible[0];
 }
 return rows
}
function legacyOcrTag149(x){return new Date(x.birth).toLocaleString()+' · 编号 '+x.configId.slice(-8)}
function legacyOcrManage149(rows){
 if(!rows.length)return '';
 const button=(a,id,label,keep='')=>'<button type="button" class="btn sm ghost" data-oldocr149="'+a+'" data-oldid149="'+esc(id)+'" data-oldkeep149="'+esc(keep)+'">'+esc(label)+'</button>';
 return '<details class="legacyOcr149"><summary>管理旧识别记录 · '+rows.filter(x=>!x.v.archived).length+' 条在用</summary><p class="ghint">仅处理选中的一条。归档保留历史，可在这里恢复；来源未记录时，请先核对原图。</p>'+rows.map(x=>{
  const v=x.v,dt=v.data,src=x.origins.length===1?'来源标识 '+x.origins[0]:x.origins.length?'来源不一致，需人工核对':'来源未记录';
  let op=v.archived?button('restore',v.id,'恢复这条记录'):x.linked?'已有业务引用或引用未能核实，不可在这里归档。':
   x.keep?'疑似重复，保留 '+esc(legacyOcrTag149(x.keep))+'。 '+button('duplicate',v.id,'核对并归档重复项',x.keep.v.id):button('archive',v.id,'核对并归档误识别');
  if(!v.archived&&!x.linked&&x.noteParts)op+=' '+button('strip',v.id,'只移除本屏配件备注');
  if(!v.archived&&!x.linked&&x.prevNote)op+=' '+button('undo-strip',v.id,'恢复上一版配件备注');
  return '<div class="rc412Card"><b>'+esc(dt.name)+' · '+(v.archived?'已归档':'在用')+'</b><div>'+esc([dt.model,dt.quantity?'记录数量 '+dt.quantity:'',dt.note&&dt.note!==dt.model?dt.note:''].filter(Boolean).join('；'))+'</div><small>'+esc(legacyOcrTag149(x)+' · '+src)+'</small><div>'+op+'</div></div>'
 }).join('')+'</details>'
}
async function legacyOcrAction149(r,action,id,keepId){
 if(!can130||r.k!==curKey||!['archive','duplicate','restore','strip','undo-strip'].includes(action))return;
 const resolve=()=>{
  if(curKey!==r.k||!can130||syncBusy||davBusy||lsStale||lite05Unsaved||lite05ImportBusy||lite06ExportBusy||lgEdit||rc45FormActive())throw Error('当前正在编辑、同步或有未保存更改，请稍后重新核对。');
  const live=liteByRef(r.k);if(!live)throw Error('项目已变更，请刷新。');
  const rows=legacyOcrRows149(live),x=rows.find(y=>y.v.id===id);
  if(!x||x.v.archived!==(action==='restore'))throw Error('记录已变更，请刷新后重新选择。');
  if(action!=='restore'&&x.linked)throw Error('已有业务引用或引用无法核实，本次未归档。');
  if(action==='duplicate'&&(!x.keep||x.keep.v.id!==keepId))throw Error('保留记录或来源已变化，本次未归档。');
  if(action==='strip'&&!x.noteParts||action==='undo-strip'&&!x.prevNote)throw Error('备注已变化，本次未修改。');
  return {live,x}
 };
 try{
  const {x}=resolve();
  const noteEdit=action==='strip'||action==='undo-strip';
  const what=noteEdit?(action==='strip'?'仅移除本屏的配件备注':'恢复本屏上版配件备注'):action==='restore'?'恢复这条旧识别记录':action==='duplicate'?'只归档以下重复记录':'只归档以下误识别记录';
  const message=what+'：\n'+x.v.data.name+' · '+legacyOcrTag149(x)+'\n'+[x.v.data.model,x.v.data.note!==x.v.data.model?x.v.data.note:''].filter(Boolean).join('；')+
   (action==='duplicate'?'\n保留：'+legacyOcrTag149(x.keep)+(x.origins.length?'':'\n两条均无原图标识。只有你确认它们来自同一张图才继续。'):'')+
   (noteEdit?'\n屏幕规格与数量原样保留；不会改其他记录。':action==='restore'?'\n恢复后此记录会重新出现在清单中。':'\n不会相加数量，不会改其他记录。归档后可恢复。');
  if(!await uiConfirm(message,{title:what,okText:noteEdit?'确认修改这条备注':action==='restore'?'确认恢复':'确认归档这一条',cancelText:'取消',danger:action!=='restore'}))return;
  const now=resolve();
  if(noteEdit)rc412Append(now.live,{...now.x.v.data,note:action==='strip'?'整屏尺寸，数量按屏计':now.x.prevNote},now.x.v,false);
  else rc412Append(now.live,now.x.v.data,now.x.v,action!=='restore');refresh();
  toast(noteEdit?'仅已更新本屏配件备注，屏幕规格和数量未变':action==='restore'?'已恢复该识别记录':'仅已归档所选记录，可在管理旧识别记录中恢复')
 }catch(e){toast(e.message)}
}

function equipmentGallery137(r,equip,wrap){
 const saved=screenList137(r),manage=can130?legacyOcrManage149(legacyOcrRows149(r)):'';
 if(can130&&!equip.length)window.Equipment137?.empty(r.k);
 let box=wrap.querySelector('#equipGallery137');
 if(!box&&(saved||manage)){
  box=document.createElement('div');box.className='sec';box.id='equipGallery137';
  box.innerHTML='<h4><span class="hT">设备清单</span><i class="hRule"></i></h4>';
  wrap.prepend(box)
 }
 if(!box)return;
 if(saved){
  const heading=box.querySelector('h4');
  if(heading)heading.insertAdjacentHTML('afterend',saved);
  else box.insertAdjacentHTML('afterbegin',saved);
 }
 if(manage)box.insertAdjacentHTML('beforeend',manage);
 box.querySelectorAll('[data-oldocr149]').forEach(b=>b.onclick=()=>legacyOcrAction149(r,b.dataset.oldocr149,b.dataset.oldid149,b.dataset.oldkeep149));
 if(can130&&equip.length)window.Equipment137?.mount(r,box,equip)
}

function renderGallery(r){gallery103=[];
  const sign = imgList(r,'sign'), equip = imgList(r,'equip'), site = imgList(r,'site');
  const wrap = document.getElementById('galWrap');
  const total = sign.length + equip.length + site.length;
  wrap.innerHTML = total
    ? (gallery(equip,'设备清单',r.k) + gallery(sign,'验收单',r.k) + gallery(site,'现场记录',r.k))
    : `<div class="sec"><h4><span class="hT">影像</span><i class="hRule"></i></h4><div class="galEmpty">暂无项目图片</div></div>`;

  const hid = ((store.hideImgs||{})[r.k]||[]);
  if(hid.length){
    wrap.insertAdjacentHTML('beforeend',
      `<div class="restoreBar">本机已移除 ${hid.length} 张原表影像 · <button id="restoreHid">全部恢复</button></div>`);
    const rb = document.getElementById('restoreHid');
    if(rb) rb.onclick = ()=>{
      store.hideImgs[r.k] = [];
      saveStore(); refresh(); toast('已恢复 '+hid.length+' 张原表影像');
    };
  }

  equipmentGallery137(r,equip,wrap);lazy103(wrap);document.querySelectorAll('#galWrap .gi').forEach(el=>{
    el.onclick = ev=>{
      if(ev.target.closest('.del')) return;
      openLB(gallery103[el.dataset.preview], el.dataset.cap, el.dataset.deldyn, el.dataset.delfile);
    };
    const b = el.querySelector('.del');
    if(b) b.onclick = ev=>{
      ev.stopPropagation();
      if(el.dataset.deldyn) delDynImg(r, el.dataset.deldyn);
      else if(el.dataset.delfile) delStaticImg(r.k, el.dataset.delfile);
    };
  });

  document.querySelectorAll('#dBody [data-dz]').forEach(z=>{
    const kind=z.dataset.dz;
    z.setAttribute('role','button');
    z.setAttribute('aria-label',kind==='equip'?'添加设备清单图片并识别':'添加'+(KIND_NAME[kind]||'项目资料')+'图片');
    z.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();z.click()}};
    if(kind==='equip'){
      z.querySelector('.dzi').textContent='＋';
      z.querySelector('.dzt').insertAdjacentHTML('beforeend','<small class="pick137">选图识别</small>');
    }
    bindDrop(z, (files)=>uploadToProject(r,kind,files,z));
  });
}

/* 删除本机上传的图片（可撤销） */
const removed136=new Map();
let review136=null;
function missing136(hashes,keep){
 const counts=new Map(),out=[];
 for(const h of keep)counts.set(h,(counts.get(h)||0)+1);
 hashes.forEach((h,i)=>{if(counts.get(h))counts.set(h,counts.get(h)-1);else out.push(i)});
 return out
}
async function guard136(remote,local,images,down=false){
 const hashes=await scImageHashes(images);
 const src=down?local.images:images,keys=down?await scImageHashes(src):hashes;
 const ids=missing136(keys,down?hashes:local.ih);
 if(!ids.length)return;
 const tag=JSON.stringify([remote.token,down?local.signature:null,down,ids.map(i=>keys[i]).sort()]);
 if(!down){
  const allowed=new Map(removed136);
  if(remote.token===syncState.base&&ids.every(i=>{
   const k=JSON.stringify([remote.token,keys[i]]),n=allowed.get(k)||0;
   allowed.set(k,n-1);return n>0
  }))return;
  if(review136?.tag===tag&&review136.ok){review136=null;return}
 }
 const rows=ids.map(i=>{
  const o=src[i],r=DATA.find(r=>r.k===o.pkey||r.aliasKeys?.includes(o.pkey));
  return [r?.proj||o.pkey,({equip:'设备清单',site:'现场',sign:'签收'})[o.kind]||o.kind,o.name||o.orig||'未命名图片'].join(' · ')
 });
 review136={tag,rows,down};
 conflict103=true;
 throw Error((down?'云端已移除 ':'本机已移除 ')+ids.length+' 张图片，请核对下方清单')
}
function show136(body){
 const x=review136;
 if(!x||!scErr||syncBusy||!scErr.includes('请核对下方清单'))return;
 const retry=body.querySelector('#retry103'),card=document.createElement('section');
 retry.hidden=true;retry.after(card);card.className='pc103';
 const list=document.createElement('ol');list.style.cssText='max-height:180px;overflow:auto;overflow-wrap:anywhere;padding-left:22px';
 x.rows.forEach(s=>{const li=document.createElement('li');li.textContent=s;list.append(li)});
 const b=document.createElement('button');b.className='btn primary';b.textContent=x.down?'按云端更新本机':'确认本机删除';
 const hint=document.createElement('p');
 hint.textContent=x.down?'将先下载本机备份，再按云端更新。':'仅移除上列图片，同时保存本机其他改动。提交前自动备份原云端记录。';
 card.append(list,hint,b);
 b.onclick=async()=>{
  if(syncBusy||review136!==x)return;
  
  if(syncBusy||review136!==x)return;
  await scRun(async()=>{
   const l=await scLocal(),r=scRemote=await scRemoteRead();
   if(x.down){
    if(l.signature!==syncState.local||JSON.parse(x.tag)[0]!==r.token||JSON.parse(x.tag)[1]!==l.signature)throw Error('本机或云端有新改动，未覆盖本机，请重试以重新合并。');
    quickProtect(l.data,r.data.store);
    if(!await scApply(r,l,'replace',false))throw Error('已取消，请核对下方清单');
    if(!syncState.aligned)throw Error('本机与云端仍有差异，请重试');
   }else{
    if(r.token!==syncState.base||JSON.parse(x.tag)[0]!==r.token){
     review136=null;
     if(r.data&&l.signature===syncState.local&&r.data.rc47ImageHash===await scHash(l.ih)){
      quickProtect(l.data,r.data.store);await scApply(r,l,'replace',true);
      if(syncState.aligned){quickOn();return}
     }
     throw Error('其他设备已更新云端，未提交删除。请重试以读取最新记录。')
    }
    syncState.auto=syncState.aligned=true;x.ok=true;
    try{await scPush(true)}finally{x.ok=false}
   }
   review136=null;quickSeen=l.g;wake104=false;quickOn()
  },true)
 }
}

async function delDynImg(r, id){
  let rec = null;
  try{
    const all = await idbAll();
    rec = all.find(o=>o.id === Number(id));
  }catch(e){}
  if(!rec){ toast('图片不存在，可能已被删除'); rebuild(); render(); renderGallery(r); return; }
  if(!(await uiConfirm('删除这张图片？\n本机影像库中的该文件会被清除，可撤销。',
      {title:'删除图片', okText:'删除', danger:true}))) return;
  try{
    const key136=JSON.stringify([syncState.base,await imageHash122(rec)]);
    await idbDel(rec.id);
    removed136.set(key136,(removed136.get(key136)||0)+1);
    await reloadImgs();
    setSaveState(true);
    rebuild(); render();
    const rr = DATA.find(x=>x.k===r.k);
    if(rr) openDrawer(rr.idx);
    toast('已删除图片', {label:'撤销', fn:async()=>{
      try{
        await idbAdd({pkey:rec.pkey, kind:rec.kind, name:rec.name, orig:rec.orig,
          size:rec.size, sig:rec.sig, data:rec.data, ts:rec.ts});
        await reloadImgs(); rebuild(); render();
        const r2 = DATA.find(x=>x.k===rec.pkey);
        if(r2) openDrawer(r2.idx);
        removed136.delete(key136);toast('已恢复图片');
      }catch(e){ toast('恢复失败：'+e.message); }
    }});
  }catch(e){ toast('删除失败：'+e.message); }
}

/* 从终端移除原表影像（源文件不动，可恢复） */
async function delStaticImg(rk, file){
  if(!(await uiConfirm('从终端移除这张图片？\n源文件仍在 assets 目录 / 便携包内，可随时恢复。',
      {title:'移除图片', okText:'移除', danger:true}))) return;
  store.hideImgs = store.hideImgs || {};
  const arr = store.hideImgs[rk] = (store.hideImgs[rk] || []);
  if(!arr.includes(file)) arr.push(file);
  saveStore();
  rebuild(); render();
  const r = DATA.find(x=>x.k===rk);
  if(r) openDrawer(r.idx);
  toast('已移除原表影像（源文件保留）', {label:'撤销', fn:()=>{
    store.hideImgs[rk] = (store.hideImgs[rk]||[]).filter(x=>x!==file);
    saveStore(); rebuild(); render();
    const r2 = DATA.find(x=>x.k===rk);
    if(r2) openDrawer(r2.idx);
    toast('已恢复该图片');
  }});
}

/* ---------- 流程信息：默认读，点了「编辑」才变表单 ---------- */
let flowEditKey = null;    /* 哪条项目的流程信息正在编辑 */
function flowInfoFormHTML(r){
  const m = r.meta || {};
  const hint = r.stage === '跟进施工' ? '两项日期为计划节点' : '子状态仅在「跟进施工」阶段可改';
  return `<div class="ieForm" id="flowInfoForm">
    <div class="ieGrid">
      <label class="ieF"><span>安装负责人</span><input id="mOwner" placeholder="未指派" value="${esc(r.owner||'')}" autocomplete="off"></label>
      <label class="ieF"><span>子状态</span><select id="mSub" ${r.stage==='跟进施工'?'':'disabled title="仅「跟进施工」阶段可用"'}>${SUB_STAGES.map(v=>`<option value="${v}"${(r.sub||'跟进')===v?' selected':''}>${v}</option>`).join('')}</select></label>
      <label class="ieF"><span>计划进场</span><input type="date" id="mStart" value="${esc(m.planStart||'')}"></label>
      <label class="ieF"><span>计划完成</span><input type="date" id="mEnd" value="${esc(m.planEnd||'')}"></label>
      <label class="ieF fw"><span>备注</span><textarea id="mNote" placeholder="卡点、甲方要求、待确认事项…">${esc(m.note||'')}</textarea></label>
    </div>
    <div class="ieActs">
      <button class="btn primary sm" id="mSave">保存</button>
      <button class="btn sm" id="mCancel">取消</button>
      <span class="hint">${hint}</span>
    </div>
  </div>`;
}

function bindFlowInfo(r){
  const ed = document.getElementById('flowEdit');
  if(ed) ed.onclick = ()=>{
    if(rc412Draft||infoEditKey){toast('请先保存或取消当前编辑');return;}
    flowEditKey = r.k;
    reopenDrawerKeepScroll(r.k);
    if(pm149DesktopEditFocus())requestAnimationFrame(()=>{if(flowEditKey===r.k&&pm149DesktopEditFocus())document.getElementById('mOwner')?.focus({preventScroll:true});});
  };
  const cc = document.getElementById('mCancel');
  if(cc) cc.onclick = ()=>{ flowEditKey = null; reopenDrawerKeepScroll(r.k); };
  const sv = document.getElementById('mSave');
  if(sv) sv.onclick = ()=> saveFlow(r.k);
  document.querySelectorAll('#flowInfoForm input, #flowInfoForm select, #flowInfoForm textarea').forEach(el=>{
    el.oninput = ()=> autosizeIe();
  });
  autosizeIe();
}

function saveFlow(k){
  const g = id => (document.getElementById(id)||{}).value || '';
  const r0 = DATA.find(x=>x.k===k);
  if(!r0){ toast('项目不存在或已被删除'); return; }
  const obj = {
    owner: g('mOwner').trim(),
    sub: g('mSub') || '',
    subManual: 1,            /* 手动选过子状态：以后不再被文本识别覆盖 */
    planStart: g('mStart'),
    planEnd: g('mEnd'),
    note: g('mNote').trim()
  };
  if(obj.planStart && obj.planEnd && obj.planStart > obj.planEnd){
    toast('计划进场不能晚于计划完成'); return;
  }
  store.meta = store.meta || {};
  (r0.aliasKeys || [k]).forEach(kk=>{
    store.meta[kk] = Object.assign({}, store.meta[kk]||{}, obj);
  });
  flowEditKey = null;            /* 保存后收起表单，回到规格表 */
            /* 保持展开，方便立刻核对 */
  const wrote=saveStore(); rebuild(); render();
  reopenDrawerKeepScroll(k);
  if(wrote)toast('流程信息已保存');
}
/* ---------- 列表内联编辑：项目名 / 阶段 ---------- */
function inlineRename(el, r){
  if(el.querySelector('input')) return;              /* 已在编辑态 */
  const old = el.textContent;
  const inp = document.createElement('input');
  inp.type = 'text'; inp.value = old; inp.className = 'inlineInp';
  el.innerHTML = ''; el.appendChild(inp);
  inp.focus(); inp.select();
  let done = false;
  const commit = (save)=>{
    if(done) return; done = true;
    const val = inp.value.trim();
    if(save && val && val !== old){
      const ks = r.aliasKeys && r.aliasKeys.length? r.aliasKeys : [r.k];
      store.rename = store.rename || {};
      ks.forEach(kk=>{ store.rename[kk] = val; });
      const wrote=saveStore(); rebuild(); render();
      if(wrote)toast('项目已改名为「'+val+'」');
    }else{
      el.textContent = old;                          /* 取消/未改则还原 */
    }
  };
  inp.onkeydown = e=>{
    if(e.key === 'Enter'){ e.preventDefault(); commit(true); }
    else if(e.key === 'Escape'){ e.preventDefault(); commit(false); }
  };
  inp.onblur = ()=>commit(true);
  inp.onclick = e=>e.stopPropagation();
}
/* 品牌内联编辑：双击 → 输入框 → 回车/失焦保存，Esc 取消 */
function inlineBrand(el, r){
  if(el.querySelector('input')) return;
  const old = el.textContent === '—' ? '' : el.textContent;
  const inp = document.createElement('input');
  inp.type = 'text'; inp.value = old; inp.className = 'inlineInp';
  inp.placeholder = '品牌名';
  el.innerHTML = ''; el.appendChild(inp);
  inp.focus(); inp.select();
  let done = false;
  const commit = (save)=>{
    if(done) return; done = true;
    const val = inp.value.trim();
    if(save && val !== old){
      const ks = r.aliasKeys && r.aliasKeys.length? r.aliasKeys : [r.k];
      store.brand = store.brand || {};
      ks.forEach(kk=>{
        if(val) store.brand[kk] = val;
        else delete store.brand[kk];          /* 清空即还原源表 */
      });
      const wrote=saveStore(); rebuild(); render();
      if(wrote)toast(val? '品牌已改为「'+val+'」' : '已还原品牌');
    }else{
      el.textContent = old || '—';
    }
  };
  inp.onkeydown = e=>{
    if(e.key === 'Enter'){ e.preventDefault(); commit(true); }
    else if(e.key === 'Escape'){ e.preventDefault(); commit(false); }
  };
  inp.onblur = ()=>commit(true);
  inp.onclick = e=>e.stopPropagation();
}
/* 最新进展列悬停提示：列出最近若干条进展（最多 5 条，倒序） */
function recentTip(r){
  const list = (r.entries||[]).slice().reverse().slice(0,5);
  if(!list.length) return '暂无进展记录';
  return '近期进展：\n' + list.map(e=>{
    const d = e.date? e.date.slice(5) : '—';
    const tag = e.fix? '[维修] ' : (e.local? '[新增] ' : '');
    return '· ' + d + '  ' + tag + e.text;
  }).join('\n');
}
function inlineStageMenu(el, r){
  const old = document.getElementById('stageMenu');
  if(old) old.remove();
  const menu = document.createElement('div');
  menu.id = 'stageMenu'; menu.className = 'stageMenu';
  STAGES.forEach(s=>{
    const b = document.createElement('button');
    b.className = s===r.stage? 'cur' : '';
    b.textContent = s + (s===r.stage? ' ✓' : '');
    b.onclick = ev=>{
      ev.stopPropagation();
      menu.remove();
      if(s !== r.stage) setStageInline(r.k, s);
    };
    menu.appendChild(b);
  });
  const rect = el.getBoundingClientRect();
  menu.style.top = (rect.bottom + 4) + 'px';
  menu.style.left = rect.left + 'px';
  document.body.appendChild(menu);
  const close = ev=>{
    if(ev.target.closest && ev.target.closest('#stageMenu')) return;
    menu.remove(); document.removeEventListener('click', close, true);
    window.removeEventListener('scroll', close, true);
  };
  setTimeout(()=>{ document.addEventListener('click', close, true); window.addEventListener('scroll', close, true); }, 0);
}
/* ============ 置顶 / 颜色标记（只影响呈现，不动项目数据） ============ */
function saveMark(k, patch){
  store.mark = store.mark || {};
  const cur = Object.assign({}, store.mark[k] || {}, patch);
  if(!cur.pin && !cur.color) delete store.mark[k];
  else store.mark[k] = Object.assign(cur, {ts: Date.now()});
  return saveStore();
}
function togglePin(r){
  const on = !((store.mark||{})[r.k] || {}).pin;
  const wrote=saveMark(r.k, {pin: on? 1 : 0});
  rebuild(); render();
  if(!wrote)return;
  toast(on? '已置顶 · 按颜色重要度排序' : '已取消置顶');
}
function setMarkColor(k, color){
  const wrote=saveMark(k, {color: color || ''});
  rebuild(); render();
  if(!wrote)return;
  toast(color? '已设置 '+projectMarkTitle({color})+' · 排序已更新' : '已清除颜色重要度');
}
function inlineColorMenu(el, r){
  const old = document.getElementById('markMenu');
  if(old) old.remove();
  const menu = document.createElement('div');
  menu.id = 'markMenu'; menu.className = 'markMenu';
  const grid = document.createElement('div');
  grid.className = 'mgrid markPriorityGrid';
  const title=document.createElement('div'); title.className='markPriorityTitle'; title.textContent='项目重要度 · 由高到低'; menu.appendChild(title);
  MARK_COLORS.forEach(c=>{
    const b = document.createElement('button');
    const selected=String(r.color||'').toLowerCase()===c.v;
    b.className = 'mc markPriorityChoice' + (selected? ' cur' : '');
    b.style.setProperty('--mark-color',c.v);
    b.title = c.rank+'级 · '+c.n+' · '+c.label;
    b.setAttribute('aria-pressed',String(selected));
    b.innerHTML='<i aria-hidden="true"></i><span>'+esc(c.rank+' '+c.label)+'</span>';
    b.onclick = ev=>{ ev.stopPropagation(); menu.remove(); setMarkColor(r.k, c.v); };
    grid.appendChild(b);
  });
  menu.appendChild(grid);
  const help=document.createElement('div'); help.className='markPriorityHelp'; help.textContent='置顶优先；同组按颜色排序；紫色为维修 / 售后，风险另行判断'; menu.appendChild(help);
  const clr = document.createElement('button');
  clr.className = 'clr';
  clr.textContent = r.color? '清除重要度标记' : '不设重要度标记';
  clr.onclick = ev=>{ ev.stopPropagation(); menu.remove(); if(r.color) setMarkColor(r.k, ''); };
  menu.appendChild(clr);
  document.body.appendChild(menu);
  /* 贴住色点，越界自动翻转，避免被窗口边缘裁掉 */
  const rect = el.getBoundingClientRect();
  const w = menu.offsetWidth || 186, h = menu.offsetHeight || 96;
  const left = Math.max(8, Math.min(rect.left - 4, window.innerWidth - w - 8));
  let top = rect.bottom + 6;
  if(top + h > window.innerHeight - 8) top = Math.max(8, rect.top - h - 6);
  menu.style.left = left + 'px';
  menu.style.top = top + 'px';
  const close = ev=>{
    if(ev.target.closest && ev.target.closest('#markMenu')) return;
    menu.remove(); document.removeEventListener('click', close, true);
    window.removeEventListener('scroll', close, true);
  };
  setTimeout(()=>{ document.addEventListener('click', close, true); window.addEventListener('scroll', close, true); }, 0);
}


/* 同名合并出来的项目带 aliasKeys（多个键）。写阶段必须整组写：
   读的时候取「组内最后一个非空」，只写一个键时，别的键上的旧值会把它盖回去，
   表现就是「提示改成功、列表没变」。 */
function stageKeysOf(r){
  return (r && r.aliasKeys && r.aliasKeys.length) ? r.aliasKeys : (r ? [r.k] : []);
}
function stageSnapshot(ks){
  const o = {};
  ks.forEach(k=>{
    o[k] = Object.prototype.hasOwnProperty.call(store.stage, k) ? store.stage[k] : undefined;
  });
  return o;
}
function stageRestore(snap){
  Object.keys(snap).forEach(k=>{
    if(snap[k] === undefined) delete store.stage[k];
    else store.stage[k] = snap[k];
  });
}
function repairSnapshot(ks){
  const rep = store.repair || {}, o = {};
  ks.forEach(k=>{
    o[k] = Object.prototype.hasOwnProperty.call(rep, k) ? rep[k] : undefined;
  });
  return o;
}
function repairRestore(snap){
  store.repair = store.repair || {};
  Object.keys(snap).forEach(k=>{
    if(snap[k] === undefined) delete store.repair[k];
    else store.repair[k] = snap[k];
  });
}
function burst113(){
 try{
 if(document.hidden||matchMedia('(prefers-reduced-motion: reduce)').matches||!Element.prototype.animate)return;
 const layer=document.createElement('div');
 layer.id='burst113';layer.setAttribute('aria-hidden','true');
 layer.style.cssText='position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:2147483647';
 document.getElementById(layer.id)?.remove();
 document.body.append(layer);setTimeout(()=>layer.remove(),1000);
 const colors=['#398af2','#ffae33','#16bba1','#fc6d6a','#8271ed','#64cced'];
 for(let i=0;i<26;i++){
 const e=document.createElement('i'),w=Math.min(innerWidth*.45,220),x=w*(i%2?1:-1)*(.08+Math.random()*.9),y=62+Math.random()*Math.min(108,innerHeight*.22),rot=180+Math.random()*460;
 e.style.cssText='position:absolute;left:50%;top:54%;width:5px;height:'+(i%4?11:5)+'px;border-radius:'+(i%4?1:5)+'px;background:'+colors[i%6];
 layer.append(e);
 e.animate(Array.from({length:25},(_,n)=>{const t=n/24;return {opacity:Math.min(1,(1-t)*4),transform:'translate('+x*(1-(1-t)**2)+'px,'+(-4*y*t*(1-t)+80*t*t)+'px) rotate('+rot*t+'deg) scaleX('+Math.cos(8*t+i)+')'}}),{duration:740+Math.random()*180,fill:'forwards'});
 }
 }catch{}
}
function setStageInline(k, s){
  if(infoEditKey||flowEditKey){toast('请先保存或取消当前编辑');return;}
  const r0 = DATA.find(x=>x.k===k);
  if(!r0) return;
  const ks = stageKeysOf(r0);
  if(ks.every(kk=>store.stage[kk] === s)) return;
  const prevAuto = r0.stageAuto || '自动';
  const snap = stageSnapshot(ks);
  const repSnap = repairSnapshot(ks);
  ks.forEach(kk=>{ store.stage[kk] = s; });
  if(s === '维修'){ store.repair = store.repair || {}; ks.forEach(kk=>{ store.repair[kk] = 1; }); }
  const wrote=saveStore(); {const was113=DATA.find(x=>x.k===k)?.stage;rebuild();if((wrote)&&was113&&was113!=="已完成"&&DATA.find(x=>x.k===k)?.stage==="已完成")burst113();} render();
  if(!wrote)return;
  pulseStage(k);
  const after = (DATA.find(x=>x.k===k) || {}).stage;
  toast(after === s
      ? (s === '维修' ? '状态已改为「维修」，已自动标记「维修过」' : ('状态已改为「'+s+'」'))
      : ('已写入「'+s+'」，列表仍显示「'+(after || '—')+'」'),
    {label:'撤销', fn:()=>{
      stageRestore(snap); repairRestore(repSnap);
      saveStore(); rebuild(); render();
      toast('已撤销，回到「'+(prevAuto)+'」');
    }});
}
/* 阶段徽标脉冲：让「刚刚变了」这件事看得见 */
function pulseStage(k){
  setTimeout(()=>{
    const r = DATA.find(x=>x.k===k);
    if(!r) return;
    const row = document.querySelector('#rows .row[data-open="'+r.idx+'"]');
    const b = row && row.querySelector('.badge');
    if(b){ b.classList.remove('pulse'); void b.offsetWidth; b.classList.add('pulse'); }
  }, 60);
}

/* 维修过标记：一键切换。写一条空进展不好（会污染时间线），
   所以用独立的 store.repair 键记录，buildData 里与进展 fix 标记合并判断 */
function toggleRepair(r){
  const ks = r.aliasKeys && r.aliasKeys.length? r.aliasKeys : [r.k];
  store.repair = store.repair || {};
  /* 手动标记优先：1=维修过，0=明确取消（覆盖进展里的 fix 推断）。
     判定当前状态以 repairTag 为准（它已经综合了手动标记与进展推断） */
  const nowOn = r.repairTag;
  ks.forEach(kk=>{ store.repair[kk] = nowOn ? 0 : 1; });
  const wrote=saveStore(); rebuild(); render();
  if(!wrote)return;
  toast(nowOn? '已取消「维修过」标记' : '已标记为「维修过」');
}
function setStage(k, s){
  if(rc412Draft){toast("请先保存或取消设备配置编辑");return;}
  if(infoEditKey||flowEditKey){toast('请先保存或取消当前编辑');return;}
  const r0 = DATA.find(x=>x.k===k);
  if(!r0) return;
  const ks = stageKeysOf(r0);
  if(ks.every(kk=>store.stage[kk] === s)) return;
  const snap = stageSnapshot(ks);
  const repSnap = repairSnapshot(ks);
  ks.forEach(kk=>{ store.stage[kk] = s; });
  if(s === '维修'){ store.repair = store.repair || {}; ks.forEach(kk=>{ store.repair[kk] = 1; }); }
  const wrote=saveStore();
  {const was113=DATA.find(x=>x.k===k)?.stage;rebuild();if((wrote)&&was113&&was113!=="已完成"&&DATA.find(x=>x.k===k)?.stage==="已完成")burst113();} render();
  const r = DATA.find(x=>x.k===k);
  if(r) openDrawer(r.idx);
  if(!wrote)return;
  const after = (DATA.find(x=>x.k===k) || {}).stage;
  toast(after === s
      ? (s === '维修' ? '状态已改为「维修」，已自动标记「维修过」' : ('状态已改为「'+s+'」'))
      : ('已写入「'+s+'」，列表仍显示「'+(after || '—')+'」'),
    {label:'撤销', fn:()=>{
      stageRestore(snap); repairRestore(repSnap);
      saveStore(); rebuild(); render();
      const rr = DATA.find(x=>x.k===k);
      if(rr) openDrawer(rr.idx);
      toast('已撤销');
    }});
}
/* 删除单条进展：本机补录的从 logs 里清掉；源表的改不动，记一条墓碑挡住。
   两种都留原值，可撤销。 */
function deleteLogEntry(idx, sig){
  const r = DATA.find(x=>String(x.idx)===String(idx));
  if(!r) return;
  const hit = (r.entries||[]).find(e=>logSig(e.date, e.text) === sig);
  const label = hit? ((hit.date? hit.date + ' ' : '') + String(hit.text||'').slice(0, 30)) : '这条进展';
  if(!confirm('删除这条进展？\n\n' + label + '\n\n删除后立即生效，可用提示条上的「撤销」找回。')) return;

  const backup = {local: [], keys: []};
  r.aliasKeys.forEach(k=>{
    const arr = store.logs[k] || [];
    const keep = [];
    arr.forEach(e=>{
      if(logSig(e.date, e.text) === sig) backup.local.push({k, e});
      else keep.push(e);
    });
    if(keep.length !== arr.length) store.logs[k] = keep;
    store.logDel = store.logDel || {};
    store.logDel[k] = store.logDel[k] || [];
    if(store.logDel[k].indexOf(sig) === -1){ store.logDel[k].push(sig); backup.keys.push(k); }
  });
  saveStore(); rebuild(); render(); openDrawer(r.idx);
  toast('已删除这条进展', {label:'撤销', fn:()=>{
    backup.keys.forEach(k=>{ store.logDel[k] = (store.logDel[k]||[]).filter(x=>x !== sig); });
    backup.local.forEach(({k, e})=>{ (store.logs[k] = store.logs[k]||[]).push(e); });
    saveStore(); rebuild(); render(); openDrawer(r.idx);
    toast('已恢复');
  }});
}
function doSave(k){
  if(rc412Draft){toast("请先保存或取消设备配置编辑");return;}
  if(infoEditKey||flowEditKey){toast('请先保存或取消资料编辑');return;}
  const d = document.getElementById('nDate').value || todayStr();
  const t = document.getElementById('nText').value.trim();
  if(!t){ toast('没写内容：只想改状态的话，点上方状态按钮即可'); return; }
  const fixEl = document.getElementById('nFix');
  const isFix = !!(fixEl && fixEl.checked);
  const before = (DATA.find(x=>x.k===k)||{}).stage;
  (store.logs[k] = store.logs[k]||[]).push({date:d, text:t, ts:Date.now(), fix:isFix});
  if(!saveStore()){store.logs[k].pop();toast('保存失败，草稿已保留');return;}
  liteProgressDrafts.delete(k);document.getElementById('nText').value='';
  {const was113=DATA.find(x=>x.k===k)?.stage;rebuild();if((true)&&was113&&was113!=="已完成"&&DATA.find(x=>x.k===k)?.stage==="已完成")burst113();} render();
  const r = DATA.find(x=>x.k===k);
  if(r) openDrawer(r.idx);
  if(r && !r.override && before && r.stage !== before){
    toast('已保存 · 状态自动更新为「'+r.stage+'」');
  }else{
    toast('已保存');
  }
}
function refresh(){
  rebuild(); render();
  if(curKey){ const r = DATA.find(x=>x.k===curKey); if(r) openDrawer(r.idx); }
}
/* 城市下拉：只在城市集合变化时重建，避免每次 rebuild 都重排选项、丢掉当前选择 */
function refreshCityOptions(){
  const el = document.getElementById('fCity');
  if(!el) return;
  const vals = options23(DATA.map(r=>r.city));
  const sig = vals.join('\u0001');
  if(el.dataset.citySig === sig) return;
  const cur = el.value;
  el.innerHTML = '<option value="">全部城市</option>' +
    vals.map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join('');
  el.dataset.citySig = sig;
  if(cur && vals.includes(cur)) el.value = cur; else el.value = '';
}
function rebuild(){
  buildData();
  if(typeof labelDupNumbers === 'function') labelDupNumbers();
  refreshCityOptions();
}

/* ============ 通用对话框（替代原生 confirm/prompt） ============ */
let dlgResolve = null, dlgMode = 'confirm';
function dlgOpen(mode, msg, opts){
  opts = opts || {};
  return new Promise(res=>{
    dlgMode = mode; dlgResolve = res;
    document.getElementById('dlgTitle').textContent = opts.title || (mode==='prompt'? '请输入' : '请确认');
    document.getElementById('dlgMsg').textContent = msg || '';
    const field = document.getElementById('dlgField');
    const ok = document.getElementById('dlgOk');
    ok.textContent = opts.okText || '确定';
    ok.className = 'btn ' + (opts.danger? 'danger' : 'primary');
    document.getElementById('dlgCancel').textContent = opts.cancelText || '取消';
    if(mode === 'prompt'){
      field.style.display = '';
      document.getElementById('dlgLabel').textContent = opts.label || '';
      const inp = document.getElementById('dlgInput');
      inp.value = opts.value || '';
      inp.placeholder = opts.placeholder || '';
      setTimeout(()=>inp.focus(), 60);
    }else{
      field.style.display = 'none';
    }
    document.getElementById('dlgModal').classList.add('on');
    setTimeout(()=>ok.focus(), 60);
  });
}
function uiConfirm(msg, opts){ return dlgOpen('confirm', msg, opts); }
function uiPrompt(msg, opts){ return dlgOpen('prompt', msg, opts); }
function dlgDone(val){
  document.getElementById('dlgModal').classList.remove('on');
  const r = dlgResolve; dlgResolve = null;
  if(r) r(val);
}
function dlgSubmit(){
  if(dlgMode === 'prompt') dlgDone(document.getElementById('dlgInput').value);
  else dlgDone(true);
}

/* ============ 删除 / 回收站 ============ */
function DelErr(code, msg){ const e = new Error(msg); e.code = code; return e; }
const TPFX = 'T::';                    /* 回收站影像的 pkey 前缀 */
let delTarget = null;

function fmtTime(iso){
  if(!iso) return '—';
  const d = new Date(iso);
  if(isNaN(d.getTime())) return '—';
  const p = n => String(n).padStart(2,'0');
  return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+' '+p(d.getHours())+':'+p(d.getMinutes());
}
function updateTrashBadge(){
  const el = document.getElementById('trashN');
  if(el){
    const n=(store.trash||[]).length;
    el.textContent=n>99?'99+':String(n);
    el.hidden=n===0;
    const button=document.getElementById('btnTrash');
    if(button)button.setAttribute('aria-label',n?'项目回收站，'+n+' 个项目':'项目回收站');
  }
}

function openDelModal(k){
  const r = DATA.find(x=>x.k===k);
  if(!r){ toast('项目不存在或已被删除'); rebuild(); render(); return; }
  delTarget = k;
  const cnt = o => ((o||{}).sign||[]).length + ((o||{}).equip||[]).length + ((o||{}).site||[]).length;
  const myImg = cnt(IMGX[k]), staticImg = cnt(r.imgs);
  document.getElementById('dmText').innerHTML =
    '即将删除 <b>'+esc(r.proj)+'</b>（编号 '+esc(r.no)+'，阶段 '+esc(r.stage)+'）';
  document.getElementById('dmWarn').innerHTML =
    '将一并移入回收站：进展记录 <b>'+r.entries.length+'</b> 条'
    + (r.override? '、人工状态设定' : '')
    + (myImg? '、本机上传影像 <b>'+myImg+'</b> 张' : '')
    + (staticImg? '、原表归档影像 <b>'+staticImg+'</b> 张（源 xlsx 不动）' : '')
    + '。<br>删除后不会真正消失，可在 <b>回收站</b> 随时恢复；只有「永久删除」才会清空数据。'
    + '<br>编号是项目主键、不能改；要换编号只能删掉重建，重建会得到新编号。';
  document.getElementById('delModal').classList.add('on');
}
function closeDelModal(){
  document.getElementById('delModal').classList.remove('on');
  delTarget = null;
}

async function deleteProject(k){
  const r = DATA.find(x=>x.k===k);
  if(!r) throw DelErr('NOT_FOUND', '项目不存在或已被删除，请刷新列表');
  if(!lsOK) throw DelErr('NO_PERMISSION', '浏览器禁止本地存储，删除无法保存');

  const cntI = o => ((o||{}).sign||[]).length + ((o||{}).equip||[]).length + ((o||{}).site||[]).length;
  const aliasKeys = (r.aliasKeys && r.aliasKeys.length? r.aliasKeys : [k]);
  let myImgs = 0;
  aliasKeys.forEach(kk=>{ myImgs += cntI(IMGX[kk]); });
  const rawProj = r.isNew ? (store.projects||[]).find(x=>('L'+x._id)===k) : null;
  const objList = [];
  if(r.isNew){
    aliasKeys.forEach(kk=>{
      const pj = (store.projects||[]).find(x=>('L'+x._id)===kk);
      if(pj) objList.push(JSON.parse(JSON.stringify(pj)));
    });
  }
  const logsMap = {}, stageMap = {}, metaMap = {}, hideMap = {}, fieldsMap = {}, markMap = {};
  aliasKeys.forEach(kk=>{
    if((store.logs||{})[kk]) logsMap[kk] = store.logs[kk].slice();
    if((store.stage||{})[kk]) stageMap[kk] = store.stage[kk];
    if((store.meta||{})[kk]) metaMap[kk] = Object.assign({}, store.meta[kk]);
    if((store.hideImgs||{})[kk]) hideMap[kk] = store.hideImgs[kk].slice();
    if((store.fields||{})[kk]) fieldsMap[kk] = Object.assign({}, store.fields[kk]);
    if((store.mark||{})[kk]) markMap[kk] = Object.assign({}, store.mark[kk]);
  });
  const entry = {
    id: 'T'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),
    k, aliasKeys, isNew: !!r.isNew, no: r.no, proj: r.proj, stage: r.stage,
    ptype: r.ptype, brand: r.brand, city: r.city,
    dtime: new Date().toISOString(),
    logs: (logsMap[k]||[]).slice(),
    logsMap, stageMap, metaMap, hideMap, fieldsMap, markMap,
    stageOverride: stageMap[k] || null,
    imgCount: myImgs,
    hiddenImgs: (hideMap[k]||[]).slice(),
    obj: rawProj ? JSON.parse(JSON.stringify(rawProj)) : null,
    objList
  };

  /* 移出在用列表：新建项目从 projects 移除（备份到回收站），原表项目靠回收站列表过滤 */
  if(r.isNew) store.projects = (store.projects||[]).filter(x=>aliasKeys.indexOf('L'+x._id) === -1);
  store.trash = store.trash || [];
  store.trash.unshift(entry);
  aliasKeys.forEach(kk=>{
    if(store.logs) delete store.logs[kk];
    if(store.stage) delete store.stage[kk];
    if(store.meta) delete store.meta[kk];
    if(store.hideImgs) delete store.hideImgs[kk];
    if(store.fields) delete store.fields[kk];
    if(store.mark) delete store.mark[kk];
  });

  /* 落盘并回读校验，失败则整体回滚，避免“界面删了、存储没删” */
  try{
    if(!saveStore())throw Error('项目删除未保存');
    const raw = JSON.parse(localStorage.getItem(LS_KEY) || '{}');
    const inTrash = (raw.trash||[]).some(t=>t.id===entry.id);
    const gone = r.isNew ? !(raw.projects||[]).some(x=>aliasKeys.indexOf('L'+x._id)>-1) : true;
    if(!inTrash || !gone) throw DelErr('DELETE_FAILED', '写入本地存储未生效');
  }catch(e){
    rollbackDelete(entry);
    if(e.code) throw e;
    throw DelErr('DELETE_FAILED', e.message || '删除失败');
  }

  /* 本机影像移入回收站命名空间，恢复时再移回 */
  if(myImgs){
    try{
      const all = await idbAll();
      const hit = all.filter(o=>aliasKeys.indexOf(o.pkey) > -1);
      for(const o of hit) await idbPut(Object.assign({}, o, {pkey: TPFX+k}));
      await reloadImgs();
    }catch(e){ /* 图片库异常不影响主流程 */ }
  }
  return entry;
}

function rollbackDelete(en){
  store.trash = (store.trash||[]).filter(t=>t.id!==en.id);
  (en.aliasKeys||[en.k]).forEach(kk=>{
    if((en.logsMap||{})[kk]) store.logs[kk] = en.logsMap[kk];
    if((en.stageMap||{})[kk]) store.stage[kk] = en.stageMap[kk];
    if((en.metaMap||{})[kk]) store.meta[kk] = en.metaMap[kk];
    if((en.markMap||{})[kk]){ store.mark = store.mark||{}; store.mark[kk] = en.markMap[kk]; }
    if((en.fieldsMap||{})[kk]){
      store.fields = store.fields||{};
      store.fields[kk] = en.fieldsMap[kk];
    }
    if((en.hideMap||{})[kk]){
      store.hideImgs = store.hideImgs||{};
      store.hideImgs[kk] = en.hideMap[kk];
    }
  });
  if(en.isNew){
    store.projects = store.projects||[];
    (en.objList && en.objList.length? en.objList : (en.obj? [en.obj] : [])).forEach(o=>{
      if(!store.projects.some(x=>x._id===o._id)) store.projects.push(JSON.parse(JSON.stringify(o)));
    });
  }
  if((en.logs||[]).length) store.logs[en.k] = en.logs;
  if(en.stageOverride) store.stage[en.k] = en.stageOverride;
  if((en.hiddenImgs||[]).length){
    store.hideImgs = store.hideImgs || {};
    store.hideImgs[en.k] = en.hiddenImgs.slice();
  }
}

async function doDelete(){
  const k = delTarget;
  if(!k){ closeDelModal(); toast('未选中项目'); return; }
  const r = DATA.find(x=>x.k===k);
  const name = r? r.proj : '';
  closeDelModal();
  try{
    const entry = await deleteProject(k);
    closeDrawer(true); rebuild(); render();
    toast('已移入回收站「'+name+'」', {label:'撤销', fn:()=>restoreTrash(entry.id)});
  }catch(e){
    rebuild(); render();
    if(e.code==='NOT_FOUND') toast('项目不存在或已被删除');
    else if(e.code==='NO_PERMISSION') toast('无权限：'+e.message);
    else toast('删除失败：'+e.message);
  }
}

/* ---- 回收站 ---- */
function renderTrash(){
  const list = store.trash||[];
  updateTrashBadge();
  const box = document.getElementById('tmBody');
  if(!box) return;
  box.innerHTML = list.length? list.map(t=>`
    <div class="trashRow">
      <div class="ti"><b>${esc(t.proj)}</b>
        <span>${esc(t.no||'—')} · ${t.isNew?'本机新建':'原表项目'}${t.imgCount? ' · 影像 '+t.imgCount+' 张':''}${(t.logs||[]).length? ' · 进展 '+t.logs.length+' 条':''}${t.stage? ' · 删除前阶段 '+esc(t.stage):''}</span></div>
      <div class="td">${esc(fmtTime(t.dtime))}</div>
      <button class="btn sm" data-restore="${esc(t.id)}">恢复</button>
      <button class="btn sm danger" data-purge="${esc(t.id)}">永久删除</button>
    </div>`).join('')
    : '<div class="trashEmpty">回收站是空的<br><span style="font-size:11.5px">删除的项目会先放在这里，可随时恢复</span></div>';
  box.querySelectorAll('[data-restore]').forEach(b=>{
    b.onclick = ()=>restoreTrash(b.dataset.restore);
  });
  box.querySelectorAll('[data-purge]').forEach(b=>{
    b.onclick = ()=>purgeTrash(b.dataset.purge);
  });
}
function openTrash(){
  renderTrash();
  document.getElementById('trashModal').classList.add('on');
}
function closeTrash(){
  document.getElementById('trashModal').classList.remove('on');
}

async function restoreTrash(id){
  const en = (store.trash||[]).find(t=>t.id===id);
  if(!en){ toast('回收站里没有这条记录，可能已被恢复'); renderTrash(); return; }
  if(!lsOK){ toast('无权限：浏览器禁止本地存储，无法恢复'); return; }

  if(en.isNew){
    store.projects = store.projects||[];
    (en.objList && en.objList.length? en.objList : (en.obj? [en.obj] : [])).forEach(o=>{
      if(!store.projects.some(x=>x._id===o._id)) store.projects.push(JSON.parse(JSON.stringify(o)));
    });
  }
  store.trash = store.trash.filter(t=>t.id!==id);
  const keysR = en.aliasKeys || [en.k];
  keysR.forEach(kk=>{
    if((en.logsMap||{})[kk]) store.logs[kk] = en.logsMap[kk];
    if((en.stageMap||{})[kk]) store.stage[kk] = en.stageMap[kk];
    if((en.metaMap||{})[kk]){ store.meta = store.meta||{}; store.meta[kk] = en.metaMap[kk]; }
    if((en.markMap||{})[kk]){ store.mark = store.mark||{}; store.mark[kk] = en.markMap[kk]; }
    if((en.fieldsMap||{})[kk]){ store.fields = store.fields||{}; store.fields[kk] = en.fieldsMap[kk]; }
    if((en.hideMap||{})[kk]){ store.hideImgs = store.hideImgs||{}; store.hideImgs[kk] = en.hideMap[kk]; }
  });
  if((en.logs||[]).length && !(en.logsMap||{})[en.k]) store.logs[en.k] = en.logs;
  if(en.stageOverride && !(en.stageMap||{})[en.k]) store.stage[en.k] = en.stageOverride;
  if((en.hiddenImgs||[]).length && !(en.hideMap||{})[en.k]){
    store.hideImgs = store.hideImgs || {};
    store.hideImgs[en.k] = en.hiddenImgs.slice();
  }

  try{
    if(!saveStore())throw Error('项目恢复未保存');
    const raw = JSON.parse(localStorage.getItem(LS_KEY)||'{}');
    if((raw.trash||[]).some(t=>t.id===id)) throw DelErr('RESTORE_FAILED','写入本地存储未生效');
  }catch(e){
    toast('恢复失败：'+e.message);
    store = loadStore(); rebuild(); render(); renderTrash();
    return;
  }

  try{
    const all = await idbAll();
    const hit = all.filter(o=>o.pkey === TPFX+en.k);
    for(const o of hit) await idbPut(Object.assign({}, o, {pkey: en.k}));
    if(hit.length) await reloadImgs();
  }catch(e){}

  rebuild(); render(); renderTrash();
  toast('已恢复「'+en.proj+'」');
}

async function purgeTrash(id){
  const en = (store.trash||[]).find(t=>t.id===id);
  if(!en){ toast('回收站里没有这条记录'); renderTrash(); return; }
  if(!(await uiConfirm('永久删除「'+en.proj+'」？\n相关进展记录与上传影像都会一并清除，无法恢复。',
      {title:'永久删除', okText:'永久删除', danger:true}))) return;
  store.trash = store.trash.filter(t=>t.id!==id);
  if(!en.isNew){
    store.purged = store.purged || [];
    if(!store.purged.includes(en.k)) store.purged.push(en.k);
  }
  if(!saveStore()){toast('清理未保存，未删除图片');return;}
  try{
    const all = await idbAll();
    const hit = all.filter(o=>o.pkey===TPFX+en.k);
    for(const o of hit) await idbDel(o.id);
    if(hit.length) await reloadImgs();
  }catch(e){}
  rebuild(); render(); renderTrash(); toast('已永久删除');
}

async function emptyTrash(){
  const list = (store.trash||[]).slice();
  if(!list.length){ toast('回收站是空的'); return; }
  if(!(await uiConfirm('清空回收站中的 '+list.length+' 个项目？\n此操作不可恢复。',
      {title:'清空回收站', okText:'清空', danger:true}))) return;
  store.purged = store.purged || [];
  list.forEach(en=>{ if(!en.isNew && !store.purged.includes(en.k)) store.purged.push(en.k); });
  store.trash = [];
  if(!saveStore()){toast('清空未保存，未删除图片');return;}
  try{
    const all = await idbAll();
    for(const en of list){
      for(const o of all.filter(x=>x.pkey===TPFX+en.k)) await idbDel(o.id);
    }
    await reloadImgs();
  }catch(e){}
  rebuild(); render(); renderTrash(); toast('回收站已清空');
}

/* ============ 灯箱 ============ */
let lbCtx = null;
// Only references from the authenticated v121 catalog can be resolved.
const pending122=new Map(),loaded122=new Map();
function virtual122(x){return typeof x==='string'&&/^pm122:[a-f0-9]{64}$/.test(x)}
async function thumb122(src){
 if(!virtual122(src))return preview103(src);
 const k='thumb:'+src;
 if(previews103.has(k))return previews103.get(k);
 const v=await window.pmRead122(src.slice(6),true);
 if(previews103.size>=100)previews103.delete(previews103.keys().next().value);
 previews103.set(k,v);return v
}
async function resolve122(src){
 if(!virtual122(src))return src;
 const id=src.slice(6);
 if(loaded122.has(id))return loaded122.get(id);
 if(!pending122.has(id))pending122.set(id,(async()=>{
   const data=await window.pmRead122(id);
   if(loaded122.size>=8)loaded122.delete(loaded122.keys().next().value);
   loaded122.set(id,data);return data
 })().finally(()=>pending122.delete(id)));
 return pending122.get(id)
}
function fingerprint122(o){
 return JSON.stringify([o.pkey,o.kind,o.sig||'',o.ts||0,o.name||'',o.data])
}
async function imageHash122(o){
 if(virtual122(o.data)){
  const h=window.pmCatalog122[fingerprint122(o)];
  if(h)return h;
  return scHash(l5ImageKey({...o,data:await resolve122(o.data)}))
 }
 return scHash(l5ImageKey(o))
}
async function materialize122(rows){
 const out=[];
 for(const row of rows)out.push(virtual122(row.data)?{...row,data:await resolve122(row.data)}:row);
 return out
}
let lightbox122=0;
async function openLB(src,cap,dyn,file){
 const ticket=++lightbox122;
 try{const raw=await resolve122(src);if(ticket===lightbox122)openRaw122(raw,cap,dyn,file)}
 catch{toast('原图暂未加载，检查网络后点图重试。项目文字仍可编辑。')}
}

function openRaw122(src, cap, dyn, file){
  lbCtx = {dyn: dyn || null, file: file || null};
  document.getElementById('lbImg').src = src;
  document.getElementById('lbCap').textContent = cap || '';
  document.getElementById('lbOpen').href = src;
  const del = document.getElementById('lbDel');
  if(del) del.style.display = (lbCtx.dyn || lbCtx.file) ? '' : 'none';
  document.getElementById('lb').classList.add('on');
}
function closeLB(){lightbox122++; document.getElementById('lb').classList.remove('on'); }

/* ============ 新建项目 ============ */
function drawPending(){window.Screen135?.sync();
  const ids = {sign:'upSign', equip:'upEquip', site:'upSite'};
  Object.keys(ids).forEach(kind=>{
    const el = document.getElementById(ids[kind]);
    if(!el) return;
    let box = el.querySelector('.thumbs');
    if(!box){ box = document.createElement('div'); box.className = 'thumbs'; el.appendChild(box); }
    box.innerHTML = '';
    pending[kind].forEach((p,i)=>{
      const d = document.createElement('div');
      d.className = 'th';
      d.innerHTML = `<img src="${p.data}" alt=""><button title="移除">×</button>`;
      d.querySelector('button').onclick = ()=>{
        pending[kind].splice(i,1);
        drawPending();
      };
      box.appendChild(d);
    });
  });
}
/* ---------- 新建项目：维修单按地址联想历史项目 ---------- */
const AC = {list:[], idx:-1, snap:null, timer:0};
function acBiz(){ const b = document.getElementById('fBiz'); return b? b.value : ''; }
function acOn(){ return isRepairBiz(acBiz()); }
function acPanel(){ return document.getElementById('acList'); }
function acHintEl(){ return document.getElementById('acHint'); }
function acClosePanel(){ const b = acPanel(); if(b){ b.hidden = true; b.innerHTML = ''; } AC.idx = -1; }
function acSearch(q){
  const k = String(q||'').trim().toLowerCase();
  if(k.length < 2) return [];
  const out = [], seen = new Set();
  for(const r of DATA){
    const hay = [r.addr, r.proj, r.sup, r.city, r.brand, r.no].join(' ').toLowerCase();
    if(!hay.includes(k)) continue;
    const key = String(r.addr || r.proj);
    if(seen.has(key)) continue;
    seen.add(key);
    out.push(r);
    if(out.length >= 8) break;
  }
  return out;
}
function acRefreshHint(){
  const h = acHintEl(); if(!h) return;
  if(AC.snap) return;                       /* 已带入状态由 acPick 自己写 */
  if(acOn()){
    h.className = 'acHint on';
    h.textContent = '输入商场名 / 品牌 / 城市（2 个字以上），从历史项目里挑一个，地址、总包、设备清单会自动带入';
  }else{
    h.className = 'acHint';
    h.textContent = '';
  }
}
function acSnapshot(){
  const o = {};
  ['fAddr','fSup','pBrand','pCity','fEquip','fProj','fInfo'].forEach(id=>{
    const el = document.getElementById(id); if(el) o[id] = el.value;
  });
  const pt = document.getElementById('fPtype'); if(pt) o.__ptype = pt.value;
  return o;
}
function acRestore(o){
  if(!o) return;
  ['fAddr','fSup','pBrand','pCity','fEquip','fProj','fInfo'].forEach(id=>{
    const el = document.getElementById(id); if(el && o[id] !== undefined) el.value = o[id];
  });
  const pt = document.getElementById('fPtype'); if(pt && o.__ptype !== undefined) pt.value = o.__ptype;
}
function acRender(){
  const box = acPanel(), inp = document.getElementById('fAddr');
  if(!box || !inp) return;
  if(!acOn() || AC.snap){ acClosePanel(); return; }
  const q = inp.value.trim();
  if(q.length < 2){ acClosePanel(); return; }
  const list = acSearch(q);
  AC.list = list; AC.idx = -1;
  if(!list.length){
    box.innerHTML = '<div class="acEmpty">没有匹配的历史项目（可继续手动填写地址）</div>';
    box.hidden = false;
    return;
  }
  box.innerHTML = list.map((r,i)=>{
    const addr = String(r.addr || r.contact || '').replace(/\s+/g,' ');
    return '<div class="acItem" data-i="' + i + '">' +
      '<div class="acTop"><span class="acName">' + esc(r.proj) + '</span>' +
      '<span class="badge ' + (STAGE_CLASS[r.stage]||'b-work') + ' acBadge">' + esc(r.stage) + '</span></div>' +
      '<div class="acMeta">' + esc(r.no) + ' · ' + esc(r.city||'—') + (r.brand? ' · ' + esc(r.brand) : '') +
        (r.lastDate? ' · 最后更新 ' + esc(r.lastDate.slice(5)) : '') + '</div>' +
      '<div class="acAddr">' + esc(addr.slice(0,52)) + (addr.length>52? '…' : '') + '</div>' +
    '</div>';
  }).join('');
  box.hidden = false;
  box.querySelectorAll('.acItem').forEach(el=>{
    el.onmousedown = e=>{ e.preventDefault(); };     /* 防止 input 失焦先关掉列表 */
    el.onclick = ()=>acPick(Number(el.dataset.i));
  });
}
/* 业务类型 ↔ 当前阶段：维修单自动落到「维修」阶段，切回其他类型再退回跟进施工 */
function syncBizStage(force){
  const biz = document.getElementById('fBiz'), st = document.getElementById('fStage');
  if(!biz || !st) return;
  if(biz.value === '维修'){
    st.value = '维修';
  }else if(force === true || st.value === '维修'){
    st.value = '跟进施工';
  }
}
function acPick(i){
  const r = AC.list[i]; if(!r) return;
  AC.snap = {prev: acSnapshot(), src: r};
  const set = (id,v)=>{ const el = document.getElementById(id); if(el && v) el.value = v; };
  set('fAddr', r.addr || '');
  const brief = contactBrief(r.sup || r.contact || '');
  if(brief && brief !== '未填总包') set('fSup', brief);
  set('pBrand', r.brand || '');
  set('pCity', r.city || '');
  set('fEquip', r.equip || r.fault || '');
  const pt = document.getElementById('fPtype');
  if(pt && r.ptype && Array.prototype.some.call(pt.options, o=>o.value === r.ptype)) pt.value = r.ptype;
  const pj = document.getElementById('fProj');
  if(pj && !pj.value.trim()) pj.value = r.proj + ' 维修';
  syncBizStage();
  const inf = document.getElementById('fInfo');
  if(inf && !inf.value.trim() && r.info) inf.value = r.info;
  acClosePanel();
  const h = acHintEl();
  if(h){
    h.className = 'acPicked';
    h.innerHTML = '已按 <b>' + esc(r.no) + ' ' + esc(r.proj) + '</b> 带入地址 · 总包 · 品牌 · 城市 · 设备清单' +
      '<button class="acUndo" id="acUndo">撤销</button>';
    const u = document.getElementById('acUndo');
    if(u) u.onclick = acUndo;
  }
  toast('已带入「' + r.proj + '」的信息');
}
function acUndo(){
  if(!AC.snap) return;
  acRestore(AC.snap.prev);
  AC.snap = null;
  const h = acHintEl(); if(h){ h.className = 'acHint'; h.textContent = ''; }
  acRefreshHint();
  toast('已撤销带入');
}
function acBind(){
  const inp = document.getElementById('fAddr');
  if(!inp || inp.__ac) return;
  inp.__ac = 1;
  inp.addEventListener('input', ()=>{ clearTimeout(AC.timer); AC.timer = setTimeout(acRender, 150); });
  inp.addEventListener('focus', ()=>{ if(inp.value.trim().length >= 2) acRender(); });
  inp.addEventListener('keydown', e=>{
    const box = acPanel();
    const open = box && !box.hidden && AC.list.length;
    if(!open) return;
    if(e.key === 'ArrowDown' || e.key === 'ArrowUp'){
      e.preventDefault();
      AC.idx = e.key === 'ArrowDown'
        ? Math.min(AC.list.length - 1, AC.idx + 1)
        : Math.max(0, AC.idx - 1);
      box.querySelectorAll('.acItem').forEach((el,i)=>el.classList.toggle('on', i === AC.idx));
    }else if(e.key === 'Enter' && AC.idx >= 0){
      e.preventDefault(); acPick(AC.idx);
    }else if(e.key === 'Escape'){
      acClosePanel();
    }
  });
  inp.addEventListener('blur', ()=>setTimeout(acClosePanel, 130));
  const biz2 = document.getElementById('fBiz');
  if(biz2) biz2.addEventListener('change', ()=>{ acClosePanel(); acRefreshHint(); syncBizStage(); });
}

let editKey = null;                      /* 非空表示弹窗处于「编辑项目」态 */
function openNewModal(){
  editKey = null;
  pending = {sign:[], equip:[], site:[]};
  /* 复位上一次编辑态留下的痕迹（标题/按钮文案/只读编号/进展标签） */
  const ttl = document.querySelector('#newModal .mh h3');
  if(ttl) ttl.textContent = '新建项目';
  const svb = document.getElementById('nmSave');
  if(svb) svb.textContent = '创建项目';
  const noI = document.getElementById('fNo');
  if(noI){ noI.disabled = false; noI.title = ''; }
  const nl = document.querySelector('#newModal label[for="fNote"]');
  if(nl) nl.textContent = '首条进展';
  const nlNo = document.querySelector('#newModal label[for="fNo"]');
  if(nlNo) nlNo.textContent = '项目编号';
  const nt = document.getElementById('fNote');
  if(nt) nt.placeholder = '留空记为「项目建档」；例：11/20 已到场，更换电源后恢复正常';
  document.getElementById('fProj').value = '';
  document.getElementById('fNo').value = 'N' + String((store.seq||0)+1).padStart(3,'0');
  document.getElementById('fDate').value = todayStr();
  ['pBrand','pCity','fInfo','fSup','fAddr','fEquip','fNote'].forEach(id=>{ const el=document.getElementById(id); if(el) el.value=''; });
  document.getElementById('fStage').innerHTML = STAGES.map((x,i)=>`<option value="${x}"${i===0?' selected':''}>${x}</option>`).join('');
  syncBizStage();                       /* 上次停在「维修」时，阶段跟着落回维修 */
  AC.list = []; AC.idx = -1; AC.snap = null;
  acClosePanel();
  const h0 = acHintEl(); if(h0){ h0.className = 'acHint'; h0.textContent = ''; }
  acBind(); acRefreshHint();
  drawPending();
  document.getElementById('newModal').classList.add('on');
  const mz0 = document.getElementById('upEquip');
  if(mz0) setActiveDz(mz0);
  window.start112(true);document.querySelector("#newModal .mbody").scrollTop=0;
}
function closeNewModal(){window.Screen135?.reset(false); document.getElementById('newModal').classList.remove('on'); editKey = null; }
function allocProjId151(){
  const used = new Set((store.projects||[]).map(x=>x._id));
  let id;
  do { id = Date.now() * 100 + Math.floor(Math.random() * 100); }
  while(!Number.isSafeInteger(id) || id < 1 || used.has(id));
  return id;
}
async function saveNew(){
  const v = id => document.getElementById(id).value.trim();
  const proj = v('fProj');
  if(!proj){ toast('请填写项目名称'); document.getElementById('fProj').focus(); return; }
  const date = v('fDate') || todayStr();
  const note = v('fNote') || '项目建档';
  const nextSeq = (store.seq||0) + 1;
  const _id = allocProjId151();
  const oldScreens135=store.rc412Configs;
  try{store.rc412Configs=window.Screen135.build('L'+_id)}catch(e){toast(e.message);return}
  store.seq = nextSeq;
  const obj = {
    _id, no: v('fNo') || ('N'+String(nextSeq).padStart(3,'0')),
    date, ptype: document.getElementById('fPtype').value,
    proj, brand: v('pBrand'), city: v('pCity'),
    biz: document.getElementById('fBiz').value,
    contact: [v('fSup'), v('fAddr')].filter(Boolean).join('\n'),
    equip: v('fEquip'), spare:'', info: [v('fInfo'),v('person135')?'现场联系人：'+v('person135'):''].filter(Boolean).join('\n'),
    prog: note, stage: document.getElementById('fStage').value || '跟进施工',
    entries: [{date, text: note, local:true, ts:Date.now()}],
    imgs: {sign:[], equip:[], site:[]}
  };
  store.projects = store.projects || [];
  store.projects.push(obj);
  // The new-project form already separates these fields; do not reparse them.
  const oldFields150=store.fields;
  store.fields={...oldFields150,['L'+_id]:{...oldFields150?.['L'+_id],sup:v('fSup'),addr:v('fAddr')}};
  const oldMeta135=store.meta;
  const oldRepair151=store.repair;
  if(v('owner135')||v('shipper150')||v('start135'))store.meta={...oldMeta135,['L'+_id]:{...oldMeta135?.['L'+_id],owner:v('owner135'),shipper150:v('shipper150'),planStart:v('start135')}};
  if(obj.stage === '维修') store.repair={...(oldRepair151||{}), ['L'+_id]:1};
  if(!saveStore()){store.rc412Configs=oldScreens135;store.meta=oldMeta135;store.fields=oldFields150;store.repair=oldRepair151;store.projects.pop();store.seq=nextSeq-1;toast('项目未保存，表单及待上传图片已保留');return;}
  const pkey = 'L' + _id;
  let n = 0;
  for(const kind of ['sign','equip','site']){
    for(const p of pending[kind]){
      try{ await idbAdd({pkey, kind, name:p.name||'', data:p.data, ts:Date.now()}); n++; }catch(e){}
    }
  }
  if(n) await reloadImgs();
  closeNewModal();
  rebuild(); render();
  const r = DATA.find(x=>x.k===pkey);
  if(r) rc45Navigate(r.idx);
  toast('项目已创建' + (n? '，含 '+n+' 张影像' : ''));
}

/* ---------- 编辑项目：同一个弹窗，字段全部带出来 ---------- */
function openEditModal(k){window.start112(false);
  const r = DATA.find(x=>x.k===k);
  if(!r){ toast('项目不存在或已被删除'); rebuild(); render(); return; }
  openNewModal();                          /* 先按新建形态清零，避免上一次的残留 */
  editKey = k;
  const $ = id => document.getElementById(id);
  const set = (id,v)=>{ const el=$(id); if(el) el.value = (v==null? '' : String(v)); };
  document.querySelector('#newModal .mh h3').textContent = '编辑项目';
  $('nmSave').textContent = '保存修改';
  set('fProj', r.proj);
  set('fNo', r.noLabel || r.no);
  set('fDate', r.date || '');
  set('pBrand', r.brand || '');
  set('pCity', r.city || '');
  set('fSup', r.sup || '');
  set('owner135',r.owner);set('shipper150',r.meta?.shipper150);set('start135',r.meta?.planStart);
  window.capturePasteBase150?.();
  set('fAddr', r.addr || '');
  set('fEquip', r.equip || '');
  set('fInfo', r.info || '');
  set('fNote', '');
  /* 编号是主键：改它等于换一条记录，合并/同步都会错位，所以只读 */
  const noEl = $('fNo');
  if(noEl){ noEl.disabled = true; noEl.title = '编号是项目主键，不能直接改；要换编号请删除后重建'; }
  const noLab = document.querySelector('#newModal label[for="fNo"]');
  if(noLab) noLab.textContent = '项目编号（不可改）';
  const noteEl = $('fNote');
  if(noteEl) noteEl.placeholder = '留空则不追加；例：12/2 已更换电源，恢复正常';
  const noteLab = document.querySelector('#newModal label[for="fNote"]');
  if(noteLab) noteLab.textContent = '追加一条进展（可选）';
  const pt = $('fPtype'); if(pt) pt.value = r.ptype || 'LED屏';
  const bz = $('fBiz');   if(bz) bz.value = r.biz || '采购/安装';
  const st = $('fStage');
  if(st) st.innerHTML = STAGES.map(x=>`<option value="${esc(x)}"${x===r.stage?' selected':''}>${esc(x)}</option>`).join('');
  syncBizStage();
  if(pm149DesktopEditFocus()){$('fProj').focus({preventScroll:true});$('fProj').select();}
}

async function saveEdit(){
  const k = editKey;
  const r = DATA.find(x=>x.k===k);
  if(!r){ toast('项目不存在或已被删除'); closeNewModal(); {const was113=DATA.find(x=>x.k===k)?.stage;rebuild();if((wroteEdit)&&was113&&was113!=="已完成"&&DATA.find(x=>x.k===k)?.stage==="已完成")burst113();} render(); return; }
  const $ = id => document.getElementById(id);
  const v = id => (($(id)||{}).value || '').trim();
  const proj = v('fProj');
  if(!proj){ toast('请填写项目名称'); $('fProj').focus(); return; }
  /* 改成和别的项目同名 → 会被合并成一条，先拦住 */
  if(normName(proj) !== normName(r.proj)){
    const dup = DATA.find(x=>x.k !== k && normName(x.proj) === normName(proj));
    if(dup){ toast('已有同名项目「' + dup.proj + '」，改名后会被合并；请换一个名字'); return; }
  }
  /* 字段落盘交给共用函数：抽屉内联编辑与这里的口径完全一致 */
  const snap = commitProjectEdit(k, {
    proj, brand: v('pBrand'), stage: v('fStage'),
    city: v('pCity'), sup: v('fSup'), addr: v('fAddr'),
    equip: v('fEquip'), info: v('fInfo'),
    ptype: v('fPtype'), date: v('fDate'), biz: v('fBiz')
  });
  const editMeta=(r.aliasKeys?.length?r.aliasKeys:[k]).map(kk=>[kk,store.meta?.[kk]]);
  store.meta=store.meta||{};
  for(const [kk,prev] of editMeta)store.meta[kk]={...prev,owner:v('owner135'),shipper150:v('shipper150'),planStart:v('start135')};
  const logsBefore = ((store.logs||[])[k] || []).length;

  /* 追加进展（留空就不写） */
  const note = v('fNote');
  if(note){
    store.logs = store.logs || {};
    store.logs[k] = store.logs[k] || [];
    store.logs[k].push({date: todayStr(), text: note, ts: Date.now()});
  }
  /* 影像：只追加，不动已有 */
  let n = 0;
  for(const kind of ['sign','equip','site']){
    for(const p of (pending[kind]||[])){
      try{ await idbAdd({pkey:k, kind, name:p.name||'', data:p.data, ts:Date.now()}); n++; }catch(e){}
    }
  }
  if(n) await reloadImgs();

  const wroteEdit = saveStore();
  closeNewModal();
  rebuild(); render();
  const r2 = DATA.find(x=>x.k===k);
  if(r2) openDrawer(r2.idx);
  const okTail = (note? '，已追加进展':'') + (n? '，新增 '+n+' 张影像':'');
  toast((!wroteEdit
  ? '已更新（仅本次会话，刷新会丢）'
  : (lsStale ? '已更新，但没写进本地存储：可能另一个窗口同时改过，请刷新后重试' : '项目已更新')
) + okTail, {label:'撤销', fn:()=>{
    snap.rename.forEach(([kk,vv])=>{ if(vv===undefined) delete (store.rename||{})[kk]; else store.rename[kk] = vv; });
    snap.brand.forEach(([kk,vv])=>{ if(vv===undefined) delete (store.brand||{})[kk]; else store.brand[kk] = vv; });
    snap.stage.forEach(([kk,vv])=>{ if(vv===undefined) delete (store.stage||{})[kk]; else store.stage[kk] = vv; });
    (snap.repair||[]).forEach(([kk,vv])=>{ if(vv===undefined) delete (store.repair||{})[kk]; else { store.repair = store.repair || {}; store.repair[kk] = vv; } });
    editMeta.forEach(([kk,prev])=>{if(prev===undefined)delete store.meta[kk];else store.meta[kk]=prev;});
    snap.fields.forEach(([kk,vv])=>{ if(vv===null) delete (store.fields||{})[kk]; else store.fields[kk] = vv; });
    if(store.logs && store.logs[k]) store.logs[k].length = logsBefore;
    saveStore(); rebuild(); render();
    const r3 = DATA.find(x=>x.k===k); if(r3) openDrawer(r3.idx);
    toast('已撤销修改');
  }});
}

