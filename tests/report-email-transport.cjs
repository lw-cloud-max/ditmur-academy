const { test }=require('node:test'), assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
function load(file,deps={}){const js=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,esModuleInterop:true}}).outputText;
 const mod={exports:{}};new Function('require','module','exports',js)(k=>k in deps?deps[k]:require(k),mod,mod.exports);return mod.exports;}
const mail=load('src/lib/resend-mail.ts'), pdf=load('src/lib/report-pdf.ts',{'./report-email-data':{}});
class ReportDeliveryError extends Error{constructor(status,message){super(message);this.status=status;}}
const params={studentId:'S1',classId:'C1',term:'First Term 2026-2027'};
const report={...params,name:'Ada Example',className:'Primary 1',photoUrl:null,parentId:'P1',recipient:'parent@example.test',approvedAt:new Date(),classSize:2,average:78,overallGrade:'A',gradeRows:[{subject:'Math',ca1:18,ca2:20,exam:40,total:78,letter:'A',classAverage:83,position:2}],skills:[],teacherComment:'Excellent effort',headComment:'Well done',attendance:null,resumption:'January 11, 2027'};
const body={...params,confirmed:true,expectedRecipient:'parent@example.test',requestId:'8b06bf9e-9aa9-4f59-a8fa-32e6c734e067'};
const makeReq=()=>new Request('https://school.example.test/api/report-email',{method:'POST',headers:{'content-type':'application/json',origin:'https://school.example.test'},body:JSON.stringify(body)});
function route(stillAllowed=true){return load('src/app/api/report-email/route.ts',{
 'next/server':{NextResponse:{json:(body,opts)=>Response.json(body,opts)}},'@/auth':{auth:async()=>({user:{id:'T1',role:'STAFF'}})},
 '@/lib/request-origin':load('src/lib/request-origin.ts'), '@/lib/resend-mail':mail,'@/lib/report-pdf':pdf,
 '@/lib/report-email-data':{loadDeliveryReport:async()=>report,stillSendable:async()=>stillAllowed,validateReportParams:()=>{},ReportDeliveryError}
});}
async function isolated(run){
 const keys=['RESEND_API_KEY','EMAIL_FROM','EMAIL_REPLY_TO','RESEND_EMAILS_ENABLED','REPORT_EMAILS_ENABLED','REPORT_APP_URL'];
 const prev=Object.fromEntries(keys.map(k=>[k,process.env[k]])),oldFetch=global.fetch;
 Object.assign(process.env,{RESEND_API_KEY:'FAKE_API_KEY',EMAIL_FROM:'School <sender@example.test>',EMAIL_REPLY_TO:'sender@example.test',RESEND_EMAILS_ENABLED:'true',REPORT_EMAILS_ENABLED:'true',REPORT_APP_URL:'https://school.example.test'});
 try{return await run();}finally{global.fetch=oldFetch;for(const k of keys){if(prev[k]===undefined)delete process.env[k];else process.env[k]=prev[k];}}
}
test('synthetic request builds real PDF and packages it with authenticated portal link; provider is mocked',()=>isolated(async()=>{
 let outgoing;global.fetch=async(url,opts)=>{assert.equal(url,'https://api.resend.com/emails');outgoing={headers:opts.headers,body:JSON.parse(opts.body)};return Response.json({id:'mock-accepted'});};
 const response=await route().POST(makeReq()); const payload=await response.json();assert.equal(response.status,200);assert.equal(payload.data.status,'ACCEPTED');
 assert.deepEqual(outgoing.body.to,['parent@example.test']);assert.equal(outgoing.body.attachments.length,1);
 const attachment=Buffer.from(outgoing.body.attachments[0].content,'base64');assert.equal(attachment.subarray(0,5).toString(),'%PDF-');assert.ok(attachment.length>5000);
 assert.match(outgoing.body.text,/https:\/\/school\.example\.test\/reportsheet\/S1\?classId=C1/);
 assert.match(outgoing.headers['Idempotency-Key'],/^report-/);
}));
test('approval withdrawal immediately before sending stops the provider request',()=>isolated(async()=>{
 let calls=0;global.fetch=async()=>{calls++;throw Error('should not send')};const response=await route(false).POST(makeReq());
 assert.equal(response.status,409);assert.equal(calls,0);
}));
test('provider conflict or server error gives UNKNOWN; other rejection gives FAILED',()=>isolated(async()=>{
 for(const [status,expected] of [[409,'UNKNOWN'],[500,'UNKNOWN'],[400,'FAILED']]){
  global.fetch=async()=>Response.json({message:'fake'},{status});const response=await route().POST(makeReq());
  assert.equal((await response.json()).status,expected);
 }
}));
