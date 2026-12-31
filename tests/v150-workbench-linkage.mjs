// v150 active workflows. Keep older UX and feature specifications separate.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
const read=p=>fs.readFileSync(p,'utf8')
const scripts=fs.readdirSync('src/app/scripts').sort().map(p=>read('src/app/scripts/'+p)).join('\n')
for(const [name,src] of [['editor',scripts],['visitor',read('src/guest/visitor.html')]]){
 const part=(a,b)=>{const i=src.indexOf(a),j=src.indexOf(b,i+1);assert(i>=0&&j>i,a);return src.slice(i,j)}
 assert.match(src,/const APP_VER = 'v150'/)
 assert.equal((src.match(/"ver":"v150"/g)||[]).length,1)
 const wb=part('function wbWorkbenchHTML()', 'function wbTodoHTML(')
 assert.match(wb,/const favorites=\['all','late','accept'\]/)
 assert.match(wb,/id="liteWbMoreOptions"/)
 assert.match(wb,/computeRepairBalances149/)
 const DATA=[{k:'K1',aliasKeys:['previous'],proj:'A'},{k:'K2',proj:'A'},{k:'K3',proj:'B'}]
 const c=vm.createContext({DATA,isClosed:r=>r.stage==='已完成',rc420Day:d=>!!d,rc420State:d=>({follow:d.nextDate}),daysBetween:(a,b)=>(Date.parse(b)-Date.parse(a))/86400000})
 vm.runInContext(part('function lgKindGroup(k)', 'const LG_FIELDS')+part('function liteRef(r)','function rc414ConfigRefsFor(')+part('function wait27(', 'function detail27('),c)
 for(const [input,state,key] of [
  [{projectKey:'previous'},'linked','K1'],[{projectKey:'K2',proj:'B'},'linked','K2'],
  [{projectKey:'gone',proj:'B'},'missing',''],[{proj:'A'},'ambiguous',''],
  [{proj:'B'},'candidate',''],[{proj:'B',projectUnlinked:true},'unlinked','']
 ]){
  assert.equal(c.liteLink(input).state,state);assert.equal(c.rc4ConfirmedKey(input),key)
 }
 const today='2026-12-31',scope=c.scopesFor27(today)
 const row=c.plan27({r:{stage:'跟进施工',entries:[{text:'等待甲方反馈'}],meta:{planStart:'2027-01-05'}},pe:'2026-12-30',active:[{kind:'出货',nextDate:today}]},today)
 for(const k of ['today','late','week','waiting','shipping','install','device'])assert.equal(scope[k](row),true,k)
 assert.equal(scope.accept(row),false)
 for(const kind of ["出货","正常出货","维修出货","进货","返修收货"]){
  const sample=c.plan27({r:{stage:"跟进施工"},active:[{kind,nextDate:today}]},today);
  assert.equal(scope.shipping(sample),["出货","正常出货"].includes(kind),name+" "+kind)
 }
 console.log('PASS',name,'workbench filters and explicit ledger links')
}
