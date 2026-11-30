import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {applicationSession,readBytes} from '../worker/http.mjs';
test('sessions are accepted only from the dedicated authorization scheme',()=>{const token='a'.repeat(43);assert.equal(applicationSession(new Request('https://test',{headers:{cookie:`__session=${token}`}})),undefined);assert.equal(applicationSession(new Request('https://test',{headers:{authorization:`Bearer ${token}`}})),undefined);assert.equal(applicationSession(new Request('https://test',{headers:{authorization:`Session ${token}`}})),token);});
test('streamed body limits do not rely on a client Content-Length',async()=>{const request=new Request('https://test',{method:'POST',body:new Uint8Array(20)});await assert.rejects(readBytes(request,10),RangeError);});
test('firebase.json configures long-term caching for static assets and no-cache for HTML routes',async()=>{
 const cfg=JSON.parse(await readFile('firebase.json','utf8'));
 const rules=cfg.hosting.headers||[];
 const cacheOf=src=>rules.find(r=>r.source===src)?.headers?.find(h=>h.key==='Cache-Control')?.value;
 for(const src of ['/app.js','/devtools-guard.js','/app.css','/style.css','/scrollbars.css','/mathlive/**']){
  assert.equal(cacheOf(src),'public, max-age=31536000, immutable',src);
 }
 assert.equal(cacheOf('/pdfjs/**'),'public, max-age=604800, stale-while-revalidate=2592000');
 assert.equal(cacheOf('**/*.@(png|jpg|jpeg|webp|svg|ico)'),'public, max-age=2592000, stale-while-revalidate=86400');
 for(const src of ['/app','**/*.html','/']){
  assert.equal(cacheOf(src),'no-cache',src);
 }
});
