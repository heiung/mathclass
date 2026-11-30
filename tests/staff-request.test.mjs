import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {enrollment} from '../worker/enrollment-handler.mjs';
import {notifyStaffRequest} from '../worker/staff-request-mail.mjs';

const env={MAIL_SECRET:'x'.repeat(40),MAIL_ENDPOINT:'https://script.google.com/macros/s/test/exec'};
const request=(role,{consentPrivacy=true,policyVersion='1.1'}={})=>new Request('https://test/api/enrollment/staff-request',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({role,...(consentPrivacy===undefined?{}:{consentPrivacy}),...(policyVersion?{policyVersion}:{})})});

test('staff notification is signed in UTF-8, addressed to the official admin and deduplicated',async()=>{
 const account={uid:'some-uid',display_name:'Giáo viên thử',email:'test@example.com'},messages=[];
 const send=async(_url,options)=>{const envelope=JSON.parse(options.body);const expected=createHmac('sha256',env.MAIL_SECRET).update([envelope.timestamp,envelope.nonce,envelope.payload].join('\n')).digest('hex');assert.equal(envelope.signature,expected);messages.push(JSON.parse(envelope.payload));return new Response(JSON.stringify({ok:true}),{status:200});};
 assert.equal(await notifyStaffRequest(env,account,'teacher',send),true);
 assert.equal(await notifyStaffRequest(env,account,'teacher',send),true);
 assert.equal(messages[0].email,'admin@example.com');
 assert.match(messages[0].body,/Giáo viên thử/);assert.match(messages[0].htmlBody,/Giáo viên thử/);assert.equal(messages[0].eventId,messages[1].eventId);
 assert.ok(messages[0].body.includes('https://mathcenter.example.com/admin/staff'));
 assert.ok(messages[0].htmlBody.includes('https://mathcenter.example.com/admin/staff'));
 assert.ok(messages[0].htmlBody.includes('https://mathcenter.example.com/overview'));
 assert.doesNotMatch(messages[0].body,/\/app\b/);
 assert.doesNotMatch(messages[0].htmlBody,/\/app\b/);
 assert.equal(await notifyStaffRequest(env,account,'assistant',async()=>{throw Error('offline')}),false);
});

test('teacher and assistant requests stay pending; repeats are safe and existing enrollment is protected',async()=>{
 for(const role of ['teacher','assistant']){
  const account={uid:'pending-user',display_name:'Người thử',email:'test@example.com',status:'pending',roles:[]};let enrollmentRow=null;
  const db={from(table){const q={filters:[],select(){return this},eq(k,v){this.filters.push([k,v]);return this},update(change){this.change=change;return this},async maybeSingle(){return {data:table==='mc_accounts'?{...account,roles:[...account.roles]}:enrollmentRow}},then(resolve){if(this.change){assert.equal(table,'mc_accounts');if(account.status==='pending'&&account.roles.length===0){account.roles=this.change.roles;return Promise.resolve({data:[{uid:account.uid}]}).then(resolve)}return Promise.resolve({data:[]}).then(resolve)}return Promise.resolve({data:[]}).then(resolve)}};return q}};
  const originalFetch=globalThis.fetch;globalThis.fetch=async()=>new Response(JSON.stringify({ok:true}),{status:200});
  try{
   const actor=()=>({uid:account.uid,status:account.status,roles:[...account.roles],memberships:[],childMemberships:[]});
   const send=r=>enrollment(request(r),'/api/enrollment/staff-request',{db,actor:actor(),env,limit:async()=>true});
   const res=await send(role);assert.deepEqual(await res.json(),{ok:true,notificationStatus:'sent'});assert.equal(account.status,'pending');assert.deepEqual(account.roles,[role]);
   assert.equal((await send(role)).status,200);
   await assert.rejects(send(role==='teacher'?'assistant':'teacher'),e=>e.status===409);
   enrollmentRow={id:'existing'};await assert.rejects(send(role),e=>e.status===409);
  }finally{globalThis.fetch=originalFetch;}
 }
});

test('invalid staff roles and active accounts cannot submit staff requests',async()=>{
 const db={from(){throw Error('must not read account')}};
 for(const actor of [{uid:'u',status:'pending',roles:[]},{uid:'u',status:'active',roles:['student']}]){
  await assert.rejects(enrollment(request(actor.status==='active'?'teacher':'admin'),'/api/enrollment/staff-request',{db,actor,env,limit:async()=>true}),e=>e.status===(actor.status==='active'?403:400));
 }
 await assert.rejects(
  enrollment(request('teacher',{consentPrivacy:false}),'/api/enrollment/staff-request',{db,actor:{uid:'u',status:'pending',roles:[]},env,limit:async()=>true}),
  e=>e.status===400&&/Chính sách bảo vệ dữ liệu cá nhân/.test(e.message)
 );
});

test('staff-request uses atomic RPC mc_request_staff_role, surfaces pendingStaffRole on my-status, and blocks enrollment conflict on submit/review',async()=>{
 const account={uid:'pending-rpc',display_name:'GV Thử',email:'gv@example.com',status:'pending',roles:[],pending_staff_role:null};
 const enrollmentRow={id:'req-conflict',uid:'pending-rpc',applicant_role:'student',status:'pending',class_id:'c1',version:1};
 const rpcCalls=[];
 const db={
  async rpc(name,args){
   rpcCalls.push({name,args});
   if(name==='mc_request_staff_role'){
    account.pending_staff_role=args.p_role;
    return {data:args.p_role,error:null};
   }
   return {data:null,error:null};
  },
  from(table){
   return {
    select(){return this;},eq(){return this;},
    async maybeSingle(){
     if(table==='mc_accounts')return {data:{...account},error:null};
     if(table==='mc_enrollment_requests')return {data:null,error:null};
     if(table==='mc_classes')return {data:{id:'c1'},error:null};
     return {data:null,error:null};
    }
   };
  }
 };
 const origFetch=globalThis.fetch;
 globalThis.fetch=async()=>new Response(JSON.stringify({ok:true}),{status:200});
 try{
  const res=await enrollment(request('teacher'),'/api/enrollment/staff-request',{db,actor:{uid:'pending-rpc',status:'pending',roles:[],pendingStaffRole:null},env,limit:async()=>true});
  assert.deepEqual(await res.json(),{ok:true,notificationStatus:'sent'});
  assert.equal(rpcCalls[0].name,'mc_request_staff_role');
  assert.deepEqual(account.roles,[]);
  assert.equal(account.pending_staff_role,'teacher');

  const statusRes=await enrollment(new Request('https://test/api/enrollment/my-status'),'/api/enrollment/my-status',{db,actor:{uid:'pending-rpc',status:'pending',roles:[],pendingStaffRole:'teacher'},env,limit:async()=>true});
  assert.deepEqual(await statusRes.json(),{hasRequest:false,status:'staff_pending',staffRole:'teacher'});

  await assert.rejects(
   enrollment(new Request('https://test/api/enrollment/submit',{method:'POST',body:new FormData()}),'/api/enrollment/submit',{db,actor:{uid:'pending-rpc',status:'pending',roles:[],pendingStaffRole:'teacher'},env,limit:async()=>true}),
   e=>e.status===409
  );

  const reviewDb={
   from(table){
    return {
     select(){return this;},eq(){return this;},
     async maybeSingle(){
      if(table==='mc_enrollment_requests')return {data:enrollmentRow,error:null};
      if(table==='mc_classes')return {data:{id:'c1'},error:null};
      if(table==='mc_accounts')return {data:{status:'pending',roles:[],pending_staff_role:'teacher'},error:null};
      return {data:null,error:null};
     }
    };
   }
  };
  await assert.rejects(
   enrollment(new Request('https://test/api/admin/enrollments/review',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({requestId:'req-conflict',version:1,action:'approve',classId:'c1'})}),'/api/admin/enrollments/review',{db:reviewDb,actor:{uid:'adm',status:'active',roles:['admin'],memberships:[]},env,limit:async()=>true}),
   e=>e.status===409
  );
 }finally{
  globalThis.fetch=origFetch;
 }
});
