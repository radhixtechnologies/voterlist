import React, { useState, useEffect } from 'react';
import { apiRequest, triggerBlobDownload } from '../../utils/api.js';
import { StatusBadge } from '../../components/Badge.jsx';
import { formatDate } from '../../utils/formatters.js';
import { TableSkeleton } from '../../components/Skeleton.jsx';
import EmptyState from '../../components/EmptyState.jsx';
import VoterDetailsModal from '../../components/VoterDetailsModal.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { Users, Search, Download, ChevronLeft, ChevronRight, Eye, RotateCcw } from 'lucide-react';

export default function AdminVotersPage() {
  const { addToast } = useToast();
  const [voters, setVoters] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [options, setOptions] = useState({ districts: [], constituencies: [], pollingStations: [] });

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [districtId, setDistrictId] = useState('');
  const [partNumber, setPartNumber] = useState('');
  const [page, setPage] = useState(1);
  const [selectedVoter, setSelectedVoter] = useState(null);

  useEffect(() => {
    apiRequest('/api/master-data/options')
      .then(res => setOptions(res || { districts: [], constituencies: [], pollingStations: [] }))
      .catch(console.error);
  }, []);

  const fetchVoters = async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (search) params.append('search', search);
      if (status) params.append('status', status);
      if (districtId) params.append('districtId', districtId);
      if (partNumber) params.append('partNumber', partNumber);
      params.append('page', page);
      params.append('limit', 12);

      const res = await apiRequest(`/api/voters?${params.toString()}`);
      setVoters(res.voters || []);
      setPagination(res.pagination || { page: 1, totalPages: 1, total: 0 });
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchVoters();
  }, [search, status, districtId, partNumber, page]);

  const handleExportCSV = async () => {
    try {
      const params = new URLSearchParams();
      if (search) params.append('search', search);
      if (status) params.append('status', status);
      if (districtId) params.append('districtId', districtId);
      if (partNumber) params.append('partNumber', partNumber);
      const blob = await apiRequest(`/api/voters/export/csv?${params.toString()}`, { responseType: 'blob' });
      triggerBlobDownload(blob, `Voters_Regional_${new Date().toISOString().split('T')[0]}.csv`);
      addToast('Regional voter records exported.', 'success');
    } catch (err) {
      addToast(err.message || 'Export failed.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">Regional Voter Records</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {pagination.total.toLocaleString()} authorized records within your administrative scope
          </p>
        </div>

        <button
          onClick={handleExportCSV}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-xl border border-slate-300 transition-colors shadow-sm self-start sm:self-auto"
        >
          <Download className="w-4 h-4 text-slate-500" />
          <span>Export Scoped CSV</span>
        </button>
      </div>

      <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-sm grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
        <div className="sm:col-span-5 relative">
          <input
            type="text"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="Search by name, EPIC, surname, mobile, village..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-300 font-medium"
          />
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
        </div>

        <div className="sm:col-span-3">
          <select
            value={districtId}
            onChange={(e) => { setDistrictId(e.target.value); setPage(1); }}
            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 font-medium text-slate-700"
          >
            <option value="">All Districts</option>
            {options.districts.map(d => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-2">
          <input
            type="number"
            value={partNumber}
            onChange={(e) => { setPartNumber(e.target.value); setPage(1); }}
            placeholder="Part No..."
            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 font-medium"
          />
        </div>

        <div className="sm:col-span-2 flex gap-2">
          <select
            value={status}
            onChange={(e) => { setStatus(e.target.value); setPage(1); }}
            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 font-medium text-slate-700"
          >
            <option value="">All Statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
            <option value="FLAGGED">Flagged</option>
            <option value="DECEASED">Deceased</option>
          </select>
          <button
            type="button"
            onClick={() => { setSearch(''); setStatus(''); setDistrictId(''); setPartNumber(''); setPage(1); }}
            className="p-2 rounded-lg border border-slate-300 text-slate-500 hover:bg-slate-50"
            title="Reset"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        {loading ? (
          <TableSkeleton rows={5} cols={6} />
        ) : voters.length === 0 ? (
          <EmptyState icon={Users} title="No voter records found" description="No voters within your scope match the active filters." />
        ) : (
          <div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-100">
                  <tr>
                    <th className="py-3.5 px-4">Voter Name & EPIC</th>
                    <th className="py-3.5 px-3">Part / Serial</th>
                    <th className="py-3.5 px-3">District / Booth</th>
                    <th className="py-3.5 px-3">Contact</th>
                    <th className="py-3.5 px-3">Status</th>
                    <th className="py-3.5 px-3">Updated</th>
                    <th className="py-3.5 px-4 text-right">View</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {voters.map((voter) => (
                    <tr
                      key={voter.id}
                      className="hover:bg-slate-50/70 transition-colors cursor-pointer"
                      onClick={() => setSelectedVoter(voter)}
                    >
                      <td className="py-3.5 px-4">
                        <p className="font-bold text-slate-900">{voter.full_name}</p>
                        <p className="text-[11px] text-slate-400 font-mono">{voter.epic_number || 'NO-EPIC'}</p>
                      </td>
                      <td className="py-3.5 px-3 font-mono">
                        P:{voter.part_number ?? '—'} • Sl:{voter.serial_number ?? '—'}
                      </td>
                      <td className="py-3.5 px-3">
                        <p className="font-semibold text-slate-800">{voter.district || '—'}</p>
                        <p className="text-[11px] text-slate-400 truncate max-w-[180px]">{voter.polling_station_name || voter.ward || '—'}</p>
                      </td>
                      <td className="py-3.5 px-3 font-mono text-slate-800">{voter.mobile || '—'}</td>
                      <td className="py-3.5 px-3"><StatusBadge status={voter.status} /></td>
                      <td className="py-3.5 px-3 text-slate-400 font-mono">{formatDate(voter.updated_at || voter.created_at)}</td>
                      <td className="py-3.5 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                        <button
                          onClick={() => setSelectedVoter(voter)}
                          className="p-1.5 text-slate-500 hover:text-brand-600 hover:bg-slate-100 rounded-lg"
                          title="View Details"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="p-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
              <span>Page {pagination.page} of {pagination.totalPages} ({pagination.total} voters)</span>
              <div className="flex items-center gap-1.5">
                <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={pagination.page <= 1} className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40">
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button onClick={() => setPage(p => Math.min(pagination.totalPages, p + 1))} disabled={pagination.page >= pagination.totalPages} className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40">
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      <VoterDetailsModal
        isOpen={!!selectedVoter}
        onClose={() => setSelectedVoter(null)}
        voter={selectedVoter}
        onUpdated={() => { fetchVoters(); setSelectedVoter(null); }}
      />
    </div>
  );
}
