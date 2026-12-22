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

  function afDetectMode(raw){
    const s = String(raw || '');
    const ledgerScore = (/进货|入库|出货|返修收货|维修出货|寄回单号|顺丰|跨越|德邦|模组|电源|接收卡|发送卡|播放盒|箱体|数量|\d+\s*(?:块|台|套|箱|张)/.test(s) ? 2 : 0) + (/\b(?:SF|KY|JD|YT|JT|DPK)\d{8,}/i.test(s) ? 1 : 0);
    const projScore = (/验收|签收|进场|施工|点亮|调试|装屏|总包|项目|门店|报修|黑屏|花屏/.test(s) ? 2 : 0) + (afMatchProjects(s).length ? 2 : 0);
    return ledgerScore > projScore ? 'ledger' : 'project';
  }

  /* ---------- 节点强绑凭证在时间线上的查找与渲染（编辑端/访客端同口径） ---------- */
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

  /* ---------- 智能识别弹窗 UI 与交互 ---------- */
  let afFiles = [];
  let afMode = 'project';
  let afLockedProjectKey = '';
  let afParsedProj = null;
  let afParsedLedger = null;

  let session141=0, pending141=[], saving141=false;
  // Split only at explicit separators or independently identifiable shipments.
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
  async function scan141(files,extra=''){
    const dlg=document.getElementById('afModal139'),raw=dlg.querySelector('#afRaw139');
    const state=dlg.querySelector('#scanState141'),btn=dlg.querySelector('#scan141');
    if(btn.disabled||!dlg.open)return;
    const session=session141,lines=[extra];let failed=0;
    btn.disabled=true;dlg.querySelector('#afResult139').inert=true;
    dlg.querySelector('#afFootActs139').inert=true;
    try{
      for(const [i,file] of Array.from(files).entries()){
        if(session!==session141||!dlg.open)return;
        state.textContent='本机识别中 '+(i+1)+' / '+files.length;
        try{const t=await window.Screen135.readChat141(file);if(t)lines.push(t);else failed++}catch{failed++}
      }
      if(session!==session141||!dlg.open)return;
      const additions=lines.map(t=>clean141(t).replace(/\n\s*\n/g,'\n')).filter(Boolean);
      if(additions.length){
        const sources=[raw.value.trim(),...additions].filter(Boolean);
        const perBill=afMode==='ledger'&&sources.every(t=>afParseLogistics(t).waybill&&/\d+\s*(台|套|张|块|件|个|箱|片|只|条|米)/.test(t));
        raw.value=sources.join(perBill?'\n\n':'\n');
        raw.dispatchEvent(new Event('input'));
      }
      state.textContent=(failed?failed+' 张未识别，请粘贴文字。':'')+(additions.length?'已合并，请核对型号、数量和单号。':failed?'':'未发现新文字。');
    }finally{if(session===session141){btn.disabled=false;dlg.querySelector('#afResult139').inert=false;dlg.querySelector('#afFootActs139').inert=false}}
  }
  function ensureModal(){
    let dlg = document.getElementById('afModal139');
    if(dlg) return dlg;
    dlg = document.createElement('dialog');
    dlg.id = 'afModal139';
    dlg.className = 'afModal139';
    dlg.innerHTML =
      '<div class="afWrap139">' +
        '<header class="afHead139">' +
          '<h3>快速识别</h3>' +
          '<div class="afTabs139" role="tablist">' +
            '<button type="button" role="tab" data-afmode="project" aria-selected="true">项目进度</button>' +
            '<button type="button" role="tab" data-afmode="ledger" aria-selected="false">设备台账</button>' +
          '</div>' +
          '<button type="button" class="afClose139" id="afClose139" aria-label="关闭">×</button>' +
        '</header>' +
        '<div class="afBody139">' +
          '<div class="afInputBox139">' +
            '<label for="afRaw139"><span>微信消息与单据</span><small>同一笔可换行，多笔用空行隔开</small></label>' +
            '<textarea id="afRaw139" placeholder="粘贴聊天记录，或从下方导入截图。可直接修改识别文字。"></textarea>' +
          '</div>' +
          '<div class="scan141"><button type="button" class="btn" id="scan141">识别图片</button><span id="scanState141" role="status"></span></div>' +
          '<div id="batch141" role="status" hidden></div>' +
          '<div class="afDrop139"   id="afDrop139">' +
            '<div class="afDropHead139">' +
              '<span>附凭证（选填） <small id="afDropHint139">将直接绑定到当前节点 / 台账记录</small></span>' +
              '<button type="button" class="btn sm" id="afPickImg139">＋ 添加凭证</button>' +
            '</div>' +
            '<div class="afThumbs139" id="afThumbs139"><span class="lgVoucherEmpty138">拖入此处添加凭证</span></div>' +
          '</div>' +
          '<div class="afResult139" id="afResult139"></div>' +
        '</div>' +
        '<footer class="afFoot139">' +
          '<span class="afStatus139" id="afStatus139"></span>' +
          '<div class="afFootActs139" id="afFootActs139"></div>' +
        '</footer>' +
      '</div>';
    document.body.appendChild(dlg);

    dlg.addEventListener('cancel',e=>{if(saving141)e.preventDefault()});
    dlg.querySelector('#afClose139').onclick = () => dlg.close();
    dlg.addEventListener('close', () => { afFiles = []; afLockedProjectKey = ''; });
    dlg.querySelectorAll('[data-afmode]').forEach(btn => {
      btn.onclick = () => {
        rawEl.dataset.afAutoMode='0';
        afMode = btn.dataset.afmode;
        syncTabs();
        reparseAndRender();
      };
    });
    const rawEl = dlg.querySelector('#afRaw139');
    dlg.querySelector('#scan141').onclick=()=>{const epoch=session141;pickImages(files=>{if(epoch===session141)scan141(files)})};
    rawEl.addEventListener('input', () => {
      if(!afLockedProjectKey && rawEl.dataset.afAutoMode === '1' && rawEl.value.trim().length >= 6){
        afMode = afDetectMode(rawEl.value);
        syncTabs();
      }
      reparseAndRender();
    });
    dlg.querySelector('#afPickImg139').onclick = () => {
      pickImages(files => { if(files.length) addModalFiles(files); });
    };
    const drop = dlg.querySelector('#afDrop139');
    let depth = 0;
    drop.addEventListener('dragenter', e => { e.preventDefault(); e.stopPropagation(); depth++; drop.classList.add('drag'); });
    drop.addEventListener('dragover', e => { e.preventDefault(); e.stopPropagation(); drop.classList.add('drag'); });
    drop.addEventListener('dragleave', e => { e.preventDefault(); e.stopPropagation(); depth--; if(depth <= 0){ depth = 0; drop.classList.remove('drag'); } });
    drop.addEventListener('drop', e => {
      e.preventDefault(); e.stopPropagation(); depth = 0; drop.classList.remove('drag');
      const files = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
      if(files.length) addModalFiles(files);
    });
    return dlg;
  }

  function syncTabs(){
    const dlg = document.getElementById('afModal139');
    if(!dlg) return;
    dlg.querySelectorAll('[data-afmode]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.afmode === afMode)));
  }

  async function addModalFiles(files){
    const { ok, errs } = checkFiles(files);
    if(!ok.length){ reportErrs(errs); return; }
    const seen = new Set(afFiles.map(x => x.sig));
    let added = 0;
    for(const f of ok){
      const g = sigOf(f);
      if(seen.has(g)) continue;
      seen.add(g);
      try{
        const o = await shrink(f);
        afFiles.push({
          file: f,
          sig: g,
          name: (f.name || '单据凭证').replace(/\.[^.]+$/, '') || '单据凭证',
          orig: f.__orig || f.name || '单据凭证',
          size: f.size,
          data: o.data
        });
        added++;
      }catch(e){}
    }
    renderThumbs();
    if(added) toast('已加入 ' + added + ' 张凭证图，保存时自动绑定');
  }

  function renderThumbs(){
    const box = document.getElementById('afThumbs139');
    if(!box) return;
    if(!afFiles.length){
      box.innerHTML = '<span class="lgVoucherEmpty138">拖入此处添加凭证</span>';
      return;
    }
    box.innerHTML = afFiles.map((f, i) =>
      '<div class="afThumb139" title="' + esc(f.name) + '">' +
        '<img src="' + esc(f.data) + '" alt="' + esc(f.name) + '">' +
        '<button type="button" data-afrm="' + i + '" aria-label="移除">×</button>' +
      '</div>'
    ).join('');
    box.querySelectorAll('[data-afrm]').forEach(b => {
      b.onclick = () => { afFiles.splice(Number(b.dataset.afrm), 1); renderThumbs(); };
    });
  }

  function reparseAndRender(){
    const dlg = document.getElementById('afModal139');
    if(!dlg) return;
    const manualNote=dlg.querySelector('#note141')?.value||'';
    const raw = clean141(dlg.querySelector('#afRaw139').value || '');
    const resBox = dlg.querySelector('#afResult139');
    const actsBox = dlg.querySelector('#afFootActs139');
    const statusEl = dlg.querySelector('#afStatus139');
    const dropHint = dlg.querySelector('#afDropHint139');

    const batch=dlg.querySelector('#batch141');
    batch.hidden=true;batch.textContent='';
    pending141=[];
    if(afMode === 'project'){
      afParsedProj = afParseProjectMsg(raw, afLockedProjectKey);
      const p = afParsedProj;
      const curProj = DATA.find(r => r.k === p.projectKey) || null;
      const projOpts = DATA.slice().sort((a, b) => String(a.proj).localeCompare(String(b.proj), 'zh-CN')).map(r =>
        '<option value="' + esc(r.k) + '"' + (r.k === p.projectKey ? ' selected' : '') + '>' + esc((r.noLabel || r.no || '') + ' · ' + r.proj + (r.city ? ' · ' + r.city : '')) + '</option>'
      ).join('');
      const candHtml = p.cands.length ? '<div class="afCands139">' + p.cands.slice(0, 3).map(c =>
        '<button type="button" class="afCandBtn139' + (c.r.k === p.projectKey ? ' on' : '') + '" data-afcand="' + esc(c.r.k) + '">' + esc(c.r.proj) + '</button>'
      ).join('') + '</div>' : '';

      if(dropHint) dropHint.textContent = '强绑到此项目节点 · 自动归类「' + (KIND_NAME[p.node.imgKind] || '现场记录') + '」';

      const curStage = curProj ? (curProj.stage + (curProj.sub ? ' · ' + curProj.sub : '')) : '未选项目';
      const nextStage = p.node.stage + (p.node.sub ? ' · ' + p.node.sub : '');
      const isOverride = !!(curProj && curProj.override);

      resBox.innerHTML =
        '<div class="afGrid139">' +
          '<label class="afField139 span2"><span>匹配项目</span><select id="afProjSel"><option value="">请选择项目…</option>' + projOpts + '</select>' + candHtml + '</label>' +
          '<label class="afField139"><span>识别节点</span><select id="afNodeSel">' +
            AF_NODES.map(n => '<option value="' + n.id + '"' + (n.id === p.node.id ? ' selected' : '') + '>' + esc(n.label) + '（→ ' + esc(n.stage) + '）</option>').join('') +
          '</select></label>' +
          '<label class="afField139"><span>发生日期</span><input type="date" id="afDateInp" value="' + esc(p.date) + '"></label>' +
          '<label class="afField139"><span>凭证归类</span><select id="afImgKindSel">' +
            [['sign','验收单'],['site','现场记录'],['equip','设备清单']].map(([k, l]) => '<option value="' + k + '"' + (k === p.node.imgKind ? ' selected' : '') + '>' + l + '</option>').join('') +
          '</select></label>' +
          '<label class="afField139"><span>维修标记</span><select id="afFixSel"><option value="0"' + (!p.node.fix ? ' selected' : '') + '>常规节点</option><option value="1"' + (p.node.fix ? ' selected' : '') + '>标记为维修节点</option></select></label>' +
          '<label class="afField139 span2"><span>写入的进展内容</span><textarea id="afTextOut" rows="2">' + esc(p.text) + '</textarea></label>' +
        '</div>' +
        '<div class="afFlowBar139">' +
          '<span class="afFlowPath139">阶段流转：' + esc(curStage) + ' → <b>' + esc(nextStage) + '</b></span>' +
          '<label class="afFlowChk139"><input type="checkbox" id="afAutoStage" checked> ' + (isOverride ? '解除人工锁并同步推进阶段' : '写入后自动流转阶段') + '</label>' +
        '</div>';

      resBox.querySelectorAll('[data-afcand]').forEach(b => {
        b.onclick = () => {
          afLockedProjectKey = b.dataset.afcand;
          reparseAndRender();
        };
      });
      resBox.querySelector('#afProjSel').onchange = e => {
        afLockedProjectKey = e.target.value;
        reparseAndRender();
      };
      resBox.querySelector('#afNodeSel').onchange = e => {
        const picked = AF_NODES.find(n => n.id === e.target.value);
        if(!picked) return;
        const imgSel = resBox.querySelector('#afImgKindSel');
        const fixSel = resBox.querySelector('#afFixSel');
        if(imgSel) imgSel.value = picked.imgKind;
        if(fixSel) fixSel.value = picked.fix ? '1' : '0';
        const pathEl = resBox.querySelector('.afFlowPath139 b');
        if(pathEl) pathEl.textContent = picked.stage + (picked.sub ? ' · ' + picked.sub : '');
      };

      statusEl.textContent = curProj ? ('目标：' + curProj.proj + (p.logi.waybill ? ' · 单号 ' + p.logi.waybill : '')) : '请先选择目标项目';
      actsBox.innerHTML =
        '<button type="button" class="btn sm ghost" id="afCancelBtn">取消</button>' +
        '<button type="button" class="btn sm primary" id="afCommitProj">确认写入并推进</button>';
      actsBox.querySelector('#afCancelBtn').onclick = () => dlg.close();
      actsBox.querySelector('#afCommitProj').onclick = commitProjectAutoFlow;
    } else {
      const chunks=split141(dlg.querySelector('#afRaw139').value);
      pending141=chunks.slice(1);
      afParsedLedger = afParseLedgerMsg(clean141(chunks[0]||''));
      if(pending141.length){
        batch.hidden=false;
        const first=afParsedLedger;
        batch.textContent='共 '+chunks.length+' 笔 · 当前 '+(first.proj||first.party||'第 1 笔')+' · 凭证仅附本笔';
        const input=dlg.querySelector('#afRaw139');
        if(input.selectionStart===input.value.length)requestAnimationFrame(()=>{input.scrollTop=0});
      }
      const l = afParsedLedger;
      if(dropHint) dropHint.textContent = '直接强绑到此条独立设备台账（不挂钩项目）';
      const projOpts = DATA.slice().sort((a, b) => String(a.proj).localeCompare(String(b.proj), 'zh-CN')).map(r =>
        '<option value="' + esc(liteRef(r)) + '">' + esc((r.noLabel || r.no || '') + ' · ' + r.proj) + '</option>'
      ).join('');
      const itemSummary = l.items.map(i => i.name + (i.qty ? ' × ' + i.qty : '')).join('\n');

      resBox.innerHTML =
        '<div class="afGrid139">' +
          '<label class="afField139"><span>流水类型</span><select id="afLgKind">' +
            LG_CORE_KINDS.map(k => '<option' + (k === l.kind ? ' selected' : '') + '>' + esc(k) + '</option>').join('') +
          '</select></label>' +
          '<label class="afField139"><span>发生日期</span><input type="date" id="afLgDate" value="' + esc(l.date) + '"></label>' +
          '<label class="afField139 span2"><span>设备明细（每行一项：型号 × 数量）</span><textarea id="afLgItems" rows="2">' + esc(itemSummary) + '</textarea></label>' +
          '<label class="afField139"><span>快递公司</span><input id="afLgCarrier" value="' + esc(l.carrier) + '" placeholder="如 顺丰 / 跨越"></label>' +
          '<label class="afField139"><span>快递单号</span><input id="afLgBill" value="' + esc(l.waybill) + '" placeholder="自动识别单号"></label>' +
          '<label class="afField139"><span>往来方</span><input id="afLgParty" value="' + esc(l.party) + '" placeholder="供应商 / 客户 / 维修方"></label>' +
          '<label class="afField139"><span>去向 / 客户（选填）</span><input id="afLgProj" value="' + esc(l.proj) + '" placeholder="留空也可以"></label>' +
          '<label class="afField139 span2"><span>收发地址（选填）</span><input id="afLgAddr" value="' + esc(l.addr) + '"></label>' +
          '<label class="afField139 span2"><span>备注（原聊天不自动保存）</span><input id="note141"></label><details class="lgOptProj138 span2"><summary>关联项目（纯选填 · 留空即为独立设备台账）</summary>' +
            '<label class="afField139"><select id="afLgOptProj"><option value="__none" selected>不关联项目（独立设备台账）</option>' + projOpts + '</select></label>' +
          '</details>' +
        '</div>';

      dlg.querySelector('#note141').value=manualNote;
      if(matchMedia('(max-width:600px)').matches){
        const extra=document.createElement('details');
        extra.className='moreScan141 span2';
        extra.innerHTML='<summary>地址、备注和项目关联</summary>';
        const addr=dlg.querySelector('#afLgAddr');
        const opt=dlg.querySelector('.lgOptProj138');
        addr.closest('label').before(extra);
        extra.append(addr.closest('label'),dlg.querySelector('#note141').closest('label'),opt);
        extra.open=!!(addr.value||manualNote);
      }
      statusEl.textContent = '已识别 ' + l.items.filter(i => i.name).length + ' 项设备' + (l.waybill ? ' · 单号 ' + l.waybill : '');
      actsBox.innerHTML =
        '<button type="button" class="btn sm ghost" id="afCancelBtn">取消</button>' +
        '<button type="button" class="btn sm" id="afFillFormBtn">完整编辑</button>' +
        '<button type="button" class="btn sm primary" id="afCommitLedger">确认入账</button>';
      actsBox.querySelector('#afCancelBtn').onclick = () => dlg.close();
      actsBox.querySelector('#afFillFormBtn').onclick = fillLedgerForm;
      const submit=actsBox.querySelector('#afCommitLedger');
      if(pending141.length){
        submit.textContent='入账并继续';
        actsBox.querySelector('#afFillFormBtn').hidden=true;
      }
      const bill=dlg.querySelector('#afLgBill');
      const status=statusEl.textContent;
      const uncertain=columns141((chunks[0]||'').normalize('NFKC'))?.type==='返修';
      if(uncertain){batch.hidden=false;batch.textContent+=(pending141.length?' · ':'');batch.textContent+='请核对返修方向';}
      function warn(){
        const row={waybill:bill.value,returnWaybill:l.returnWaybill};
        const duplicate=lgDuplicate141(row);
        const repeated=lgBillKey141(row.waybill)&&pending141.some(t=>lgBillKey141(afParseLogistics(clean141(t)).waybill)===lgBillKey141(row.waybill));
        statusEl.textContent=duplicate?'该单号已有记录，请核对':repeated?'后续记录含相同单号':status;
        statusEl.classList.toggle('duplicate141',!!(duplicate||repeated));
      }
      bill.addEventListener('input',warn);warn();
      submit.onclick=async()=>{
        if(saving141)return;
        saving141=true;dlg.querySelector('.afWrap139').inert=true;
        try{await commitLedgerDirect()}finally{saving141=false;dlg.querySelector('.afWrap139').inert=false}
      };
    }
  }

  function parseItemsTextarea(raw){
    const lines = String(raw || '').split('\n').map(s => s.trim()).filter(Boolean);
    const out = [];
    for(const line of lines){
      const m = line.match(/^(.+?)\s*[×xX*]\s*(.+)$/);
      if(m) out.push({ name: m[1].trim(), qty: m[2].trim() || '1' });
      else {
        const m2 = line.match(/^(.+?)\s+(\d+(?:\.\d+)?\s*(?:块|台|套|张|个|箱|米|根|条|件|组|pcs)?)$/i);
        if(m2) out.push({ name: m2[1].trim(), qty: m2[2].trim() });
        else out.push({ name: line, qty: '1' });
      }
    }
    return out;
  }

  async function commitProjectAutoFlow(){
    const dlg = document.getElementById('afModal139');
    if(!dlg) return;
    const pKey = dlg.querySelector('#afProjSel')?.value || '';
    const r = DATA.find(x => x.k === pKey);
    if(!r){ toast('请先选择目标项目'); return; }
    const text = (dlg.querySelector('#afTextOut')?.value || '').trim();
    if(!text){ toast('请填写或粘贴进展内容'); return; }
    const date = dlg.querySelector('#afDateInp')?.value || todayStr();
    const nodeId = dlg.querySelector('#afNodeSel')?.value || 'follow';
    const node = AF_NODES.find(n => n.id === nodeId) || AF_NODES[AF_NODES.length - 1];
    const imgKind = dlg.querySelector('#afImgKindSel')?.value || node.imgKind;
    const isFix = dlg.querySelector('#afFixSel')?.value === '1';
    const autoStage = !!dlg.querySelector('#afAutoStage')?.checked;

    const voucherSigs = [];
    if(afFiles.length){
      for(const f of afFiles){
        try{
          await idbAdd({
            pkey: r.k,
            kind: imgKind,
            name: '[' + node.label + '] ' + f.name,
            orig: f.orig,
            size: f.size,
            sig: f.sig,
            data: f.data,
            ts: Date.now()
          });
          voucherSigs.push(f.sig);
        }catch(e){}
      }
      await reloadImgs();
    }

    const beforeStage = r.stage;
    const entry = { date, text, ts: Date.now(), fix: isFix, nodeTag: node.label };
    if(voucherSigs.length) entry.voucherSigs = voucherSigs;
    (store.logs[r.k] = store.logs[r.k] || []).push(entry);

    if(autoStage){
      if(node.id !== 'follow'){
        // 如果文本自动识别结果已与目标阶段一致，则优先清理人工锁走自然自动识别；否则精准推进到选定节点阶段
        const autoCheck = detectStage([...(r.entries || []), entry]);
        if(autoCheck && autoCheck.stage === node.stage){
          delete store.stage[r.k];
        } else {
          store.stage[r.k] = node.stage;
        }
      } else {
        delete store.stage[r.k];
      }
    }

    if(!saveStore()){
      store.logs[r.k].pop();
      toast('保存失败，请检查存储空间');
      return;
    }
    try{ markSyncDirty(); }catch(e){}
    dlg.close();
    rebuild();
    const updated = DATA.find(x => x.k === r.k);
    if(updated && beforeStage !== '已完成' && updated.stage === '已完成' && typeof burst113 === 'function') burst113();
    render();
    if(updated) rc45Navigate(updated.idx, false, 'progress');
    toast('已写入「' + node.label + '」' + (voucherSigs.length ? '并绑定 ' + voucherSigs.length + ' 张凭证' : '') + (updated && updated.stage !== beforeStage ? ' · 阶段已流转至「' + updated.stage + '」' : ''));
  }

  function readLedgerModal(){
    const dlg = document.getElementById('afModal139');
    const items = parseItemsTextarea(dlg.querySelector('#afLgItems')?.value || '');
    const optProj = dlg.querySelector('#afLgOptProj')?.value || '__none';
    const linked = optProj !== '__none' ? liteByRef(optProj) : null;
    const rawNote = (dlg.querySelector('#note141')?.value || '').trim();
    return {
      date: dlg.querySelector('#afLgDate')?.value || todayStr(),
      kind: dlg.querySelector('#afLgKind')?.value || '正常出货',
      items,
      rc412Carrier: (dlg.querySelector('#afLgCarrier')?.value || '').trim(),
      waybill: (dlg.querySelector('#afLgBill')?.value || '').trim(),
      returnWaybill: (afParsedLedger && afParsedLedger.returnWaybill) || '',
      party: (dlg.querySelector('#afLgParty')?.value || '').trim(),
      proj: (dlg.querySelector('#afLgProj')?.value || '').trim() || (linked ? linked.proj : ''),
      addr: (dlg.querySelector('#afLgAddr')?.value || '').trim(),
      note: rawNote.slice(0, 260),
      projectKey: linked ? liteRef(linked) : '',
      projectUnlinked: linked ? '' : '1'
    };
  }

  async function commitLedgerDirect(){
    const dlg = document.getElementById('afModal139');
    if(!dlg) return;
    const v = readLedgerModal();
    if(!v.items.length || !v.items.some(i => i.name)){ toast('请至少填写一项设备名称与数量'); return; }
    if(!lgAllow141(v))return;
    let newId;
    try{ newId = lgNewRecordId('devices'); }catch(e){ toast(e.message); return; }

    let vCount = 0;
    if(afFiles.length){
      const pkey = lgVoucherKey(newId);
      for(const f of afFiles){
        try{
          await idbAdd({ pkey, kind: 'equip', name: f.name, orig: f.orig, size: f.size, sig: f.sig, data: f.data, ts: Date.now() });
          vCount++;
        }catch(e){}
      }
      await reloadImgs();
    }

    const b = lgBucket('devices', true);
    const row = {
      id: newId,
      ts: Date.now(),
      date: v.date,
      kind: v.kind,
      proj: v.proj,
      party: v.party,
      model: v.items.map(i => i.name).join('；'),
      qty: v.items.map(i => i.qty).join('；'),
      rc412Items: JSON.stringify(v.items),
      rc412Movement: '1',
      rc412Carrier: v.rc412Carrier,
      waybill: v.waybill,
      returnWaybill: v.returnWaybill,
      addr: v.addr,
      note: v.note,
      projectKey: v.projectKey,
      projectUnlinked: v.projectUnlinked
    };
    b.add.unshift(row);
    if(!saveStore()){ b.add.shift(); toast('保存失败，请重试'); return; }
    try{ markSyncDirty(); }catch(e){}
    const remaining=pending141.slice();
    if(!remaining.length)dlg.close();
    ui.view = 'ledger';
    lgTab = 'devices';
    lgFilter = '';
    lgMonth = '';
    lgQ = '';
    lgOpen.clear();
    lgOpen.add(String(newId));
    render();
    if(remaining.length){
      afFiles=[];renderThumbs();
      dlg.querySelector('#note141').value='';
      dlg.querySelector('#afRaw139').value=remaining.join('\n\n');
      dlg.querySelector('#scanState141').textContent='上一笔已保存，继续核对';
      reparseAndRender();dlg.querySelector('.afBody139').scrollTop=0;
    }
    toast('已入账「' + v.kind + '」' + (vCount ? '并绑定 ' + vCount + ' 张单据凭证' : ''));
  }

  function fillLedgerForm(){
    const dlg = document.getElementById('afModal139');
    if(!dlg) return;
    const v = readLedgerModal();
    dlg.close();
    ui.view = 'ledger';
    lgTab = 'devices';
    render();
    lgStartAdd({
      date: v.date,
      kind: v.kind,
      proj: v.proj,
      party: v.party,
      rc412Carrier: v.rc412Carrier,
      waybill: v.waybill,
      returnWaybill: v.returnWaybill,
      addr: v.addr,
      note: v.note,
      model: v.items.map(i => i.name).join('；'),
      qty: v.items.map(i => i.qty).join('；'),
      rc412Items: v.items.length ? JSON.stringify(v.items) : '',
      projectKey: v.projectKey,
      projectUnlinked: v.projectUnlinked
    });
  }

  window.afOpenModal = function(opts = {}){
    if(typeof can130 !== 'undefined' && !can130) return;
    const dlg = ensureModal();
    afFiles = [];
    session141++;
    dlg.querySelector('#afResult139').replaceChildren();
    dlg.querySelector('#scan141').disabled=false;
    dlg.querySelector('#afResult139').inert=dlg.querySelector('#afFootActs139').inert=false;
    dlg.querySelector('#scanState141').textContent='截图仅提取文字，不自动附图';
    afLockedProjectKey = opts.projectKey || '';
    afMode = (opts.mode === 'ledger' || (opts.mode !== 'project' && ui.view === 'ledger' && !afLockedProjectKey)) ? 'ledger' : 'project';
    const rawEl = dlg.querySelector('#afRaw139');
    rawEl.value = opts.text || '';
    rawEl.dataset.afAutoMode = (opts.mode === 'auto' || !opts.mode) ? '1' : '0';
    syncTabs();
    renderThumbs();
    reparseAndRender();
    if(!dlg.open) dlg.showModal();
    requestAnimationFrame(() => rawEl.focus());
  };

  /* 弹窗打开时优先截获 Ctrl+V 图片粘贴 */
  document.addEventListener('paste', async e => {
    const dlg = document.getElementById('afModal139');
    if(!dlg || !dlg.open) return;
    const dt = e.clipboardData;
    if(!dt) return;
    const files = [];
    Array.from(dt.items || []).forEach(it => {
      if(it.kind === 'file' && /^image\//.test(it.type)){
        const f = it.getAsFile();
        if(f) files.push(f);
      }
    });
    if(!files.length) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    await scan141(files,dt.getData('text/plain'));
  }, true);

  /* 挂载入口按钮：顶栏 + 台账快捷栏 + 项目抽屉进展区 */
  function mountTriggers(){
    const newTop = document.getElementById('btnNewTop');
    if(newTop && !document.getElementById('btnAutoFlow139')){
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'btnAutoFlow139';
      btn.className = 'afTriggerBtn139';
      btn.title = '粘贴微信消息或单据，自动识别项目推进或设备台账入账';
      btn.textContent = '⚡ 智能识别';
      btn.onclick = () => window.afOpenModal({ mode: 'auto' });
      newTop.before(btn);
    }
    const qaBar = document.getElementById('lgQuickAdd138');
    if(qaBar && !qaBar.querySelector('[data-af-ledger]')){
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'afTriggerBtn139';
      b.dataset.afLedger = '1';
      b.textContent = '⚡ 粘贴消息快速入账';
      b.onclick = () => window.afOpenModal({ mode: 'ledger' });
      qaBar.appendChild(b);
    }
    const qaTop = document.querySelector('#drawer .qa .qaTop');
    if(qaTop && !qaTop.querySelector('[data-af-proj]')){
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'afTriggerBtn139';
      b.style.height = '26px';
      b.style.fontSize = '12px';
      b.dataset.afProj = '1';
      b.textContent = '⚡ 粘贴识别推进';
      b.onclick = () => window.afOpenModal({ mode: 'project', projectKey: curKey || '' });
      qaTop.appendChild(b);
    }
    const logHost = document.getElementById('log135') || document.getElementById('dBody');
    if(logHost) window.afHydrateNodeVouchers(logHost);
  }

  const mo = new MutationObserver(() => mountTriggers());
  if(document.body) mo.observe(document.body, { childList: true, subtree: true });
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountTriggers);
  else mountTriggers();

  /* 暴露解析函数便于单测与调试 */
  window.afParseProjectMsg = afParseProjectMsg;
  window.afParseLedgerMsg = afParseLedgerMsg;
})();
