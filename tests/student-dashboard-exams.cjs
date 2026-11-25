const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
function route(prisma, user) {
 const source=fs.readFileSync('src/app/api/student-dashboard/route.ts','utf8');
 const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
 const mod={exports:{}}, deps={'next/server':{NextResponse:{json:(data,opts)=>Response.json(data,opts)}},'@/auth':{auth:async()=>user?{user}:null},'@/lib/prisma':{prisma}};
 new Function('require','module','exports',js)(key=>{if(!(key in deps))throw Error(key);return deps[key]},mod,mod.exports);
 return mod.exports;
}
const req = id => new Request(`https://school.test/api/student-dashboard?studentId=${id}`);
const newExam=(id,classId,rest={})=>({id,title:id,classId,isActive:true,subject:{name:'Math'},startTime:null,endTime:null,_count:{questions:1},...rest});
function fixture(classId='C1') {
 let examQuery, attemptQuery, legacyQuery, studentsRead=0;
 const state={classId,attempts:[],exams:[],legacy:[],cbtResults:[],internalResults:[]};
 const prisma={
  student:{findUnique:async()=>{studentsRead++;return{id:'STU1',firstName:'Test',lastName:'Student',imageUrl:null,classId:state.classId,class:null,grades:[],cbtResults:state.cbtResults,internalResults:state.internalResults}}},
  reportRelease:{findMany:async()=>[]},
  internalExamAttempt:{findMany:async args=>{attemptQuery=args;return state.attempts.map(a=>({examId:a.examId,submittedAt:a.submittedAt}))}},
  internalExamNew:{findMany:async args=>{examQuery=args;return state.exams.filter(e=>e.isActive && args.where.OR.some(c=>c.classId===e.classId))}},
  internalExam:{findMany:async args=>{legacyQuery=args;return state.legacy.filter(e=>e.classId===args.where.classId && e.isActive)}}
 };
 return {state,prisma,get examQuery(){return examQuery},get attemptQuery(){return attemptQuery},get legacyQuery(){return legacyQuery},get studentsRead(){return studentsRead}};
}
const student={id:'STU1',role:'STUDENT'};
test('counts only submitted new attempts while preserving legacy CBT/internal counts',async()=>{
 const f=fixture();f.state.cbtResults=[{examId:'old-entrance'}];f.state.internalResults=[{examId:'old-internal'}];
 f.state.attempts=[{examId:'E1',submittedAt:new Date(),score:99},{examId:'E2',submittedAt:new Date(),score:88},{examId:'E3',submittedAt:new Date(),score:77},{examId:'E4',submittedAt:null,score:42}];
 const res=await route(f.prisma,student).GET(req('STU1'));const body=await res.json();
 assert.equal(res.status,200);assert.equal(body.data.cbtExamsTaken,5);
 assert.deepEqual(f.attemptQuery,{where:{studentId:'STU1'},select:{examId:true,submittedAt:true}});
 assert.doesNotMatch(JSON.stringify(body.data),/"score":(?:99|88|77|42)/);
 assert.match(res.headers.get('cache-control'),/no-store/);
});
test('shows only active exams for student class or All Classes and distinguishes statuses',async()=>{
 const f=fixture();f.state.exams=[newExam('ready','C1'),newExam('all',null),newExam('other','C2'),newExam('inactive','C1',{isActive:false}),newExam('done','C1'),newExam('inprogress','C1'),newExam('future','C1',{startTime:new Date('2099-01-01T00:00:00Z')}),newExam('ended','C1',{endTime:new Date('2000-01-01T00:00:00Z')}),newExam('empty','C1',{_count:{questions:0}})];
 f.state.attempts=[{examId:'done',submittedAt:new Date()},{examId:'inprogress',submittedAt:null}];
 f.state.legacy=[{id:'legacy',title:'Legacy',classId:'C1',isActive:true,subject:{name:'English'}},{id:'legacyOther',classId:'C2',isActive:true}];
 const res=await route(f.prisma,student).GET(req('STU1')), data=(await res.json()).data;
 assert.deepEqual(f.examQuery.where,{isActive:true,OR:[{classId:null},{classId:'C1'}]});
 assert.deepEqual(f.legacyQuery.where,{classId:'C1',isActive:true});
 const byId=Object.fromEntries(data.upcomingExams.map(e=>[e.id,e]));
 assert.equal(byId.ready.status,'available');assert.equal(byId.all.status,'available');assert.equal(byId.done.status,'completed');
 assert.equal(byId.inprogress.status,'in_progress');assert.equal(byId.future.status,'scheduled');assert.equal(byId.ended.status,'ended');assert.equal(byId.empty.status,'no_questions');
 assert.equal(byId.legacy.kind,'legacy');assert.equal(byId.other,undefined);assert.equal(byId.inactive,undefined);assert.equal(byId.legacyOther,undefined);
});
test('unassigned student sees All Classes only and no legacy class exams',async()=>{
 const f=fixture(null);f.state.exams=[newExam('all',null),newExam('other','C1')];
 const res=await route(f.prisma,student).GET(req('STU1')), body=await res.json();
 assert.deepEqual(f.examQuery.where.OR,[{classId:null}]);assert.equal(f.legacyQuery,undefined);
 assert.deepEqual(body.data.upcomingExams.map(e=>e.id),['all']);
});
test('student can access only their own dashboard',async()=>{
 for(const user of [null,{id:'OTHER',role:'STUDENT'},{id:'STU1',role:'STAFF'}]){
  const f=fixture();assert.equal((await route(f.prisma,user).GET(req('STU1'))).status,403);assert.equal(f.studentsRead,0);
 }
});
test('query failures return an error instead of a misleading zero',async()=>{
 const f=fixture();f.prisma.internalExamNew.findMany=async()=>{throw Error('offline')};
 const old=console.error;console.error=()=>{};
 try { assert.equal((await route(f.prisma,student).GET(req('STU1'))).status,500); } finally {console.error=old;}
});
test('dashboard links new exams to My Exams and does not display hidden scores',()=>{
 const src=fs.readFileSync('src/app/dashboards/StudentDashboard.tsx','utf8');
 assert.match(src,/cbtExamsTaken/);assert.match(src,/\/my-exams\/\$\{encodeURIComponent\(exam.id\)\}\/take/);
 assert.match(src,/in_progress/);assert.doesNotMatch(src,/exam\.score|attempt\.score/);
});
