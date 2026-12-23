import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const source=fs.readFileSync('src/app/scripts/08-v139-autoflow.js','utf8');
const listeners={};
let blocked=false, messages=[];
class HTMLElement{}
class Field extends HTMLElement{constructor(value=''){super();this.value=value;}dispatchEvent(){}closest(){return form}}
const fields=Object.fromEntries(['kind','date','proj','party','rc412Carrier','waybill','returnWaybill','addr'].map(k=>[k,new Field(k==='kind'?'正常出货':k==='date'?'2026-12-23':'')]));
const form={id:'lgForm',isConnected:true,querySelector(s){const match=s.match(/data-f="([^"]+)"/);return match?fields[match[1]]:null}};
let rows=[{name:'',qty:''}];
const host={querySelectorAll(){return [{dataset:{},querySelector(s){return new Field('')}}]},set innerHTML(s){rows=[s]},querySelector(){return new Field()}};
const orig=form.querySelector.bind(form);form.querySelector=s=>s==='#rc414Rows'?host:orig(s);
const sandbox={window:{},document:{addEventListener:(k,v)=>listeners[k]=v},HTMLElement,Event:class{},DATA:[],todayStr:()=> '2026-12-23',normName:s=>s.replace(/\s/g,''),lgEdit:{tab:'devices',isNew:true},toast:s=>messages.push(s),lgReadForm:()=>({}),rc414ItemHTML:i=>JSON.stringify(i)};
vm.runInNewContext(source,sandbox);
const parse=sandbox.window.afParseLedgerMsg;
let raw='12月14日\t返修\t测试门店\t测试往来方\tR1.56\tSF123456789012\t测试地址\t1张';
let v=parse(raw);assert.equal(v.kind,'返修收货');assert.equal(v.items[0].name,'R1.56');assert.equal(v.items[0].qty,'1张');assert.equal(v.waybill,'SF123456789012');
const paste=raw=>{blocked=false;listeners.paste({target:fields.party,clipboardData:{items:[],getData:()=>raw},preventDefault(){blocked=true},stopImmediatePropagation(){}})};
paste(raw);assert.equal(blocked,true);assert.equal(fields.kind.value,'返修收货');assert.equal(fields.waybill.value,'SF123456789012');assert.match(rows[0],/R1.56/);assert.equal(fields.addr.value,'测试地址');
fields.party.value='手动填写';paste(raw.replace('测试往来方','另外一方'));assert.equal(fields.party.value,'手动填写');
paste('简单文本');assert.equal(blocked,false);
paste(raw+'\n'+raw);assert.equal(blocked,true);assert.match(messages.at(-1),/多笔/);
assert.ok(!source.includes('afOpenModal'));assert.ok(!source.includes('btnAutoFlow139'));assert.ok(!fs.existsSync('src/app/scripts/09-v140-mobile-polish.js'));
for(const n of ['01-base-core.css','02-workbench-detail.css','03-ledger-config.css','04-mobile-sync.css','05-v130-v136-features.css'])assert.ok(fs.existsSync('src/app/styles/'+n));
console.log('通过：八列返修识别、直接填草稿、保留手填值、普通粘贴不拦截、多笔单据防混合、无显式识别入口。');
