const test=require('node:test'); const assert=require('node:assert/strict');
const {createSupabaseStorage}=require('../server/integrations/supabase-storage.cjs');
test('private storage uses fixed origin, rejects unsafe paths and fails on upload errors',async()=>{
 const calls=[];let ok=true;const storage=createSupabaseStorage({projectUrl:'https://abcdefghijklmnopqrst.supabase.co',secretKey:'secret',fetchImpl:async(url,options)=>{calls.push({url,options});return {ok};}});
 const result=await storage.upload({bucket:'mc-submissions',path:'2026/class1/student1/file.pdf',bytes:new Uint8Array([37,80,68,70,45]),contentType:'application/pdf'});
 assert.equal(result.size,5); assert.match(calls[0].url,/\/storage\/v1\/object\/mc-submissions\//); assert.equal(calls[0].options.headers['x-upsert'],'false');
 await assert.rejects(storage.upload({bucket:'mc-submissions',path:'../file.pdf',bytes:new Uint8Array([37,80,68,70,45]),contentType:'application/pdf'}));
 await assert.rejects(storage.upload({bucket:'mc-submissions',path:'file.exe',bytes:new Uint8Array([37,80,68,70,45]),contentType:'application/x-msdownload'}));
 ok=false;await assert.rejects(storage.upload({bucket:'mc-submissions',path:'file.pdf',bytes:new Uint8Array([37,80,68,70,45]),contentType:'application/pdf'}),/failed/);
 assert.throws(()=>createSupabaseStorage({projectUrl:'https://evil.example',secretKey:'secret'}));
});

test('modern server keys stay in apikey while legacy JWT authorization is preserved',async()=>{
 for(const secretKey of ['sb_secret_test-only','legacy.jwt.test']){
  const calls=[];const storage=createSupabaseStorage({projectUrl:'https://abcdefghijklmnopqrst.supabase.co',secretKey,fetchImpl:async(url,options)=>{calls.push(options);return {ok:true};}});
  await storage.upload({bucket:'mc-materials',path:'qa.png',bytes:new Uint8Array([137,80,78,71,13,10,26,10]),contentType:'image/png'});
  await storage.download({bucket:'mc-materials',path:'qa.png'});
  for(const call of calls){assert.equal(call.headers.apikey,secretKey);assert.equal(call.headers.authorization,secretKey.startsWith('sb_secret_')?undefined:`Bearer ${secretKey}`);assert.equal(call.redirect,'manual');}
 }
});

test('storage rejects redirects without following them on the edge',async()=>{
 const calls=[];const storage=createSupabaseStorage({projectUrl:'https://abcdefghijklmnopqrst.supabase.co',secretKey:'sb_secret_test-only',fetchImpl:async(url,options)=>{calls.push(options);return new Response(null,{status:302,headers:{location:'https://other.example'}});}});
 await assert.rejects(storage.upload({bucket:'mc-materials',path:'qa.pdf',bytes:new Uint8Array([37,80,68,70,45]),contentType:'application/pdf'}),/Storage upload failed/);
 await assert.rejects(storage.download({bucket:'mc-materials',path:'qa.pdf'}),/Storage download failed/);
 assert.equal(calls.length,2);assert.ok(calls.every(call=>call.redirect==='manual'));
});

test('storage validates WebP, rejects mismatched signatures across formats, and supports idempotent trash cleanup',async()=>{
 const calls=[];
 const webpBytes=new Uint8Array([0x52,0x49,0x46,0x46,12,0,0,0,0x57,0x45,0x42,0x50]);
 const pdfBytes=new Uint8Array([0x25,0x50,0x44,0x46,0x2d]);
 const storage=createSupabaseStorage({
  projectUrl:'https://abcdefghijklmnopqrst.supabase.co',
  secretKey:'sb_secret_test-only',
  fetchImpl:async(url,options)=>{
   calls.push({url,method:options.method});
   if(options.method==='DELETE'&&url.endsWith('/p1'))return new Response(null,{status:500});
   if(options.method==='DELETE'&&url.endsWith('/missing.webp'))return new Response(null,{status:404});
   return new Response(null,{status:200});
  }
 });
 const uploaded=await storage.upload({bucket:'mc-submissions',path:'a/b/ok.webp',bytes:webpBytes,contentType:'image/webp'});
 assert.equal(uploaded.contentType,'image/webp');
 await assert.rejects(storage.upload({bucket:'mc-submissions',path:'a/b/bad.webp',bytes:pdfBytes,contentType:'image/webp'}),/does not match/);
 await assert.rejects(storage.upload({bucket:'mc-submissions',path:'a/b/bad.pdf',bytes:webpBytes,contentType:'application/pdf'}),/does not match/);
 await assert.rejects(storage.upload({bucket:'mc-submissions',path:'a/b/bad.jpg',bytes:webpBytes,contentType:'image/jpeg'}),/does not match/);
 await assert.rejects(storage.upload({bucket:'mc-submissions',path:'a/b/bad.png',bytes:pdfBytes,contentType:'image/png'}),/does not match/);

 // 404 khi remove/trash được coi là idempotent
 await storage.trash({bucket:'mc-submissions',objectPaths:['missing.webp','p2']});
 assert.equal(calls.filter(c=>c.method==='DELETE').length,2);

 // p1 trả 500 nhưng trash vẫn tiếp tục xóa p2 trước khi báo lỗi
 await assert.rejects(storage.trash({bucket:'mc-submissions',objectPaths:['p1','p2']}),/Storage cleanup failed/);
 const deleteUrls=calls.filter(c=>c.method==='DELETE').map(c=>c.url);
 assert.ok(deleteUrls.some(u=>u.endsWith('/p1')));
 assert.ok(deleteUrls.some(u=>u.endsWith('/p2')));
});

