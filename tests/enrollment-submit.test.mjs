import test from 'node:test';
import assert from 'node:assert/strict';
import {enrollment} from '../worker/enrollment-handler.mjs';

test('multipart registration uploads typed image bytes, logs consent evidence, and saves the selected applicant role',async t=>{
 const saved=[],audits=[],uploaded=[];
 const db={async rpc(name,args){assert.equal(name,'mc_submit_enrollment');saved.push(args.p_row);audits.push({event:`consent_privacy:${args.p_policy}`,version:args.p_row.version});return {data:args.p_id};},from(table){return {select(){return this;},eq(){return this;},in(){return this;},async maybeSingle(){return {data:table==='mc_classes'?{id:'class1'}:null};},insert(row){if(table==='mc_enrollment_audit')audits.push(row);else saved.push(row);return this;},then(resolve){resolve({data:[{id:'request1'}]});}};}};
 t.mock.method(globalThis,'fetch',async(url,options)=>{assert.match(url,/\/storage\/v1\/object\/mc-materials\/profiles\/test-user\//);assert.ok(options.body instanceof Uint8Array);uploaded.push(options.body);return {ok:true};});
 for(const role of ['student','parent']){
  const form=new FormData();for(const [key,value]of Object.entries({applicantRole:role,classId:'class1',schoolYearId:'year1',fullName:'QA Student',dateOfBirth:'2014-01-01',schoolName:'QA School',parentName:'QA Parent',parentPhone:'0900000000',parentRelation:'mother',consentPrivacy:'true',consentTerms:'true',guardianConsent:'true',policyVersion:'1.0'}))form.set(key,value);
  form.set('photo',new File([new Uint8Array([137,80,78,71,13,10,26,10])],'qa.png',{type:'image/png'}));
  const response=await enrollment(new Request('https://test/api/enrollment/submit',{method:'POST',body:form}),'/api/enrollment/submit',{db,actor:{uid:'test-user',status:'pending',roles:[]},env:{SUPABASE_URL:'https://demoprojectref000001.supabase.co',SUPABASE_SECRET:'test-only'},limit:async()=>true});
  assert.equal(response.status,200);assert.equal((await response.json()).status,'pending');assert.equal(saved.at(-1).applicant_role,role);assert.match(saved.at(-1).photo_path,/^profiles\/test-user\/.*\.png$/);assert.equal(audits.at(-1).event,'consent_privacy:1.0');
 }
 assert.equal(uploaded.length,2);
 assert.equal(audits.length,2);
});

test('registration succeeds without an image and does not access file storage',async t=>{
 const saved=[],audits=[];
 const db={async rpc(name,args){assert.equal(name,'mc_submit_enrollment');saved.push(args.p_row);audits.push({event:`consent_privacy:${args.p_policy}`,version:args.p_row.version});return {data:args.p_id};},from(table){return {select(){return this;},eq(){return this;},in(){return this;},async maybeSingle(){return {data:table==='mc_classes'?{id:'class1'}:null};},insert(row){if(table==='mc_enrollment_audit')audits.push(row);else saved.push(row);return this;},then(resolve){resolve({data:[{id:'request1'}]});}};}};
 t.mock.method(globalThis,'fetch',async()=>{throw Error('A registration without a photo must not contact file storage');});
 const form=new FormData();for(const [key,value] of Object.entries({applicantRole:'student',classId:'class1',schoolYearId:'year1',fullName:'QA Student',dateOfBirth:'2014-01-01',schoolName:'QA School',parentName:'QA Parent',parentPhone:'0900000000',parentRelation:'mother',consentPrivacy:'true',consentTerms:'true',guardianConsent:'true'}))form.set(key,value);
 const response=await enrollment(new Request('https://test/api/enrollment/submit',{method:'POST',body:form}),'/api/enrollment/submit',{db,actor:{uid:'test-user',status:'pending',roles:[]},env:{},limit:async()=>true});
 assert.equal(response.status,200);assert.equal(saved[0].photo_path,'');assert.equal(audits[0].event,'consent_privacy:1.2');
});

test('revising a registration without a new upload preserves the existing image',async t=>{
 const saved=[],audits=[];
 const db={async rpc(name,args){assert.equal(name,'mc_submit_enrollment');saved.push(args.p_row);audits.push({event:`consent_privacy:${args.p_policy}`,version:args.p_row.version});return {data:args.p_id};},from(table){return {select(){return this;},eq(){return this;},in(){return this;},async maybeSingle(){return {data:table==='mc_classes'?{id:'class1'}:{id:'request1',version:1,status:'needs_revision',photo_path:'profiles/test-user/existing.png'}};},update(row){saved.push(row);return this;},insert(row){audits.push(row);return this;},then(resolve){resolve({data:[{id:'request1'}]});}};}};
 t.mock.method(globalThis,'fetch',async()=>{throw Error('An unchanged photo must not contact file storage');});
 const form=new FormData();for(const [key,value] of Object.entries({applicantRole:'student',classId:'class1',schoolYearId:'year1',fullName:'QA Student',dateOfBirth:'2014-01-01',schoolName:'QA School',parentName:'QA Parent',parentPhone:'0900000000',parentRelation:'mother',consentPrivacy:'true',consentTerms:'true',guardianConsent:'true'}))form.set(key,value);
 const response=await enrollment(new Request('https://test/api/enrollment/submit',{method:'POST',body:form}),'/api/enrollment/submit',{db,actor:{uid:'test-user',status:'pending',roles:[]},env:{},limit:async()=>true});
 assert.equal(response.status,200);assert.equal(saved[0].photo_path,'profiles/test-user/existing.png');assert.equal(audits[0].version,2);
});

test('registration rejects submission when privacy policy consent is not checked',async ()=>{
 const db={from(table){return {select(){return this;},eq(){return this;},in(){return this;},async maybeSingle(){return {data:table==='mc_classes'?{id:'class1'}:null};},insert(){throw Error('Must not insert without consent');}};}};
 const form=new FormData();for(const [key,value] of Object.entries({applicantRole:'student',classId:'class1',schoolYearId:'year1',fullName:'QA Student',dateOfBirth:'2014-01-01',schoolName:'QA School',parentName:'QA Parent',parentPhone:'0900000000',parentRelation:'mother'}))form.set(key,value);
 await assert.rejects(()=>enrollment(new Request('https://test/api/enrollment/submit',{method:'POST',body:form}),'/api/enrollment/submit',{db,actor:{uid:'test-user',status:'pending',roles:[]},env:{},limit:async()=>true}),err=>err?.status===400&&/Chính sách bảo vệ dữ liệu cá nhân/.test(err.message));
});

test('enrollment cleans up newly uploaded photo if RPC fails, preserves old photo on failure, and removes old photo only after successful update',async t=>{
 const ops=[];
 const pngBytes=new Uint8Array([137,80,78,71,13,10,26,10]);
 const makeDb=({rpcFails=false,existingPhoto='profiles/test-user/old.png'}={})=>({
  async rpc(name){
   ops.push(`rpc:${name}:${rpcFails?'fail':'ok'}`);
   if(rpcFails)return {error:{code:'XX000',message:'db failed'}};
   return {data:'req-1'};
  },
  from(table){
   return {
    select(){return this;},eq(){return this;},in(){return this;},
    async maybeSingle(){
     if(table==='mc_classes')return {data:{id:'class1'}};
     return {data:{id:'req-1',version:1,status:'needs_revision',photo_path:existingPhoto}};
    }
   };
  }
 });
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  const path=new URL(url).pathname;
  ops.push(`${options.method}:${path}`);
  return {ok:true};
 });
 const buildForm=()=>{
  const form=new FormData();
  for(const [key,value] of Object.entries({applicantRole:'student',classId:'class1',schoolYearId:'year1',fullName:'QA Student',dateOfBirth:'2014-01-01',schoolName:'QA School',parentName:'QA Parent',parentPhone:'0900000000',parentRelation:'mother',consentPrivacy:'true',consentTerms:'true',guardianConsent:'true'}))form.set(key,value);
  form.set('photo',new File([pngBytes],'new.png',{type:'image/png'}));
  return form;
 };
 const env={SUPABASE_URL:'https://demoprojectref000001.supabase.co',SUPABASE_SECRET:'test-only'};

 // 1. RPC lỗi sau khi upload ảnh mới -> xóa ảnh mới, không xóa ảnh cũ
 await assert.rejects(()=>enrollment(new Request('https://test/api/enrollment/submit',{method:'POST',body:buildForm()}),'/api/enrollment/submit',{db:makeDb({rpcFails:true}),actor:{uid:'test-user',status:'pending',roles:[]},env,limit:async()=>true}));
 const uploadedOnFail=ops.find(x=>x.startsWith('POST:'));
 const deletedOnFail=ops.find(x=>x.startsWith('DELETE:'));
 assert.ok(uploadedOnFail&&deletedOnFail);
 assert.equal(deletedOnFail.slice('DELETE:'.length),uploadedOnFail.slice('POST:'.length));
 assert.ok(!ops.some(x=>x.includes('profiles/test-user/old.png')));

 // 2. RPC thành công -> chỉ xóa ảnh cũ SAU khi RPC hoàn tất
 ops.length=0;
 const res=await enrollment(new Request('https://test/api/enrollment/submit',{method:'POST',body:buildForm()}),'/api/enrollment/submit',{db:makeDb({rpcFails:false}),actor:{uid:'test-user',status:'pending',roles:[]},env,limit:async()=>true});
 assert.equal(res.status,200);
 const rpcIdx=ops.findIndex(x=>x==='rpc:mc_submit_enrollment:ok');
 const oldDelIdx=ops.findIndex(x=>x==='DELETE:/storage/v1/object/mc-materials/profiles/test-user/old.png');
 assert.ok(rpcIdx>=0&&oldDelIdx>rpcIdx);

  // 3. Ảnh giả mạo chữ ký -> từ chối trước khi gọi fetch upload
  ops.length=0;
  const badForm=buildForm();
  badForm.set('photo',new File([new TextEncoder().encode('<html>bad</html>')],'spoof.png',{type:'image/png'}));
  await assert.rejects(()=>enrollment(new Request('https://test/api/enrollment/submit',{method:'POST',body:badForm}),'/api/enrollment/submit',{db:makeDb(),actor:{uid:'test-user',status:'pending',roles:[]},env,limit:async()=>true}),err=>err?.status===400);
  assert.equal(ops.length,0);
});

test('unbundled Terms consent, under-16 parental consent, parent email notification, and reviewer verification gate are enforced',async t=>{
 const sentMails=[];
 const consentRpcCalls=[];
 const db={
  async rpc(name,args){
   if(name==='mc_record_consent'){consentRpcCalls.push(args);return {data:null,error:null};}
   return {data:'evt-1',error:null};
  },
  from(table){
   return {
    select(){return this;},eq(){return this;},in(){return this;},
    async maybeSingle(){
     if(table==='mc_classes')return {data:{id:'class1',name:'Lớp 8A'},error:null};
     if(table==='mc_enrollment_requests')return {data:null,error:null};
     return {data:null,error:null};
    }
   };
  }
 };
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  sentMails.push({url:String(url),body:JSON.parse(options.body)});
  return new Response(JSON.stringify({ok:true}),{status:200});
 });
 const env={MAIL_ENDPOINT:'https://script.google.com/macros/s/test/exec',MAIL_SECRET:'s'.repeat(40)};
 const mkForm=(overrides={})=>{
  const f=new FormData();
  for(const [k,v] of Object.entries({
   applicantRole:'student',classId:'class1',schoolYearId:'year1',fullName:'Em Dưới 16',
   dateOfBirth:'2013-06-15',schoolName:'THCS Giảng Võ',parentName:'Chị Lan',parentPhone:'0912345678',
   parentRelation:'mother',consentPrivacy:'true',consentTerms:'true',guardianConsent:'true',...overrides
  }))f.set(k,v);
  return f;
 };

 // Missing consentTerms -> 400
 await assert.rejects(
  ()=>enrollment(new Request('https://test/api/enrollment/submit',{method:'POST',body:mkForm({consentTerms:'false'})}),'/api/enrollment/submit',{db,actor:{uid:'u16',status:'pending',roles:[]},env,limit:async()=>true}),
  err=>err?.status===400&&/Điều khoản sử dụng/.test(err.message)
 );

 // Under-16 missing guardianConsent -> 400
 await assert.rejects(
  ()=>enrollment(new Request('https://test/api/enrollment/submit',{method:'POST',body:mkForm({guardianConsent:'false'})}),'/api/enrollment/submit',{db,actor:{uid:'u16',status:'pending',roles:[]},env,limit:async()=>true}),
  err=>err?.status===400&&/dưới 16 tuổi/.test(err.message)
 );

 // Invalid parentEmail -> 400
 await assert.rejects(
  ()=>enrollment(new Request('https://test/api/enrollment/submit',{method:'POST',body:mkForm({parentEmail:'not-an-email'})}),'/api/enrollment/submit',{db,actor:{uid:'u16',status:'pending',roles:[]},env,limit:async()=>true}),
  err=>err?.status===400&&/email phụ huynh/i.test(err.message)
 );

 // Valid under-16 + parentEmail -> 200 and sends signed guardian_consent_notice email to parent
 const okSub=await enrollment(
  new Request('https://test/api/enrollment/submit',{method:'POST',body:mkForm({parentEmail:'phuhuynh@example.com'})}),
  '/api/enrollment/submit',
  {db,actor:{uid:'u16',status:'pending',roles:[]},env,limit:async()=>true}
 );
 assert.equal(okSub.status,200);
 assert.equal(sentMails.length,1);
 const mailPayload=JSON.parse(sentMails[0].body.payload);
 assert.equal(mailPayload.email,'phuhuynh@example.com');
 assert.match(mailPayload.subject,/^\[Trung tâm bồi dưỡng năng khiếu\]/);
 assert.match(mailPayload.body,/dưới 16 tuổi/i);

 // Age >= 16 succeeds without guardianConsent
 const okAdult=await enrollment(
  new Request('https://test/api/enrollment/submit',{method:'POST',body:mkForm({dateOfBirth:'2008-01-10',guardianConsent:'false'})}),
  '/api/enrollment/submit',
  {db,actor:{uid:'u18',status:'pending',roles:[]},env,limit:async()=>true}
 );
 assert.equal(okAdult.status,200);

 // Approving under-16 student without guardianVerified:true -> 400; with guardianVerified:true -> 200 + records guardian_verification
 const reviewDb={
  async rpc(name,args){
   if(name==='mc_record_consent'){consentRpcCalls.push(args);return {data:null,error:null};}
   return {data:'evt-approve',error:null};
  },
  from(table){
   return {
    select(){return this;},eq(){return this;},
    async maybeSingle(){
     if(table==='mc_enrollment_requests'){
      return {data:{id:'enr-u16',uid:'u16',applicant_role:'student',class_id:'class1',date_of_birth:'2013-06-15',parent_phone:'0912345678',version:1,status:'pending'},error:null};
     }
     if(table==='mc_classes')return {data:{id:'class1'},error:null};
     if(table==='mc_accounts')return {data:{status:'pending',roles:[],pending_staff_role:null},error:null};
     return {data:null,error:null};
    }
   };
  }
 };
 const adminActor={uid:'adm1',status:'active',roles:['admin'],memberships:[]};
 await assert.rejects(
  ()=>enrollment(
   new Request('https://test/api/admin/enrollments/review',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({requestId:'enr-u16',version:1,action:'approve',classId:'class1'})}),
   '/api/admin/enrollments/review',
   {db:reviewDb,actor:adminActor,env:{},limit:async()=>true}
  ),
  err=>err?.status===400&&/dưới 16 tuổi/.test(err.message)
 );
 const okReview=await enrollment(
  new Request('https://test/api/admin/enrollments/review',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({requestId:'enr-u16',version:1,action:'approve',classId:'class1',guardianVerified:true})}),
  '/api/admin/enrollments/review',
  {db:reviewDb,actor:adminActor,env:{},limit:async()=>true}
 );
 assert.equal(okReview.status,200);
 assert.equal(consentRpcCalls.length,1);
 assert.equal(consentRpcCalls[0].p_scope,'guardian_verification');
 assert.equal(consentRpcCalls[0].p_uid,'u16');
 assert.equal(consentRpcCalls[0].p_meta.verifiedBy,'adm1');
});
