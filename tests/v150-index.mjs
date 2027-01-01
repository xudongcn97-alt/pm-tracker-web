import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import {execFileSync} from 'node:child_process'
const read=(path,ref)=>ref?execFileSync('git',['show',ref+':'+path],{encoding:'utf8',maxBuffer:4e6}):fs.readFileSync(path,'utf8')
function runtime(guest,DATA,ref){
 const s=guest?read('src/guest/visitor.html',ref):fs.readdirSync('src/app/scripts').filter(f=>f.endsWith('.js')).sort().map(f=>read('src/app/scripts/'+f,ref)).join('\n')
 function part(a,b){const i=s.indexOf('function '+a+'('),j=s.indexOf(b,i+1);assert(i>=0&&j>i,a);return s.slice(i,j)}
 const env={DATA,sources:()=>[],lgKindGroup:()=> 'out',projectMarkRank:()=>0,projectMarkCompare:()=>0,isClosed:()=>false,riskLevel:()=>null,daysBetween:(a,b)=>(Date.parse(b)-Date.parse(a))/86400000,todayStr:()=> '2027-01-01'}
 const code=[part('liteRef','function rc414ConfigRefsFor'),part('labelDupNumbers','\nlabelDupNumbers();'),part('buildData','\nbuildData();'),part('wait27','function liteWbProjectHTML'),part('liteHistory','function rc4Node'),part('rc420Actions','function rc420Editor'),part('liteIsDue','\n'),part('scCanon','\n')].join('\n')
 // Keep hot functions in one lexical scope, like the browser bundle.
 return vm.compileFunction(code+'\nreturn {liteLink,liteByRef,liteProjectMatches,labelDupNumbers,buildData,liteWbModel,rc4ConfirmedKey,reset(){liteProjectIndex=null}}',Object.keys(env))(...Object.values(env))
}
for(const guest of [false,true]){
 const a={k:'a',proj:' A  B ',aliasKeys:['a','old','x']}, b={k:'x',proj:'a b'},DATA=[a,b]
 const c=runtime(guest,DATA)
 a.no=b.no='constructor'
 c.labelDupNumbers()
 assert.equal(b.noLabel,'constructor·2')
 if(guest)assert.match(read('src/guest/visitor.html'),/next\.fields\);buildData\(\);labelDupNumbers\(\);return126/)
 assert.equal(c.liteByRef('x'),null)
 assert.equal(c.liteByRef('old'),a)
 assert.equal(c.liteByRef('a'),a)
 assert.equal(c.liteLink({proj:'a b'}).state,'ambiguous')
 c.liteProjectMatches('a b').pop()
 assert.equal(c.liteProjectMatches('a b').length,2)
 c.buildData()
 DATA.push({k:'z',proj:'new'},b)
 assert.equal(c.liteByRef('a'),null)
 assert.equal(c.liteByRef('x'),b)
 assert.equal(c.liteByRef('z'),DATA[0])
 const d={projectKey:'z',nextDate:['2027-01-01']},ds=[d,{projectKey:'z',nextDate:'2027-01-01'}]
 const run=()=>c.liteWbModel(DATA,ds,'2027-01-01').rows.find(x=>x.r.k==='z')
 assert.equal(run().due.length,1)
 d.nextDate='2026-12-31'
 assert.equal(run().due.length,2)
 console.log('PASS',guest?'visitor':'editor','ambiguous aliases, rebuild, malformed and updated dates')
}
if(process.argv[2]){
 const median=f=>{f();return Array.from({length:7},()=>{const t=performance.now();f();return performance.now()-t}).sort((a,b)=>a-b)[3]}
 for(const n of [145,1500]){
  const data=Array.from({length:n},(_,i)=>({k:'k'+i,aliasKeys:['k'+i,'a'+i],proj:'P '+i,idx:i}))
  const ds=Array.from({length:n*4},(_,i)=>({id:String(i),projectKey:'a'+(i%n),kind:'出货',nextDate:'2027-01-02',liteHistory:JSON.stringify([{id:'h',flowKind:'出货',action:'更新物流',ts:i}])}))
  const before=runtime(false,data,process.argv[2]),after=runtime(false,data)
  for(const mode of ['link','workbench']){
   const calc=c=>{c.reset();return mode==='link'?ds.map(d=>c.rc4ConfirmedKey(d)):c.liteWbModel(data,ds,'2027-01-01')}
   assert.equal(JSON.stringify(calc(before)),JSON.stringify(calc(after)))
   const old=median(()=>calc(before)),now=median(()=>calc(after))
   console.log(n,mode,old.toFixed(3),now.toFixed(3),(old/now).toFixed(2)+'x')
  }
 }
}
