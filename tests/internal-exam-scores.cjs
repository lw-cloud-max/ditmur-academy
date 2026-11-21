const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
function load(path, prisma, user) {
 const source=fs.readFileSync(path,'utf8');
 const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
 const mod={exports:{}};
 const deps={'next/server':{NextResponse:{json:(data,options)=>Response.json(data,options)}},'@/auth':{auth:async()=>user?{user}:null},'@/lib/prisma':{prisma}};
 new Function('require','module','exports',js)(key=>{if(!(key in deps))throw Error(key);return deps[key]},mod,mod.exports);
 return mod.exports;
}
const path='src/app/api/internal-exams-new/take/route.ts';
const req = query => new Request(`https://school.test/api/internal-exams-new/take${query}`);
const exam = {id:'e1',title:'Math',createdBy:'creator',classId:'class1',questions:[],showResults:true};
function fixture(user, overrides={}) {
 let query, classCheck=0;
 const state={exam:{...exam,...overrides.exam},assigned:overrides.assigned||[], attempt:overrides.attempt};
 const prisma={
  internalExamNew:{findUnique:async()=>state.exam},
  classTeacher:{findUnique:async({where})=>{classCheck++; return state.assigned.includes(where.classId_staffId.staffId) && where.classId_staffId.classId===state.exam.classId ? {classId:state.exam.classId} : null;}},
  internalExamAttempt:{findMany:async args=>{query=args;return [{id:'a1',score:0,totalMarks:10,submittedAt:'2026-01-01',student:{id:'s1',firstName:'Test',lastName:'Student'}}]},findUnique:async()=>state.attempt}
 };
 return {route:load(path,prisma,user), get query(){return query}, get classCheck(){return classCheck}};
}
test('admin, exam creator and both assigned class teachers see submitted scores',async()=>{
 for(const user of [{id:'admin-1',role:'ADMIN'},{id:'creator',role:'STAFF'},{id:'teacher1',role:'STAFF'},{id:'teacher2',role:'STAFF'}]){
  const f=fixture(user,{assigned:['teacher1','teacher2']}), res=await f.route.GET(req('?examId=e1'));
  assert.equal(res.status,200);const body=await res.json();assert.equal(body.data[0].score,0);
  assert.deepEqual(f.query.where,{examId:'e1',submittedAt:{not:null}});
  assert.equal(f.query.select.student.select.id,true);assert.equal('answers' in f.query.select,false);
  assert.match(res.headers.get('cache-control'),/no-store/);
 }
});
test('unassigned staff, students, parents and unauthenticated users cannot list exam scores',async()=>{
 for(const user of [{id:'other',role:'STAFF'},{id:'s1',role:'STUDENT'},{id:'p1',role:'PARENT'},null]){
  const f=fixture(user),res=await f.route.GET(req('?examId=e1'));
  assert.ok([401,403].includes(res.status));assert.equal(f.query,undefined);
 }
});
test('All Classes exams permit creator/admin, not arbitrary teachers',async()=>{
 for(const [user,status] of [[{id:'creator',role:'STAFF'},200],[{id:'admin-1',role:'ADMIN'},200],[{id:'teacher1',role:'STAFF'},403]]){
  const f=fixture(user,{exam:{classId:null},assigned:['teacher1']});
  assert.equal((await f.route.GET(req('?examId=e1'))).status,status);assert.equal(f.classCheck,0);
 }
});
test('individual attempt access uses the same teacher restriction and preserves student release controls',async()=>{
 const attempt={id:'a1',examId:'e1',studentId:'s1',submittedAt:new Date(),score:5,totalMarks:10,exam:{...exam,showResults:true},answers:[]};
 for(const [user,assigned,status] of [[{id:'other',role:'STAFF'},[],403],[{id:'teacher1',role:'STAFF'},['teacher1'],200],[{id:'s1',role:'STUDENT'},[],200],[{id:'s2',role:'STUDENT'},[],403]]){
  const f=fixture(user,{assigned,attempt});assert.equal((await f.route.GET(req('?attemptId=a1'))).status,status);
 }
 const f=fixture({id:'s1',role:'STUDENT'},{attempt:{...attempt,exam:{...exam,showResults:false}}});
 assert.equal((await f.route.GET(req('?attemptId=a1'))).status,403);
});
test('exam details no longer disclose individual score fields',async()=>{
 let include; const prisma={internalExamNew:{findUnique:async args=>{include=args.include;return{id:'e1',questions:[],attempts:[]}}}};
 const r=load('src/app/api/internal-exams-new/route.ts',prisma,{id:'other',role:'STAFF'});
 const res=await r.GET(new Request('https://school.test/api/internal-exams-new?id=e1'));
 assert.equal(res.status,200);assert.deepEqual(include.attempts,{select:{id:true}});
});
test('score view shows names and scores without question answers',()=>{
 const page=fs.readFileSync('src/app/internal-exams-new/[id]/results/page.tsx','utf8');
 assert.match(page,/firstName/);assert.match(page,/totalMarks/);assert.match(page,/score == null/);assert.doesNotMatch(page,/correctAnswer|selectedAnswer/);
});
