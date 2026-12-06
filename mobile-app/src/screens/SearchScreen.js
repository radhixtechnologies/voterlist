import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { searchLocalVoters } from '../db/localDb';
import { searchRemoteVoters } from '../services/apiClient';
import { useAuth } from '../context/AuthContext';

export default function SearchScreen() {
  const navigation = useNavigation();
  const route = useRoute();
  const { isAuthenticated } = useAuth();
  const params = route.params || {};

  const [mode, setMode] = useState('OFFLINE'); // 'OFFLINE' | 'ONLINE'
  const [queryText, setQueryText] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [partNumber, setPartNumber] = useState(params.initialPartNumber || '');
  const [surname, setSurname] = useState(params.initialSurname || '');
  const [village, setVillage] = useState(params.initialVillage || '');
  const [houseNumber, setHouseNumber] = useState(params.initialHouseNumber || '');
  const [district, setDistrict] = useState(params.initialDistrict || '');
  const [minAge, setMinAge] = useState(params.initialMinAge || '');
  const [maxAge, setMaxAge] = useState(params.initialMaxAge || '');
  const [onlyWithMobile, setOnlyWithMobile] = useState(Boolean(params.onlyWithMobile));

  const [voters, setVoters] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const PAGE_SIZE = 30;

  useEffect(() => {
    if (params.title) {
      navigation.setOptions({ title: params.title });
    }
  }, [navigation, params.title]);

  const runSearch = useCallback(
    async (targetPage = 1, append = false) => {
      setLoading(true);
      setError('');
      try {
        if (mode === 'OFFLINE') {
          const offset = (targetPage - 1) * PAGE_SIZE;
          const res = await searchLocalVoters({
            search: queryText,
            partNumber,
            surname,
            village,
            houseNumber,
            district,
            minAge,
            maxAge,
            onlyWithMobile,
            limit: PAGE_SIZE,
            offset,
          });
          setVoters(prev => (append ? [...prev, ...res.voters] : res.voters));
          setTotal(res.total);
          setPage(targetPage);
        } else {
          if (!isAuthenticated) {
            setVoters([]);
            setTotal(0);
            setError('Live Central API search ke liye pehle Sync / Staff Login karein.');
            return;
          }
          const res = await searchRemoteVoters({
            q: queryText,
            partNumber,
            surname,
            village,
            houseNumber,
            district,
            page: targetPage,
            limit: PAGE_SIZE,
          });
          const rows = res.voters || [];
          setVoters(prev => (append ? [...prev, ...rows] : rows));
          setTotal(Number(res.pagination?.total || rows.length));
          setPage(targetPage);
        }
      } catch (err) {
        setError(err.message || 'Search failed');
      } finally {
        setLoading(false);
      }
    },
    [
      mode,
      queryText,
      partNumber,
      surname,
      village,
      houseNumber,
      district,
      minAge,
      maxAge,
      onlyWithMobile,
      isAuthenticated,
    ]
  );

  useEffect(() => {
    runSearch(1, false);
  }, [runSearch]);

  function clearFilters() {
    setQueryText('');
    setPartNumber('');
    setSurname('');
    setVillage('');
    setHouseNumber('');
    setDistrict('');
    setMinAge('');
    setMaxAge('');
    setOnlyWithMobile(false);
  }

  function renderVoter({ item }) {
    const isDeceased = Boolean(item.is_deceased) || item.status === 'DECEASED';
    return (
      <TouchableOpacity
        style={styles.card}
        onPress={() => navigation.navigate('VoterDetails', { voterId: item.id, initialVoter: item })}
      >
        <View style={styles.cardTop}>
          <View style={styles.flex1}>
            <Text style={styles.name}>{item.full_name || item.full_name_rom}</Text>
            {!!item.full_name_rom && item.full_name_rom !== item.full_name && (
              <Text style={styles.romName}>{item.full_name_rom}</Text>
            )}
          </View>
          <View style={[styles.badge, isDeceased && styles.deceasedBadge]}>
            <Text style={[styles.badgeText, isDeceased && styles.deceasedText]}>
              {item.epic_number || 'NO EPIC'}
            </Text>
          </View>
        </View>

        <Text style={styles.meta}>
          {item.relative_full_name ? `Rel (${item.relation_type || 'RLN'}): ${item.relative_full_name}  •  ` : ''}
          Age {item.age ?? '-'} / {item.gender || '-'}
          {item.mobile ? `  •  📞 ${item.mobile}` : ''}
        </Text>

        <View style={styles.pills}>
          <View style={styles.pill}>
            <Text style={styles.pillText}>Part {item.part_number ?? '-'}</Text>
          </View>
          <View style={styles.pill}>
            <Text style={styles.pillText}>Serial {item.serial_number ?? '-'}</Text>
          </View>
          {!!item.house_number && (
            <View style={styles.pill}>
              <Text style={styles.pillText}>H.No {item.house_number}</Text>
            </View>
          )}
          {isDeceased && (
            <View style={[styles.pill, styles.deceasedBadge]}>
              <Text style={[styles.pillText, styles.deceasedText]}>DECEASED</Text>
            </View>
          )}
        </View>

        <Text style={styles.boothText} numberOfLines={1}>
          {item.polling_station_name || item.village || item.district || 'Booth N/A'}
        </Text>
      </TouchableOpacity>
    );
  }

  const hasPresetFilters =
    Boolean(partNumber || surname || village || houseNumber || district || minAge || maxAge || onlyWithMobile);

  return (
    <View style={styles.container}>
      <View style={styles.topPanel}>
        <View style={styles.modeRow}>
          <TouchableOpacity
            style={[styles.modeBtn, mode === 'OFFLINE' && styles.modeBtnActive]}
            onPress={() => setMode('OFFLINE')}
          >
            <Ionicons name="phone-portrait-outline" size={14} color={mode === 'OFFLINE' ? '#ffffff' : '#475569'} />
            <Text style={[styles.modeText, mode === 'OFFLINE' && styles.modeTextActive]}>
              Offline SQLite
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.modeBtn, mode === 'ONLINE' && styles.modeBtnActive]}
            onPress={() => setMode('ONLINE')}
          >
            <Ionicons name="cloud-outline" size={14} color={mode === 'ONLINE' ? '#ffffff' : '#475569'} />
            <Text style={[styles.modeText, mode === 'ONLINE' && styles.modeTextActive]}>
              Live Central API
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.searchBar}>
          <Ionicons name="search" size={18} color="#64748b" />
          <TextInput
            style={styles.searchInput}
            placeholder="नाम / EPIC / मोबाइल / भाग / क्रम / गाँव"
            placeholderTextColor="#94a3b8"
            value={queryText}
            onChangeText={setQueryText}
            onSubmitEditing={() => runSearch(1, false)}
            returnKeyType="search"
          />
          {!!queryText && (
            <TouchableOpacity onPress={() => setQueryText('')}>
              <Ionicons name="close-circle" size={18} color="#94a3b8" />
            </TouchableOpacity>
          )}
          <TouchableOpacity onPress={() => setShowFilters(f => !f)} style={styles.filterToggle}>
            <Ionicons name="options-outline" size={18} color={showFilters || hasPresetFilters ? '#2563eb' : '#475569'} />
          </TouchableOpacity>
        </View>

        {hasPresetFilters && (
          <View style={styles.activeChipsRow}>
            {!!surname && (
              <TouchableOpacity style={styles.activeChip} onPress={() => setSurname('')}>
                <Text style={styles.activeChipText}>उपनाम: {surname} ×</Text>
              </TouchableOpacity>
            )}
            {!!partNumber && (
              <TouchableOpacity style={styles.activeChip} onPress={() => setPartNumber('')}>
                <Text style={styles.activeChipText}>Part: {partNumber} ×</Text>
              </TouchableOpacity>
            )}
            {!!village && (
              <TouchableOpacity style={styles.activeChip} onPress={() => setVillage('')}>
                <Text style={styles.activeChipText}>गाँव: {village} ×</Text>
              </TouchableOpacity>
            )}
            {!!(minAge || maxAge) && (
              <TouchableOpacity
                style={styles.activeChip}
                onPress={() => {
                  setMinAge('');
                  setMaxAge('');
                }}
              >
                <Text style={styles.activeChipText}>आयु: {minAge || '0'}-{maxAge || '100+'} ×</Text>
              </TouchableOpacity>
            )}
            {onlyWithMobile && (
              <TouchableOpacity style={styles.activeChip} onPress={() => setOnlyWithMobile(false)}>
                <Text style={styles.activeChipText}>Updated Mobile ×</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {showFilters && (
          <View style={styles.filtersBox}>
            <View style={styles.filterRow}>
              <TextInput
                style={[styles.filterInput, styles.flex1]}
                placeholder="Part No"
                placeholderTextColor="#94a3b8"
                keyboardType="numeric"
                value={partNumber}
                onChangeText={setPartNumber}
              />
              <TextInput
                style={[styles.filterInput, styles.flex1]}
                placeholder="Surname"
                placeholderTextColor="#94a3b8"
                value={surname}
                onChangeText={setSurname}
              />
              <TextInput
                style={[styles.filterInput, styles.flex1]}
                placeholder="House No"
                placeholderTextColor="#94a3b8"
                value={houseNumber}
                onChangeText={setHouseNumber}
              />
            </View>
            <View style={styles.filterRow}>
              <TextInput
                style={[styles.filterInput, styles.flex1]}
                placeholder="Village"
                placeholderTextColor="#94a3b8"
                value={village}
                onChangeText={setVillage}
              />
              <TextInput
                style={[styles.filterInput, styles.flex1]}
                placeholder="District"
                placeholderTextColor="#94a3b8"
                value={district}
                onChangeText={setDistrict}
              />
              <TouchableOpacity onPress={clearFilters} style={styles.clearBtn}>
                <Text style={styles.clearBtnText}>Reset</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        <View style={styles.countBar}>
          <Text style={styles.countText}>
            Showing {voters.length} of {total.toLocaleString()} record(s) ({mode})
          </Text>
          {loading && <ActivityIndicator size="small" color="#2563eb" />}
        </View>

        {!!error && <Text style={styles.errorText}>{error}</Text>}
      </View>

      <FlatList
        data={voters}
        keyExtractor={item => `${item.id}-${item.epic_number || ''}`}
        renderItem={renderVoter}
        contentContainerStyle={styles.listContent}
        onEndReached={() => {
          if (!loading && voters.length < total) {
            runSearch(page + 1, true);
          }
        }}
        onEndReachedThreshold={0.4}
        ListEmptyComponent={
          !loading ? (
            <View style={styles.emptyBox}>
              <Ionicons name="cloud-download-outline" size={42} color="#cbd5e1" />
              <Text style={styles.emptyTitle}>कोई मतदाता रिकॉर्ड नहीं मिला</Text>
              <Text style={styles.emptySub}>
                {!isAuthenticated
                  ? 'ऑफ़लाइन या सेंट्रल मतदाता सूची देखने के लिए Central Sync से स्टाफ कनेक्शन जोड़ें।'
                  : 'कृपया खोज शब्द बदलें या पहले Central Sync चलाएं।'}
              </Text>
              <TouchableOpacity
                style={styles.syncNowCta}
                onPress={() => navigation.navigate('Sync')}
              >
                <Ionicons name="sync-outline" size={16} color="#ffffff" />
                <Text style={styles.syncNowCtaText}>Open Central Sync</Text>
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
  topPanel: {
    backgroundColor: '#ffffff',
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  modeRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  modeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: '#f1f5f9',
  },
  modeBtnActive: { backgroundColor: '#0f172a' },
  modeText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  modeTextActive: { color: '#ffffff' },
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
  filterToggle: { padding: 4 },
  activeChipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  activeChip: {
    backgroundColor: '#dbeafe',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  activeChipText: { fontSize: 11, fontWeight: '700', color: '#1d4ed8' },
  filtersBox: { marginTop: 8, gap: 6 },
  filterRow: { flexDirection: 'row', gap: 6 },
  filterInput: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    backgroundColor: '#ffffff',
    paddingHorizontal: 8,
    height: 36,
    fontSize: 12,
    color: '#0f172a',
  },
  clearBtn: {
    backgroundColor: '#e2e8f0',
    borderRadius: 8,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  clearBtnText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  countBar: {
    marginTop: 8,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  countText: { fontSize: 11, fontWeight: '600', color: '#64748b' },
  errorText: { marginTop: 6, color: '#dc2626', fontSize: 12, fontWeight: '600' },
  listContent: { padding: 12, gap: 10 },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 13,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  name: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  romName: { fontSize: 12, color: '#475569', marginTop: 1 },
  badge: {
    backgroundColor: '#dbeafe',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  badgeText: { fontSize: 11, fontWeight: '700', color: '#1d4ed8' },
  deceasedBadge: { backgroundColor: '#fee2e2' },
  deceasedText: { color: '#991b1b' },
  meta: { fontSize: 12, color: '#475569', marginTop: 6 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  pill: { backgroundColor: '#f1f5f9', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  pillText: { fontSize: 11, fontWeight: '600', color: '#334155' },
  boothText: { fontSize: 11, color: '#64748b', marginTop: 8 },
  emptyBox: { alignItems: 'center', paddingVertical: 48, paddingHorizontal: 24 },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: '#334155', marginTop: 10 },
  emptySub: { fontSize: 12, color: '#64748b', textAlign: 'center', marginTop: 4 },
  syncNowCta: {
    marginTop: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#2563eb',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
  },
  syncNowCtaText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
});
