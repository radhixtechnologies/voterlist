import React, { useCallback, useState } from 'react';
import {
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { getLocalStats } from '../db/localDb';

const GRID_ROWS = [
  [
    {
      key: 'name',
      label: 'नाम अनुसार सूची',
      icon: 'person',
      color: '#059669',
      route: 'Search',
      params: { title: 'नाम अनुसार सूची' },
    },
    {
      key: 'booth',
      label: 'बूथ अनुसार सूची',
      icon: 'flag',
      color: '#f97316',
      route: 'Booths',
      params: { title: 'बूथ अनुसार सूची' },
    },
    {
      key: 'surname',
      label: 'उपनाम अनुसार सूची',
      icon: 'people',
      color: '#f59e0b',
      route: 'SurnameList',
      params: { title: 'उपनाम अनुसार सूची', boothMode: false },
    },
  ],
  [
    {
      key: 'booth_surname',
      label: 'बूथ अनुसार उपनाम सूची',
      icon: 'list',
      color: '#2563eb',
      route: 'SurnameList',
      params: { title: 'बूथ अनुसार उपनाम सूची', boothMode: true },
    },
    {
      key: 'age',
      label: 'आयु अनुसार सूची',
      icon: 'calendar',
      color: '#2563eb',
      route: 'AgeList',
      params: { title: 'आयु अनुसार सूची' },
    },
    {
      key: 'booth_age',
      label: 'बूथ अनुसार आयु सूची',
      icon: 'bar-chart',
      color: '#2563eb',
      route: 'Analytics',
      params: { title: 'बूथ अनुसार आयु सूची' },
    },
  ],
  [
    {
      key: 'village',
      label: 'गाँव / घर सूची',
      icon: 'home',
      color: '#2563eb',
      route: 'VillageList',
      params: { title: 'गाँव / घर सूची' },
    },
    {
      key: 'mobile',
      label: 'Updated Mobile',
      icon: 'phone-portrait',
      color: '#9333ea',
      route: 'Search',
      params: { title: 'Updated Mobile', onlyWithMobile: true },
    },
    {
      key: 'epic',
      label: 'EPIC / पहचान खोज',
      icon: 'card',
      color: '#eab308',
      route: 'Search',
      params: { title: 'EPIC / पहचान खोज' },
    },
  ],
];

export default function HomeScreen() {
  const navigation = useNavigation();
  const { isAuthenticated, user } = useAuth();
  const [stats, setStats] = useState({
    totalVoters: 0,
    totalParts: 0,
    pendingCorrections: 0,
    localVersion: 0,
  });

  useFocusEffect(
    useCallback(() => {
      getLocalStats().then(setStats).catch(() => {});
    }, [])
  );

  return (
    <SafeAreaView style={styles.safeArea}>
      {/* Clean Top Bar matching reference app */}
      <View style={styles.topBar}>
        <Text style={styles.topTitle}>Voter List</Text>
        <TouchableOpacity
          style={styles.syncChip}
          onPress={() => navigation.navigate('Sync')}
        >
          <View
            style={[
              styles.statusDot,
              isAuthenticated ? styles.dotConnected : styles.dotPending,
            ]}
          />
          <Text style={styles.syncChipText}>
            {isAuthenticated
              ? `${stats.totalVoters.toLocaleString()} • Sync`
              : 'Sync / Login'}
          </Text>
          <Ionicons name="sync-outline" size={14} color="#1e293b" />
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Non-political Golden Civic Header Banner */}
        <View style={styles.banner}>
          <View style={styles.bannerBadge}>
            <Ionicons name="shield-checkmark" size={24} color="#854d0e" />
          </View>
          <View style={styles.bannerTextWrap}>
            <Text style={styles.bannerTitle}>मतदाता सूची एवं प्रबंधन पोर्टल</Text>
            <Text style={styles.bannerSub}>
              {stats.totalVoters > 0
                ? `${stats.totalVoters.toLocaleString()} मतदाता • ${stats.totalParts} बूथ (v${stats.localVersion})`
                : isAuthenticated
                  ? `${user?.name || 'Staff'} • डेटा सिंक करने के लिए Sync चुनें`
                  : 'CivicPulse • ऑफलाइन एवं सेंट्रल डेटाबेस ऐप'}
            </Text>
          </View>
        </View>

        {/* 3x3 Colorful Icon Tiles matching reference layout */}
        <View style={styles.gridWrap}>
          {GRID_ROWS.map((row, rIdx) => (
            <View key={rIdx} style={styles.gridRow}>
              {row.map(tile => (
                <TouchableOpacity
                  key={tile.key}
                  activeOpacity={0.85}
                  style={[styles.tile, { backgroundColor: tile.color }]}
                  onPress={() => navigation.navigate(tile.route, tile.params)}
                >
                  <Ionicons name={tile.icon} size={36} color="#ffffff" />
                  <Text style={styles.tileLabel} numberOfLines={2}>
                    {tile.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          ))}
        </View>

        {/* Bottom 2 Brown Utility Tiles matching reference */}
        <View style={styles.bottomRow}>
          <TouchableOpacity
            activeOpacity={0.85}
            style={[styles.tile, styles.brownTile]}
            onPress={() => navigation.navigate('Sync')}
          >
            {stats.pendingCorrections > 0 && (
              <View style={styles.countBubble}>
                <Text style={styles.countBubbleText}>{stats.pendingCorrections}</Text>
              </View>
            )}
            <Ionicons name="cloud-download" size={34} color="#ffffff" />
            <Text style={styles.tileLabel}>Central Sync</Text>
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.85}
            style={[styles.tile, styles.brownTile]}
            onPress={() => navigation.navigate('PrintDemo')}
          >
            <Ionicons name="print" size={34} color="#ffffff" />
            <Text style={styles.tileLabel}>Print Demo</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* Bottom Floating Blue Pill matching reference */}
      <View style={styles.footerBar}>
        <TouchableOpacity
          activeOpacity={0.9}
          style={styles.bottomPill}
          onPress={() =>
            navigation.navigate('Search', { title: 'मतदाता सूची (Voter List)' })
          }
        >
          <Ionicons name="people" size={18} color="#ffffff" />
          <Text style={styles.bottomPillText}>Voter List</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#ffffff' },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  topTitle: { fontSize: 20, fontWeight: '700', color: '#0f172a' },
  syncChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#f1f5f9',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  dotConnected: { backgroundColor: '#16a34a' },
  dotPending: { backgroundColor: '#f59e0b' },
  syncChipText: { fontSize: 12, fontWeight: '700', color: '#1e293b' },
  scroll: { flex: 1, backgroundColor: '#f8fafc' },
  scrollContent: { paddingBottom: 92 },
  banner: {
    backgroundColor: '#fde047',
    borderBottomWidth: 2,
    borderBottomColor: '#eab308',
    paddingHorizontal: 16,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 18,
  },
  bannerBadge: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#fef9c3',
    borderWidth: 2,
    borderColor: '#ca8a04',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerTextWrap: { flex: 1 },
  bannerTitle: { fontSize: 18, fontWeight: '900', color: '#0f172a' },
  bannerSub: { fontSize: 12, fontWeight: '700', color: '#713f12', marginTop: 2 },
  gridWrap: { paddingHorizontal: 14, gap: 14 },
  gridRow: { flexDirection: 'row', gap: 12 },
  tile: {
    flex: 1,
    aspectRatio: 1,
    borderRadius: 12,
    padding: 8,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    elevation: 3,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.14,
    shadowRadius: 4,
  },
  tileLabel: {
    color: '#ffffff',
    fontSize: 12.5,
    fontWeight: '700',
    textAlign: 'center',
    lineHeight: 16,
  },
  bottomRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 24,
    paddingHorizontal: 46,
    marginTop: 18,
  },
  brownTile: {
    backgroundColor: '#6d4c41',
    position: 'relative',
  },
  countBubble: {
    position: 'absolute',
    top: 6,
    right: 6,
    backgroundColor: '#ef4444',
    borderRadius: 10,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countBubbleText: { color: '#ffffff', fontSize: 11, fontWeight: '800' },
  footerBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    paddingVertical: 10,
    alignItems: 'center',
  },
  bottomPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#2563eb',
    paddingHorizontal: 22,
    paddingVertical: 10,
    borderRadius: 10,
    elevation: 2,
  },
  bottomPillText: { color: '#ffffff', fontSize: 15, fontWeight: '700' },
});
