import test from 'node:test';
import assert from 'node:assert/strict';
import {enrollment} from '../worker/enrollment-handler.mjs';

test('multipart registration uploads typed image bytes, logs consent evidence, and saves the selected applicant role',async t=>{
 const saved=[],audits=[],uploaded=[];
 const db={async rpc(name,args){assert.equal(name,'mc_submit_enrollment');saved.push(args.p_row);audits.push({event:`consent_privacy:${args.p_policy}`,version:args.p_row.version});return {data:args.p_id};},from(table){return {select(){return this;},eq(){return this;},in(){return this;},async maybeSingle(){return {data:table==='mc_classes'?{id:'class1'}:null};},insert(row){if(table==='mc_enrollment_audit')audits.push(row);else saved.push(row);return this;},then(resolve){resolve({data:[{id:'request1'}]});}};}};
 t.mock.method(globalThis,'fetch',async(url,options)=>{assert.match(url,/\/storage\/v1\/object\/mc-materials\/profiles\/test-user\//);assert.ok(options.body instanceof Uint8Array);uploaded.push(options.body);return {ok:true};});
 for(const role of ['student','parent']){
  const form=new FormData();for(const [key,value]of Object.entries({applicantRole:role,classId:'class1',schoolYearId:'year1',fullName:'QA Student',dateOfBirth:'2014-01-01',schoolName:'QA School',parentName:'QA Parent',parentPhone:'0900000000',parentRelation:'mother',consentPrivacy:'true',policyVersion:'1.0'}))form.set(key,value);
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
 const form=new FormData();for(const [key,value] of Object.entries({applicantRole:'student',classId:'class1',schoolYearId:'year1',fullName:'QA Student',dateOfBirth:'2014-01-01',schoolName:'QA School',parentName:'QA Parent',parentPhone:'0900000000',parentRelation:'mother',consentPrivacy:'true'}))form.set(key,value);
 const response=await enrollment(new Request('https://test/api/enrollment/submit',{method:'POST',body:form}),'/api/enrollment/submit',{db,actor:{uid:'test-user',status:'pending',roles:[]},env:{},limit:async()=>true});
 assert.equal(response.status,200);assert.equal(saved[0].photo_path,'');assert.equal(audits[0].event,'consent_privacy:1.0');
});

test('revising a registration without a new upload preserves the existing image',async t=>{
 const saved=[],audits=[];
 const db={async rpc(name,args){assert.equal(name,'mc_submit_enrollment');saved.push(args.p_row);audits.push({event:`consent_privacy:${args.p_policy}`,version:args.p_row.version});return {data:args.p_id};},from(table){return {select(){return this;},eq(){return this;},in(){return this;},async maybeSingle(){return {data:table==='mc_classes'?{id:'class1'}:{id:'request1',version:1,status:'needs_revision',photo_path:'profiles/test-user/existing.png'}};},update(row){saved.push(row);return this;},insert(row){audits.push(row);return this;},then(resolve){resolve({data:[{id:'request1'}]});}};}};
 t.mock.method(globalThis,'fetch',async()=>{throw Error('An unchanged photo must not contact file storage');});
 const form=new FormData();for(const [key,value] of Object.entries({applicantRole:'student',classId:'class1',schoolYearId:'year1',fullName:'QA Student',dateOfBirth:'2014-01-01',schoolName:'QA School',parentName:'QA Parent',parentPhone:'0900000000',parentRelation:'mother',consentPrivacy:'true'}))form.set(key,value);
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
  for(const [key,value] of Object.entries({applicantRole:'student',classId:'class1',schoolYearId:'year1',fullName:'QA Student',dateOfBirth:'2014-01-01',schoolName:'QA School',parentName:'QA Parent',parentPhone:'0900000000',parentRelation:'mother',consentPrivacy:'true'}))form.set(key,value);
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
