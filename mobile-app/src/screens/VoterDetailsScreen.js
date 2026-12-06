import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useRoute } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { getLocalVoterById, queueOfflineCorrection } from '../db/localDb';
import { getRemoteVoterById } from '../services/apiClient';
import {
  exportAndShareVoterPdf,
  printHindiVoterSlip,
  shareTextForBluetoothPrinter,
  shareViaWhatsApp,
} from '../services/slipService';
import { runFullOrIncrementalSync } from '../services/syncEngine';

export default function VoterDetailsScreen() {
  const route = useRoute();
  const { voterId, initialVoter } = route.params || {};

  const [voter, setVoter] = useState(initialVoter || null);
  const [loading, setLoading] = useState(!initialVoter);
  const [saving, setSaving] = useState(false);

  const [mobile, setMobile] = useState(initialVoter?.mobile || '');
  const [houseNumber, setHouseNumber] = useState(initialVoter?.house_number || '');
  const [village, setVillage] = useState(initialVoter?.village || '');
  const [address, setAddress] = useState(initialVoter?.address || '');
  const [civicNote, setCivicNote] = useState(initialVoter?.civic_issue_note || '');
  const [civicDept, setCivicDept] = useState(initialVoter?.civic_department || '');
  const [isDeceased, setIsDeceased] = useState(Boolean(initialVoter?.is_deceased));

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const local = voterId ? await getLocalVoterById(voterId) : null;
        if (local && active) {
          setVoter(local);
          syncFormFields(local);
        } else if (!initialVoter && voterId) {
          const remote = await getRemoteVoterById(voterId);
          if (remote?.voter && active) {
            setVoter(remote.voter);
            syncFormFields(remote.voter);
          }
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [voterId, initialVoter]);

  function syncFormFields(v) {
    setMobile(v?.mobile || '');
    setHouseNumber(v?.house_number || '');
    setVillage(v?.village || '');
    setAddress(v?.address || '');
    setCivicNote(v?.civic_issue_note || '');
    setCivicDept(v?.civic_department || '');
    setIsDeceased(Boolean(v?.is_deceased) || v?.status === 'DECEASED');
  }

  async function handleSaveCorrection(syncImmediately = false) {
    if (!voter) return;
    const updates = {};
    if (mobile.trim() !== (voter.mobile || '').trim()) updates.mobile = mobile.trim();
    if (houseNumber.trim() !== (voter.house_number || '').trim()) updates.house_number = houseNumber.trim();
    if (village.trim() !== (voter.village || '').trim()) updates.village = village.trim();
    if (address.trim() !== (voter.address || '').trim()) updates.address = address.trim();
    if (civicNote.trim() !== (voter.civic_issue_note || '').trim()) updates.civic_issue_note = civicNote.trim();
    if (civicDept.trim() !== (voter.civic_department || '').trim()) updates.civic_department = civicDept.trim();
    if (Boolean(isDeceased) !== Boolean(voter.is_deceased)) updates.is_deceased = isDeceased;

    if (Object.keys(updates).length === 0) {
      Alert.alert('No Changes', 'Edit a permitted administrative field before saving.');
      return;
    }

    setSaving(true);
    try {
      await queueOfflineCorrection({ voter, updates });
      const refreshed = await getLocalVoterById(voter.id);
      if (refreshed) setVoter(refreshed);

      if (syncImmediately) {
        await runFullOrIncrementalSync();
        const synced = await getLocalVoterById(voter.id);
        if (synced) setVoter(synced);
        Alert.alert('Saved & Synced', 'Correction uploaded to central database.');
      } else {
        Alert.alert('Queued Offline', 'Administrative update saved locally and queued for central sync.');
      }
    } catch (err) {
      Alert.alert('Update Notice', err.message || 'Saved offline; sync retry needed when online.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#2563eb" />
      </View>
    );
  }

  if (!voter) {
    return (
      <View style={styles.center}>
        <Text style={styles.emptyText}>Voter record not found.</Text>
      </View>
    );
  }

  const deceasedBadge = Boolean(voter.is_deceased) || voter.status === 'DECEASED';

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.profileCard}>
        <View style={styles.topRow}>
          <View style={styles.flex1}>
            <Text style={styles.name}>{voter.full_name || voter.full_name_rom}</Text>
            {!!voter.full_name_rom && voter.full_name_rom !== voter.full_name && (
              <Text style={styles.romName}>{voter.full_name_rom}</Text>
            )}
          </View>
          <View style={[styles.statusBadge, deceasedBadge ? styles.deceasedBg : styles.activeBg]}>
            <Text style={[styles.statusText, deceasedBadge ? styles.deceasedTxt : styles.activeTxt]}>
              {deceasedBadge ? 'DECEASED' : voter.status || 'ACTIVE'}
            </Text>
          </View>
        </View>

        <View style={styles.highlightRow}>
          <View style={styles.highlightBox}>
            <Text style={styles.hLabel}>EPIC</Text>
            <Text style={styles.hVal}>{voter.epic_number || 'N/A'}</Text>
          </View>
          <View style={styles.highlightBox}>
            <Text style={styles.hLabel}>PART NO</Text>
            <Text style={styles.hVal}>{voter.part_number ?? '-'}</Text>
          </View>
          <View style={styles.highlightBox}>
            <Text style={styles.hLabel}>SERIAL</Text>
            <Text style={styles.hVal}>{voter.serial_number ?? '-'}</Text>
          </View>
        </View>

        <DetailRow label="Relative" value={voter.relative_full_name ? `${voter.relative_full_name} (${voter.relation_type || 'RLN'})` : '-'} />
        <DetailRow label="Age / Gender" value={`${voter.age ?? '-'} / ${voter.gender || '-'}`} />
        <DetailRow label="Mobile" value={voter.mobile || 'Not provided'} />
        <DetailRow label="House No" value={voter.house_number || '-'} />
        <DetailRow label="Village" value={voter.village || '-'} />
        <DetailRow label="Address" value={voter.address || '-'} />
        <DetailRow label="Polling Station" value={voter.polling_station_name || '-'} />
        <DetailRow label="Constituency" value={voter.constituency || '-'} />
        <DetailRow label="District / State" value={[voter.district, voter.state].filter(Boolean).join(', ') || '-'} />
        <DetailRow label="Record Version" value={`v${voter.data_version ?? 1}`} />
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Slip Printing & Sharing</Text>
        <View style={styles.btnGrid}>
          <TouchableOpacity
            style={[styles.toolBtn, styles.waBtn]}
            onPress={() => shareViaWhatsApp(voter).catch(e => Alert.alert('Share Error', e.message))}
          >
            <Ionicons name="logo-whatsapp" size={18} color="#ffffff" />
            <Text style={styles.toolBtnTextWhite}>WhatsApp Slip</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.toolBtn, styles.printBtn]}
            onPress={() => printHindiVoterSlip(voter).catch(e => Alert.alert('Print Error', e.message))}
          >
            <Ionicons name="print-outline" size={18} color="#ffffff" />
            <Text style={styles.toolBtnTextWhite}>Print Hindi Slip</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.toolBtnLight}
            onPress={() => exportAndShareVoterPdf(voter).catch(e => Alert.alert('PDF Error', e.message))}
          >
            <Ionicons name="document-outline" size={18} color="#0f172a" />
            <Text style={styles.toolBtnTextDark}>Export / Share PDF</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.toolBtnLight}
            onPress={() => shareTextForBluetoothPrinter(voter).catch(e => Alert.alert('Share Error', e.message))}
          >
            <Ionicons name="bluetooth-outline" size={18} color="#0f172a" />
            <Text style={styles.toolBtnTextDark}>Thermal Slip Text</Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Permitted Administrative Correction</Text>
        <Text style={styles.cardSub}>
          Only authorized field verification fields are editable. Central server remains authoritative.
        </Text>

        <Text style={styles.fieldLabel}>Mobile Number (10 digits)</Text>
        <TextInput
          style={styles.input}
          value={mobile}
          onChangeText={setMobile}
          keyboardType="phone-pad"
          placeholder="10-digit mobile number"
          placeholderTextColor="#94a3b8"
        />

        <View style={styles.rowGap}>
          <View style={styles.flex1}>
            <Text style={styles.fieldLabel}>House No</Text>
            <TextInput
              style={styles.input}
              value={houseNumber}
              onChangeText={setHouseNumber}
              placeholder="House no"
              placeholderTextColor="#94a3b8"
            />
          </View>
          <View style={styles.flex1}>
            <Text style={styles.fieldLabel}>Village</Text>
            <TextInput
              style={styles.input}
              value={village}
              onChangeText={setVillage}
              placeholder="Village"
              placeholderTextColor="#94a3b8"
            />
          </View>
        </View>

        <Text style={styles.fieldLabel}>Address</Text>
        <TextInput
          style={styles.input}
          value={address}
          onChangeText={setAddress}
          placeholder="Verified address"
          placeholderTextColor="#94a3b8"
        />

        <Text style={styles.fieldLabel}>Civic Issue / Verification Note</Text>
        <TextInput
          style={styles.input}
          value={civicNote}
          onChangeText={setCivicNote}
          placeholder="Optional administrative or civic note"
          placeholderTextColor="#94a3b8"
        />

        <Text style={styles.fieldLabel}>Department</Text>
        <TextInput
          style={styles.input}
          value={civicDept}
          onChangeText={setCivicDept}
          placeholder="e.g. Municipal / Revenue / ERO"
          placeholderTextColor="#94a3b8"
        />

        <View style={styles.switchRow}>
          <Text style={styles.fieldLabel}>Mark Record Deceased</Text>
          <Switch value={isDeceased} onValueChange={setIsDeceased} />
        </View>

        <View style={styles.saveRow}>
          <TouchableOpacity
            style={[styles.saveBtn, styles.queueBtn]}
            onPress={() => handleSaveCorrection(false)}
            disabled={saving}
          >
            <Text style={styles.queueBtnText}>Save Offline</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.saveBtn, styles.syncSaveBtn]}
            onPress={() => handleSaveCorrection(true)}
            disabled={saving}
          >
            {saving ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : (
              <Text style={styles.syncSaveText}>Save & Sync Now</Text>
            )}
          </TouchableOpacity>
        </View>
      </View>
    </ScrollView>
  );
}

function DetailRow({ label, value }) {
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailVal}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9' },
  content: { padding: 14, paddingBottom: 36, gap: 14 },
  flex1: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  emptyText: { color: '#64748b', fontSize: 15 },
  profileCard: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 },
  name: { fontSize: 19, fontWeight: '800', color: '#0f172a' },
  romName: { fontSize: 13, color: '#475569', marginTop: 2 },
  statusBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  activeBg: { backgroundColor: '#dcfce7' },
  deceasedBg: { backgroundColor: '#fee2e2' },
  statusText: { fontSize: 11, fontWeight: '800' },
  activeTxt: { color: '#166534' },
  deceasedTxt: { color: '#991b1b' },
  highlightRow: { flexDirection: 'row', gap: 8, marginVertical: 14 },
  highlightBox: {
    flex: 1,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 10,
    padding: 8,
    alignItems: 'center',
  },
  hLabel: { fontSize: 10, fontWeight: '700', color: '#64748b' },
  hVal: { fontSize: 14, fontWeight: '800', color: '#0f172a', marginTop: 2 },
  detailRow: {
    flexDirection: 'row',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  detailLabel: { width: 116, fontSize: 12, fontWeight: '700', color: '#475569' },
  detailVal: { flex: 1, fontSize: 13, color: '#0f172a' },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  cardTitle: { fontSize: 16, fontWeight: '800', color: '#0f172a' },
  cardSub: { fontSize: 11, color: '#64748b', marginTop: 3, marginBottom: 10 },
  btnGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  toolBtn: {
    width: '48.7%',
    borderRadius: 10,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  waBtn: { backgroundColor: '#16a34a' },
  printBtn: { backgroundColor: '#2563eb' },
  toolBtnTextWhite: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  toolBtnLight: {
    width: '48.7%',
    borderRadius: 10,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  toolBtnTextDark: { color: '#0f172a', fontSize: 12, fontWeight: '700' },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: '#334155', marginTop: 10, marginBottom: 4 },
  input: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 9,
    backgroundColor: '#f8fafc',
    paddingHorizontal: 10,
    height: 40,
    fontSize: 13,
    color: '#0f172a',
  },
  rowGap: { flexDirection: 'row', gap: 10 },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
    paddingVertical: 4,
  },
  saveRow: { flexDirection: 'row', gap: 10, marginTop: 14 },
  saveBtn: { flex: 1, borderRadius: 10, height: 44, alignItems: 'center', justifyContent: 'center' },
  queueBtn: { backgroundColor: '#e2e8f0' },
  queueBtnText: { color: '#0f172a', fontWeight: '700', fontSize: 13 },
  syncSaveBtn: { backgroundColor: '#0f172a' },
  syncSaveText: { color: '#ffffff', fontWeight: '700', fontSize: 13 },
});
