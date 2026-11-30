// Copyright (c) 2026 HeiuNG. All Rights Reserved.
import {classCanRead,staffCan,studentScope,canReadStudentRecord} from './policy.mjs';
import { applicationSession } from './http.mjs';
import practiceModule from '../server/domain/practice.cjs';
const {createPracticeService}=practiceModule;
const json=(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
export function createPracticeHandler({auth,accounts,repository,clock}) {
 const service=createPracticeService({
  repository,
  clock,
  authorize:async(actor,exam,action)=>{
   if(action!=='result')return actor.roles.includes('student')&&actor.memberships.some(m=>m.class_id===exam.classId&&m.member_role==='student');
   if(classCanRead(actor,exam.classId))return true;
   if(actor?.status!=='active')return false;
   if(actor.roles.includes('student')&&(actor.historicalStudentClassIds||[]).includes(exam.classId))return true;
   if(actor.roles.includes('parent')&&Array.isArray(actor.linkedStudentIds)&&actor.linkedStudentIds.length>0&&(actor.historicalChildMemberships||[]).some(m=>m.class_id===exam.classId&&actor.linkedStudentIds.includes(m.uid)))return true;
   return false;
  },
  canReadAttempt:async(actor,exam,attempt)=>canReadStudentRecord(actor,exam.classId,attempt.uid)
 });
 return async (request,{examId,attemptId,action,actor:verifiedActor})=>{
  try {
   let actor=verifiedActor;
   if(!actor){
    const token=applicationSession(request);
    const session=await auth.authenticate(token);if(!session)return json({error:'Vui lòng đăng nhập.'},401);
    actor=await accounts.actor(session.uid);if(!actor)return json({error:'Không có quyền truy cập.'},403);
   }
   if(action==='read')return json(await service.read(actor,examId));
   if(action==='result')return json(await service.result(actor,examId,attemptId));
   if(action==='submit'){
    const n=Number(request.headers.get('content-length')||0);if(!Number.isFinite(n)||n>65536)return json({error:'Dữ liệu quá lớn.'},413);
    if(!request.body)return json({error:'Dữ liệu không hợp lệ.'},400);
    const reader=request.body.getReader();let size=0,chunks=[];
    try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>65536){await reader.cancel();return json({error:'Dữ liệu quá lớn.'},413);}chunks.push(value);}}finally{reader.releaseLock();}
    const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}
    const body=JSON.parse(new TextDecoder().decode(bytes));return json(await service.submit(actor,examId,attemptId,body.responses),201);
   }
   return json({error:'Không tìm thấy.'},404);
  }catch(_){return json({error:'Không thể xử lý yêu cầu.'},400);}
 };
}


