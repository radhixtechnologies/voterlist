import React, { useState, useEffect } from 'react';
import { apiRequest } from '../../utils/api.js';
import StatCard from '../../components/StatCard.jsx';
import { StatusBadge, RoleBadge } from '../../components/Badge.jsx';
import { formatDate, formatDateTime } from '../../utils/formatters.js';
import { TableSkeleton, CardSkeleton } from '../../components/Skeleton.jsx';
import CreateAdminModal from '../../components/CreateAdminModal.jsx';
import CreateAssociateModal from '../../components/CreateAssociateModal.jsx';
import RegisterVoterModal from '../../components/RegisterVoterModal.jsx';
import VoterCredentialsModal from '../../components/VoterCredentialsModal.jsx';
import VoterDetailsModal from '../../components/VoterDetailsModal.jsx';
import {
  Users,
  ShieldAlert,
  UserCheck,
  UserPlus,
  ArrowRight,
  MapPin,
  Building2,
  Hash,
  UploadCloud,
  CheckCircle2,
  AlertTriangle,
  Database,
  Activity,
  RefreshCw,
  Clock
} from 'lucide-react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  BarChart,
  Bar,
  Cell,
  Legend
} from 'recharts';

export default function SuperAdminDashboard({ onNavigate }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const [showAdminModal, setShowAdminModal] = useState(false);
  const [showAssociateModal, setShowAssociateModal] = useState(false);
  const [showRegisterVoterModal, setShowRegisterVoterModal] = useState(false);

  const [registeredVoter, setRegisteredVoter] = useState(null);
  const [generatedCredentials, setGeneratedCredentials] = useState(null);
  const [selectedVoter, setSelectedVoter] = useState(null);

  const fetchDashboardData = async () => {
    try {
      setLoading(true);
      const res = await apiRequest('/api/stats/dashboard');
      setData(res);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboardData();
  }, []);

  const handleVoterRegisteredSuccess = (voter, credentials) => {
    setShowRegisterVoterModal(false);
    setRegisteredVoter(voter);
    setGeneratedCredentials(credentials);
    fetchDashboardData();
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => <CardSkeleton key={i} />)}
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-6">
          <TableSkeleton rows={4} cols={5} />
        </div>
      </div>
    );
  }

  const {
    stats = {},
    systemHealth = {},
    trendData = [],
    districtDistribution = [],
    boothDistribution = [],
    monthlyImportHistory = [],
    qualityErrorsBreakdown = [],
    recentVoters = [],
    recentActivity = [],
  } = data || {};

  const dbConnected = Boolean(systemHealth?.database?.connected);

  return (
    <div className="space-y-6">
      {/* Quick Actions Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 to-slate-800 text-white rounded-2xl p-6 shadow-premium flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-brand-400">Centralized Governance Hub</span>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white mt-0.5">Super Admin Control Dashboard</h2>
          <p className="text-xs text-slate-300 mt-1">
            Central Version <strong className="font-mono text-brand-300">v{stats.currentDataVersion ?? 1}</strong> •
            Database: <strong className={dbConnected ? 'text-emerald-400' : 'text-rose-400'}>{systemHealth?.database?.type || 'Unknown'}</strong>
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => onNavigate('import')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-xl transition-colors shadow-sm"
          >
            <UploadCloud className="w-4 h-4" />
            <span>Import Voter Data</span>
          </button>
          <button
            onClick={() => onNavigate('master-data')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-700 hover:bg-slate-600 text-white text-xs font-semibold rounded-xl transition-colors"
          >
            <MapPin className="w-4 h-4 text-amber-400" />
            <span>Districts & Booths</span>
          </button>
          <button
            onClick={() => setShowRegisterVoterModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold rounded-xl transition-colors shadow-sm"
          >
            <UserPlus className="w-4 h-4" />
            <span>Add Voter</span>
          </button>
          <button
            onClick={() => setShowAssociateModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-700 hover:bg-slate-600 text-white text-xs font-semibold rounded-xl transition-colors"
          >
            <UserCheck className="w-4 h-4 text-teal-400" />
            <span>Add Associate</span>
          </button>
          <button
            onClick={() => setShowAdminModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-700 hover:bg-slate-600 text-white text-xs font-semibold rounded-xl transition-colors"
          >
            <ShieldAlert className="w-4 h-4 text-purple-400" />
            <span>Add Admin</span>
          </button>
        </div>
      </div>

      {/* Primary KPI Cards (All real DB stats) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
        <StatCard
          title="Authorized Records"
          value={(stats.totalVoters ?? 0).toLocaleString()}
          icon={Users}
          color="blue"
          subtitle={`${stats.activeVoters ?? 0} active records`}
        />
        <StatCard
          title="Total Districts"
          value={stats.totalDistricts ?? 0}
          icon={MapPin}
          color="indigo"
          subtitle={`${stats.totalConstituencies ?? 0} constituencies`}
        />
        <StatCard
          title="Polling Stations"
          value={stats.totalPollingStations ?? 0}
          icon={Building2}
          color="purple"
          subtitle="Master booth directory"
        />
        <StatCard
          title="Part Numbers"
          value={stats.totalPartNumbers ?? 0}
          icon={Hash}
          color="amber"
          subtitle="Configured roll parts"
        />
        <StatCard
          title="Imported Records"
          value={(stats.importedRecords ?? 0).toLocaleString()}
          icon={UploadCloud}
          color="emerald"
          subtitle="Via bulk roll imports"
        />
        <StatCard
          title="Failed Import Rows"
          value={stats.failedImportRecords ?? 0}
          icon={AlertTriangle}
          color="rose"
          subtitle="Logged validation errors"
        />
      </div>

      {/* System Health, Latest Import & Sync Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-sm space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-slate-500">Database Status</span>
            <Database className={`w-4 h-4 ${dbConnected ? 'text-emerald-600' : 'text-rose-600'}`} />
          </div>
          <p className={`text-sm font-bold ${dbConnected ? 'text-emerald-700' : 'text-rose-700'}`}>
            {dbConnected ? 'Connected & Healthy' : 'Disconnected'}
          </p>
          <p className="text-[11px] text-slate-400">
            {systemHealth?.database?.type} • Latency {systemHealth?.database?.latencyMs ?? 0} ms
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-sm space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-slate-500">API Health Status</span>
            <Activity className="w-4 h-4 text-brand-600" />
          </div>
          <p className="text-sm font-bold text-emerald-700 uppercase">{systemHealth?.apiStatus || 'online'}</p>
          <p className="text-[11px] text-slate-400">
            Staff: {stats.totalAdmins ?? 0} Admins • {stats.totalAssociates ?? 0} Associates
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-sm space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-slate-500">Latest Successful Import</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          {systemHealth?.latestImport ? (
            <>
              <p className="text-sm font-bold text-slate-900 truncate">{systemHealth.latestImport.original_filename}</p>
              <p className="text-[11px] text-slate-400">
                +{systemHealth.latestImport.inserted_rows} inserted • {formatDateTime(systemHealth.latestImport.completed_at || systemHealth.latestImport.created_at)}
              </p>
            </>
          ) : (
            <>
              <p className="text-sm font-bold text-slate-500">No imports completed</p>
              <p className="text-[11px] text-slate-400">Use Voter Data Import to load datasets</p>
            </>
          )}
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-sm space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-slate-500">Android Synchronization</span>
            <RefreshCw className="w-4 h-4 text-indigo-600" />
          </div>
          {systemHealth?.lastSync ? (
            <>
              <p className="text-sm font-bold text-slate-900">
                Last Sync: {formatDateTime(systemHealth.lastSync.completed_at || systemHealth.lastSync.created_at)}
              </p>
              <p className="text-[11px] text-slate-400">
                Pending/Retry Jobs: <strong>{stats.pendingSyncJobs ?? 0}</strong> • Conflicts: <strong>{stats.pendingConflicts ?? 0}</strong>
              </p>
            </>
          ) : (
            <>
              <p className="text-sm font-bold text-slate-500">Awaiting first mobile sync</p>
              <p className="text-[11px] text-slate-400">
                Pending Jobs: {stats.pendingSyncJobs ?? 0} • Conflicts: {stats.pendingConflicts ?? 0}
              </p>
            </>
          )}
        </div>
      </div>

      {/* Charts Row 1: District-wise & Booth-wise Record Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">District-wise Record Distribution</h3>
              <p className="text-xs text-slate-500">Authorized voter records grouped by district</p>
            </div>
            <MapPin className="w-4 h-4 text-slate-400" />
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={districtDistribution}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                <XAxis dataKey="district" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderRadius: '8px', color: '#fff', fontSize: '12px' }} />
                <Bar dataKey="count" name="Records" fill="#2563eb" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Booth-wise Record Distribution</h3>
              <p className="text-xs text-slate-500">Top polling stations / divisions by record volume</p>
            </div>
            <Building2 className="w-4 h-4 text-slate-400" />
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={boothDistribution} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis dataKey="booth" type="category" width={140} tick={{ fontSize: 10, fill: '#475569' }} />
                <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderRadius: '8px', color: '#fff', fontSize: '12px' }} />
                <Bar dataKey="count" name="Records" fill="#3b82f6" radius={[0, 4, 4, 0]}>
                  {boothDistribution.map((_, index) => (
                    <Cell key={`booth-${index}`} fill={['#1e40af', '#2563eb', '#3b82f6', '#0d9488', '#6366f1'][index % 5]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Charts Row 2: Monthly Import History & Data Quality / Validation Errors */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Monthly Import History</h3>
              <p className="text-xs text-slate-500">Inserted, updated & invalid records across import months</p>
            </div>
            <Clock className="w-4 h-4 text-slate-400" />
          </div>
          <div className="h-64 w-full">
            {monthlyImportHistory.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                No bulk import history recorded yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlyImportHistory}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderRadius: '8px', color: '#fff', fontSize: '12px' }} />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar dataKey="inserted_rows" name="Inserted" fill="#10b981" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="updated_rows" name="Updated" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="invalid_rows" name="Invalid" fill="#ef4444" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Data Quality & Validation Errors</h3>
                <p className="text-xs text-slate-500">Completeness & import exception breakdown</p>
              </div>
              <AlertTriangle className="w-4 h-4 text-amber-500" />
            </div>

            <div className="grid grid-cols-2 gap-3 mb-4 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-slate-400 block">Missing Mobile</span>
                <span className="text-lg font-bold text-slate-900">{(stats.missingMobileCount ?? 0).toLocaleString()}</span>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-slate-400 block">Missing EPIC</span>
                <span className="text-lg font-bold text-slate-900">{(stats.missingEpicCount ?? 0).toLocaleString()}</span>
              </div>
            </div>
          </div>

          <div className="h-44 w-full">
            {qualityErrorsBreakdown.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-emerald-600 font-medium bg-emerald-50/50 rounded-xl border border-emerald-100">
                Zero validation errors logged across imports.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={qualityErrorsBreakdown}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                  <XAxis dataKey="error_type" tick={{ fontSize: 10, fill: '#64748b' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#64748b' }} />
                  <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderRadius: '8px', color: '#fff', fontSize: '12px' }} />
                  <Bar dataKey="count" name="Errors" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* Registration Trajectory */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900">14-Day Enrolment & Import Activity</h3>
            <p className="text-xs text-slate-500">Daily records added to central registry</p>
          </div>
          <span className="text-xs font-semibold text-brand-600 bg-brand-50 px-2.5 py-1 rounded-lg border border-brand-100">
            Live Query
          </span>
        </div>
        <div className="h-52 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={trendData}>
              <defs>
                <linearGradient id="colorCount" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#2563eb" stopOpacity={0.3}/>
                  <stop offset="95%" stopColor="#2563eb" stopOpacity={0}/>
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
              <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
              <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderRadius: '8px', color: '#fff', fontSize: '12px' }} />
              <Area type="monotone" dataKey="count" stroke="#2563eb" strokeWidth={2.5} fillOpacity={1} fill="url(#colorCount)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Recent Voters & Recent Audit Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Recent Voter Records</h3>
              <p className="text-xs text-slate-500">Latest records enrolled or imported into central DB</p>
            </div>
            <button
              onClick={() => onNavigate('voters')}
              className="text-xs font-semibold text-brand-600 hover:text-brand-700 flex items-center gap-1"
            >
              <span>View Directory</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/70 text-slate-500 font-semibold border-b border-slate-100">
                <tr>
                  <th className="py-3 px-4">Voter Name & EPIC</th>
                  <th className="py-3 px-3">District / Booth</th>
                  <th className="py-3 px-3">Source</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3 text-right">Added</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {recentVoters.map((v) => (
                  <tr
                    key={v.id}
                    onClick={() => setSelectedVoter(v)}
                    className="hover:bg-slate-50/80 transition-colors cursor-pointer"
                  >
                    <td className="py-3 px-4">
                      <p className="font-bold text-slate-900">{v.full_name}</p>
                      <p className="text-[11px] text-slate-400 font-mono">{v.epic_number || v.voter_login_id}</p>
                    </td>
                    <td className="py-3 px-3">
                      <p className="font-medium text-slate-800">{v.district || '—'}</p>
                      <p className="text-[11px] text-slate-400 truncate max-w-[160px]">{v.polling_station_name || v.ward || '—'}</p>
                    </td>
                    <td className="py-3 px-3 font-mono text-[11px] text-slate-600">
                      {v.source_type || 'PORTAL'}
                    </td>
                    <td className="py-3 px-3">
                      <StatusBadge status={v.status} />
                    </td>
                    <td className="py-3 px-3 text-right text-slate-400 font-mono">
                      {formatDate(v.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden flex flex-col">
          <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Recent Audit Activity</h3>
              <p className="text-xs text-slate-500">Security, import & synchronization trace</p>
            </div>
            <button
              onClick={() => onNavigate('audit')}
              className="text-xs font-semibold text-brand-600 hover:text-brand-700 flex items-center gap-1"
            >
              <span>Audit Logs</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="p-4 flex-1 overflow-y-auto space-y-3">
            {recentActivity.map((log) => (
              <div key={log.id} className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900">{log.action}</span>
                  <span className="text-[10px] text-slate-400 font-mono">{formatDateTime(log.created_at)}</span>
                </div>
                <div className="flex items-center gap-2">
                  <RoleBadge role={log.user_role} />
                  <span className="text-slate-600 truncate">{log.user_name}</span>
                </div>
                {log.details && (
                  <p className="text-[11px] text-slate-500 font-mono truncate">{log.details}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Modals */}
      <CreateAdminModal isOpen={showAdminModal} onClose={() => setShowAdminModal(false)} onSuccess={() => fetchDashboardData()} />
      <CreateAssociateModal isOpen={showAssociateModal} onClose={() => setShowAssociateModal(false)} onSuccess={() => fetchDashboardData()} />
      <RegisterVoterModal isOpen={showRegisterVoterModal} onClose={() => setShowRegisterVoterModal(false)} onSuccess={handleVoterRegisteredSuccess} />
      <VoterCredentialsModal
        isOpen={!!registeredVoter && !!generatedCredentials}
        onClose={() => { setRegisteredVoter(null); setGeneratedCredentials(null); }}
        voter={registeredVoter}
        credentials={generatedCredentials}
      />
      <VoterDetailsModal
        isOpen={!!selectedVoter}
        onClose={() => setSelectedVoter(null)}
        voter={selectedVoter}
        onUpdated={() => { fetchDashboardData(); setSelectedVoter(null); }}
      />
    </div>
  );
}
