const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
function route(path, prisma) {
 const code=ts.transpileModule(fs.readFileSync(path,'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
 const mod={exports:{}};
 const deps={'next/server':{NextResponse:{json:(v,o)=>Response.json(v,o)}}, '@/auth':{auth:async()=>({user:{id:'staff',role:'STAFF'}})}, '@/lib/prisma':{prisma}};
 new Function('require','module','exports',code)(name=>{if(!(name in deps))throw Error(name);return deps[name]},mod,mod.exports);
 return mod.exports;
}
const bankPath='src/app/api/internal-question-bank/route.ts';
const examPath='src/app/api/internal-exams-new/route.ts';
const bodyRequest=(method, body)=>new Request('https://school.test/api',{method,headers:{'content-type':'application/json'},body:JSON.stringify(body)});

test('bank filters exact selected class, All Classes, or retains unfiltered list', async()=>{
 let seen; const prisma={internalQuestionBank:{findMany:async({where})=>{seen=where;return[]}}}; const r=route(bankPath,prisma);
 assert.equal((await r.GET(new Request('https://school.test/api?subjectId=math&classId=c1'))).status,200);
 assert.deepEqual(seen,{isActive:true,subjectId:'math',classId:'c1'});
 await r.GET(new Request('https://school.test/api?subjectId=math&classScope=all'));
 assert.deepEqual(seen,{isActive:true,subjectId:'math',classId:null});
 await r.GET(new Request('https://school.test/api?subjectId=math'));
 assert.deepEqual(seen,{isActive:true,subjectId:'math'});
 assert.equal((await r.GET(new Request('https://school.test/api?classId=c1&classScope=all'))).status,400);
});

test('exam creation rejects another class and shared questions for a selected class', async()=>{
 let creates=0, bankClass='c2';
 const bankQuestion=()=>({id:'q1',subjectId:'math',classId:bankClass,text:'Q?',optionA:'A',optionB:'B',optionC:'C',optionD:'D',correctAnswer:'A'});
 const prisma={staff:{findUnique:async()=>({id:'staff'})},internalQuestionBank:{findMany:async()=>[bankQuestion()]},internalExamNew:{create:async()=>{creates++;return{id:'e'}}}};
 const r=route(examPath,prisma), p={title:'Test',subjectId:'math',classId:'c1',durationMinutes:30,totalMarks:10,passingMarks:5,questionIds:['q1']};
 assert.equal((await r.POST(bodyRequest('POST',p))).status,400);
 bankClass=null; assert.equal((await r.POST(bodyRequest('POST',p))).status,400);
 assert.equal(creates,0);
 bankClass='c1'; assert.equal((await r.POST(bodyRequest('POST',p))).status,201); assert.equal(creates,1);
});

test('an All Classes exam accepts only questions marked All Classes', async()=>{
 let bankClass='c1', creates=0;
 const q=()=>({id:'q1',subjectId:'math',classId:bankClass,text:'Q?',optionA:'A',optionB:'B',optionC:'C',optionD:'D',correctAnswer:'A'});
 const prisma={staff:{findUnique:async()=>({id:'staff'})},internalQuestionBank:{findMany:async()=>[q()]},internalExamNew:{create:async()=>{creates++;return{id:'e'}}}};
 const r=route(examPath,prisma), p={title:'All',subjectId:'math',classId:null,durationMinutes:30,totalMarks:10,passingMarks:5,questionIds:['q1']};
 assert.equal((await r.POST(bodyRequest('POST',p))).status,400); assert.equal(creates,0);
 bankClass=null; assert.equal((await r.POST(bodyRequest('POST',p))).status,201); assert.equal(creates,1);
});

test('bulk upload saves the selected class', async()=>{
 let saved; const r=route(bankPath,{internalQuestionBank:{createMany:async({data})=>{saved=data;return{count:data.length}}}});
 const res=await r.PUT(bodyRequest('PUT',{questions:[{subjectId:'math',classId:'c1',text:'Q',optionA:'A',optionB:'B',optionC:'C',optionD:'D',correctAnswer:'A'}]}));
 assert.equal(res.status,200); assert.equal(saved[0].classId,'c1');
});

test('existing bank questions can be assigned only to a valid class or All Classes', async()=>{
 let saved; const prisma={class:{findUnique:async({where})=>where.id==='c1'?{id:'c1'}:null},internalQuestionBank:{update:async({data})=>{saved=data;return data}}};
 const r=route(bankPath,prisma);
 assert.equal((await r.PATCH(bodyRequest('PATCH',{id:'q1',classId:'missing'}))).status,400); assert.equal(saved,undefined);
 assert.equal((await r.PATCH(bodyRequest('PATCH',{id:'q1',classId:'c1'}))).status,200); assert.equal(saved.classId,'c1');
 assert.equal((await r.PATCH(bodyRequest('PATCH',{id:'q1',classId:null}))).status,200); assert.equal(saved.classId,null);
});

test('creation and edit screens request the exact scope and reset selections on scope change',()=>{
 const create=fs.readFileSync('src/app/internal-exams-new/create/page.tsx','utf8');
 const edit=fs.readFileSync('src/app/internal-exams-new/[id]/edit/page.tsx','utf8');
 const bank=fs.readFileSync('src/app/internal-question-bank/page.tsx','utf8');
 assert.match(create,/query\.set\('classId', formData\.classId\)/); assert.match(create,/query\.set\('classScope', 'all'\)/);
 assert.match(create,/AbortController/); assert.match(create,/setSelectedQuestions\(\[\]\); setAvailableQuestions\(\[\]\); setFormData/);
 assert.match(edit,/query\.set\('classId', classId\)/); assert.match(edit,/query\.set\('classScope', 'all'\)/);
 assert.match(bank,/classId: newQ\.classId \|\| null/); assert.match(bank,/Class for this question/);
});
