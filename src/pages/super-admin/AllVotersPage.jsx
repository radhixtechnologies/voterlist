import React, { useState, useEffect } from 'react';
import { apiRequest, triggerBlobDownload } from '../../utils/api.js';
import { StatusBadge } from '../../components/Badge.jsx';
import { formatDate } from '../../utils/formatters.js';
import { TableSkeleton } from '../../components/Skeleton.jsx';
import EmptyState from '../../components/EmptyState.jsx';
import RegisterVoterModal from '../../components/RegisterVoterModal.jsx';
import VoterCredentialsModal from '../../components/VoterCredentialsModal.jsx';
import VoterDetailsModal from '../../components/VoterDetailsModal.jsx';
import ConfirmDialog from '../../components/ConfirmDialog.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import {
  Users,
  Search,
  Download,
  UserPlus,
  Trash2,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  Eye,
  RotateCcw
} from 'lucide-react';

export default function AllVotersPage() {
  const { addToast } = useToast();
  const [voters, setVoters] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [options, setOptions] = useState({ districts: [], constituencies: [], pollingStations: [], parts: [], importJobs: [] });
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Filters
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [districtId, setDistrictId] = useState('');
  const [constituencyId, setConstituencyId] = useState('');
  const [partNumber, setPartNumber] = useState('');
  const [pollingStationId, setPollingStationId] = useState('');
  const [gender, setGender] = useState('');
  const [importJobId, setImportJobId] = useState('');
  const [surname, setSurname] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [village, setVillage] = useState('');
  const [houseNumber, setHouseNumber] = useState('');
  const [sortBy, setSortBy] = useState('created_at');
  const [sortOrder, setSortOrder] = useState('DESC');
  const [page, setPage] = useState(1);

  // Modals
  const [showRegisterModal, setShowRegisterModal] = useState(false);
  const [registeredVoter, setRegisteredVoter] = useState(null);
  const [credentials, setCredentials] = useState(null);
  const [selectedVoter, setSelectedVoter] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  useEffect(() => {
    apiRequest('/api/master-data/options')
      .then(res => setOptions(res || { districts: [], constituencies: [], pollingStations: [], parts: [], importJobs: [] }))
      .catch(console.error);
  }, []);

  const buildFilterQuery = () => {
    const params = new URLSearchParams();
    if (search) params.append('search', search);
    if (status) params.append('status', status);
    if (districtId) params.append('districtId', districtId);
    if (constituencyId) params.append('constituencyId', constituencyId);
    if (partNumber) params.append('partNumber', partNumber);
    if (pollingStationId) params.append('pollingStationId', pollingStationId);
    if (gender) params.append('gender', gender);
    if (importJobId) params.append('importJobId', importJobId);
    if (surname) params.append('surname', surname);
    if (serialNumber) params.append('serialNumber', serialNumber);
    if (village) params.append('village', village);
    if (houseNumber) params.append('houseNumber', houseNumber);
    params.append('sortBy', sortBy);
    params.append('sortOrder', sortOrder);
    return params;
  };

  const fetchVoters = async () => {
    try {
      setLoading(true);
      const params = buildFilterQuery();
      params.append('page', page);
      params.append('limit', 15);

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
  }, [search, status, districtId, constituencyId, partNumber, pollingStationId, gender, importJobId, surname, serialNumber, village, houseNumber, sortBy, sortOrder, page]);

  const resetFilters = () => {
    setSearch('');
    setStatus('');
    setDistrictId('');
    setConstituencyId('');
    setPartNumber('');
    setPollingStationId('');
    setGender('');
    setImportJobId('');
    setSurname('');
    setSerialNumber('');
    setVillage('');
    setHouseNumber('');
    setPage(1);
  };

  const handleExportCSV = async () => {
    try {
      const params = buildFilterQuery();
      const blob = await apiRequest(`/api/voters/export/csv?${params.toString()}`, { responseType: 'blob' });
      triggerBlobDownload(blob, `Voter_Registry_${new Date().toISOString().split('T')[0]}.csv`);
      addToast('Filtered voter registry exported to CSV.', 'success');
    } catch (err) {
      addToast(err.message || 'Export failed.', 'error');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      setDeleteLoading(true);
      await apiRequest(`/api/voters/${deleteTarget.id}`, { method: 'DELETE' });
      addToast(`Voter record for ${deleteTarget.full_name} deleted.`, 'success');
      setDeleteTarget(null);
      fetchVoters();
    } catch (err) {
      addToast(err.message || 'Failed to delete voter.', 'error');
    } finally {
      setDeleteLoading(false);
    }
  };

  const filteredConstituencies = districtId
    ? options.constituencies.filter(c => String(c.district_id) === String(districtId))
    : options.constituencies;

  const filteredStations = districtId
    ? options.pollingStations.filter(s => String(s.district_id) === String(districtId))
    : options.pollingStations;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">Central Voter Directory</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {pagination.total.toLocaleString()} authorized voter records • Server-side indexed search & dynamic jurisdiction filters
          </p>
        </div>

        <div className="flex items-center gap-2.5 self-start sm:self-auto">
          <button
            onClick={handleExportCSV}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-xl border border-slate-300 transition-colors shadow-sm"
          >
            <Download className="w-4 h-4 text-slate-500" />
            <span>Export CSV</span>
          </button>
          <button
            onClick={() => setShowRegisterModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold rounded-xl transition-colors shadow-sm"
          >
            <UserPlus className="w-4 h-4" />
            <span>Register Voter</span>
          </button>
        </div>
      </div>

      {/* Primary Search & Dynamic Filters */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-sm space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
          <div className="sm:col-span-4 relative">
            <input
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search name, EPIC, surname, mobile, part, village..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-brand-500 font-medium"
            />
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          </div>

          <div className="sm:col-span-2">
            <select
              value={districtId}
              onChange={(e) => { setDistrictId(e.target.value); setConstituencyId(''); setPollingStationId(''); setPage(1); }}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 font-medium text-slate-700"
            >
              <option value="">All Districts</option>
              {options.districts.map(d => (
                <option key={d.id} value={d.id}>{d.name} ({d.voter_count})</option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <select
              value={constituencyId}
              onChange={(e) => { setConstituencyId(e.target.value); setPage(1); }}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 font-medium text-slate-700"
            >
              <option value="">All Constituencies</option>
              {filteredConstituencies.map(c => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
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
          </div>

          <div className="sm:col-span-2 flex gap-2">
            <button
              type="button"
              onClick={() => setShowAdvanced(!showAdvanced)}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border ${
                showAdvanced ? 'bg-brand-50 border-brand-300 text-brand-700' : 'bg-slate-50 border-slate-300 text-slate-700'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Filters</span>
            </button>
            <button
              type="button"
              onClick={resetFilters}
              className="p-2 rounded-lg border border-slate-300 text-slate-500 hover:bg-slate-50"
              title="Reset Filters"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {showAdvanced && (
          <div className="pt-3 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 text-xs">
            <input
              type="text"
              value={surname}
              onChange={(e) => { setSurname(e.target.value); setPage(1); }}
              placeholder="Surname..."
              className="px-3 py-2 rounded-lg border border-slate-300"
            />
            <input
              type="number"
              value={partNumber}
              onChange={(e) => { setPartNumber(e.target.value); setPage(1); }}
              placeholder="Part No..."
              className="px-3 py-2 rounded-lg border border-slate-300"
            />
            <input
              type="number"
              value={serialNumber}
              onChange={(e) => { setSerialNumber(e.target.value); setPage(1); }}
              placeholder="Serial No..."
              className="px-3 py-2 rounded-lg border border-slate-300"
            />
            <input
              type="text"
              value={village}
              onChange={(e) => { setVillage(e.target.value); setPage(1); }}
              placeholder="Village / Town..."
              className="px-3 py-2 rounded-lg border border-slate-300"
            />
            <input
              type="text"
              value={houseNumber}
              onChange={(e) => { setHouseNumber(e.target.value); setPage(1); }}
              placeholder="House No..."
              className="px-3 py-2 rounded-lg border border-slate-300"
            />
            <select
              value={pollingStationId}
              onChange={(e) => { setPollingStationId(e.target.value); setPage(1); }}
              className="px-3 py-2 rounded-lg border border-slate-300 text-slate-700"
            >
              <option value="">All Polling Stations</option>
              {filteredStations.map(s => (
                <option key={s.id} value={s.id}>{s.part_number ? `P${s.part_number}: ` : ''}{s.name}</option>
              ))}
            </select>
            <select
              value={gender}
              onChange={(e) => { setGender(e.target.value); setPage(1); }}
              className="px-3 py-2 rounded-lg border border-slate-300 text-slate-700"
            >
              <option value="">Gender Verification (All)</option>
              <option value="MALE">Male</option>
              <option value="FEMALE">Female</option>
              <option value="OTHER">Other</option>
            </select>
            <select
              value={importJobId}
              onChange={(e) => { setImportJobId(e.target.value); setPage(1); }}
              className="px-3 py-2 rounded-lg border border-slate-300 text-slate-700"
            >
              <option value="">All Import Batches</option>
              {options.importJobs.map(j => (
                <option key={j.id} value={j.id}>#{j.id} {j.original_filename}</option>
              ))}
            </select>
            <select
              value={`${sortBy}:${sortOrder}`}
              onChange={(e) => {
                const [col, ord] = e.target.value.split(':');
                setSortBy(col);
                setSortOrder(ord);
                setPage(1);
              }}
              className="px-3 py-2 rounded-lg border border-slate-300 text-slate-700 sm:col-span-2"
            >
              <option value="created_at:DESC">Sort: Newest First</option>
              <option value="part_number:ASC">Sort: Part No (Asc)</option>
              <option value="serial_number:ASC">Sort: Serial No (Asc)</option>
              <option value="full_name:ASC">Sort: Name (A-Z)</option>
              <option value="updated_at:DESC">Sort: Recently Updated</option>
            </select>
          </div>
        )}
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        {loading ? (
          <TableSkeleton rows={6} cols={7} />
        ) : voters.length === 0 ? (
          <EmptyState
            icon={Users}
            title="No voter records found"
            description="No voters match the selected filters or search query."
            actionText="Reset Filters"
            onAction={resetFilters}
          />
        ) : (
          <div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-100">
                  <tr>
                    <th className="py-3.5 px-4">Voter Name & EPIC</th>
                    <th className="py-3.5 px-3">Part / Serial</th>
                    <th className="py-3.5 px-3">District / Booth / Village</th>
                    <th className="py-3.5 px-3">Contact</th>
                    <th className="py-3.5 px-3">Source</th>
                    <th className="py-3.5 px-3">Status</th>
                    <th className="py-3.5 px-3">Updated</th>
                    <th className="py-3.5 px-4 text-right">Actions</th>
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
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full bg-brand-50 text-brand-700 font-bold flex items-center justify-center text-xs border border-brand-200 shrink-0">
                            {voter.full_name.charAt(0)}
                          </div>
                          <div>
                            <p className="font-bold text-slate-900">{voter.full_name}</p>
                            <p className="text-[11px] text-slate-400 font-mono">
                              {voter.epic_number || 'NO-EPIC'} {voter.relative_full_name ? `• ${voter.relative_full_name}` : ''}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-3 font-mono text-slate-800">
                        <span className="font-bold">P:{voter.part_number ?? '—'}</span>
                        <span className="block text-[11px] text-slate-400">Sl:{voter.serial_number ?? '—'}</span>
                      </td>
                      <td className="py-3.5 px-3">
                        <p className="font-semibold text-slate-800">{voter.district || '—'} {voter.village ? `• ${voter.village}` : ''}</p>
                        <p className="text-[11px] text-slate-400 truncate max-w-[200px]">{voter.polling_station_name || voter.ward || '—'}</p>
                      </td>
                      <td className="py-3.5 px-3 font-mono text-slate-700">
                        {voter.mobile || <span className="text-slate-400">—</span>}
                      </td>
                      <td className="py-3.5 px-3">
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-mono text-[10px] font-semibold">
                          {voter.source_type || 'PORTAL'}
                        </span>
                      </td>
                      <td className="py-3.5 px-3">
                        <StatusBadge status={voter.status} />
                      </td>
                      <td className="py-3.5 px-3 text-slate-400 font-mono">
                        {formatDate(voter.updated_at || voter.created_at)}
                      </td>
                      <td className="py-3.5 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => setSelectedVoter(voter)}
                            className="p-1.5 text-slate-500 hover:text-brand-600 hover:bg-slate-100 rounded-lg transition-colors"
                            title="View & Edit Details"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => setDeleteTarget(voter)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                            title="Delete Record"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="p-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
              <span>
                Page {pagination.page} of {pagination.totalPages} ({pagination.total.toLocaleString()} records)
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                  disabled={pagination.page <= 1}
                  className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40 transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setPage(p => Math.min(pagination.totalPages, p + 1))}
                  disabled={pagination.page >= pagination.totalPages}
                  className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40 transition-colors"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      <RegisterVoterModal
        isOpen={showRegisterModal}
        onClose={() => setShowRegisterModal(false)}
        onSuccess={(newVoter, newCreds) => {
          setShowRegisterModal(false);
          setRegisteredVoter(newVoter);
          setCredentials(newCreds);
          fetchVoters();
        }}
      />

      <VoterCredentialsModal
        isOpen={!!registeredVoter && !!credentials}
        onClose={() => { setRegisteredVoter(null); setCredentials(null); }}
        voter={registeredVoter}
        credentials={credentials}
      />

      <VoterDetailsModal
        isOpen={!!selectedVoter}
        onClose={() => setSelectedVoter(null)}
        voter={selectedVoter}
        onUpdated={() => { fetchVoters(); setSelectedVoter(null); }}
      />

      <ConfirmDialog
        isOpen={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        isLoading={deleteLoading}
        isDanger={true}
        title="Permanently Delete Voter Record"
        message={`Are you sure you want to delete the record for ${deleteTarget?.full_name} (${deleteTarget?.epic_number || deleteTarget?.id})? This action is audited and irreversible.`}
        confirmText="Delete Record"
      />
    </div>
  );
}
