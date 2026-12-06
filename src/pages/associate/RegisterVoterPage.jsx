import React, { useState, useEffect } from 'react';
import { apiRequest } from '../../utils/api.js';
import { useToast } from '../../context/ToastContext.jsx';
import VoterCredentialsModal from '../../components/VoterCredentialsModal.jsx';
import { User, Phone, MapPin, Shield, AlertCircle, ArrowLeft } from 'lucide-react';

export default function RegisterVoterPage({ onNavigate }) {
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
    state: 'Bihar',
    district: '',
    constituency: '',
    ward: '',
    area: '',
    emergency_contact: '',
  });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [registeredVoter, setRegisteredVoter] = useState(null);
  const [credentials, setCredentials] = useState(null);

  useEffect(() => {
    apiRequest('/api/master-data/options')
      .then(res => {
        setMasterOptions(res || { districts: [], constituencies: [], pollingStations: [] });
        if (res?.districts?.length) {
          const d = res.districts[0];
          const c = res.constituencies?.find(x => x.district_id === d.id);
          setFormData(prev => ({
            ...prev,
            district: prev.district || d.name,
            state: prev.state || d.state || 'Bihar',
            constituency: prev.constituency || c?.name || '',
          }));
        }
      })
      .catch(() => {});
  }, []);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const cleanPhone = formData.mobile.replace(/\D/g, '');
    if (cleanPhone.length < 10) {
      setError('Please provide a valid 10-digit mobile phone number.');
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

      addToast('Voter registered successfully!', 'success');
      setRegisteredVoter(res.voter);
      setCredentials(res.credentials);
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
      setError(err.message || 'Failed to register voter.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">Citizen Enrolment Form</h2>
          <p className="text-xs text-slate-500 mt-0.5">Enter validated citizen particulars backed by centralized District & Booth master data</p>
        </div>

        <button
          onClick={() => onNavigate('overview')}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 shadow-sm"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Overview</span>
        </button>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-sm">
        {error && (
          <div className="mb-5 p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Full Legal Name *</label>
              <div className="relative">
                <input type="text" required name="full_name" value={formData.full_name} onChange={handleChange} placeholder="e.g. Ramesh Chandra Verma" className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 font-medium" />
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
                <input type="tel" required maxLength={10} name="mobile" value={formData.mobile} onChange={handleChange} placeholder="e.g. 9876543210" className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 font-mono" />
                <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Voter ID / EPIC Number</label>
              <div className="relative">
                <input type="text" name="epic_number" value={formData.epic_number} onChange={handleChange} placeholder="Auto-generates if blank" className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 font-mono uppercase" />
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
                <input type="number" min={18} max={120} name="age" value={formData.age} onChange={handleChange} placeholder="Years" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300" />
              </div>
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1">Complete Residential Address *</label>
              <div className="relative">
                <input type="text" required name="address" value={formData.address} onChange={handleChange} placeholder="House / Flat No., Society / Street Name" className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 font-medium" />
                <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">District *</label>
              <input type="text" required list="page-district-list" name="district" value={formData.district} onChange={handleChange} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-medium" />
              <datalist id="page-district-list">
                {masterOptions.districts.map(d => <option key={d.id} value={d.name} />)}
              </datalist>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Constituency *</label>
              <input type="text" required list="page-const-list" name="constituency" value={formData.constituency} onChange={handleChange} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-medium" />
              <datalist id="page-const-list">
                {masterOptions.constituencies.map(c => <option key={c.id} value={c.name} />)}
              </datalist>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Polling Station / Booth</label>
              <input type="text" list="page-station-list" name="polling_station_name" value={formData.polling_station_name} onChange={handleChange} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-medium" />
              <datalist id="page-station-list">
                {masterOptions.pollingStations.map(s => <option key={s.id} value={s.name} />)}
              </datalist>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Part No</label>
                <input type="number" name="part_number" value={formData.part_number} onChange={handleChange} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-medium" />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Serial No</label>
                <input type="number" name="serial_number" value={formData.serial_number} onChange={handleChange} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-medium" />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Village / Area *</label>
              <input type="text" required name="area" value={formData.area} onChange={handleChange} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-medium" />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Ward</label>
                <input type="text" name="ward" value={formData.ward} onChange={handleChange} className="w-full px-2.5 py-2 text-sm rounded-lg border border-slate-300 font-medium" />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">State *</label>
                <input type="text" required name="state" value={formData.state} onChange={handleChange} className="w-full px-2.5 py-2 text-sm rounded-lg border border-slate-300 font-medium" />
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 flex justify-end gap-3">
            <button type="submit" disabled={loading} className="px-6 py-2.5 bg-brand-600 hover:bg-brand-700 text-white font-semibold text-xs rounded-xl shadow-sm disabled:opacity-50">
              {loading ? 'Processing Enrolment...' : 'Register Citizen & Generate Passcode'}
            </button>
          </div>
        </form>
      </div>

      <VoterCredentialsModal
        isOpen={!!registeredVoter && !!credentials}
        onClose={() => { setRegisteredVoter(null); setCredentials(null); }}
        voter={registeredVoter}
        credentials={credentials}
      />
    </div>
  );
}
