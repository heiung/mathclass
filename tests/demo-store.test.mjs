// Copyright (c) 2026 HeiuNG. All Rights Reserved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoStore, DEMO_STATE_KEY, DEMO_SESSION_KEY } from '../src/lib/demo-store.mjs';
import { normalizeBasePath, withBasePath, stripBasePath } from '../src/lib/base-path.mjs';

function createMemoryWebStorage() {
  const data = new Map();
  return {
    getItem: k => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: k => data.delete(k),
    dump: () => data
  };
}

test('base-path helpers normalize, prefix, and strip GitHub Pages subpaths accurately', () => {
  assert.equal(normalizeBasePath(''), '/');
  assert.equal(normalizeBasePath('/'), '/');
  assert.equal(normalizeBasePath('mathclass'), '/mathclass/');
  assert.equal(normalizeBasePath('/mathclass/'), '/mathclass/');

  assert.equal(withBasePath('/app.html', '/mathclass/'), '/mathclass/app.html');
  assert.equal(withBasePath('/logo.png?v=1', '/mathclass/'), '/mathclass/logo.png?v=1');
  assert.equal(withBasePath('/mathclass/app.html', '/mathclass/'), '/mathclass/app.html');
  assert.equal(withBasePath('https://example.com/a', '/mathclass/'), 'https://example.com/a');

  assert.equal(stripBasePath('/mathclass/classes/12a1', '/mathclass/'), '/classes/12a1');
  assert.equal(stripBasePath('/mathclass/', '/mathclass/'), '/');
  assert.equal(stripBasePath('/mathclass', '/mathclass/'), '/');
});

test('demoStore initializes dynamic current-year data, supports CRUD, persists to storage, and resets cleanly', async () => {
  const storage = createMemoryWebStorage();
  const fixedNow = new Date('2026-11-30T10:00:00Z').getTime();
  const store1 = createDemoStore({ storage, now: () => fixedNow });

  const boot = await store1.request('/api/bootstrap');
  assert.equal(boot.ok, true);
  assert.equal(boot.data.accountStatus, 'active');
  assert.ok(boot.data.classes.length >= 5);

  const years = await store1.request('/api/admin/years');
  assert.equal(years.ok, true);
  assert.match(years.data.items[0].name, /2026 - 2027/);

  // Sign in as admin and verify session persists
  const loginRes = store1.signInDemo('admin');
  assert.equal(loginRes.user.uid, 'demo-admin');
  assert.ok(storage.getItem(DEMO_SESSION_KEY));
  assert.ok(storage.getItem(DEMO_STATE_KEY));

  // Create a new notice
  const createNotice = await store1.request('/api/classes/class-12a1/notices', {
    method: 'POST',
    body: { title: 'Thông báo kiểm tra Demo', body: 'Nội dung thử nghiệm' }
  });
  assert.equal(createNotice.status, 201);

  // Save attendance
  const saveAtt = await store1.request('/api/classes/class-12a1/attendance', {
    method: 'POST',
    body: { studentUid: 'demo-student-1', date: '2026-11-30', status: 'present', note: 'Tham gia đầy đủ' }
  });
  assert.equal(saveAtt.ok, true);

  // Update profile
  const updProfile = await store1.request('/api/profile', {
    method: 'POST',
    body: { name: 'GV. Trần Minh Tâm', phone: '0900 111 222' }
  });
  assert.equal(updProfile.ok, true);

  // Take and submit a practice exam
  const startRes = await store1.request('/api/exams/demo-thptqg-01/start', { method: 'POST', body: {} });
  assert.equal(startRes.ok, true);
  assert.equal(startRes.data.questions.length, 3);
  const submitRes = await store1.request('/api/exams/demo-thptqg-01/submit', {
    method: 'POST',
    body: {
      attemptId: startRes.data.attemptId,
      responses: { 'demo-thpt-1': 'A', 'demo-thpt-3': '54' }
    }
  });
  assert.equal(submitRes.ok, true);
  assert.ok(submitRes.data.score >= 2);

  // Re-instantiate store from the same storage (simulating page reload)
  const store2 = createDemoStore({ storage, now: () => fixedNow });
  assert.equal(store2.getSession()?.uid, 'demo-admin');
  const reloadedProfile = await store2.request('/api/profile');
  assert.equal(reloadedProfile.data.display_name, 'GV. Trần Minh Tâm');
  const reloadedWs = await store2.request('/api/classes/class-12a1/workspace');
  assert.ok(reloadedWs.data.notices.some(n => n.title === 'Thông báo kiểm tra Demo'));
  assert.ok(reloadedWs.data.attendance.some(a => a.lesson_date === '2026-11-30' && a.note === 'Tham gia đầy đủ'));

  // Reset restores initial demo dataset
  store2.reset();
  const afterResetProfile = await store2.request('/api/profile');
  assert.equal(afterResetProfile.data.display_name, 'GV. Nguyễn Minh Anh');
  const afterResetWs = await store2.request('/api/classes/class-12a1/workspace');
  assert.equal(afterResetWs.data.notices.some(n => n.title === 'Thông báo kiểm tra Demo'), false);
});

test('demoStore supports personal data export and data rights requests (create, cancel, admin resolve) persisted in storage', async () => {
  const storage = createMemoryWebStorage();
  const fixedNow = new Date('2026-12-08T10:00:00Z').getTime();
  const store = createDemoStore({ storage, now: () => fixedNow });

  // Student signs in and exports personal data JSON
  store.signInDemo('student');
  const exp = await store.request('/api/profile/export');
  assert.equal(exp.ok, true);
  assert.equal(exp.data.schema, 'mc.personal-data-export.v1');
  assert.equal(exp.data.system, 'Trung tâm bồi dưỡng năng khiếu');
  assert.equal(exp.data.account.uid, 'demo-student-1');

  // Student submits a new data rights request (withdraw_consent requires confirmImpact)
  const badReq = await store.request('/api/profile/data-requests', {
    method: 'POST',
    body: { requestType: 'withdraw_consent', details: 'Yêu cầu thử nghiệm rút đồng ý', confirmImpact: false }
  });
  assert.equal(badReq.ok, false);
  assert.equal(badReq.status, 400);

  const okReq = await store.request('/api/profile/data-requests', {
    method: 'POST',
    body: { requestType: 'withdraw_consent', details: 'Yêu cầu thử nghiệm rút đồng ý dữ liệu', confirmImpact: true }
  });
  assert.equal(okReq.status, 201);
  const createdId = okReq.data.item.id;

  // Cancel that student request
  const cancelRes = await store.request('/api/profile/data-requests', {
    method: 'POST',
    body: { action: 'cancel', requestId: createdId }
  });
  assert.equal(cancelRes.ok, true);
  assert.equal(cancelRes.data.item.status, 'cancelled');

  // Admin reviews seeded pending request dr_demo0001
  store.signInDemo('admin');
  const adminList = await store.request('/api/admin/data-requests');
  assert.equal(adminList.ok, true);
  assert.ok(adminList.data.items.some(i => i.id === 'dr_demo0001' && i.status === 'pending'));

  const resolveRes = await store.request('/api/admin/data-requests', {
    method: 'POST',
    body: { requestId: 'dr_demo0001', decision: 'approve', adminNote: 'Đã cập nhật SĐT phụ huynh.' }
  });
  assert.equal(resolveRes.ok, true);
  assert.equal(resolveRes.data.item.status, 'approved');

  // Verify persistence across reload
  const storeReloaded = createDemoStore({ storage, now: () => fixedNow });
  storeReloaded.signInDemo('admin');
  const afterReload = await storeReloaded.request('/api/admin/data-requests');
  assert.equal(afterReload.data.items.find(i => i.id === 'dr_demo0001')?.status, 'approved');
});
