import test from 'node:test';
import assert from 'node:assert/strict';
import {
 createSupabaseOtpStore,
 createSupabaseSessionStore,
 invalidateSupabaseSessionCache,
 createSupabaseRateLimiter,
 SESSION_CACHE_MAX_ENTRIES,
 SESSION_CACHE_TTL_MS
} from '../worker/supabase-stores.mjs';
import {
 createSupabaseRepository,
 invalidateSupabaseActorCache,
 ACTOR_CACHE_MAX_ENTRIES,
 ACTOR_CACHE_TTL_MS
} from '../worker/supabase-repository.mjs';
test('OTP updates retry concurrent changes and never ignore database errors',async()=>{
 let row={version:1,payload:{attempts:0}}, conflict=true;
 const db = { from() { return {
   select() { return { eq() { return { maybeSingle: async()=>({data:row,error:null}) }; } }; },
   update(value) { return { eq() { return { eq() { return { select: async()=>{
     if(conflict){conflict=false;row={version:2,payload:{attempts:1}};return {data:[],error:null};}
     row=value;return {data:[{version:value.version}],error:null};
   } }; } }; } }; }
 }; } };
 const store=createSupabaseOtpStore(db);
 assert.equal(await store.update('uid',prev=>({next:{attempts:prev.attempts+1},value:prev.attempts+1})),2);
 assert.equal(row.payload.attempts,2);
 const bad={from(){return {select(){return {eq(){return {maybeSingle:async()=>({error:{code:'offline'}})};}};}};}};
 await assert.rejects(createSupabaseOtpStore(bad).update('uid',()=>({next:null,value:false})),/Database request failed/);
});
test('rate limiting fails closed without trusted IP and calls an atomic database function',async()=>{
 let called=0;const db={rpc:async(name,args)=>{called++;assert.equal(name,'mc_consume_rate');assert.match(args.p_id,/^[a-f0-9]{64}$/);return {data:true,error:null};}};
 const limit=createSupabaseRateLimiter(db,()=>1800000000000);
 assert.equal(await limit(new Request('https://example.test'),'begin'),false);assert.equal(called,0);
 assert.equal(await limit(new Request('https://example.test',{headers:{'CF-Connecting-IP':'192.0.2.1'}}),'begin'),true);assert.equal(called,1);
});
test('every rate policy fits the database function limit, including forum and media',async()=>{
 const db={rpc:async(_name,{p_max})=>p_max>=1 && p_max<=100?{data:true}:{error:{message:'invalid rate limit'}}};
 const limit=createSupabaseRateLimiter(db,()=>1800000000000);
 const request=new Request('https://example.test',{headers:{'CF-Connecting-IP':'192.0.2.1'}});
 for(const action of ['begin','complete','enrollment','urgent','staffRequest','forum','media']) assert.equal(await limit(request,action),true,action);
});
test('classroom shared Wi-Fi supports 45+ simultaneous logins and isolates per-uid limits',async()=>{
 const counts=new Map();
 let now=1800000000000;
 const db={
  async rpc(name,{p_id,p_max}){
   assert.equal(name,'mc_consume_rate');
   const next=(counts.get(p_id)||0)+1;
   if(next>p_max)return {data:false,error:null};
   counts.set(p_id,next);
   return {data:true,error:null};
  }
 };
 const limit=createSupabaseRateLimiter(db,()=>now);
 const sharedReq=new Request('https://example.test',{headers:{'CF-Connecting-IP':'203.0.113.50'}});
 for(let i=1;i<=80;i++)assert.equal(await limit(sharedReq,'begin'),true,`begin ${i}`);
 assert.equal(await limit(sharedReq,'begin'),false);
 for(let i=1;i<=100;i++)assert.equal(await limit(sharedReq,'complete'),true,`complete ${i}`);
 assert.equal(await limit(sharedReq,'complete'),false);
 now+=300000;
 assert.equal(await limit(sharedReq,'complete'),true);
 assert.equal(await limit(sharedReq,'begin'),false);
 now+=600000;
 assert.equal(await limit(sharedReq,'begin'),true);

 // Per-uid subject scoping prevents one student from exhausting another student's quota on shared Wi-Fi
 for(let i=1;i<=3;i++)assert.equal(await limit(sharedReq,'urgent','student-1'),true);
 assert.equal(await limit(sharedReq,'urgent','student-1'),false);
 assert.equal(await limit(sharedReq,'urgent','student-2'),true);

 // Fails closed on missing IP or invalid subject
 assert.equal(await limit(new Request('https://example.test'),'urgent','student-1'),false);
 assert.equal(await limit(sharedReq,'urgent',123),false);
 assert.equal(await limit(sharedReq,'urgent','u'.repeat(129)),false);
});

test('session store cache deduplicates concurrent reads, respects TTL/LRU, and invalidates on delete or race',async()=>{
 assert.ok(SESSION_CACHE_MAX_ENTRIES>=2000);
 assert.equal(SESSION_CACHE_TTL_MS,15_000);
 invalidateSupabaseSessionCache();
 let now=1_800_000_000_000;
 let dbReads=0;
 let releaseSlowRead;
 const slowReadEntered=new Promise(resolve=>{releaseSlowRead=resolve;});
 let resolveSlowRead;
 const sid1='1'.repeat(64);
 const sid2='2'.repeat(64);
 const sid3='3'.repeat(64);
 const sessionsById=new Map([
  [sid1,{uid:'u1',created_at:now-1000,expires_at:now+3_600_000}],
  [sid2,{uid:'u2',created_at:now-1000,expires_at:now+3_600_000}],
  [sid3,{uid:'u3',created_at:now-1000,expires_at:now+3_600_000}]
 ]);
 const db={
  from(table){
   assert.equal(table,'mc_sessions');
   let targetId='';
   let action='select';
   return {
    select(){return this;},
    delete(){action='delete';return this;},
    eq(k,v){if(k==='id')targetId=v;return this;},
    async maybeSingle(){
     dbReads++;
     if(targetId===sid2 && releaseSlowRead){
      const notify=releaseSlowRead;
      releaseSlowRead=null;
      notify();
      await new Promise(resolve=>{resolveSlowRead=resolve;});
     }
     return {data:sessionsById.get(targetId)||null,error:null};
    },
    then(resolve){
     if(action==='delete')sessionsById.delete(targetId);
     resolve({data:null,error:null});
    }
   };
  }
 };

 const store=createSupabaseSessionStore(db,{cache:true,cacheMaxEntries:2,cacheTtlMs:15_000,clock:()=>now});
 // 5 parallel gets collapse into 1 DB query
 const parallel=await Promise.all([store.get(sid1),store.get(sid1),store.get(sid1),store.get(sid1),store.get(sid1)]);
 assert.equal(dbReads,1);
 assert.ok(parallel.every(s=>s?.uid==='u1'));

 // In-flight invalidation prevents stale write-back
 const inflight=store.get(sid2);
 await slowReadEntered;
 invalidateSupabaseSessionCache('u2');
 resolveSlowRead();
 assert.equal((await inflight).uid,'u2');
 assert.equal(dbReads,2);
 await store.get(sid2);
 assert.equal(dbReads,3);

 // LRU keeps sid2 (most recent) and sid3, evicting sid1 when maxEntries=2
 await store.get(sid3);
 assert.equal(dbReads,4);
 await store.get(sid2);
 assert.equal(dbReads,4);
 await store.get(sid1);
 assert.equal(dbReads,5);

 // TTL expiry triggers fresh DB read; extend updates DB + invalidates cache; delete invalidates immediately
 now+=15_001;
 await store.get(sid1);
 assert.equal(dbReads,6);

 const extendedUntil = now + 2_592_000_000;
 const updateDb={
  from(table){
   assert.equal(table,'mc_sessions');
   let targetId='';
   let patch=null;
   return {
    select(){return this;},
    update(p){patch=p;return this;},
    eq(k,v){
     if(k==='id')targetId=v;
     if(patch && sessionsById.has(targetId)){
      Object.assign(sessionsById.get(targetId),patch);
      return Promise.resolve({data:null,error:null});
     }
     return this;
    },
    async maybeSingle(){dbReads++;return {data:sessionsById.get(targetId)||null,error:null};}
   };
  }
 };
 const updateStore=createSupabaseSessionStore(updateDb,{cache:true,cacheMaxEntries:2,cacheTtlMs:15_000,clock:()=>now});
 await updateStore.extend(sid1, extendedUntil);
 const afterExtend = await updateStore.get(sid1);
 assert.equal(afterExtend?.expiresAt, extendedUntil);
 assert.equal(dbReads,7);

 await store.delete(sid1);
 assert.equal(await store.get(sid1),null);
 invalidateSupabaseSessionCache();
});

test('actor cache deduplicates concurrent loads, clones arrays safely, skips null/inactive, and invalidates immediately',async()=>{
 assert.ok(ACTOR_CACHE_MAX_ENTRIES>=2000);
 assert.equal(ACTOR_CACHE_TTL_MS,15_000);
 invalidateSupabaseActorCache();
 let now=1_800_000_000_000;
 let accountQueries=0;
 let membershipQueries=0;
 let activeStatus='active';
 let releaseSlowActor;
 const slowActorEntered=new Promise(resolve=>{releaseSlowActor=resolve;});
 let resolveSlowActor;

 const db={
  from(table){
   let eqUid='';
   return {
    select(){return this;},
    eq(k,v){if(k==='uid')eqUid=v;return this;},
    in(){return this;},
    async maybeSingle(){
     if(table==='mc_accounts'){
      accountQueries++;
      if(eqUid==='stu-race' && releaseSlowActor){
       const notify=releaseSlowActor;
       releaseSlowActor=null;
       notify();
       await new Promise(resolve=>{resolveSlowActor=resolve;});
      }
      if(eqUid==='stu-null')return {data:null,error:null};
      return {data:{uid:eqUid,display_name:'Student',email:`${eqUid}@example.com`,status:activeStatus,roles:['student'],student_code:'HS01'},error:null};
     }
     return {data:null,error:null};
    },
    then(resolve){
     if(table==='mc_class_memberships')membershipQueries++;
     resolve({data:table==='mc_class_memberships'?[{class_id:'c1',member_role:'student',permissions:[],status:'active'}]:[],error:null});
    }
   };
  }
 };

 const repo=createSupabaseRepository(db,{cache:true,cacheMaxEntries:10,cacheTtlMs:15_000,clock:()=>now});
 // 4 concurrent actor('stu-1') calls collapse into 1 set of DB queries
 const batch=await Promise.all([repo.actor('stu-1'),repo.actor('stu-1'),repo.actor('stu-1'),repo.actor('stu-1')]);
 assert.equal(accountQueries,1);
 assert.equal(membershipQueries,1);

 // Returned actor must be cloned so caller mutations cannot poison cache
 batch[0].roles.push('admin');
 batch[0].memberships[0].class_id='hacked';
 const freshCached=await repo.actor('stu-1');
 assert.equal(accountQueries,1);
 assert.deepEqual(freshCached.roles,['student']);
 assert.equal(freshCached.memberships[0].class_id,'c1');

 // Null/pending actors are never cached
 assert.equal(await repo.actor('stu-null'),null);
 assert.equal(await repo.actor('stu-null'),null);
 assert.equal(accountQueries,3);

 // Invalidation blocks stale in-flight cache write
 const inflight=repo.actor('stu-race');
 await slowActorEntered;
 invalidateSupabaseActorCache('stu-race');
 resolveSlowActor();
 assert.equal((await inflight).uid,'stu-race');
 assert.equal(accountQueries,4);
 await repo.actor('stu-race');
 assert.equal(accountQueries,5);

 // Explicit invalidation after role/membership edit forces fresh DB read
 invalidateSupabaseActorCache('stu-1');
 await repo.actor('stu-1');
 assert.equal(accountQueries,6);
 invalidateSupabaseActorCache();
});
