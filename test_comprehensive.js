import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import * as XLSX from 'xlsx';
import { preparePostgresSql, initDatabase, closeDatabase } from './server/db.js';

const PORT = 5105;
const BASE_URL = `http://127.0.0.1:${PORT}/api`;
const TEST_DB = path.join(os.tmpdir(), `civicpulse_comprehensive_${Date.now()}.db`);

function cleanTestDb() {
  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(TEST_DB + suffix); } catch {}
  }
}

async function waitForHealth(url) {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`${url}/health`);
      if (r.ok) return await r.json();
    } catch {}
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('Test server failed to become healthy in time.');
}

async function runUnitChecks() {
  console.log('1. Testing Production DB Fail-Fast Guard & Postgres SQL Translation...');

  // Verify PostgreSQL SQL translator
  const pgSql = preparePostgresSql("SELECT strftime('%Y-%m', created_at) as m FROM voters WHERE full_name LIKE ? AND created_at >= date('now', '-14 days')");
  assert(pgSql.includes("TO_CHAR(created_at::timestamp, 'YYYY-MM')"), 'PG strftime conversion failed');
  assert(pgSql.includes('ILIKE $1'), 'PG LIKE->ILIKE/$1 conversion failed');
  assert(pgSql.includes("CURRENT_DATE - INTERVAL '14 days'"), 'PG date interval conversion failed');

  // Verify production refuses silent SQLite fallback when DATABASE_URL is absent
  const prevEnv = process.env.NODE_ENV;
  const prevDbUrl = process.env.DATABASE_URL;
  const prevAllowSqlite = process.env.ALLOW_EMBEDDED_SQLITE;
  try {
    process.env.NODE_ENV = 'production';
    delete process.env.DATABASE_URL;
    delete process.env.ALLOW_EMBEDDED_SQLITE;
    let threw = false;
    try {
      await initDatabase();
    } catch (err) {
      threw = err.message.includes('DATABASE_URL is required in production');
    }
    assert.strictEqual(threw, true, 'Production without DATABASE_URL must throw rather than falling back to SQLite');
  } finally {
    process.env.NODE_ENV = prevEnv;
    if (prevDbUrl) process.env.DATABASE_URL = prevDbUrl;
    if (prevAllowSqlite) process.env.ALLOW_EMBEDDED_SQLITE = prevAllowSqlite;
    await closeDatabase().catch(() => {});
  }
  console.log('   ✓ Production DB guard and Postgres SQL translator verified');
}

function runProcess(cmd, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { env, stdio: 'inherit' });
    child.on('exit', code => {
      if (code === 0) resolve();
      else reject(new Error(`${cmd} ${args.join(' ')} exited with code ${code}`));
    });
  });
}

async function api(endpoint, { method = 'GET', token = null, body = null, isFormData = false } = {}) {
  const headers = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (body && !isFormData) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${BASE_URL}${endpoint}`, {
    method,
    headers,
    body: isFormData ? body : (body ? JSON.stringify(body) : undefined),
  });
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    return { status: res.status, data: await res.json(), headers: res.headers };
  }
  const ab = await res.arrayBuffer();
  return { status: res.status, buffer: Buffer.from(ab), headers: res.headers };
}

async function main() {
  cleanTestDb();
  await runUnitChecks();

  const childEnv = {
    ...process.env,
    NODE_ENV: 'development',
    SQLITE_DATABASE_PATH: TEST_DB,
    PORT: String(PORT),
    JWT_SECRET: 'test-secret-for-comprehensive-suite',
  };

  console.log('2. Running migrations and seeding clean test database...');
  await runProcess('node', ['server/seed.js'], childEnv);

  const serverProc = spawn('node', ['server/index.js'], { env: childEnv, stdio: 'pipe' });
  serverProc.stderr.on('data', d => process.stderr.write(d));
  try {
    const health = await waitForHealth(BASE_URL);
    assert.strictEqual(health.status, 'online');
    assert.strictEqual(health.dbHealth.connected, true);
    console.log('   ✓ Server healthy and migrations verified');

    // Login all 4 roles
    const saLogin = await api('/auth/login', { method: 'POST', body: { identifier: 'superadmin', password: 'Password@123' } });
    assert.strictEqual(saLogin.status, 200);
    const saToken = saLogin.data.token;

    const admLogin = await api('/auth/login', { method: 'POST', body: { identifier: 'admin.metro', password: 'Password@123' } });
    assert.strictEqual(admLogin.status, 200);
    const admToken = admLogin.data.token;

    const assocLogin = await api('/auth/login', { method: 'POST', body: { identifier: 'assoc.rahul', password: 'Password@123' } });
    assert.strictEqual(assocLogin.status, 200);
    const assocToken = assocLogin.data.token;

    const voterLogin = await api('/auth/login', { method: 'POST', body: { identifier: 'VOTER10025', password: 'Password@123' } });
    assert.strictEqual(voterLogin.status, 200);
    const voterToken = voterLogin.data.token;

    console.log('3. Testing RBAC & Privacy Guardrails...');
    assert.strictEqual((await api('/voters/export/csv', { token: assocToken })).status, 403);
    assert.strictEqual((await api('/reports/export?type=district-summary&format=csv', { token: assocToken })).status, 403);
    assert.strictEqual((await api('/voters', { token: voterToken })).status, 403);
    assert.strictEqual((await api('/imports', { token: admToken })).status, 403);
    assert.strictEqual((await api('/audit', { token: admToken })).status, 403);

    // Restricted attributes rejected on PATCH
    const targetVoterId = voterLogin.data.voterProfile?.id;
    assert(targetVoterId, 'Expected voterProfile.id from voter login');
    const restrictedPatch = await api(`/voters/${targetVoterId}`, {
      method: 'PATCH',
      token: saToken,
      body: { religion: 'X', caste: 'Y' },
    });
    assert.strictEqual(restrictedPatch.status, 400);
    console.log('   ✓ RBAC export restrictions and restricted-field blocks verified');

    console.log('4. Testing Master Data CRUD (District, Constituency, Polling Station, Part)...');
    const distRes = await api('/master-data/districts', {
      method: 'POST',
      token: saToken,
      body: { name: 'पटना', name_rom: 'patna', code: 'BR-PTN', state: 'Bihar' },
    });
    assert.strictEqual(distRes.status, 201);
    const distId = distRes.data.district.id;

    const constRes = await api('/master-data/constituencies', {
      method: 'POST',
      token: saToken,
      body: { district_id: distId, name: 'Patna Graduate', code: 'PG-01', constituency_type: 'GRADUATE' },
    });
    assert.strictEqual(constRes.status, 201);

    const psRes = await api('/master-data/polling-stations', {
      method: 'POST',
      token: saToken,
      body: { district_id: distId, constituency_id: constRes.data.constituency.id, part_number: 1, name: 'प्रखण्ड कार्यालय मनेर', address: 'Maner Block' },
    });
    assert.strictEqual(psRes.status, 201);

    const optsRes = await api('/master-data/options', { token: saToken });
    assert(optsRes.data.districts.some(d => d.name === 'पटना'));
    console.log('   ✓ Master data CRUD & dynamic options verified');

    console.log('5. Testing Bulk Voter Data Import (XLSX with APK burarii schema, validation, dedupe, blank non-overwrite)...');
    const importRows = [
      ['EPIC_NO', 'FULL_NAME_V1', 'LASTNAME_V1', 'RLN_FULL_NM_V1', 'AGE', 'GENDER', 'MOBILE_NO', 'PART_NO', 'SLNOINPART', 'PSBUILDING_NAME_V1', 'DISTRICT_V1', 'VILLAGE_V1', 'C_HOUSE_NO', 'religion', 'caste', 'statusColor', 'hasVoteCasted'],
      ['TGC000001', 'प्रीतम कुमार झा', 'झा', 'प्रफुल चंद्र झा', 25, 'महिला', '9811112222', 1, 306, 'प्रखण्ड कार्यालय मनेर', 'पटना', 'अँगारू', '12A', 'RestrictedR', 'RestrictedC', 'Green', 1],
      ['TGC000002', 'शिशुपाल कुमार', 'कुमार', 'महेंद्र शर्मा', 23, 'पुरुष', '', 1, 573, 'प्रखण्ड कार्यालय मनेर', 'पटना', 'अंडारी', '14B', '', '', '', 0],
      ['TGC000002', 'शिशुपाल कुमार', 'कुमार', 'महेंद्र शर्मा', 23, 'पुरुष', '', 1, 573, 'प्रखण्ड कार्यालय मनेर', 'पटना', 'अंडारी', '14B', '', '', '', 0], // Duplicate in file
      ['TGC000003', 'Invalid Age Voter', 'Test', 'Father', 14, '>', '123', 1, 99, 'प्रखण्ड कार्यालय मनेर', 'पटना', 'अकौनि', '', '', '', '', 0], // Invalid age, gender, mobile
    ];
    const ws = XLSX.utils.aoa_to_sheet(importRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'burarii');
    const xlsxBuf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

    const form1 = new FormData();
    form1.append('file', new Blob([xlsxBuf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'patna_sample.xlsx');

    const upRes = await api('/imports/upload', { method: 'POST', token: saToken, body: form1, isFormData: true });
    assert.strictEqual(upRes.status, 201);
    assert.strictEqual(upRes.data.totalRows, 4);
    assert(upRes.data.restrictedColumns.includes('religion'));
    assert(upRes.data.restrictedColumns.includes('caste'));
    assert(upRes.data.restrictedColumns.includes('statusColor'));
    assert(upRes.data.restrictedColumns.includes('hasVoteCasted'));
    assert.strictEqual(upRes.data.suggestedMapping['EPIC_NO'], 'epic_number');
    assert.strictEqual(upRes.data.suggestedMapping['PART_NO'], 'part_number');

    const prevRes = await api(`/imports/${upRes.data.jobId}/preview`, {
      method: 'POST',
      token: saToken,
      body: { columnMapping: upRes.data.suggestedMapping, duplicateStrategy: 'INSERT_AND_UPDATE' },
    });
    assert.strictEqual(prevRes.status, 200);
    assert.strictEqual(prevRes.data.insertCount, 2);
    assert.strictEqual(prevRes.data.duplicateRows, 1);
    assert.strictEqual(prevRes.data.invalidRows, 1);

    const execRes = await api(`/imports/${upRes.data.jobId}/execute`, {
      method: 'POST',
      token: saToken,
      body: { columnMapping: upRes.data.suggestedMapping, duplicateStrategy: 'INSERT_AND_UPDATE', sync: true },
    });
    assert.strictEqual(execRes.status, 200);
    assert.strictEqual(execRes.data.job.inserted_rows, 2);
    assert.strictEqual(execRes.data.job.invalid_rows, 1);

    // Download error CSV
    const errCsvRes = await api(`/imports/${upRes.data.jobId}/errors/csv`, { token: saToken });
    assert.strictEqual(errCsvRes.status, 200);
    assert(errCsvRes.buffer.toString('utf8').includes('Invalid Age'));

    // Second import: update mobile for TGC000001 with blank VILLAGE_V1 (must NOT erase अँगारू) + conflict test on TGC000002
    const importRows2 = [
      ['EPIC_NO', 'FULL_NAME_V1', 'MOBILE_NO', 'VILLAGE_V1'],
      ['TGC000001', 'प्रीतम कुमार झा', '9899998888', ''], // Update mobile, keep existing village
      ['TGC000002', 'Totally Different Person', '9877776666', 'NewVillage'], // Conflict: different name on same EPIC
    ];
    const ws2 = XLSX.utils.aoa_to_sheet(importRows2);
    const wb2 = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb2, ws2, 'Sheet1');
    const xlsxBuf2 = XLSX.write(wb2, { type: 'buffer', bookType: 'xlsx' });
    const form2 = new FormData();
    form2.append('file', new Blob([xlsxBuf2]), 'update_and_conflict.xlsx');

    const up2 = await api('/imports/upload', { method: 'POST', token: saToken, body: form2, isFormData: true });
    const prev2 = await api(`/imports/${up2.data.jobId}/preview`, {
      method: 'POST',
      token: saToken,
      body: { columnMapping: up2.data.suggestedMapping, duplicateStrategy: 'INSERT_AND_UPDATE' },
    });
    assert.strictEqual(prev2.data.updateCount, 1);
    assert.strictEqual(prev2.data.conflictCount, 1);
    const exec2 = await api(`/imports/${up2.data.jobId}/execute`, {
      method: 'POST',
      token: saToken,
      body: { columnMapping: up2.data.suggestedMapping, duplicateStrategy: 'INSERT_AND_UPDATE', sync: true },
    });
    assert.strictEqual(exec2.data.job.updated_rows, 1);
    assert.strictEqual(exec2.data.job.conflict_rows, 1);

    // Verify blank cell did not overwrite existing village & mobile updated
    const dirCheck = await api('/voters?epic=TGC000001', { token: saToken });
    assert.strictEqual(dirCheck.data.voters.length, 1);
    assert.strictEqual(dirCheck.data.voters[0].mobile, '9899998888');
    assert.strictEqual(dirCheck.data.voters[0].village, 'अँगारू');

    // Also verify CSV and legacy XLS formats
    const csvPayload = 'EPIC_NO,FULL_NAME_V1,AGE,GENDER,DISTRICT_V1,PART_NO,SLNOINPART\nCSV000101,अमित कुमार,29,पुरुष,नालंदा,5,11\n';
    const csvForm = new FormData();
    csvForm.append('file', new Blob([Buffer.from(csvPayload, 'utf8')], { type: 'text/csv' }), 'nalanda.csv');
    const csvUp = await api('/imports/upload', { method: 'POST', token: saToken, body: csvForm, isFormData: true });
    assert.strictEqual(csvUp.status, 201);
    assert.strictEqual(csvUp.data.fileFormat, 'CSV');
    const csvExec = await api(`/imports/${csvUp.data.jobId}/execute`, {
      method: 'POST',
      token: saToken,
      body: { columnMapping: csvUp.data.suggestedMapping, sync: true },
    });
    assert.strictEqual(csvExec.status, 200);
    assert.strictEqual(csvExec.data.job.inserted_rows, 1);

    const xlsWs = XLSX.utils.aoa_to_sheet([
      ['EPIC_NO', 'FULL_NAME_V1', 'AGE', 'GENDER', 'DISTRICT_V1', 'PART_NO', 'SLNOINPART'],
      ['XLS000201', 'सुनीता देवी', 34, 'महिला', 'नवादा', 8, 22],
    ]);
    const xlsWb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(xlsWb, xlsWs, 'Roll');
    const xlsBuf = XLSX.write(xlsWb, { type: 'buffer', bookType: 'xls' });
    const xlsForm = new FormData();
    xlsForm.append('file', new Blob([xlsBuf], { type: 'application/vnd.ms-excel' }), 'nawada.xls');
    const xlsUp = await api('/imports/upload', { method: 'POST', token: saToken, body: xlsForm, isFormData: true });
    assert.strictEqual(xlsUp.status, 201);
    assert.strictEqual(xlsUp.data.fileFormat, 'XLS');
    const xlsExec = await api(`/imports/${xlsUp.data.jobId}/execute`, {
      method: 'POST',
      token: saToken,
      body: { columnMapping: xlsUp.data.suggestedMapping, sync: true },
    });
    assert.strictEqual(xlsExec.status, 200);
    assert.strictEqual(xlsExec.data.job.inserted_rows, 1);
    console.log('   ✓ Bulk import upload (XLSX/XLS/CSV), auto-mapping, validation, duplicate/conflict handling & blank non-overwrite verified');

    console.log('6. Testing Upgraded Directory Search & Reports (CSV/XLSX/PDF)...');
    const dirSearch = await api('/voters?partNumber=1&surname=झा', { token: saToken });
    assert(dirSearch.data.voters.some(v => v.epic_number === 'TGC000001'));

    for (const fmt of ['csv', 'xlsx', 'pdf']) {
      const repExp = await api(`/reports/export?type=district-summary&format=${fmt}`, { token: saToken });
      assert.strictEqual(repExp.status, 200);
      assert(repExp.buffer.length > 50);
      if (fmt === 'pdf') assert(repExp.buffer.slice(0, 4).toString('ascii') === '%PDF');
      if (fmt === 'xlsx') assert(repExp.buffer[0] === 0x50 && repExp.buffer[1] === 0x4b);
    }
    console.log('   ✓ Multi-field directory search and CSV/XLSX/PDF exports verified');

    console.log('7. Testing Android Mobile API, Incremental Sync, Conflict Detection & Session Revocation...');
    const mHealth = await api('/mobile/health');
    assert.strictEqual(mHealth.status, 200);
    assert.strictEqual(mHealth.data.status, 'online');

    // VOTER role must be blocked from mobile staff login
    const voterMobLogin = await api('/mobile/auth/login', {
      method: 'POST',
      body: { identifier: 'VOTER10025', password: 'Password@123', deviceId: 'dev-voter-1' },
    });
    assert.strictEqual(voterMobLogin.status, 403);

    // Staff mobile login
    const mobLogin = await api('/mobile/auth/login', {
      method: 'POST',
      body: { identifier: 'superadmin', password: 'Password@123', deviceId: 'android-pixel-test-01', deviceName: 'Pixel Field Unit', appVersion: '2.0.0' },
    });
    assert.strictEqual(mobLogin.status, 200);
    assert(mobLogin.data.token && mobLogin.data.refreshToken);
    let mobToken = mobLogin.data.token;
    const oldRefresh = mobLogin.data.refreshToken;

    // Token refresh & rotation
    const refRes = await api('/mobile/auth/refresh', {
      method: 'POST',
      body: { refreshToken: oldRefresh, deviceId: 'android-pixel-test-01' },
    });
    assert.strictEqual(refRes.status, 200);
    mobToken = refRes.data.token;
    assert.strictEqual((await api('/mobile/auth/refresh', { method: 'POST', body: { refreshToken: oldRefresh, deviceId: 'android-pixel-test-01' } })).status, 401);

    // Mobile search & part voters
    const mSearch = await api('/mobile/voters/search?q=TGC000001', { token: mobToken });
    assert.strictEqual(mSearch.status, 200);
    assert.strictEqual(mSearch.data.voters[0].EPIC_NO, 'TGC000001');

    const mPart = await api('/mobile/parts/1/voters', { token: mobToken });
    assert.strictEqual(mPart.status, 200);
    assert(mPart.data.voters.length >= 2);

    // Incremental pull sync
    const pull1 = await api('/mobile/sync/changes?sinceVersion=0&limit=50&deviceId=android-pixel-test-01', { token: mobToken });
    assert.strictEqual(pull1.status, 200);
    assert(pull1.data.records.length >= 14);
    const latestVer = pull1.data.serverDataVersion;

    const ackRes = await api('/mobile/sync/status', {
      method: 'POST',
      token: mobToken,
      body: { deviceId: 'android-pixel-test-01', syncedVersion: latestVer, recordsApplied: pull1.data.records.length, status: 'SUCCESS' },
    });
    assert.strictEqual(ackRes.status, 200);

    // Next pull from latestVer should have 0 pending changes
    const pull2 = await api(`/mobile/sync/changes?sinceVersion=${latestVer}&deviceId=android-pixel-test-01`, { token: mobToken });
    assert.strictEqual(pull2.status, 200);
    assert.strictEqual(pull2.data.records.length, 0);

    // Push corrections: restricted field must be blocked; permitted correction succeeds; stale version creates conflict
    const corrRes = await api('/mobile/sync/corrections', {
      method: 'POST',
      token: mobToken,
      body: {
        deviceId: 'android-pixel-test-01',
        corrections: [
          { epic_number: 'TGC000001', client_version: latestVer, updates: { hasVoteCasted: 1 } },
          { epic_number: 'TGC000002', client_version: latestVer, updates: { mobile: '9855554444' } },
          { epic_number: 'TGC000001', client_version: 1, updates: { mobile: '9811119999' } }, // stale client_version vs central DB
        ],
      },
    });
    assert.strictEqual(corrRes.status, 200);
    assert.strictEqual(corrRes.data.rejected.length, 1);
    assert.strictEqual(corrRes.data.applied.length, 1);
    assert.strictEqual(corrRes.data.conflicts.length, 1);

    // Verify Super Admin sees conflict and can resolve it
    const syncOverview = await api('/mobile/admin/overview', { token: saToken });
    assert(syncOverview.data.conflicts.length >= 1);
    const pendingConflict = syncOverview.data.conflicts.find(c => c.resolution_status === 'PENDING');
    assert(pendingConflict);
    const resolveRes = await api(`/mobile/admin/conflicts/${pendingConflict.id}/resolve`, {
      method: 'POST',
      token: saToken,
      body: { resolution: 'SERVER_WINS' },
    });
    assert.strictEqual(resolveRes.status, 200);

    // Mobile logout revokes token/session
    const mLogout = await api('/mobile/auth/logout', { method: 'POST', token: mobToken, body: { deviceId: 'android-pixel-test-01' } });
    assert.strictEqual(mLogout.status, 200);
    assert.strictEqual((await api('/mobile/voters/search?q=TGC000001', { token: mobToken })).status, 401);
    console.log('   ✓ Mobile auth, token rotation, incremental sync, conflict detection, and session revocation verified');

    console.log('8. Testing Super Admin Dashboard Metrics & Audit Trail Integrity...');
    const dash = await api('/stats/dashboard', { token: saToken });
    assert.strictEqual(dash.status, 200);
    assert(dash.data.stats.totalVoters >= 16);
    assert(dash.data.stats.totalDistricts >= 8);
    assert(dash.data.stats.importedRecords >= 4);
    assert.strictEqual(dash.data.systemHealth.database.connected, true);

    const audit = await api('/audit?limit=50', { token: saToken });
    assert.strictEqual(audit.status, 200);
    assert(audit.data.logs.every(l => l.request_id));
    assert(audit.data.logs.some(l => l.action === 'BULK_IMPORT_VOTERS'));
    assert(audit.data.logs.some(l => l.action === 'EXPORT_REPORT'));
    assert(audit.data.logs.some(l => l.action === 'MOBILE_SYNC_CORRECTIONS'));
    console.log('   ✓ Dashboard analytics and audit trail verified');

    console.log('\n--- ALL COMPREHENSIVE TESTS PASSED SUCCESSFULLY! ---');
  } finally {
    serverProc.kill();
    cleanTestDb();
  }
}

main().catch(err => {
  console.error('Comprehensive test suite failed:', err);
  cleanTestDb();
  process.exit(1);
});
