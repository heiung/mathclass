// Copyright (c) 2026 HeiuNG. All Rights Reserved.
import {createClient} from '@supabase/supabase-js';
import {createHmac} from 'node:crypto';
import {createSupabaseOtpStore,createSupabaseSessionStore,createSupabaseRateLimiter,invalidateSupabaseSessionCache} from './supabase-stores.mjs';
import {createD1OtpStore,createD1SessionStore,invalidateD1SessionCache} from './d1-stores.mjs';
import {createD1RateLimiter} from './d1-rate-limit.mjs';
import {createHybridDb} from './d1-practice-store.mjs';
import {scheduleCompactAttemptSync,ensureD1BackfilledFromSupabase} from './d1-supabase-sync.mjs';
import {createFirebaseVerifier, invalidateFirebaseIdentityCache} from './firebase-identity.mjs';
import {createSupabaseRepository,invalidateSupabaseActorCache} from './supabase-repository.mjs';
import {readOverview} from './overview.mjs';
import {createPracticeHandler} from './practice-handler.mjs';
import {createSupabasePracticeRepository} from './supabase-practice-repository.mjs';
import { videoMedia, isVideoMediaPath } from './video-stream.mjs';
import {business} from './business.mjs';
import {isNoticeMediaPath,noticeMedia} from './notices.mjs';
import {practiceMedia} from './practice-drive.mjs';
import {enrollment} from './enrollment-handler.mjs';
import {verifyReminderTick,runLessonReminders} from './lesson-reminders.mjs';
import {resolveAttendanceMail,verifyAttendanceMailRequest} from './attendance-mail.mjs';
import {ApiError,data,demand,string,accountProfile,assertEmbeddedMediaRequest,isDownloaderUserAgent,isMissingPendingStaffSchemaError} from './policy.mjs';
import {logSafeError} from './safe-log.mjs';
import {applicationSession,readJson,json,withCors} from './http.mjs';
import {
  hashSessionToken,
  hashClientIp,
  classifyAuditRequest,
  extractAuditDetails,
  recordAuditLog,
  removeActivePresence,
  handleTelemetryHeartbeat
} from './ops-telemetry.mjs';
import { recordOpsUsageSample } from './ops-quotas.mjs';
import { recordDurableConsent, syncSignupConsentToAccount } from './consent-evidence.mjs';
import otpModule from '../server/domain/otp.cjs';
import authModule from '../server/domain/auth-flow.cjs';
import mailModule from '../server/integrations/apps-script-mail.cjs';
import authErrorModule from '../server/domain/auth-error.cjs';
const {AuthError}=authErrorModule;
const {createOtpService}=otpModule,{createAuthFlow}=authModule,{sendOtpEmail}=mailModule;
export function createWorker(dependencies={}){let mediaActive=0,healthCache=null;return {async fetch(request,env,ctx){
 const startedAt=Date.now();
 const path=new URL(request.url).pathname,origin=request.headers.get('origin');
 const allowed=env.ALLOWED_ORIGIN==='https://mathcenter.example.com'?env.ALLOWED_ORIGIN:null;
 const reply=r=>withCors(r,allowed&&origin===allowed?allowed:null);
 const d1=dependencies.d1||env?.MC_D1||env?.DB||null;
 const createBoundedDb=urlOrigin=>{
  const baseDb=dependencies.db||createClient(urlOrigin,env.SUPABASE_SECRET,{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:(input,init)=>fetch(input,{...init,signal:init?.signal||AbortSignal.timeout(20000)})}});
  return d1?createHybridDb(baseDb,d1,{onSubmittedAttempt:()=>scheduleCompactAttemptSync(d1,baseDb,ctx)}):baseDb;
 };
 let auditDb=dependencies.db||null;
 const auditContext={actor:null,uid:null,email:'',name:'',role:'',sessionId:null,overrideAction:'',overrideSummary:'',rawBody:null,meta:{}};
 const captureAuditBody=async()=>{
  if(request.method!=='POST'||!request.body)return;
  const ct=String(request.headers.get('content-type')||'').toLowerCase();
  if(!ct.startsWith('application/json'))return;
  try{
   const text=await request.clone().text();
   if(text&&text.length<=65536)auditContext.rawBody=JSON.parse(text);
  }catch{}
 };
 const finish=async response=>{
  try{
   const status=response?.status||200;
   const classified=classifyAuditRequest(request.method,path,status);
   if(classified.shouldLog&&auditDb){
    const details=extractAuditDetails({method:request.method,path,body:auditContext.rawBody,headers:request.headers,classified});
    const baseSummary=auditContext.overrideSummary||classified.summary;
    const summary=!auditContext.overrideSummary&&details.summarySuffix&&status<400?`${baseSummary} · ${details.summarySuffix}`:baseSummary;
    const entry={
     createdAt:Date.now(),
     actorUid:auditContext.actor?.uid||auditContext.uid||null,
     actorName:auditContext.actor?.name||auditContext.name||'',
     actorEmail:auditContext.actor?.email||auditContext.email||'',
     actorRole:auditContext.role||(Array.isArray(auditContext.actor?.roles)?auditContext.actor.roles[0]||'':''),
     category:classified.category,
     action:auditContext.overrideAction||classified.action,
     summary,
     targetType:classified.targetType,
     targetId:details.targetId||classified.targetId,
     httpMethod:request.method,
     route:classified.route,
     statusCode:status,
     outcome:classified.outcome,
     durationMs:Math.max(0,Date.now()-startedAt),
     cfColo:String(request?.cf?.colo||''),
     ipHash:hashClientIp(request,env?.MAIL_SECRET),
     meta:{...details.meta,...auditContext.meta}
    };
    const p=recordAuditLog(auditDb,entry);
    if(ctx&&typeof ctx.waitUntil==='function')ctx.waitUntil(p);
    else await p;
   }
   if(request.method!=='OPTIONS'&&path.startsWith('/api/')&&auditDb&&!dependencies.db){
    const cl=Number(response?.headers?.get?.('content-length'));
    const apiEgressBytes=Number.isFinite(cl)&&cl>0?cl:512;
    recordOpsUsageSample(auditDb,ctx,{requests:1,apiEgressBytes});
   }
  }catch{}
  return response;
 };
 try{
  if(path==='/api/health'&&request.method==='GET'){
   const configured=Boolean(allowed&&env.SUPABASE_URL==='https://demoprojectref000001.supabase.co'&&env.SUPABASE_SECRET&&env.MAIL_SECRET?.length>=32&&env.MAIL_ENDPOINT&&env.FIREBASE_API_KEY);
   let database='not_configured',d1Status=d1?'unavailable':'not_configured';
   if(configured){
    if(!healthCache||healthCache.until<=Date.now()){
     const check=(async()=>{
      const healthDb=dependencies.db||createClient(env.SUPABASE_URL,env.SUPABASE_SECRET,{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:(input,init)=>fetch(input,{...init,signal:AbortSignal.timeout(8000)})}});
      const [dbCheck,d1Check]=await Promise.all([
       (async()=>{try{
        const result=await healthDb.from('mc_accounts').select('uid').limit(1);
        return result.error?'unavailable':'ok';
       }catch{return 'unavailable';}})(),
       d1?(async()=>{try{
        await d1.prepare('SELECT 1 AS ok').first();
        return 'ok';
       }catch{return 'unavailable';}})():Promise.resolve('not_configured')
      ]);
      if(d1&&!dependencies.db&&dbCheck==='ok'&&d1Check==='ok'){
       await ensureD1BackfilledFromSupabase(d1,healthDb).catch(()=>{});
      }
      return {database:dbCheck,d1:d1Check};
     })();
     healthCache={until:Date.now()+30000,check};
    }
    const hc=await healthCache.check;
    database=hc.database;
    d1Status=hc.d1;
   }
   return reply(json({ok:true,version:'school-schedule-20261101',configured,ready:configured&&database==='ok'&&(!d1||d1Status==='ok'),checks:{database,d1:d1Status,firebase:'not_checked',mail:'not_checked',drive:'not_checked'}}));
  }
  if(request.method==='OPTIONS'){
   demand(origin===allowed&&allowed&&path.startsWith('/api/'),403);
   demand(['GET','POST'].includes(request.headers.get('access-control-request-method')),403);
   const requested=(request.headers.get('access-control-request-headers')||'').split(',').map(h=>h.trim().toLowerCase()).filter(Boolean);
   demand(requested.every(h=>['authorization','content-type','x-firebase-token'].includes(h)),403);
   return reply(new Response(null,{status:204,headers:{'access-control-allow-methods':'GET, POST','access-control-allow-headers':'authorization, content-type, x-firebase-token','access-control-max-age':'600','vary':'Access-Control-Request-Method, Access-Control-Request-Headers'}}));
  }
  if(path==='/api/internal/lesson-reminders'){
   const tick=await verifyReminderTick(request,env.MAIL_SECRET);
   demand(allowed&&env.SUPABASE_URL==='https://demoprojectref000001.supabase.co'&&env.SUPABASE_SECRET&&env.MAIL_ENDPOINT,503,'Dịch vụ chưa được cấu hình.');
   const db=createBoundedDb(env.SUPABASE_URL);
   return reply(json(await runLessonReminders(db,env,tick)));
  }
  if(path==='/api/internal/attendance-mail'){
   const jobs=await verifyAttendanceMailRequest(request,env.MAIL_SECRET);
   demand(allowed&&env.SUPABASE_URL==='https://demoprojectref000001.supabase.co'&&env.SUPABASE_SECRET,503);
   const db=createBoundedDb(env.SUPABASE_URL);
   const results=await Promise.allSettled(jobs.map(job=>resolveAttendanceMail(db,job)));
   return reply(json({items:results.map((result,index)=>({
    key:jobs[index].key,messages:result.status==='fulfilled'?result.value:null
   }))}));
  }
  const isProdRuntime = !dependencies.db;
  if(isNoticeMediaPath(path)){
   assertEmbeddedMediaRequest(request,allowed,{kind:'any',requireBrowserContext:isProdRuntime});
   demand(allowed && env.SUPABASE_URL==='https://demoprojectref000001.supabase.co' && env.SUPABASE_SECRET,503);
   const db=createBoundedDb(env.SUPABASE_URL);
   const noticeResp=reply(await noticeMedia(request,{db,env,requireSession:true,requireBrowserContext:isProdRuntime,cache:isProdRuntime,ctx}));
   if(noticeResp.ok&&String(noticeResp.headers.get('content-type')||'').startsWith('video/')){const h=new Headers(noticeResp.headers);h.set('cache-control','private, no-cache');return new Response(noticeResp.body,{status:noticeResp.status,headers:h});}
   return noticeResp;
  }
  if(path==='/api/practice-media'){
   assertEmbeddedMediaRequest(request,allowed,{kind:'image',requireBrowserContext:isProdRuntime});
   demand(allowed && env.MAIL_SECRET?.length>=32 && env.SUPABASE_URL==='https://demoprojectref000001.supabase.co' && env.SUPABASE_SECRET,503);
   const db=createBoundedDb(env.SUPABASE_URL);
   const mediaResp=reply(await practiceMedia(request,{db,env,openDrive:dependencies.openDrive,requireSession:true,cache:isProdRuntime,ctx}));
   if(mediaResp.ok){const h=new Headers(mediaResp.headers);h.set('cache-control','private, no-cache');return new Response(mediaResp.body,{status:mediaResp.status,headers:h});}
   return mediaResp;
  }
  if(isVideoMediaPath(path)){
   assertEmbeddedMediaRequest(request,allowed,{kind:'video',requireBrowserContext:isProdRuntime});
   demand(allowed && env.MAIL_SECRET?.length>=32 && env.SUPABASE_URL==='https://demoprojectref000001.supabase.co' && env.SUPABASE_SECRET,503);
   const db=createBoundedDb(env.SUPABASE_URL);
   const videoResp=reply(await videoMedia(request,{db,env,openDrive:dependencies.openDrive,requireSession:true,cache:isProdRuntime,ctx}));
   if(videoResp.ok){const h=new Headers(videoResp.headers);h.set('cache-control','private, no-cache');return new Response(videoResp.body,{status:videoResp.status,headers:h});}
   return videoResp;
  }
  demand(origin===allowed&&allowed,403,'Nguồn yêu cầu không hợp lệ.');demand(['GET','POST'].includes(request.method),405);
  demand(!isDownloaderUserAgent(request.headers.get('user-agent')||''),403,'Không hỗ trợ trình quản lý tải xuống hoặc công cụ tự động.');
  if(!env.SUPABASE_URL||!env.SUPABASE_SECRET||env.MAIL_SECRET?.length<32||!env.MAIL_SECRET||!env.MAIL_ENDPOINT||!env.FIREBASE_API_KEY) return reply(json({error:'Dịch vụ chưa được cấu hình.'},503));
  const url=new URL(env.SUPABASE_URL);demand(url.origin==='https://demoprojectref000001.supabase.co'&&url.pathname==='/'&&!url.search&&!url.hash,503);
  const enableReadCache=!dependencies.db||Boolean(dependencies.enableCache);
  const db=createBoundedDb(url.origin),repo=createSupabaseRepository(db,{cache:enableReadCache,cacheMaxEntries:5000,cacheTtlMs:60_000});
  auditDb=db;
  const verify=dependencies.verify||createFirebaseVerifier({projectId:'mathcenter',apiKey:env.FIREBASE_API_KEY,cacheMaxEntries:5000,cacheTtlMs:300_000});
  const limit=d1?createD1RateLimiter(d1):createSupabaseRateLimiter(db);
  // Separate purpose-specific key material from the mail signing key.
  const otpKey=createHmac('sha256',env.MAIL_SECRET).update('mc:otp-digest:v1').digest('base64url');
  // Google enforces the account's email quota; per-user/IP anti-abuse limits remain below.
  const otpStore=d1?createD1OtpStore(d1):createSupabaseOtpStore(db);
  const sessionStore=d1
   ?createD1SessionStore(d1,{cache:enableReadCache,cacheMaxEntries:5000,cacheTtlMs:60_000})
   :createSupabaseSessionStore(db,{cache:enableReadCache,cacheMaxEntries:5000,cacheTtlMs:60_000});
  const otp=createOtpService({store:otpStore,secret:otpKey,send:({email,code})=>sendOtpEmail({email,code,endpoint:env.MAIL_ENDPOINT,secret:env.MAIL_SECRET})});
  const auth=createAuthFlow({
   otp,
   sessions:sessionStore,
   verifyIdentity:verify,
   onVerified:user=>repo.ensureAccount(user),
   canSkipOtp:async user=>user.signInProvider==='google.com'&&user.emailVerified===true&&await repo.hasExistingAccount(user.uid),
   requireConsent:async(user,opts)=>user.signInProvider==='google.com'&&!(await repo.hasAccountRecord(user.uid))&&opts?.consentPrivacy!==true
  });
  if(path==='/api/auth/begin'||path==='/api/auth/complete'){
   demand(request.method==='POST',405);
   const firebaseToken=/^Bearer ([^\s]+)$/.exec(request.headers.get('authorization')||'')?.[1];
   if(path.endsWith('begin')){
    let googleRateChecked=false;
    if(firebaseToken){
     try{
      const preUser=await verify(firebaseToken);
      if(preUser?.signInProvider==='google.com'&&preUser?.emailVerified===true&&preUser?.uid){
       const [uidOk,ipOk]=await Promise.all([limit(request,'beginGoogle',preUser.uid),limit(request,'beginGoogleIp')]);
       if(!uidOk||!ipOk)throw new AuthError('AUTH_RATE_LIMITED','Vui lòng thử lại sau.',429,60);
       googleRateChecked=true;
      }
     }catch(err){
      if(err instanceof AuthError&&err.status===429)throw err;
     }
    }
    if(!googleRateChecked&&!await limit(request,'begin'))throw new AuthError('AUTH_RATE_LIMITED','Vui lòng thử lại sau.',429,60);
    let beginBody=null;
    if((request.headers.get('content-type')||'').toLowerCase().includes('application/json')){
     beginBody=await readJson(request,1024);
    }
    const consentPrivacy=beginBody?.consentPrivacy===true;
    const policyVersion=beginBody?.policyVersion!==undefined?string(beginBody.policyVersion,20):'1.2';
    const beginResult=await auth.begin(firebaseToken,{consentPrivacy,policyVersion});
    if(beginResult?.requiresConsent){
     auditContext.overrideAction='auth.consent_required';
     auditContext.overrideSummary='Yêu cầu xác nhận đồng ý trước khi tạo tài khoản Google mới';
    }else if(consentPrivacy){
     auditContext.meta.consentPrivacy=true;
     auditContext.meta.policyVersion=policyVersion;
     const verifiedUser=firebaseToken?await verify(firebaseToken).catch(()=>null):null;
     if(verifiedUser?.uid){
      auditContext.uid=auditContext.uid||verifiedUser.uid;
      auditContext.email=auditContext.email||verifiedUser.email||'';
      await recordDurableConsent({
       db,
       d1,
       env,
       uid:verifiedUser.uid,
       email:verifiedUser.email||'',
       scope:'account_signup',
       policyVersion,
       consentedAt:Date.now(),
       authProvider:verifiedUser.signInProvider||'',
       ipHash:hashClientIp(request,env.MAIL_SECRET),
       idempotencyKey:`account_signup:${verifiedUser.uid}:${policyVersion}`
      });
     }
    }
    if(beginResult?.authenticated&&beginResult?.token){
     try{
      const completedSession=await auth.authenticate(beginResult.token);
      if(completedSession?.uid){
       auditContext.uid=completedSession.uid;
       auditContext.sessionId=hashSessionToken(beginResult.token);
       const acc=await repo.actor(completedSession.uid).catch(()=>null);
       if(acc){auditContext.actor=acc;}
      }
     }catch{}
     auditContext.overrideAction='auth.login';
     auditContext.overrideSummary='Đăng nhập trực tiếp bằng Google thành công';
    }
    return await finish(reply(json(beginResult)));
   }
   if(!await limit(request,'complete'))throw new AuthError('AUTH_RATE_LIMITED','Vui lòng thử lại sau.',429,60);
   const b=await readJson(request,2048);const session=await auth.complete(firebaseToken,b.challengeId,b.code);
   try{
    const completedSession=await auth.authenticate(session.token);
    if(completedSession?.uid){
     auditContext.uid=completedSession.uid;
     auditContext.sessionId=hashSessionToken(session.token);
     await syncSignupConsentToAccount({db,d1,uid:completedSession.uid});
     const acc=await repo.actor(completedSession.uid).catch(()=>null);
     if(acc){auditContext.actor=acc;}
    }
   }catch{}
   return await finish(reply(json({token:session.token,expiresAt:session.expiresAt})));
  }
  const rawToken=applicationSession(request);
  const sessionId=hashSessionToken(rawToken);
  auditContext.sessionId=sessionId;
  const session=await auth.authenticate(rawToken);demand(session,401,'Vui lòng đăng nhập.');
  auditContext.uid=session.uid;
  const identity=await verify(request.headers.get('x-firebase-token'));demand(identity.uid===session.uid,401,'Phiên đăng nhập không hợp lệ.');
  auditContext.email=identity.email||'';
  auditContext.name=identity.name||'';
  if(Number.isSafeInteger(identity.validSinceMs)&&identity.validSinceMs>0&&Number.isSafeInteger(session.createdAt)&&session.createdAt<identity.validSinceMs-5000){
   await auth.logout(rawToken);
   await removeActivePresence(db,sessionId);
   invalidateFirebaseIdentityCache(session.uid);
   invalidateSupabaseActorCache(session.uid);
   invalidateSupabaseSessionCache(session.uid);
   invalidateD1SessionCache(session.uid);
   demand(false,401,'Phiên đăng nhập đã bị thu hồi. Vui lòng đăng nhập lại.');
  }
  if(path==='/api/auth/logout'){
   demand(request.method==='POST',405);
   const logoutActor=await repo.actor(session.uid).catch(()=>null);
   if(logoutActor)auditContext.actor=logoutActor;
   await auth.logout(rawToken);
   await removeActivePresence(db,sessionId);
   invalidateFirebaseIdentityCache(session.uid);
   invalidateSupabaseActorCache(session.uid);
   invalidateSupabaseSessionCache(session.uid);
   invalidateD1SessionCache(session.uid);
   return await finish(reply(json({ok:true})));
  }
  if(path==='/api/telemetry/heartbeat'){
   const hbActor=await repo.actor(session.uid).catch(()=>null);
   if(hbActor)auditContext.actor=hbActor;
   return await finish(reply(await handleTelemetryHeartbeat(request,{db,sessionId,session,rawToken,auth,uid:session.uid,actor:hbActor,env,ctx})));
  }
  if(path.startsWith('/api/enrollment/')||path.startsWith('/api/admin/enrollments')){
   let actor=await repo.actor(session.uid);
   if(!actor){
    let rawRes=await db.from('mc_accounts').select('uid,status,roles,pending_staff_role').eq('uid',session.uid).maybeSingle();
    if(rawRes?.error&&isMissingPendingStaffSchemaError(rawRes.error))rawRes=await db.from('mc_accounts').select('uid,status,roles').eq('uid',session.uid).maybeSingle();
    const raw=data(rawRes);demand(raw?.status==='pending');
    actor={...raw,pendingStaffRole:raw.pending_staff_role||null,memberships:[],childMemberships:[]};
   }
   auditContext.actor=actor;
   await captureAuditBody();
   return await finish(reply(await enrollment(request,path,{db,d1,actor,env,limit})));
  }
  const actor=await repo.actor(session.uid);
  if(!actor){
   const account=data(await db.from('mc_accounts').select('status').eq('uid',session.uid).maybeSingle());
   if(account?.status==='pending'&&path==='/api/bootstrap'&&request.method==='GET')return await finish(reply(json({accountStatus:'pending'})));
   return await finish(reply(json({code:account?.status==='pending'?'ACCOUNT_PENDING':'ACCOUNT_DISABLED',error:account?.status==='pending'?'Tài khoản đang chờ duyệt.':'Tài khoản chưa được cấp quyền hoặc đã bị khóa.'},403)));
  }
  auditContext.actor=actor;
  await captureAuditBody();
  if(request.method==='POST' && (/^\/api\/classes\/[A-Za-z0-9_-]+\/forum$/.test(path)||/^\/api\/forum\/(?:posts|comments)\/[A-Za-z0-9_-]+\/(?:comments|edit|moderate|delete)$/.test(path))) demand(await limit(request,'forum',actor.uid),429,'Bạn đã gửi nhiều bài viết. Vui lòng thử lại sau.');
  if(request.method==='POST' && (/^\/api\/classes\/[A-Za-z0-9_-]+\/lessons\/[A-Za-z0-9_-]+\/files$/.test(path)||/^\/api\/practice\/exams\/[A-Za-z0-9_-]+\/solutions\/files$/.test(path)||/^\/api\/notices\/[A-Za-z0-9_-]+\/files$/.test(path))) {
   demand(await limit(request,'media',actor.uid),429,'Bạn đã tải nhiều tệp. Vui lòng thử lại sau.');
   demand(mediaActive===0,429,'Hệ thống đang tải một tệp khác. Vui lòng thử lại sau.');
   mediaActive++;
   try {return await finish(reply(await (dependencies.business||business)(request,path,{db,actor,session,sessionId,env,limit,d1,openDrive:dependencies.openDrive,openYoutube:dependencies.openYoutube,cache:enableReadCache,ctx})));}
   finally {mediaActive--;}
  }
  const profile=accountProfile(actor);
  if(path==='/api/bootstrap'){
   demand(request.method==='GET',405);const classes=await repo.classesFor(actor);
   return await finish(reply(json({accountStatus:'active',me:profile,classes,overview:await readOverview(db,classes)})));
  }
  if(request.method==='GET'&&path==='/api/me')return await finish(reply(json(profile)));
  if(request.method==='GET'&&path==='/api/classes')return await finish(reply(json({items:await repo.classesFor(actor)})));
  const attempt=/^\/api\/exams\/([A-Za-z0-9_-]{1,128})\/attempts\/([A-Za-z0-9_-]{16,100})$/.exec(path),exam=/^\/api\/exams\/([A-Za-z0-9_-]{1,128})$/.exec(path);
  if((request.method==='GET'&&(attempt||exam))||(request.method==='POST'&&attempt)){const m=attempt||exam;return await finish(reply(await createPracticeHandler({auth,accounts:repo,repository:createSupabasePracticeRepository(db)})(request,{examId:m[1],attemptId:m[2],action:attempt?(request.method==='POST'?'submit':'result'):'read',actor})));}
  const submission=/^\/api\/assignments\/([A-Za-z0-9_-]{1,128})\/submissions$/.exec(path);
  if(request.method==='POST'&&submission){
   return await finish(reply(json({error:'Học sinh không nộp bài tập trực tuyến trên hệ thống. Vui lòng hoàn thành bài tập để Thầy/Cô kiểm tra tại lớp.'},403)));
  }
  return await finish(reply(await (dependencies.business||business)(request,path,{db,actor,session,sessionId,env,limit,d1,openDrive:dependencies.openDrive,openYoutube:dependencies.openYoutube,cache:enableReadCache,ctx})));
 }catch(error){
  if(!(error instanceof AuthError)&&!(error instanceof ApiError)&&!(error instanceof RangeError)){
   logSafeError('MC_UNEXPECTED_ERROR',{path,error});
  }
  if(error instanceof AuthError){
   const response=json({code:error.code,error:error.message,...(error.retryAfter?{retryAfter:error.retryAfter}:{})},error.status);
   if(error.retryAfter)response.headers.set('retry-after',String(error.retryAfter));
   return await finish(reply(response));
  }
  const status=error instanceof ApiError?error.status:error instanceof RangeError?413:error instanceof SyntaxError||error instanceof TypeError?400:500;
  const response=json({error:error instanceof ApiError?error.message:error instanceof RangeError?'Dữ liệu quá lớn.':'Không thể xử lý yêu cầu. Vui lòng thử lại.'},status);
  if(error instanceof ApiError&&error.contentRange)response.headers.set('content-range',error.contentRange);
  return await finish(reply(response));
 }
}};}
export default createWorker();
