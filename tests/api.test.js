// End-to-end API test in local mode: npm test
// It starts the app on a random port with a temporary data folder.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdems-test-'));
process.env.CLOUD_MODE = 'local';
process.env.DATA_DIR = tempDir;

const { createApp } = await import('../src/app.js');
const { createInitialAccounts } = await import('../src/utils/seed.js');
const { processQueueOnce } = await import('../src/services/worker.js');

let server;
let baseUrl;

before(async () => {
  await createInitialAccounts();
  server = createApp().listen(0);
  baseUrl = `http://localhost:${server.address().port}/api`;
});

after(() => {
  server.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

async function call(pathname, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }
  const res = await fetch(baseUrl + pathname, { method, headers, body });
  return { status: res.status, data: await res.json() };
}

test('full incident flow: report -> worker -> track -> authority resolves', async () => {
  // A citizen registers
  const reg = await call('/auth/register', {
    method: 'POST',
    body: { name: 'Test Citizen', email: 'test@example.com', password: 'password123' },
  });
  assert.equal(reg.status, 201);
  const citizenToken = reg.data.token;

  // The citizen submits a fire report with a small image attached
  const form = new FormData();
  form.append('type', 'FIRE');
  form.append('description', 'Smoke coming from a shop, people trapped inside');
  form.append('address', 'Test Market, Patiala');
  form.append('files', new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }), 'photo.png');
  const created = await call('/incidents', { method: 'POST', body: form, token: citizenToken });
  assert.equal(created.status, 201);
  assert.equal(created.data.incident.status, 'QUEUED');
  const code = created.data.trackingCode;

  // The worker takes the job from the queue and sets a priority
  assert.equal(await processQueueOnce(), 1);
  const tracked = await call('/incidents/track/' + code);
  assert.equal(tracked.data.status, 'VERIFIED');
  assert.equal(tracked.data.priority, 'CRITICAL'); // "trapped" is an urgent word
  assert.equal(tracked.data.reporter, undefined); // reporter details stay private

  // A citizen is not allowed to see everyone's reports
  const forbidden = await call('/incidents', { token: citizenToken });
  assert.equal(forbidden.status, 403);

  // The authority logs in, sees the report and resolves it
  const login = await call('/auth/login', {
    method: 'POST',
    body: { email: 'authority@cdems.gov', password: 'Demo@123' },
  });
  const authorityToken = login.data.token;
  const all = await call('/incidents', { token: authorityToken });
  assert.equal(all.data.length, 1);

  const id = all.data[0].id;
  const updated = await call(`/incidents/${id}/status`, {
    method: 'PATCH',
    body: { status: 'RESOLVED', note: 'Fire brigade put it out' },
    token: authorityToken,
  });
  assert.equal(updated.data.status, 'RESOLVED');

  // The citizen sees the update in their own list
  const mine = await call('/incidents/mine', { token: citizenToken });
  assert.equal(mine.data[0].status, 'RESOLVED');
});

test('wrong password is rejected', async () => {
  const res = await call('/auth/login', {
    method: 'POST',
    body: { email: 'authority@cdems.gov', password: 'wrong' },
  });
  assert.equal(res.status, 401);
});

test('report without a location is rejected', async () => {
  const form = new FormData();
  form.append('type', 'FLOOD');
  form.append('description', 'Water rising');
  const res = await call('/incidents', { method: 'POST', body: form });
  assert.equal(res.status, 400);
});
