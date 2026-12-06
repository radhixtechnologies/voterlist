import React, { useState, useEffect } from 'react';
import Modal from './Modal.jsx';
import { apiRequest } from '../utils/api.js';
import { useToast } from '../context/ToastContext.jsx';
import { User, Phone, MapPin, Shield, AlertCircle } from 'lucide-react';

export default function RegisterVoterModal({ isOpen, onClose, onSuccess }) {
  const { addToast } = useToast();
  const [masterOptions, setMasterOptions] = useState({ districts: [], constituencies: [], pollingStations: [] });

  const [formData, setFormData] = useState({
    full_name: '',
    relative_full_name: '',
    mobile: '',
    epic_number: '',
    dob: '',
    age: '',
    gender: 'MALE',
    address: '',
    house_number: '',
    village: '',
    polling_station_name: '',
    part_number: '',
    serial_number: '',
    state: 'Delhi NCT',
    district: '',
    constituency: '',
    ward: '',
    area: '',
    emergency_contact: '',
  });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen) {
      apiRequest('/api/master-data/options')
        .then(res => {
          setMasterOptions(res || { districts: [], constituencies: [], pollingStations: [] });
          if (res?.districts?.length && !formData.district) {
            const firstDist = res.districts[0];
            const firstConst = res.constituencies?.find(c => c.district_id === firstDist.id);
            setFormData(prev => ({
              ...prev,
              district: prev.district || firstDist.name,
              state: prev.state || firstDist.state || 'Bihar',
              constituency: prev.constituency || firstConst?.name || '',
            }));
          }
        })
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

    if (!formData.full_name.trim()) {
      setError('Please provide the full name.');
      return;
    }
    const cleanPhone = formData.mobile.replace(/\D/g, '');
    if (cleanPhone.length < 10) {
      setError('Please provide a valid 10-digit mobile number.');
      return;
    }

    try {
      setLoading(true);
      const res = await apiRequest('/api/voters', {
        method: 'POST',
        body: {
          ...formData,
          ward: formData.ward || formData.polling_station_name || 'General Ward',
          area: formData.area || formData.village || formData.district,
        },
      });

      addToast(res.message || 'Voter registered successfully!', 'success');
      onSuccess(res.voter, res.credentials);
      setFormData(prev => ({
        ...prev,
        full_name: '',
        relative_full_name: '',
        mobile: '',
        epic_number: '',
        dob: '',
        age: '',
        address: '',
        house_number: '',
        serial_number: '',
        emergency_contact: '',
      }));
    } catch (err) {
      setError(err.message || 'Failed to register voter. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Register New Voter" maxWidth="max-w-2xl">
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Full Legal Name *</label>
            <div className="relative">
              <input type="text" required name="full_name" value={formData.full_name} onChange={handleChange} placeholder="e.g. Vikramaditya Rathore" className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 font-medium" />
              <User className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Relative / Guardian Name</label>
            <input type="text" name="relative_full_name" value={formData.relative_full_name} onChange={handleChange} placeholder="Father / Husband name" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-medium" />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Mobile Number (10 Digits) *</label>
            <div className="relative">
              <input type="tel" required maxLength={10} name="mobile" value={formData.mobile} onChange={handleChange} placeholder="e.g. 9811223344" className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 font-mono" />
              <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">EPIC / Voter ID Number</label>
            <div className="relative">
              <input type="text" name="epic_number" value={formData.epic_number} onChange={handleChange} placeholder="Auto-assigned if blank" className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 font-mono uppercase" />
              <Shield className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Gender *</label>
            <select name="gender" value={formData.gender} onChange={handleChange} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-medium">
              <option value="MALE">Male</option>
              <option value="FEMALE">Female</option>
              <option value="OTHER">Other</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Date of Birth</label>
              <input type="date" name="dob" value={formData.dob} onChange={handleChange} className="w-full px-2 py-2 text-xs rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Age (18-120)</label>
              <input type="number" min={18} max={120} name="age" value={formData.age} onChange={handleChange} placeholder="Age" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300" />
            </div>
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-bold text-slate-700 mb-1">Residential Address *</label>
            <div className="relative">
              <input type="text" required name="address" value={formData.address} onChange={handleChange} placeholder="House / Flat No., Street, Village" className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 font-medium" />
              <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">District *</label>
            <input type="text" required list="modal-district-list" name="district" value={formData.district} onChange={handleChange} placeholder="Select or enter district" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-medium" />
            <datalist id="modal-district-list">
              {masterOptions.districts.map(d => <option key={d.id} value={d.name} />)}
            </datalist>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Constituency *</label>
            <input type="text" required list="modal-const-list" name="constituency" value={formData.constituency} onChange={handleChange} placeholder="Select or enter constituency" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-medium" />
            <datalist id="modal-const-list">
              {masterOptions.constituencies.map(c => <option key={c.id} value={c.name} />)}
            </datalist>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Polling Station / Booth</label>
            <input type="text" list="modal-station-list" name="polling_station_name" value={formData.polling_station_name} onChange={handleChange} placeholder="Polling building name" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-medium" />
            <datalist id="modal-station-list">
              {masterOptions.pollingStations.map(s => <option key={s.id} value={s.name} />)}
            </datalist>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Part No</label>
              <input type="number" name="part_number" value={formData.part_number} onChange={handleChange} placeholder="e.g. 12" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Serial No</label>
              <input type="number" name="serial_number" value={formData.serial_number} onChange={handleChange} placeholder="e.g. 45" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Village / Area *</label>
            <input type="text" required name="area" value={formData.area} onChange={handleChange} placeholder="Village or locality" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-medium" />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Ward / Division</label>
              <input type="text" name="ward" value={formData.ward} onChange={handleChange} placeholder="Optional ward" className="w-full px-2.5 py-2 text-sm rounded-lg border border-slate-300 font-medium" />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">State *</label>
              <input type="text" required name="state" value={formData.state} onChange={handleChange} className="w-full px-2.5 py-2 text-sm rounded-lg border border-slate-300 font-medium" />
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
          <button type="button" onClick={onClose} className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-50">
            Cancel
          </button>
          <button type="submit" disabled={loading} className="px-5 py-2.5 text-xs font-semibold text-white bg-brand-600 hover:bg-brand-700 rounded-xl shadow-sm disabled:opacity-50">
            {loading ? 'Creating Account & Registering...' : 'Register Voter & Generate Credentials'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
