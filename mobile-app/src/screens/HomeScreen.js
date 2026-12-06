import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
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
import { checkMobileHealth, getSyncVersion } from '../services/apiClient';
import { runFullOrIncrementalSync } from '../services/syncEngine';
import { getApiBaseUrl } from '../config/apiConfig';

export default function HomeScreen() {
  const { user, signOut } = useAuth();
  const navigation = useNavigation();

  const [stats, setStats] = useState({
    totalVoters: 0,
    totalParts: 0,
    totalDistricts: 0,
    pendingCorrections: 0,
    localVersion: 0,
    serverVersion: 0,
    lastSyncAt: null,
    lastSyncStatus: 'NEVER',
  });
  const [serverStatus, setServerStatus] = useState({ online: false, message: 'Checking server...' });
  const [pendingRemoteChanges, setPendingRemoteChanges] = useState(0);
  const [apiUrl, setApiUrl] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncProgressText, setSyncProgressText] = useState('');

  const loadDashboard = useCallback(async () => {
    const local = await getLocalStats();
    setStats(local);
    setApiUrl(await getApiBaseUrl());

    try {
      const health = await checkMobileHealth();
      const verInfo = await getSyncVersion(local.localVersion);
      setPendingRemoteChanges(Number(verInfo.pendingChanges || 0));
      setStats(prev => ({
        ...prev,
        serverVersion: Number(verInfo.serverDataVersion || health.serverDataVersion || prev.serverVersion),
      }));
      setServerStatus({
        online: health.status === 'OK',
        message: `Connected (${health.database?.engine || 'Central DB'})`,
      });
    } catch (err) {
      setServerStatus({
        online: false,
        message: 'Offline mode — using local SQLite',
      });
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadDashboard();
    }, [loadDashboard])
  );

  async function handleRefresh() {
    setRefreshing(true);
    await loadDashboard();
    setRefreshing(false);
  }

  async function handleQuickSync() {
    setSyncing(true);
    setSyncProgressText('Starting synchronization...');
    try {
      const res = await runFullOrIncrementalSync({
        onProgress: p => setSyncProgressText(p.message || 'Syncing...'),
      });
      await loadDashboard();
      Alert.alert(
        'Synchronization Complete',
        `Downloaded: ${res.totalFetched} record(s)\nCorrections uploaded: ${res.pushSummary?.applied || 0}\nVersion: v${res.toVersion}`
      );
    } catch (err) {
      Alert.alert('Sync Failed', err.message || 'Could not reach central server.');
    } finally {
      setSyncing(false);
      setSyncProgressText('');
    }
  }

  function handleLogoutConfirm() {
    Alert.alert(
      'Sign Out',
      'Keep offline synced voter database on device for quick re-login, or wipe local data?',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Sign Out Only', onPress: () => signOut({ wipeLocalData: false }) },
        { text: 'Wipe & Sign Out', style: 'destructive', onPress: () => signOut({ wipeLocalData: true }) },
      ]
    );
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
    >
      <View style={styles.heroCard}>
        <View style={styles.heroTop}>
          <View style={styles.flex1}>
            <Text style={styles.greeting}>Welcome, {user?.name || 'Field Officer'}</Text>
            <Text style={styles.roleText}>
              {user?.role || 'STAFF'} • {user?.assigned_district || user?.assigned_constituency || 'All Authorized Scope'}
            </Text>
          </View>
          <TouchableOpacity onPress={handleLogoutConfirm} style={styles.logoutIconBtn}>
            <Ionicons name="log-out-outline" size={20} color="#f8fafc" />
          </TouchableOpacity>
        </View>

        <View style={styles.statusRow}>
          <View style={[styles.dot, serverStatus.online ? styles.dotOnline : styles.dotOffline]} />
          <Text style={styles.statusText}>{serverStatus.message}</Text>
        </View>
        {!!apiUrl && <Text style={styles.urlText} numberOfLines={1}>{apiUrl}</Text>}
      </View>

      {syncing && (
        <View style={styles.syncBanner}>
          <ActivityIndicator size="small" color="#1d4ed8" />
          <Text style={styles.syncBannerText}>{syncProgressText}</Text>
        </View>
      )}

      <View style={styles.grid}>
        <View style={styles.statCard}>
          <Ionicons name="people-outline" size={22} color="#2563eb" />
          <Text style={styles.statVal}>{stats.totalVoters.toLocaleString()}</Text>
          <Text style={styles.statLabel}>Offline Voters</Text>
        </View>
        <View style={styles.statCard}>
          <Ionicons name="business-outline" size={22} color="#0d9488" />
          <Text style={styles.statVal}>{stats.totalParts}</Text>
          <Text style={styles.statLabel}>Polling Parts</Text>
        </View>
        <View style={styles.statCard}>
          <Ionicons name="git-compare-outline" size={22} color="#7c3aed" />
          <Text style={styles.statVal}>v{stats.localVersion} / v{stats.serverVersion}</Text>
          <Text style={styles.statLabel}>Local / Server Ver</Text>
        </View>
        <View style={styles.statCard}>
          <Ionicons name="cloud-upload-outline" size={22} color="#d97706" />
          <Text style={styles.statVal}>{stats.pendingCorrections}</Text>
          <Text style={styles.statLabel}>Pending Uploads</Text>
        </View>
      </View>

      {pendingRemoteChanges > 0 && (
        <View style={styles.alertBox}>
          <Ionicons name="notifications-outline" size={18} color="#92400e" />
          <Text style={styles.alertText}>
            {pendingRemoteChanges} updated voter record(s) available on central server.
          </Text>
        </View>
      )}

      <View style={styles.actionsCard}>
        <Text style={styles.sectionTitle}>Quick Operations</Text>

        <TouchableOpacity
          style={[styles.actionBtn, styles.primaryAction]}
          onPress={handleQuickSync}
          disabled={syncing}
        >
          <Ionicons name="sync-outline" size={20} color="#ffffff" />
          <View style={styles.flex1}>
            <Text style={styles.primaryActionTitle}>Run Incremental Sync Now</Text>
            <Text style={styles.primaryActionSub}>
              {stats.lastSyncAt
                ? `Last sync: ${new Date(stats.lastSyncAt).toLocaleString()} (${stats.lastSyncStatus})`
                : 'Tap to download authorized central records for offline search'}
            </Text>
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.actionBtn}
          onPress={() => navigation.navigate('Search')}
        >
          <Ionicons name="search-outline" size={20} color="#2563eb" />
          <View style={styles.flex1}>
            <Text style={styles.actionTitle}>Search Voters (Hindi / English / EPIC)</Text>
            <Text style={styles.actionSub}>Name, Surname, Part No, Serial No, Village, House No</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color="#94a3b8" />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.actionBtn}
          onPress={() => navigation.navigate('Booths')}
        >
          <Ionicons name="list-outline" size={20} color="#0d9488" />
          <View style={styles.flex1}>
            <Text style={styles.actionTitle}>Booth & Part Directory</Text>
            <Text style={styles.actionSub}>Browse polling stations and voters sorted by serial no</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color="#94a3b8" />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.actionBtn}
          onPress={() => navigation.navigate('Analytics')}
        >
          <Ionicons name="bar-chart-outline" size={20} color="#7c3aed" />
          <View style={styles.flex1}>
            <Text style={styles.actionTitle}>Booth Age & Surname Summary</Text>
            <Text style={styles.actionSub}>Administrative roll statistics from synced records</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color="#94a3b8" />
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9' },
  content: { padding: 16, paddingBottom: 32 },
  flex1: { flex: 1 },
  heroCard: {
    backgroundColor: '#0f172a',
    borderRadius: 16,
    padding: 18,
    marginBottom: 14,
  },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  greeting: { fontSize: 19, fontWeight: '800', color: '#ffffff' },
  roleText: { fontSize: 12, color: '#94a3b8', marginTop: 3 },
  logoutIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#1e293b',
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusRow: { flexDirection: 'row', alignItems: 'center', marginTop: 14, gap: 8 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  dotOnline: { backgroundColor: '#22c55e' },
  dotOffline: { backgroundColor: '#f59e0b' },
  statusText: { color: '#e2e8f0', fontSize: 13, fontWeight: '600' },
  urlText: { color: '#64748b', fontSize: 11, marginTop: 4 },
  syncBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#dbeafe',
    padding: 12,
    borderRadius: 10,
    marginBottom: 14,
  },
  syncBannerText: { flex: 1, color: '#1e40af', fontSize: 13, fontWeight: '600' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 14 },
  statCard: {
    width: '48.4%',
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  statVal: { fontSize: 19, fontWeight: '800', color: '#0f172a', marginTop: 8 },
  statLabel: { fontSize: 12, color: '#64748b', marginTop: 2 },
  alertBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fef3c7',
    borderColor: '#fde68a',
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    marginBottom: 14,
  },
  alertText: { flex: 1, fontSize: 12, fontWeight: '600', color: '#92400e' },
  actionsCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 10,
  },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: '#0f172a', marginBottom: 2 },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  primaryAction: { backgroundColor: '#2563eb', borderColor: '#2563eb' },
  primaryActionTitle: { color: '#ffffff', fontSize: 14, fontWeight: '700' },
  primaryActionSub: { color: '#dbeafe', fontSize: 11, marginTop: 2 },
  actionTitle: { color: '#0f172a', fontSize: 14, fontWeight: '700' },
  actionSub: { color: '#64748b', fontSize: 11, marginTop: 2 },
});
