const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'); const ts = require('typescript');
const js = ts.transpileModule(fs.readFileSync('src/app/api/broadsheet/class/route.ts','utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
const term='First Term 2026-2027';
const grade=(subjectId,total)=>({subjectId,total,subject:{id:subjectId,name:subjectId==='M'?'Mathematics':'English'}});
function fixture({approved=true, session={user:{id:'P1',role:'PARENT'}}, lostLink=false}={}) {
 const rows=[
  {id:'S1',firstName:'Ada',lastName:'Example',parentId:'P1',status:'ACTIVE',classId:'C1',grades:[grade('M',80),grade('E',80)],skillRatings:[],reportComments:[]},
  {id:'SECRET-2',firstName:'Bobsecret',lastName:'Other',parentId:'P2',status:'ACTIVE',classId:'C1',grades:[grade('M',90),grade('E',50)],skillRatings:[],reportComments:[]},
  {id:'SECRET-3',firstName:'Carasecret',lastName:'Other',parentId:'P3',status:'ACTIVE',classId:'C1',grades:[grade('M',90),grade('E',70)],skillRatings:[],reportComments:[]}
 ];
 const offers=[{studentId:'S1',subjectId:'M'},{studentId:'S1',subjectId:'E'},
  {studentId:'SECRET-2',subjectId:'M'},{studentId:'SECRET-3',subjectId:'M'},{studentId:'SECRET-3',subjectId:'E'}];
 const state={classReads:0, options:null};
 const p={
  reportRelease:{findUnique:async()=>approved?{approvedAt:new Date('2026-01-01')}:null},
  classTeacher:{findUnique:async()=>null}, class:{findUnique:async()=>({id:'C1',name:'Primary 1',level:'Primary'})},
  subject:{findMany:async()=>[{id:'E',name:'English'},{id:'M',name:'Mathematics'}]},
  student:{findUnique:async({where})=>rows.find(r=>r.id===where.id)||null,
   findFirst:async({where})=>rows.find(r=>r.classId===where.classId&&r.parentId===where.parentId)||null,
   findMany:async({where})=>{if (!where.id && !where.parentId) state.classReads++; if(lostLink && where.parentId) return [];
    return rows.filter(r=>(!where.id||r.id===where.id)&&(!where.parentId||r.parentId===where.parentId));}},
  studentSubjectOffering:{findMany:async({where})=>offers.filter(o=>{
   const row=rows.find(r=>r.id===o.studentId);const filter=where.student;
   return (!filter.id||filter.id===row.id)&&(!filter.parentId||filter.parentId===row.parentId);
  })},
  $transaction:async(fn,options)=>{state.options=options;return fn(p)}
 };
 const mod={exports:{}};
 new Function('require','module','exports',js)(k=>{
  if(k==='next/server')return {NextResponse:{json:(body,opts)=>Response.json(body,opts)}};
  if(k==='@/auth')return {auth:async()=>session}; if(k==='@/lib/prisma')return {prisma:p};throw Error(k);
 },mod,mod.exports);
 return {route:mod.exports,state};
}
const request=()=>new Request(`https://school.test/api/broadsheet/class?classId=C1&term=${encodeURIComponent(term)}`);
test('approved family report shows the real class averages and child position but never classmates',async()=>{
 const f=fixture(), response=await f.route.GET(request());const payload=await response.json();
 assert.equal(response.status,200);assert.deepEqual(f.state.options,{isolationLevel:'RepeatableRead'});
 assert.deepEqual(payload.data.students.map(s=>s.id),['S1']);
 assert.equal(payload.data.reportStatistics.totalStudents,3);
 assert.equal(payload.data.reportStatistics.subjectStats.M.average,260/3);
 assert.deepEqual(payload.data.reportStatistics.subjectStats.M.positions,{S1:3});
 assert.equal(payload.data.reportStatistics.subjectStats.E.average,75);
 assert.deepEqual(payload.data.reportStatistics.subjectStats.E.positions,{S1:1});
 assert.doesNotMatch(JSON.stringify(payload),/SECRET|Bobsecret|Carasecret/);
});
test('withdrawal and unlinked families are denied before class aggregates are read',async()=>{
 for(const options of [{approved:false},{session:{user:{id:'P9',role:'PARENT'}}}]){
  const f=fixture(options), response=await f.route.GET(request());assert.equal(response.status,403);assert.equal(f.state.classReads,0);
 }
});
test('a link removed between checks cannot receive aggregates',async()=>{
 const f=fixture({lostLink:true}),response=await f.route.GET(request());assert.equal(response.status,403);
 const payload=await response.json();assert.doesNotMatch(JSON.stringify(payload),/reportStatistics|SECRET|Bobsecret|Carasecret/);
});
test('approved student sees only their own aggregate positions',async()=>{
 const f=fixture({session:{user:{id:'S1',role:'STUDENT'}}}),response=await f.route.GET(request());
 const payload=await response.json();assert.equal(response.status,200);assert.deepEqual(payload.data.reportStatistics.subjectStats.M.positions,{S1:3});
 assert.doesNotMatch(JSON.stringify(payload),/SECRET|Bobsecret|Carasecret/);
});
