import express from 'express';
import * as XLSX from 'xlsx';
import PDFDocument from 'pdfkit';
import { query } from '../db.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';
import { recordAuditLog } from '../middleware/logger.js';
import { buildVoterScopeClause } from '../utils/scoping.js';
import { escapeCsvCell } from '../utils/validation.js';

const router = express.Router();

const REPORT_TYPES = new Set([
  'district-summary',
  'constituency-summary',
  'booth-summary',
  'part-summary',
  'import-history',
  'data-quality',
  'duplicate-detection',
  'invalid-records',
  'synchronization',
  'administrative-activity',
]);

async function buildReportData(reportType, user) {
  const scope = buildVoterScopeClause(user, { alias: 'v' });
  const where = scope.conditions.length ? `WHERE ${scope.conditions.join(' AND ')}` : '';
  const andClause = scope.conditions.length ? `WHERE ${scope.conditions.join(' AND ')} AND` : 'WHERE';

  switch (reportType) {
    case 'district-summary': {
      const rows = await query.all(
        `SELECT COALESCE(NULLIF(TRIM(v.district), ''), 'Unassigned') as district,
                COUNT(*) as total_records,
                SUM(CASE WHEN v.status = 'ACTIVE' THEN 1 ELSE 0 END) as active_records,
                SUM(CASE WHEN v.mobile IS NOT NULL AND TRIM(v.mobile) != '' THEN 1 ELSE 0 END) as records_with_mobile,
                COUNT(DISTINCT v.part_number) as distinct_parts
         FROM voters v ${where}
         GROUP BY COALESCE(NULLIF(TRIM(v.district), ''), 'Unassigned')
         ORDER BY total_records DESC`,
        ...scope.params
      );
      return { title: 'District-wise Record Counts', columns: ['district', 'total_records', 'active_records', 'records_with_mobile', 'distinct_parts'], rows };
    }
    case 'constituency-summary': {
      const rows = await query.all(
        `SELECT COALESCE(NULLIF(TRIM(v.constituency), ''), 'Unassigned') as constituency,
                COALESCE(NULLIF(TRIM(v.district), ''), 'Unassigned') as district,
                COUNT(*) as total_records,
                SUM(CASE WHEN v.status = 'ACTIVE' THEN 1 ELSE 0 END) as active_records
         FROM voters v ${where}
         GROUP BY COALESCE(NULLIF(TRIM(v.constituency), ''), 'Unassigned'), COALESCE(NULLIF(TRIM(v.district), ''), 'Unassigned')
         ORDER BY total_records DESC`,
        ...scope.params
      );
      return { title: 'Constituency-wise Record Counts', columns: ['constituency', 'district', 'total_records', 'active_records'], rows };
    }
    case 'booth-summary': {
      const rows = await query.all(
        `SELECT COALESCE(NULLIF(TRIM(v.polling_station_name), ''), NULLIF(TRIM(v.ward), ''), 'Unassigned') as polling_station,
                MAX(v.district) as district,
                MAX(v.part_number) as part_number,
                COUNT(*) as total_records
         FROM voters v ${where}
         GROUP BY COALESCE(NULLIF(TRIM(v.polling_station_name), ''), NULLIF(TRIM(v.ward), ''), 'Unassigned')
         ORDER BY total_records DESC
         LIMIT 500`,
        ...scope.params
      );
      return { title: 'Polling Station / Booth-wise Record Counts', columns: ['polling_station', 'district', 'part_number', 'total_records'], rows };
    }
    case 'part-summary': {
      const rows = await query.all(
        `SELECT v.part_number,
                COALESCE(NULLIF(TRIM(v.district), ''), 'Unassigned') as district,
                MAX(v.polling_station_name) as polling_station,
                COUNT(*) as total_records
         FROM voters v ${andClause} v.part_number IS NOT NULL
         GROUP BY v.part_number, COALESCE(NULLIF(TRIM(v.district), ''), 'Unassigned')
         ORDER BY v.part_number ASC
         LIMIT 500`,
        ...scope.params
      );
      return { title: 'Part-wise Record Counts', columns: ['part_number', 'district', 'polling_station', 'total_records'], rows };
    }
    case 'import-history': {
      if (user.role !== 'SUPER_ADMIN') {
        const err = new Error('Access denied: Import history report requires SUPER_ADMIN role.');
        err.status = 403;
        throw err;
      }
      const rows = await query.all(
        `SELECT id, original_filename, file_format, uploaded_by_name, total_rows,
                inserted_rows, updated_rows, skipped_rows, invalid_rows, conflict_rows,
                duration_ms, status, created_at
         FROM import_jobs ORDER BY created_at DESC LIMIT 200`
      );
      return {
        title: 'Bulk Import History Report',
        columns: ['id', 'original_filename', 'file_format', 'uploaded_by_name', 'total_rows', 'inserted_rows', 'updated_rows', 'skipped_rows', 'invalid_rows', 'conflict_rows', 'duration_ms', 'status', 'created_at'],
        rows,
      };
    }
    case 'data-quality': {
      const [summary] = await query.all(
        `SELECT COUNT(*) as total_records,
                SUM(CASE WHEN v.epic_number IS NULL OR TRIM(v.epic_number) = '' THEN 1 ELSE 0 END) as missing_epic,
                SUM(CASE WHEN v.mobile IS NULL OR TRIM(v.mobile) = '' THEN 1 ELSE 0 END) as missing_mobile,
                SUM(CASE WHEN v.age IS NULL OR v.age < 18 OR v.age > 120 THEN 1 ELSE 0 END) as invalid_or_missing_age,
                SUM(CASE WHEN v.gender IS NULL OR v.gender = 'UNKNOWN' THEN 1 ELSE 0 END) as unknown_gender,
                SUM(CASE WHEN v.polling_station_name IS NULL AND (v.ward IS NULL OR TRIM(v.ward) = '') THEN 1 ELSE 0 END) as missing_station_or_ward,
                SUM(CASE WHEN v.is_deceased = 1 THEN 1 ELSE 0 END) as marked_deceased
         FROM voters v ${where}`,
        ...scope.params
      );
      const rows = [summary];
      return {
        title: 'Data Quality & Completeness Report',
        columns: ['total_records', 'missing_epic', 'missing_mobile', 'invalid_or_missing_age', 'unknown_gender', 'missing_station_or_ward', 'marked_deceased'],
        rows,
      };
    }
    case 'duplicate-detection': {
      if (user.role !== 'SUPER_ADMIN') {
        const err = new Error('Access denied: Duplicate detection report requires SUPER_ADMIN role.');
        err.status = 403;
        throw err;
      }
      const rows = await query.all(
        `SELECT ie.import_job_id, ij.original_filename, ie.row_number, ie.epic_number, ie.error_type, ie.error_message, ie.created_at
         FROM import_errors ie
         JOIN import_jobs ij ON ie.import_job_id = ij.id
         WHERE ie.error_type IN ('DUPLICATE_IN_FILE', 'CONFLICT')
         ORDER BY ie.created_at DESC LIMIT 500`
      );
      return {
        title: 'Duplicate & Conflict Detection Report',
        columns: ['import_job_id', 'original_filename', 'row_number', 'epic_number', 'error_type', 'error_message', 'created_at'],
        rows,
      };
    }
    case 'invalid-records': {
      if (user.role !== 'SUPER_ADMIN') {
        const err = new Error('Access denied: Invalid records report requires SUPER_ADMIN role.');
        err.status = 403;
        throw err;
      }
      const rows = await query.all(
        `SELECT ie.import_job_id, ij.original_filename, ie.row_number, ie.epic_number, ie.field_name, ie.error_type, ie.error_message, ie.created_at
         FROM import_errors ie
         JOIN import_jobs ij ON ie.import_job_id = ij.id
         WHERE ie.error_type IN ('VALIDATION_ERROR', 'BATCH_DB_ERROR')
         ORDER BY ie.created_at DESC LIMIT 500`
      );
      return {
        title: 'Invalid Import Records Report',
        columns: ['import_job_id', 'original_filename', 'row_number', 'epic_number', 'field_name', 'error_type', 'error_message', 'created_at'],
        rows,
      };
    }
    case 'synchronization': {
      if (user.role !== 'SUPER_ADMIN') {
        const err = new Error('Access denied: Synchronization report requires SUPER_ADMIN role.');
        err.status = 403;
        throw err;
      }
      const rows = await query.all(
        `SELECT sl.sync_uuid, u.name as operator_name, u.login_id, sl.device_id, sl.direction,
                sl.from_version, sl.to_version, sl.records_sent, sl.records_applied,
                sl.conflicts_detected, sl.failed_records, sl.status, sl.duration_ms, sl.created_at
         FROM sync_logs sl
         LEFT JOIN users u ON sl.user_id = u.id
         ORDER BY sl.created_at DESC LIMIT 300`
      );
      return {
        title: 'Android Synchronization Report',
        columns: ['sync_uuid', 'operator_name', 'login_id', 'device_id', 'direction', 'from_version', 'to_version', 'records_sent', 'records_applied', 'conflicts_detected', 'failed_records', 'status', 'duration_ms', 'created_at'],
        rows,
      };
    }
    case 'administrative-activity': {
      if (user.role !== 'SUPER_ADMIN') {
        const err = new Error('Access denied: Administrative activity report requires SUPER_ADMIN role.');
        err.status = 403;
        throw err;
      }
      const rows = await query.all(
        `SELECT action, user_role, result, COUNT(*) as event_count, MAX(created_at) as latest_event
         FROM audit_logs
         GROUP BY action, user_role, result
         ORDER BY event_count DESC`
      );
      return {
        title: 'Administrative Activity Summary Report',
        columns: ['action', 'user_role', 'result', 'event_count', 'latest_event'],
        rows,
      };
    }
    default: {
      const err = new Error('Unknown report type.');
      err.status = 400;
      throw err;
    }
  }
}

// GET /api/reports/summary (All administrative report datasets in JSON for UI)
router.get('/summary', authenticateToken, requireRole('SUPER_ADMIN', 'ADMIN'), async (req, res) => {
  const reportType = req.query.type || 'district-summary';
  if (!REPORT_TYPES.has(reportType)) {
    return res.status(400).json({ message: 'Invalid report type requested.' });
  }
  const report = await buildReportData(reportType, req.user);
  res.json(report);
});

// GET /api/reports/export?type=district-summary&format=csv|xlsx|pdf
router.get('/export', authenticateToken, requireRole('SUPER_ADMIN', 'ADMIN'), async (req, res) => {
  const reportType = req.query.type || 'district-summary';
  const format = String(req.query.format || 'csv').toLowerCase();

  if (!REPORT_TYPES.has(reportType)) {
    return res.status(400).json({ message: 'Invalid report type.' });
  }
  if (!['csv', 'xlsx', 'pdf'].includes(format)) {
    return res.status(400).json({ message: 'Supported export formats are csv, xlsx, and pdf.' });
  }

  const report = await buildReportData(reportType, req.user);

  await recordAuditLog({
    req,
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'EXPORT_REPORT',
    targetType: 'REPORT',
    targetId: reportType,
    details: { format, row_count: report.rows.length },
  });

  const dateStamp = new Date().toISOString().split('T')[0];

  if (format === 'csv') {
    const lines = [
      report.columns.map(escapeCsvCell).join(','),
      ...report.rows.map(r => report.columns.map(col => escapeCsvCell(r[col])).join(',')),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${reportType}_${dateStamp}.csv"`);
    return res.send('\uFEFF' + lines.join('\n'));
  }

  if (format === 'xlsx') {
    const sheetData = [
      report.columns,
      ...report.rows.map(r => report.columns.map(col => (r[col] ?? ''))),
    ];
    const ws = XLSX.utils.aoa_to_sheet(sheetData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, reportType.slice(0, 31));
    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${reportType}_${dateStamp}.xlsx"`);
    return res.send(buffer);
  }

  // PDF format via PDFKit
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${reportType}_${dateStamp}.pdf"`);

  const doc = new PDFDocument({ margin: 36, size: 'A4', layout: report.columns.length > 6 ? 'landscape' : 'portrait' });
  doc.pipe(res);

  doc.fontSize(16).font('Helvetica-Bold').text('CivicPulse Voter Management System', { align: 'left' });
  doc.fontSize(12).font('Helvetica').text(report.title);
  doc.fontSize(9).fillColor('#475569').text(`Generated: ${new Date().toISOString()} | Generated by: ${req.user.name} (${req.user.role}) | Rows: ${report.rows.length}`);
  doc.moveDown(1);

  if (report.rows.length === 0) {
    doc.fontSize(10).fillColor('#0f172a').text('No data available for this report.');
  } else {
    const cols = report.columns.slice(0, 8);
    const pageWidth = doc.page.width - 72;
    const colWidth = pageWidth / cols.length;

    doc.fontSize(8).font('Helvetica-Bold').fillColor('#0f172a');
    let y = doc.y;
    cols.forEach((col, i) => {
      doc.text(String(col).toUpperCase().slice(0, 18), 36 + i * colWidth, y, { width: colWidth - 4, ellipsis: true });
    });
    doc.moveDown(0.5);
    doc.moveTo(36, doc.y).lineTo(doc.page.width - 36, doc.y).stroke('#cbd5e1');
    doc.moveDown(0.4);

    doc.font('Helvetica').fontSize(8).fillColor('#334155');
    for (const row of report.rows.slice(0, 250)) {
      if (doc.y > doc.page.height - 60) {
        doc.addPage();
      }
      const rowY = doc.y;
      cols.forEach((col, i) => {
        const val = row[col] === null || row[col] === undefined ? '—' : String(row[col]);
        doc.text(val.slice(0, 32), 36 + i * colWidth, rowY, { width: colWidth - 4, ellipsis: true });
      });
      doc.moveDown(0.8);
    }
  }

  doc.end();
});

export default router;
