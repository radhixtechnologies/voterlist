import React, { useState, useEffect } from 'react';
import { apiRequest } from '../../utils/api.js';
import { useToast } from '../../context/ToastContext.jsx';
import { TableSkeleton } from '../../components/Skeleton.jsx';
import EmptyState from '../../components/EmptyState.jsx';
import Modal from '../../components/Modal.jsx';
import ConfirmDialog from '../../components/ConfirmDialog.jsx';
import { MapPin, Building2, Layers, Hash, Plus, Trash2, Edit2, Search } from 'lucide-react';

export default function MasterDataPage() {
  const { addToast } = useToast();
  const [tab, setTab] = useState('districts'); // 'districts' | 'constituencies' | 'stations' | 'parts'
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const [districts, setDistricts] = useState([]);
  const [constituencies, setConstituencies] = useState([]);
  const [stations, setStations] = useState([]);
  const [parts, setParts] = useState([]);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const loadAll = async () => {
    try {
      setLoading(true);
      const [dRes, cRes, sRes, pRes] = await Promise.all([
        apiRequest('/api/master-data/districts'),
        apiRequest('/api/master-data/constituencies'),
        apiRequest(`/api/master-data/polling-stations?search=${encodeURIComponent(search)}&limit=100`),
        apiRequest(`/api/master-data/parts?search=${encodeURIComponent(search)}&limit=100`),
      ]);
      setDistricts(dRes.districts || []);
      setConstituencies(cRes.constituencies || []);
      setStations(sRes.pollingStations || []);
      setParts(pRes.parts || []);
    } catch (e) {
      addToast(e.message || 'Failed to load master data.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [search]);

  const openCreateModal = () => {
    setEditingItem(null);
    if (tab === 'districts') {
      setForm({ name: '', name_rom: '', code: '', state: 'Bihar' });
    } else if (tab === 'constituencies') {
      setForm({ district_id: districts[0]?.id || '', name: '', code: '', constituency_type: 'ASSEMBLY' });
    } else if (tab === 'stations') {
      setForm({ district_id: districts[0]?.id || '', constituency_id: constituencies[0]?.id || '', part_number: '', name: '', address: '', code: '' });
    } else {
      setForm({ district_id: districts[0]?.id || '', constituency_id: constituencies[0]?.id || '', polling_station_id: stations[0]?.id || '', part_number: '', part_name: '' });
    }
    setModalOpen(true);
  };

  const openEditModal = (item) => {
    setEditingItem(item);
    setForm({ ...item });
    setModalOpen(true);
  };

  const getEndpointForTab = () => {
    if (tab === 'districts') return '/api/master-data/districts';
    if (tab === 'constituencies') return '/api/master-data/constituencies';
    if (tab === 'stations') return '/api/master-data/polling-stations';
    return '/api/master-data/parts';
  };

  const handleSave = async (e) => {
    e.preventDefault();
    try {
      setSaving(true);
      const base = getEndpointForTab();
      if (editingItem) {
        await apiRequest(`${base}/${editingItem.id}`, { method: 'PATCH', body: form });
        addToast('Master record updated successfully.', 'success');
      } else {
        await apiRequest(base, { method: 'POST', body: form });
        addToast('Master record created successfully.', 'success');
      }
      setModalOpen(false);
      loadAll();
    } catch (err) {
      addToast(err.message || 'Operation failed.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      setDeleting(true);
      await apiRequest(`${getEndpointForTab()}/${deleteTarget.id}`, { method: 'DELETE' });
      addToast('Record deleted successfully.', 'success');
      setDeleteTarget(null);
      loadAll();
    } catch (err) {
      addToast(err.message || 'Cannot delete record.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const tabs = [
    { key: 'districts', label: `Districts (${districts.length})`, icon: MapPin },
    { key: 'constituencies', label: `Constituencies (${constituencies.length})`, icon: Layers },
    { key: 'stations', label: `Polling Stations (${stations.length})`, icon: Building2 },
    { key: 'parts', label: `Part Numbers (${parts.length})`, icon: Hash },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">District, Constituency & Booth Management</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Centralized administrative master tables powering Web Directory filters and Android synchronization
          </p>
        </div>

        <button
          onClick={openCreateModal}
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold rounded-xl shadow-sm self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>Add {tab === 'districts' ? 'District' : tab === 'constituencies' ? 'Constituency' : tab === 'stations' ? 'Polling Station' : 'Part Number'}</span>
        </button>
      </div>

      {/* Tabs + Search */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5 bg-white p-1.5 rounded-xl border border-slate-200 shadow-sm">
          {tabs.map(t => {
            const Icon = t.icon;
            return (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  tab === t.key ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {(tab === 'stations' || tab === 'parts') && (
          <div className="relative w-full lg:w-72">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search station or part number..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-brand-500 font-medium"
            />
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          </div>
        )}
      </div>

      {/* Content Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        {loading ? (
          <TableSkeleton rows={5} cols={5} />
        ) : (
          <div className="overflow-x-auto">
            {tab === 'districts' && (
              districts.length === 0 ? (
                <EmptyState icon={MapPin} title="No districts found" description="Create a district or import an electoral roll." actionText="Add District" onAction={openCreateModal} />
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-100">
                    <tr>
                      <th className="py-3.5 px-4">District Name</th>
                      <th className="py-3.5 px-3">Code</th>
                      <th className="py-3.5 px-3">State</th>
                      <th className="py-3.5 px-3">Constituencies / Stations</th>
                      <th className="py-3.5 px-3">Associated Records</th>
                      <th className="py-3.5 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {districts.map(d => (
                      <tr key={d.id} className="hover:bg-slate-50/70">
                        <td className="py-3.5 px-4 font-bold text-slate-900">{d.name}</td>
                        <td className="py-3.5 px-3 font-mono">{d.code || '—'}</td>
                        <td className="py-3.5 px-3">{d.state}</td>
                        <td className="py-3.5 px-3">{d.constituencies_count} AC • {d.polling_stations_count} Booths</td>
                        <td className="py-3.5 px-3 font-bold text-brand-700">{d.voters_count}</td>
                        <td className="py-3.5 px-4 text-right space-x-1">
                          <button onClick={() => openEditModal(d)} className="p-1.5 text-slate-500 hover:text-brand-600 rounded-lg hover:bg-slate-100"><Edit2 className="w-4 h-4" /></button>
                          <button onClick={() => setDeleteTarget(d)} className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50"><Trash2 className="w-4 h-4" /></button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
            )}

            {tab === 'constituencies' && (
              constituencies.length === 0 ? (
                <EmptyState icon={Layers} title="No constituencies found" description="Create a constituency linked to a district." actionText="Add Constituency" onAction={openCreateModal} />
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-100">
                    <tr>
                      <th className="py-3.5 px-4">Constituency Name</th>
                      <th className="py-3.5 px-3">Code</th>
                      <th className="py-3.5 px-3">Type</th>
                      <th className="py-3.5 px-3">District</th>
                      <th className="py-3.5 px-3">Associated Records</th>
                      <th className="py-3.5 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {constituencies.map(c => (
                      <tr key={c.id} className="hover:bg-slate-50/70">
                        <td className="py-3.5 px-4 font-bold text-slate-900">{c.name}</td>
                        <td className="py-3.5 px-3 font-mono">{c.code || '—'}</td>
                        <td className="py-3.5 px-3">{c.constituency_type}</td>
                        <td className="py-3.5 px-3">{c.district_name || '—'}</td>
                        <td className="py-3.5 px-3 font-bold text-brand-700">{c.voters_count}</td>
                        <td className="py-3.5 px-4 text-right space-x-1">
                          <button onClick={() => openEditModal(c)} className="p-1.5 text-slate-500 hover:text-brand-600 rounded-lg hover:bg-slate-100"><Edit2 className="w-4 h-4" /></button>
                          <button onClick={() => setDeleteTarget(c)} className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50"><Trash2 className="w-4 h-4" /></button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
            )}

            {tab === 'stations' && (
              stations.length === 0 ? (
                <EmptyState icon={Building2} title="No polling stations found" description="Create a polling station or import voter rolls." actionText="Add Polling Station" onAction={openCreateModal} />
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-100">
                    <tr>
                      <th className="py-3.5 px-4">Polling Station Name</th>
                      <th className="py-3.5 px-3">Part No</th>
                      <th className="py-3.5 px-3">District / Constituency</th>
                      <th className="py-3.5 px-3">Address</th>
                      <th className="py-3.5 px-3">Records</th>
                      <th className="py-3.5 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {stations.map(s => (
                      <tr key={s.id} className="hover:bg-slate-50/70">
                        <td className="py-3.5 px-4 font-bold text-slate-900">{s.name}</td>
                        <td className="py-3.5 px-3 font-mono font-semibold">{s.part_number ?? '—'}</td>
                        <td className="py-3.5 px-3">{s.district_name || '—'} {s.constituency_name ? `• ${s.constituency_name}` : ''}</td>
                        <td className="py-3.5 px-3 max-w-xs truncate">{s.address || '—'}</td>
                        <td className="py-3.5 px-3 font-bold text-brand-700">{s.voters_count}</td>
                        <td className="py-3.5 px-4 text-right space-x-1">
                          <button onClick={() => openEditModal(s)} className="p-1.5 text-slate-500 hover:text-brand-600 rounded-lg hover:bg-slate-100"><Edit2 className="w-4 h-4" /></button>
                          <button onClick={() => setDeleteTarget(s)} className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50"><Trash2 className="w-4 h-4" /></button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
            )}

            {tab === 'parts' && (
              parts.length === 0 ? (
                <EmptyState icon={Hash} title="No part numbers found" description="Create a part number or import voter rolls." actionText="Add Part Number" onAction={openCreateModal} />
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-100">
                    <tr>
                      <th className="py-3.5 px-4">Part Number</th>
                      <th className="py-3.5 px-3">Part Name</th>
                      <th className="py-3.5 px-3">Polling Station</th>
                      <th className="py-3.5 px-3">District</th>
                      <th className="py-3.5 px-3">Record Count</th>
                      <th className="py-3.5 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {parts.map(p => (
                      <tr key={p.id} className="hover:bg-slate-50/70">
                        <td className="py-3.5 px-4 font-mono font-bold text-slate-900">Part #{p.part_number}</td>
                        <td className="py-3.5 px-3">{p.part_name || '—'}</td>
                        <td className="py-3.5 px-3">{p.polling_station_name || '—'}</td>
                        <td className="py-3.5 px-3">{p.district_name || '—'}</td>
                        <td className="py-3.5 px-3 font-bold text-brand-700">{p.voters_count}</td>
                        <td className="py-3.5 px-4 text-right space-x-1">
                          <button onClick={() => openEditModal(p)} className="p-1.5 text-slate-500 hover:text-brand-600 rounded-lg hover:bg-slate-100"><Edit2 className="w-4 h-4" /></button>
                          <button onClick={() => setDeleteTarget(p)} className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50"><Trash2 className="w-4 h-4" /></button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
            )}
          </div>
        )}
      </div>

      {/* Create/Edit Modal */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={`${editingItem ? 'Edit' : 'Create'} ${tab === 'districts' ? 'District' : tab === 'constituencies' ? 'Constituency' : tab === 'stations' ? 'Polling Station' : 'Part Number'}`}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSave} className="space-y-4 text-xs">
          {tab !== 'districts' && (
            <div>
              <label className="block font-bold text-slate-700 mb-1">District *</label>
              <select
                required
                value={form.district_id || ''}
                onChange={(e) => setForm(prev => ({ ...prev, district_id: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              >
                <option value="">Select District</option>
                {districts.map(d => <option key={d.id} value={d.id}>{d.name} ({d.state})</option>)}
              </select>
            </div>
          )}

          {(tab === 'stations' || tab === 'parts') && (
            <div>
              <label className="block font-bold text-slate-700 mb-1">Constituency</label>
              <select
                value={form.constituency_id || ''}
                onChange={(e) => setForm(prev => ({ ...prev, constituency_id: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              >
                <option value="">-- Optional --</option>
                {constituencies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
          )}

          {tab === 'districts' && (
            <>
              <div>
                <label className="block font-bold text-slate-700 mb-1">District Name *</label>
                <input required type="text" value={form.name || ''} onChange={e => setForm(p => ({ ...p, name: e.target.value }))} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">District Code</label>
                  <input type="text" value={form.code || ''} onChange={e => setForm(p => ({ ...p, code: e.target.value }))} className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono uppercase" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">State *</label>
                  <input required type="text" value={form.state || ''} onChange={e => setForm(p => ({ ...p, state: e.target.value }))} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
                </div>
              </div>
            </>
          )}

          {tab === 'constituencies' && (
            <>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Constituency Name *</label>
                <input required type="text" value={form.name || ''} onChange={e => setForm(p => ({ ...p, name: e.target.value }))} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Code</label>
                  <input type="text" value={form.code || ''} onChange={e => setForm(p => ({ ...p, code: e.target.value }))} className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono uppercase" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Type</label>
                  <select value={form.constituency_type || 'ASSEMBLY'} onChange={e => setForm(p => ({ ...p, constituency_type: e.target.value }))} className="w-full px-3 py-2 border border-slate-300 rounded-lg">
                    <option value="ASSEMBLY">Assembly</option>
                    <option value="PARLIAMENTARY">Parliamentary</option>
                    <option value="GRADUATE">Graduate</option>
                    <option value="MUNICIPAL">Municipal</option>
                  </select>
                </div>
              </div>
            </>
          )}

          {tab === 'stations' && (
            <>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Polling Station Name *</label>
                <input required type="text" value={form.name || ''} onChange={e => setForm(p => ({ ...p, name: e.target.value }))} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Part Number</label>
                  <input type="number" value={form.part_number ?? ''} onChange={e => setForm(p => ({ ...p, part_number: e.target.value }))} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Station Code</label>
                  <input type="text" value={form.code || ''} onChange={e => setForm(p => ({ ...p, code: e.target.value }))} className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono uppercase" />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Polling Station Address</label>
                <input type="text" value={form.address || ''} onChange={e => setForm(p => ({ ...p, address: e.target.value }))} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
              </div>
            </>
          )}

          {tab === 'parts' && (
            <>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Part Number *</label>
                <input required type="number" value={form.part_number ?? ''} onChange={e => setForm(p => ({ ...p, part_number: e.target.value }))} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Part Name</label>
                <input type="text" value={form.part_name || ''} onChange={e => setForm(p => ({ ...p, part_name: e.target.value }))} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Polling Station</label>
                <select value={form.polling_station_id || ''} onChange={e => setForm(p => ({ ...p, polling_station_id: e.target.value }))} className="w-full px-3 py-2 border border-slate-300 rounded-lg">
                  <option value="">-- Optional --</option>
                  {stations.map(s => <option key={s.id} value={s.id}>{s.name} (Part {s.part_number ?? '—'})</option>)}
                </select>
              </div>
            </>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 font-semibold">Cancel</button>
            <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-brand-600 text-white font-semibold hover:bg-brand-700">
              {saving ? 'Saving...' : 'Save'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        isLoading={deleting}
        isDanger={true}
        title="Delete Master Record"
        message={`Are you sure you want to delete "${deleteTarget?.name || `Part #${deleteTarget?.part_number}`}"? Records with linked voters cannot be deleted.`}
        confirmText="Delete"
      />
    </div>
  );
}
