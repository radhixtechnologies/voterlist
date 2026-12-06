export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatVoterWhatsAppText(voter) {
  if (!voter) return '';
  const lines = [
    '*मतदाता सूचना पर्ची / Voter Information Slip*',
    '--------------------------------',
    `नाम / Name: ${voter.full_name || voter.full_name_rom || 'N/A'}`,
    voter.full_name_rom && voter.full_name && voter.full_name !== voter.full_name_rom
      ? `अंग्रेजी नाम: ${voter.full_name_rom}`
      : null,
    voter.relative_full_name
      ? `संबंधी / Relative (${voter.relation_type || 'RLN'}): ${voter.relative_full_name}`
      : null,
    `मतदाता पहचान पत्र (EPIC): ${voter.epic_number || 'N/A'}`,
    `भाग संख्या (Part No): ${voter.part_number ?? 'N/A'} | क्रम संख्या (Serial No): ${voter.serial_number ?? 'N/A'}`,
    `आयु / लिंग: ${voter.age ?? '-'} / ${voter.gender || '-'}`,
    `मकान सं. / पता: ${voter.house_number ? `H.No ${voter.house_number}, ` : ''}${voter.village || voter.address || 'N/A'}`,
    `मतदान केंद्र (Booth): ${voter.polling_station_name || 'N/A'}`,
    `विधानसभा / जिला: ${[voter.constituency, voter.district].filter(Boolean).join(', ') || 'N/A'}`,
    '--------------------------------',
    'Official Administrative Information • CivicPulse',
  ].filter(Boolean);

  return lines.join('\n');
}

export function buildBluetoothPlainSlip(voter) {
  if (!voter) return '';
  return [
    '================================',
    '     OFFICIAL VOTER SLIP',
    '================================',
    `Name   : ${voter.full_name_rom || voter.full_name || 'N/A'}`,
    voter.full_name && voter.full_name !== voter.full_name_rom ? `Hindi  : ${voter.full_name}` : null,
    `EPIC   : ${voter.epic_number || 'N/A'}`,
    `Part   : ${voter.part_number ?? '-'}   Serial: ${voter.serial_number ?? '-'}`,
    `Age/Sex: ${voter.age ?? '-'} / ${voter.gender || '-'}`,
    voter.relative_full_name ? `Rel    : ${voter.relative_full_name}` : null,
    `House  : ${voter.house_number || '-'}`,
    `Village: ${voter.village || '-'}`,
    `Booth  : ${voter.polling_station_name || 'N/A'}`,
    `Dist   : ${voter.district || '-'}`,
    '================================',
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildVoterSlipHtml(voter) {
  if (!voter) return '<html><body><p>No voter selected</p></body></html>';
  const name = escapeHtml(voter.full_name || voter.full_name_rom || 'Unknown Voter');
  const romName =
    voter.full_name_rom && voter.full_name_rom !== voter.full_name ? escapeHtml(voter.full_name_rom) : '';
  const epic = escapeHtml(voter.epic_number || 'Pending');
  const partNo = escapeHtml(voter.part_number ?? '-');
  const serialNo = escapeHtml(voter.serial_number ?? '-');
  const age = escapeHtml(voter.age ?? '-');
  const gender = escapeHtml(voter.gender || '-');
  const rel = escapeHtml(voter.relative_full_name || '-');
  const relType = escapeHtml(voter.relation_type || 'संबंधी');
  const booth = escapeHtml(voter.polling_station_name || 'Not Assigned');
  const house = escapeHtml(voter.house_number || '-');
  const village = escapeHtml(voter.village || voter.address || '-');
  const district = escapeHtml(voter.district || '-');
  const constituency = escapeHtml(voter.constituency || '-');
  const status = escapeHtml(voter.is_deceased ? 'DECEASED' : voter.status || 'ACTIVE');

  return `<!DOCTYPE html>
<html lang="hi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <style>
    * { box-sizing: border-box; font-family: 'Noto Sans Devanagari', 'Segoe UI', Arial, sans-serif; }
    body { margin: 0; padding: 18px; color: #0f172a; background: #fff; }
    .card { border: 2px solid #1e293b; border-radius: 10px; padding: 16px; max-width: 540px; margin: 0 auto; }
    .header { border-bottom: 2px solid #cbd5e1; padding-bottom: 10px; margin-bottom: 12px; display: flex; justify-content: space-between; align-items: center; }
    .title { font-size: 18px; font-weight: 800; color: #0f172a; margin: 0; }
    .subtitle { font-size: 12px; color: #475569; margin: 2px 0 0 0; }
    .badge { background: #e2e8f0; color: #0f172a; padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 700; }
    .highlight-grid { display: flex; gap: 10px; margin-bottom: 14px; }
    .pill { flex: 1; background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px 10px; text-align: center; }
    .pill-label { font-size: 10px; color: #64748b; text-transform: uppercase; font-weight: 700; }
    .pill-val { font-size: 16px; font-weight: 800; color: #0f172a; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    td { padding: 7px 6px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
    td.lbl { width: 38%; font-weight: 700; color: #334155; }
    td.val { color: #0f172a; font-weight: 500; }
    .footer { margin-top: 14px; padding-top: 8px; border-top: 1px dashed #94a3b8; font-size: 10px; color: #64748b; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <div>
        <h1 class="title">मतदाता सूचना पर्ची</h1>
        <p class="subtitle">Official Voter Information Slip</p>
      </div>
      <span class="badge">${status}</span>
    </div>

    <div class="highlight-grid">
      <div class="pill">
        <div class="pill-label">भाग सं. / Part No</div>
        <div class="pill-val">${partNo}</div>
      </div>
      <div class="pill">
        <div class="pill-label">क्रम सं. / Serial</div>
        <div class="pill-val">${serialNo}</div>
      </div>
      <div class="pill">
        <div class="pill-label">EPIC No</div>
        <div class="pill-val" style="font-size: 13px;">${epic}</div>
      </div>
    </div>

    <table>
      <tr><td class="lbl">नाम / Name</td><td class="val"><strong>${name}</strong>${romName ? `<br/><span style="color:#475569;font-size:12px;">${romName}</span>` : ''}</td></tr>
      <tr><td class="lbl">${relType} / Relative</td><td class="val">${rel}</td></tr>
      <tr><td class="lbl">आयु / लिंग (Age/Gender)</td><td class="val">${age} वर्ष / ${gender}</td></tr>
      <tr><td class="lbl">मकान सं. (House No)</td><td class="val">${house}</td></tr>
      <tr><td class="lbl">गाँव / पता (Village)</td><td class="val">${village}</td></tr>
      <tr><td class="lbl">मतदान केंद्र (Booth)</td><td class="val">${booth}</td></tr>
      <tr><td class="lbl">विधानसभा (Constituency)</td><td class="val">${constituency}</td></tr>
      <tr><td class="lbl">जिला (District)</td><td class="val">${district}</td></tr>
    </table>

    <div class="footer">
      Generated via CivicPulse Centralized Voter Management System • Verified Electoral Directory
    </div>
  </div>
</body>
</html>`;
}
