import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { getLocalParts, getLocalSurnames } from '../db/localDb';

export default function SurnameListScreen() {
  const route = useRoute();
  const navigation = useNavigation();
  const boothMode = Boolean(route.params?.boothMode);

  const [selectedPart, setSelectedPart] = useState(route.params?.partNumber ?? null);
  const [parts, setParts] = useState([]);
  const [search, setSearch] = useState('');
  const [surnames, setSurnames] = useState([]);
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [partRows, surnameRows] = await Promise.all([
        boothMode ? getLocalParts() : Promise.resolve([]),
        getLocalSurnames({ partNumber: selectedPart, search }),
      ]);
      if (boothMode) setParts(partRows);
      setSurnames(surnameRows);
    } finally {
      setLoading(false);
    }
  }, [boothMode, selectedPart, search]);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  return (
    <View style={styles.container}>
      <View style={styles.topCard}>
        {boothMode && (
          <View style={styles.boothPickerWrap}>
            <Text style={styles.pickerLbl}>बूथ चुनें (Select Part / Booth):</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.partChips}>
              <TouchableOpacity
                style={[styles.partChip, selectedPart === null && styles.partChipActive]}
                onPress={() => setSelectedPart(null)}
              >
                <Text style={[styles.partChipText, selectedPart === null && styles.partChipTextActive]}>
                  सभी बूथ (All)
                </Text>
              </TouchableOpacity>
              {parts.map(p => (
                <TouchableOpacity
                  key={String(p.part_number)}
                  style={[styles.partChip, selectedPart === p.part_number && styles.partChipActive]}
                  onPress={() => setSelectedPart(p.part_number)}
                >
                  <Text
                    style={[
                      styles.partChipText,
                      selectedPart === p.part_number && styles.partChipTextActive,
                    ]}
                  >
                    Part {p.part_number} ({p.voter_count})
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        )}

        <View style={styles.searchBar}>
          <Ionicons name="search" size={18} color="#64748b" />
          <TextInput
            style={styles.searchInput}
            placeholder="उपनाम खोजें / Search Surname"
            placeholderTextColor="#94a3b8"
            value={search}
            onChangeText={setSearch}
          />
          {loading && <ActivityIndicator size="small" color="#2563eb" />}
        </View>
      </View>

      <FlatList
        data={surnames}
        keyExtractor={(item, idx) => `${item.surname}-${idx}`}
        contentContainerStyle={styles.listContent}
        renderItem={({ item }) => (
          <TouchableOpacity
            style={styles.rowCard}
            onPress={() =>
              navigation.navigate('Search', {
                title: `${item.surname}${selectedPart ? ` • Part ${selectedPart}` : ''}`,
                initialSurname: item.surname,
                initialPartNumber: selectedPart !== null ? String(selectedPart) : '',
              })
            }
          >
            <View style={styles.flex1}>
              <Text style={styles.surname}>{item.surname}</Text>
              {!!item.surname_rom && item.surname_rom !== item.surname && (
                <Text style={styles.rom}>{item.surname_rom}</Text>
              )}
            </View>
            <View style={styles.countBadge}>
              <Text style={styles.countText}>{Number(item.count || 0).toLocaleString()}</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color="#94a3b8" />
          </TouchableOpacity>
        )}
        ListEmptyComponent={
          !loading ? (
            <View style={styles.emptyBox}>
              <Ionicons name="people-outline" size={38} color="#cbd5e1" />
              <Text style={styles.emptyText}>
                कोई उपनाम रिकॉर्ड नहीं मिला। पहले Central Sync चलाएं।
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
  topCard: {
    backgroundColor: '#ffffff',
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    gap: 10,
  },
  boothPickerWrap: { gap: 6 },
  pickerLbl: { fontSize: 12, fontWeight: '700', color: '#334155' },
  partChips: { gap: 6, paddingVertical: 2 },
  partChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  partChipActive: { backgroundColor: '#2563eb', borderColor: '#2563eb' },
  partChipText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  partChipTextActive: { color: '#ffffff' },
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
  listContent: { padding: 12, gap: 8 },
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#ffffff',
    padding: 13,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  surname: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  rom: { fontSize: 12, color: '#64748b', marginTop: 1 },
  countBadge: {
    backgroundColor: '#eff6ff',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  countText: { fontSize: 13, fontWeight: '800', color: '#1d4ed8' },
  emptyBox: { alignItems: 'center', paddingVertical: 48, paddingHorizontal: 24 },
  emptyText: { fontSize: 13, color: '#64748b', textAlign: 'center', marginTop: 10 },
});
