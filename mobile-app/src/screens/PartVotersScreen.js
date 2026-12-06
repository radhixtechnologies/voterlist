import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { searchLocalVoters } from '../db/localDb';
import { getRemotePartVoters } from '../services/apiClient';

export default function PartVotersScreen() {
  const route = useRoute();
  const navigation = useNavigation();
  const { partNumber, boothName, district } = route.params || {};

  const [filterText, setFilterText] = useState('');
  const [voters, setVoters] = useState([]);
  const [total, setTotal] = useState(0);
  const [source, setSource] = useState('LOCAL');
  const [loading, setLoading] = useState(false);

  const loadVoters = useCallback(async () => {
    setLoading(true);
    try {
      const local = await searchLocalVoters({
        partNumber,
        search: filterText,
        limit: 200,
        offset: 0,
      });
      if (local.total > 0 || filterText.trim()) {
        setVoters(local.voters);
        setTotal(local.total);
        setSource('LOCAL');
      } else {
        try {
          const remote = await getRemotePartVoters(partNumber, { limit: 150, district: district || '' });
          setVoters(remote.voters || []);
          setTotal(Number(remote.pagination?.total || (remote.voters || []).length));
          setSource('SERVER');
        } catch {
          setVoters([]);
          setTotal(0);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [partNumber, filterText, district]);

  useFocusEffect(
    useCallback(() => {
      loadVoters();
    }, [loadVoters])
  );

  return (
    <View style={styles.container}>
      <View style={styles.headerBox}>
        <Text style={styles.partTitle}>Part #{partNumber}</Text>
        <Text style={styles.boothTitle} numberOfLines={2}>
          {boothName || 'Polling Station'} {district ? `• ${district}` : ''}
        </Text>
        <View style={styles.searchBar}>
          <Ionicons name="search" size={16} color="#64748b" />
          <TextInput
            style={styles.searchInput}
            placeholder="Filter in this part (Name, EPIC, Serial)"
            placeholderTextColor="#94a3b8"
            value={filterText}
            onChangeText={setFilterText}
          />
          {loading && <ActivityIndicator size="small" color="#2563eb" />}
        </View>
        <Text style={styles.countText}>
          {total.toLocaleString()} voter(s) sorted by Serial No ({source})
        </Text>
      </View>

      <FlatList
        data={voters}
        keyExtractor={item => `${item.id}-${item.epic_number || ''}`}
        contentContainerStyle={styles.listContent}
        renderItem={({ item }) => (
          <TouchableOpacity
            style={styles.card}
            onPress={() => navigation.navigate('VoterDetails', { voterId: item.id, initialVoter: item })}
          >
            <View style={styles.serialPill}>
              <Text style={styles.serialText}>#{item.serial_number ?? '-'}</Text>
            </View>
            <View style={styles.flex1}>
              <Text style={styles.name}>{item.full_name || item.full_name_rom}</Text>
              <Text style={styles.sub}>
                EPIC: {item.epic_number || 'N/A'} • Age {item.age ?? '-'}/{item.gender || '-'}
                {item.house_number ? ` • H.No ${item.house_number}` : ''}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color="#94a3b8" />
          </TouchableOpacity>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9' },
  flex1: { flex: 1 },
  headerBox: {
    backgroundColor: '#ffffff',
    padding: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  partTitle: { fontSize: 16, fontWeight: '800', color: '#0f172a' },
  boothTitle: { fontSize: 12, color: '#475569', marginTop: 2, marginBottom: 10 },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingHorizontal: 10,
    height: 40,
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 13, color: '#0f172a' },
  countText: { fontSize: 11, color: '#64748b', marginTop: 6, fontWeight: '600' },
  listContent: { padding: 12, gap: 8 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#ffffff',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  serialPill: {
    minWidth: 44,
    height: 36,
    borderRadius: 8,
    backgroundColor: '#eff6ff',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  serialText: { fontSize: 13, fontWeight: '800', color: '#1d4ed8' },
  name: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  sub: { fontSize: 11, color: '#64748b', marginTop: 2 },
});
