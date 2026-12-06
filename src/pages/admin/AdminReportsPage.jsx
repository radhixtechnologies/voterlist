import React, { useState, useEffect } from 'react';
import { apiRequest, triggerBlobDownload } from '../../utils/api.js';
import { TableSkeleton } from '../../components/Skeleton.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { Download, Users, Vote, CheckCircle2, FileSpreadsheet, FileText } from 'lucide-react';

const ADMIN_REPORTS = [
  { key: 'district-summary', label: 'District-wise Counts' },
  { key: 'constituency-summary', label: 'Constituency-wise Counts' },
  { key: 'booth-summary', label: 'Booth-wise Counts' },
  { key: 'part-summary', label: 'Part-wise Counts' },
  { key: 'data-quality', label: 'Data Quality Report' },
];

export default function AdminReportsPage() {
  const { addToast } = useToast();
  const [data, setData] = useState(null);
  const [selectedReport, setSelectedReport] = useState('district-summary');
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState('');

  useEffect(() => {
    Promise.all([
      apiRequest('/api/stats/dashboard'),
      apiRequest(`/api/reports/summary?type=${selectedReport}`),
    ])
      .then(([dash, rep]) => {
        setData(dash);
        setReport(rep);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [selectedReport]);

  const handleExport = async (format) => {
    try {
      setExporting(format);
      const blob = await apiRequest(`/api/reports/export?type=${selectedReport}&format=${format}`, { responseType: 'blob' });
      triggerBlobDownload(blob, `Regional_${selectedReport}_${new Date().toISOString().split('T')[0]}.${format}`);
      addToast(`Regional report exported (${format.toUpperCase()}).`, 'success');
    } catch (err) {
      addToast(err.message || 'Download failed.', 'error');
    } finally {
      setExporting('');
    }
  };

  if (loading) {
    return <TableSkeleton rows={4} cols={4} />;
  }

  const { stats, managedAssociates = [] } = data || {};

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">Regional Electoral Reports</h2>
          <p className="text-xs text-slate-500 mt-0.5">Scoped operational metrics and audited exports for your assigned team & jurisdiction</p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button onClick={() => handleExport('csv')} disabled={!!exporting} className="inline-flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-semibold rounded-xl shadow-sm">
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>
          <button onClick={() => handleExport('xlsx')} disabled={!!exporting} className="inline-flex items-center gap-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl shadow-sm">
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>XLSX</span>
          </button>
          <button onClick={() => handleExport('pdf')} disabled={!!exporting} className="inline-flex items-center gap-1.5 px-3 py-2 bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold rounded-xl shadow-sm">
            <FileText className="w-3.5 h-3.5" />
            <span>PDF</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold text-slate-400">Total Scoped Records</span>
            <p className="text-2xl font-bold text-slate-900 mt-1">{stats?.totalVoters ?? 0}</p>
            <span className="text-[11px] text-emerald-600 font-semibold">{stats?.activeVoters ?? 0} active voters</span>
          </div>
          <div className="p-3 bg-brand-50 text-brand-600 rounded-xl"><Vote className="w-6 h-6" /></div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold text-slate-400">Supervised Associate Members</span>
            <p className="text-2xl font-bold text-slate-900 mt-1">{stats?.totalAssociates ?? 0}</p>
            <span className="text-[11px] text-brand-600 font-semibold">{stats?.activeAssociates ?? 0} active in field</span>
          </div>
          <div className="p-3 bg-indigo-50 text-indigo-600 rounded-xl"><Users className="w-6 h-6" /></div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold text-slate-400">This Month's Registrations</span>
            <p className="text-2xl font-bold text-slate-900 mt-1">{stats?.thisMonthRegistrations ?? 0}</p>
            <span className="text-[11px] text-amber-600 font-semibold">{stats?.todayRegistrations ?? 0} added today</span>
          </div>
          <div className="p-3 bg-amber-50 text-amber-600 rounded-xl"><CheckCircle2 className="w-6 h-6" /></div>
        </div>
      </div>

      {/* Report Tabs + Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-slate-900">{report?.title}</h3>
          <div className="flex flex-wrap gap-1.5">
            {ADMIN_REPORTS.map(r => (
              <button
                key={r.key}
                onClick={() => setSelectedReport(r.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                  selectedReport === r.key ? 'bg-brand-600 text-white border-brand-600' : 'bg-slate-50 text-slate-700 border-slate-200'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          {!report?.rows?.length ? (
            <div className="p-8 text-center text-xs text-slate-500">No data available for this regional report.</div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-100">
                <tr>
                  {report.columns.map(c => <th key={c} className="py-3 px-4 uppercase text-[11px]">{c.replace(/_/g, ' ')}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {report.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/70">
                    {report.columns.map(c => (
                      <td key={c} className="py-3 px-4 font-medium">{row[c] === null || row[c] === undefined ? '—' : String(row[c])}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Associate Productivity */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-100">
          <h3 className="text-sm font-bold text-slate-900">Associate Member Enrolment Breakdown</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-100">
              <tr>
                <th className="py-3 px-4">Associate Member</th>
                <th className="py-3 px-3">Login ID</th>
                <th className="py-3 px-3">Contact Email</th>
                <th className="py-3 px-3">Total Voters Added</th>
                <th className="py-3 px-4 text-right">Team Share</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {managedAssociates.map((assoc) => {
                const total = stats?.totalVoters || 1;
                const percentage = Math.round(((assoc.voter_count || 0) / total) * 100);
                return (
                  <tr key={assoc.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-bold text-slate-900">{assoc.name}</td>
                    <td className="py-3 px-3 font-mono text-slate-500">{assoc.login_id}</td>
                    <td className="py-3 px-3 text-slate-600">{assoc.email}</td>
                    <td className="py-3 px-3 font-bold text-brand-700">{assoc.voter_count} voters</td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        <span className="font-semibold text-slate-700">{percentage}%</span>
                        <div className="w-16 bg-slate-200 rounded-full h-1.5 overflow-hidden">
                          <div className="bg-brand-600 h-1.5 rounded-full" style={{ width: `${percentage}%` }}></div>
                        </div>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
