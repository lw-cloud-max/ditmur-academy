const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'); const ts = require('typescript');
function compile(file, deps) {
 const out=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
 const mod={exports:{}}; new Function('require','module','exports',out)(k=> k in deps?deps[k]:require(k),mod,mod.exports); return mod.exports;
}
const reportDisplay=compile('src/lib/report-display.ts',{}), attendance=compile('src/lib/attendance-calendar.ts',{});
function fixture() {
 const s={approved:true, assignment:true, email:'parent@example.test', parent:'P1', status:'ACTIVE', class:'C1', where:null, transaction:null};
 const stamp=new Date('2026-01-01T00:00:00Z');
 const p={};
 p.reportRelease={findUnique:async()=>s.approved?{approvedAt:stamp}:null};
 p.classTeacher={findUnique:async()=>s.assignment?{classId:'C1'}:null};
 p.student={findUnique:async()=>({id:'S1',firstName:'Ada',lastName:'Example',status:s.status,classId:s.class,parentId:s.parent,imageUrl:null,parent:{email:s.email},skillRatings:[],reportComments:[{teacherComment:'Excellent effort',headComment:null}]}),findMany:async({where})=>{
  s.where=where;
  const all=[{id:'S1',grades:[{subjectId:'M1',subject:{name:'Math',id:'M1'},total:78,letter:'A',ca1:18,ca2:20,exam:40}],skillRatings:[],reportComments:[{teacherComment:'Excellent effort',headComment:null}]},
  {id:'S2',grades:[{subjectId:'M1',subject:{name:'Math',id:'M1'},total:88,letter:'A',ca1:19,ca2:19,exam:50}],skillRatings:[],reportComments:[]}];
  return where.id?all.filter(x=>x.id===where.id):where.parentId?all.filter(x=>x.id==='S1'):all;
 }};
 p.class={findUnique:async()=>({id:'C1',name:'Primary 1'})}; p.studentSubjectOffering={findMany:async()=>[]};
 p.academicTerm={findMany:async()=>[]};p.calendarEvent={findMany:async()=>[]};p.attendance={findMany:async()=>[]};
 p.$transaction=async(fn,opts)=>{s.transaction=opts;return fn(p)};
 const data=compile('src/lib/report-email-data.ts',{'@/lib/prisma':{prisma:p},'@/lib/report-display':reportDisplay,'@/lib/attendance-calendar':attendance,'@/lib/resend-mail':{isValidEmailAddress:v=>/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)}});
 return {s,p,data};
}
const params={studentId:'S1',classId:'C1',term:'First Term 2026-2027'};
const teacher={id:'T1',role:'STAFF'}, admin={id:'A1',role:'ADMIN'}, family={id:'P1',role:'PARENT'};
test('assigned teacher gets server-derived approved report with correct grade positions and saved comments',async()=>{
 const f=fixture(), r=await f.data.loadDeliveryReport(teacher,params,true);
 assert.equal(r.recipient,'parent@example.test'); assert.equal(r.average,78); assert.equal(r.gradeRows[0].classAverage,83);assert.equal(r.gradeRows[0].position,2);
 assert.equal(r.teacherComment,'Excellent effort');assert.equal(r.headComment,'An excellent result. Keep striving for success.');assert.deepEqual(f.s.transaction,{isolationLevel:'RepeatableRead'});
});
test('email authorization denies unassigned staff, withdrawn approval, wrong parent and invalid email',async()=>{
 for(const change of [s=>s.assignment=false,s=>s.approved=false,s=>s.email='',s=>s.class='C2',s=>s.status='INACTIVE']){
  const f=fixture();change(f.s);await assert.rejects(f.data.loadDeliveryReport(teacher,params,true));
 }
 const f=fixture(); await assert.rejects(f.data.loadDeliveryReport(family,params,true)); await assert.rejects(f.data.loadDeliveryReport({id:'other',role:'PARENT'},params,false));
 assert.equal((await f.data.loadDeliveryReport(admin,params,true)).name,'Ada Example');
});
test('family PDF returns the linked child and class aggregates matching staff without exposing other students',async()=>{
 const f=fixture(), r=await f.data.loadDeliveryReport(family,params,false);
 assert.equal(f.s.where.classId,'C1');assert.equal(r.studentId,'S1');assert.equal(r.classSize,2);assert.equal(r.gradeRows[0].classAverage,83);assert.equal(r.gradeRows[0].position,2);
 assert.doesNotMatch(JSON.stringify(r),/S2/);
 f.s.approved=false; await assert.rejects(f.data.loadDeliveryReport(family,params,false));
});
test('send preflight fails closed if approval, recipient or class assignment changes',async()=>{
 for(const change of [s=>s.assignment=false,s=>s.approved=false,s=>s.email='other@example.test',s=>s.parent='P2',s=>s.class='C2']){
  const f=fixture(), r=await f.data.loadDeliveryReport(teacher,params,true);change(f.s);assert.equal(await f.data.stillSendable(teacher,r),false);
 }
});
test('generates a real PDF from synthetic data with no network photo',async()=>{
 const f=fixture(), r=await f.data.loadDeliveryReport(teacher,params,true);
 const pdf=compile('src/lib/report-pdf.ts',{'./report-email-data':{}});
 const result=await pdf.createReportPdf(r); assert.equal(result.subarray(0,5).toString(),'%PDF-'); assert.ok(result.length>5000);
 fs.writeFileSync(require('node:path').join(require('node:os').tmpdir(),'ditmur-synthetic-report.pdf'),result);
});
function emailRoute(f, options={}) {
 let sent=[]; let actor=options.session===undefined?{user:teacher}:options.session;
 const deps={'next/server':{NextResponse:{json:(b,o)=>Response.json(b,o)}},'@/auth':{auth:async()=>actor},
  '@/lib/request-origin':compile('src/lib/request-origin.ts',{}),'@/lib/report-email-data':f.data,
  '@/lib/report-pdf':{createReportPdf:async()=>Buffer.from('%PDF-synthetic')},
  '@/lib/resend-mail':{getResendMailConfig:()=>({testEnabled:true,from:'School <test@example.test>',replyTo:'test@example.test'}),sendResendEmail:async(payload,key)=>{sent.push({payload,key});return options.response||{success:true,status:'ACCEPTED'}}}};
 const route=compile('src/app/api/report-email/route.ts',deps); return {route,sent};
}
const sendBody={...params,confirmed:true,expectedRecipient:'parent@example.test',requestId:'8b06bf9e-9aa9-4f59-a8fa-32e6c734e067'};
function sendRequest(body=sendBody, origin='https://school.example.test') {return new Request('https://school.example.test/api/report-email',{method:'POST',headers:{'Content-Type':'application/json',origin},body:JSON.stringify(body)});}
test('email route sends only a generated PDF to the linked address, with a fixed HTTPS portal origin',async()=>{
 process.env.REPORT_EMAILS_ENABLED='true';process.env.REPORT_APP_URL='https://school.example.test';
 const f=fixture(), {route,sent}=emailRoute(f); const response=await route.POST(sendRequest());
 assert.equal(response.status,200);assert.equal(sent.length,1);assert.deepEqual(sent[0].payload.to,['parent@example.test']);
 assert.equal(Buffer.from(sent[0].payload.attachments[0].content,'base64').toString(),'%PDF-synthetic');
 assert.match(sent[0].payload.text,/https:\/\/school\.example\.test\/reportsheet\/S1/);assert.match(sent[0].key,/^report-/);
 assert.equal((await response.json()).data.status,'ACCEPTED');
});
test('email route blocks cross-origin, wrong address, missing confirmation, disabled sending and outsiders',async()=>{
 process.env.REPORT_EMAILS_ENABLED='true';process.env.REPORT_APP_URL='https://school.example.test';
 for(const [body,origin] of [[sendBody,'https://attacker.test'],[{...sendBody,expectedRecipient:'evil@example.test'},undefined],[{...sendBody,confirmed:false},undefined]]){
  const f=fixture(), {route,sent}=emailRoute(f);assert.notEqual((await route.POST(sendRequest(body,origin))).status,200);assert.equal(sent.length,0);
 }
 const f=fixture(), outsider=emailRoute(f,{session:{user:family}});assert.equal((await outsider.route.POST(sendRequest())).status,403);assert.equal(outsider.sent.length,0);
 process.env.REPORT_EMAILS_ENABLED='false';const disabled=emailRoute(f);assert.equal((await disabled.route.POST(sendRequest())).status,503);assert.equal(disabled.sent.length,0);
});
test('withdrawal and uncertain provider response never claim inbox delivery',async()=>{
 process.env.REPORT_EMAILS_ENABLED='true';process.env.REPORT_APP_URL='https://school.example.test';
 const f=fixture(), r=emailRoute(f,{response:{success:false,status:'UNKNOWN',error:'Check logs'}});
 let response=await r.route.POST(sendRequest());assert.equal((await response.json()).status,'UNKNOWN');assert.equal(r.sent.length,1);
 f.s.approved=false;const denied=emailRoute(f);response=await denied.route.POST(sendRequest());assert.equal(response.status,403);assert.equal(denied.sent.length,0);
});
test('PDF layout paginates a long synthetic report without truncating generation',async()=>{
 const f=fixture(), r=await f.data.loadDeliveryReport(teacher,params,true);
 r.gradeRows=Array.from({length:55},(_,i)=>({subject:`Sample subject ${String(i+1).padStart(2,'0')}`,ca1:15,ca2:17,exam:40,total:72,letter:'B',classAverage:70,position:i+1}));
 r.teacherComment='A'.repeat(490)+' teacher end';r.headComment='B'.repeat(490)+' head end';
 r.attendance={opened:40,present:38,absent:2,throughDate:'2026-06-12'};
 const pdf=compile('src/lib/report-pdf.ts',{'./report-email-data':{}});
 const result=await pdf.createReportPdf(r);
 const pages=(result.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length;
 assert.ok(pages>=2,`Expected multiple PDF pages, got ${pages}`);
 fs.writeFileSync(require('node:path').join(require('node:os').tmpdir(),'ditmur-long-synthetic-report.pdf'),result);
});
test('PDF photo failures are specific and do not expose the private photo URL or underlying error',async()=>{
 const f=fixture(), r=await f.data.loadDeliveryReport(teacher,params,true);
 const pdf=compile('src/lib/report-pdf.ts',{'./report-email-data':{}});
 r.photoUrl='https://invalid.example.test/private-student-photo';
 await assert.rejects(pdf.createReportPdf(r),e=>e.code==='PHOTO_SOURCE' && !e.message.includes('private-student-photo'));
 const oldFetch=global.fetch;
 try {
  r.photoUrl='https://example.public.blob.vercel-storage.com/private-student-photo';
  global.fetch=async()=>{ throw new Error('PRIVATE NETWORK DETAILS'); };
  await assert.rejects(pdf.createReportPdf(r),e=>e.code==='PHOTO_UNAVAILABLE' && !e.message.includes('PRIVATE'));
 } finally { global.fetch=oldFetch; }
});
test('print layout is scoped to print and retains subjects, skills and comments',()=>{
 const s=fs.readFileSync('src/components/ReportSheet.tsx','utf8');
 assert.match(s,/@media print/);assert.match(s,/report-print-tables/);assert.match(s,/report-print-subjects/);assert.match(s,/report-print-skills/);
 assert.match(s,/report-print-comments/);assert.match(s,/window\.print\(\)/);
});
test('a downloaded synthetic photo is embedded with a bounded 60-second photo deadline',async()=>{
 const f=fixture(), r=await f.data.loadDeliveryReport(teacher,params,true);
 const pdf=compile('src/lib/report-pdf.ts',{'./report-email-data':{}});
 const png=await require('sharp')({create:{width:4,height:4,channels:3,background:'#336699'}}).png().toBuffer();
 const oldFetch=global.fetch, oldTimeout=AbortSignal.timeout;
 try {
  let deadline=0;
  AbortSignal.timeout=ms=>{deadline=ms;return new AbortController().signal};
  global.fetch=async()=>new Response(png,{status:200,headers:{'content-type':'image/png'}});
  r.photoUrl='https://example.public.blob.vercel-storage.com/synthetic-photo.png';
  const bytes=await pdf.createReportPdf(r);
  assert.equal(deadline,60000);assert.equal(bytes.subarray(0,5).toString(),'%PDF-');
 } finally {global.fetch=oldFetch;AbortSignal.timeout=oldTimeout;}
});
test('PDF constructor starts with the bundled font rather than a bundled Helvetica file',async()=>{
 const f=fixture(), r=await f.data.loadDeliveryReport(teacher,params,true);
 const RealDocument=require('pdfkit'); let font;
 class VerifyingDocument extends RealDocument { constructor(options){font=options.font;super(options)} }
 const pdf=compile('src/lib/report-pdf.ts',{'./report-email-data':{},pdfkit:VerifyingDocument});
 const result=await pdf.createReportPdf(r);
 assert.equal(font,require('node:path').join(process.cwd(),'assets/report-fonts/DejaVuSans.ttf'));
 assert.equal(result.subarray(0,5).toString(),'%PDF-');
});
test('school crest and text form a horizontally centered group',async()=>{
 const f=fixture(), r=await f.data.loadDeliveryReport(teacher,params,true);
 const RealDocument=require('pdfkit'); let logoX=null, textX=null, maxTextWidth=0, pageWidth=0;
 const fields=new Set(['DITMUR ACADEMY','11 Adeshina Close, Off Pipeline, Ishasi Akute Ogun State','08038164705']);
 class InspectDocument extends RealDocument {
  image(source,x,y,options){if(logoX===null){logoX=x;pageWidth=this.page.width}return super.image(source,x,y,options)}
  text(value,x,y,options){if(fields.has(value)){textX=x;maxTextWidth=Math.max(maxTextWidth,this.widthOfString(value))}return super.text(value,x,y,options)}
 }
 const pdf=compile('src/lib/report-pdf.ts',{'./report-email-data':{},pdfkit:InspectDocument});
 await pdf.createReportPdf(r);
 assert.ok(logoX !== null && textX !== null);
 assert.ok(Math.abs((logoX + textX + maxTextWidth)/2 - pageWidth/2) < 1);
});
