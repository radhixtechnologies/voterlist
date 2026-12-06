import React, { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { getLocalBoothAgeAndSurnameSummary } from '../db/localDb';

export default function AnalyticsScreen() {
  const navigation = useNavigation();
  const [summary, setSummary] = useState({ ageGroups: [], topSurnames: [] });
  const [loading, setLoading] = useState(true);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getLocalBoothAgeAndSurnameSummary();
      setSummary(data);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadAnalytics();
    }, [loadAnalytics])
  );

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#2563eb" />
      </View>
    );
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.card}>
        <Text style={styles.title}>Booth-Wise Age Bracket Summary</Text>
        <Text style={styles.sub}>
          Non-political administrative electoral roll distribution from synced device records.
        </Text>

        {summary.ageGroups.length === 0 ? (
          <Text style={styles.emptyText}>No local synced records yet. Run Sync first.</Text>
        ) : (
          summary.ageGroups.map(row => (
            <TouchableOpacity
              key={String(row.part_number)}
              style={styles.boothRow}
              onPress={() =>
                navigation.navigate('PartVoters', {
                  partNumber: row.part_number,
                  boothName: row.booth_name,
                })
              }
            >
              <View style={styles.boothHeader}>
                <Text style={styles.boothTitle}>
                  Part {row.part_number} {row.booth_name ? `• ${row.booth_name}` : ''}
                </Text>
                <Text style={styles.totalPill}>{row.total} Voters</Text>
              </View>
              <View style={styles.ageGrid}>
                <AgeChip label="18-25" val={row.g18_25} />
                <AgeChip label="26-35" val={row.g26_35} />
                <AgeChip label="36-45" val={row.g36_45} />
                <AgeChip label="46-60" val={row.g46_60} />
                <AgeChip label="61+" val={row.g61_plus} />
              </View>
            </TouchableOpacity>
          ))
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.title}>Top Family / Surname Counts</Text>
        <Text style={styles.sub}>
          For electoral roll deduplication and household administrative verification only.
        </Text>

        {summary.topSurnames.length === 0 ? (
          <Text style={styles.emptyText}>No surname entries available locally.</Text>
        ) : (
          summary.topSurnames.map((item, idx) => (
            <View key={`${item.surname}-${idx}`} style={styles.surnameRow}>
              <Text style={styles.surnameText}>
                {idx + 1}. {item.surname}
              </Text>
              <Text style={styles.surnameCount}>{item.count}</Text>
            </View>
          ))
        )}
      </View>
    </ScrollView>
  );
}

function AgeChip({ label, val }) {
  return (
    <View style={styles.chip}>
      <Text style={styles.chipLbl}>{label}</Text>
      <Text style={styles.chipVal}>{val || 0}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9' },
  content: { padding: 14, gap: 14, paddingBottom: 32 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  title: { fontSize: 16, fontWeight: '800', color: '#0f172a' },
  sub: { fontSize: 11, color: '#64748b', marginTop: 2, marginBottom: 12 },
  emptyText: { fontSize: 12, color: '#64748b' },
  boothRow: {
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  boothHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  boothTitle: { flex: 1, fontSize: 13, fontWeight: '700', color: '#0f172a' },
  totalPill: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1d4ed8',
    backgroundColor: '#eff6ff',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  ageGrid: { flexDirection: 'row', gap: 6, marginTop: 8 },
  chip: {
    flex: 1,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 8,
    paddingVertical: 6,
    alignItems: 'center',
  },
  chipLbl: { fontSize: 10, color: '#64748b', fontWeight: '700' },
  chipVal: { fontSize: 12, color: '#0f172a', fontWeight: '800', marginTop: 1 },
  surnameRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  surnameText: { fontSize: 13, fontWeight: '600', color: '#0f172a' },
  surnameCount: { fontSize: 13, fontWeight: '800', color: '#2563eb' },
});
