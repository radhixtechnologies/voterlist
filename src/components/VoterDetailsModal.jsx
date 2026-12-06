import React, { useState } from 'react';
import Modal from './Modal.jsx';
import DigitalVoterCard from './DigitalVoterCard.jsx';
import { StatusBadge } from './Badge.jsx';
import { formatDate, formatDateTime } from '../utils/formatters.js';
import { useAuth } from '../context/AuthContext.jsx';
import { apiRequest } from '../utils/api.js';
import { useToast } from '../context/ToastContext.jsx';
import { Edit2 } from 'lucide-react';

export default function VoterDetailsModal({ isOpen, onClose, voter, onUpdated }) {
  const { user } = useAuth();
  const { addToast } = useToast();

  const [activeTab, setActiveTab] = useState('details');
  const [editForm, setEditForm] = useState({});
  const [saving, setSaving] = useState(false);

  React.useEffect(() => {
    if (voter) {
      setEditForm({
        full_name: voter.full_name || '',
        surname: voter.surname || '',
        relative_full_name: voter.relative_full_name || '',
        relation_type: voter.relation_type || '',
        mobile: voter.mobile || '',
        age: voter.age ?? '',
        gender: voter.gender || 'MALE',
        address: voter.address || '',
        house_number: voter.house_number || '',
        village: voter.village || '',
        section_name: voter.section_name || '',
        polling_station_name: voter.polling_station_name || '',
        part_number: voter.part_number ?? '',
        serial_number: voter.serial_number ?? '',
        ward: voter.ward || '',
        area: voter.area || '',
        constituency: voter.constituency || '',
        district: voter.district || '',
        state: voter.state || '',
        emergency_contact: voter.emergency_contact || '',
        status: voter.status || 'ACTIVE',
      });
      setActiveTab('details');
    }
  }, [voter]);

  if (!isOpen || !voter) return null;

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    try {
      setSaving(true);
      const payload = { ...editForm };
      if (user?.role === 'ASSOCIATE_MEMBER') {
        delete payload.status;
      }
      await apiRequest(`/api/voters/${voter.id}`, {
        method: 'PATCH',
        body: payload,
      });
      addToast('Voter record updated successfully.', 'success');
      if (onUpdated) onUpdated();
      setActiveTab('details');
    } catch (err) {
      addToast(err.message || 'Failed to update voter.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (newStatus) => {
    try {
      await apiRequest(`/api/voters/${voter.id}/status`, {
        method: 'PATCH',
        body: { status: newStatus },
      });
      addToast(`Voter status updated to ${newStatus}.`, 'success');
      if (onUpdated) onUpdated();
    } catch (err) {
      addToast(err.message || 'Failed to change status.', 'error');
    }
  };

  const canEdit = user?.role === 'SUPER_ADMIN' || user?.role === 'ASSOCIATE_MEMBER' || user?.role === 'ADMIN';

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Voter Profile & Verification" maxWidth="max-w-3xl">
      <div className="space-y-4">
        <div className="flex border-b border-slate-200">
          <button
            onClick={() => setActiveTab('details')}
            className={`py-2 px-4 text-xs font-semibold border-b-2 transition-colors ${
              activeTab === 'details' ? 'border-brand-600 text-brand-600' : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            Voter Particulars
          </button>
          <button
            onClick={() => setActiveTab('card')}
            className={`py-2 px-4 text-xs font-semibold border-b-2 transition-colors ${
              activeTab === 'card' ? 'border-brand-600 text-brand-600' : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            Digital Voter Slip
          </button>
          {canEdit && (
            <button
              onClick={() => setActiveTab('edit')}
              className={`py-2 px-4 text-xs font-semibold border-b-2 transition-colors flex items-center gap-1.5 ${
                activeTab === 'edit' ? 'border-brand-600 text-brand-600' : 'border-transparent text-slate-500 hover:text-slate-700'
              }`}
            >
              <Edit2 className="w-3.5 h-3.5" />
              Edit Record
            </button>
          )}
        </div>

        {activeTab === 'details' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between p-4 bg-slate-50 rounded-xl border border-slate-200">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-full bg-brand-100 text-brand-700 flex items-center justify-center font-bold text-lg">
                  {voter.full_name?.charAt(0) || 'V'}
                </div>
                <div>
                  <h4 className="text-base font-bold text-slate-900">{voter.full_name}</h4>
                  <p className="text-xs text-slate-500 font-mono">
                    EPIC: <strong className="text-brand-700">{voter.epic_number || '—'}</strong>
                    {voter.voter_login_id ? ` • Login ID: ${voter.voter_login_id}` : ''}
                    {voter.data_version ? ` • v${voter.data_version}` : ''}
                  </p>
                </div>
              </div>
              <StatusBadge status={voter.status} />
            </div>

            {(user?.role === 'SUPER_ADMIN' || user?.role === 'ADMIN') && (
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-white rounded-xl border border-slate-200 text-xs">
                <span className="font-semibold text-slate-600">Record Status:</span>
                <div className="flex flex-wrap gap-2">
                  {['ACTIVE', 'INACTIVE', 'FLAGGED', 'DECEASED'].map(st => (
                    <button
                      key={st}
                      onClick={() => handleStatusChange(st)}
                      disabled={voter.status === st}
                      className="px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-200 hover:bg-slate-100 disabled:opacity-40"
                    >
                      Set {st}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3 bg-white border border-slate-200 rounded-xl">
                <span className="text-slate-400 font-medium">Relative / Guardian</span>
                <p className="font-semibold text-slate-800 mt-0.5">
                  {voter.relative_full_name || '—'} {voter.relation_type ? `(${voter.relation_type})` : ''}
                </p>
              </div>
              <div className="p-3 bg-white border border-slate-200 rounded-xl">
                <span className="text-slate-400 font-medium">Mobile Number</span>
                <p className="font-semibold text-slate-800 mt-0.5 font-mono">{voter.mobile || 'Not provided'}</p>
              </div>
              <div className="p-3 bg-white border border-slate-200 rounded-xl">
                <span className="text-slate-400 font-medium">Gender & Age</span>
                <p className="font-semibold text-slate-800 mt-0.5">{voter.gender || '—'} {voter.age ? `(${voter.age} yrs)` : ''}</p>
              </div>
              <div className="p-3 bg-white border border-slate-200 rounded-xl">
                <span className="text-slate-400 font-medium">Part No / Serial No</span>
                <p className="font-semibold text-slate-800 mt-0.5 font-mono">
                  Part {voter.part_number ?? '—'} • Serial {voter.serial_number ?? '—'}
                </p>
              </div>
              <div className="p-3 bg-white border border-slate-200 rounded-xl col-span-2">
                <span className="text-slate-400 font-medium">Polling Station / Booth</span>
                <p className="font-semibold text-slate-800 mt-0.5">{voter.polling_station_name || voter.ward || '—'}</p>
              </div>
              <div className="p-3 bg-white border border-slate-200 rounded-xl">
                <span className="text-slate-400 font-medium">District & State</span>
                <p className="font-semibold text-slate-800 mt-0.5">{voter.district || '—'}{voter.state ? `, ${voter.state}` : ''}</p>
              </div>
              <div className="p-3 bg-white border border-slate-200 rounded-xl">
                <span className="text-slate-400 font-medium">Constituency</span>
                <p className="font-semibold text-slate-800 mt-0.5">{voter.constituency || '—'}</p>
              </div>
              <div className="p-3 bg-white border border-slate-200 rounded-xl">
                <span className="text-slate-400 font-medium">Village / House No</span>
                <p className="font-semibold text-slate-800 mt-0.5">
                  {voter.village || '—'} {voter.house_number ? `• H.No ${voter.house_number}` : ''}
                </p>
              </div>
              <div className="col-span-2 sm:col-span-3 p-3 bg-white border border-slate-200 rounded-xl">
                <span className="text-slate-400 font-medium">Address / Section</span>
                <p className="font-semibold text-slate-800 mt-0.5">{voter.address || voter.section_name || '—'}</p>
              </div>
              <div className="p-3 bg-white border border-slate-200 rounded-xl">
                <span className="text-slate-400 font-medium">Source / Import Batch</span>
                <p className="font-semibold text-brand-700 mt-0.5 truncate">
                  {voter.import_filename ? `Import: ${voter.import_filename}` : (voter.source_type || 'PORTAL')}
                </p>
              </div>
              <div className="p-3 bg-white border border-slate-200 rounded-xl">
                <span className="text-slate-400 font-medium">Referred By</span>
                <p className="font-semibold text-slate-800 mt-0.5">{voter.associate_name || 'Central Roll'}</p>
              </div>
              <div className="p-3 bg-white border border-slate-200 rounded-xl">
                <span className="text-slate-400 font-medium">Last Updated</span>
                <p className="font-semibold text-slate-800 mt-0.5">{formatDateTime(voter.updated_at)}</p>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'card' && (
          <div className="p-2">
            <DigitalVoterCard voter={voter} />
          </div>
        )}

        {activeTab === 'edit' && canEdit && (
          <form onSubmit={handleSaveEdit} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Full Legal Name</label>
                <input type="text" required value={editForm.full_name} onChange={e => setEditForm(p => ({ ...p, full_name: e.target.value }))} className="w-full px-3 py-2 border rounded-lg" />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Mobile Number (10 Digits)</label>
                <input type="tel" value={editForm.mobile} onChange={e => setEditForm(p => ({ ...p, mobile: e.target.value }))} className="w-full px-3 py-2 border rounded-lg font-mono" />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Relative Name</label>
                <input type="text" value={editForm.relative_full_name} onChange={e => setEditForm(p => ({ ...p, relative_full_name: e.target.value }))} className="w-full px-3 py-2 border rounded-lg" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Age</label>
                  <input type="number" min={18} max={120} value={editForm.age} onChange={e => setEditForm(p => ({ ...p, age: e.target.value }))} className="w-full px-3 py-2 border rounded-lg" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">House No</label>
                  <input type="text" value={editForm.house_number} onChange={e => setEditForm(p => ({ ...p, house_number: e.target.value }))} className="w-full px-3 py-2 border rounded-lg" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Part Number</label>
                  <input type="number" value={editForm.part_number} onChange={e => setEditForm(p => ({ ...p, part_number: e.target.value }))} className="w-full px-3 py-2 border rounded-lg" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Serial Number</label>
                  <input type="number" value={editForm.serial_number} onChange={e => setEditForm(p => ({ ...p, serial_number: e.target.value }))} className="w-full px-3 py-2 border rounded-lg" />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Polling Station</label>
                <input type="text" value={editForm.polling_station_name} onChange={e => setEditForm(p => ({ ...p, polling_station_name: e.target.value }))} className="w-full px-3 py-2 border rounded-lg" />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Village / Town</label>
                <input type="text" value={editForm.village} onChange={e => setEditForm(p => ({ ...p, village: e.target.value }))} className="w-full px-3 py-2 border rounded-lg" />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">District</label>
                <input type="text" value={editForm.district} onChange={e => setEditForm(p => ({ ...p, district: e.target.value }))} className="w-full px-3 py-2 border rounded-lg" />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">Residential Address</label>
                <input type="text" value={editForm.address} onChange={e => setEditForm(p => ({ ...p, address: e.target.value }))} className="w-full px-3 py-2 border rounded-lg" />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Constituency</label>
                <input type="text" value={editForm.constituency} onChange={e => setEditForm(p => ({ ...p, constituency: e.target.value }))} className="w-full px-3 py-2 border rounded-lg" />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Emergency Contact</label>
                <input type="text" value={editForm.emergency_contact} onChange={e => setEditForm(p => ({ ...p, emergency_contact: e.target.value }))} className="w-full px-3 py-2 border rounded-lg" />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t">
              <button type="button" onClick={() => setActiveTab('details')} className="px-3 py-2 text-xs font-semibold rounded-lg border bg-white text-slate-700">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="px-4 py-2 text-xs font-semibold rounded-lg bg-brand-600 text-white hover:bg-brand-700">
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}
