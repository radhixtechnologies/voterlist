import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { getApiBaseUrl } from '../config/apiConfig';

const TOKEN_KEY = 'civicpulse_access_token';
const REFRESH_TOKEN_KEY = 'civicpulse_refresh_token';
const USER_KEY = 'civicpulse_auth_user';
const DEVICE_ID_KEY = 'civicpulse_device_id';
const APP_VERSION = '2.0.0';

let unauthorizedHandler = null;
let refreshInFlight = null;

export function setUnauthorizedHandler(fn) {
  unauthorizedHandler = fn;
}

async function setSecureItem(key, value) {
  try {
    const available = await SecureStore.isAvailableAsync();
    if (available) {
      if (value === null || value === undefined) {
        await SecureStore.deleteItemAsync(key);
      } else {
        await SecureStore.setItemAsync(key, String(value));
      }
      return;
    }
  } catch {
    // Fallback to AsyncStorage in environments without keystore
  }
  if (value === null || value === undefined) {
    await AsyncStorage.removeItem(key);
  } else {
    await AsyncStorage.setItem(key, String(value));
  }
}

async function getSecureItem(key) {
  try {
    const available = await SecureStore.isAvailableAsync();
    if (available) {
      return await SecureStore.getItemAsync(key);
    }
  } catch {
    // Fallback to AsyncStorage
  }
  return AsyncStorage.getItem(key);
}

export async function getOrCreateDeviceId() {
  let id = await AsyncStorage.getItem(DEVICE_ID_KEY);
  if (!id) {
    const rand = Math.random().toString(36).slice(2, 10);
    const ts = Date.now().toString(36);
    id = `${Platform.OS}-${ts}-${rand}`;
    await AsyncStorage.setItem(DEVICE_ID_KEY, id);
  }
  return id;
}

export async function saveAuthSession({ token, refreshToken, user }) {
  await Promise.all([
    setSecureItem(TOKEN_KEY, token),
    setSecureItem(REFRESH_TOKEN_KEY, refreshToken),
    AsyncStorage.setItem(USER_KEY, JSON.stringify(user || null)),
  ]);
}

export async function loadAuthSession() {
  const [token, refreshToken, userRaw] = await Promise.all([
    getSecureItem(TOKEN_KEY),
    getSecureItem(REFRESH_TOKEN_KEY),
    AsyncStorage.getItem(USER_KEY),
  ]);
  let user = null;
  if (userRaw) {
    try {
      user = JSON.parse(userRaw);
    } catch {
      user = null;
    }
  }
  return { token, refreshToken, user };
}

export async function clearAuthSession() {
  await Promise.all([
    setSecureItem(TOKEN_KEY, null),
    setSecureItem(REFRESH_TOKEN_KEY, null),
    AsyncStorage.removeItem(USER_KEY),
  ]);
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error('Request timed out. Verify your network and backend URL.');
    }
    throw new Error(err.message || 'Network request failed.');
  } finally {
    clearTimeout(timer);
  }
}

async function refreshAccessToken() {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    const { refreshToken } = await loadAuthSession();
    if (!refreshToken) {
      throw new Error('No refresh token available.');
    }
    const baseUrl = await getApiBaseUrl();
    const deviceId = await getOrCreateDeviceId();
    const res = await fetchWithTimeout(`${baseUrl}/api/mobile/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken, deviceId }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.token) {
      await clearAuthSession();
      if (unauthorizedHandler) unauthorizedHandler();
      throw new Error(data.message || 'Session expired. Please sign in again.');
    }
    await setSecureItem(TOKEN_KEY, data.token);
    if (data.refreshToken) {
      await setSecureItem(REFRESH_TOKEN_KEY, data.refreshToken);
    }
    return data.token;
  })();

  try {
    return await refreshInFlight;
  } finally {
    refreshInFlight = null;
  }
}

export async function mobileRequest(path, { method = 'GET', body, customBaseUrl, timeoutMs = 15000, retryOn401 = true } = {}) {
  const baseUrl = (customBaseUrl || (await getApiBaseUrl())).replace(/\/$/, '');
  const { token } = await loadAuthSession();

  const headers = { Accept: 'application/json' };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let res = await fetchWithTimeout(
    `${baseUrl}${path}`,
    {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    },
    timeoutMs
  );

  if (
    res.status === 401 &&
    retryOn401 &&
    !path.startsWith('/api/mobile/auth/login') &&
    !path.startsWith('/api/mobile/auth/refresh')
  ) {
    try {
      const newToken = await refreshAccessToken();
      res = await fetchWithTimeout(
        `${baseUrl}${path}`,
        {
          method,
          headers: { ...headers, Authorization: `Bearer ${newToken}` },
          body: body !== undefined ? JSON.stringify(body) : undefined,
        },
        timeoutMs
      );
    } catch (refreshErr) {
      throw refreshErr;
    }
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && unauthorizedHandler && !path.startsWith('/api/mobile/auth/login')) {
      await clearAuthSession();
      unauthorizedHandler();
    }
    const err = new Error(data.message || `Server returned status ${res.status}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }

  return data;
}

export async function checkMobileHealth(customBaseUrl) {
  return mobileRequest('/api/mobile/health', { customBaseUrl, retryOn401: false, timeoutMs: 8000 });
}

export async function loginMobile({ identifier, password }) {
  const deviceId = await getOrCreateDeviceId();
  const deviceName = `CivicPulse Android (${Platform.OS} ${Platform.Version || ''})`.trim();
  const res = await mobileRequest('/api/mobile/auth/login', {
    method: 'POST',
    body: {
      identifier: String(identifier || '').trim(),
      password,
      deviceId,
      deviceName,
      appVersion: APP_VERSION,
    },
    retryOn401: false,
  });

  await saveAuthSession({
    token: res.token,
    refreshToken: res.refreshToken,
    user: res.user,
  });
  return res;
}

export async function logoutMobile() {
  try {
    const deviceId = await getOrCreateDeviceId();
    await mobileRequest('/api/mobile/auth/logout', {
      method: 'POST',
      body: { deviceId },
      retryOn401: false,
      timeoutMs: 5000,
    });
  } catch {
    // Offline logout is still permitted cleanly
  } finally {
    await clearAuthSession();
  }
}

export async function searchRemoteVoters(params = {}) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      qs.set(k, String(v).trim());
    }
  });
  return mobileRequest(`/api/mobile/voters/search?${qs.toString()}`);
}

export async function getRemoteVoterById(idOrEpic) {
  return mobileRequest(`/api/mobile/voters/${encodeURIComponent(String(idOrEpic))}`);
}

export async function getRemoteDistricts() {
  return mobileRequest('/api/mobile/districts');
}

export async function getRemoteParts(params = {}) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      qs.set(k, String(v).trim());
    }
  });
  return mobileRequest(`/api/mobile/parts?${qs.toString()}`);
}

export async function getRemotePartVoters(partNumber, { page = 1, limit = 50, district = '' } = {}) {
  const qs = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (district) qs.set('district', district);
  return mobileRequest(`/api/mobile/parts/${encodeURIComponent(String(partNumber))}/voters?${qs.toString()}`);
}

export async function getSyncVersion(sinceVersion = 0) {
  return mobileRequest(`/api/mobile/sync/version?sinceVersion=${encodeURIComponent(String(sinceVersion || 0))}`);
}

export async function pullSyncChanges({ sinceVersion = 0, page = 1, limit = 200, deviceId } = {}) {
  const devId = deviceId || (await getOrCreateDeviceId());
  const qs = new URLSearchParams({
    sinceVersion: String(sinceVersion || 0),
    page: String(page),
    limit: String(limit),
    deviceId: devId,
  });
  return mobileRequest(`/api/mobile/sync/changes?${qs.toString()}`, { timeoutMs: 25000 });
}

export async function ackSyncStatus({ deviceId, syncedVersion = 0, recordsApplied = 0, failedRecords = 0, status = 'SUCCESS', errorMessage = null } = {}) {
  const devId = deviceId || (await getOrCreateDeviceId());
  return mobileRequest('/api/mobile/sync/status', {
    method: 'POST',
    body: {
      deviceId: devId,
      syncedVersion,
      recordsApplied,
      failedRecords,
      status,
      errorMessage,
    },
  });
}

export async function pushCorrections({ deviceId, corrections = [] }) {
  const devId = deviceId || (await getOrCreateDeviceId());
  return mobileRequest('/api/mobile/sync/corrections', {
    method: 'POST',
    body: { deviceId: devId, corrections },
    timeoutMs: 25000,
  });
}

export async function getRemoteSyncHistory(limit = 25) {
  return mobileRequest(`/api/mobile/sync/history?limit=${limit}`);
}

export async function retryRemoteSync(syncUuid) {
  return mobileRequest('/api/mobile/sync/retry', {
    method: 'POST',
    body: { syncUuid },
  });
}
