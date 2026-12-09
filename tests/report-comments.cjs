const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const compile = path => ts.transpileModule(fs.readFileSync(path,'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
function load(file, session, prisma) {
 const mod={exports:{}}, origin={exports:{}};
 new Function('require','module','exports',compile('src/lib/request-origin.ts'))(require,origin,origin.exports);
 const deps={'next/server':{NextResponse:{json:(body,opts)=>Response.json(body,opts)}},'@/auth':{auth:async()=>session},'@/lib/prisma':{prisma},'@/lib/request-origin':origin.exports};
 new Function('require','module','exports',compile(file))(key=>{if(!(key in deps))throw Error(key);return deps[key]},mod,mod.exports);
 return mod.exports;
}
const admin={user:{id:'admin-1',role:'ADMIN'}};
const assigned={user:{id:'T1',role:'STAFF'}};
const teacher={user:{id:'T2',role:'STAFF'}};
const parent={user:{id:'P1',role:'PARENT'}};
const student={user:{id:'S1',role:'STUDENT'}};
const payload={classId:'C1',studentId:'S1',term:'First Term 2026-2027',teacherComment:'Much improved',headComment:null,expectedTeacherComment:null,expectedHeadComment:null};
const request=(body=payload,origin='https://school.test')=>new Request('https://school.test/api/report-comments',{method:'PUT',headers:{'content-type':'application/json',origin},body:JSON.stringify(body)});
function fixture() {
 const state={approved:true,comments:null,writes:[],assignment:'T1',studentClass:'C1',studentActive:true,transactionOptions:null,failComment:false,where:null,select:null};
 const p={};
 p.classTeacher={findUnique:async ({where})=>where.classId_staffId.classId==='C1' && where.classId_staffId.staffId===state.assignment?{classId:'C1'}:null};
 p.student={findFirst:async({where})=>where.parentId==='P1' ? {id:'S1'} : where.id==='S1' && where.classId===state.studentClass && state.studentActive ? {id:'S1'}:null,
  findUnique:async()=>({classId:'C1'}),
  findMany:async({where,select})=>{state.where=where;state.select=select;return [{id:'S1',classId:'C1',grades:[],skillRatings:[],reportComments:state.comments?[state.comments]:[]}]}};
 p.reportRelease={findUnique:async()=>state.approved?{approvedAt:new Date()}:null,
  upsert:async ({where,update})=>{state.writes.push(['release',where]);assert.deepEqual(update,{approvedAt:null,approvedBy:null});state.approved=false;}};
 p.reportComment={findUnique:async()=>state.comments, upsert:async({where,update,create})=>{state.writes.push(['comment',where]);if(state.failComment)throw Error('db failed');state.comments={teacherComment:update.teacherComment,headComment:update.headComment};assert.equal(create.term,payload.term);}};
 p.class={findUnique:async()=>({id:'C1',name:'Class',level:'Primary'})}; p.subject={findMany:async()=>[]};p.studentSubjectOffering={findMany:async()=>[]};
 p.$transaction=async (fn,options)=>{state.transactionOptions=options;const old={approved:state.approved,comments:state.comments,writes:[...state.writes]};try{return await fn(p)}catch(e){Object.assign(state,old);throw e;}};
 return {p,state};
}
const write=(f,user,body=payload,origin)=>load('src/app/api/report-comments/route.ts',user,f.p).PUT(request(body,origin));
const read=(f,user)=>load('src/app/api/broadsheet/class/route.ts',user,f.p).GET(new Request('https://school.test/api/broadsheet/class?classId=C1&term='+encodeURIComponent(payload.term)));
test('assigned class teacher saves comments and atomically withdraws class approval',async()=>{
 const f=fixture();const res=await write(f,assigned);assert.equal(res.status,200);assert.equal(f.state.approved,false);
 assert.deepEqual(f.state.writes.map(w=>w[0]),['release','comment']);assert.deepEqual(f.state.comments,{teacherComment:'Much improved',headComment:null});
 assert.match(res.headers.get('cache-control'),/no-store/);
});
test('admin may save; parents, students and unassigned staff cannot',async()=>{
 for(const user of [null,parent,student,teacher]){const f=fixture();assert.equal((await write(f,user)).status,403);assert.deepEqual(f.state.writes,[]);assert.equal(f.state.approved,true);}
 const f=fixture();assert.equal((await write(f,admin)).status,200);
});
test('reject cross-origin, wrong class, inactive student and oversized comments without writes',async()=>{
 for(const [body,origin] of [[payload,'https://bad.test'],[{...payload,classId:'C2'},undefined],[{...payload,studentId:'S2'},undefined],[{...payload,teacherComment:'x'.repeat(501)},undefined]]) {
  const f=fixture();assert.notEqual((await write(f,admin,body,origin)).status,200);assert.deepEqual(f.state.writes,[]);
 }
 const f=fixture();f.state.studentActive=false;assert.equal((await write(f,assigned)).status,400);assert.deepEqual(f.state.writes,[]);
});
test('failed comment save rolls back approval withdrawal',async()=>{
 const f=fixture();f.state.failComment=true;const log=console.error;console.error=()=>{};
 try { assert.equal((await write(f,assigned)).status,500);assert.equal(f.state.approved,true);assert.deepEqual(f.state.writes,[]); } finally {console.error=log;}
});
test('families receive only their own approved report comments after reapproval',async()=>{
 const f=fixture();await write(f,assigned);
 assert.equal((await read(f,parent)).status,403);assert.equal((await read(f,student)).status,403);
 f.state.approved=true;
 for(const user of [parent,student]) {
  const response=await read(f,user);const data=(await response.json()).data;
  assert.equal(response.status,200);assert.deepEqual(data.students[0].reportComments,[{teacherComment:'Much improved',headComment:null}]);
  assert.equal(data.canEditComments,false);assert.deepEqual(f.state.transactionOptions,{isolationLevel:'RepeatableRead'});
  if(user===parent) assert.equal(f.state.where.parentId,'P1');else assert.equal(f.state.where.id,'S1');
  assert.deepEqual(f.state.select.reportComments.where,{term:payload.term});
 }
});
test('edit availability is based on class assignment and private response',async()=>{
 for(const [user,allowed] of [[assigned,true],[teacher,false],[admin,true]]){
  const f=fixture();const res=await read(f,user);assert.equal((await res.json()).data.canEditComments,allowed);assert.match(res.headers.get('cache-control'),/no-store/);
 }
});
test('report surfaces saved overrides, editable controls and confirmation before withdrawing approval',()=>{
 const src=fs.readFileSync('src/components/ReportSheet.tsx','utf8');
 assert.match(src,/student.reportComments\?\.\[0\]/);assert.match(src,/Save Comments/);assert.match(src,/window.confirm/);assert.match(src,/data-unsaved-report/);
 const bulk=fs.readFileSync('src/app/reportsheet/bulk/[classId]/page.tsx','utf8');assert.match(bulk,/Save all edited comments before printing/);
});

test('stale editors cannot overwrite a more recent comment or withdraw approval',async()=>{
 const f=fixture();f.state.comments={teacherComment:'A newer comment',headComment:null};
 const response=await write(f,assigned);assert.equal(response.status,409);assert.equal(f.state.approved,true);
 assert.deepEqual(f.state.comments,{teacherComment:'A newer comment',headComment:null});assert.deepEqual(f.state.writes,[]);
 const updated={...payload,expectedTeacherComment:'A newer comment'};assert.equal((await write(f,assigned,updated)).status,200);
});
