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
import { getLocalVillages } from '../db/localDb';

export default function VillageListScreen() {
  const navigation = useNavigation();
  const [search, setSearch] = useState('');
  const [villages, setVillages] = useState([]);
  const [loading, setLoading] = useState(true);

  const loadVillages = useCallback(async () => {
    setLoading(true);
    try {
      setVillages(await getLocalVillages({ search }));
    } finally {
      setLoading(false);
    }
  }, [search]);

  useFocusEffect(
    useCallback(() => {
      loadVillages();
    }, [loadVillages])
  );

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View style={styles.searchBar}>
          <Ionicons name="search" size={18} color="#64748b" />
          <TextInput
            style={styles.searchInput}
            placeholder="गाँव / मोहल्ला / जिला खोजें"
            placeholderTextColor="#94a3b8"
            value={search}
            onChangeText={setSearch}
          />
          {loading && <ActivityIndicator size="small" color="#2563eb" />}
        </View>
      </View>

      <FlatList
        data={villages}
        keyExtractor={(item, idx) => `${item.village}-${idx}`}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => (
          <TouchableOpacity
            style={styles.card}
            onPress={() =>
              navigation.navigate('Search', {
                title: item.village,
                initialVillage: item.village,
              })
            }
          >
            <View style={styles.iconBox}>
              <Ionicons name="home-outline" size={20} color="#2563eb" />
            </View>
            <View style={styles.flex1}>
              <Text style={styles.villageName}>{item.village}</Text>
              {!!item.district && <Text style={styles.district}>{item.district}</Text>}
            </View>
            <Text style={styles.count}>{Number(item.voter_count || 0).toLocaleString()}</Text>
            <Ionicons name="chevron-forward" size={18} color="#94a3b8" />
          </TouchableOpacity>
        )}
        ListEmptyComponent={
          !loading ? (
            <View style={styles.emptyBox}>
              <Ionicons name="map-outline" size={38} color="#cbd5e1" />
              <Text style={styles.emptyText}>
                कोई गाँव/पता रिकॉर्ड नहीं मिला। पहले Central Sync चलाएं।
              </Text>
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
  header: { backgroundColor: '#ffffff', padding: 12, borderBottomWidth: 1, borderBottomColor: '#e2e8f0' },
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
  list: { padding: 12, gap: 8 },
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
  iconBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#eff6ff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  villageName: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  district: { fontSize: 11, color: '#64748b', marginTop: 2 },
  count: { fontSize: 13, fontWeight: '800', color: '#2563eb' },
  emptyBox: { alignItems: 'center', paddingVertical: 48, paddingHorizontal: 24 },
  emptyText: { fontSize: 13, color: '#64748b', textAlign: 'center', marginTop: 10 },
});
