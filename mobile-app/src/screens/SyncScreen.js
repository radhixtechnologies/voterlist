import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import {
  getLocalStats,
  getLocalSyncHistory,
  getPendingCorrections,
} from '../db/localDb';
import { checkMobileHealth, getRemoteSyncHistory, getSyncVersion } from '../services/apiClient';
import { retryFailedSync, runFullOrIncrementalSync } from '../services/syncEngine';
import { getApiBaseUrl } from '../config/apiConfig';

export default function SyncScreen() {
  const navigation = useNavigation();
  const { isAuthenticated, user, signOut } = useAuth();

  const [stats, setStats] = useState(null);
  const [pending, setPending] = useState([]);
  const [localHistory, setLocalHistory] = useState([]);
  const [remoteHistory, setRemoteHistory] = useState([]);
  const [apiUrl, setApiUrl] = useState('');
  const [healthNote, setHealthNote] = useState('Checking...');
  const [syncing, setSyncing] = useState(false);
  const [progress, setProgress] = useState(null);

  const loadSyncState = useCallback(async () => {
    const [s, p, lh, url] = await Promise.all([
      getLocalStats(),
      getPendingCorrections(),
      getLocalSyncHistory(20),
      getApiBaseUrl(),
    ]);
    setStats(s);
    setPending(p);
    setLocalHistory(lh);
    setApiUrl(url);

    try {
      const h = await checkMobileHealth(url);
      setHealthNote(`Online (${h.database?.engine || 'DB'}) • Server v${h.serverDataVersion ?? 0}`);
      if (isAuthenticated) {
        const [verInfo, remote] = await Promise.all([
          getSyncVersion(s.localVersion),
          getRemoteSyncHistory(15),
        ]);
        setStats(prev => ({ ...prev, serverVersion: Number(verInfo.serverDataVersion || prev?.serverVersion || 0) }));
        setRemoteHistory(remote.syncLogs || []);
      }
    } catch {
      setHealthNote('Offline / Server unreachable');
    }
  }, [isAuthenticated]);

  useFocusEffect(
    useCallback(() => {
      loadSyncState();
    }, [loadSyncState])
  );

  async function handleRunSync(syncUuidToRetry = null) {
    if (!isAuthenticated) {
      navigation.navigate('Login');
      return;
    }
    setSyncing(true);
    setProgress({ message: 'Preparing sync...' });
    try {
      const res = syncUuidToRetry
        ? await retryFailedSync(syncUuidToRetry, { onProgress: setProgress })
        : await runFullOrIncrementalSync({ onProgress: setProgress });
      await loadSyncState();
      Alert.alert(
        'Sync Succeeded',
        `Records pulled: ${res.totalFetched}\nCorrections uploaded: ${res.pushSummary?.applied || 0}\nConflicts flagged: ${res.pushSummary?.conflicts || 0}`
      );
    } catch (err) {
      await loadSyncState();
      Alert.alert('Sync Failed', err.message || 'Check network and server settings.');
    } finally {
      setSyncing(false);
      setProgress(null);
    }
  }

  function handleLogout() {
    Alert.alert(
      'Disconnect Account',
      'Keep offline synced voter database on device, or wipe local data?',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Disconnect Only', onPress: () => signOut({ wipeLocalData: false }) },
        { text: 'Wipe & Disconnect', style: 'destructive', onPress: () => signOut({ wipeLocalData: true }) },
      ]
    );
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.card}>
        <View style={styles.authHeader}>
          <View style={styles.flex1}>
            <Text style={styles.title}>
              {isAuthenticated ? `Connected: ${user?.name || 'Staff'}` : 'Staff Connection Required for Sync'}
            </Text>
            <Text style={styles.sub}>
              {isAuthenticated
                ? `${user?.role || 'STAFF'} • ${user?.assigned_district || user?.assigned_constituency || 'Authorized Scope'}`
                : 'Sign in once with your Admin / Associate account to pull live records.'}
            </Text>
          </View>
          {isAuthenticated ? (
            <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout}>
              <Ionicons name="log-out-outline" size={18} color="#dc2626" />
            </TouchableOpacity>
          ) : null}
        </View>

        <Text style={styles.serverInfo} numberOfLines={2}>
          Server: {apiUrl} ({healthNote})
        </Text>

        <TouchableOpacity
          style={styles.configBtn}
          onPress={() => navigation.navigate('Login')}
        >
          <Ionicons name={isAuthenticated ? 'settings-outline' : 'log-in-outline'} size={17} color="#1d4ed8" />
          <Text style={styles.configBtnText}>
            {isAuthenticated ? 'Server URL / Switch Staff Account' : 'Staff Sign In & Server Settings'}
          </Text>
        </TouchableOpacity>
      </View>

      <View style={styles.card}>
        <Text style={styles.title}>Central Synchronization Engine</Text>
        <Text style={styles.sub}>
          Incremental version-based delta sync against PostgreSQL central API.
        </Text>

        <View style={styles.metaRow}>
          <View style={styles.metaBox}>
            <Text style={styles.metaLbl}>Local Ver</Text>
            <Text style={styles.metaVal}>v{stats?.localVersion ?? 0}</Text>
          </View>
          <View style={styles.metaBox}>
            <Text style={styles.metaLbl}>Server Ver</Text>
            <Text style={styles.metaVal}>v{stats?.serverVersion ?? 0}</Text>
          </View>
          <View style={styles.metaBox}>
            <Text style={styles.metaLbl}>Offline Rows</Text>
            <Text style={styles.metaVal}>{(stats?.totalVoters ?? 0).toLocaleString()}</Text>
          </View>
        </View>

        {syncing && (
          <View style={styles.progressBox}>
            <ActivityIndicator size="small" color="#2563eb" />
            <Text style={styles.progressText}>{progress?.message || 'Synchronizing...'}</Text>
          </View>
        )}

        <TouchableOpacity
          style={[styles.syncBtn, syncing && styles.disabled]}
          onPress={() => handleRunSync(null)}
          disabled={syncing}
        >
          <Ionicons name="sync-outline" size={20} color="#ffffff" />
          <Text style={styles.syncBtnText}>
            {!isAuthenticated
              ? 'Sign In & Download Voter List'
              : syncing
                ? 'Synchronizing...'
                : 'Run Incremental Sync & Push Queue'}
          </Text>
        </TouchableOpacity>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Queued Field Corrections ({pending.length})</Text>
        {pending.length === 0 ? (
          <Text style={styles.emptyText}>No pending offline edits waiting to upload.</Text>
        ) : (
          pending.map(item => (
            <View key={item.id} style={styles.listItem}>
              <View style={styles.flex1}>
                <Text style={styles.itemTitle}>
                  EPIC: {item.epic_number || `ID #${item.server_voter_id}`}
                </Text>
                <Text style={styles.itemSub} numberOfLines={2}>
                  {item.updates_json}
                </Text>
                {!!item.error_message && <Text style={styles.errMsg}>{item.error_message}</Text>}
              </View>
              <View style={[styles.badge, item.status === 'FAILED' ? styles.failBg : styles.pendBg]}>
                <Text style={styles.badgeTxt}>{item.status}</Text>
              </View>
            </View>
          ))
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Recent Sync Logs</Text>
        {(remoteHistory.length > 0 ? remoteHistory : localHistory).length === 0 ? (
          <Text style={styles.emptyText}>No sync activity recorded yet.</Text>
        ) : (
          (remoteHistory.length > 0 ? remoteHistory : localHistory).map((log, idx) => (
            <View key={`${log.sync_uuid || log.id}-${idx}`} style={styles.listItem}>
              <View style={styles.flex1}>
                <Text style={styles.itemTitle}>
                  {log.direction} • v{log.from_version ?? 0} → v{log.to_version ?? 0}
                </Text>
                <Text style={styles.itemSub}>
                  {log.records_sent ?? log.records_applied ?? log.records_count ?? 0} rec(s) •{' '}
                  {log.created_at ? new Date(log.created_at).toLocaleString() : ''}
                </Text>
                {!!(log.error_message || log.message) && (
                  <Text style={styles.itemSub}>{log.error_message || log.message}</Text>
                )}
              </View>
              <View style={styles.rightCol}>
                <View style={[styles.badge, log.status === 'FAILED' ? styles.failBg : styles.okBg]}>
                  <Text style={styles.badgeTxt}>{log.status}</Text>
                </View>
                {log.status === 'FAILED' && !!log.sync_uuid && (
                  <TouchableOpacity style={styles.retryLink} onPress={() => handleRunSync(log.sync_uuid)}>
                    <Text style={styles.retryText}>Retry</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          ))
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9' },
  content: { padding: 14, gap: 14, paddingBottom: 32 },
  flex1: { flex: 1 },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  authHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  logoutBtn: { padding: 8, backgroundColor: '#fee2e2', borderRadius: 10 },
  title: { fontSize: 16, fontWeight: '800', color: '#0f172a' },
  sub: { fontSize: 12, color: '#64748b', marginTop: 2, marginBottom: 10 },
  serverInfo: { fontSize: 11, color: '#475569', backgroundColor: '#f8fafc', padding: 8, borderRadius: 8, marginBottom: 10 },
  configBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#dbeafe',
    paddingVertical: 10,
    borderRadius: 10,
  },
  configBtnText: { fontSize: 13, fontWeight: '700', color: '#1d4ed8' },
  metaRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  metaBox: {
    flex: 1,
    backgroundColor: '#f8fafc',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    alignItems: 'center',
  },
  metaLbl: { fontSize: 10, fontWeight: '700', color: '#64748b' },
  metaVal: { fontSize: 14, fontWeight: '800', color: '#0f172a', marginTop: 2 },
  progressBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#eff6ff',
    padding: 10,
    borderRadius: 10,
    marginBottom: 12,
  },
  progressText: { flex: 1, fontSize: 12, color: '#1d4ed8', fontWeight: '600' },
  syncBtn: {
    backgroundColor: '#2563eb',
    borderRadius: 10,
    height: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  disabled: { opacity: 0.65 },
  syncBtnText: { color: '#ffffff', fontSize: 14, fontWeight: '700' },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: '#0f172a', marginBottom: 8 },
  emptyText: { fontSize: 12, color: '#64748b' },
  listItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  itemTitle: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  itemSub: { fontSize: 11, color: '#64748b', marginTop: 2 },
  errMsg: { fontSize: 11, color: '#dc2626', marginTop: 2 },
  rightCol: { alignItems: 'flex-end', gap: 4 },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  okBg: { backgroundColor: '#dcfce7' },
  failBg: { backgroundColor: '#fee2e2' },
  pendBg: { backgroundColor: '#fef3c7' },
  badgeTxt: { fontSize: 10, fontWeight: '800', color: '#0f172a' },
  retryLink: { paddingVertical: 2, paddingHorizontal: 6 },
  retryText: { fontSize: 11, fontWeight: '700', color: '#2563eb' },
});
