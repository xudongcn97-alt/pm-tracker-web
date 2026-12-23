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
