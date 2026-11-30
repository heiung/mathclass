const test=require('node:test');const assert=require('node:assert/strict');const {createSubmissionService}=require('../server/domain/submissions.cjs');
function fixture(){let uploadOk=true,markOk=true;const records=new Map();let uploadCalls=0;
 const repository={getAssignment:async()=>({status:'published',opensAt:1,closesAt:200,classId:'class'}),reserve:async record=>{records.set(record.id,record);return true;},markStored:async id=>{if(!markOk)throw Error('db offline');records.get(id).status='stored';},markFailed:async id=>{records.get(id).status='failed';}};
 const svc=createSubmissionService({repository,storage:{upload:async()=>{uploadCalls++;if(!uploadOk)throw Error('offline');return {size:5}}},authorize:async actor=>actor.uid==='student',clock:()=>100,makeId:()=> 'test-id'});
 return {svc,records,getCalls:()=>uploadCalls,failUpload:()=>uploadOk=false,failMark:()=>markOk=false};}
const params={actor:{uid:'student'},assignmentId:'a1',bytes:new Uint8Array([0x25,0x50,0x44,0x46,0x2d]),contentType:'application/pdf'};
test('submission authorizes before upload and confirms only after saving',async()=>{const f=fixture();await assert.rejects(f.svc.submit({...params,actor:{uid:'other'}}));assert.equal(f.getCalls(),0);assert.equal((await f.svc.submit(params)).status,'submitted');assert.equal(f.records.get('test-id').status,'stored');});
test('storage failure and database failure do not return successful submission',async()=>{const a=fixture();a.failUpload();await assert.rejects(a.svc.submit(params),/Upload failed/);assert.equal(a.records.get('test-id').status,'failed');const b=fixture();b.failMark();await assert.rejects(b.svc.submit(params),/db offline/);assert.equal(b.records.get('test-id').status,'pending');});

test('submission rejects spoofed file signatures before reserve or upload', async () => {
 let reserved = 0, uploaded = 0;
 const svc = createSubmissionService({
  repository: {
   getAssignment: async () => ({ status: 'published', opensAt: 1, closesAt: 200, classId: 'class' }),
   reserve: async () => { reserved++; return true; },
   markStored: async () => {},
   markFailed: async () => {}
  },
  storage: { upload: async () => { uploaded++; return { size: 5 }; } },
  authorize: async () => true,
  clock: () => 100,
  makeId: () => 'bad-sig-id'
 });
 await assert.rejects(svc.submit({ actor: { uid: 'student' }, assignmentId: 'a1', bytes: new Uint8Array([1, 2, 3]), contentType: 'application/pdf' }), /Invalid file/);
 const htmlBytes = new TextEncoder().encode('<html>bad</html>');
 await assert.rejects(svc.submit({ actor: { uid: 'student' }, assignmentId: 'a1', files: [{ bytes: htmlBytes, contentType: 'image/jpeg', name: 'x.jpg' }] }), /Invalid file/);
 assert.equal(reserved, 0);
 assert.equal(uploaded, 0);
});

test('cleanup supports remove and trash on partial upload or markStored failure, preserving pending object ids if cleanup fails', async () => {
 const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
 const jpgBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);

 // 1. Storage chỉ có remove(): lỗi tệp 2 dọn tệp 1 và chuyển failed
 {
  const records = new Map();
  const removed = [];
  let n = 0;
  const svc = createSubmissionService({
   repository: {
    getAssignment: async () => ({ status: 'published', opensAt: 1, closesAt: 200, classId: 'class' }),
    reserve: async r => { records.set(r.id, r); return true; },
    recordUploaded: async (id, d) => { records.get(id).files = d.files; },
    markStored: async () => {},
    markFailed: async id => { records.get(id).status = 'failed'; }
   },
   storage: {
    upload: async ({ path }) => { n++; if (n === 2) throw new Error('disk full'); return { size: 4, objectPath: path }; },
    remove: async ({ path }) => { removed.push(path); }
   },
   authorize: async () => true,
   clock: () => 100,
   makeId: () => 'sub-rm'
  });
  await assert.rejects(svc.submit({
   actor: { uid: 'student' },
   assignmentId: 'a1',
   files: [
    { bytes: pngBytes, contentType: 'image/png', name: '1.png' },
    { bytes: jpgBytes, contentType: 'image/jpeg', name: '2.jpg' }
   ]
  }), /Upload failed/);
  assert.equal(removed.length, 1);
  assert.equal(records.get('sub-rm').status, 'failed');
 }

 // 2. Lỗi markStored dọn sạch qua trash() và chuyển failed; nếu cleanup lỗi thì pending vẫn giữ đủ IDs
 for (const cleanupShouldFail of [false, true]) {
  const records = new Map();
  const trashed = [];
  const svc = createSubmissionService({
   repository: {
    getAssignment: async () => ({ status: 'published', opensAt: 1, closesAt: 200, classId: 'class' }),
    reserve: async r => { records.set(r.id, r); return true; },
    recordUploaded: async (id, d) => { records.get(id).object_path = d.objectPath; records.get(id).files = d.files; },
    markStored: async () => { throw new Error('confirm failed'); },
    markFailed: async id => { records.get(id).status = 'failed'; }
   },
   storage: {
    upload: async ({ fileIndex }) => ({ size: 4, objectPath: `drive:obj-${fileIndex + 1}` }),
    trash: async ({ objectPaths }) => {
     trashed.push(...objectPaths);
     if (cleanupShouldFail) throw new Error('cleanup down');
    }
   },
   authorize: async () => true,
   clock: () => 100,
   makeId: () => 'sub-ms'
  });
  await assert.rejects(svc.submit({
   actor: { uid: 'student' },
   assignmentId: 'a1',
   files: [
    { bytes: pngBytes, contentType: 'image/png', name: '1.png' },
    { bytes: jpgBytes, contentType: 'image/jpeg', name: '2.jpg' }
   ]
  }), /confirm failed/);
  assert.deepEqual(trashed, ['drive:obj-1', 'drive:obj-2']);
  assert.equal(records.get('sub-ms').status, cleanupShouldFail ? 'pending' : 'failed');
  assert.deepEqual(records.get('sub-ms').files.map(f => f.objectPath), ['drive:obj-1', 'drive:obj-2']);
 }
});
