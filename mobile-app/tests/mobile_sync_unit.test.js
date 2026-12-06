import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  buildBluetoothPlainSlip,
  buildVoterSlipHtml,
  escapeHtml,
  formatVoterWhatsAppText,
} from '../src/utils/slipFormatter.js';

const sampleVoter = {
  id: 101,
  epic_number: 'TGC1234567',
  full_name: 'अजय कुमार',
  full_name_rom: 'Ajay Kumar',
  relative_full_name: 'राम कुमार',
  relation_type: 'FTHR',
  mobile: '9876543210',
  age: 34,
  gender: 'M',
  house_number: '42B',
  village: 'बोरिंग रोड',
  address: 'House 42B, Boring Road, Patna',
  polling_station_name: 'सरकारी मध्य विद्यालय बूथ 12',
  part_number: 12,
  serial_number: 145,
  constituency: 'Patna Graduates',
  district: 'पटना',
  state: 'Bihar',
  is_deceased: 0,
  status: 'ACTIVE',
  data_version: 5,
};

test('escapeHtml neutralizes XSS characters', () => {
  const escaped = escapeHtml('<script>alert("xss")</script>');
  assert.equal(escaped.includes('<script>'), false);
  assert.equal(escaped, '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
});

test('buildVoterSlipHtml renders bilingual UTF-8 slip safely', () => {
  const html = buildVoterSlipHtml({
    ...sampleVoter,
    full_name: 'राम <b>सिंह</b>',
  });
  assert.ok(html.includes('<meta charset="utf-8" />'));
  assert.ok(html.includes('मतदाता सूचना पर्ची'));
  assert.ok(html.includes('TGC1234567'));
  assert.ok(html.includes('145'));
  assert.ok(html.includes('राम &lt;b&gt;सिंह&lt;/b&gt;'));
  assert.equal(html.includes('<b>सिंह</b>'), false);
});

test('formatVoterWhatsAppText outputs clean non-political administrative slip', () => {
  const text = formatVoterWhatsAppText(sampleVoter);
  assert.ok(text.includes('मतदाता सूचना पर्ची'));
  assert.ok(text.includes('अजय कुमार'));
  assert.ok(text.includes('TGC1234567'));
  assert.ok(text.includes('Part No): 12'));
  assert.ok(text.includes('Serial No): 145'));
  assert.equal(/caste|religion|starVoter|hasVoteCasted|statusColor/i.test(text), false);
});

test('buildBluetoothPlainSlip formats compact thermal layout', () => {
  const slip = buildBluetoothPlainSlip(sampleVoter);
  assert.ok(slip.includes('OFFICIAL VOTER SLIP'));
  assert.ok(slip.includes('EPIC   : TGC1234567'));
  assert.ok(slip.includes('Part   : 12   Serial: 145'));
});

test('mobile-app source strictly excludes prohibited APK profiling fields and legacy URLs', () => {
  const srcRoot = path.resolve(import.meta.dirname, '..', 'src');
  const files = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.js') || entry.name.endsWith('.jsx')) files.push(full);
    }
  }
  walk(srcRoot);
  assert.ok(files.length >= 10, 'Expected mobile-app source modules to exist');

  const forbidden = /\b(starVoter|hasVoteCasted|statusColor|burarii|thegamechanger\.co\.in|caste|religion)\b/i;
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    assert.equal(
      forbidden.test(content),
      false,
      `Prohibited legacy/profiling identifier found in ${path.relative(srcRoot, file)}`
    );
  }
});
