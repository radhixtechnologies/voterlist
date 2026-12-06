import express from 'express';
import multer from 'multer';
import { query } from '../db.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';
import { getPortalSetting } from '../utils/settings.js';
import {
  createImportUploadSession,
  previewImportJob,
  runImportExecution,
  startImportBackground,
  generateImportErrorCsv,
} from '../services/importService.js';

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 55 * 1024 * 1024, // 55MB ceiling, further checked against portal_settings
    files: 1,
  },
});

// GET /api/imports (List import history)
router.get('/', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit) || 15));
  const offset = (page - 1) * limit;

  const total = (await query.get('SELECT COUNT(*) as c FROM import_jobs')).c;
  const jobs = await query.all(
    `SELECT * FROM import_jobs ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
    limit,
    offset
  );

  res.json({
    jobs,
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    },
  });
});

// POST /api/imports/upload (Step 1 & 2: Upload XLSX/XLS/CSV and auto-detect columns)
router.post('/upload', authenticateToken, requireRole('SUPER_ADMIN'), upload.single('file'), async (req, res) => {
  try {
    const maxMb = Number(await getPortalSetting('max_import_file_mb', '50')) || 50;
    if (!req.file) {
      return res.status(400).json({ message: 'Please select an XLSX, XLS, or CSV file to upload.' });
    }
    if (req.file.size > maxMb * 1024 * 1024) {
      return res.status(400).json({ message: `File exceeds the configured ${maxMb} MB upload limit.` });
    }

    const session = await createImportUploadSession({ file: req.file, user: req.user });
    res.status(201).json(session);
  } catch (err) {
    res.status(err.status || 400).json({ message: err.message || 'Failed to parse uploaded file.' });
  }
});

// POST /api/imports/:id/preview (Step 3 & 4: Validate, preview duplicates & conflicts)
router.post('/:id/preview', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
  try {
    const jobId = Number(req.params.id);
    const { columnMapping, duplicateStrategy = 'INSERT_AND_UPDATE' } = req.body;
    const preview = await previewImportJob({ jobId, columnMapping, duplicateStrategy });
    res.json(preview);
  } catch (err) {
    res.status(err.status || 400).json({ message: err.message || 'Failed to generate import preview.' });
  }
});

// POST /api/imports/:id/execute (Step 5: Execute batch transactional import)
router.post('/:id/execute', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
  const jobId = Number(req.params.id);
  const job = await query.get('SELECT * FROM import_jobs WHERE id = ?', jobId);
  if (!job) {
    return res.status(404).json({ message: 'Import job not found.' });
  }
  if (job.status === 'PROCESSING') {
    return res.status(409).json({ message: 'This import job is already running.' });
  }

  const {
    columnMapping,
    duplicateStrategy = 'INSERT_AND_UPDATE',
    batchSize = 500,
    resolveConflictsAsSkip = true,
    sync = false,
  } = req.body || {};

  const options = {
    jobId,
    columnMapping,
    duplicateStrategy,
    batchSize,
    resolveConflictsAsSkip,
    actorUser: req.user,
    req,
  };

  if (sync || job.total_rows <= 200) {
    const completedJob = await runImportExecution(options);
    return res.json({ message: 'Import execution completed.', job: completedJob });
  }

  startImportBackground(options);
  return res.status(202).json({
    message: 'Bulk import started in background.',
    jobId,
    status: 'PROCESSING',
  });
});

// POST /api/imports/:id/cancel (Safe cancellation between batches)
router.post('/:id/cancel', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
  const jobId = Number(req.params.id);
  const job = await query.get('SELECT * FROM import_jobs WHERE id = ?', jobId);
  if (!job) return res.status(404).json({ message: 'Import job not found.' });

  await query.run("UPDATE import_jobs SET cancel_requested = 1, updated_at = datetime('now') WHERE id = ?", jobId);
  res.json({ message: 'Cancellation requested. Current batch will finish safely and remaining batches will halt.' });
});

// GET /api/imports/:id (Poll job status & errors)
router.get('/:id', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
  const jobId = Number(req.params.id);
  const job = await query.get('SELECT * FROM import_jobs WHERE id = ?', jobId);
  if (!job) return res.status(404).json({ message: 'Import job not found.' });

  const errors = await query.all(
    'SELECT id, row_number, epic_number, error_type, field_name, error_message, created_at FROM import_errors WHERE import_job_id = ? ORDER BY row_number ASC LIMIT 200',
    jobId
  );

  res.json({ job, errors });
});

// GET /api/imports/:id/errors/csv (Download full error report CSV)
router.get('/:id/errors/csv', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
  const jobId = Number(req.params.id);
  const job = await query.get('SELECT id, original_filename FROM import_jobs WHERE id = ?', jobId);
  if (!job) return res.status(404).json({ message: 'Import job not found.' });

  const csv = await generateImportErrorCsv(jobId);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="import_${jobId}_errors.csv"`);
  res.send(csv);
});

export default router;
