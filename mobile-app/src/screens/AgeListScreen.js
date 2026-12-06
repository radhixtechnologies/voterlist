import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { getLocalAgeBracketsSummary } from '../db/localDb';

const BRACKETS = [
  { key: 'g18_25', label: '18 – 25 वर्ष (Youth)', min: 18, max: 25, color: '#10b981' },
  { key: 'g26_35', label: '26 – 35 वर्ष', min: 26, max: 35, color: '#2563eb' },
  { key: 'g36_45', label: '36 – 45 वर्ष', min: 36, max: 45, color: '#6366f1' },
  { key: 'g46_60', label: '46 – 60 वर्ष', min: 46, max: 60, color: '#f59e0b' },
  { key: 'g61_plus', label: '61+ वर्ष (Senior)', min: 61, max: 130, color: '#785546' },
];

export default function AgeListScreen() {
  const navigation = useNavigation();
  const [summary, setSummary] = useState(null);
  const [minAge, setMinAge] = useState('');
  const [maxAge, setMaxAge] = useState('');
  const [loading, setLoading] = useState(true);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    try {
      setSummary(await getLocalAgeBracketsSummary());
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadSummary();
    }, [loadSummary])
  );

  function openCustomRange() {
    if (!minAge.trim() && !maxAge.trim()) {
      Alert.alert('आयु दर्ज करें', 'कम से कम न्यूनतम या अधिकतम आयु दर्ज करें।');
      return;
    }
    navigation.navigate('Search', {
      title: `आयु: ${minAge || '18'} – ${maxAge || '100+'} वर्ष`,
      initialMinAge: minAge.trim(),
      initialMaxAge: maxAge.trim(),
    });
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.card}>
        <Text style={styles.title}>आयु वर्ग के अनुसार मतदाता सूची</Text>
        <Text style={styles.sub}>किसी भी आयु वर्ग को चुनकर उस वर्ग के सभी मतदाता देखें।</Text>

        {loading ? (
          <ActivityIndicator size="small" color="#2563eb" style={{ marginVertical: 20 }} />
        ) : (
          <View style={styles.bracketList}>
            {BRACKETS.map(b => (
              <TouchableOpacity
                key={b.key}
                style={styles.bracketCard}
                onPress={() =>
                  navigation.navigate('Search', {
                    title: b.label,
                    initialMinAge: String(b.min),
                    initialMaxAge: String(b.max),
                  })
                }
              >
                <View style={[styles.dot, { backgroundColor: b.color }]} />
                <Text style={styles.bracketLbl}>{b.label}</Text>
                <Text style={styles.bracketCount}>{Number(summary?.[b.key] || 0).toLocaleString()}</Text>
                <Ionicons name="chevron-forward" size={18} color="#94a3b8" />
              </TouchableOpacity>
            ))}
          </View>
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.title}>कस्टम आयु सीमा (Custom Age Filter)</Text>
        <View style={styles.rowGap}>
          <TextInput
            style={[styles.input, styles.flex1]}
            placeholder="न्यूनतम आयु (जैसे 18)"
            placeholderTextColor="#94a3b8"
            keyboardType="numeric"
            value={minAge}
            onChangeText={setMinAge}
          />
          <TextInput
            style={[styles.input, styles.flex1]}
            placeholder="अधिकतम आयु (जैसे 30)"
            placeholderTextColor="#94a3b8"
            keyboardType="numeric"
            value={maxAge}
            onChangeText={setMaxAge}
          />
        </View>
        <TouchableOpacity style={styles.applyBtn} onPress={openCustomRange}>
          <Ionicons name="search" size={18} color="#ffffff" />
          <Text style={styles.applyText}>मतदाता सूची देखें</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9' },
  content: { padding: 14, gap: 14 },
  flex1: { flex: 1 },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  title: { fontSize: 16, fontWeight: '800', color: '#0f172a' },
  sub: { fontSize: 12, color: '#64748b', marginTop: 2, marginBottom: 12 },
  bracketList: { gap: 8 },
  bracketCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#f8fafc',
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  dot: { width: 12, height: 12, borderRadius: 6 },
  bracketLbl: { flex: 1, fontSize: 14, fontWeight: '700', color: '#0f172a' },
  bracketCount: { fontSize: 14, fontWeight: '800', color: '#2563eb' },
  rowGap: { flexDirection: 'row', gap: 10, marginTop: 12 },
  input: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    backgroundColor: '#f8fafc',
    paddingHorizontal: 10,
    height: 42,
    fontSize: 13,
    color: '#0f172a',
  },
  applyBtn: {
    marginTop: 12,
    backgroundColor: '#2563eb',
    borderRadius: 10,
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  applyText: { color: '#ffffff', fontSize: 14, fontWeight: '700' },
});
