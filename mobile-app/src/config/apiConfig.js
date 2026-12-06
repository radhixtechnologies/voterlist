import AsyncStorage from '@react-native-async-storage/async-storage';
import appJson from '../../app.json';

const API_URL_STORAGE_KEY = 'civicpulse_mobile_api_url';
const DEFAULT_API_URL =
  process.env.EXPO_PUBLIC_API_URL ||
  appJson?.expo?.extra?.defaultApiUrl ||
  'http://10.0.2.2:5000';

let cachedApiUrl = null;

export async function getApiBaseUrl() {
  if (cachedApiUrl) return cachedApiUrl;
  try {
    const saved = await AsyncStorage.getItem(API_URL_STORAGE_KEY);
    cachedApiUrl = (saved || DEFAULT_API_URL).replace(/\/$/, '');
    return cachedApiUrl;
  } catch {
    return DEFAULT_API_URL.replace(/\/$/, '');
  }
}

export async function setApiBaseUrl(url) {
  const clean = String(url || '').trim().replace(/\/$/, '');
  if (!clean || !/^https?:\/\/.+/i.test(clean)) {
    throw new Error('Please enter a valid http:// or https:// server URL.');
  }
  cachedApiUrl = clean;
  await AsyncStorage.setItem(API_URL_STORAGE_KEY, clean);
  return clean;
}

export function getDefaultApiBaseUrl() {
  return DEFAULT_API_URL;
}
