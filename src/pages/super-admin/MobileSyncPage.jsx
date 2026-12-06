import React, { useState, useEffect } from 'react';
import { apiRequest } from '../../utils/api.js';
import { useToast } from '../../context/ToastContext.jsx';
import { formatDateTime } from '../../utils/formatters.js';
import { TableSkeleton } from '../../components/Skeleton.jsx';
import EmptyState from '../../components/EmptyState.jsx';
import { Smartphone, RefreshCw, ShieldOff, AlertTriangle, CheckCircle2, Database } from 'lucide-react';

export default function MobileSyncPage() {
  const { addToast } = useToast();
  const [data, setData] = useState({ serverDataVersion: 1, sessions: [], syncLogs: [], conflicts: [] });
  const [loading, setLoading] = useState(true);
  const [subTab, setSubTab] = useState('sessions'); // 'sessions' | 'logs' | 'conflicts'

  const fetchOverview = async () => {
    try {
      setLoading(true);
      const res = await apiRequest('/api/mobile/admin/overview');
      setData(res);
    } catch (e) {
      addToast(e.message || 'Failed to load mobile sync overview.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOverview();
  }, []);

  const handleRevokeSession = async (sessionId) => {
    try {
      await apiRequest(`/api/mobile/admin/sessions/${sessionId}/revoke`, { method: 'POST' });
      addToast('Android device session revoked.', 'success');
      fetchOverview();
    } catch (e) {
      addToast(e.message || 'Revoke failed.', 'error');
    }
  };

  const handleResolveConflict = async (conflictId, resolution) => {
    try {
      await apiRequest(`/api/mobile/admin/conflicts/${conflictId}/resolve`, {
        method: 'POST',
        body: { resolution },
      });
      addToast(`Conflict resolved (${resolution}).`, 'success');
      fetchOverview();
    } catch (e) {
      addToast(e.message || 'Resolution failed.', 'error');
    }
  };

  const pendingConflicts = (data.conflicts || []).filter(c => c.resolution_status === 'PENDING');

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">Android Application Synchronization Hub</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Monitor device authentication sessions, incremental sync versions, and central-vs-device conflict resolution
          </p>
        </div>

        <div className="flex items-center gap-3 self-start sm:self-auto">
          <div className="px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold flex items-center gap-2">
            <Database className="w-4 h-4 text-brand-400" />
            <span>Central Data Version: <strong className="font-mono">v{data.serverDataVersion}</strong></span>
          </div>
          <button
            onClick={fetchOverview}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-xs font-semibold rounded-xl shadow-sm"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 bg-white p-1.5 rounded-xl border border-slate-200 shadow-sm w-fit">
        <button
          onClick={() => setSubTab('sessions')}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold ${subTab === 'sessions' ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-50'}`}
        >
          Device Sessions ({data.sessions?.length || 0})
        </button>
        <button
          onClick={() => setSubTab('logs')}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold ${subTab === 'logs' ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-50'}`}
        >
          Sync History ({data.syncLogs?.length || 0})
        </button>
        <button
          onClick={() => setSubTab('conflicts')}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${subTab === 'conflicts' ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-50'}`}
        >
          <span>Conflicts ({pendingConflicts.length} pending)</span>
        </button>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        {loading ? (
          <TableSkeleton rows={5} cols={6} />
        ) : subTab === 'sessions' ? (
          data.sessions.length === 0 ? (
            <EmptyState icon={Smartphone} title="No Android devices connected yet" description="Authorized Android clients authenticating via POST /api/mobile/auth/login will appear here." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-100">
                  <tr>
                    <th className="py-3.5 px-4">Operator</th>
                    <th className="py-3.5 px-3">Device & App Version</th>
                    <th className="py-3.5 px-3">Last Synced Version</th>
                    <th className="py-3.5 px-3">Last Sync At</th>
                    <th className="py-3.5 px-3">Status</th>
                    <th className="py-3.5 px-4 text-right">Control</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {data.sessions.map(s => (
                    <tr key={s.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-4">
                        <p className="font-bold text-slate-900">{s.user_name}</p>
                        <p className="text-[11px] text-slate-400 font-mono">{s.login_id} • {s.role}</p>
                      </td>
                      <td className="py-3.5 px-3">
                        <p className="font-semibold text-slate-800">{s.device_name}</p>
                        <p className="text-[11px] text-slate-400 font-mono">{s.device_id} • v{s.app_version}</p>
                      </td>
                      <td className="py-3.5 px-3 font-mono font-bold text-brand-700">v{s.last_sync_version}</td>
                      <td className="py-3.5 px-3 font-mono text-slate-500">{formatDateTime(s.last_sync_at)}</td>
                      <td className="py-3.5 px-3">
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                          s.status === 'ACTIVE' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-500 border-slate-300'
                        }`}>
                          {s.status}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        {s.status === 'ACTIVE' && (
                          <button
                            onClick={() => handleRevokeSession(s.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100"
                          >
                            <ShieldOff className="w-3.5 h-3.5" />
                            <span>Revoke</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : subTab === 'logs' ? (
          data.syncLogs.length === 0 ? (
            <EmptyState icon={RefreshCw} title="No synchronization logs" description="Sync operations from Android clients will appear here." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-100">
                  <tr>
                    <th className="py-3.5 px-4">Timestamp</th>
                    <th className="py-3.5 px-3">Operator / Device</th>
                    <th className="py-3.5 px-3">Direction</th>
                    <th className="py-3.5 px-3">Version Range</th>
                    <th className="py-3.5 px-3">Sent / Applied / Conflicts</th>
                    <th className="py-3.5 px-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {data.syncLogs.map(log => (
                    <tr key={log.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-4 font-mono text-slate-500">{formatDateTime(log.created_at)}</td>
                      <td className="py-3.5 px-3">
                        <p className="font-bold text-slate-900">{log.user_name || 'System'}</p>
                        <p className="text-[11px] text-slate-400 font-mono">{log.device_id}</p>
                      </td>
                      <td className="py-3.5 px-3 font-mono font-bold text-slate-800">{log.direction}</td>
                      <td className="py-3.5 px-3 font-mono">v{log.from_version ?? 0} → v{log.to_version ?? 0}</td>
                      <td className="py-3.5 px-3 font-mono">
                        {log.records_sent} sent • {log.records_applied} applied • {log.conflicts_detected} conflicts
                      </td>
                      <td className="py-3.5 px-3">
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                          log.status === 'SUCCESS' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                          log.status === 'FAILED' ? 'bg-rose-50 text-rose-700 border-rose-200' :
                          'bg-amber-50 text-amber-700 border-amber-200'
                        }`}>
                          {log.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : (
          data.conflicts.length === 0 ? (
            <EmptyState icon={CheckCircle2} title="No synchronization conflicts" description="All central database and Android offline edits are cleanly synchronized." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-100">
                  <tr>
                    <th className="py-3.5 px-4">Voter / EPIC</th>
                    <th className="py-3.5 px-3">Field</th>
                    <th className="py-3.5 px-3">Central DB Value (vServer)</th>
                    <th className="py-3.5 px-3">Android Value (vClient)</th>
                    <th className="py-3.5 px-3">Status</th>
                    <th className="py-3.5 px-4 text-right">Resolution</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {data.conflicts.map(c => (
                    <tr key={c.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-4">
                        <p className="font-bold text-slate-900">{c.voter_name || 'Voter'}</p>
                        <p className="text-[11px] font-mono text-slate-400">{c.epic_number}</p>
                      </td>
                      <td className="py-3.5 px-3 font-mono font-bold">{c.field_name}</td>
                      <td className="py-3.5 px-3">
                        <span className="font-semibold text-emerald-800">{c.server_value || '—'}</span>
                        <span className="text-[10px] text-slate-400 block font-mono">v{c.server_version}</span>
                      </td>
                      <td className="py-3.5 px-3">
                        <span className="font-semibold text-amber-800">{c.client_value || '—'}</span>
                        <span className="text-[10px] text-slate-400 block font-mono">v{c.client_version}</span>
                      </td>
                      <td className="py-3.5 px-3 font-semibold">{c.resolution_status}</td>
                      <td className="py-3.5 px-4 text-right space-x-1.5">
                        {c.resolution_status === 'PENDING' && (
                          <>
                            <button
                              onClick={() => handleResolveConflict(c.id, 'SERVER_WINS')}
                              className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold hover:bg-emerald-100"
                            >
                              Keep Central
                            </button>
                            <button
                              onClick={() => handleResolveConflict(c.id, 'CLIENT_APPLIED')}
                              className="px-2.5 py-1 rounded-lg bg-brand-50 text-brand-700 border border-brand-200 font-semibold hover:bg-brand-100"
                            >
                              Apply Mobile
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}
      </div>
    </div>
  );
}
