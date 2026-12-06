import React, { useState, useEffect } from 'react';
import { apiRequest, triggerBlobDownload } from '../../utils/api.js';
import { TableSkeleton } from '../../components/Skeleton.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';

const SUPER_ADMIN_REPORTS = [
  { key: 'district-summary', label: 'District-wise Record Counts' },
  { key: 'constituency-summary', label: 'Constituency-wise Record Counts' },
  { key: 'booth-summary', label: 'Booth-wise Record Counts' },
  { key: 'part-summary', label: 'Part-wise Record Counts' },
  { key: 'import-history', label: 'Import History Report' },
  { key: 'data-quality', label: 'Data Quality Report' },
  { key: 'duplicate-detection', label: 'Duplicate & Conflict Detection Report' },
  { key: 'invalid-records', label: 'Invalid Records Report' },
  { key: 'synchronization', label: 'Android Synchronization Report' },
  { key: 'administrative-activity', label: 'Administrative Activity Report' },
];

export default function ReportsPage() {
  const { addToast } = useToast();
  const [selectedReport, setSelectedReport] = useState('district-summary');
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState('');

  useEffect(() => {
    setLoading(true);
    apiRequest(`/api/reports/summary?type=${selectedReport}`)
      .then(res => setReport(res))
      .catch(err => addToast(err.message || 'Failed to load report.', 'error'))
      .finally(() => setLoading(false));
  }, [selectedReport]);

  const handleExport = async (format) => {
    try {
      setExporting(format);
      const blob = await apiRequest(`/api/reports/export?type=${selectedReport}&format=${format}`, { responseType: 'blob' });
      const dateStr = new Date().toISOString().split('T')[0];
      triggerBlobDownload(blob, `${selectedReport}_${dateStr}.${format}`);
      addToast(`Exported ${selectedReport} (${format.toUpperCase()}).`, 'success');
    } catch (err) {
      addToast(err.message || 'Export failed.', 'error');
    } finally {
      setExporting('');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">Administrative Reports & Analytics</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Audited operational summaries across districts, booths, imports, data quality & synchronization (CSV, XLSX, PDF)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => handleExport('csv')}
            disabled={!!exporting}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-semibold rounded-xl shadow-sm"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{exporting === 'csv' ? 'Exporting...' : 'CSV'}</span>
          </button>
          <button
            onClick={() => handleExport('xlsx')}
            disabled={!!exporting}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl shadow-sm"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>{exporting === 'xlsx' ? 'Exporting...' : 'XLSX'}</span>
          </button>
          <button
            onClick={() => handleExport('pdf')}
            disabled={!!exporting}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold rounded-xl shadow-sm"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>{exporting === 'pdf' ? 'Generating...' : 'PDF'}</span>
          </button>
        </div>
      </div>

      {/* Report Type Selector */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-sm">
        <div className="flex flex-wrap gap-2">
          {SUPER_ADMIN_REPORTS.map(r => (
            <button
              key={r.key}
              onClick={() => setSelectedReport(r.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                selectedReport === r.key
                  ? 'bg-brand-600 text-white border-brand-600'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {/* Report Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900">{report?.title || 'Loading Report...'}</h3>
            <p className="text-xs text-slate-500">{report?.rows?.length ?? 0} rows returned from central database</p>
          </div>
        </div>

        {loading ? (
          <TableSkeleton rows={6} cols={5} />
        ) : !report?.rows?.length ? (
          <div className="p-10 text-center text-xs text-slate-500">
            No records available for this report yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-100">
                <tr>
                  {report.columns.map(col => (
                    <th key={col} className="py-3 px-4 uppercase tracking-wider text-[11px]">{col.replace(/_/g, ' ')}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {report.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/70">
                    {report.columns.map(col => (
                      <td key={col} className="py-3 px-4 font-medium whitespace-nowrap max-w-xs truncate">
                        {row[col] === null || row[col] === undefined ? '—' : String(row[col])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
