

const RAW = [];

/* ===== 附属台账（源自同文件另外 3 张工作表，只读快照，不参与 store 编辑/同步） =====
   物流 = 3 组并排发货清单；设备进出 = 返修/借用/出货台账；库存台账 = 备用模组台账。
   日期已由 Excel 序列号统一转 YYYY-MM-DD；原表备注行保留在 deviceNotes。 */
const RAW_EXTRA = {"logistics":[],"devices":[],"inventory":[],"deviceNotes":[]};
const LS_KEY = 'pm_v149_ocr_github_test_data_v1';
/* 迭代编号：改版本只改这一行；资料库文件名、侧栏、备份面板都读它 */
const APP_VER = 'v149';
const APP_BUILD = '2026-12-25';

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
 return [...g.screens.map(s=>s.name+' · '+s.model+' × '+s.quantity+' 块'),...Object.entries(units).filter(([k])=>Object.hasOwn(g.parts,k)).map(([k,[label,unit]])=>label+' '+g.parts[k]+' '+unit)];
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
  if(!l5Obj(x)||typeof x.name!=='string'||!x.name.trim()||x.name.length>120||typeof x.model!=='string'||!x.model.trim()||x.model.length>160||typeof x.quantity!=='string'||!/^\d{1,4}$/.test(x.quantity)||!(+x.quantity>0)||typeof x.origin!=='string'||!x.origin.startsWith(g.stamp+':')||!/^\d+$/.test(x.origin.slice(17))||ids.has(x.origin))throw Error('同图屏幕明细异常');ids.add(x.origin)
 }
 for(const [k,v] of Object.entries(g.parts))if(!['rxCard','psu','mod','spareMod'].includes(k)||typeof v!=='string'||!/^\d{1,6}$/.test(v))throw Error('同图配件明细异常');
}
function rc412Validate(map){if(!l5Obj(map))throw Error('设备配置数据格式异常');for(const [id,v] of Object.entries(map)){if(!/^cfgv_[a-f0-9]{32}$/.test(id)||!l5Obj(v)||v.id!==id||!/^cfg_[a-f0-9]{32}$/.test(v.configId)||typeof v.projectKey!=='string'||!v.projectKey||!Number.isSafeInteger(v.ts)||v.ts<=0||typeof v.archived!=='boolean'||!Array.isArray(v.parents)||v.parents.length>64||new Set(v.parents).size!==v.parents.length||!l5Obj(v.data)||!rc412Equal(v.data,rc412Normalize(v.data)))throw Error('设备配置版本格式异常');if('imageGroup149' in v)rc149CheckImage(v.imageGroup149);for(const p of v.parents){const prev=map[p];if(!prev||p===id||prev.configId!==v.configId||prev.projectKey!==v.projectKey||prev.ts>=v.ts)throw Error('设备配置历史链异常');}}const owners=new Map();for(const v of Object.values(map)){if(owners.has(v.configId)&&owners.get(v.configId)!==v.projectKey)throw Error('设备配置跨项目冲突');owners.set(v.configId,v.projectKey);}return map;}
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
function rc412Summary(r){return rc412Groups(r).map(g=>{if(g.heads.length!==1)return '配置存在并行修改（待核对）';const v=g.heads[0];if(v.archived)return '';if(v.imageGroup149)return v.data.name+' · '+rc149ImageLines(v.imageGroup149).join('；');const c=rc412Calc(v.data);return v.data.name+' · '+(c?c.width+'×'+c.height+' mm / '+c.px+'×'+c.py+' px':v.data.model||'其他设备');}).filter(Boolean);}
function rc412Id(prefix){return prefix+Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');}
function rc412Append(r,input,prior,archived=false,editedGroup149=null){if(liteByRef(r.k)!==r)throw Error('项目关联不唯一');const old=store.rc412Configs||{},gr=prior?.imageGroup149&&(editedGroup149||prior.imageGroup149),data=rc412Normalize(gr?{...input,type:"其他",model:"同图设备配置",quantity:"",note:rc149ImageNote(gr)}:input);const parents=prior?[prior.id]:[];if(prior){const g=rc412Groups(r,old).find(x=>x.versions.some(v=>v.id===prior.id));if(!g||g.heads.length!==1||g.heads[0].id!==prior.id)throw Error('配置已变更或存在冲突，请重新核对');}const id=rc412Id('cfgv_'),v={id,configId:prior?.configId||rc412Id('cfg_'),projectKey:prior?.projectKey||r.k,ts:Math.max(Date.now(),(prior?.ts||0)+1),archived,parents,data,...(prior?.imageGroup149?{imageGroup149:editedGroup149||prior.imageGroup149,screen137:true,origin137:prior.origin137||prior.imageGroup149.stamp+':group'}:{})};const next={...old,[id]:v};rc412Validate(next);store.rc412Configs=next;if(!saveStore()){store.rc412Configs=old;throw Error('设备配置未能保存；请保留原记录并核对存储');}return v;}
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
function rc412Render(r){const host=document.getElementById('rc412Content');if(!host)return;const groups=rc412Groups(r),index25=groups.length?links25(rc414ConfigRefsFor(r).items):new Map();const isEmpty=!groups.length&&!(rc412Draft&&rc412Draft.key===r.k);const sec=document.getElementById('rc412Equip');if(sec){sec.classList.toggle('isEmpty149',isEmpty);const top=sec.querySelector('.rc412Top149');if(top)top.classList.toggle('isEmpty149',isEmpty);}const fmt149=d=>{if(d.name==='配件清单'||d.model==='接收卡/电源/模组'){const p=(d.model&&d.model!=='接收卡/电源/模组'?d.model:(d.note||'')).trim();return p||'配件清单';}const base=(d.model||'其他设备')+(d.quantity?' · 数量 '+d.quantity:'');const extra=String(d.note||'').replace(/^整屏尺寸，数量按屏计[；;，,\s]*/,'').trim();return /(?:接收卡|电源|模组|备用模组)/.test(extra)?base+' · '+extra:base;};host.innerHTML=(isEmpty?'<span class="rc412EmptyBadge149">暂未录入</span>':'')+groups.map(g=>{const v=g.heads[0],c=g.heads.length===1?rc412Calc(v.data):null;return '<div class="rc412Card" data-key25="'+esc(g.versions[0].configId)+'"><b>'+esc(g.heads.length===1?v.data.name:'配置冲突 · 请核对历史版本')+'</b><div class="ghint">'+esc(g.heads.length!==1?'保留全部分支，不自动选取':v.archived?'已归档':c?c.width+' × '+c.height+' mm · '+c.px+' × '+c.py+' px · '+c.cabinets+' 箱 · '+c.area+' m²':v.imageGroup149?rc149ImageLines(v.imageGroup149).join('；'):fmt149(v.data))+'</div>'+(c?.pitchMismatch?'<div class="ghint">注意：标称间距与箱体像素尺寸不一致，请核对规格。</div>':'')+(g.heads.length===1?'<button type="button" class="btn sm" data-rc412edit="'+esc(v.id)+'">编辑配置</button> <button type="button" class="btn sm ghost" data-rc412archive="'+esc(v.id)+'">'+(v.archived?'恢复配置':'归档配置')+'</button>':'')+card25(index25.get(g.versions[0].configId))+'<details><summary>历史版本（'+g.versions.length+'）</summary>'+g.versions.map(x=>'<div class="rc412History">'+esc(new Date(x.ts).toLocaleString()+' · '+(x.archived?'归档 · ':'')+x.data.name+' · '+JSON.stringify(x.data))+'</div>').join('')+'</details></div>';}).join('')+'<button type="button" class="btn sm" id="rc412Add">＋ 新增设备配置</button><div id="rc412Editor"></div>';host.querySelectorAll('[data-doc25]').forEach(b=>{b.dataset.config25=b.closest('[data-key25]').dataset.key25;b.onclick=()=>go25.call(b,r,b.dataset.doc25);});host.querySelector('#rc412Add').onclick=()=>rc412Edit(r,null);host.querySelectorAll('[data-rc412edit]').forEach(b=>b.onclick=()=>rc412Edit(r,store.rc412Configs[b.dataset.rc412edit]));host.querySelectorAll('[data-rc412archive]').forEach(b=>b.onclick=async()=>{if(rc45FormActive()||lgEdit||syncBusy||davBusy||lite05ImportBusy||lite06ExportBusy)return toast('请先结束当前操作');const v=store.rc412Configs[b.dataset.rc412archive];if(!await uiConfirm(v.archived?'恢复此配置？':'归档此配置？历史仍保留。',{title:'设备配置',okText:'确认'}))return;if(curKey!==r.k||rc45FormActive()||syncBusy||davBusy||lite05ImportBusy||lite06ExportBusy)return;try{rc412Append(r,v.data,v,!v.archived);rc412Render(r);}catch(e){toast(e.message);}});if(rc412Draft?.key===r.k)rc412Editor(r);}
function rc412Edit(r,prior){if(rc45FormActive()||lgEdit||syncBusy||davBusy||lite05ImportBusy||lite06ExportBusy)return toast('请先结束当前编辑或同步');rc412Draft={key:r.k,prior:prior?.id||null,data:prior?{...prior.data}:{name:'',type:'LED'},group149:prior?.imageGroup149?l5Clone(prior.imageGroup149):null};rc412Render(r);}
function rc149EditGroup(host,g){
 const box=document.createElement('fieldset');box.className='form';box.innerHTML='<legend>同图设备明细 · '+esc(g.file)+'</legend>';
 const field=(parent,label,value,set,numeric=false)=>{
  const tag=document.createElement('label'),inp=document.createElement('input');tag.className='fld';
  tag.textContent=label;inp.value=value||'';inp.setAttribute('aria-label',label);
  if(numeric)inp.inputMode='numeric';inp.oninput=()=>set(inp.value.trim());
  tag.appendChild(inp);parent.appendChild(tag)
 };
 g.screens.forEach((s,i)=>{const row=document.createElement('div');row.className='grid2';
  field(row,'屏幕 '+(i+1)+' 名称',s.name,t=>s.name=t);field(row,'规格',s.model,t=>s.model=t);field(row,'数量（块）',s.quantity,t=>s.quantity=t,true);box.appendChild(row)
 });
 const parts=document.createElement('div');parts.className='grid2';
 for(const [k,l] of Object.entries({rxCard:'接收卡（张）',psu:'电源（个）',mod:'模组（张）',spareMod:'备用模组（张）'}))field(parts,l,g.parts[k],t=>{if(t==='')delete g.parts[k];else g.parts[k]=t},true);
 box.appendChild(parts);host.querySelector('#rc412Preview').before(box);
}
function rc412Editor(r){const host=document.getElementById('rc412Editor'),draft=rc412Draft;if(!host||!draft||draft.key!==r.k)return;const fields=[['name','设备名称'],['model','品牌 / 型号'],['pitch','像素间距 mm'],['width','箱体宽 mm'],['height','箱体高 mm'],['px','箱体横向像素'],['py','箱体纵向像素'],['cols','横向箱体数'],['rows','纵向箱体数'],['quantity','其他设备数量'],['note','备注']];host.innerHTML='<div class="form rc412Form"><div class="grid2"><label class="fld"><span>设备类型</span><select data-rc412field="type"><option value="LED">LED 显示屏</option><option value="其他">其他设备</option></select></label>'+fields.map(([k,l])=>'<label class="fld '+(k==='note'?'span2':'')+'" data-rc412wrap="'+k+'"><span>'+l+'</span><input data-rc412field="'+k+'" maxlength="'+(k==='note'?2000:160)+'"></label>').join('')+'</div><div class="ghint" id="rc412Preview"></div><div class="rowBtns"><button type="button" class="btn primary sm" id="rc412Save">保存配置</button><button type="button" class="btn sm" id="rc412Cancel">取消</button></div></div>';const refresh=()=>{const led=draft.data.type==='LED';host.querySelectorAll('[data-rc412wrap]').forEach(w=>{const k=w.dataset.rc412wrap;w.hidden=draft.group149?k!=='name':led?k==='quantity':['pitch','width','height','px','py','cols','rows'].includes(k);});const preview=host.querySelector('#rc412Preview');try{const v=rc412Normalize(draft.data),c=rc412Calc(v);preview.textContent=c?'自动计算：'+c.width+'×'+c.height+' mm · '+c.px+'×'+c.py+' px · '+c.cabinets+' 箱 · '+c.area+' m²'+(c.pitchMismatch?' · 间距需核对':''):'设备参数已就绪';}catch(e){preview.textContent=e.message;}};host.querySelectorAll('[data-rc412field]').forEach(el=>{el.value=draft.data[el.dataset.rc412field]||'';el.oninput=()=>{draft.data[el.dataset.rc412field]=el.value;refresh();};el.onchange=el.oninput;});refresh();if(draft.group149){rc149EditGroup(host,draft.group149);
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
 catch(e){lsOK=false;lsStale=true;lite05Unsaved=true;setSaveState(false,'未保存 · 请先备份');markStorageBanner(e);toast('未能保存：'+e.message+'，请先导出当前会话');return false;}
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
    const rq = indexedDB.open('pm_v149_ocr_github_test_media_v1', 1);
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
  if(ui.warnOnly) bits.push('停滞 >45 天');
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
function history136(sign,fix){
 let box=document.getElementById('hist136');
 if(!box){
  box=document.createElement('div');box.id='hist136';
  document.querySelector('.toolbar').after(box);
  box.innerHTML='<button type="button" class="btn" id="signed136"></button><button type="button" class="btn" id="fixed136"></button>';
  const more=document.createElement('button');more.type='button';more.className='btn';more.id='desk136';
  document.getElementById('btnSign').before(more);
  more.onclick=()=>{box.classList.toggle('shown');update()};
  function update(){const on=box.classList.contains('shown');more.textContent=on?'收起 −':'更多 ＋';more.setAttribute('aria-expanded',String(on))}
  update();
  box.children[0].onclick=()=>choose136('signed');
  box.children[1].onclick=()=>choose136('history');
 }
 box.children[0].textContent='有验收单 '+sign;
 box.children[1].textContent='维修过 '+fix;
 box.children[0].setAttribute('aria-pressed',String(!!ui.signOnly));
 box.children[1].setAttribute('aria-pressed',String(!!ui.repairOnly));
}

function renderKPI(){
  const by = s => DATA.filter(r=>r.stage===s).length;
  const subN = v => DATA.filter(r=>r.stage==='跟进施工' && r.sub===v).length;
  const warn = DATA.filter(r=>!isClosed(r) && r.silent!==null && r.silent>45).length;
  const week = DATA.reduce((a,r)=>a+(store.logs[r.k]||[]).filter(e=>e.date && daysBetween(e.date,todayStr())<=7 && daysBetween(e.date,todayStr())>=0).length,0);
  const signN = DATA.filter(r=>imgList(r,'sign').length).length;
  const fixN2 = DATA.filter(r=>r.repairTag).length;
  /* 只放「异常类」指标：阶段的数量交给下面的阶段筛选条，避免同一个数字在一屏里出现两次 */
  const items = [
    {id:'warn', lab:'停滞预警', val:warn, sub:'>45 天无更新', c:'#b3261e'},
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
  document.getElementById('fixN').textContent = fixN;history136(signN,fixN2);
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
    if(ui.warnOnly && !(!isClosed(r) && r.silent!==null && r.silent>45)) return false;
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
function isStall(r){ return r.stage!=='已完成' && r.silent!==null && r.silent>=RISK.stall; }
function isSleep(r){ return r.stage!=='已完成' && r.silent!==null && r.silent>RISK.sleep; }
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
    {k:'m-unfinished', cls:'',     lab:'未完成',   val:unf,     sub:total + ' 总计 · ' + done + ' 已完成'},
    {k:'m-stall',      cls:'a',    lab:'停滞',     val:stall,   sub:'占未完成 ' + (unf? Math.round(stall/unf*100) : 0) + '%'},
    {k:'m-fixover',    cls:'r',    lab:'维修超时', val:fixOver, sub:'维修中 ' + fixN + ' · 最长 ' + maxFix + ' 天'},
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
      sub:'全部待验收 · 超线＝停滞超 45 天'},
    {k:'a-start', v:'v-dark',  name:'定进场', val:startN, cross:crossOf('跟进施工'),
      sub:'全部跟进施工 · 超线＝停滞超 45 天'},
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
 const docs=x.active.map(d=>{const s=rc420State(d);return {d,date:s.follow,status:s.label,wait:!s.conflict&&wait27(d.nextAction),ship:d.kind==='出货',repair:s.repair}});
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
function mergeRepairEvents149(localRaw, remoteRaw){
  const a = parseRepairEvents149(localRaw), b = parseRepairEvents149(remoteRaw);
  const seen = new Map();
  for(const ev of [...a, ...b]){
    const id = String(ev.eventId || '').trim();
    if(!id) continue;
    if(!seen.has(id)) seen.set(id, ev);
  }
  const merged = [...seen.values()].sort((x, y) => String(x.occurredAt || '').localeCompare(String(y.occurredAt || '')) || String(x.eventId).localeCompare(String(y.eventId)));
  return merged.length ? JSON.stringify(merged) : '';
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

    // 1. 按 eventId 幂等去重
    const dedupMap = new Map();
    for(const ev of rawEvents){
      const eid = String(ev.eventId || '').trim();
      if(!eid || dedupMap.has(eid)) continue;
      dedupMap.set(eid, ev);
    }
    const events = [...dedupMap.values()];

    // 2. 收集有效冲销（reversal）目标
    const reversedIds = new Set();
    for(const ev of events){
      if(ev.type === 'reversal' && ev.reversesId) reversedIds.add(String(ev.reversesId));
    }

    const baseLines = parseRepairLines149(d);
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
    if(isRet && !direction) anomalies.push('物流方向未明确（客户送修 / 送供应商），请核对');
    if(lack.contradiction) anomalies.push('备注同时含否定与缺件描述，请人工核对');

    // 3. 归集事件到对应设备行
    for(const ev of events){
      const isRev = reversedIds.has(String(ev.eventId));
      if(ev.type === 'reversal') continue;
      const targetLine = lineMap.get(String(ev.lineId || '')) || (lines.length === 1 ? lines[0] : null);
      if(!targetLine){
        if(!isRev) anomalies.push('事件 ' + ev.eventId + ' 未匹配到设备行');
        continue;
      }
      targetLine.events.push(Object.assign({}, ev, { reversed: isRev }));
      if(isRev) continue;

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

    let status = 'open';
    if(d._done){
      status = (anomalies.length || hasRemaining || hasDefective || lack.hasLack) ? 'review' : 'closed';
    }else if(anomalies.length){
      status = 'review';
    }else if(isRet && allZero && !hasDefective && !lack.hasLack){
      status = 'pending_close';
    }else if(hasRemaining || hasDefective || lack.hasLack){
      status = 'open';
    }else{
      status = 'closed';
    }

    // 5. 生成逐行可读摘要（不同单位绝不相加）
    const parts = lines.map(l => {
      const u = l.unit || '';
      if(l.expectedQty === null) return l.name + ' 数量待核对';
      const doneN = +(l.qualifiedQty + l.waivedQty).toFixed(4);
      const segs = [];
      if(lines.length > 1) segs.push(l.name);
      segs.push('已回 ' + doneN + '/' + l.expectedQty + u);
      if(l.remainingQty > 0) segs.push('尚缺 ' + l.remainingQty + u);
      else if(l.remainingQty < 0) segs.push('超额 ' + Math.abs(l.remainingQty) + u);
      if(l.inTransitQty > 0) segs.push('在途 ' + l.inTransitQty + u);
      if(l.pendingCheckQty > 0) segs.push('待检 ' + l.pendingCheckQty + u);
      if(l.defectiveQty > 0) segs.push('异常 ' + l.defectiveQty + u);
      return segs.join(' · ');
    });
    if(lack.hasLack && !isRet) parts.push('备注含缺件/待补发');
    const summaryText = parts.join('；');
    const days = d.date && nowDay && typeof daysBetween === 'function' ? Math.max(0, daysBetween(d.date, nowDay)) : null;

    const rec = {
      id: String(d.id),
      d,
      isRet,
      hasLack: lack.hasLack,
      direction,
      directionLabel,
      status,
      lines,
      events,
      reversedIds,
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
 const filters='<div class="liteWbFilters" aria-label="项目跟进筛选">'+scopes27.map(([k,label])=>'<button type="button" class="liteWbFilter'+(liteWbScope===k?' on':'')+'" data-wb="lite-scope-'+k+'" aria-pressed="'+String(liteWbScope===k)+'">'+label+' <b>'+counts[k]+'</b></button>').join('')+'</div>';
 const unlinkedHTML=unlinked.length?'<div class="wbCard liteWbUnlinked"><div class="wbCardH"><h3>独立设备跟进</h3><span class="wbSub">'+unlinked.length+' 条到期 · 未确认项目关联</span></div><div class="wbTodo">'+unlinked.map(d=>'<button class="wbTd" data-lite-device="'+esc(d.id)+'"><span class="wbTdN">'+esc(d.proj||d.model||d.kind)+'</span><span class="wbTdS">'+esc((liteLink(d).state==='candidate'?'待确认关联 · ':'')+(d.nextAction||liteLatestText(d)||'跟进'))+'</span><span class="wbTdD '+(d.nextDate<today?'over':'today')+'">'+esc(d.nextDate)+'</span></button>').join('')+'</div></div>':'';
 const rpBal=typeof computeRepairBalances149==='function'?computeRepairBalances149(devRows,today):{openItems:[],openCount:0,anomalyCount:0};
 const repairBalHTML=rpBal.openCount?'<div class="wbCard rp149WbCard" id="wbRepair149"><div class="wbCardH"><h3>返修未清余额</h3><span class="wbSub">'+rpBal.openCount+' 笔未清'+(rpBal.anomalyCount?' · '+rpBal.anomalyCount+' 笔待核对':'')+'</span></div><div class="wbTodo">'+rpBal.openItems.slice(0,6).map(x=>'<button type="button" class="wbTd" data-lite-device="'+esc(x.id)+'"><span class="wbTdN">'+esc(x.d.proj||x.d.party||'返修单')+'</span><span class="wbTdS">'+esc(x.summaryText)+'</span><span class="wbTdD '+(x.anomalies.length?'over':'today')+'">'+esc(x.status==='pending_close'?'待结案':x.anomalies.length?'待核对':(x.days!==null?x.days+'天':'未清'))+'</span></button>').join('')+'</div></div>':'';
 return '<div class="wbOverview">'+wbMetricHTML()+wbStagesHTML()+'</div>'+wbGapHTML()+'<div class="wbGrid liteWbGrid"><div class="wbCard liteWbMain" id="wbTodoBox"><div class="wbCardH"><h3>项目计划与台账</h3><span class="wbSub">'+esc(today)+' · '+open.length+' / '+counts.all+' 个项目</span></div>'+filters+'<div class="hint27">'+(liteWbScope==='waiting'?'仅匹配最新手动进展及有效台账下一步中的明确待回复文字，请核对原文。':'按项目计数，可跨组。排期取计划进场、计划完成及台账跟进日。')+'</div><div class="liteWbRows">'+(rows||'<div class="wbEmpty">当前筛选无项目</div>')+'</div>'+(open.length>6?'<button class="wbMore" data-wb="lite-project-toggle" aria-expanded="'+String(liteWbAllProjects)+'">'+(liteWbAllProjects?'收起项目 ▴':'展开全部 '+open.length+' 个项目 ▾')+'</button>':'')+'</div><div class="liteWbSide"><div class="wbCard" id="wbActs">'+wbActsHTML()+'</div>'+repairBalHTML+unlinkedHTML+'<div class="wbCard" id="wbFeed"><div class="wbCardH"><h3>最近动态</h3><span class="wbSub">全项目最新 8 条进展</span></div><div class="wbFeed">'+wbFeedHTML()+'</div></div></div><div class="wbCard" id="wbRisk">'+wbRiskHTML()+'</div></div>';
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
          r, cls: r.silent > 45 ? 'over' : (r.silent > 14 ? 'soon' : ''),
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
      if(k.startsWith('lite-scope-')){const next=k.slice(11);if(scopes27.some(([key])=>key===next)){const y=window.scrollY;liteWbScope=next;liteWbAllProjects=false;const w=document.getElementById('workbench');w.innerHTML=wbWorkbenchHTML();wbBind(w);window.scrollTo(0,y);w.querySelector('[data-wb="'+k+'"]')?.focus({preventScroll:true});}return;}
      if(k === 'lite-project-toggle'){const y=window.scrollY;liteWbAllProjects=!liteWbAllProjects;const w=document.getElementById('workbench');w.innerHTML=wbWorkbenchHTML();wbBind(w);if(!liteWbAllProjects){document.getElementById('wbTodoBox').scrollIntoView({block:'nearest'});}else window.scrollTo(0,y);return;}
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
function liteByRef(ref){if(!ref)return null;const found=DATA.filter(r=>r.k===ref||(r.aliasKeys||[]).includes(ref));return found.length===1?found[0]:null;}
function liteProjectMatches(name){const n=String(name||'').trim().replace(/\s+/g,' ').toLowerCase();return n?DATA.filter(r=>String(r.proj||'').trim().replace(/\s+/g,' ').toLowerCase()===n):[];}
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
function liteProjectLedgerHTML(r){const rows=liteProjectRows(r);return '<section class="sec liteProjectLedger">'+(entries130(r).length?actions130(r):'')+'<h4><span class="hT">设备往来台账</span><i class="hRule"></i><span class="secN">'+rows.length+' 笔</span></h4>'+rc419Install(r)+'<div class="r20hint">'+esc(rc420Hint(r,rows))+'</div><div class="liteProjectActions"><button class="btn sm primary" data-lite-addkind="出货">＋ 记录出货</button><button class="btn sm ghost" data-lite-addkind="进货">＋ 记录进货</button><button class="btn sm ghost" data-lite-addkind="维修">＋ 记录维修</button><button class="btn sm ghost" id="liteProjectAll">查看全部</button></div>'+rows.slice(0,3).map(d=>'<button class="liteProjectRow" data-lite-case="'+esc(d.id)+'"><span><b>'+esc([d.kind,d.model,d.qty].filter(Boolean).join(' · '))+'</b><small>'+esc([d.date,d.waybill,d.party].filter(Boolean).join(' · '))+'</small></span><span class="liteRowState">'+esc(rc420State(d).label||"查看")+' ›</span></button>').join('')+rc414TraceHTML(r)+'</section>';}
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
  if(!q) return true;
  for(const k in o){
    if(String(o[k] == null ? '' : o[k]).toLowerCase().indexOf(q) >= 0) return true;
  }
  return false;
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
function lgToggleDone(tab,id){if(tab==='devices')return toast('设备往来不设完结状态');const before=l5Clone(store.ledger);const b=lgBucket(tab,true),k=String(id),on=!b.done[k];b.doneEvents=b.doneEvents||{};const ts=Math.max(Date.now(),Number(b.doneEvents[k]?.ts||0)+1,Number(b.done[k]||0)+1);b.doneEvents[k]={on,ts};if(on)b.done[k]=ts;else delete b.done[k];if(!saveStore()){store.ledger=before;lgRenderBody();toast('完结状态未保存');return;}if(on)burst113();lgRenderBody();toast(on?'已标记完结':'已取消完结');}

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
 if(!/^\d{4}-\d{2}-\d{2}$/.test(s||''))return false;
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
  const cur = rows.find(x => String(x.id) === String(id));
  if(!cur) return false;
  const b = lgBucket('devices', true);
  const before = JSON.parse(JSON.stringify(b));
  const curEvents = typeof parseRepairEvents149 === 'function' ? parseRepairEvents149(cur.rp149Events) : [];
  const nextEvents = mutator(curEvents.slice(), cur);
  if(!nextEvents) return false;
  const serialized = JSON.stringify(nextEvents);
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
  const nonRevEvents = bal.events.filter(e => e.type !== 'reversal').slice().reverse();
  const lineNameById = new Map(bal.lines.map(l => [l.lineId, l.name]));
  const tlHTML = nonRevEvents.length
    ? '<details class="rp149Timeline"' + (bal.status !== 'closed' ? ' open' : '') + '><summary>回件批次（' + nonRevEvents.length + ' 笔）</summary><ol class="rp149EvList">' +
        nonRevEvents.map(ev => {
          const isRev = bal.reversedIds.has(String(ev.eventId));
          const ln = lineNameById.get(String(ev.lineId || '')) || (bal.lines[0]?.name || '设备');
          const wb = ev.waybill ? ('<span class="rp149EvWb">单号 ' + esc(ev.waybill) + '<button type="button" class="copyBill146" data-copy146="' + esc(ev.waybill) + '">复制</button></span>') : '';
          return '<li class="rp149Ev' + (isRev ? ' reversed' : '') + '">' +
            '<span class="rp149EvTag ' + esc(ev.type) + '">' + esc(rp149EventLabel(ev.type)) + '</span>' +
            '<span class="rp149EvMain"><b>' + esc(ln) + ' × ' + esc(String(ev.qty ?? '')) + esc(ev.unit || '') + '</b>' +
              (ev.occurredAt ? ' <time>' + esc(ev.occurredAt) + '</time>' : '') + wb +
              (ev.note ? ' <em>' + esc(ev.note) + '</em>' : '') +
            '</span>' +
            (isRev
              ? '<span class="rp149EvRevTag">已撤销</span>'
              : '<button type="button" class="btn sm ghost rp149UndoBtn" data-rp149-undo="' + id + '|' + esc(ev.eventId) + '">撤销</button>') +
          '</li>';
        }).join('') +
      '</ol></details>'
    : '';
  const anomHTML = bal.anomalies.length
    ? '<div class="rp149Anoms">' + bal.anomalies.map(a => '<span class="rp149Anom">⚠ ' + esc(a) + '</span>').join('') + '</div>'
    : '';
  const closeBtn = bal.status === 'pending_close'
    ? '<button type="button" class="btn sm primary" data-rp149-confirm-close="' + id + '">确认结案</button>'
    : (bal.status === 'closed' ? '<button type="button" class="btn sm ghost" data-rp149-confirm-close="' + id + '">重新打开</button>' : '');
  return '<div class="rp149Box ' + stCls + '" data-rp149-box="' + id + '">' +
    '<div class="rp149Bar">' +
      '<div class="rp149Info">' +
        '<span class="rp149St ' + stCls + '">' + esc(stLabel) + '</span>' +
        '<span class="rp149Dir">' + esc(bal.directionLabel) + '</span>' +
        '<span class="rp149Sum">' + esc(bal.summaryText) + '</span>' +
      '</div>' +
      '<div class="rp149Acts">' +
        '<button type="button" class="btn sm" data-rp149-open="' + id + '">＋ 记回件</button>' +
        closeBtn +
      '</div>' +
    '</div>' +
    anomHTML +
    (rp149OpenReturnId === String(d.id) ? rp149ReturnFormHTML(d, bal) : '') +
    tlHTML +
  '</div>';
}
function rc414Protect(local,incoming){const a=local.ledger?.devices||{},b=incoming.ledger?.devices||{};for(const v of a.add||[]){if(v.rc412Movement!=='1'&&!v.rc412Items)continue;const q=(b.add||[]).find(x=>x.id===v.id);if(!q&&!b.del?.[v.id]||q&&((v.rc412Movement==='1'&&q.rc412Movement!=='1')||(v.rc412Items&&!q.rc412Items)))throw Error('云端缺少设备往来记录或明细，请改用合并');}for(const [id,v] of Object.entries(a.patch||{})){if(v.rc412Items&&!b.patch?.[id]?.rc412Items&&!b.del?.[id])throw Error('云端缺少设备往来明细，请改用合并');}}
function rc414Items(d){if(d.rc412Items){try{const a=JSON.parse(d.rc412Items);if(Array.isArray(a)&&a.length&&a.every(x=>x&&typeof x.name==='string'&&typeof x.qty==='string'))return a;}catch(e){}}return [{name:String(d.model||''),qty:String(d.qty||'')}];}
function rc414RefLineHTML(ref){if(!ref)return '';const label=ref.snapshot?.name||'设备配置',date=Number(ref.ts)>0?new Date(ref.ts).toLocaleDateString():'';return '<div class="rc414RefLine"><small>引用配置 · '+esc(label)+(date?' · 版本 '+esc(date):'')+'</small><button type="button" class="btn sm ghost" data-rc414-unlink>解除引用</button></div>';}
function rc414SetRef(row,ref){row.dataset.rc412Ref=ref?JSON.stringify(ref):'';row.querySelector('.rc414RefLine')?.remove();if(ref)row.insertAdjacentHTML('beforeend',rc414RefLineHTML(ref));}
function rc414ItemHTML(i){const ref=i.rc412Ref?JSON.stringify(i.rc412Ref):'';return '<div class="rc414EditItem" data-rc412-ref="'+esc(ref)+'"><textarea rows="1" data-rc414-name aria-label="设备名称 / 型号" placeholder="设备名称 / 型号">'+esc(i.name)+'</textarea><textarea rows="1" data-rc414-qty aria-label="数量及单位" placeholder="数量 / 单位">'+esc(i.qty)+'</textarea><button type="button" class="btn sm ghost" data-rc414-remove aria-label="移除设备">×</button>'+rc414RefLineHTML(i.rc412Ref)+'</div>';}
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
          '<div class="rc418DeviceBox"><label class="lgFld"><span>设备明细（型号与数量）</span></label><div id="rc414Rows">'+rc414Items(d).map(rc414ItemHTML).join('')+'</div><div class="rc418DeviceActions"><button type="button" class="btn sm" data-rc414-add>＋ 增加设备</button><div id="rc414ConfigPicker"></div></div></div>' +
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
function rc414Read(box,prior,isNew){const out={};for(const k of ['date','kind','proj','party','rc412Carrier','waybill','returnWaybill','note','addr']){const el=box.querySelector('[data-f="'+k+'"]');if(el)out[k]=String(el.value).trim();}const rows=Array.from(box.querySelectorAll('.rc414EditItem')).map(r=>{const item={name:r.querySelector('[data-rc414-name]').value.trim(),qty:r.querySelector('[data-rc414-qty]').value.trim()};const raw=String(r.dataset?.rc412Ref||'');if(raw){try{item.rc412Ref=JSON.parse(raw);}catch(e){throw Error('设备配置引用格式异常，请重新选择');}}return item;});const old=rc414Items(prior);const norm=a=>a.map(i=>({name:String(i.name||'').trim(),qty:String(i.qty||'').trim(),...(i.rc412Ref?{rc412Ref:i.rc412Ref}:{})}));const same=JSON.stringify(norm(rows))===JSON.stringify(norm(old));if(!isNew&&same){out.model=prior.model||'';out.qty=prior.qty||'';if(prior.rc412Items)out.rc412Items=prior.rc412Items;}else{out.rc412Items=JSON.stringify(rows);out.model=rows.map(i=>i.name).filter(Boolean).join('；');out.qty=rows.map(i=>i.qty).join('；');}if(isNew)out.rc412Movement='1';const sel=box.querySelector('#liteProjectSelect');if(sel){out.projectKey=sel.value==='__none'?'':sel.value;out.projectUnlinked=sel.value==='__none'?'1':'';}rc420Read(box,out,prior);return out;}
function rc414Check(v,isNew){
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
 const parts=[];
 for(const g of rc412Groups(r)){
  if(g.heads.length!==1){parts.push('<div>配置存在并行版本，请先核对</div>');continue}
  const v=g.heads[0];if(v.archived)continue;
  const d=v.data,c=rc412Calc(d);
  const details=v.imageGroup149?rc149ImageLines(v.imageGroup149):c?[d.cols+' × '+d.rows+' 箱',c.width+' × '+c.height+' mm',c.px+' × '+c.py+' px',c.pitchMismatch?'点间距待核对':'']:[d.quantity?'配置数量 '+d.quantity:''];
  parts.push('<div><b>'+esc([d.name,d.model].filter(Boolean).join(' · '))+'</b> '+esc(details.filter(Boolean).join(' · '))+'</div>');
 }
 return parts.length?'<details class="r19install"><summary>安装核对 · 当前配置 '+parts.length+' 组</summary>'+parts.join('')+'<small>仅供现场核对，实际安装和验收请按进展记录。</small></details>':'';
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
  const link=liteLink(d),id=esc(d.id),hint=link.state==='candidate'?'待确认关联':link.state==='ambiguous'?'重名待核对':link.state==='missing'?'关联不可见':'';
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
  const hintTxt=[rc420State(d).label,rc420State(d).follow?'跟进 '+d.nextDate:''].filter(Boolean).join(' · ');
  const logiHTML=fact('rc412Carrier','快递',d.rc412Carrier,false)+fact('waybill','单号',d.waybill,true)+fact('returnWaybill','寄回',d.returnWaybill,true);
  const partyHTML=fact('party','往来',d.party,false)+fact('addr','地址',d.addr,false);
  const noteHTML=String(d.note||'').trim()?fact('note','备注',d.note,false):'';
  const metaSections=(partyHTML?'<section class="rc415Section rc415Meta146">'+partyHTML+'</section>':'')+(logiHTML?'<section class="rc415Section rc415Meta146">'+logiHTML+'</section>':'');
  const actionsMenu='<div class="rc415RowActs150"><button type="button" class="btn sm rc415EditBtn" data-lgedit="'+id+'" aria-label="编辑记录">编辑</button><details class="rc415More150"><summary class="btn sm rc415MoreBtn150" title="更多操作" aria-label="更多操作">⋯</summary><footer class="rc415Actions">'+(link.state==='linked'?'<button type="button" class="btn sm ghost" data-lgopen="'+esc(link.project.idx)+'">关联项目 ↗</button>':'<button type="button" class="btn sm ghost" data-lgedit="'+id+'" data-rc415-focus="association">关联项目</button>')+'<button type="button" class="btn sm" data-rc414-repeat="'+id+'">再记一笔</button><button type="button" class="btn sm ghost" data-lgpin="'+id+'">'+(d._pin?'取消置顶':'置顶')+'</button><button type="button" class="btn sm ghost rc415Delete" data-lgdelete="'+id+'">删除</button></footer></details></div>';
  return '<article class="rc412Ticket rc414Ticket rc415Ticket lgCompact146 expanded'+(expanded?' target26':'')+'" data-rc414-id="'+id+'" data-rc415-kind="'+esc(d.kind)+'">'+
    '<div class="rc415Header"><div class="rc415Date">'+click('date','日期',d.date||'日期未填')+'</div><button type="button" class="rc415Type" data-lgedit="'+id+'" data-rc415-focus="kind">'+lgTag(d.kind)+'</button><div class="rc415Project">'+click('proj','项目',rc412TicketName(d))+(hint?'<small>'+esc(hint)+'</small>':'')+(d._pin?'<span class="pinTag">置顶</span>':'')+'</div>'+(hintTxt?'<span class="r20hint r20Inline146">'+esc(hintTxt)+'</span>':'')+'</div>'+
    '<div class="rc415Grid'+(metaSections?'':' singleCol146')+'"><div class="rc415BodyFacts150"><section class="rc415Section rc415Items146"><span class="rc415DevLab150">设备：</span><div class="rc414Items">'+items.map((i,n)=>'<div class="rc414Item"><button type="button" class="rc415Device" data-lgedit="'+id+'" data-rc415-focus="name:'+n+'">'+esc(i.name||'设备未填写')+(i.rc412Ref?'<small class="rc415RefBadge"> · 引用配置</small>':'')+'</button><span class="rc415Mul150">×</span><button type="button" class="rc415Qty" data-lgedit="'+id+'" data-rc415-focus="qty:'+n+'"><b>'+esc(i.qty||'—')+'</b></button>'+rc414TicketItemTraceHTML(d,i,n,trace)+'</div>').join('')+'</div></section>'+metaSections+'</div>'+actionsMenu+'</div>'+
    (noteHTML?'<div class="rc415Bottom rc415NoteRow150">'+noteHTML+'</div>':'')+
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
    head = '<tr><th class="thDt' + (dtOn ? ' on' : '') + '">' +
        '<button class="thSort" data-dtopen="1" title="按日期排序 / 筛选">日期' +
        '<i class="thCaret">' + (lgDateSort === 'desc' ? '↓' : lgDateSort === 'asc' ? '↑' : '▾') + '</i></button></th>' +
      '<th colspan="4" class="rc412TicketHeadLabel">设备往来 · 全部核心信息直显</th></tr>';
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
        lgToggleDone('devices', b.dataset.rp149ConfirmClose);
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
function rc44SetTab(tab){if(rc45FormActive()&&tab!==rc43Tab){toast('请先保存或取消当前编辑');return;}if(tab==='contacts')tab='overview';if(!rc43Tabs.some(x=>x[0]===tab))tab='overview';rc43Tab=tab;const d=document.getElementById('drawer');if(d)d.dataset.rc44Tab=tab;document.querySelectorAll('#rc43Panel [data-rc43-tab]').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.rc43Tab===tab)));if(tab==='photos'||tab==='overview')autosizeIe();}
function rc43PanelHTML(r){return '<section class="rc43Panel" id="rc43Panel" aria-label="'+esc(r.proj)+' 项目详情"><div class="rc43Tabs" role="tablist" aria-label="项目详情">'+rc43Tabs.map(([k,label])=>'<button type="button" class="rc43Tab" role="tab" aria-selected="'+(rc43Tab===k)+'" data-rc43-tab="'+k+'">'+label+(k==='photos'?'（'+rc43Files(r).length+'）':'')+'</button>').join('')+'<button type="button" class="btn sm ghost rc43Full" data-rc44-close>收起 ∧</button></div>'+(rc45Temporary===r.k?'<div class="rc45Temp">临时定位：此项目不在当前筛选范围内，收起后恢复原列表。</div>':'')+'<div class="rc44Mount" id="rc44Mount"></div></section>';}
function rc44Attach(){const d=document.getElementById('drawer'),m=document.getElementById('rc44Mount');if(!d||!m)return false;m.appendChild(d);d.classList.add('rc44Embedded','on');rc44SetTab(rc43Tab);return true;}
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
  const warn = !isClosed(r) && r.silent!==null && r.silent>45;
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
      <span class="s">${badge135(r)}${r.pin?'<i class="pinTag">置顶</i>':''}${esc(r.city||'—')} · ${esc(r.ptype||'—')}${r.repairTag?` · <span class="signTag fix">维修过</span>`:''}${r.mergedCount>1?` · <span class="signTag" style="background:var(--amber-soft);color:var(--amber)">合并${r.mergedCount}条</span>`:''}${sN?` · <span class="signTag">验收单×${sN}</span>`:''}${r.isNew?' · <i class="tagNew">新建</i>':''}${r.newCount?` · <i class="tagLocal">本地+${r.newCount}</i>`:''}</span></div>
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
  const warn = !isClosed(r) && r.silent!==null && r.silent>45;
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
    const isPerson = PERSON_HINT.test(line) || /1[3-9]\d{8,9}/.test(line) || /^[\u4e00-\u9fa5]{2,4}$/.test(line);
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
    if(IS_TOUCH||el.matches('#dBody [data-dz=equip]')) pickImages(files=>{ if(files.length) onFiles(files, el); });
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
      <figure class="gi" data-preview="${gallery103.push(x.src)-1}" data-cap="${esc(label)} ${i+1}${x.cap?' · '+esc(x.cap):''}"
        data-deldyn="${x.del!==null? x.del : ''}" data-delfile="${x.file? esc(x.file) : ''}">
        <img loading="lazy" decoding="async" alt="${esc(label)}${i+1}">
        <button class="del" title="${x.raw?'从终端移除这张图':'删除这张图'}">×</button>
        <figcaption>${label==='设备清单'?'图':label} ${i+1}${x.cap?' · '+esc(x.cap):''}</figcaption>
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
          <input type="date" id="nDate" value="${todayStr()}" title="日期">
          <textarea id="nText" rows="2" placeholder="例：与总包确认 11/22 进场" title="进展内容"></textarea>
          <label class="fixChk" title="勾选后这条标记为维修记录"><input type="checkbox" id="nFix"><span class="fixChkTxt">维修</span></label>
          <button class="btn primary sm" id="nSave">保存</button>
        </div>
      </div>
      ${timeline135(r)}
    </div>
    <div class="sec">
      <h4><span class="hT">影像</span><i class="hRule"></i><span class="secN">${imgList(r,'sign').length + imgList(r,'equip').length + imgList(r,'site').length} 张</span></h4>
      <div class="dzRow">
        ${dropZone('sign','验收单', imgList(r,'sign').length)}
        ${dropZone('equip','设备清单', imgList(r,'equip').length)}
        ${dropZone('site','现场记录', imgList(r,'site').length)}
      </div>
      <div class="ghint">${IS_TOUCH
        ? '轻触上方区域即可选图 · JPG/PNG/WEBP · 单张 ≤10MB'
        : '拖入图片即可；或点选类别后按 <b>Ctrl+V</b> 粘贴 · JPG/PNG/WEBP/GIF/BMP · 单张 ≤10MB'}</div>
    </div>
    <div id="galWrap"></div>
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
    el.style.height = Math.min(260, Math.max(54, el.scrollHeight + 2)) + 'px';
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
  const f = (id, label, val, ph, wide, tag) => `<label class="ieF${wide?' fw':''}"><span>${label}</span>${
    tag==='ta' ? `<textarea id="${id}" placeholder="${ph||''}">${esc(val||'')}</textarea>`
    : `<input id="${id}" value="${esc(val||'')}" placeholder="${ph||''}" autocomplete="off">`}</label>`;
  const m = r.meta || {};
  return `<div class="ieForm" id="ieForm">
    <div class="ieGrid">
      ${f('ie_proj','项目名称', r.proj, '品牌 + 门店 / 商场', true)}
      <label class="ieF"><span>安排时间</span><input type="date" id="ie_date" value="${esc(r.date||'')}"></label>
      <label class="ieF"><span>当前阶段</span><select id="ie_stage">${opt(STAGES, r.stage)}</select></label>
      <label class="ieF"><span>产品类型</span><select id="ie_ptype">${opt(listOf('#fPtype'), r.ptype)}</select></label>
      <label class="ieF"><span>业务类型</span><select id="ie_biz">${opt(listOf('#fBiz'), r.biz)}</select></label>
      ${f('ie_brand','品牌', r.brand, '品牌名')}
      ${f('ie_city','城市', r.city, '如：上海')}
      <div class="ieGroupTitle fw">施工与排期</div>
      <label class="ieF"><span>安装负责人</span><input id="ie_owner" placeholder="未指派" value="${esc(r.owner||'')}" autocomplete="off"></label>
      <label class="ieF"><span>子状态</span><select id="ie_sub" ${r.stage==='跟进施工'?'':'disabled title="仅「跟进施工」阶段可用"'}>${SUB_STAGES.map(v=>`<option value="${v}"${(r.sub||'跟进')===v?' selected':''}>${v}</option>`).join('')}</select></label>
      <label class="ieF"><span>计划进场</span><input type="date" id="ie_planStart" value="${esc(m.planStart||'')}"></label>
      <label class="ieF"><span>计划完成</span><input type="date" id="ie_planEnd" value="${esc(m.planEnd||'')}"></label>
      <label class="ieF fw"><span>流程备注</span><textarea id="ie_flowNote" placeholder="卡点、甲方要求、待确认事项…">${esc(m.note||'')}</textarea></label>
      <div class="ieGroupTitle fw">现场与设备资料</div>
      ${f('ie_sup','总包联系人', r.sup, '姓名 电话；可多行', true, 'ta')}
      ${f('ie_addr','施工地址', r.addr, '省市区 + 商场 + 铺位号', true, 'ta')}
      ${f('ie_equip','设备清单', r.equip, '品牌型号 / 尺寸 / 屏体数量 / 音响 / 播放盒…', true, 'ta')}
      ${f('ie_fault','售后/故障', r.fault, '故障现象、更换记录…', true, 'ta')}
      ${f('ie_spare','备品', r.spare, '留在门店的备用件', false, 'ta')}
      ${f('ie_info','项目信息', r.info, '屏体规格、开业时间等', true, 'ta')}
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
    owner: v('ie_owner'),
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
  const flowSame = nrm(r.owner) === nrm(nextFlow.owner)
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
 const phone=kind==='person'&&(String(value||'').match(/1[3-9][0-9]{9}/)||[])[0];
 if(kind==='person'&&(phone||String(value||'').length>9))kind+=' longPerson';
 const dial=phone?' <a class="telLink" href="tel:'+phone+'">拨号</a>':'';
 return '<div class="pm136Field '+kind+'"><dt>'+label+'</dt><dd'+(ok?'':' class="pm136Empty"')+'>'+esc(String(ok?value:empty))+dial+'</dd></div>';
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
function ov150ExtractParts(r){
  const texts = [], imagePills=[];
  try{
    if(typeof rc412Groups === 'function'){
      for(const g of rc412Groups(r)){
        const v = g.heads && g.heads[0];
        if(v?.imageGroup149){
          if(g.heads.length===1&&!v.archived){const g=v.imageGroup149,detail=rc149ImageLines({...g,screens:[]}).join(' · ');
           if(detail)imagePills.push({label:v.data.name,val:detail})}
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
  return {rxCard,psu,mod,spareMod,pills:[...imagePills,...pills],text:[...imagePills.map(x=>x.label+'：'+x.val),legacyText].filter(Boolean).join('；'),legacyText};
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
  const m = String(v || '').match(/1[3-9][0-9]{9}/);
  return m ? m[0] : '';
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
    if(has136(eq)) lines.push('货品规格：' + eq);
    if(has136(partsTxt)) lines.push('配件明细：' + partsTxt);
    if(has136(r.spare)) lines.push('备品清单：' + r.spare);
    if(planParts.length) lines.push('时间要求：' + planParts.join(' / '));
    if(has136(noteJoined)) lines.push('到货/批次要求：' + noteJoined.replace(/\n+/g, '；'));
    return lines.join('\n');
  }

  if(mode === 'full'){
    const st = r.stage + (r.stage==='跟进施工' && r.sub ? '·' + r.sub : '');
    const lines = ['【项目摘要】' + (r.no ? '#' + r.no + ' ' : '') + (r.proj || headTitle) + '（' + st + '）'];
    if(has136(r.addr)) lines.push('施工地址：' + r.addr);
    if(has136(r.sup)) lines.push('总包联系人：' + r.sup);
    if(has136(r.owner)) lines.push('安装负责人：' + r.owner);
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
        const hits = (rp.openItems || []).filter(x => {
          const p = String(x.d?.proj || '').trim();
          return p && (p === r.proj || (r.proj && (p.includes(r.proj) || r.proj.includes(p))));
        });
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
function display150Field(label, value, empty, kind, copyVal, copyTitle){
  const ok = has136(value);
  if(!ok && !empty) return '';
  const phone = kind==='person' ? ov150PhoneOf(value) : '';
  if(kind==='person' && (phone || String(value||'').length>9)) kind += ' longPerson';
  const dial = phone ? ' <a class="telLink" href="tel:'+phone+'">拨号</a>' : '';
  const cpTarget = copyVal !== undefined ? copyVal : (phone || (ok ? String(value) : ''));
  const cpBtn = (ok && cpTarget && copyTitle) ? ' <button type="button" class="ov150MiniCopy" data-ov-copy-val="'+esc(cpTarget)+'" data-ov-copy-lbl="'+esc(copyTitle)+'">复制</button>' : '';
  return '<div class="pm136Field '+kind+'"><dt>'+label+'</dt><dd'+(ok?'':' class="pm136Empty"')+'>'+esc(String(ok?value:empty))+dial+cpBtn+'</dd></div>';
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
      ? '<div class="ov150AddrRow"><span class="ov150AddrLbl">施工地址</span><span class="ov150AddrVal">' + esc(r.addr) + '</span><button type="button" class="ov150MiniCopy" data-ov-copy-val="' + esc(r.addr) + '" data-ov-copy-lbl="施工地址">复制地址</button></div>'
      : '';
    const phone = ov150PhoneOf(r.sup);
    const coreGrid = '<dl class="ov150Grid">'
      + display150Field('总包联系人', r.sup, active ? '未填' : '', 'person', phone || r.sup, phone ? '总包电话' : '总包联系人')
      + display150Field('安装负责人', r.owner, active ? '未指派' : '', 'person')
      + display150Field('计划进场', m.planStart, active ? '待定' : '', 'pm136Date')
      + display150Field('计划完成', m.planEnd, active ? '待定' : '', 'pm136Date')
      + '</dl>';

    const eqObj = ov150EquipSummary(r);
    const eqLabel = eqObj.fromConfig ? '设备规格' : '设备清单';
    const metaFields = display150Field('品牌', r.brand, '', 'short')
      + display150Field('城市', r.city, '', 'short')
      + display150Field(eqLabel, eqObj.text, '', 'equipment')
      + display150Field('备品', r.spare, '', '')
      + display150Field('售后 / 故障', r.fault, '', 'wide')
      + display150Field('项目备注', r.info, '', 'wide');
    const partsInfo = ov150ExtractParts(r);
    const partsStrip = partsInfo.pills.length
      ? '<div class="ov150PartsStrip"><span class="ov150PartsLbl">关键配件</span><div class="ov150PartsPills">'
        + partsInfo.pills.map(p=>'<span class="ov150PartPill"><em>'+esc(p.label)+'</em><b>'+esc(p.val)+'</b></span>').join('')
        + '</div><button type="button" class="ov150MiniCopy" data-ov-copy-val="'+esc(partsInfo.text)+'" data-ov-copy-lbl="配件数量">复制</button></div>'
      : '';
    const metaBlock = (metaFields ? '<dl class="pm136Info ov150Meta">' + metaFields + '</dl>' : '') + partsStrip;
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
        + allImgs151.slice(0, 4).map((im, idx)=>'<button type="button" class="ov151Thumb" data-ov-go-photos="1" title="' + esc(im.cap || ('影像 ' + (idx+1))) + '"><img data-ov-src="' + esc(im.src) + '" alt="" loading="lazy"></button>').join('')
        + (totalImgs151 > 4 ? '<button type="button" class="ov151ThumbMore" data-ov-go-photos="1">+' + (totalImgs151 - 4) + '</button>' : '')
        + '</div>'
      : '';
    const mediaStrip151 = '<div class="ov151MediaStrip">'
      + '<div class="ov151MediaMeta"><span class="ov151MediaLbl">影像资料</span>'
      + '<span class="ov151MediaSum">' + (totalImgs151 ? ('共 ' + totalImgs151 + ' 张' + (imgBreak151 ? '（' + esc(imgBreak151) + '）' : '')) : '暂无影像资料') + '</span></div>'
      + thumbs151
      + '<button type="button" class="ov150MiniCopy ov151GoPhotos" data-ov-go-photos="1">' + (totalImgs151 ? '查看资料 →' : '前往资料 →') + '</button>'
      + '</div>';
    body = '<div class="ov150Body"><div class="ov150Core">' + addrRow + coreGrid + warnHtml + '</div>' + metaBlock + noteStrip + mediaStrip151 + '</div>';
  }

  const merged = r.mergedCount > 1 ? '<div class="specNote">合并来源 · ' + esc((r.aliasNos || []).join(' / ')) + '</div>' : '';
  const copyUI = editing ? '' : (
    '<div class="ov150CopyWrap" id="ov150CopyWrap">'
      + '<button type="button" id="ov150Copy" class="btn sm ov150CopyMain" title="点击直接复制派工/安装版文本">复制信息</button>'
      + '<button type="button" id="ov150CopyToggle" class="btn sm ov150CopyDrop" aria-expanded="false" aria-haspopup="menu" title="选择转发模板">▾</button>'
      + '<div class="ov150CopyMenu" id="ov150CopyMenu" hidden role="menu">'
        + '<button type="button" class="ov150CopyItem" data-ov-tpl="dispatch" role="menuitem"><strong>派工 / 安装版</strong><span>发安装师傅：地址、总包电话、时间、设备与备注</span></button>'
        + '<button type="button" class="ov150CopyItem" data-ov-tpl="shipping" role="menuitem"><strong>发货 / 物流版</strong><span>发仓库快递：收货地址、收货人、规格与批次要求</span></button>'
        + '<button type="button" class="ov150CopyItem" data-ov-tpl="full" role="menuitem"><strong>完整项目摘要</strong><span>发内部售后：含阶段、全部信息、最新进展与未清返修</span></button>'
      + '</div>'
    + '</div>'
  );
  const action = editing ? '' : '<div class="ov150Acts">' + copyUI + '<button type="button" id="fxEdit" class="btn sm">编辑项目</button></div>';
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
    if(window._ov150EscClose) document.removeEventListener('keydown', window._ov150EscClose);
    window._ov150EscClose = ev=>{ if(ev.key === 'Escape') ovCloseMenu(); };
    document.addEventListener('keydown', window._ov150EscClose);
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
    setTimeout(()=>{ const el = document.getElementById('ie_proj'); if(el){ el.focus(); if(el.select) el.select(); } }, 80);
  };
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
 const grouped=heads.filter(v=>v.imageGroup149).map(v=>{
  const g=v.imageGroup149;
  return '<section class="saved137 imageSaved149"><div><strong>'+esc(v.data.name)+'</strong></div>'+rc149ImageLines(g).map(s=>'<div class="config137"><span style="grid-column:1 / -1">'+esc(s)+'</span></div>').join('')+'</section>'
 }).join('');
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
function equipmentGallery137(r,equip,wrap){
 const saved=screenList137(r);
 if(can130&&!equip.length)window.Equipment137?.empty(r.k);
 let box=wrap.querySelector('#equipGallery137');
 if(!box&&saved){
  box=document.createElement('div');box.className='sec';box.id='equipGallery137';
  box.innerHTML='<h4><span class="hT">设备清单</span><i class="hRule"></i></h4>';
  wrap.prepend(box)
 }
 if(!box)return;
 if(saved)box.insertAdjacentHTML('beforeend',saved);
 if(can130&&equip.length)window.Equipment137?.mount(r,box,equip)
}

function renderGallery(r){gallery103=[];
  const sign = imgList(r,'sign'), equip = imgList(r,'equip'), site = imgList(r,'site');
  const wrap = document.getElementById('galWrap');
  const total = sign.length + equip.length + site.length;
  wrap.innerHTML = total
    ? (gallery(sign,'验收单',r.k) + gallery(equip,'设备清单',r.k) + gallery(site,'现场记录',r.k))
    : `<div class="sec"><h4><span class="hT">影像</span><i class="hRule"></i></h4><div class="galEmpty">还没有影像 · 拖入上方任一区域即可添加</div></div>`;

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
    if(z.dataset.dz==='equip'){
      z.setAttribute('role','button');z.setAttribute('aria-label','设备清单，添加图片并识别');
      z.querySelector('.dzi').textContent='＋';
      z.querySelector('.dzt').insertAdjacentHTML('beforeend','<small class="pick137">选图识别</small>');
      z.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();z.click()}};
    }
    bindDrop(z, (files)=>uploadToProject(r, z.dataset.dz, files, z));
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
 bootBlocked103=false;conflict103=true;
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
    requestAnimationFrame(()=>{if(flowEditKey===r.k)document.getElementById('mOwner')?.focus({preventScroll:true});});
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
  if(el) el.textContent = (store.trash||[]).length;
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
  const oldMeta135=store.meta;
  const oldRepair151=store.repair;
  if(v('owner135')||v('start135'))store.meta={...oldMeta135,['L'+_id]:{...oldMeta135?.['L'+_id],owner:v('owner135'),planStart:v('start135')}};
  if(obj.stage === '维修') store.repair={...(oldRepair151||{}), ['L'+_id]:1};
  if(!saveStore()){store.rc412Configs=oldScreens135;store.meta=oldMeta135;store.repair=oldRepair151;store.projects.pop();store.seq=nextSeq-1;toast('项目未保存，表单及待上传图片已保留');return;}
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
  $('fProj').focus();
  $('fProj').select();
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
    snap.fields.forEach(([kk,vv])=>{ if(vv===null) delete (store.fields||{})[kk]; else store.fields[kk] = vv; });
    if(store.logs && store.logs[k]) store.logs[k].length = logsBefore;
    saveStore(); rebuild(); render();
    const r3 = DATA.find(x=>x.k===k); if(r3) openDrawer(r3.idx);
    toast('已撤销修改');
  }});
}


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
  el.textContent = txt || (ok? ('已保存 '+hh) : '未保存：本地存储不可用');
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
  oauthRelayBaseUrl: 'about:blank'
};
/* SDK 优先用同源副本（assets/ 里那份，71KB），拿不到再退 CDN——
   国内直连 jsdelivr 不稳，这一层是给发布域用的保险 */
const CLOUD_SDK_LOCAL = '/assets/wb-cloud-sdk.js';
const CLOUD_SDK_CDN = 'about:blank';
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
function cloudHostOK(){return false;}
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
function scSave(){remember105();if(scMode==='dir')syncState.auto=false;try{localStorage.setItem(scMode==='dir'?dirKey:SYNC_KEY,JSON.stringify(syncState));}catch(e){syncState.auto=false;scErr='同步设置未能保存，自动同步已暂停';}paintSyncDot();}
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
  }catch(e){reason='分片读取请求失败';}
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
async function sc101Backup(data,ts){
 const name='pm_backup_'+scId()+'.json';
 const digest=await scHash(data);
 await scInsert(name,data,ts);
 const saved=await scReadRow(name);
 if(!saved||await scHash(saved.payload)!==digest)throw Error('云端备份回读不一致，已停止更新主记录。请保留原设备并核对备份。');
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
function synced102(){removed136.clear();review136=null;review105=null;conflict103=false;bootBlocked103=false;
 syncState.pending102=false;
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
 for(const [i,f] of fetched.entries()){
  progress105('下载新增图片',i,fetched.length);
  const row=await scPart(f.name),imgs=l5ValidateImages(row.payload.images);
  if(row.rowts!==f.ts||imgs.length!==1||await scHash(l5ImageKey(imgs[0]))!==f.h)throw Error('图片内容不匹配，已暂停同步');
  all[f.index]=imgs[0]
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
function transient103(e){return /Load failed|failed to fetch|network|timeout|分片读取请求失败|网络/i.test(e?.message||String(e))}
async function part103(name,image,rev,ts,i,total){
 for(let attempt=0;;attempt++){
  try{
   const found=await scReadRow(name);
   if(found)return found;
   await scInsert(name,{app:'pm_track_terminal',kind:'images',v:1,rev,ts,count:1,images:[image]},ts);
   const saved=await scReadRow(name);
   return saved||await scPart(name);
  }catch(e){
   if(!transient103(e))throw e;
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
 for(let i=0;i<queue.length;i++){
  const image=(await materialize122([queue[i]]))[0],key=await scHash(l5ImageKey(image));
  let name='pm_img_v102_'+key+'.json';
  for(let copy=2;manifest.some(m=>m.f===name);copy++)name='pm_img_v102_'+key+'_'+copy+'.json';
  progress105('上传并检查图片',i,queue.length);scStatus='复用 '+used.size+' 张 · 正在核验 '+(i+1)+' / '+queue.length;
  renderSync();
  const actual=await part103(name,image,rev,ts,i,queue.length);
  const check=l5ValidateImages(actual.payload.images);
  if(check.length!==1||await scHash(l5ImageKey(check[0]))!==key)throw Error('图片回读不一致，保留原版本');
  manifest.push({f:name,n:1});
  if(Number.isSafeInteger(actual.rowts))verifiedStamps.push({name,ts:actual.rowts});
  else allVerified=false;
 }
 const verified=allVerified&&verifiedStamps.length===manifest.length&&manifest.length===local.images.length;
 progress105('核对图片目录');return {manifest,ih,verified,stamps:verified?verifiedStamps:null};
}
async function scBackup(data,images,label){images=await materialize122(images);l5Download('项目跟踪_'+label+'_'+todayStr()+'.json',{app:'pm_track_terminal',version:2,ts:new Date().toISOString(),store:data,images});}
async function scApply(remote,local,mode,automatic=false){if(!remote.data)throw Error('云端暂无记录');const reuse=automatic&&await reuse102(remote,local),images=reuse?local.images:await deltaImages(remote,local),rh=reuse?local.ih:(await scImageHashes(images)).sort();scStill(local);if((await scRemoteRead()).token!==remote.token)throw Error('云端在读取期间变化，请重新核对');let next;if(mode==='merge'){const old=store;try{store=l5Clone(store);l5MergeStore(remote.data.store,'云端 '+remote.data.rev);next=store;}finally{store=old;}}else{next=Object.assign(STORE_BASE(),l5Clone(remote.data.store));for(const [id,v] of Object.entries(local.data.rc412Configs||{}))if(!rc412Equal(v,next.rc412Configs?.[id]))throw Error('云端缺少本机设备配置历史，请改用合并');rc418Guard(local.data,next);rc414Protect(local.data,next);const existing=new Set(rh);if(automatic&&!reuse)await guard136(remote,local,images,true);}
 const addedConfigs=Object.keys(next.rc412Configs||{}).filter(id=>!local.data.rc412Configs?.[id]).length;if(!automatic){const msg=mode==='merge'?'合并云端进展、台账及设备配置历史；冲突字段保留本机并记录差异。新增项目 '+(next.projects.length-local.data.projects.length)+' 个，新增设备配置版本 '+addedConfigs+' 条，新增待核对差异 '+((next.lite05Conflicts||[]).length-(local.data.lite05Conflicts||[]).length)+' 条，云端图片 '+images.length+' 张。将发起本机完整备份下载。':'使用云端业务记录作为本机版本；设备配置历史 '+addedConfigs+' 条将从云端保留，云端没有的本机图片会随备份下载后从本机移除。将发起本机完整备份下载。';if(!await uiConfirm(msg,{title:mode==='merge'?'合并云端':'以云端为准',okText:'确认'}))return false;scStill(local);if((await scRemoteRead()).token!==remote.token)throw Error('确认期间云端变化，请重新核对');await scBackup(local.data,local.images,'同步前本机备份');}
 scStill(local);if(!reuse){await l5ImportImages(images);await reloadImgs()}scStill(local);if((await scRemoteRead()).token!==remote.token)throw Error('云端已变化，已保留本机业务记录；已下载的图片不会删除');scStill(local);const old=store;store=next;syncMute47=true;try{if(!saveStore()){store=old;throw Error('本机保存失败，原业务记录未替换；已下载的图片保留');}if(!automatic&&mode!=='merge'){try{const keep=new Set(rh),all=await idbAll();let removed=0;for(const row of all){if(keep.has(await imageHash122(row)))continue;await idbDel(row.id);removed++;}if(removed){await reloadImgs();toast('已按云端移除本机多出的 '+removed+' 张图片（已随备份下载）');}}catch(e){console.warn('按云端移除多余图片失败',e);}}lite06ImageReady=true;lite05ImageIssue=l6PendingIssue();rebuild();render();}finally{syncMute47=false;}
 const after=await scLocal();syncState.base=remote.token;syncState.local=after.signature;syncState.aligned=await scHash([Object.assign(STORE_BASE(),l5Clone(remote.data.store)),rh])===after.signature;syncState.auto=automatic&&syncState.aligned&&syncState.auto;scRemote=remote;scStatus=syncState.aligned?'已与云端对齐':'已合并，本机与云端仍有差异（需人工确认推送）';scSave();return true;}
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
async function scPush(automatic=false,initial=null){if(scMode==='dir')throw Error('网盘目录已改为独立快照，禁止覆盖共享主文件');const local=await scLocal();const current=await scRemoteRead();if(!scRemote||current.token!==scRemote.token)throw Error('云端已变化或未核对，请先读取最新版本');rc418Guard(current.data?.store,local.data);if(automatic&&(!syncState.auto||!syncState.aligned||current.token!==syncState.base))throw Error('未完成同步基线核对');let prior=initial;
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
if(!automatic&&!initial){const msg=current.data?'将本机版本写入原云端。旧云端主记录将另存，旧图片分片不会删除。请确认已核对云端最新数据。':'云端暂无数据。确认将本机完整业务记录和图片首次写入？';if(!await uiConfirm(msg,{title:'推送本机到云端',okText:'确认推送',danger:!!current.data}))return;scStill(local);if((await scRemoteRead()).token!==current.token)throw Error('确认期间云端变化，已停止推送');if(current.data){const parts=[],oldImages=await scRemoteImages(current,parts);prior={parts,images:oldImages};await scBackup(current.data.store,oldImages,'同步前云端备份');}}const ts=Math.max(Date.now(),Number(current.row?.rowts||0)+1,Number(current.data?.ts||0)+1),rev='RC414_'+scId();const img=textOnly?{manifest:current.data.imgManifest,ih:current.data.rc47ImageHash,verified:true,stamps:null}:await scWriteImages(local,current,rev,ts,prior);scStill(local);if((await scRemoteRead()).token!==current.token)throw Error('上传图片期间云端发生变化，已停止发布主记录');if(current.data)await sc101Backup(rc415AttachConfigManifest(current.data,true),ts);scStill(local);const payload={app:'pm_track_terminal',kind:'data',v:1,rev,ts,device:APP_VER,counts:{projects:local.data.projects.length,images:local.images.length},imgManifest:img.manifest,rc47ImageHash:img.ih,store:local.data,rc415ConfigManifest:rc415ConfigManifest(local.data)};if(!textOnly){if(img.verified&&img.stamps){proof102={at:Date.now(),token:null,stamp:stamp102(payload),rows:img.stamps};}else{await deltaImages({data:payload},local);}}await sc22Check(current,local);progress105('提交项目记录');await scCAS(current.row,payload);progress105('回读云端版本');const verified=await scRemoteRead();const skipPostImgVerify=textOnly||!!img.verified;if(img.verified&&verified.data&&proof102&&proof102.stamp===stamp102(verified.data)){proof102.token=verified.token;proof102.at=Date.now();}await rc410VerifyRemote(payload,verified,local,skipPostImgVerify);scStill(local);if((await scRemoteRead()).token!==verified.token)throw Error('云端回读期间版本变化，已停止对齐');scStill(local);if(proof102&&verified.data&&proof102.stamp===stamp102(verified.data)){proof102.token=verified.token;proof102.at=Date.now();}scRemote=verified;syncState.base=verified.token;syncState.local=local.signature;syncState.aligned=true;syncState.auto=automatic;synced102();scStatus='已推送并核验变更';scSave();}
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

async function scRun(fn,quiet=false){if(syncBusy||davBusy)return;syncBusy=true;phase105=null;progress105('核对本机与云端');scErr='';rc410Log('sync','START');paintSyncDot();renderSync();try{await fn();rc410Log('sync','END');}catch(e){scErr=e.message||'同步失败';
 const net=transient103(e)||/网络超时|服务暂不可用/.test(scErr);if(/两台设备|人工核对|移除|差异/.test(scErr))conflict103=true;
 if((net||/本机数据或图片变化|读取期间本机数据变化/.test(scErr))&&syncState.auto&&syncState.aligned&&scMode==='cloud'){
 quickNext=Date.now()+Math.min(60000,2000*2**Math.min(5,quickFailures++));quickSeen=-1;
 scStatus=net?'连接中断，联网后自动重试':'本机有新修改，正在等待重试';
 }else{syncState.auto=false;syncState.aligned=false;scStatus=net?'连接失败，请重试':'同步暂停，请查看详情'}
 rc410Log('sync','FAIL');scSave();if(!quiet)toast('云同步：'+scErr);}finally{syncBusy=false;phase105=null;mini106();paintSyncDot();renderSync();if(wake104&&syncState.auto&&scConnected&&!scErr&&navigator.onLine!==false)setTimeout(()=>scPoll(true),100);}}
async function scConnect(shared=false){if(scMode!=='cloud'||!cloudUsable()||dirPending){toast('云端仅在原 WorkBuddy 发布网址可用');return;}await scRun(async()=>{if(shared&&!await uiConfirm('原版使用免登录共享云端。访问权限由原服务端配置决定，持有链接的人可能读写业务数据。确认连接？',{title:'连接共享云端',okText:'确认连接'}))return;if(scMode!=='cloud')throw Error('同步模式已变化');scConnected=false;scRemote=null;proof102=null;syncState.auto=false;syncState.aligned=false;CLOUD_NOLOGIN=shared;const session=await cloudSession();if(!session)throw Error(CLOUD.err||'没有可用的登录会话，请使用原版共享连接');scRemote=await scRemoteRead();scConnected=true;syncState.consent=shared;scStatus='已读取云端版本，尚未同步';scSave();});}
async function scPoll(force=false){
 if(navigator.onLine===false||force!==true&&Date.now()<quickNext)return;
 if(wake104)force=true;
 if(document.hidden)return;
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
 if(lc&&rc)return recover105(remote,local);if(rc){if(!remote.data||!String(remote.data.rev||'').match(/^RC414_/))throw Error('云端由旧版或其他客户端修改，请人工核对');quickProtect(local.data,remote.data.store);await scApply(remote,local,'replace',true);}else if(lc){if(bootBlocked103)return;if(boot103){const ok=await startupReconcile103(local,remote);if(!ok)return}else await scPush(true)}
 if(syncState.aligned){quickSeen=local.g;quickFailures=quickNext=0;synced102();scStatus='已同步';scSave()}
 },true);}
function markSyncDirty(){if(syncMute47)return;scGeneration++;if(scMode==='cloud'&&!syncState.auto){syncState.pending102=true;scSave()}if(syncState.auto){clearTimeout(syncTimer);syncState.pending102=true;scStatus='本机已保存，等待联网';scSave();if(scMode==='cloud'&&!syncBusy){paintSyncDot();renderSync()}syncTimer=setTimeout(scPoll,1200);}}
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
async function scRestore(){if(scMode==='dir')return dirRestore();if(!cloudUsable()||!syncState.auto||!syncState.aligned)return;await scRun(async()=>{CLOUD_NOLOGIN=!!syncState.consent;if(!await cloudSession())throw Error(CLOUD.err||'云端会话失效');scRemote=await scRemoteRead();scConnected=true;scStatus=syncState.pending102?'恢复待推送记录':'已恢复连接，正在核对';});if(scConnected)await scPoll(true);}
/* RC4.9: restored transports from RC4.8 source, with isolated connection state. */
const dirKey=LS_KEY+'__dir48',davKey=LS_KEY+'__dav48',modeKey=LS_KEY+'__syncMode48';
let scMode='cloud',scTab='cloud',dirHandle=null,dirPending=false,davBusy=false,davErr='',davStatus='尚未连接',davChecked=false,davCfg={user:'',pass:'',folder:'项目进度跟踪',auto:false,last:0,sig:'',file:''};
try{if(localStorage.getItem(modeKey)==='dir')scMode=scTab='dir';const d=JSON.parse(localStorage.getItem(davKey)||'null');if(d&&typeof d==='object')davCfg={...davCfg,...d,pass:'',auto:false};if(scMode==='dir')syncState={auto:false,aligned:false,base:null,local:null,...JSON.parse(localStorage.getItem(dirKey)||'{}')};}catch(e){}
syncState.auto=!!(scMode==='cloud'&&syncState.quick102&&syncState.aligned&&syncState.auto);
function dirOK(){return false;}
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
 const snap={token:syncState.base,localSig:syncState.local||'',at:Date.now(),data:l5Clone(scRemote.data.store)};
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
  if(trusted&&path.length&&top!=='logs'&&l!==undefined&&r!==undefined){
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
 const base=await anchor105(local,remote);
 const allCount=reconcile105(base,local.data,cloud,new Map()).issues.length;
 const {data,issues}=reconcile105(base,local.data,cloud,answers);
 if(issues.length){
  const history=review105?.id===id&&Array.isArray(review105.history)?review105.history.slice():[];
  review105={id,base,left:l5Clone(local.data),right:cloud,remoteTs:Number(remote.data.ts)||0,total:Math.max(allCount,issues.length+answers.size),answers,history,issues};
  conflict103=true;
  throw Error('有 '+issues.length+' 处内容需要选择。其他可合并的改动会一起保存。')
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
 owner:'负责人',planStart:'计划进场',planEnd:'计划完成',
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
 const [leftText,rightText]=formatIssuePair144(path,l,r);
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
  card.append(val,pick);
 }
 if(issues.length>1){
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

let boot103=true,bootBlocked103=false;
async function startupReconcile103(local,remote){
 const p=remote&&remote.data;if(!p)return false;
 const rd=Object.assign(STORE_BASE(),l5Clone(p.store));
 const sameStore=await scHash(rd)===await scHash(local.data);
 const sameImgs=p.rc47ImageHash===await scHash(local.ih);
 if(sameStore&&sameImgs){
  syncState.base=remote.token;syncState.local=local.signature;syncState.aligned=true;syncState.auto=true;syncState.pending102=false;
  bootBlocked103=false;quickSeen=local.g;quickFailures=quickNext=0;synced102();scStatus='已同步';scSave();return true
 }
 if(!sameImgs&&remote.token===syncState.base)await guard136(remote,local,await deltaImages(remote,local));bootBlocked103=true;syncState.pending102=true;syncState.aligned=true;syncState.auto=true;
 scStatus='本机有未同步修改，已保留本机记录，待确认';scSave();return false
}
async function confirmPush103(){
 if(syncBusy||!bootBlocked103)return;
 if(!await uiConfirm('本机有尚未同步到云端的修改，云端自上次同步后没有变化。确认把本机修改保存到云端？',{title:'保存本机修改到云端',okText:'确认保存'}))return;
 bootBlocked103=false;await start103()
}
function state103(){
 if(bootBlocked103)return ['待确认','本机有未同步修改，已保留本机记录。请先核对并确认保存。','#996000'];
 if(navigator.onLine===false)return ['离线','联网后会自动检查，请保留此设备上的记录。','#996000'];
 if(syncBusy)return [syncState.pending102?'保存中':'核对中','正在检查本机和云端的变化。','#2364b4'];
 if(scErr)return [conflict103?'需要核对':'暂未保存',scErr,'#ac422b'];
 if(lite05Unsaved||lsStale)return ['保存失败','本机保存异常，请先导出备份。','#ad482b'];
 if(syncState.pending102)return ['待保存','修改还在本机。请等到显示已保存后再切换设备。','#996000'];
 if(!scConnected||!syncState.auto||!syncState.aligned||wake104||scRemote?.token!==syncState.base)return ['等待核对','正在等待连接或完成当前编辑。','#516582'];
 return ['已保存','可以在另一台已授权的设备上继续。','#10745d']
}
function paint103(){
 const b=document.getElementById('btnSync');if(!b||scMode!=='cloud')return;
 const [title,hint,color]=state103();
 b.lastChild.textContent=title;b.title='保存与备份 · '+hint;b.setAttribute('aria-label','保存与备份，'+title);b.style.color=color;
 const dot=document.getElementById('syncDot');if(dot)dot.style.background=color;
}
async function start103(){
 if(scMode!=='cloud')return dirRestore();
 if(bootBlocked103)return;
 if(syncBusy||document.hidden||navigator.onLine===false){waiting103=true;paintSyncDot();return}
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
  }else if(local.signature===syncState.local||await isUnmodifiedSeed105(local)){
   quickProtect(local.data,data);
   await scApply(remote,local,'replace',true);
   if(!syncState.aligned)throw Error('两端仍有差异，请先检查。');
  }else if(syncState.base===remote.token&&syncState.local){
   if(boot103){const ok=await startupReconcile103(local,remote);if(!ok)return}
   else{syncState.aligned=true;syncState.auto=true;syncState.pending102=true;await scPush(true)}
  }else{
   return recover105(remote,local)
  }
  syncState.classicAuto=true;wake104=false;quickSeen=local.g;quickFull=Date.now();quickOn()
 },true);
 if(scErr&&(transient103({message:scErr})||/网络超时|服务暂不可用|请先保存或取消/.test(scErr)))waiting103=true
}
function renderSync(){
 const modal=document.getElementById('syncModal'),body=document.getElementById('syBody');
 if(!body||!modal.classList.contains('on'))return;
 const directory=scMode==='dir';
 const [title,hint,color]=directory?['本机保存','当前使用网盘目录，尚未启用个人云端。','#365784']:state103(),busy=syncBusy||lite06ExportBusy||lite05ImportBusy;
 const time=syncState.last102?new Date(syncState.last102).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'尚未完成';
 const icon=d=>'<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.8" aria-hidden="true"><path d="'+d+'"/></svg>';
 const saved=title==='已保存';
 body.innerHTML='<section class="save106"><div class="head106"><b style="color:'+color+'">'+icon(saved?'M5 12l4 4L19 6':'M12 7v5l3 2 M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0')+esc(title)+'</b><span>'+(directory?'网盘目录':'自动保存')+'</span></div><p>'+esc(saved?'上次核对　'+time:hint)+'</p><div id="syncProgress105" hidden><div><span></span><strong></strong></div><progress></progress></div></section><button class="btn primary" id="retry103">'+(bootBlocked103?'确认保存本机修改到云端':'重试')+'</button><div class="actions106"><button id="download106">'+icon('M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5')+'下载备份</button><button id="restore106">'+icon('M4 5v6h6M4 11a8 8 0 1 1 1 6M12 8v5l3 2')+'恢复备份</button></div><p class="note106">备份包含本机记录和图片。恢复前会先请你确认。</p>';
 const retry=body.querySelector('#retry103');
 retry.hidden=!(scErr||bootBlocked103)||!!review105||navigator.onLine===false;
 retry.disabled=busy;retry.onclick=()=>bootBlocked103?confirmPush103():start103();
 if(directory){
  retry.hidden=false;retry.textContent='启用个人云端';
  retry.onclick=async()=>{if(await uiConfirm('保留网盘文件，改用个人云端自动保存。',{title:'启用个人云端',okText:'启用'})){scSelect('cloud');await start103()}};
 }else choices105(body);show136(body);
 const down=body.querySelector('#download106'),restore=body.querySelector('#restore106');
 down.disabled=restore.disabled=busy;
 const exitBtn=document.createElement('button');exitBtn.className='btn';exitBtn.textContent='返回查看';
 exitBtn.onclick=()=>document.getElementById('backRead')?.click();
 body.append(exitBtn);
 down.onclick=async()=>{if(syncBusy)return;down.disabled=restore.disabled=true;try{await doExportBackup()}finally{renderSync()}};
 restore.onclick=()=>{if(!syncBusy)document.getElementById('restoreFile').click()};
 document.getElementById('syFoot').replaceChildren();
 draw105()
}
window.addEventListener('online',()=>{if(!syncState.auto||waiting103)start103()});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&waiting103)start103()});
setInterval(()=>{if(waiting103&&!syncBusy&&!document.hidden&&navigator.onLine!==false)start103()},20000);
window.addEventListener('beforeunload',e=>{
 if(scMode==='cloud'&&syncState.pending102){e.preventDefault();e.returnValue=''}
});

function renderLegacy103(){const body=document.getElementById('syBody');if(!body||!document.getElementById('syncModal').classList.contains('on'))return;if(scTab==='dav'){davPanel();}else{const expanded=document.getElementById('more102')?.open;renderSyncPrimary();if(expanded&&document.getElementById('more102'))document.getElementById('more102').open=true;if(scTab==='dir'){const big=body.querySelector('.syncBig');if(big)big.innerHTML='<span class="syncDot '+(scConnected?'on':'')+'"></span>网盘目录直连';const warn=body.querySelector('.syncWarn');if(warn&&!scErr)warn.textContent='请使用独立桌面 Chrome / Edge，选择实际网盘同步目录。';for(const t of body.querySelectorAll('.syncTip'))t.textContent=t.textContent.replace(/免登录共享权限取决于原服务端。/g,'').replace(/云端/g,'网盘');for(const e of body.querySelectorAll('#scRead,#scExportRemote,#scMerge,#scReplace'))e.textContent=e.textContent.replace(/云端/g,'网盘');const login=document.getElementById('scLogin');if(login){login.textContent='选择网盘目录（首次只读）';login.onclick=dirConnect;}document.getElementById('scShared')?.remove();const dis=document.getElementById('scDisconnect');if(dis)dis.onclick=dirDisconnect;const tip=document.createElement('div');tip.className='syncTip';tip.textContent='目录需由网盘客户端负责跨设备同步。';body.appendChild(tip);rc410DirectoryPanel(body);}}const tabs=document.createElement('div');tabs.className='syncTabs';for(const [k,n] of [['cloud','个人云端'],['dir','网盘目录'],['dav','坚果云 WebDAV']]){const b=document.createElement('button');b.textContent=n;b.className=scTab===k?'on':'';b.disabled=syncBusy||davBusy||dirPending;b.onclick=()=>scSelect(k);tabs.appendChild(b);}body.prepend(tabs);}
/* RC4.10: safe immutable directory backups, content verification and read-only diagnostics. */
let rc410DirFiles=[];
const rc410Events=[];
function rc410Log(module,code){rc410Events.push({ts:new Date().toISOString(),module,code});if(rc410Events.length>100)rc410Events.shift();}
async function rc410VerifyRemote(payload,verified,local,textOnly=false){if(verified.data?.rev!==payload.rev||await scHash(verified.data)!==await scHash(payload))throw Error('云端完整内容回读不一致，已暂停同步');if(textOnly&&await reuse102(verified,local))return;const images=await deltaImages(verified,local);const hashes=(await scImageHashes(images)).sort();if(images.length!==local.images.length||await scHash(hashes)!==await scHash(local.ih))throw Error('云端影像回读不一致，已暂停同步');}
async function rc410SaveSnapshot(){if(scMode!=='dir'||!scConnected)throw Error('请先绑定网盘目录');const local=await scLocal();if(!await uiConfirm('保存独立版本快照（文字与上传图片），不覆盖旧文件、不自动合并。确认？',{title:'网盘快照',okText:'保存快照'}))return;scStill(local);const name='pm_snapshot_'+scId()+'.json';const p={app:'pm_track_terminal',version:2,ts:new Date().toISOString(),store:local.data,images:local.images,rc415ConfigManifest:rc415ConfigManifest(local.data),rc410Snapshot:true};await dirWrite(name,p,true);scStill(local);scStatus='快照已写入并回读核对；旧主文件未修改';rc410Log('directory','SNAPSHOT_VERIFIED');await rc410ListSnapshots();}
async function rc410ListSnapshots(){if(scMode!=='dir'||!dirHandle)throw Error('请先绑定网盘目录');const names=[];for await(const [name,h] of dirHandle.entries()){if(h.kind==='file'&&/^pm_snapshot_[a-z0-9_]+\.json$/i.test(name))names.push(name);}rc410DirFiles=names.sort().reverse();}
async function rc410ExportSnapshot(name){if(scMode!=='dir'||!rc410DirFiles.includes(name))throw Error('请先读取并选择快照');const row=await dirReadRow(name);const p=row?.payload;if(!p||p.app!=='pm_track_terminal'||p.rc410Snapshot!==true)throw Error('不是有效网盘快照');rc415VerifyConfigManifest(p,'网盘快照');l5ValidateImages(p.images);l5Download(name,p);rc410Log('directory','SNAPSHOT_EXPORT');}
async function rc410MergeSnapshot(name){if(scMode!=='dir'||!scConnected||!dirHandle)throw Error('请先绑定网盘目录');if(!rc410DirFiles.includes(name))throw Error('请先读取快照列表并选择文件');const row=await dirReadRow(name),p=row?.payload;if(!p||p.app!=='pm_track_terminal'||p.rc410Snapshot!==true)throw Error('不是有效的网盘完整快照');rc415VerifyConfigManifest(p,'网盘完整快照');const images=l5ValidateImages(p.images);const done=await rc410MergeIntoLocal(p,'网盘目录快照 '+name,{images,textOnly:false,channel:'dir',requireImages:true});if(done)rc410Log('directory','SNAPSHOT_MERGE');return done;}
function rc410DirectoryPanel(body){const auto=body.querySelector('.autoRow');if(auto)auto.remove();const push=body.querySelector('#scPush');if(push){push.textContent='保存独立快照';push.onclick=()=>scRun(rc410SaveSnapshot);}const tip=document.createElement('div');tip.className='syncTip';tip.textContent='网盘目录只保存独立快照，不覆盖共享主文件。选择快照后可导出或“合并到本机”；合并只追加/合并，不删除本机记录，合并前会下载本机完整备份并重置同步基线。';body.appendChild(tip);if(!scConnected)return;const row=document.createElement('div');row.className='syncRow';const list=document.createElement('button');list.className='btn';list.textContent='读取快照列表';list.disabled=syncBusy||davBusy||dirPending;list.onclick=()=>scRun(rc410ListSnapshots);row.appendChild(list);const sel=document.createElement('select');sel.className='syInp';const first=document.createElement('option');first.value='';first.textContent='选择独立快照（'+rc410DirFiles.length+'）';sel.appendChild(first);for(const name of rc410DirFiles){const opt=document.createElement('option');opt.value=name;opt.textContent=name;sel.appendChild(opt);}sel.disabled=list.disabled;row.appendChild(sel);const exp=document.createElement('button');exp.className='btn';exp.textContent='导出所选';exp.disabled=list.disabled||!sel.value;exp.onclick=()=>{const name=sel.value;if(!name)return toast('请选择快照');scRun(()=>rc410ExportSnapshot(name));};row.appendChild(exp);const merge=document.createElement('button');merge.className='btn primary';merge.textContent='合并到本机';merge.disabled=list.disabled||!sel.value;merge.onclick=()=>{const name=sel.value;if(!name)return toast('请选择快照');scRun(()=>rc410MergeSnapshot(name));};row.appendChild(merge);sel.onchange=()=>{exp.disabled=list.disabled||!sel.value;merge.disabled=list.disabled||!sel.value;};body.appendChild(row);}
setInterval(()=>{if(davCfg.auto&&davChecked&&!syncBusy&&!davBusy&&!dirPending&&document.visibilityState!=='hidden')davRun(()=>davWrite(true),true);},60000);

setInterval(scPoll,5000);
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
document.getElementById('btnQuick').onclick = quickAdd;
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
document.getElementById('btnNew').onclick = openNewModal;
document.getElementById('btnNewTop').onclick = openNewModal;
document.getElementById('dmClose').onclick = closeDelModal;
document.getElementById('dmCancel').onclick = closeDelModal;
document.getElementById('dmOk').onclick = doDelete;
document.getElementById('btnTrash').onclick = openTrash;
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
    {
      ver: 'v149', date: '2026-12-25', title: '设备配置空态收紧 · 移动端精调 · 多分辨率展开 · 设备清单识别训练升级',
      items: [
        '「设备配置 · 技术资料」尚未录入配置时自动折叠为一行紧凑提示条（点击「＋ 新增设备配置」即时展开表单），让下方「交付与维修」顺势上提，整张项目卡在一屏内更利落（编辑端与访客端同步）。',
        '移动端现场施工专项精调：查地址、一键拨号、复制电话、拍现场图/验收单、粘贴返修/出货单据全面放大触控热区（≥40–44px），表单输入统一 16px 防 iOS 聚焦放大，390px/320px 窄屏零换行错位与零横向溢出。',
        '项目列表恢复经典「一体紧贴」表格排版：表头与列表无缝拼成整张圆角白卡，行与行 0px 紧贴并以 1px 细线分隔，保留自适应不截断与平衡行高（7×13px / 行高 1.42），展开详情无缝内嵌（编辑端、访客端与深色模式同步）。',
        '展开详情防占满整屏与多分辨率比例适配（1920×1080 / 2560×1440 / 2560×1600 / iPhone 18 Pro）：桌面宽屏自动切换左右双栏（左项目总览 + 右设备配置与交付维修），面板高度减半释放上下列表视野，2K/2.5K 宽屏放宽内容容器消除两侧大留白；iPhone 18 Pro（402px）总包拨号独占首行、其余三项两列紧凑排布并适配底部安全区。',
        '设备清单 OCR 真实样本训练与提速升级（84 张真实加密清单全量回测）：新增成本表网格分格快读与单数字神经兜底，彻底消除整表识别卡死（单栏成本表耗时由 ~45 秒降至 ~2.1 秒，提速 22 倍）；成本表屏体尺寸核验率升至 100%（72/72 栏），接收卡/电源/模组/备用模组由 0 识别提升至 63 张稳定命中，补齐报价单双向数量列与 0 值防串价保护，并修复测试链接 /test/ 加载 OCR 引擎自动回退至 ../go/assets135/。'
      ]
    },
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
              + '<ul class="vl146List">' + v.items.map(it=>'<li>' + esc(it) + '</li>').join('') + '</ul>'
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
  Promise.resolve(start103()).finally(()=>{boot103=false;try{paint103();renderSync()}catch{}});
  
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
 field('device','设备名称与型号',src?.name,'text',true)+field('qty','数量',src?.qty,'number')+field('person',who130[kind],edit?src.person:kind==='安装'?r.owner:'')+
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
initAll().then(()=>{const b=document.createElement('button');b.className='btn sm';b.textContent='返回查看';b.id='backRead';b.onclick=()=>{if(syncBusy||syncState.pending102||liteDrawerDraft()||lgEdit||liteProgressDrafts.size||lite05Unsaved||lsStale)return toast('请先保存修改或取消编辑');try{sessionStorage.setItem('pm_v149_ocr_github_test_nav_v1',JSON.stringify(position126()))}catch{}window.leaveUpdate125()};if(typeof window.leaveUpdate125==='function')document.getElementById('btnSync').after(b);return126(window.resumeProject123);window.addEventListener("pagehide",()=>{try{if(localStorage.getItem("pm_v149_ocr_github_test_update_v1"))sessionStorage.setItem("pm_v149_ocr_github_test_nav_v1",JSON.stringify(position126()))}catch{}})});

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



/* ===== v139 自动识别 + 流程自动流转（项目节点强绑凭证 + 独立设备台账快速入账） ===== */
(function(){
  const AF_NODES = [
    { id: 'done',    label: '验收完成', stage: '已完成',       sub: '',     imgKind: 'sign',  fix: false, re: /已完结|项目已完成|验收完毕|验收完成|已验收|验收单|签收完毕|签收完成|完成签收|已签收|签收单|已交接|交接完毕|已签单/ },
    { id: 'fixdone', label: '维修完成', stage: '已完成',       sub: '',     imgKind: 'site',  fix: true,  re: /维修完毕|维修完成|已完成维修|已修复|已恢复|恢复正常|已换新|全部更换完毕|更换完毕|正常使用/ },
    { id: 'repair',  label: '报修维修', stage: '维修',         sub: '',     imgKind: 'site',  fix: true,  re: /报修|维修|返修|返厂|送修|故障|不亮|黑屏|花屏|闪屏|闪烁|跳闸|掉线|损坏|磕碰|缺件|漏发/ },
    { id: 'wait',    label: '安装完毕', stage: '已安装待验收', sub: '',     imgKind: 'site',  fix: false, re: /安装完毕|安装完成|已安装|已上架|已点亮|调试完毕|调试完成|等待验收|安排验收|等甲方签收|今天验收|明天验收|明日验收/ },
    { id: 'ship',    label: '发货出货', stage: '跟进施工',     sub: '施工', imgKind: 'equip', fix: false, re: /已发货|发货|寄出|发出|快递|运单|顺丰|跨越|德邦|京东物流|SF\d{8,}|KY\d{8,}|JD\w{8,}/i },
    { id: 'work',    label: '进场施工', stage: '跟进施工',     sub: '施工', imgKind: 'site',  fix: false, re: /进场|施工|到现场|安装中|今日安装|安排安装|装屏|现场安装|开工/ },
    { id: 'follow',  label: '日常跟进', stage: '跟进施工',     sub: '跟进', imgKind: 'site',  fix: false, re: /.*/ }
  ];

  const AF_CARRIERS = [
    ['顺丰', /顺丰|\bSF[0-9A-Z]{8,16}\b/i],
    ['跨越', /跨越|\bKY[0-9A-Z]{8,16}\b/i],
    ['京东', /京东|\bJD[0-9A-Z]{8,18}\b/i],
    ['德邦', /德邦|\bDPK[0-9A-Z]{8,16}\b/i],
    ['圆通', /圆通|\bYT[0-9A-Z]{8,16}\b/i],
    ['中通', /中通|\b7[0-9]{13}\b/],
    ['韵达', /韵达/],
    ['申通', /申通/],
    ['极兔', /极兔|\bJT[0-9A-Z]{8,16}\b/i],
    ['EMS',  /\bEMS\b|邮政/i],
    ['安能', /安能/]
  ];

  function afParseDate(raw){
    const s = String(raw || '').normalize('NFKC');
    const base = new Date(todayStr() + 'T12:00:00');
    const fmt = d => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
    const iso = s.match(/\b(20\d{2})[年./-](\d{1,2})[月./-](\d{1,2})[日号]?\b/);
    if(iso){
      const d = new Date(+iso[1], +iso[2] - 1, +iso[3]);
      if(d.getMonth() === +iso[2] - 1 && d.getDate() === +iso[3]) return fmt(d);
    }
    const md = s.match(/(?:^|[^A-Za-z\d.])(\d{1,2})\s*[月./-]\s*(\d{1,2})\s*[日号]?(?!\d)/);
    if(md && +md[1] >= 1 && +md[1] <= 12 && +md[2] >= 1 && +md[2] <= 31){
      const y = base.getFullYear();
      const d = new Date(y, +md[1] - 1, +md[2]);
      if(d.getMonth() === +md[1] - 1 && d.getDate() === +md[2]) return fmt(d);
    }
    if(/前天/.test(s)){ base.setDate(base.getDate() - 2); return fmt(base); }
    if(/昨天|昨日/.test(s)){ base.setDate(base.getDate() - 1); return fmt(base); }
    if(/明天|明日/.test(s)){ base.setDate(base.getDate() + 1); return fmt(base); }
    if(/后天/.test(s)){ base.setDate(base.getDate() + 2); return fmt(base); }
    return todayStr();
  }

  function afParseLogistics(raw){
    const s = String(raw || '').normalize('NFKC');
    let carrier = '';
    for(const [name, re] of AF_CARRIERS){
      if(re.test(s)){ carrier = name; break; }
    }
    const bills = [];
    const prefixed = s.match(/\b(?:SF|KY|JD|YT|JT|DPK|STO|ZTO|YD|EMS)[0-9A-Z]{8,18}\b/gi) || [];
    prefixed.forEach(b => { const u = b.toUpperCase(); if(!bills.includes(u)) bills.push(u); });
    const labeled = [...s.matchAll(/(?:快递单号|物流单号|运单号|单号|寄回单号|返修单号)\s*[:：#]?\s*([A-Z0-9-]{8,22})/gi)];
    labeled.forEach(m => {
      const u = m[1].toUpperCase();
      if(/\d{6,}/.test(u) && !/^1[3-9]\d{9}$/.test(u) && !bills.includes(u)) bills.push(u);
    });
    if(!bills.length){
      const bare = s.match(/(?:^|[^\d])([0-9]{12,18})(?!\d)/g) || [];
      bare.forEach(m => {
        const u = m.replace(/\D/g, '');
        if(u.length >= 12 && !/^1[3-9]\d{9}$/.test(u) && !bills.includes(u)) bills.push(u);
      });
    }
    let waybill = bills[0] || '', returnWaybill = '';
    const retM = s.match(/(?:寄回单号|返修单号|退回单号)\s*[:：#]?\s*([A-Z0-9-]{8,22})/i);
    if(retM){
      returnWaybill = retM[1].toUpperCase();
      if(waybill === returnWaybill) waybill = bills.find(b => b !== returnWaybill) || '';
    } else if(bills.length >= 2 && /寄回|返修|退回/.test(s)){
      returnWaybill = bills[1];
    }
    return { carrier, waybill, returnWaybill };
  }

  function afMatchProjects(raw){
    const text = String(raw || '').normalize('NFKC').trim();
    if(!text || !Array.isArray(DATA) || !DATA.length) return [];
    const low = text.toLowerCase();
    const normLow = normName(text);
    const scored = [];
    for(const r of DATA){
      let score = 0;
      const pName = String(r.proj || '').trim();
      const pNorm = normName(pName);
      if(pName && pName.length >= 2 && low.includes(pName.toLowerCase())) score += 100 + pName.length;
      else if(pNorm && pNorm.length >= 2 && normLow.includes(pNorm)) score += 90 + pNorm.length;
      else if(pNorm && pNorm.length >= 4){
        // 拆词匹配（例如城市+门店关键词）
        const tokens = pName.split(/[\s·\-_/()（）]+/).filter(t => t.length >= 2);
        let hitLen = 0;
        for(const t of tokens){
          if(low.includes(t.toLowerCase())){ score += 22 + t.length * 2; hitLen += t.length; }
        }
        if(hitLen < 2 && pNorm.length >= 4){
          // 4字以上做2字滑动窗口
          let hits = 0;
          for(let i = 0; i <= pNorm.length - 2; i += 2){
            if(normLow.includes(pNorm.slice(i, i + 2))) hits++;
          }
          if(hits >= 2) score += hits * 14;
        }
      }
      const noStr = String(r.noLabel || r.no || '').trim();
      if(noStr && new RegExp('(?:^|[^\\dA-Z])' + noStr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:$|[^\\dA-Z])', 'i').test(text)) score += 35;
      if(r.city && text.includes(r.city)) score += 12;
      if(r.brand && r.brand.length >= 2 && low.includes(r.brand.toLowerCase())) score += 8;
      if(score >= 22) scored.push({ r, score });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 5);
  }

  function afParseProjectMsg(raw, lockedKey){
    const text = String(raw || '').normalize('NFKC').trim();
    const date = afParseDate(text);
    const logi = afParseLogistics(text);
    const cands = afMatchProjects(text);
    const projectKey = lockedKey || (cands[0] ? cands[0].r.k : '');
    let node = AF_NODES[AF_NODES.length - 1];
    const hasNeg = typeof NEG_CONSTRUCTION !== 'undefined' && NEG_CONSTRUCTION.test(text);
    for(const n of AF_NODES){
      if(n.id === 'follow') continue;
      if(!n.re.test(text)) continue;
      if((n.id === 'work' || n.id === 'ship') && hasNeg) continue;
      node = n;
      break;
    }
    const cleanText = text.replace(/\r\n/g, '\n').replace(/\n{2,}/g, '\n').trim();
    return { date, projectKey, cands, node, logi, text: cleanText };
  }

  // 微信转发的八列记录，按列保留小数型号和收件地址。
  function columns141(text){
    const cells=text.trim().replace(/^\||\|$/g,'').split(/[|\t]/).map(x=>x.trim());
    if(cells.length!==8)return null;
    const [date,type,proj,party,model,bill,addr,qty]=cells;
    if(!/^((20\d\d)[年./-])?\d{1,2}[月./-]\d{1,2}[日号]?$/.test(date)||
       !/^(进货|入库|进货\/入库|出货|正常出货|返修|返修收货|维修出货)$/.test(type)||
       !model||!/^\d+(?:\.\d+)?\s*(台|套|张|块|件|个|箱|片|只|条|米|pcs)?$/i.test(qty))return null;
    return {date,type,proj,party,model,bill,addr,qty};
  }
  function afParseLedgerMsg(raw){
    const text = String(raw || '').normalize('NFKC').trim();
    const date = afParseDate(text);
    const logi = afParseLogistics(text);

    // 1. 判定 4 大核心流水类型
    let kind = '正常出货';
    if(/修好|修复|维修出货|维修发出|维修寄出|换新寄出|发回客户|修完寄/.test(text)) kind = '维修出货';
    else if(/返修|坏件|故障件|退回检测|退回维修|客户寄回|寄回维修|返厂|返修收货/.test(text)) kind = '返修收货';
    else if(/进货|采购|入库|到仓|补货|仓库收货|供应商发来|到货入库/.test(text)) kind = '进货/入库';
    else if(/出货|发货|寄出|发往|发出|顺丰|跨越|快递/.test(text)) kind = '正常出货';

    const cols=columns141(text);
    if(cols){
      const freight=afParseLogistics(cols.bill);
      return {kind:({'返修':'返修收货','出货':'正常出货','入库':'进货/入库','进货':'进货/入库'})[cols.type]||cols.type,date:afParseDate(cols.date),party:cols.party,proj:cols.proj,addr:cols.addr,
        items:[{name:cols.model,qty:cols.qty}],waybill:cols.bill,returnWaybill:'',
        carrier:/^SF/i.test(cols.bill)?'顺丰':freight.carrier,cands:afMatchProjects(cols.proj),note:''};
    }
    // 2. 提取字段（往来方、去向/客户、地址）
    const pick = re => { const m = text.match(re); return m ? m[1].trim().replace(/[，,；;。]+$/, '') : ''; };
    const party = pick(/(?:往来方|供应商|维修方|发货方|厂家|收件人|收货人|联系人)\s*[:：]\s*([^\n，,；;\s]+)/) ||
                  pick(/(?:发给|寄给|发往|寄往|来自|由)\s*([\u4e00-\u9fffA-Za-z0-9()（）]{2,20})(?:[，,；;\s]|$)/);
    const proj  = pick(/(?:去向|客户|门店|项目|用途)\s*[:：]\s*([^\n，,；;\s]+)/);
    const addr  = pick(/(?:收发地址|收货地址|发货地址|寄回地址|地址)\s*[:：]\s*([^\n]+)/);

    // 3. 提取设备明细 + 数量（支持多行/逗号/空格混排，如「12月20日 顺丰 SFxxx 发往上海 P2.5 LED模组 16块，5V电源 4台 往来方：华创」）
    const items = [];
    const seen = new Set();
    const addItem = (name, qty) => {
      let n = String(name || '').trim()
        .replace(/^[\d.、\-•*·\s]+/, '')
        .replace(/^(?:设备|型号|名称|配件|物料|清单)\s*[:：]\s*/, '')
        .replace(/^(?:(?:今天|昨天|明天|今日|昨日|明日|发往|寄往|发给|寄给|发出|寄出|客户寄回|返修收货|维修出货|正常出货|进货|入库|返修|维修|出货|发货|顺丰|跨越|京东|德邦|圆通|中通|韵达|申通|极兔|EMS)\s*)+/gi, '')
        .replace(/[，,；;。]+$/, '').trim();
      const q = String(qty || '').trim();
      if(!n || n.length < 2 || /^(?:日期|时间|单号|快递|物流|地址|电话|手机|往来方|备注|联系人)$/.test(n)) return;
      const key = n + '|' + q;
      if(seen.has(key)) return;
      seen.add(key);
      items.push({ name: n.slice(0, 120), qty: q || '1' });
    };

    const explicitModel = pick(/(?:设备|型号|设备型号|名称|货品|物料)\s*[:：]\s*([^\n，,；;]+)/);
    const explicitQty   = pick(/(?:数量|共|合计|总数)\s*[:：]?\s*(\d+(?:\.\d+)?\s*(?:块|台|套|张|个|箱|米|根|条|件|组|pcs)?)/i);
    if(explicitModel) addItem(explicitModel, explicitQty || '1');

    // 先剥离显式标签字段、日期、手机号、运单号，避免污染设备名称
    const cleaned = text
      .replace(/(?:往来方|供应商|维修方|发货方|厂家|收件人|收货人|联系人|去向|客户|门店|项目|用途|收发地址|收货地址|发货地址|寄回地址|地址|快递单号|物流单号|运单号|单号|寄回单号|返修单号|备注)\s*[:：]\s*[^\n，,；;]+/g, '，')
      .replace(/\b(?:20\d{2}[年./-])?\d{1,2}[月./-]\d{1,2}[日号]?\b/g, '，')
      .replace(/\b(?:SF|KY|JD|YT|JT|DPK|STO|ZTO|YD|EMS)[0-9A-Z]{8,18}\b/gi, '，')
      .replace(/(?:发往|寄往|发给|寄给)[\u4e00-\u9fffA-Za-z0-9()（）]{2,16}/g, '，')
      .replace(/1[3-9]\d{9}/g, '，');

    const segs = cleaned.split(/[\n,，;；、]+/).map(s => s.trim()).filter(Boolean);
    for(const seg of segs){
      const pairs = [...seg.matchAll(/([A-Za-z0-9\u4e00-\u9fff.\-+/_]+(?:\s+[A-Za-z0-9\u4e00-\u9fff.\-+/_]{1,16})?)\s*(?:[*×xX]\s*|\s+)(\d+(?:\.\d+)?\s*(?:块|台|套|张|个|箱|米|根|条|件|组|片|把|只|pcs))/gi)];
      if(pairs.length){
        for(const p of pairs) addItem(p[1], p[2]);
        continue;
      }
      const m2 = seg.match(/^((?:P\d(?:\.\d+)?|LED|COB|SMD|GOB|TB\d+|TU\d+|VX\d+|MCTRL|诺瓦|凯莱|明微|创联|荣电|接收卡|发送卡|播放盒|处理器|电源|模组|箱体|单元板|网线|航空箱)[^\d\n]{0,24}?)\s*[*×xX]?\s*(\d+(?:\.\d+)?\s*(?:块|台|套|张|个|箱|米|根|条|件|组|片)?)$/i);
      if(m2) addItem(m2[1], m2[2]);
    }
    if(!items.length){
      const fallbackModel = segs.find(x => x.length >= 2);
      if(fallbackModel) addItem(fallbackModel.slice(0, 48), explicitQty || '1');
    }

    const cands = afMatchProjects(text);
    return {
      date,
      kind,
      items: items.length ? items : [{ name: '', qty: '1' }],
      carrier: logi.carrier,
      waybill: logi.waybill,
      returnWaybill: logi.returnWaybill,
      party,
      proj,
      addr,
      note: text.length > 260 ? text.slice(0, 260) : text,
      cands
    };
  }

  function split141(value){
    const tabular=value.split(/\r?\n/).map(x=>x.trim()).filter(x=>x&&!/^[|:\s-]+$/.test(x));
    if(tabular.length&&tabular.every(x=>columns141(x.normalize('NFKC'))))return tabular;
    const parts=value.replace(/\r/g,'').split(/\n[ \t]*\n+|^\s*[-—]{3,}\s*$/m).map(x=>x.trim()).filter(Boolean);
    const complete=line=>/(?:\d+\s*(?:台|套|张|块|件|个|箱|片|只|条|米|pcs))/i.test(line)&&!!afParseLogistics(line).waybill;
    return parts.flatMap(part=>{
      const lines=part.split('\n').map(x=>x.trim()).filter(Boolean);
      return lines.length>1&&lines.every(complete)?lines:[part];
    });
  }
  function clean141(text){
    if(columns141(text.normalize("NFKC")))return text.normalize("NFKC").trim();
    return text.normalize('NFKC').replace(/([一-龥]) +(?=[一-龥])/g,'$1')
      .replace(/^(?:[^\n]{1,22}\s+)?\d{1,2}:\d{2}(?::\d{2})?\s*$/gm,'')
      .replace(/^(?:我|对方|微信用户)[:：]\s*/gm,'')
      .replace(/\bS\s*F\s*((?:\d[ ]*){8,18})/gi,(_,n)=>'SF'+n.replace(/ /g,''))
      .replace(/^(?:[一-龥a-zA-Z0-9_]{1,15})[:：]\s*(?=(?:今天|明天|已发|发货|正常出货|返修|维修出货|入库|客户[:：]|设备[:：]|型号[:：]|顺丰|SF\d))/gm,'')
      .replace(/([A-Za-z]) +(\d)/g,'$1$2').trim()
  }

  window.afParseProjectMsg=afParseProjectMsg;window.afParseLedgerMsg=afParseLedgerMsg;

  window.afFindNodeVouchers = function(r, sigs){
    if(!r || !Array.isArray(sigs) || !sigs.length || typeof IMGX === 'undefined' || !IMGX) return [];
    const keys = [...new Set([r.k, ...(r.aliasKeys || [])])];
    const sigSet = new Set(sigs);
    const found = [], seen = new Set();
    for(const k of keys){
      const bucket = IMGX[k];
      if(!bucket) continue;
      for(const kind of ['sign', 'site', 'equip']){
        for(const o of (bucket[kind] || [])){
          const s = o.sig || ((o.orig || o.name || '') + '|' + (o.size || 0));
          if(sigSet.has(s) && !seen.has(s)){
            seen.add(s);
            found.push({ src: o.data, cap: o.name || '节点凭证' });
          }
        }
      }
    }
    return found;
  };

  window.afNodeVouchersHTML = function(r, x){
    const imgs = window.afFindNodeVouchers(r, x && x.voucherSigs);
    if(!imgs.length) return '';
    return '<div class="afNodeVouchers139">' + imgs.map(im =>
      '<button type="button" class="afNodeVCard139" data-afv-src="' + esc(im.src) + '" data-afv-cap="' + esc(im.cap) + '" title="' + esc(im.cap) + '">' +
        '<img data-afv-img="' + esc(im.src) + '" alt="' + esc(im.cap) + '" loading="lazy" decoding="async">' +
      '</button>'
    ).join('') + '</div>';
  };

  window.afHydrateNodeVouchers = function(root){
    if(!root) return;
    root.querySelectorAll('img[data-afv-img]').forEach(img => {
      const src = img.dataset.afvImg;
      if(!src || img.dataset.afvDone) return;
      img.dataset.afvDone = '1';
      if(typeof thumb122 === 'function'){
        thumb122(src).then(u => { if(img.isConnected) img.src = u; }).catch(() => { if(img.isConnected) img.src = src; });
      } else {
        img.src = src;
      }
    });
    root.querySelectorAll('button[data-afv-src]').forEach(btn => {
      if(btn.dataset.afvBound) return;
      btn.dataset.afvBound = '1';
      btn.onclick = ev => {
        ev.stopPropagation();
        if(typeof openLB === 'function') openLB(btn.dataset.afvSrc, btn.dataset.afvCap || '节点凭证');
      };
    });
  };

  // Historical node vouchers remain available inside the existing progress view.
  const hydrate=()=>window.afHydrateNodeVouchers(document.getElementById('log135')||document.getElementById('dBody'));
  if(document.body)new MutationObserver(hydrate).observe(document.body,{childList:true,subtree:true});

  // v136 workflow: ordinary forms remain the only entry points.
  const original=(form,k)=>form.querySelector('[data-f="'+k+'"]');
  function fillDraft(form,raw){
    if(!form?.isConnected||form.id!=='lgForm'||!lgEdit||lgEdit.tab!=='devices')return false;
    const text=clean141(raw);
    if(!text)return false;
    if(split141(text).length>1){toast('检测到多笔记录，请逐笔粘贴到原台账表单');return false}
    const v=afParseLedgerMsg(text);
    const cols=columns141(text);
    const hasQty=!!cols||/\d+(?:\.\d+)?\s*(?:台|套|张|块|件|个|箱|片|只|条|米|pcs)/i.test(text);
    const hasKind=/进货|采购|入库|到仓|出货|发货|寄出|返修|返厂|维修出货|寄回|修好/.test(text);
    if(!cols&&!hasQty&&!v.waybill&&!v.returnWaybill&&!v.addr)return false;
    let n=0;
    const set=(k,value,replace=false)=>{
      const el=original(form,k);
      if(el&&value&&(replace||!el.value.trim())){
        el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}));n++;
      }
    };
    if(lgEdit.isNew&&hasKind&&['出货','正常出货'].includes(original(form,'kind')?.value))set('kind',v.kind,true);
    if(lgEdit.isNew&&original(form,'date')?.value===todayStr()&&/(?:20\d{2}[年./-])?\d{1,2}[月./-]\d{1,2}[日号]?|今天|今日|昨天|昨日|前天/.test(text))set('date',v.date,true);
    set('proj',v.proj);set('party',v.party);set('rc412Carrier',v.carrier);set('waybill',v.waybill);set('returnWaybill',v.returnWaybill);set('addr',v.addr);
    const host=form.querySelector('#rc414Rows');
    if(hasQty&&host&&v.items.some(i=>i.name&&i.qty)){
      const rows=[...host.querySelectorAll('.rc414EditItem')];
      if(rows.length===1&&!rows[0].dataset.rc412Ref&&!rows[0].querySelector('[data-rc414-name]').value.trim()&&!rows[0].querySelector('[data-rc414-qty]').value.trim()){
        host.innerHTML=v.items.filter(i=>i.name&&i.qty).map(rc414ItemHTML).join('');n++;
        host.querySelector('[data-rc414-name]')?.dispatchEvent(new Event('input',{bubbles:true}));
      }
    }
    if(n){lgEdit.draft=lgReadForm();toast('已填入识别内容，请核对后保存')}
    return n>0;
  }
  function imageFiles(dt){
    return [...(dt?.items||[])].filter(x=>x.kind==='file'&&/^image\//.test(x.type)).map(x=>x.getAsFile()).filter(Boolean);
  }
  const running=new WeakSet();
  window.pmRecognizeImages143=async(files,target,extra='')=>{
    if(!target?.isConnected||running.has(target))return;
    running.add(target);
    const pieces=[extra], seen=new Set();let failures=0;
    // Busy recognition never writes to the store. Canceling/remounting the form discards the result.
    const save=target.id==='lgForm'?target.querySelector('[data-lgsave]'):null;
    if(save)save.disabled=true;
    toast('正在本机读取图片文字…');
    try{
      for(const file of files){
        if(!target.isConnected)return;
        try{
          const digest=crypto.subtle?Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer()))).join(','):'';
          if(digest&&seen.has(digest))continue;
          if(digest)seen.add(digest);
          const value=await window.Screen135.readChat141(file);if(value?.trim())pieces.push(clean141(value));else failures++;
        }catch{failures++}
      }
      if(!target.isConnected)return;
      const raw=pieces.filter(Boolean).join('\n');
      if(raw){
        if(target.id==='nText'){
          // Never replace edits made while OCR was running.
          target.value=[target.value.trim(),raw].filter(Boolean).join('\n');
          target.dispatchEvent(new Event('input',{bubbles:true}));
          toast('已提取图片文字，请核对后记录进展');
        }else if(!fillDraft(target,raw))toast('未发现可直接填写的字段，请手动核对');
      }
      if(failures)toast(failures+' 张图片未能识别，原有内容已保留');
    }finally{running.delete(target);if(save&&save.isConnected)save.disabled=false}
  };
  document.addEventListener('paste',e=>{
    const target=e.target;
    if(!(target instanceof HTMLElement))return;
    const form=target.closest('#lgForm');
    const progress=target.id==='nText'?target:null;
    if(!form&&!progress)return;
    if(typeof can130!=='undefined'&&!can130)return;
    const files=imageFiles(e.clipboardData),raw=e.clipboardData?.getData('text/plain')||'';
    if(files.length){
      e.preventDefault();e.stopImmediatePropagation();
      window.pmRecognizeImages143(files,form||progress,raw);return;
    }
    if(!form||!raw)return;
    // Single plain values retain native paste, including direct waybill paste.
    if(!columns141(raw.normalize('NFKC'))&&!/[\n\t|]/.test(raw)&&!(/\d+\s*(?:台|套|张|块|件|箱|片|只)/.test(raw)&&/顺丰|快递|发货|出货|返修|入库|SF\d/i.test(raw)))return;
    if(split141(clean141(raw)).length>1){e.preventDefault();e.stopImmediatePropagation();toast('检测到多笔记录，请逐笔粘贴');return;}
    if(fillDraft(form,raw)){e.preventDefault();e.stopImmediatePropagation()}
  },true);
})();

