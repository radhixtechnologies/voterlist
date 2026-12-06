import React, { useState, useEffect, useRef } from 'react';
import { apiRequest, triggerBlobDownload } from '../../utils/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { formatDateTime } from '../../utils/formatters.js';
import { TableSkeleton } from '../../components/Skeleton.jsx';
import EmptyState from '../../components/EmptyState.jsx';
import {
  UploadCloud,
  FileSpreadsheet,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  ArrowRight,
  ArrowLeft,
  Download,
  RefreshCw,
  ShieldAlert,
  Play,
  StopCircle,
  History
} from 'lucide-react';

export default function VoterImportPage() {
  const { user } = useAuth();
  const { addToast } = useToast();
  const fileInputRef = useRef(null);

  const [activeTab, setActiveTab] = useState('wizard'); // 'wizard' | 'history'
  const [step, setStep] = useState(1); // 1..5

  // Step 1: Upload state
  const [uploading, setUploading] = useState(false);
  const [uploadSession, setUploadSession] = useState(null);
  const [uploadedAt, setUploadedAt] = useState(null);

  // Step 2: Column mapping & options
  const [columnMapping, setColumnMapping] = useState({});
  const [duplicateStrategy, setDuplicateStrategy] = useState('INSERT_AND_UPDATE');
  const [batchSize, setBatchSize] = useState(500);

  // Step 3 & 4: Preview state
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewData, setPreviewData] = useState(null);

  // Step 5: Execution & polling
  const [executing, setExecuting] = useState(false);
  const [activeJob, setActiveJob] = useState(null);
  const [jobErrors, setJobErrors] = useState([]);

  // History
  const [historyJobs, setHistoryJobs] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(true);

  const fetchHistory = async () => {
    try {
      setHistoryLoading(true);
      const res = await apiRequest('/api/imports?limit=25');
      setHistoryJobs(res.jobs || []);
    } catch (e) {
      console.error(e);
    } finally {
      setHistoryLoading(false);
    }
  };

  useEffect(() => {
    fetchHistory();
  }, []);

  // Poll running background job
  useEffect(() => {
    if (!activeJob || !['PROCESSING', 'QUEUED'].includes(activeJob.status)) return;
    const timer = setInterval(async () => {
      try {
        const res = await apiRequest(`/api/imports/${activeJob.id}`);
        if (res?.job) {
          setActiveJob(res.job);
          setJobErrors(res.errors || []);
          if (!['PROCESSING', 'QUEUED'].includes(res.job.status)) {
            setExecuting(false);
            fetchHistory();
            addToast(`Import finished with status: ${res.job.status}`, res.job.status === 'COMPLETED' ? 'success' : 'info');
          }
        }
      } catch (e) {
        console.error(e);
      }
    }, 1200);
    return () => clearInterval(timer);
  }, [activeJob?.id, activeJob?.status]);

  const handleFileSelect = async (file) => {
    if (!file) return;
    const ext = file.name.split('.').pop()?.toLowerCase();
    if (!['xlsx', 'xls', 'csv'].includes(ext)) {
      addToast('Invalid file type. Only XLSX, XLS, and CSV files are accepted.', 'error');
      return;
    }

    const formData = new FormData();
    formData.append('file', file);

    try {
      setUploading(true);
      const res = await apiRequest('/api/imports/upload', {
        method: 'POST',
        body: formData,
        isFormData: true,
      });
      setUploadSession(res);
      setUploadedAt(new Date().toISOString());
      setColumnMapping(res.suggestedMapping || {});
      setPreviewData(null);
      setActiveJob(null);
      setStep(2);
      addToast(`Uploaded ${res.originalFilename} (${res.totalRows} rows detected).`, 'success');
    } catch (err) {
      addToast(err.message || 'Upload failed.', 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleGeneratePreview = async () => {
    if (!uploadSession?.jobId) return;
    try {
      setPreviewLoading(true);
      const res = await apiRequest(`/api/imports/${uploadSession.jobId}/preview`, {
        method: 'POST',
        body: { columnMapping, duplicateStrategy },
      });
      setPreviewData(res);
      setStep(3);
    } catch (err) {
      addToast(err.message || 'Failed to validate file preview.', 'error');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleExecuteImport = async () => {
    if (!uploadSession?.jobId) return;
    try {
      setExecuting(true);
      setStep(5);
      const res = await apiRequest(`/api/imports/${uploadSession.jobId}/execute`, {
        method: 'POST',
        body: {
          columnMapping,
          duplicateStrategy,
          batchSize: Number(batchSize),
          resolveConflictsAsSkip: true,
        },
      });

      if (res.job) {
        setActiveJob(res.job);
        const detail = await apiRequest(`/api/imports/${res.job.id}`);
        setJobErrors(detail.errors || []);
        setExecuting(false);
        fetchHistory();
        addToast('Bulk voter import completed.', 'success');
      } else {
        const pollRes = await apiRequest(`/api/imports/${uploadSession.jobId}`);
        setActiveJob(pollRes.job);
      }
    } catch (err) {
      setExecuting(false);
      addToast(err.message || 'Import execution failed.', 'error');
    }
  };

  const handleCancelJob = async () => {
    if (!activeJob?.id) return;
    try {
      await apiRequest(`/api/imports/${activeJob.id}/cancel`, { method: 'POST' });
      addToast('Safe cancellation requested. Waiting for active batch to finish...', 'info');
    } catch (err) {
      addToast(err.message || 'Could not cancel job.', 'error');
    }
  };

  const handleDownloadErrorCsv = async (jobId) => {
    try {
      const blob = await apiRequest(`/api/imports/${jobId}/errors/csv`, { responseType: 'blob' });
      triggerBlobDownload(blob, `import_${jobId}_error_report.csv`);
      addToast('Error report downloaded.', 'success');
    } catch (err) {
      addToast(err.message || 'Failed to download error report.', 'error');
    }
  };

  const resetWizard = () => {
    setStep(1);
    setUploadSession(null);
    setUploadedAt(null);
    setColumnMapping({});
    setPreviewData(null);
    setActiveJob(null);
    setJobErrors([]);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const formatBytes = (bytes) => {
    if (!bytes) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const statusPill = (status) => {
    const map = {
      COMPLETED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      COMPLETED_WITH_ERRORS: 'bg-amber-50 text-amber-700 border-amber-200',
      PROCESSING: 'bg-blue-50 text-blue-700 border-blue-200',
      CANCELLED: 'bg-slate-100 text-slate-600 border-slate-300',
      FAILED: 'bg-rose-50 text-rose-700 border-rose-200',
      PREVIEWED: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    };
    return (
      <span className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${map[status] || map.PREVIEWED}`}>
        {status}
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header & Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">Bulk Voter Data Import</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Upload XLSX, XLS, or CSV electoral rolls with automatic APK schema detection, deduplication & batch transactions
          </p>
        </div>

        <div className="flex items-center gap-2 bg-white p-1 rounded-xl border border-slate-200 shadow-sm self-start sm:self-auto">
          <button
            onClick={() => setActiveTab('wizard')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              activeTab === 'wizard' ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            Import Wizard
          </button>
          <button
            onClick={() => {
              setActiveTab('history');
              fetchHistory();
            }}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 ${
              activeTab === 'history' ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>Import History ({historyJobs.length})</span>
          </button>
        </div>
      </div>

      {activeTab === 'wizard' ? (
        <div className="space-y-6">
          {/* 5-Step Progress Stepper */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-sm">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {[
                { num: 1, label: 'Upload File' },
                { num: 2, label: 'Column Mapping' },
                { num: 3, label: 'Import Preview' },
                { num: 4, label: 'Duplicate Review' },
                { num: 5, label: 'Batch Execution' },
              ].map((s) => (
                <div
                  key={s.num}
                  className={`flex items-center gap-2 p-2.5 rounded-xl border text-xs font-semibold ${
                    step === s.num
                      ? 'bg-brand-50 border-brand-300 text-brand-700'
                      : step > s.num
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                        : 'bg-slate-50 border-slate-200 text-slate-400'
                  }`}
                >
                  <span className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 ${
                    step === s.num
                      ? 'bg-brand-600 text-white'
                      : step > s.num
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-200 text-slate-600'
                  }`}>
                    {step > s.num ? '✓' : s.num}
                  </span>
                  <span className="truncate">{s.label}</span>
                </div>
              ))}
            </div>
          </div>

          {/* STEP 1: Upload File */}
          {step === 1 && (
            <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-sm space-y-5">
              <div
                onClick={() => !uploading && fileInputRef.current?.click()}
                className="border-2 border-dashed border-slate-300 hover:border-brand-500 rounded-2xl p-10 text-center cursor-pointer transition-colors bg-slate-50/50 hover:bg-brand-50/20"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={(e) => handleFileSelect(e.target.files?.[0])}
                />
                <div className="w-14 h-14 rounded-2xl bg-brand-100 text-brand-600 flex items-center justify-center mx-auto mb-3">
                  <UploadCloud className="w-8 h-8" />
                </div>
                <h3 className="text-base font-bold text-slate-900">
                  {uploading ? 'Parsing & Validating Spreadsheet...' : 'Select Authorized Voter Dataset (XLSX, XLS, CSV)'}
                </h3>
                <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                  Supports Hindi & Romanized electoral roll columns (EPIC_NO, FULL_NAME_V1, PART_NO, SLNOINPART, PSBUILDING_NAME_V1, DISTRICT_V1, VILLAGE_V1, C_HOUSE_NO, etc.).
                </p>
                <button
                  type="button"
                  disabled={uploading}
                  className="mt-4 px-5 py-2.5 bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold rounded-xl shadow-sm disabled:opacity-50"
                >
                  {uploading ? 'Uploading...' : 'Choose Dataset File'}
                </button>
              </div>

              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2.5">
                <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <strong>Privacy & Non-Targeting Policy:</strong> Restricted columns such as caste, religion, support color, or polling-day vote status are automatically detected and excluded from import.
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: Column Detection & Mapping */}
          {step === 2 && uploadSession && (
            <div className="space-y-5">
              {/* File metadata summary */}
              <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm grid grid-cols-2 sm:grid-cols-6 gap-4 text-xs">
                <div>
                  <span className="text-slate-400 block">File Name</span>
                  <span className="font-bold text-slate-900 truncate block">{uploadSession.originalFilename}</span>
                </div>
                <div>
                  <span className="text-slate-400 block">File Size</span>
                  <span className="font-bold text-slate-900">{formatBytes(uploadSession.fileSizeBytes)}</span>
                </div>
                <div>
                  <span className="text-slate-400 block">Total Rows</span>
                  <span className="font-bold text-brand-700">{uploadSession.totalRows.toLocaleString()}</span>
                </div>
                <div>
                  <span className="text-slate-400 block">Upload Date</span>
                  <span className="font-semibold text-slate-800">{formatDateTime(uploadedAt)}</span>
                </div>
                <div>
                  <span className="text-slate-400 block">Uploaded By</span>
                  <span className="font-semibold text-slate-800 truncate block">{user?.name}</span>
                </div>
                <div>
                  <span className="text-slate-400 block">Validation Status</span>
                  <span className="inline-flex items-center gap-1 font-bold text-emerald-700">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Valid {uploadSession.fileFormat}
                  </span>
                </div>
              </div>

              {uploadSession.restrictedColumns?.length > 0 && (
                <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2.5">
                  <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <strong>Excluded Sensitive/Prohibited Columns:</strong>{' '}
                    {uploadSession.restrictedColumns.join(', ')} — automatically blocked from import per privacy and non-targeting policy.
                  </div>
                </div>
              )}

              {/* Column Mapper */}
              <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Automatic & Manual Column Mapping</h3>
                    <p className="text-xs text-slate-500">Verify how source columns map to the centralized database & APK schema</p>
                  </div>

                  <div className="flex flex-wrap gap-2 text-xs">
                    <select
                      value={duplicateStrategy}
                      onChange={(e) => setDuplicateStrategy(e.target.value)}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 font-medium text-slate-700"
                    >
                      <option value="INSERT_AND_UPDATE">Insert New + Update Existing (No blank overwrites)</option>
                      <option value="INSERT_ONLY">Insert New Only (Skip existing)</option>
                    </select>
                    <select
                      value={batchSize}
                      onChange={(e) => setBatchSize(Number(e.target.value))}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 font-medium text-slate-700"
                    >
                      <option value={200}>Batch Size: 200</option>
                      <option value={500}>Batch Size: 500</option>
                      <option value={1000}>Batch Size: 1000</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[380px] overflow-y-auto pr-1">
                  {uploadSession.headers.filter(h => !uploadSession.restrictedColumns.includes(h)).map((header) => {
                    const sampleVal = uploadSession.sampleRows?.[0]?.[header] || '—';
                    return (
                      <div key={header} className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0 flex-1">
                          <p className="font-bold text-slate-900 truncate">{header}</p>
                          <p className="text-[11px] text-slate-400 truncate">Sample: {sampleVal}</p>
                        </div>
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <select
                          value={columnMapping[header] || ''}
                          onChange={(e) => setColumnMapping(prev => ({ ...prev, [header]: e.target.value }))}
                          className="w-48 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800"
                        >
                          <option value="">-- Ignore Column --</option>
                          {uploadSession.targetFields.map(f => (
                            <option key={f.key} value={f.key}>{f.label}</option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                </div>

                <div className="flex justify-between pt-3 border-t border-slate-100">
                  <button
                    onClick={resetWizard}
                    className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-50"
                  >
                    Start Over
                  </button>
                  <button
                    onClick={handleGeneratePreview}
                    disabled={previewLoading}
                    className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold rounded-xl shadow-sm disabled:opacity-50"
                  >
                    <span>{previewLoading ? 'Validating Rows...' : 'Validate & Preview Import'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3 & 4: Import Preview & Duplicate/Conflict Review */}
          {(step === 3 || step === 4) && previewData && (
            <div className="space-y-5">
              {/* Preview KPI Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 text-xs">
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
                  <span className="text-slate-400 block">Total Rows</span>
                  <p className="text-xl font-bold text-slate-900 mt-1">{previewData.totalRows}</p>
                </div>
                <div className="bg-white p-4 rounded-xl border border-emerald-200 shadow-sm">
                  <span className="text-emerald-600 block font-semibold">Valid Rows</span>
                  <p className="text-xl font-bold text-emerald-700 mt-1">{previewData.validRows}</p>
                </div>
                <div className="bg-white p-4 rounded-xl border border-blue-200 shadow-sm">
                  <span className="text-blue-600 block font-semibold">To Insert</span>
                  <p className="text-xl font-bold text-blue-700 mt-1">{previewData.insertCount}</p>
                </div>
                <div className="bg-white p-4 rounded-xl border border-indigo-200 shadow-sm">
                  <span className="text-indigo-600 block font-semibold">To Update</span>
                  <p className="text-xl font-bold text-indigo-700 mt-1">{previewData.updateCount}</p>
                </div>
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
                  <span className="text-slate-500 block font-semibold">To Skip</span>
                  <p className="text-xl font-bold text-slate-700 mt-1">{previewData.skipCount}</p>
                </div>
                <div className="bg-white p-4 rounded-xl border border-amber-200 shadow-sm">
                  <span className="text-amber-600 block font-semibold">Duplicates/Conflicts</span>
                  <p className="text-xl font-bold text-amber-700 mt-1">{previewData.duplicateRows + previewData.conflictCount}</p>
                </div>
                <div className="bg-white p-4 rounded-xl border border-rose-200 shadow-sm">
                  <span className="text-rose-600 block font-semibold">Invalid Rows</span>
                  <p className="text-xl font-bold text-rose-700 mt-1">{previewData.invalidRows}</p>
                </div>
              </div>

              {previewData.missingRequiredFields?.length > 0 && (
                <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 font-semibold">
                  Missing required mapped columns: {previewData.missingRequiredFields.join(', ')}. Go back to Step 2 to map Full Name.
                </div>
              )}

              {previewData.unrecognizedColumns?.length > 0 && (
                <div className="p-3.5 rounded-xl bg-slate-100 border border-slate-200 text-xs text-slate-600">
                  <strong>Ignored Unrecognized Columns:</strong> {previewData.unrecognizedColumns.join(', ')}
                </div>
              )}

              {/* Validation Errors & Conflicts Review */}
              {previewData.conflicts?.length > 0 && (
                <div className="bg-white rounded-2xl border border-amber-200 p-5 shadow-sm space-y-3">
                  <h4 className="text-sm font-bold text-amber-900 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600" />
                    Conflicting Records ({previewData.conflictCount}) — Skipped Safely for Review
                  </h4>
                  <div className="overflow-x-auto max-h-52">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-amber-50 text-amber-800">
                        <tr>
                          <th className="py-2 px-3">Row</th>
                          <th className="py-2 px-3">EPIC</th>
                          <th className="py-2 px-3">Existing Name</th>
                          <th className="py-2 px-3">Uploaded Name</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-amber-100">
                        {previewData.conflicts.map((c, idx) => (
                          <tr key={idx}>
                            <td className="py-2 px-3 font-mono">{c.rowNumber}</td>
                            <td className="py-2 px-3 font-mono font-bold">{c.epicNumber || '—'}</td>
                            <td className="py-2 px-3">{c.existingName}</td>
                            <td className="py-2 px-3 text-amber-800 font-semibold">{c.incomingName}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {previewData.validationErrors?.length > 0 && (
                <div className="bg-white rounded-2xl border border-rose-200 p-5 shadow-sm space-y-3">
                  <h4 className="text-sm font-bold text-rose-900 flex items-center gap-2">
                    <XCircle className="w-4 h-4 text-rose-600" />
                    Validation & Duplicate Errors (Showing up to 100)
                  </h4>
                  <div className="overflow-x-auto max-h-56">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-rose-50 text-rose-800">
                        <tr>
                          <th className="py-2 px-3">Row</th>
                          <th className="py-2 px-3">EPIC</th>
                          <th className="py-2 px-3">Type</th>
                          <th className="py-2 px-3">Field</th>
                          <th className="py-2 px-3">Message</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-rose-100">
                        {previewData.validationErrors.map((e, idx) => (
                          <tr key={idx}>
                            <td className="py-2 px-3 font-mono">{e.rowNumber}</td>
                            <td className="py-2 px-3 font-mono">{e.epicNumber || '—'}</td>
                            <td className="py-2 px-3 font-semibold">{e.errorType}</td>
                            <td className="py-2 px-3 font-mono">{e.fieldName}</td>
                            <td className="py-2 px-3 text-rose-700">{e.message}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Actions */}
              <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3 shadow-sm">
                <button
                  onClick={() => setStep(2)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-50"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Back to Column Mapping</span>
                </button>

                <button
                  onClick={handleExecuteImport}
                  disabled={executing || previewData.missingRequiredFields?.length > 0 || (previewData.insertCount === 0 && previewData.updateCount === 0)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl shadow-sm disabled:opacity-50"
                >
                  <Play className="w-4 h-4" />
                  <span>Execute Transactional Import ({previewData.insertCount + previewData.updateCount} Records)</span>
                </button>
              </div>
            </div>
          )}

          {/* STEP 5: Execution & Summary */}
          {step === 5 && (
            <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-sm space-y-5">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-slate-900">Import Batch Execution</h3>
                  <p className="text-xs text-slate-500">Job #{activeJob?.id || uploadSession?.jobId} • {activeJob?.original_filename || uploadSession?.originalFilename}</p>
                </div>
                {activeJob && statusPill(activeJob.status)}
              </div>

              {/* Progress bar */}
              {(() => {
                const total = activeJob?.total_rows || previewData?.totalRows || 1;
                const processed = activeJob?.processed_rows || (executing ? 0 : total);
                const pct = Math.min(100, Math.round((processed / Math.max(1, total)) * 100));
                return (
                  <div className="space-y-2">
                    <div className="flex justify-between text-xs font-semibold text-slate-600">
                      <span>Processed {processed} of {total} rows</span>
                      <span>{pct}%</span>
                    </div>
                    <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
                      <div className="h-3 bg-brand-600 transition-all duration-300" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })()}

              {activeJob && (
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                    <span className="text-emerald-600 font-semibold block">Inserted</span>
                    <span className="text-lg font-bold text-emerald-800">{activeJob.inserted_rows}</span>
                  </div>
                  <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200">
                    <span className="text-indigo-600 font-semibold block">Updated</span>
                    <span className="text-lg font-bold text-indigo-800">{activeJob.updated_rows}</span>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="text-slate-500 font-semibold block">Skipped</span>
                    <span className="text-lg font-bold text-slate-800">{activeJob.skipped_rows}</span>
                  </div>
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200">
                    <span className="text-rose-600 font-semibold block">Invalid / Errors</span>
                    <span className="text-lg font-bold text-rose-800">{activeJob.invalid_rows}</span>
                  </div>
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                    <span className="text-amber-600 font-semibold block">Duration</span>
                    <span className="text-lg font-bold text-amber-800">{activeJob.duration_ms || 0} ms</span>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap justify-between gap-3 pt-3 border-t border-slate-100">
                <div className="flex gap-2">
                  {activeJob?.status === 'PROCESSING' && (
                    <button
                      onClick={handleCancelJob}
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold rounded-xl"
                    >
                      <StopCircle className="w-4 h-4" />
                      <span>Cancel Remaining Batches</span>
                    </button>
                  )}
                  {activeJob && (activeJob.invalid_rows > 0 || activeJob.conflict_rows > 0 || jobErrors.length > 0) && (
                    <button
                      onClick={() => handleDownloadErrorCsv(activeJob.id)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-semibold rounded-xl"
                    >
                      <Download className="w-4 h-4" />
                      <span>Download Error Report CSV</span>
                    </button>
                  )}
                </div>

                <button
                  onClick={resetWizard}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold rounded-xl"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>Import Another Dataset</span>
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Import History Tab */
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
          {historyLoading ? (
            <TableSkeleton rows={5} cols={7} />
          ) : historyJobs.length === 0 ? (
            <EmptyState
              icon={FileSpreadsheet}
              title="No import runs recorded yet"
              description="Upload an XLSX, XLS, or CSV voter dataset using the Import Wizard."
              actionText="Open Import Wizard"
              onAction={() => setActiveTab('wizard')}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-100">
                  <tr>
                    <th className="py-3.5 px-4">ID & Filename</th>
                    <th className="py-3.5 px-3">Uploaded By</th>
                    <th className="py-3.5 px-3">Rows</th>
                    <th className="py-3.5 px-3">Inserted / Updated</th>
                    <th className="py-3.5 px-3">Skipped / Invalid</th>
                    <th className="py-3.5 px-3">Duration</th>
                    <th className="py-3.5 px-3">Status</th>
                    <th className="py-3.5 px-4 text-right">Error Report</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {historyJobs.map((job) => (
                    <tr key={job.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-4">
                        <p className="font-bold text-slate-900">#{job.id} • {job.original_filename}</p>
                        <p className="text-[11px] text-slate-400 font-mono">{formatDateTime(job.created_at)} • {job.file_format}</p>
                      </td>
                      <td className="py-3.5 px-3 font-medium text-slate-800">{job.uploaded_by_name}</td>
                      <td className="py-3.5 px-3 font-bold">{job.total_rows}</td>
                      <td className="py-3.5 px-3">
                        <span className="text-emerald-700 font-bold">+{job.inserted_rows}</span>
                        {' / '}
                        <span className="text-indigo-700 font-bold">~{job.updated_rows}</span>
                      </td>
                      <td className="py-3.5 px-3">
                        <span className="text-slate-600">{job.skipped_rows} skip</span>
                        {' / '}
                        <span className="text-rose-600 font-semibold">{job.invalid_rows} err</span>
                      </td>
                      <td className="py-3.5 px-3 font-mono text-slate-500">{job.duration_ms ? `${job.duration_ms} ms` : '—'}</td>
                      <td className="py-3.5 px-3">{statusPill(job.status)}</td>
                      <td className="py-3.5 px-4 text-right">
                        {(job.invalid_rows > 0 || job.conflict_rows > 0 || job.duplicate_rows > 0) ? (
                          <button
                            onClick={() => handleDownloadErrorCsv(job.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Errors</span>
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400">Clean</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
