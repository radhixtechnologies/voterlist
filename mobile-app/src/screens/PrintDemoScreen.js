import React from 'react';
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  exportAndShareVoterPdf,
  printHindiVoterSlip,
  shareTextForBluetoothPrinter,
  shareViaWhatsApp,
} from '../services/slipService';

const DEMO_SAMPLE_VOTER = {
  id: 0,
  epic_number: 'DEMO000123',
  full_name: 'रमेश कुमार शर्मा (डेमो)',
  full_name_rom: 'Ramesh Kumar Sharma (Sample)',
  relative_full_name: 'श्री मोहन लाल शर्मा',
  relation_type: 'पिता',
  mobile: '',
  age: 35,
  gender: 'M',
  house_number: '104',
  village: 'आदर्श नगर, वार्ड 05',
  address: 'House 104, Adarsh Nagar, Ward 05',
  polling_station_name: 'राजकीय मध्य विद्यालय (कमरा सं. 1)',
  part_number: 12,
  serial_number: 45,
  constituency: 'Sample Constituency',
  district: 'पटना',
  state: 'Bihar',
  is_deceased: 0,
  status: 'SAMPLE DEMO',
};

export default function PrintDemoScreen() {
  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.notice}>
        <Ionicons name="information-circle-outline" size={18} color="#1d4ed8" />
        <Text style={styles.noticeText}>
          यह एक डेमो मतदाता पर्ची (Sample Slip) है — प्रिंटर और PDF टेस्ट करने के लिए।
        </Text>
      </View>

      <View style={styles.slipCard}>
        <Text style={styles.slipTitle}>मतदाता सूचना पर्ची (Demo Preview)</Text>
        <Text style={styles.slipSub}>Official Voter Information Slip</Text>

        <View style={styles.pillRow}>
          <View style={styles.pill}>
            <Text style={styles.pillLbl}>भाग सं. (Part)</Text>
            <Text style={styles.pillVal}>{DEMO_SAMPLE_VOTER.part_number}</Text>
          </View>
          <View style={styles.pill}>
            <Text style={styles.pillLbl}>क्रम सं. (Serial)</Text>
            <Text style={styles.pillVal}>{DEMO_SAMPLE_VOTER.serial_number}</Text>
          </View>
          <View style={styles.pill}>
            <Text style={styles.pillLbl}>EPIC</Text>
            <Text style={[styles.pillVal, { fontSize: 12 }]}>{DEMO_SAMPLE_VOTER.epic_number}</Text>
          </View>
        </View>

        <Row lbl="नाम" val={DEMO_SAMPLE_VOTER.full_name} />
        <Row lbl="पिता / संबंधी" val={DEMO_SAMPLE_VOTER.relative_full_name} />
        <Row lbl="आयु / लिंग" val={`${DEMO_SAMPLE_VOTER.age} / ${DEMO_SAMPLE_VOTER.gender}`} />
        <Row lbl="मकान / गाँव" val={`H.No ${DEMO_SAMPLE_VOTER.house_number}, ${DEMO_SAMPLE_VOTER.village}`} />
        <Row lbl="मतदान केंद्र" val={DEMO_SAMPLE_VOTER.polling_station_name} />
        <Row lbl="जिला" val={DEMO_SAMPLE_VOTER.district} />
      </View>

      <View style={styles.actions}>
        <TouchableOpacity
          style={[styles.btn, styles.printBtn]}
          onPress={() => printHindiVoterSlip(DEMO_SAMPLE_VOTER).catch(e => Alert.alert('Print Error', e.message))}
        >
          <Ionicons name="print-outline" size={20} color="#ffffff" />
          <Text style={styles.btnWhite}>Print Hindi Slip (Test Printer)</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.btn, styles.waBtn]}
          onPress={() => shareViaWhatsApp(DEMO_SAMPLE_VOTER).catch(e => Alert.alert('Share Error', e.message))}
        >
          <Ionicons name="logo-whatsapp" size={20} color="#ffffff" />
          <Text style={styles.btnWhite}>WhatsApp Demo Slip</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.btnLight}
          onPress={() => exportAndShareVoterPdf(DEMO_SAMPLE_VOTER).catch(e => Alert.alert('PDF Error', e.message))}
        >
          <Ionicons name="document-outline" size={20} color="#0f172a" />
          <Text style={styles.btnDark}>Export & Share PDF</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.btnLight}
          onPress={() =>
            shareTextForBluetoothPrinter(DEMO_SAMPLE_VOTER).catch(e => Alert.alert('Share Error', e.message))
          }
        >
          <Ionicons name="bluetooth-outline" size={20} color="#0f172a" />
          <Text style={styles.btnDark}>Bluetooth Thermal Text</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

function Row({ lbl, val }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLbl}>{lbl}</Text>
      <Text style={styles.rowVal}>{val}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9' },
  content: { padding: 14, gap: 14 },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#eff6ff',
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#bfdbfe',
  },
  noticeText: { flex: 1, fontSize: 12, color: '#1e40af', fontWeight: '600' },
  slipCard: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 16,
    borderWidth: 2,
    borderColor: '#1e293b',
  },
  slipTitle: { fontSize: 18, fontWeight: '800', color: '#0f172a' },
  slipSub: { fontSize: 12, color: '#64748b', marginBottom: 12 },
  pillRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  pill: {
    flex: 1,
    backgroundColor: '#f1f5f9',
    borderRadius: 8,
    padding: 8,
    alignItems: 'center',
  },
  pillLbl: { fontSize: 10, color: '#64748b', fontWeight: '700' },
  pillVal: { fontSize: 15, fontWeight: '800', color: '#0f172a', marginTop: 2 },
  row: { flexDirection: 'row', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  rowLbl: { width: 100, fontSize: 12, fontWeight: '700', color: '#475569' },
  rowVal: { flex: 1, fontSize: 13, color: '#0f172a', fontWeight: '600' },
  actions: { gap: 10 },
  btn: {
    borderRadius: 10,
    height: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  printBtn: { backgroundColor: '#2563eb' },
  waBtn: { backgroundColor: '#16a34a' },
  btnWhite: { color: '#ffffff', fontSize: 14, fontWeight: '700' },
  btnLight: {
    borderRadius: 10,
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  btnDark: { color: '#0f172a', fontSize: 14, fontWeight: '700' },
});
