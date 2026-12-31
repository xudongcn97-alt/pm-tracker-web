
const RAW = __RAW_DATA_JSON__;

/* ===== 附属台账（源自同文件另外 3 张工作表，只读快照，不参与 store 编辑/同步） =====
   物流 = 3 组并排发货清单；设备进出 = 返修/借用/出货台账；库存台账 = 备用模组台账。
   日期已由 Excel 序列号统一转 YYYY-MM-DD；原表备注行保留在 deviceNotes。 */
const RAW_EXTRA = __RAW_EXTRA_JSON__;
const LS_KEY = 'pm_track_terminal_rc413_rc2_external_v1';
/* 迭代编号：改版本只改这一行；资料库文件名、侧栏、备份面板都读它 */
const APP_VER = 'v150';
const APP_BUILD = '2026-12-31 · 测试';

/* 统一流程（v34）：
     跟进施工(子状态 跟进/施工) → 已安装待验收 → 已完成
   口径：
     · 前期对接并入跟进施工：订单/报价/拉群这类早期动作统一归「跟进施工」，
       子状态「跟进」表示尚在对接，子状态「施工」表示已进场施工。
     · 已完成 = 唯一终态，客户验收通过即算完成。
     · 「维修」是售后/维修单专用阶段，排最后，不参与文本自动识别；修完归「已完成」。 */
const STAGES = ['跟进施工','已安装待验收','已完成','维修'];
const SUB_STAGES = ['跟进','施工'];
const STAGE_ORDER = {'跟进施工':0,'已安装待验收':1,'已完成':2,'维修':3};
const SUB_ORDER = {'':0,'跟进':0,'施工':1};
const STAGE_CLASS = {'跟进施工':'b-work','已安装待验收':'b-wait','已完成':'b-done','维修':'b-fix'};

/* 进展文本 → 阶段：从最新一条往回找，先命中的说了算（越具体越靠前） */
/* 四层语义，同一条里按「完成 > 售后 > 待验收 > 施工跟进」取最强的一层；
   不同条之间仍然看时间（从最新往前找）。区分售后是为了别把「借用/拆下/维修」
   这类话吞进施工阶段 —— 那是独立的「维修」阶段。 */
const RE_DONE = /已完结|项目已完成|维修完毕|维修完成|已完成维修|更换完毕|全部更换完毕|已更换完毕|已拆除完毕|已换新|验收完毕|验收完成|已验收|验收单|签收完毕|签收完成|完成签收|已签收|签收单|已签收单|已交接|交接完毕|已签单|已修复|已恢复|恢复正常|正常使用|已结束/;
const RE_REPAIR = /报修|维修|返修|返厂|已返回公司|送修|借用|拆下|拆回|取回|寄回|补发|故障|不亮|黑屏|花屏|闪屏|闪烁|跳闸|掉线|损坏|磕碰|缺件|漏发/;
const RE_WAIT = /安装完毕|安装完成|已安装|已上架|已点亮|调试完毕|调试完成|等待验收|安排验收|等甲方签收|今天验收|明日验收|明天验收/;
const RE_WORK = /进场|发货|到现场|安装中|施工|今日安装|安排安装|装屏|订单|报价|合同|设计稿|送样|拉群|查看现场|方案|图纸|施工图|确认进场|更换|改造|换盒/;
const STAGE_RULES = [['已完成', RE_DONE], ['维修', RE_REPAIR], ['已安装待验收', RE_WAIT], ['跟进施工', RE_WORK]];
/* 否定/推迟类：命中就不算「已经在施工」，交给更早的条目判断 */
const NEG_CONSTRUCTION = /未进场|没进场|还没进场|未发货|没到货|未到货|待发货|未开工|未安装|施工图|图纸|施工方案|延期|推迟|改期|取消|暂缓|暂停/;
/* ============================================================
   ① 阶段识别与数据合并（纯函数，无副作用）
   ============================================================ */
function detectStage(entries){
  const list = (entries||[]).filter(e=>e && e.text && !e.chain130);
  for(let i = list.length-1; i >= 0; i--){
    const txt = String(list[i].text);
    for(const [stage, re] of STAGE_RULES){
      const m = txt.match(re);
      if(!m) continue;
      if(stage === '跟进施工' && NEG_CONSTRUCTION.test(txt)) continue;
      /* 判到「维修」时，如果同一句已经说明处理完了，按已完成收口 */
      if(stage === '维修' && RE_DONE.test(txt)) continue;
      /* 前期对接词 → 子状态「跟进」；进场/施工词 → 子状态「施工」 */
      const sub = (stage === '跟进施工')
        ? (/进场|发货|到现场|施工|安装|装屏/.test(txt) ? '施工' : '跟进')
        : '';
      return {stage, sub, hit: m[0], from: txt, local: !!list[i].local};
    }
  }
  return null;
}

/* 旧阶段值 → 统一阶段（保留子状态线索） */
/* 业务类型归一化：售后即维修，采购安装=采购/安装，避免同一件事两种写法 */
function normBiz(b){
  const v = String(b == null? '' : b).trim();
  if(!v) return '';
  if(v === '售后服务' || v === '售后') return '维修';
  if(v === '采购安装' || v === '采购 / 安装') return '采购/安装';
  return v;
}
function isRepairBiz(b){ return normBiz(b) === '维修'; }
function normStage(s){
  if(!s) return '跟进施工';
  if(s==='施工中') return '跟进施工';
  if(s==='跟进中') return '跟进施工';
  if(s==='前期对接') return '跟进施工';     /* v34：前期对接并入跟进施工 */
  /* v27：「已完成」是独立终态，不再并入已验收；旧的维修完成值归到终态 */
  if(s==='维修完成' || s==='已维修') return '已完成';
  if(s==='售后维修') return '已完成';
  if(s==='已验收') return '已完成';          /* v33：验收＝完成 */
  if(STAGE_ORDER[s]!==undefined) return s;
  return '跟进施工';
}
function subFromOld(s){
  if(s==='施工中') return '施工';
  if(s==='跟进中') return '跟进';
  return '';
}
/* 去重键：项目名规范化（全角转半角、去空白、小写、去尾部“店”） */
function normName(s){
  let t = String(s||'').replace(/[\uFF01-\uFF5E]/g, c=>String.fromCharCode(c.charCodeAt(0)-0xFEE0));
  t = t.replace(/\s+/g,'').toLowerCase();
  t = t.replace(/[（(].*?[)）]/g,'');          /* 去掉括号补充说明 */
  t = t.replace(/店铺$|门店$|店$/,'');
  return t;
}
function normText(s){ return String(s||'').replace(/\s+/g,'').toLowerCase(); }

/* ============================================================
   ② 本机存储（localStorage 记录 / IndexedDB 影像）
   ============================================================ */
let lsOK = true;
/* store 的默认形状：新增字段时在这里加一处即可，三处引用都走它，避免形状漂移 */
const STORE_BASE = () => ({logs:{}, stage:{}, projects:[], seq:0, deleted:[], trash:[], purged:[], hideImgs:{}, meta:{}, fields:{}, repair:{}, rename:{}, brand:{}, mark:{}, ledger:{}, logDel:{}, rc412Configs:{}});
/* 进展条目的唯一指纹：同一天 + 同样的文字算同一条（与 timeline 去重口径一致） */
function logSig(date, text){ return (date||'') + '|' + normText(text||''); }
/* 颜色标记调色板：只存色值，不存名字，换主题也不影响 */
const MARK_COLORS = [
  {v:'#e5484d', n:'红', label:'紧急', rank:1}, {v:'#e8891e', n:'橙', label:'重要', rank:2},
  {v:'#7048e8', n:'紫', label:'维修 / 售后', rank:3}, {v:'#2a5db0', n:'蓝', label:'常规跟进', rank:4},
  {v:'#2f9e44', n:'绿', label:'稳定推进', rank:5}, {v:'#64748b', n:'灰', label:'低优先', rank:6}
];
function projectMarkInfo(color){return MARK_COLORS.find(c=>c.v===String(color||'').toLowerCase())||null;}
function projectMarkRank(r){return projectMarkInfo(r.color)?.rank||7;}
/* 单一排序契约：手动置顶分组，颜色重要度组内优先；不更改项目阶段或风险。 */
function projectMarkCompare(a,b){return Number(!!b.pin)-Number(!!a.pin)||projectMarkRank(a)-projectMarkRank(b);}
function projectMarkTitle(r){const c=projectMarkInfo(r.color);return c?c.rank+'级 · '+c.n+' · '+c.label:'未标记重要度';}

function MARK_COLOR_OK(c){ return /^#[0-9a-fA-F]{6}$/.test(String(c||'')); }
let lite05DiskRaw=null, lite05ReadFailed=false, lite05Unsaved=false, lite05ImportBusy=false, lite05ImageIssue='';
const LITE05_SEED_PENDING=LS_KEY+'__seed_images_pending';
const LITE06_IMAGE_PENDING=LS_KEY+'__image_import_pending';
let lite06ImageReady=false, lite06ExportBusy=false;
function l6ImageMarkers(){const raw=localStorage.getItem(LITE06_IMAGE_PENDING);if(raw===null)return {};const o=JSON.parse(raw);if(!l5Obj(o))throw Error('图片恢复标记损坏');return o;}
/* Retry identifier only, not a cryptographic integrity signature. Hash full image data plus metadata. */
function l6ImageBatch(images){let a=2166136261,b=0x9e3779b9;for(const it of images){const s=l5ImageKey(it);for(let i=0;i<s.length;i++){const c=s.charCodeAt(i);a=Math.imul(a^c,16777619);b=Math.imul(b^c,2246822519);}}return images.length+'-'+(a>>>0).toString(16)+'-'+(b>>>0).toString(16);}
function l6MarkImages(id,source,count){const marks=l6ImageMarkers();marks[id]={source:String(source),count,ts:Date.now()};localStorage.setItem(LITE06_IMAGE_PENDING,JSON.stringify(marks));}
function l6ClearImages(id){const marks=l6ImageMarkers();delete marks[id];if(Object.keys(marks).length)localStorage.setItem(LITE06_IMAGE_PENDING,JSON.stringify(marks));else localStorage.removeItem(LITE06_IMAGE_PENDING);}
function l6PendingIssue(){try{const marks=Object.values(l6ImageMarkers());if(localStorage.getItem(LITE05_SEED_PENDING)==='1')return '内置图片尚未全部恢复，请保留原文件';if(marks.length)return '有 '+marks.length+' 批图片尚待恢复，请重新导入对应原备份';return '';}catch(e){return '无法确认图片恢复标记，请保留原备份';}}
function l6ImageWarning(){return (lite05ReadFailed?'本机数据读取异常，无法确认完整备份': '')||lite05ImageIssue||l6PendingIssue()||(!lite06ImageReady||!DB?'图片库尚未就绪':'');}
async function verifyRCImages(images){
 const present=new Set(await scImageHashes(await idbAll()));
 const missing=(await scImageHashes(images)).filter(x=>!present.has(x)).length;
 if(missing)throw Error('图片回读缺少 '+missing+' 张，保留恢复标记');
}
async function l6FreshImages(refs=false){if(!DB)throw Error('图片库不可用');const all=await idbAll();const a=all.map(({id,...o})=>o);return refs?l5ValidateImages(a,true):l5ValidateImages(await materialize122(a));}
function l6HasDraft(){return !!(document.getElementById('op130')||rc412Draft||lgEdit||liteDrawerDraft()||liteProgressDrafts.size||document.getElementById('newModal')?.classList.contains('on')||document.querySelector('.inlineInp'));}

function l5Obj(x){return !!x&&typeof x==='object'&&!Array.isArray(x);}
function l5Clone(x){return x===undefined?undefined:JSON.parse(JSON.stringify(x));}
function l5Eq(a,b){return JSON.stringify(a)===JSON.stringify(b);}
function l5Safe(x){if(x&&typeof x==='object'){for(const k of Object.keys(x)){if(['__proto__','constructor','prototype'].includes(k))throw Error('备份含不安全字段');l5Safe(x[k]);}}}
function rc414RefValidate(ref){if(!l5Obj(ref)||!/^cfg_[a-f0-9]{32}$/.test(ref.configId)||!/^cfgv_[a-f0-9]{32}$/.test(ref.versionId)||typeof ref.projectKey!=='string'||!ref.projectKey||!Number.isSafeInteger(ref.ts)||ref.ts<=0||!l5Obj(ref.snapshot))throw Error('设备配置引用格式异常');const normalized=rc412Normalize(ref.snapshot);if(!rc412Equal(normalized,ref.snapshot))throw Error('设备配置引用快照格式异常');return ref;}
function l5Validate(o){
  if(!l5Obj(o)||!['logs','projects','stage','ledger','meta','fields'].some(k=>Object.hasOwn(o,k)))throw Error('不是项目跟踪备份');
  l5Safe(o);
  if(Object.hasOwn(o,"rc412Configs"))rc412Validate(o.rc412Configs);
  for(const k of ['logs','stage','meta','fields','repair','rename','brand','mark','ledger','hideImgs','logDel'])if(k in o&&!l5Obj(o[k]))throw Error(k+' 必须为对象');
  for(const k of ['projects','trash','purged','deleted','lite05Conflicts'])if(k in o&&!Array.isArray(o[k]))throw Error(k+' 必须为数组');
  const ids=new Set();for(const p of o.projects||[]){if(!l5Obj(p)||!Number.isSafeInteger(p._id)||p._id<1||ids.has(p._id)||typeof p.proj!=='string')throw Error('项目ID重复或无效');ids.add(p._id);}
  if('seq' in o&&(!Number.isSafeInteger(o.seq)||o.seq<0))throw Error('项目序号无效');
  for(const [k,v] of Object.entries(o.logs||{}))if(!Array.isArray(v)||v.some(e=>!l5Obj(e)||typeof e.text!=='string'))throw Error('进展记录格式错误：'+k);
  for(const k of ['hideImgs','logDel'])for(const v of Object.values(o[k]||{}))if(!Array.isArray(v)||v.some(x=>typeof x!=='string'))throw Error(k+' 内容异常');
  for(const k of ['meta','fields','mark'])for(const v of Object.values(o[k]||{}))if(!l5Obj(v))throw Error(k+' 内容异常');
  for(const [tab,b] of Object.entries(o.ledger||{})){if(!l5Obj(b))throw Error('台账格式异常');const have=new Set();if('add'in b&&!Array.isArray(b.add))throw Error('台账新增格式异常');for(const row of b.add||[]){if(!l5Obj(row)||typeof row.id!=='string'||!row.id||have.has(row.id))throw Error('台账ID重复或无效');have.add(row.id);}for(const k of ['patch','del','pin','done','doneEvents'])if(k in b&&!l5Obj(b[k]))throw Error('台账 '+k+' 格式异常');for(const v of Object.values(b.patch||{}))if(!l5Obj(v))throw Error('台账修改格式异常');for(const v of Object.values(b.doneEvents||{}))if(!l5Obj(v)||typeof v.on!=='boolean'||!Number.isFinite(v.ts)||v.ts<=0)throw Error('完结事件格式异常');}
  for(const b of Object.values(o.ledger||{}))for(const row of [...(b.add||[]),...Object.values(b.patch||{})])if(Object.hasOwn(row,'rc412Items')){let a;try{a=JSON.parse(row.rc412Items);}catch(e){throw Error('设备往来明细格式异常');}if(!Array.isArray(a)||!a.length||a.length>100||a.some(i=>!l5Obj(i)||typeof i.name!=='string'||typeof i.qty!=='string'||i.name.length>300||i.qty.length>80))throw Error('设备往来明细格式异常');for(const item of a)if(Object.hasOwn(item,'rc412Ref')){rc414RefValidate(item.rc412Ref);if(!row.projectKey||row.projectKey!==item.rc412Ref.projectKey||row.projectUnlinked==='1')throw Error('设备配置引用与台账项目关联不一致');}}
  const tids=new Set();for(const t of o.trash||[]){if(!l5Obj(t)||typeof t.id!=='string'||typeof t.k!=='string'||tids.has(t.id))throw Error('回收站记录异常');tids.add(t.id);}
  return o;
}
function l5ValidateImages(images,internal=false){if(!Array.isArray(images))throw Error('图片列表格式异常');l5Safe(images);for(const it of images){if(!l5Obj(it)||typeof it.pkey!=='string'||!it.pkey||['__proto__','constructor','prototype'].includes(it.pkey)||!['sign','site','equip'].includes(it.kind)||typeof it.data!=='string'||(internal&&virtual122(it.data)&&mediaRC2.has(it.data.slice(6))?false:!/^data:image\/(?:jpeg|jpg|png|gif|webp|bmp|heic|heif|avif);base64,[A-Za-z0-9+/]+={0,2}$/i.test(it.data)||it.data.slice(it.data.indexOf(',')+1).length%4!==0))throw Error('备份包含无效图片数据');}return images;}
function l5ReadSeed(){const el=document.getElementById('seedData');return el&&el.textContent.trim()?JSON.parse(el.textContent):null;}
function l5Preflight(){if(lite05ReadFailed)throw Error('本机存储读取异常，暂停写入');if(localStorage.getItem(LS_KEY)!==lite05DiskRaw)throw Error('其他窗口已修改数据，暂停覆盖');}
function l5Download(name,value){value=rc415AttachConfigManifest(value,false);const blob=new Blob([JSON.stringify(value)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();setTimeout(()=>{a.remove();URL.revokeObjectURL(url);},1000);}
function l5ExportDisk(){try{const raw=localStorage.getItem(LS_KEY);if(raw===null){toast('磁盘暂无记录');return;}let data;try{data=JSON.parse(raw);}catch(e){l5Download('磁盘损坏原文_不可直接恢复_'+todayStr()+'.json',{app:'pm_track_terminal_disk_raw',raw});return;}l5Download('磁盘文字应急备份_不含图片_'+todayStr()+'.json',{app:'pm_track_terminal',version:2,ts:new Date().toISOString(),store:data,images:[],imageRecoveryIncomplete:true,imageRecoveryNote:'磁盘文字快照，不含图片；请配合原始完整备份核对'});}catch(e){toast('磁盘读取失败');}}
function l5ExportConflicts(){const live=lgLedgerIdAudit().items.map(x=>({path:'ledger.'+x.tab+'.idCollision.'+x.id,local:{reason:x.reason,base:x.base||null},incoming:x.add||[],source:'本机只读ID核对',ts:Date.now()}));l5Download('合并差异_'+todayStr()+'.json',{app:'pm_track_terminal',conflicts:[...(store.lite05Conflicts||[]),...live]});}
/* RC4.12: structured project equipment, immutable revisions and conflict-aware references. */
let rc412Draft=null;
const RC412_FIELDS=['name','type','model','pitch','width','height','px','py','cols','rows','quantity','note'];
function rc412Normalize(input){const out={};for(const k of RC412_FIELDS)out[k]=String(input[k]??'').trim();if(!out.name||out.name.length>120)throw Error('请输入设备名称（最多120字）');if(!['LED','其他'].includes(out.type))throw Error('设备类型无效');if(out.model.length>160||out.note.length>2000)throw Error('型号或备注过长');for(const k of ['pitch','width','height','px','py','cols','rows','quantity']){if(!out[k])continue;const n=Number(out[k]);if(!/^\d+(?:\.\d+)?$/.test(out[k])||!Number.isFinite(n)||n<=0||n>1000000||(['px','py','cols','rows','quantity'].includes(k)&&!Number.isSafeInteger(n)))throw Error('设备参数无效：'+k);out[k]=String(n);}if(out.type==='LED'){for(const k of ['width','height','px','py','cols','rows'])if(!out[k])throw Error('LED 配置请填写完整箱体与排列参数');if(+out.cols*+out.rows>1000000)throw Error('箱体数量超出范围');}else for(const k of ['pitch','width','height','px','py','cols','rows'])out[k]='';return out;}
function rc412Calc(v){if(v.type!=='LED')return null;const w=Number(v.width)*Number(v.cols),h=Number(v.height)*Number(v.rows),x=Number(v.px)*Number(v.cols),y=Number(v.py)*Number(v.rows);return {width:+w.toFixed(4),height:+h.toFixed(4),px:x,py:y,cabinets:Number(v.cols)*Number(v.rows),area:+(w*h/1000000).toFixed(4),pitchMismatch:!!v.pitch&&(Math.abs(Number(v.width)/Number(v.px)-Number(v.pitch))/Number(v.pitch)>.02||Math.abs(Number(v.height)/Number(v.py)-Number(v.pitch))/Number(v.pitch)>.02)};}
// One immutable configuration per source image. Keep the extension outside legacy-normalized fields.
function rc149ImageLines(g){
 const units={rxCard:['接收卡','张'],psu:['电源','个'],mod:['模组','张'],spareMod:['备用模组','张']};
 return [...g.screens.map(s=>s.name+' · '+s.model+' × '+s.quantity+' 块'+(s.moduleH?' · 水平模组 '+s.moduleH+' 张':'')+(s.moduleV?' · 垂直模组 '+s.moduleV+' 张':'')),...Object.entries(units).filter(([k])=>Object.hasOwn(g.parts,k)).map(([k,[label,unit]])=>label+' '+g.parts[k]+' '+unit)];
}
function rc149ImageNote(g){
 const rows=rc149ImageLines(g),text=rows.join('；');
 if(text.length<=2000)return text;
 let kept=[];for(const row of rows){if([...kept,row].join('；').length>1900)break;kept.push(row)}
 return kept.join('；')+'；另有 '+(rows.length-kept.length)+' 项，请查看此配置版本的完整明细。'
}
function rc149CheckImage(g){
 if(!l5Obj(g)||!/^([0-9a-f]{16})$/.test(g.stamp)||typeof g.file!=='string'||!g.file.length||g.file.length>240||!Array.isArray(g.screens)||!l5Obj(g.parts)||(!g.screens.length&&!Object.keys(g.parts).length))throw Error('同图设备配置异常');
 const ids=new Set();for(const x of g.screens){
  if(!l5Obj(x)||typeof x.name!=='string'||!x.name.trim()||x.name.length>120||typeof x.model!=='string'||!x.model.trim()||x.model.length>160||typeof x.quantity!=='string'||!/^\d{1,4}$/.test(x.quantity)||!(+x.quantity>0)||typeof x.origin!=='string'||!x.origin.startsWith(g.stamp+':')||!/^\d+$/.test(x.origin.slice(17))||ids.has(x.origin))throw Error('同图屏幕明细异常');ids.add(x.origin);
  for(const k of ['moduleH','moduleV'])if(Object.hasOwn(x,k)&&(typeof x[k]!=='string'||!/^\d{1,5}$/.test(x[k])||+x[k]<=0))throw Error('水平、垂直模组必须为正整数');
 }
 for(const [k,v] of Object.entries(g.parts))if(!['rxCard','psu','mod','spareMod'].includes(k)||typeof v!=='string'||!/^\d{1,6}$/.test(v))throw Error('同图配件明细异常');
}
function rc412Validate(map){if(!l5Obj(map))throw Error('设备配置数据格式异常');for(const [id,v] of Object.entries(map)){if(!/^cfgv_[a-f0-9]{32}$/.test(id)||!l5Obj(v)||v.id!==id||!/^cfg_[a-f0-9]{32}$/.test(v.configId)||typeof v.projectKey!=='string'||!v.projectKey||!Number.isSafeInteger(v.ts)||v.ts<=0||typeof v.archived!=='boolean'||!Array.isArray(v.parents)||v.parents.length>64||new Set(v.parents).size!==v.parents.length||!l5Obj(v.data)||!rc412Equal(v.data,rc412Normalize(v.data)))throw Error('设备配置版本格式异常');if('deleted149' in v&&(v.deleted149!==true||!v.archived||v.parents.length!==1))throw Error('设备配置删除标记异常');if('cleared149' in v&&(v.cleared149!==true||!v.deleted149||!map[v.parents[0]]?.deleted149||map[v.parents[0]]?.cleared149))throw Error('设备配置清除标记异常');if('imageGroup149' in v)rc149CheckImage(v.imageGroup149);for(const p of v.parents){const prev=map[p];if(!prev||p===id||prev.configId!==v.configId||prev.projectKey!==v.projectKey||prev.ts>=v.ts)throw Error('设备配置历史链异常');}}const owners=new Map();for(const v of Object.values(map)){if(owners.has(v.configId)&&owners.get(v.configId)!==v.projectKey)throw Error('设备配置跨项目冲突');owners.set(v.configId,v.projectKey);}return map;}
function rc412Equal(a,b){return JSON.stringify(scCanon(a))===JSON.stringify(scCanon(b));}
function rc412Merge(a,b){const next={...(a||{})};for(const [id,v] of Object.entries(b||{})){if(Object.hasOwn(next,id)&&!rc412Equal(next[id],v))throw Error('设备配置版本ID内容冲突，停止合并');next[id]=l5Clone(v);}return rc412Validate(next);}

/* RC4.12-dev15: portable integrity manifest for immutable device-configuration history.
   This is an accidental-corruption / truncation check, not a cryptographic signature. */
function rc415ConfigDigest(map){
  const text=JSON.stringify(scCanon(map||{}));
  let a=2166136261>>>0,b=2246822519>>>0;
  for(let i=0;i<text.length;i++){const c=text.charCodeAt(i);a=Math.imul(a^c,16777619)>>>0;b=Math.imul(b^(c+i),3266489917)>>>0;}
  return a.toString(16).padStart(8,'0')+b.toString(16).padStart(8,'0');
}
function rc415ConfigManifest(data){
  const map=data?.rc412Configs||{};rc412Validate(map);
  const ids=Object.keys(map).sort(),counts=new Map();
  for(const v of Object.values(map))counts.set(v.projectKey,(counts.get(v.projectKey)||0)+1);
  const projectCounts=[...counts.entries()].sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
  return {schema:1,algorithm:'fnv1a-64x2',count:ids.length,ids,projectCounts,checksum:rc415ConfigDigest(map)};
}
function rc415VerifyConfigManifest(payload,source='备份'){
  if(!l5Obj(payload)||!l5Obj(payload.store))throw Error(source+'缺少业务数据');
  l5Validate(payload.store);const actual=rc415ConfigManifest(payload.store);
  if(!Object.hasOwn(payload,'rc415ConfigManifest'))return {legacy:true,actual};
  const m=payload.rc415ConfigManifest;if(!l5Obj(m))throw Error(source+'设备配置清单格式异常');l5Safe(m);
  if(m.schema!==1||m.algorithm!=='fnv1a-64x2'||!Number.isSafeInteger(m.count)||!Array.isArray(m.ids)||!Array.isArray(m.projectCounts)||typeof m.checksum!=='string')throw Error(source+'设备配置清单格式异常');
  if(!rc412Equal(m,actual))throw Error(source+'设备配置清单与实际设备配置历史不一致，已停止恢复');
  return {legacy:false,actual};
}
function rc415AttachConfigManifest(payload,strict=false){
  if(!l5Obj(payload)||!l5Obj(payload.store))return payload;
  if(Object.hasOwn(payload,'rc415ConfigManifest')){
    try{rc415VerifyConfigManifest(payload,'备份');return payload;}
    catch(e){if(strict)throw e;const copy={...payload};delete copy.rc415ConfigManifest;return copy;}
  }
  try{return {...payload,rc415ConfigManifest:rc415ConfigManifest(payload.store)};}catch(e){if(strict)throw e;return payload;}
}

function rc412Groups(r,map=store.rc412Configs||{}){const keys=new Set([r.k,...(r.aliasKeys||[])]);const groups=new Map();for(const v of Object.values(map)){if(!keys.has(v.projectKey)||liteByRef(v.projectKey)!==r)continue;if(!groups.has(v.configId))groups.set(v.configId,[]);groups.get(v.configId).push(v);}return [...groups.values()].map(versions=>{const parents=new Set(versions.flatMap(v=>v.parents));return {versions:versions.slice().sort((a,b)=>b.ts-a.ts),heads:versions.filter(v=>!parents.has(v.id))};});}
function rc149FigureLabel(n){
 const numerals='零一二三四五六七八九';
 const zh=v=>v<10?numerals[v]:v<20?'十'+(v%10?numerals[v%10]:''):v<100?numerals[Math.floor(v/10)]+'十'+(v%10?numerals[v%10]:''):String(v);
 return '图'+(n>0?zh(n):'');
}
function rc149FigureLabels(r,groups=rc412Groups(r)){
 // Keep a source's ordinal across revisions and in every project view, even after archival.
 const order=groups.filter(g=>g.versions.some(v=>v.imageGroup149)).map(g=>g.versions.at(-1))
  .sort((a,b)=>a.ts-b.ts||a.configId.localeCompare(b.configId));
 return new Map(order.map((v,i)=>[v.configId,rc149FigureLabel(i+1)]));
}
// Sync may reconstruct maps in key order. Keep non-image slots untouched.
function rc150OrderedFigures(groups,labels){
 const rank=new Map([...labels.keys()].map((id,i)=>[id,i]));
 const image=g=>rank.has(g.versions.at(-1).configId);
 const ordered=groups.filter(image).sort((a,b)=>rank.get(a.versions.at(-1).configId)-rank.get(b.versions.at(-1).configId));
 let i=0;
 return groups.map(g=>image(g)?ordered[i++]:g);
}
function rc412Summary(r,includeImages=true){const groups=rc412Groups(r),labels=rc149FigureLabels(r,groups);return rc150OrderedFigures(groups,labels).map(g=>{if(g.heads.length!==1)return '配置存在并行修改（待核对）';const v=g.heads[0];if(v.archived)return '';if(v.imageGroup149)return includeImages?(labels.get(v.configId)||'图')+' · '+rc149ImageLines(v.imageGroup149).join('；'):'';const c=rc412Calc(v.data);return v.data.name+' · '+(c?c.width+'×'+c.height+' mm / '+c.px+'×'+c.py+' px':v.data.model||'其他设备');}).filter(Boolean);}
function rc412Id(prefix){return prefix+Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');}
function rc412AppendTo149(old,r,input,prior,archived=false,editedGroup149=null,deleted149=false,cleared149=false){if(liteByRef(r.k)!==r)throw Error('项目关联不唯一');const gr=prior?.imageGroup149&&(editedGroup149||prior.imageGroup149),data=rc412Normalize(gr?{...input,type:"其他",model:"同图设备配置",quantity:"",note:rc149ImageNote(gr)}:input);const parents=prior?[prior.id]:[];if(prior){const g=rc412Groups(r,old).find(x=>x.versions.some(v=>v.id===prior.id));if(!g||g.heads.length!==1||g.heads[0].id!==prior.id)throw Error('配置已变更或存在冲突，请重新核对');}const id=rc412Id('cfgv_'),v={id,configId:prior?.configId||rc412Id('cfg_'),projectKey:prior?.projectKey||r.k,ts:Math.max(Date.now(),(prior?.ts||0)+1),archived,parents,data,...(deleted149?{deleted149:true}:{}),...(cleared149?{cleared149:true}:{}),...(prior?.screen137?{screen137:true}:{}),...(prior?.origin137?{origin137:prior.origin137}:{}),...(prior?.imageGroup149?{imageGroup149:editedGroup149||prior.imageGroup149,screen137:true,origin137:prior.origin137||prior.imageGroup149.stamp+':group'}:{})};old[id]=v;return v;}

function rc412CommitMap149(old,next){
 rc412Validate(next);store.rc412Configs=next;
 try{if(!saveStore())throw Error('设备配置未能保存；请保留原记录并核对存储');}
 catch(e){store.rc412Configs=old;throw e;}
}
function rc412Append(r,input,prior,archived=false,editedGroup149=null,deleted149=false){
 const old=store.rc412Configs||{},next={...old};
 const v=rc412AppendTo149(next,r,input,prior,archived,editedGroup149,deleted149);
 rc412CommitMap149(old,next);return v;
}
function rc412PanelHTML(r){return '<div class="sec rc412Equip" id="rc412Equip" data-rc44-part="equipment"><div class="rc412Top149"><h4>设备配置 · 技术资料</h4><div class="ghint">每套设备只录一次；出货、维修引用此处，不登记逐件出库。原设备文字及图片保持原样。</div><div id="rc412Content"></div></div>'+actions130(r)+'</div>';}
function links25(items){
 const index=new Map();
 for(const x of items){
  if(x.chainState!=='verified')continue;
  const id=String(x.record.id),key=x.ref.configId;
  if(!index.has(key))index.set(key,new Map());
  const docs=index.get(key);
  if(!docs.has(id))docs.set(id,{id,d:x.record,versions:new Map()});
  docs.get(id).versions.set(x.ref.versionId,x.headState);
 }
 return index;
}
function card25(docs){
 if(!docs?.size)return '';
 return '<div class="refs25"><strong>已核验台账 · '+docs.size+' 笔</strong>'+[...docs.values()].sort((a,b)=>String(b.d.date||'').localeCompare(String(a.d.date||''))||Number(b.d.ts||0)-Number(a.d.ts||0)).map(({d,id,versions})=>{
 const label=[d.date||'日期未填',d.kind||'设备往来',d.waybill||d.party||'#'+id].join(' · ');
 const tags=[...versions].map(([v,state])=>({current:'当前版',parallel:'并行待核对',archived:'已归档', 'archived-newer':'历史版 · 已归档'}[state]||'历史版')+' '+v.slice(-8)).join(' / ');
 return '<button type="button" data-doc25="'+esc(id)+'"><span>'+esc(label)+'</span><small>'+esc(tags)+'　查看原单 ›</small></button>';
 }).join('')+'</div>';
}
function choices25(list){
 const names=list.map(v=>[v.data.name,v.data.model].filter(Boolean).join(' · '));
 return list.map((v,i)=>{
 const name=names[i];
 if(names.indexOf(name)===names.lastIndexOf(name))return name;
 const spec=v.data.type==='LED'?v.data.cols+'×'+v.data.rows+' 箱':v.data.type;
 let n=8;
 while(n<v.id.length&&list.some(w=>w!==v&&w.id.slice(-n)===v.id.slice(-n)))n+=4;
 return name+' · '+spec+' · 版本 '+v.id.slice(-n);
 });
}
function go25(r,id){
 if(curKey!==r.k||rc45FormActive()||lgEdit||syncBusy||davBusy||lite05ImportBusy||lite06ExportBusy)return toast('请先结束当前操作');
 if(!rc414ConfigRefsFor(r).items.some(x=>x.chainState==='verified'&&String(x.record.id)===id&&x.ref.configId===this.dataset.config25))return toast('引用已变化，请重新打开项目核对');
 liteOpenProjectLedger(r,null,id);
}
let rc412Batch149=null;
function rc412TrashGroups149(groups){
 return groups.filter(g=>g.heads.length===1&&g.heads[0].deleted149===true&&!g.heads[0].cleared149);
}
function rc412Blocked149(r){
 return !can130||curKey!==r.k||liteByRef(r.k)!==r||rc45FormActive()||lgEdit||syncBusy||davBusy||lite05ImportBusy||lite06ExportBusy;
}
function rc412TargetHeads149(r,ids,mode){
 const want=new Set(ids);
 if(!want.size||want.size!==ids.length)throw Error('请勾选有效配置');
 const heads=rc412Groups(r).filter(g=>g.heads.length===1&&want.has(g.heads[0].id)).map(g=>g.heads[0]);
 if(heads.length!==want.size||heads.some(v=>v.cleared149||Boolean(v.deleted149)!==(mode!=='delete')))throw Error('配置已变化，请重新选择');
 return heads;
}
async function rc412TrashChange149(r,input,mode='delete'){
 if(rc412Blocked149(r))return toast('请先结束当前编辑或同步');
 const ids=Array.isArray(input)?Array.from(input):[input];
 const label={delete:'删除',restore:'恢复',clear:'清除'}[mode];if(!label)return;
 try{
  const heads=rc412TargetHeads149(r,ids,mode);
  const summary=heads.length===1?'「'+heads[0].data.name+'」':heads.length+' 条配置';
  const detail=heads.some(v=>v.imageGroup149)?' 同图的屏幕和配件仍按一组处理。':'';
  const note=mode==='clear'?'清除后不能在「已删除配置」里恢复；只移出回收区，原图、历史和台账引用保留。':
   mode==='restore'?'将回到删除前的在用或归档状态。':
   '移入「已删除配置」，可恢复。原图、历史和已关联台账不变。'+detail;
  if(!await uiConfirm(label+summary+'？\n'+note,{title:label+'设备配置',okText:'确认'+label,cancelText:'取消',danger:mode!=='restore'}))return;
  if(rc412Blocked149(r))return toast('配置已变化，请重新核对');
  const reaffirmed=rc412TargetHeads149(r,ids,mode);
  if(reaffirmed.some((v,i)=>v!==heads[i]))throw Error('配置已变化，请重新选择');
  const old=store.rc412Configs||{},next={...old};
  for(const v of reaffirmed){
   const prior=mode==='restore'?old[v.parents[0]]:null;
   if(mode==='restore'&&!prior)throw Error('缺少删除前的版本，未恢复');
   rc412AppendTo149(next,r,v.data,v,mode==='restore'?prior.archived:true,null,mode!=='restore',mode==='clear');
  }
  rc412CommitMap149(old,next);
  rc412Batch149=null;refresh();
  if(mode!=='delete'){const trash=document.querySelector('#rc412Content .rc412Trash149');if(trash)trash.open=true;}
  toast('已'+label+heads.length+'条配置'+(mode==='delete'?'，可在「已删除配置」恢复':''));
 }catch(e){toast(e.message)}
}
function rc412Render(r){
 const host=document.getElementById('rc412Content');if(!host)return;
 const all=rc412Groups(r),trash=rc412TrashGroups149(all),labels=rc149FigureLabels(r,all);
 const groups=all.filter(g=>g.heads.length!==1||!g.heads[0].deleted149);
 const selectable=groups.filter(g=>g.heads.length===1).map(g=>g.heads[0].id);
 if(rc412Batch149?.key!==r.k)rc412Batch149=null;
 const batch=rc412Batch149?.ids;
 if(batch){for(const id of batch){if(!selectable.includes(id))batch.delete(id);}}
 const bar=batch?'<div class="rc412BatchBar149"><button type="button" class="btn sm" data-cfg-selectall>全选</button> <button type="button" class="btn sm ghost rc412TrashBtn149" data-cfg-batchapply '+(batch.size?'':'disabled')+'>删除所选（'+batch.size+'）</button> <button type="button" class="btn sm ghost" data-cfg-batchcancel>取消</button></div>':
  selectable.length>1?'<div class="rc412BatchBar149"><button type="button" class="btn sm ghost" data-cfg-batchenter>批量删除</button></div>':'';

 const index25=all.length?links25(rc414ConfigRefsFor(r).items):new Map();
 const isEmpty=!groups.length&&!trash.length&&!(rc412Draft&&rc412Draft.key===r.k);
 const sec=document.getElementById('rc412Equip');if(sec){sec.classList.toggle('isEmpty149',isEmpty);sec.querySelector('.rc412Top149')?.classList.toggle('isEmpty149',isEmpty);}
 const fmt149=d=>{if(d.name==='配件清单'||d.model==='接收卡/电源/模组'){const p=(d.model&&d.model!=='接收卡/电源/模组'?d.model:(d.note||'')).trim();return p||'配件清单';}const base=(d.model||'其他设备')+(d.quantity?' · 数量 '+d.quantity:'');const extra=String(d.note||'').replace(/^整屏尺寸，数量按屏计[；;，,\s]*/,'').trim();return /(?:接收卡|电源|模组|备用模组)/.test(extra)?base+' · '+extra:base;};
 const card=(g,trashed=false)=>{
  const v=g.heads[0],single=g.heads.length===1,c=single?rc412Calc(v.data):null;
  const displayName=x=>x.imageGroup149?(labels.get(x.configId)||'图'):x.data.name;
  const spec=c?c.width+' × '+c.height+' mm · '+c.px+' × '+c.py+' px · '+c.cabinets+' 箱 · '+c.area+' m²':v.imageGroup149?rc149ImageLines(v.imageGroup149).join('；'):fmt149(v.data);
  const model=!single?'保留全部分支，不自动选取':trashed?'已删除 · '+spec:v.archived?'已归档':spec;
  const controls=!single?'':trashed?
   '<button type="button" class="btn sm" data-rc412restoretrash="'+esc(v.id)+'">恢复配置</button> <button type="button" class="btn sm ghost rc412TrashBtn149" data-cfg-clear="'+esc(v.id)+'">清除</button>':batch?
   '<label class="rc412BatchPick149"><input type="checkbox" data-cfg-pick="'+esc(v.id)+'" aria-label="选择 '+esc(displayName(v))+'" '+(batch.has(v.id)?'checked':'')+'> 选中此配置</label>':
   '<button type="button" class="btn sm" data-rc412edit="'+esc(v.id)+'">编辑</button>'+(v.archived?'<button type="button" class="btn sm ghost" data-rc412archive="'+esc(v.id)+'">恢复归档</button>':'')+'<button type="button" class="btn sm ghost rc412TrashBtn149" data-rc412trash="'+esc(v.id)+'">删除</button>';
  const history='<details><summary>历史版本（'+g.versions.length+'）</summary>'+g.versions.map(x=>'<div class="rc412History">'+esc(new Date(x.ts).toLocaleString()+' · '+(x.deleted149?'删除 · ':x.archived?'归档 · ':'')+displayName(x)+' · '+JSON.stringify(x.imageGroup149?{...x.data,name:displayName(x)}:x.data))+'</div>').join('')+'</details>';
  const linked=card25(index25.get(g.versions[0].configId));
  const inline=single&&!trashed&&!batch;
  const name='<b>'+esc(single?displayName(v):'配置冲突 · 请核对历史版本')+'</b>';
  const heading=inline?'<div class="ovEquipTop149">'+name+'<div class="ovEquipActions149">'+controls+'</div></div>':name;
  const details=(inline?'':controls)+linked+(single?'':history);
  return '<div class="rc412Card" data-key25="'+esc(g.versions[0].configId)+'">'+heading+'<div class="ghint">'+esc(model)+'</div>'+
   (c?.pitchMismatch?'<div class="ghint">注意：标称间距与箱体像素尺寸不一致，请核对规格。</div>':'')+details+'</div>';
 };
 const wasOpen=host.querySelector('.rc412Trash149')?.open;
 host.innerHTML=bar+(!groups.length?'<span class="rc412EmptyBadge149">暂无配置</span>':'')+groups.map(g=>card(g)).join('')+
  (trash.length?'<details class="rc412Trash149"'+(wasOpen?' open':'')+'><summary>已删除配置（'+trash.length+'）</summary><button type="button" class="btn sm ghost rc412TrashBtn149" data-cfg-clearall>清除全部</button>'+trash.map(g=>card(g,true)).join('')+'</details>':'')+
  '<button type="button" class="btn sm" id="rc412Add">＋ 新增设备配置</button><div id="rc412Editor"></div>';
 host.querySelectorAll('[data-rc412trash]').forEach(b=>b.onclick=()=>rc412TrashChange149(r,b.dataset.rc412trash));
 host.querySelectorAll('[data-rc412restoretrash]').forEach(b=>b.onclick=()=>rc412TrashChange149(r,b.dataset.rc412restoretrash,'restore'));
 const bind=(selector,action)=>{const e=host.querySelector(selector);if(e)e.onclick=action;};
 bind('[data-cfg-batchenter]',()=>{if(rc412Blocked149(r))return toast('请先结束当前编辑或同步');rc412Batch149={key:r.k,ids:new Set()};rc412Render(r);});
 bind('[data-cfg-batchcancel]',()=>{rc412Batch149=null;rc412Render(r);});
 bind('[data-cfg-selectall]',()=>{selectable.forEach(id=>batch.add(id));updateBatch();host.querySelectorAll('[data-cfg-pick]').forEach(input=>input.checked=true);});
 bind('[data-cfg-batchapply]',()=>rc412TrashChange149(r,[...batch],'delete'));
 bind('[data-cfg-clearall]',()=>rc412TrashChange149(r,trash.map(g=>g.heads[0].id),'clear'));
 const updateBatch=()=>{const op=host.querySelector('[data-cfg-batchapply]');if(op){op.disabled=!batch.size;op.textContent='删除所选（'+batch.size+'）';}};
 host.querySelectorAll('[data-cfg-pick]').forEach(input=>input.onchange=()=>{if(input.checked)batch.add(input.dataset.cfgPick);else batch.delete(input.dataset.cfgPick);updateBatch();});
 host.querySelectorAll('[data-cfg-clear]').forEach(button=>button.onclick=()=>rc412TrashChange149(r,button.dataset.cfgClear,'clear'));
 host.querySelectorAll('[data-doc25]').forEach(b=>{b.dataset.config25=b.closest('[data-key25]').dataset.key25;b.onclick=()=>go25.call(b,r,b.dataset.doc25);});host.querySelector('#rc412Add').onclick=()=>rc412Edit(r,null);host.querySelectorAll('[data-rc412edit]').forEach(b=>b.onclick=()=>rc412Edit(r,store.rc412Configs[b.dataset.rc412edit]));host.querySelectorAll('[data-rc412archive]').forEach(b=>b.onclick=async()=>{if(rc45FormActive()||lgEdit||syncBusy||davBusy||lite05ImportBusy||lite06ExportBusy)return toast('请先结束当前操作');const v=store.rc412Configs[b.dataset.rc412archive];if(!await uiConfirm(v.archived?'恢复此配置？':'归档此配置？历史仍保留。',{title:'设备配置',okText:'确认'}))return;if(curKey!==r.k||rc45FormActive()||syncBusy||davBusy||lite05ImportBusy||lite06ExportBusy)return;try{rc412Append(r,v.data,v,!v.archived);rc412Render(r);}catch(e){toast(e.message);}});if(rc412Draft?.key===r.k)rc412Editor(r);}
function rc412Edit(r,prior){if(rc45FormActive()||lgEdit||syncBusy||davBusy||lite05ImportBusy||lite06ExportBusy)return toast('请先结束当前编辑或同步');rc412Draft={key:r.k,prior:prior?.id||null,data:prior?{...prior.data}:{name:'',type:'LED'},group149:prior?.imageGroup149?l5Clone(prior.imageGroup149):null};rc412Render(r);}
function rc149EditGroup(host,g,label){
 const box=document.createElement('fieldset');box.className='form';box.innerHTML='<legend>同图设备明细 · '+esc(label)+'</legend>';
 const field=(parent,label,value,set,numeric=false)=>{
  const tag=document.createElement('label'),inp=document.createElement('input');tag.className='fld';
  tag.textContent=label;inp.value=value||'';inp.setAttribute('aria-label',label);
  if(numeric)inp.inputMode='numeric';inp.oninput=()=>set(inp.value.trim());
  tag.appendChild(inp);parent.appendChild(tag)
 };
 g.screens.forEach((s,i)=>{const row=document.createElement('div');row.className='grid2';
  field(row,'屏幕 '+(i+1)+' 名称',s.name,t=>s.name=t);field(row,'规格',s.model,t=>s.model=t);field(row,'数量（块）',s.quantity,t=>s.quantity=t,true);
  for(const [key,label] of [['moduleH','水平模组（张）'],['moduleV','垂直模组（张）']])field(row,label,s[key],t=>{if(t==='')delete s[key];else s[key]=t},true);box.appendChild(row)
 });
 const parts=document.createElement('div');parts.className='grid2';
 for(const [k,l] of Object.entries({rxCard:'接收卡（张）',psu:'电源（个）',mod:'模组（张）',spareMod:'备用模组（张）'}))field(parts,l,g.parts[k],t=>{if(t==='')delete g.parts[k];else g.parts[k]=t},true);
 box.appendChild(parts);host.querySelector('#rc412Preview').before(box);
}
function rc412Editor(r){const host=document.getElementById('rc412Editor'),draft=rc412Draft;if(!host||!draft||draft.key!==r.k)return;const fields=[['name','设备名称'],['model','品牌 / 型号'],['pitch','像素间距 mm'],['width','箱体宽 mm'],['height','箱体高 mm'],['px','箱体横向像素'],['py','箱体纵向像素'],['cols','横向箱体数'],['rows','纵向箱体数'],['quantity','其他设备数量'],['note','备注']];host.innerHTML='<div class="form rc412Form"><div class="grid2"><label class="fld"><span>设备类型</span><select data-rc412field="type"><option value="LED">LED 显示屏</option><option value="其他">其他设备</option></select></label>'+fields.map(([k,l])=>'<label class="fld '+(k==='note'?'span2':'')+'" data-rc412wrap="'+k+'"><span>'+l+'</span><input data-rc412field="'+k+'" maxlength="'+(k==='note'?2000:160)+'"></label>').join('')+'</div><div class="ghint" id="rc412Preview"></div><div class="rowBtns"><button type="button" class="btn primary sm" id="rc412Save">保存配置</button><button type="button" class="btn sm" id="rc412Cancel">取消</button></div></div>';const refresh=()=>{const led=draft.data.type==='LED';host.querySelectorAll('[data-rc412wrap]').forEach(w=>{const k=w.dataset.rc412wrap;w.hidden=draft.group149?true:led?k==='quantity':['pitch','width','height','px','py','cols','rows'].includes(k);});const preview=host.querySelector('#rc412Preview');try{const v=rc412Normalize(draft.data),c=rc412Calc(v);preview.textContent=c?'自动计算：'+c.width+'×'+c.height+' mm · '+c.px+'×'+c.py+' px · '+c.cabinets+' 箱 · '+c.area+' m²'+(c.pitchMismatch?' · 间距需核对':''):'设备参数已就绪';}catch(e){preview.textContent=e.message;}};host.querySelectorAll('[data-rc412field]').forEach(el=>{el.value=draft.data[el.dataset.rc412field]||'';el.oninput=()=>{draft.data[el.dataset.rc412field]=el.value;refresh();};el.onchange=el.oninput;});refresh();if(draft.group149){rc149EditGroup(host,draft.group149,rc149FigureLabels(r).get(store.rc412Configs[draft.prior]?.configId)||'图');
 host.querySelector('[data-rc412field="type"]').closest('label').hidden=true;
 host.querySelectorAll('[data-rc412wrap]').forEach(w=>{if(w.dataset.rc412wrap!=='name')w.hidden=true});
 }host.querySelector('#rc412Cancel').onclick=()=>{rc412Draft=null;rc412Render(r);};host.querySelector('#rc412Save').onclick=()=>{if(curKey!==r.k||syncBusy||davBusy||lite05ImportBusy||lite06ExportBusy)return toast('请先结束当前操作');try{const prior=draft.prior?store.rc412Configs?.[draft.prior]:null;if(draft.prior&&!prior)throw Error('原配置版本已不存在');rc412Append(r,draft.data,prior,prior?.archived||false,draft.group149);rc412Draft=null;rc412Render(r);toast('设备配置已保存');}catch(e){toast(e.message);}};}

function loadStore(){
 const base=STORE_BASE();
 try{
   const raw=localStorage.getItem(LS_KEY);lite05DiskRaw=raw;lite05ReadFailed=false;
   let st;
   if(raw===null){const seed=l5ReadSeed();if(seed&&Object.hasOwn(seed,'rc415ConfigManifest'))rc415VerifyConfigManifest(seed,'内嵌单文件');st=Object.assign(base,l5Validate(seed?.store||base));window.__SEED_IMAGES=seed?.images||[];try{if(window.__SEED_IMAGES.length)localStorage.setItem(LITE05_SEED_PENDING,'1');localStorage.setItem(LS_KEY,JSON.stringify(st));lite05DiskRaw=localStorage.getItem(LS_KEY);if(lite05DiskRaw!==JSON.stringify(st))throw Error('初始写入回读不一致');}catch(e){lsOK=false;lite05Unsaved=true;}}
   else{st=Object.assign(base,l5Validate(JSON.parse(raw)));if(localStorage.getItem(LITE05_SEED_PENDING)==='1')window.__SEED_IMAGES=l5ReadSeed()?.images||[];}
   for(const k of Object.keys(st.stage)){const v=st.stage[k];if(['跟进中','施工中','前期对接'].includes(v)){st.stage[k]='跟进施工';st.meta[k]=Object.assign({},st.meta[k]||{},{sub:subFromOld(v)||(st.meta[k]||{}).sub||'跟进'});}else if(['维修完成','已维修','已验收'].includes(v))st.stage[k]='已完成';}
   if(st.deleted.length){for(const k of st.deleted){if(!st.trash.some(t=>t.k===k)){const parts=String(k).split('|');st.trash.push({id:'legacy:'+k,k,isNew:false,no:parts[0]||'',proj:parts[1]||k,stage:'',dtime:'',logs:[],stageOverride:null,imgCount:0});}}st.deleted=[];}
   return st;
 }catch(e){lsOK=false;lite05ReadFailed=true;console.warn('本机存储读取保护',e.message);try{const seed=l5ReadSeed();return Object.assign(base,seed?.store||{});}catch(_){return base;}}
}
let store=loadStore();
let lsStale=false;
function saveStore(){
 rc411Index=null;
 try{l5Preflight();const raw=JSON.stringify(store);localStorage.setItem(LS_KEY,raw);if(localStorage.getItem(LS_KEY)!==raw)throw Error('写入后回读不一致');lite05DiskRaw=raw;lsStale=false;lsOK=true;lite05Unsaved=false;setSaveState(true,l6ImageWarning()?'已保存 · 图片待核对':undefined);document.getElementById('lsBar')?.remove();try{markSyncDirty();}catch(e){}return true;}
 catch(e){lsOK=false;lsStale=true;lite05Unsaved=true;setSaveState(false,'未保存 · 请先备份');try{paint103()}catch{}markStorageBanner(e);toast('未能保存：'+e.message+'，请先导出当前会话');return false;}
}
function markStorageBanner(err){
 let bar=document.getElementById('lsBar');if(!bar){bar=document.createElement('div');bar.id='lsBar';bar.className='syncBar';bar.style.cssText='display:flex;flex-wrap:wrap;gap:8px;align-items:center';const tb=document.querySelector('.topbar');if(tb)tb.after(bar);else document.body.prepend(bar);}
 bar.innerHTML='<span><b>数据保护：未保存到本机</b> · '+esc(err?.message||'本机存储不可用或损坏')+'。请先导出当前会话，再处理磁盘数据。</span><button class="btn" id="l5Session">备份当前会话</button><button class="btn" id="l5Disk">导出磁盘记录</button>';
 bar.querySelector('#l5Session').onclick=doExportBackup;bar.querySelector('#l5Disk').onclick=l5ExportDisk;
}
window.addEventListener('storage',e=>{if(e.key===LS_KEY||e.key===null){if(e.newValue!==lite05DiskRaw){lsOK=false;lsStale=true;setSaveState(false,'其他窗口已修改');markStorageBanner(Error('其他窗口已修改，请备份后重新打开'));}}});
window.addEventListener('beforeunload',e=>{if(lite05Unsaved||lite05ImportBusy){e.preventDefault();e.returnValue='';}});

function key(r){ return r._id ? ('L'+r._id) : (r.no+'|'+r.proj); }

function openProjectStages(){ return new Set(STAGES.filter(s=>s!=='已完成')); }
function isOpenProjectScope(){ return ui.stages.size===STAGES.length-1 && STAGES.filter(s=>s!=='已完成').every(s=>ui.stages.has(s)); }
let ui = {q:'', stages:openProjectStages(), brand:'', type:'', city:'', owner:'', sort:'recent', view:'list', signOnly:false, warnOnly:false, weekOnly:false, repairOnly:false, noSignOnly:false, fixOverOnly:false, riskOnly:false};

/* ============================================================
   ③ 通用工具
   ============================================================ */
function todayStr(){
  const d = new Date(), p = n => String(n).padStart(2,'0');
  return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate());
}
function daysBetween(a,b){
  const d1 = new Date(a+'T00:00:00'), d2 = new Date(b+'T00:00:00');
  return Math.round((d2-d1)/86400000);
}
function esc(s){
  return String(s==null?'':s).replace(/[&<>"]/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
}
function toast(msg, act){
  const el = document.getElementById('toast');
  el.innerHTML = '<span>'+esc(msg)+'</span>' + (act? ' <button class="undo" id="toastAct">'+esc(act.label)+'</button>' : '');
  el.classList.add('on');
  clearTimeout(window.__tt);
  if(act){
    const b = document.getElementById('toastAct');
    if(b) b.onclick = ()=>{ el.classList.remove('on'); act.fn(); };
    window.__tt = setTimeout(()=>el.classList.remove('on'), 6000);
  }else{
    window.__tt = setTimeout(()=>el.classList.remove('on'), 2400);
  }
}

/* ============================================================
   ④ 影像库（IndexedDB）与上传
   ============================================================ */
let DB = null, IMGX = {}, pending = {sign:[], equip:[], site:[]};

function openDB(){
  return new Promise((res,rej)=>{
    const rq = indexedDB.open('pm_track_db_rc413_rc2_external_v1', 1);
    rq.onupgradeneeded = ()=>{
      const db = rq.result;
      if(!db.objectStoreNames.contains('imgs')) db.createObjectStore('imgs',{keyPath:'id',autoIncrement:true});
    };
    rq.onsuccess = ()=>res(rq.result);
    rq.onerror = ()=>rej(rq.error);
  });
}
const mediaRC2=new Map(),hashRC2=new Map();
async function initMediaRC2(){
 if(!globalThis.crypto?.subtle)return;
 const seed=l5ReadSeed();
 for(const img of [...(seed?.images||[]),...(seed?.legacyMedia||[])]){
  if(virtual122(img.data)){mediaRC2.set(img.data.slice(6),img.data);hashRC2.set(img.data,img.data.slice(6));continue}if(hashRC2.has(img.data))continue;
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(img.data));
  const key=Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
  mediaRC2.set(key,img.data);hashRC2.set(img.data,key);
 }
}
function packRC2(o){
 const key=hashRC2.get(o.data);
 if(key)return {...o,data:{embeddedSha256:key}};
 if(typeof o.data!=='string'||!o.data.startsWith('data:image/'))return o;
 const i=o.data.indexOf(',')+1;
 if(!i||!o.data.slice(0,i).endsWith(';base64,'))return o;
 const raw=atob(o.data.slice(i));
 if(btoa(raw)!==o.data.slice(i))return o;
 const bytes=new Uint8Array(raw.length);
 for(let j=0;j<raw.length;j++)bytes[j]=raw.charCodeAt(j);
 return {...o,data:{uri:o.data.slice(0,i),bytes}};
}
function unpackRC2(o){
 if(o?.data?.embeddedSha256){
  const data=mediaRC2.get(o.data.embeddedSha256);
  if(!data)throw Error('内嵌影像未匹配，请使用原安装包及完整 JSON 备份');
  return {...o,data};
 }
 if(!o?.data?.bytes||typeof o.data.bytes.length!=='number'||typeof o.data.bytes.subarray!=='function')return o;
 const {uri,bytes}=o.data;
 let raw='';
 for(let i=0;i<bytes.length;i+=16384)raw+=String.fromCharCode(...bytes.subarray(i,i+16384));
 return {...o,data:uri+btoa(raw)};
}
function idbAll(){
  return new Promise((res,rej)=>{
    const rq = DB.transaction('imgs','readonly').objectStore('imgs').getAll();
    rq.onsuccess = ()=>{try{res([...rc2Index().x.rows,...(rq.result||[])].map(unpackRC2))}catch(e){rej(e)}}; rq.onerror = ()=>rej(rq.error);
  });
}
function l5ImageWrite(method,o){return new Promise((res,rej)=>{try{if(!DB)throw Error('图片库不可用');const tx=DB.transaction('imgs','readwrite'),rq=tx.objectStore('imgs')[method](method==='delete'?o:packRC2(o));tx.oncomplete=()=>{try{markSyncDirty();}catch(e){}res(rq.result);};tx.onabort=tx.onerror=()=>rej(tx.error||rq.error||Error('图片写入失败'));}catch(e){rej(e);}});}
function idbAdd(o){if(virtual122(o.data)){const state=rc2Index();const rec=packRC2(o);if(!rec.data?.embeddedSha256)throw Error('影像索引失效');const id=-(++state.x.seq);state.x.rows.push({...rec,id});rc2Persist(state);markSyncDirty();return Promise.resolve(id)}return l5ImageWrite('add',o);}
function idbPut(o){if(o.id<0)return rc2Update(o.id,o);return l5ImageWrite('put',o);}
function idbDel(id){if(id<0)return rc2Update(id,null);return l5ImageWrite('delete',id);}
function l5ImageKey(o){return JSON.stringify([o.pkey,o.kind,o.sig||'',o.ts||0,o.name||'',o.data]);}
const rc2IndexKey=LS_KEY+'__mediaRefs';
function rc2Index(){
 const raw=localStorage.getItem(rc2IndexKey);
 const x=raw===null?{seq:0,rows:[]}:JSON.parse(raw);
 if(!Number.isSafeInteger(x.seq)||x.seq<0||!Array.isArray(x.rows)||x.rows.some(o=>!Number.isSafeInteger(o.id)||o.id>=0||!o.data?.embeddedSha256))throw Error('本机影像索引异常，请使用备份核对');
 return {raw,x};
}
function rc2Persist({raw,x}){
 if(localStorage.getItem(rc2IndexKey)!==raw)throw Error('其他窗口更新了影像，请刷新后再试');
 localStorage.setItem(rc2IndexKey,JSON.stringify(x));
}
async function rc2Update(id,row){
 const state=rc2Index(),list=state.x.rows,pos=list.findIndex(o=>o.id===id);
 if(pos<0)throw Error('影像已变更，请刷新');
 if(row){
  const o=packRC2(row);
  if(!o.data?.embeddedSha256)throw Error('影像内容已变化，无法更新');
  list[pos]=o;
 }else list.splice(pos,1);
 rc2Persist(state);markSyncDirty();return id;
}
async function l5ImportImages(images){
 if(!images.length)return {added:0,skipped:0};
 l5ValidateImages(images,true);
 const all=await idbAll(),state=rc2Index(),seen=new Set(await scImageHashes(all)),extra=[];
 let added=0;
 for(const row of images){
  const key=await imageHash122(row);
  if(seen.has(key))continue;
  seen.add(key);
  const o=packRC2(row);
  if(o.data?.embeddedSha256){state.x.rows.push({...o,id:-(++state.x.seq)});added++}
  else extra.push(row);
 }
 const result=await rc2ImportBinary(extra);
 if(added)rc2Persist(state);
 added+=result.added;
 return {added,skipped:images.length-added};
}
function rc2ImportBinary(images){
 if(!images.length)return Promise.resolve({added:0,skipped:0});
 l5ValidateImages(images);
 return new Promise((res,rej)=>{try{if(!DB)throw Error('图片库不可用');const tx=DB.transaction('imgs','readwrite'),os=tx.objectStore('imgs'),rq=os.getAll();let added=0,skipped=0;tx.oncomplete=()=>res({added,skipped});tx.onabort=tx.onerror=e=>{const err=tx.error||e.target?.error;rej(Error(err?.name==='QuotaExceededError'?'浏览器可用存储空间不足，请保留原文件，换用有足够空间的环境后重试':err?.message||err?.name||'图片批量恢复失败'));};rq.onsuccess=()=>{try{const seen=new Set((rq.result||[]).map(x=>l5ImageKey(unpackRC2(x))));for(const it of images){const k=l5ImageKey(it);if(seen.has(k)){skipped++;continue;}const copy={...it};delete copy.id;os.add(packRC2(copy));seen.add(k);added++;}}catch(e){try{tx.abort();}catch(_){}rej(e);}};}catch(e){rej(e);}});
}

async function reloadImgs(){
  const all = await idbAll();
  IMGX = Object.create(null);
  all.forEach(o=>{
    IMGX[o.pkey] = IMGX[o.pkey] || Object.create(null);
    (IMGX[o.pkey][o.kind] = IMGX[o.pkey][o.kind] || []).push(o);
  });
}
async function shrink(file,max=1600){
 if(typeof Worker==='undefined'||typeof OffscreenCanvas==='undefined'||typeof createImageBitmap==='undefined')return shrinkLegacy135(file,max);
 let url,w,timer;
 try{
  url=URL.createObjectURL(new Blob([`onmessage=async({data:{file,max}})=>{
   let img;
   try{
    img=await createImageBitmap(file);
    const s=Math.min(1,max/Math.max(img.width,img.height)),w=Math.max(1,Math.round(img.width*s)),h=Math.max(1,Math.round(img.height*s));
    const c=new OffscreenCanvas(w,h),ctx=c.getContext('2d');
    ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);ctx.drawImage(img,0,0,w,h);
    const blob=await c.convertToBlob({type:'image/jpeg',quality:0.82});
    postMessage({w,h,data:new FileReaderSync().readAsDataURL(blob)})
   }catch{postMessage(null)}finally{img?.close()}
  }`],{type:'text/javascript'}));
  w=new Worker(url);
  return await new Promise((resolve,reject)=>{
   timer=setTimeout(reject,18000);
   w.onerror=e=>{e.preventDefault();reject()};
   w.onmessage=e=>e.data?.data?.length>200?resolve(e.data):reject();
   w.postMessage({file,max})
  })
 }catch{return shrinkLegacy135(file,max)}
 finally{clearTimeout(timer);w?.terminate();if(url)URL.revokeObjectURL(url)}
}
function shrinkLegacy135(file, max){

  max = max || 1600;
  return new Promise((res,rej)=>{
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = ()=>{
      const s = Math.min(1, max/Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width*s));
      c.height = Math.max(1, Math.round(img.height*s));
      const ctx = c.getContext('2d');
      let data = null;
      if(ctx){
        ctx.fillStyle = '#fff'; ctx.fillRect(0,0,c.width,c.height);
        ctx.drawImage(img,0,0,c.width,c.height);
        try{ data = c.toDataURL('image/jpeg',0.82); }catch(e){ data = null; }
      }
      URL.revokeObjectURL(url);
      if(data && data.length > 200){ res({data, w:c.width, h:c.height}); return; }
      /* 画布不可用时退回原图 */
      const fr = new FileReader();
      fr.onload = ()=>res({data:fr.result, w:img.width, h:img.height});
      fr.onerror = ()=>rej(new Error('图片读取失败'));
      fr.readAsDataURL(file);
    };
    img.onerror = ()=>{ URL.revokeObjectURL(url); rej(new Error('图片读取失败')); };
    img.src = url;
  });
}
function hiddenSet(rk){ return new Set(((store.hideImgs||{})[rk]||[])); }
function assetSrc(f){
  const map = window.__ASSETS;
  return (map && map[f]) ? map[f] : ('assets/' + f);
}
function imgList(r, kind){
  const hid = hiddenSet(r.k);
  const keys = r.aliasKeys || [r.k];
  const st = ((r.imgs||{})[kind]||[])
    .filter(x=>!hid.has(x.f))
    .map(x=>({src:assetSrc(x.f), cap:x.d||'', del:null, file:x.f, raw:true}));
  const dy = [], seenId = new Set();
  keys.forEach(k=>{
    ((IMGX[k]||{})[kind]||[]).forEach(x=>{
      if(seenId.has(x.id)) return;
      seenId.add(x.id);
      dy.push({src:x.data, cap:x.name||'', del:x.id, file:null, raw:false, pkey:k});
    });
  });
  return st.concat(dy);
}

/* ---- 冲突处理：同一字段多值合并 ---- */
function mergeText(rows, field){
  const vals = rows.map(r=>String(r[field]||'').trim()).filter(Boolean);
  if(!vals.length) return '';
  const uniq = [...new Set(vals)];
  if(uniq.length === 1) return uniq[0];
  uniq.sort((a,b)=>b.length-a.length);                 /* 信息更全的放前面 */
  return uniq[0] + uniq.slice(1).map(v=>'\n（合并）'+v).join('');
}
/* ---- 同名项目合并：主记录=最新进展；阶段取更靠后；进展按日期+文本去重 ---- */
function mergeGroup(list){
  if(list.length === 1){
    const r = list[0];
    return Object.assign({}, r, {
      k: key(r), aliasKeys: [key(r)], aliasNos: [], mergedCount: 1,
      sub: subFromOld(r.stage) || ''
    });
  }
  const rows = list.map(r=>Object.assign({}, r, {_k: key(r)}));
  rows.sort((a,b)=>{
    const ad = a.lastDate || '', bd = b.lastDate || '';
    if(ad !== bd) return bd.localeCompare(ad);
    return (STAGE_ORDER[normStage(b.stage)]||0) - (STAGE_ORDER[normStage(a.stage)]||0);
  });
  const p = rows[0];
  let stage = normStage(p.stage);
  let sub = subFromOld(p.stage) || '';
  rows.slice(1).forEach(o=>{
    const s2 = normStage(o.stage);
    if((STAGE_ORDER[s2]||0) > (STAGE_ORDER[stage]||0)) stage = s2;
    const sub2 = subFromOld(o.stage) || '';
    if((SUB_ORDER[sub2]||0) > (SUB_ORDER[sub]||0)) sub = sub2;
  });
  const seen = new Set(), entries = [], imgs = {sign:[], equip:[], site:[]};
  const seenImg = {sign:new Set(), equip:new Set(), site:new Set()};
  rows.forEach(r=>{
    (r.entries||[]).forEach(e=>{
      const sig = (e.date||'') + '|' + normText(e.text);
      if(seen.has(sig)) return;
      seen.add(sig); entries.push(e);
    });
    Object.keys(imgs).forEach(kind=>{
      ((r.imgs||{})[kind]||[]).forEach(x=>{
        if(!x || !x.f || seenImg[kind].has(x.f)) return;
        seenImg[kind].add(x.f); imgs[kind].push(x);
      });
    });
  });
  entries.sort((a,b)=>(a.date||'9999').localeCompare(b.date||'9999'));
  return Object.assign({}, p, {
    k: p._k,
    aliasKeys: rows.map(r=>r._k),
    aliasNos: [...new Set(rows.map(r=>r.no))],
    mergedCount: rows.length,
    stage, sub,
    date: rows.map(r=>r.date).filter(Boolean).sort()[0] || p.date,
    contact: mergeText(rows,'contact'),
    equip: mergeText(rows,'equip'),
    spare: mergeText(rows,'spare'),
    info: mergeText(rows,'info'),
    fault: mergeText(rows,'fault'),
    entries, imgs
  });
}

