import React, { useState, useEffect } from 'react';
import Modal from './Modal.jsx';
import { apiRequest } from '../utils/api.js';
import { useToast } from '../context/ToastContext.jsx';
import { User, Mail, Phone, Lock, AlertCircle } from 'lucide-react';

export default function CreateAdminModal({ isOpen, onClose, onSuccess }) {
  const { addToast } = useToast();
  const [districts, setDistricts] = useState([]);

  const [formData, setFormData] = useState({
    name: '',
    email: '',
    mobile: '',
    login_id: '',
    password: '',
    assigned_district_id: '',
  });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen) {
      apiRequest('/api/master-data/options')
        .then(res => setDistricts(res?.districts || []))
        .catch(() => {});
    }
  }, [isOpen]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    try {
      setLoading(true);
      const res = await apiRequest('/api/users/admins', {
        method: 'POST',
        body: formData,
      });

      addToast(res.message || 'Admin created successfully!', 'success');
      onSuccess(res.admin);
      setFormData({ name: '', email: '', mobile: '', login_id: '', password: '', assigned_district_id: '' });
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to create admin.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Create New Portal Admin" maxWidth="max-w-md">
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">Full Name *</label>
          <div className="relative">
            <input type="text" required name="name" value={formData.name} onChange={handleChange} placeholder="e.g. Anand Murthy" className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 font-medium" />
            <User className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">Official Email *</label>
          <div className="relative">
            <input type="email" required name="email" value={formData.email} onChange={handleChange} placeholder="admin.region@civicpulse.org" className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 font-medium" />
            <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">Mobile Number</label>
          <div className="relative">
            <input type="tel" name="mobile" value={formData.mobile} onChange={handleChange} placeholder="9800000004" className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 font-mono" />
            <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">Assigned District Jurisdiction (optional)</label>
          <select name="assigned_district_id" value={formData.assigned_district_id} onChange={handleChange} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-medium">
            <option value="">All / Team Scope Only</option>
            {districts.map(d => (
              <option key={d.id} value={d.id}>{d.name} ({d.state})</option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">Custom Login ID (optional)</label>
          <input type="text" name="login_id" value={formData.login_id} onChange={handleChange} placeholder="Auto-assigned if blank" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-mono uppercase" />
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">Initial Password *</label>
          <div className="relative">
            <input type="password" required minLength={6} name="password" value={formData.password} onChange={handleChange} placeholder="Enter strong password" className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300" />
            <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          </div>
        </div>

        <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
          <button type="button" onClick={onClose} className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-50">
            Cancel
          </button>
          <button type="submit" disabled={loading} className="px-4 py-2 text-xs font-semibold text-white bg-brand-600 hover:bg-brand-700 rounded-xl shadow-sm disabled:opacity-50">
            {loading ? 'Creating...' : 'Create Admin Account'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
