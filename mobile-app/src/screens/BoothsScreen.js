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
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { getLocalParts } from '../db/localDb';
import { getRemoteParts } from '../services/apiClient';

export default function BoothsScreen() {
  const navigation = useNavigation();
  const [search, setSearch] = useState('');
  const [parts, setParts] = useState([]);
  const [source, setSource] = useState('LOCAL');
  const [loading, setLoading] = useState(false);

  const loadParts = useCallback(async () => {
    setLoading(true);
    try {
      const localRows = await getLocalParts({ search });
      if (localRows.length > 0) {
        setParts(localRows);
        setSource('LOCAL');
      } else {
        try {
          const remote = await getRemoteParts({ search, limit: 150 });
          setParts(remote.parts || []);
          setSource('SERVER');
        } catch {
          setParts([]);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [search]);

  useFocusEffect(
    useCallback(() => {
      loadParts();
    }, [loadParts])
  );

  function renderPart({ item }) {
    return (
      <TouchableOpacity
        style={styles.card}
        onPress={() =>
          navigation.navigate('PartVoters', {
            partNumber: item.part_number,
            boothName: item.polling_station_name,
            district: item.district,
          })
        }
      >
        <View style={styles.partCircle}>
          <Text style={styles.partNum}>{item.part_number}</Text>
          <Text style={styles.partLbl}>PART</Text>
        </View>
        <View style={styles.flex1}>
          <Text style={styles.boothName} numberOfLines={2}>
            {item.polling_station_name || `Part ${item.part_number} Polling Station`}
          </Text>
          <Text style={styles.locationText} numberOfLines={1}>
            {[item.constituency, item.district].filter(Boolean).join(' • ') || 'Authorized Roll'}
          </Text>
        </View>
        <View style={styles.countWrap}>
          <Text style={styles.countVal}>{Number(item.voter_count || 0).toLocaleString()}</Text>
          <Text style={styles.countLbl}>Voters</Text>
        </View>
      </TouchableOpacity>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.headerPanel}>
        <View style={styles.searchBar}>
          <Ionicons name="search" size={18} color="#64748b" />
          <TextInput
            style={styles.searchInput}
            placeholder="Filter by Part No, Polling Station or District"
            placeholderTextColor="#94a3b8"
            value={search}
            onChangeText={setSearch}
          />
          {loading && <ActivityIndicator size="small" color="#2563eb" />}
        </View>
        <Text style={styles.sourceNote}>
          {parts.length} Part(s) loaded ({source === 'LOCAL' ? 'Offline SQLite' : 'Central Server'})
        </Text>
      </View>

      <FlatList
        data={parts}
        keyExtractor={item => String(item.part_number)}
        renderItem={renderPart}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          !loading ? (
            <View style={styles.emptyBox}>
              <Ionicons name="business-outline" size={38} color="#cbd5e1" />
              <Text style={styles.emptyText}>कोई बूथ / भाग रिकॉर्ड नहीं मिला। पहले Central Sync चलाएं।</Text>
              <TouchableOpacity
                style={{
                  marginTop: 12,
                  backgroundColor: '#2563eb',
                  paddingHorizontal: 16,
                  paddingVertical: 10,
                  borderRadius: 10,
                }}
                onPress={() => navigation.navigate('Sync')}
              >
                <Text style={{ color: '#ffffff', fontWeight: '700', fontSize: 13 }}>Open Central Sync</Text>
              </TouchableOpacity>
            </View>
          ) : null
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9' },
  flex1: { flex: 1 },
  headerPanel: {
    backgroundColor: '#ffffff',
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingHorizontal: 10,
    height: 42,
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 14, color: '#0f172a' },
  sourceNote: { fontSize: 11, color: '#64748b', marginTop: 6, fontWeight: '600' },
  listContent: { padding: 12, gap: 10 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  partCircle: {
    width: 52,
    height: 52,
    borderRadius: 12,
    backgroundColor: '#0f172a',
    alignItems: 'center',
    justifyContent: 'center',
  },
  partNum: { color: '#ffffff', fontSize: 16, fontWeight: '800' },
  partLbl: { color: '#94a3b8', fontSize: 9, fontWeight: '700' },
  boothName: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  locationText: { fontSize: 12, color: '#64748b', marginTop: 2 },
  countWrap: { alignItems: 'flex-end', minWidth: 50 },
  countVal: { fontSize: 15, fontWeight: '800', color: '#2563eb' },
  countLbl: { fontSize: 10, color: '#64748b' },
  emptyBox: { alignItems: 'center', paddingVertical: 48 },
  emptyText: { fontSize: 14, color: '#64748b', marginTop: 8 },
});
