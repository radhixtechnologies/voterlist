import {
  getOrCreateDeviceId,
  getSyncVersion,
  pullSyncChanges,
  ackSyncStatus,
  pushCorrections,
  retryRemoteSync,
} from './apiClient';
import {
  getSyncMeta,
  setSyncMeta,
  upsertSyncedVoters,
  getPendingCorrections,
  updateCorrectionStatus,
  recordLocalSyncHistory,
} from '../db/localDb';

let activeSyncPromise = null;

export function isSyncActive() {
  return Boolean(activeSyncPromise);
}

async function flushPendingCorrections(deviceId, onProgress) {
  const pending = await getPendingCorrections();
  if (!pending.length) {
    return { pushed: 0, applied: 0, conflicts: 0, rejected: 0 };
  }

  let totalApplied = 0;
  let totalConflicts = 0;
  let totalRejected = 0;

  const chunkSize = 100;
  for (let i = 0; i < pending.length; i += chunkSize) {
    const chunk = pending.slice(i, i + chunkSize);
    onProgress?.({
      phase: 'PUSH_CORRECTIONS',
      message: `Uploading ${chunk.length} field correction(s)...`,
      processed: i,
      total: pending.length,
    });

    const payload = chunk.map(item => {
      let parsed = {};
      try {
        parsed = JSON.parse(item.updates_json || '{}');
      } catch {
        parsed = {};
      }
      return {
        voter_id: item.server_voter_id,
        epic_number: item.epic_number,
        client_version: Number(item.client_version || 0),
        updates: parsed,
      };
    });

    const res = await pushCorrections({ deviceId, corrections: payload });
    const appliedIds = new Set((res.applied || []).map(a => `${a.voter_id || ''}:${a.epic_number || ''}`));
    const conflictIds = new Set((res.conflicts || []).map(c => `${c.voter_id || ''}:${c.epic_number || ''}`));
    const rejectedMap = new Map();
    for (const rej of res.rejected || []) {
      rejectedMap.set(`${rej.voter_id || ''}:${rej.epic_number || ''}`, rej.reason || 'Rejected by server');
    }

    for (const item of chunk) {
      const k1 = `${item.server_voter_id || ''}:${item.epic_number || ''}`;
      const k2 = `${item.server_voter_id || ''}:`;
      const k3 = `:${item.epic_number || ''}`;
      if (appliedIds.has(k1) || appliedIds.has(k2) || appliedIds.has(k3)) {
        await updateCorrectionStatus(item.id, 'SYNCED', null);
        totalApplied += 1;
      } else if (conflictIds.has(k1) || conflictIds.has(k2) || conflictIds.has(k3)) {
        await updateCorrectionStatus(item.id, 'CONFLICT', 'Server has newer version; flagged for admin review.');
        totalConflicts += 1;
      } else {
        const reason = rejectedMap.get(k1) || rejectedMap.get(k2) || rejectedMap.get(k3) || 'Rejected by central validation';
        await updateCorrectionStatus(item.id, 'FAILED', reason);
        totalRejected += 1;
      }
    }

    await recordLocalSyncHistory({
      syncUuid: res.syncUuid,
      direction: 'PUSH_CORRECTION',
      toVersion: Number(res.serverDataVersion || 0),
      recordsCount: chunk.length,
      status: res.status || 'SUCCESS',
      message: `Applied ${totalApplied}, Conflicts ${totalConflicts}, Rejected ${totalRejected}`,
    });
  }

  return { pushed: pending.length, applied: totalApplied, conflicts: totalConflicts, rejected: totalRejected };
}

export async function runFullOrIncrementalSync({ onProgress, batchLimit = 200 } = {}) {
  if (activeSyncPromise) return activeSyncPromise;

  activeSyncPromise = (async () => {
    const deviceId = await getOrCreateDeviceId();
    const localVersion = Number(await getSyncMeta('local_data_version', '0')) || 0;
    let highestVersionSeen = localVersion;
    let totalFetched = 0;
    let lastSyncUuid = null;

    try {
      const pushSummary = await flushPendingCorrections(deviceId, onProgress);

      onProgress?.({ phase: 'CHECK_VERSION', message: 'Checking central database version...' });
      const versionInfo = await getSyncVersion(localVersion);
      const serverDataVersion = Number(versionInfo.serverDataVersion || 0);
      await setSyncMeta('server_data_version', String(serverDataVersion));

      const pendingChanges = Number(versionInfo.pendingChanges || 0);
      if (pendingChanges > 0) {
        let page = 1;
        let hasMore = true;
        const maxPages = 500;

        while (hasMore && page <= maxPages) {
          const batch = await pullSyncChanges({
            sinceVersion: localVersion,
            page,
            limit: batchLimit,
            deviceId,
          });
          lastSyncUuid = batch.syncUuid || lastSyncUuid;
          const records = Array.isArray(batch.records) ? batch.records : [];

          if (records.length > 0) {
            const { maxVersion } = await upsertSyncedVoters(records);
            if (maxVersion > highestVersionSeen) highestVersionSeen = maxVersion;
            totalFetched += records.length;
          }
          if (Number(batch.highestBatchVersion || 0) > highestVersionSeen) {
            highestVersionSeen = Number(batch.highestBatchVersion);
          }

          const totalExpected = Number(batch.pagination?.total || pendingChanges);
          const totalPages = Number(batch.pagination?.totalPages || 1);
          onProgress?.({
            phase: 'PULL',
            message: `Synced ${totalFetched} of ${totalExpected} records (Page ${page}/${totalPages})`,
            fetched: totalFetched,
            totalPending: totalExpected,
            page,
            totalPages,
          });

          hasMore = Boolean(batch.hasMore) && records.length > 0;
          page += 1;
        }
      }

      const finalVersion = Math.max(localVersion, highestVersionSeen, pendingChanges === 0 ? serverDataVersion : 0);
      await setSyncMeta('local_data_version', String(finalVersion));
      await setSyncMeta('server_data_version', String(Math.max(serverDataVersion, finalVersion)));
      await setSyncMeta('last_sync_at', new Date().toISOString());
      await setSyncMeta('last_sync_status', 'SUCCESS');

      try {
        const ack = await ackSyncStatus({
          deviceId,
          syncedVersion: finalVersion,
          recordsApplied: totalFetched,
          failedRecords: pushSummary.rejected,
          status: pushSummary.conflicts > 0 || pushSummary.rejected > 0 ? 'PARTIAL' : 'SUCCESS',
        });
        lastSyncUuid = ack.syncUuid || lastSyncUuid;
      } catch {
        // Sync completed locally even if ACK fails
      }

      await recordLocalSyncHistory({
        syncUuid: lastSyncUuid,
        direction: 'PULL',
        fromVersion: localVersion,
        toVersion: finalVersion,
        recordsCount: totalFetched,
        status: 'SUCCESS',
        message: totalFetched > 0 ? `Downloaded ${totalFetched} record(s)` : 'Already up to date',
      });

      return {
        status: 'SUCCESS',
        fromVersion: localVersion,
        toVersion: finalVersion,
        serverDataVersion,
        totalFetched,
        pushSummary,
      };
    } catch (err) {
      await setSyncMeta('last_sync_status', 'FAILED');
      await recordLocalSyncHistory({
        syncUuid: lastSyncUuid,
        direction: 'PULL',
        fromVersion: localVersion,
        toVersion: highestVersionSeen,
        recordsCount: totalFetched,
        status: 'FAILED',
        message: err.message || 'Sync failed',
      });
      try {
        await ackSyncStatus({
          deviceId,
          syncedVersion: localVersion,
          recordsApplied: totalFetched,
          failedRecords: 1,
          status: 'FAILED',
          errorMessage: err.message,
        });
      } catch {
        // Ignore network error during failure ACK
      }
      throw err;
    } finally {
      activeSyncPromise = null;
    }
  })();

  return activeSyncPromise;
}

export async function retryFailedSync(syncUuid, { onProgress } = {}) {
  if (syncUuid) {
    await retryRemoteSync(syncUuid);
  }
  return runFullOrIncrementalSync({ onProgress });
}
