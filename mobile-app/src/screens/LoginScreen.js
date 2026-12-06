import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { getApiBaseUrl, setApiBaseUrl } from '../config/apiConfig';
import { checkMobileHealth } from '../services/apiClient';

export default function LoginScreen() {
  const navigation = useNavigation();
  const { signIn } = useAuth();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [showServerConfig, setShowServerConfig] = useState(false);
  const [serverUrl, setServerUrl] = useState('');
  const [testingHealth, setTestingHealth] = useState(false);
  const [healthResult, setHealthResult] = useState(null);

  useEffect(() => {
    getApiBaseUrl().then(setServerUrl);
  }, []);

  async function handleTestServer() {
    setTestingHealth(true);
    setHealthResult(null);
    try {
      const clean = await setApiBaseUrl(serverUrl);
      setServerUrl(clean);
      const res = await checkMobileHealth(clean);
      setHealthResult({
        ok: res.status === 'online' || res.status === 'OK' || Boolean(res.database?.connected),
        message: `Connected (${res.database?.engine || 'DB'}) • Server v${res.serverDataVersion ?? 0}`,
      });
    } catch (err) {
      setHealthResult({
        ok: false,
        message: err.message || 'Unable to connect to server',
      });
    } finally {
      setTestingHealth(false);
    }
  }

  async function handleLogin() {
    if (!identifier.trim() || !password) {
      Alert.alert('Missing Credentials', 'Enter your User ID / Email / Mobile and password.');
      return;
    }
    setSubmitting(true);
    try {
      if (serverUrl.trim()) {
        await setApiBaseUrl(serverUrl);
      }
      await signIn({ identifier: identifier.trim(), password });
      if (navigation.canGoBack()) {
        navigation.goBack();
      } else {
        navigation.navigate('Home');
      }
    } catch (err) {
      Alert.alert('Authentication Failed', err.message || 'Invalid credentials or inactive staff account.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        <View style={styles.brandBox}>
          <View style={styles.logoCircle}>
            <Ionicons name="shield-checkmark" size={38} color="#ffffff" />
          </View>
          <Text style={styles.title}>CivicPulse Field Sync</Text>
          <Text style={styles.subtitle}>
            Centralized Voter Management • Official Staff Companion
          </Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Staff Sign In</Text>
          <Text style={styles.helperNote}>
            Authorized for Super Admin, Admin & Associate Members only.
          </Text>

          <Text style={styles.label}>User ID / Email / Mobile</Text>
          <View style={styles.inputRow}>
            <Ionicons name="person-outline" size={18} color="#64748b" style={styles.inputIcon} />
            <TextInput
              style={styles.input}
              placeholder="e.g. SUP001 or admin@domain.com"
              placeholderTextColor="#94a3b8"
              autoCapitalize="none"
              autoCorrect={false}
              value={identifier}
              onChangeText={setIdentifier}
            />
          </View>

          <Text style={styles.label}>Password</Text>
          <View style={styles.inputRow}>
            <Ionicons name="lock-closed-outline" size={18} color="#64748b" style={styles.inputIcon} />
            <TextInput
              style={styles.input}
              placeholder="Enter password"
              placeholderTextColor="#94a3b8"
              secureTextEntry={!showPassword}
              value={password}
              onChangeText={setPassword}
            />
            <TouchableOpacity onPress={() => setShowPassword(p => !p)} style={styles.eyeBtn}>
              <Ionicons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={18} color="#64748b" />
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={[styles.primaryBtn, submitting && styles.disabledBtn]}
            onPress={handleLogin}
            disabled={submitting}
          >
            {submitting ? (
              <ActivityIndicator color="#ffffff" />
            ) : (
              <>
                <Ionicons name="log-in-outline" size={20} color="#ffffff" />
                <Text style={styles.primaryBtnText}>Sign In & Connect</Text>
              </>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.serverToggle}
            onPress={() => setShowServerConfig(s => !s)}
          >
            <Ionicons name="server-outline" size={16} color="#2563eb" />
            <Text style={styles.serverToggleText}>
              {showServerConfig ? 'Hide Server URL Settings' : 'Configure Backend Server URL'}
            </Text>
          </TouchableOpacity>

          {showServerConfig && (
            <View style={styles.serverBox}>
              <Text style={styles.serverLabel}>Central API Server URL</Text>
              <TextInput
                style={styles.serverInput}
                placeholder="https://your-backend.onrender.com"
                placeholderTextColor="#94a3b8"
                autoCapitalize="none"
                autoCorrect={false}
                value={serverUrl}
                onChangeText={setServerUrl}
              />
              <Text style={styles.serverHint}>
                Android Emulator localhost: http://10.0.2.2:5000
              </Text>
              <TouchableOpacity
                style={styles.testBtn}
                onPress={handleTestServer}
                disabled={testingHealth}
              >
                {testingHealth ? (
                  <ActivityIndicator size="small" color="#2563eb" />
                ) : (
                  <Text style={styles.testBtnText}>Save & Test Server Connection</Text>
                )}
              </TouchableOpacity>

              {healthResult && (
                <View style={[styles.healthPill, healthResult.ok ? styles.healthOk : styles.healthFail]}>
                  <Text style={[styles.healthText, healthResult.ok ? styles.healthOkText : styles.healthFailText]}>
                    {healthResult.message}
                  </Text>
                </View>
              )}
            </View>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0f172a' },
  scrollContent: { flexGrow: 1, justifyContent: 'center', padding: 20 },
  brandBox: { alignItems: 'center', marginBottom: 24 },
  logoCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#2563eb',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  title: { fontSize: 24, fontWeight: '800', color: '#ffffff' },
  subtitle: { fontSize: 13, color: '#94a3b8', marginTop: 4, textAlign: 'center' },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 20,
    elevation: 4,
  },
  cardTitle: { fontSize: 19, fontWeight: '700', color: '#0f172a' },
  helperNote: { fontSize: 12, color: '#64748b', marginTop: 4, marginBottom: 16 },
  label: { fontSize: 13, fontWeight: '600', color: '#334155', marginBottom: 6, marginTop: 10 },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    backgroundColor: '#f8fafc',
    paddingHorizontal: 10,
  },
  inputIcon: { marginRight: 8 },
  input: { flex: 1, height: 44, fontSize: 15, color: '#0f172a' },
  eyeBtn: { padding: 6 },
  primaryBtn: {
    marginTop: 20,
    backgroundColor: '#2563eb',
    borderRadius: 10,
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  disabledBtn: { opacity: 0.65 },
  primaryBtnText: { color: '#ffffff', fontSize: 15, fontWeight: '700' },
  serverToggle: {
    marginTop: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 6,
  },
  serverToggleText: { color: '#2563eb', fontSize: 13, fontWeight: '600' },
  serverBox: {
    marginTop: 10,
    padding: 12,
    backgroundColor: '#f1f5f9',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  serverLabel: { fontSize: 12, fontWeight: '700', color: '#334155', marginBottom: 6 },
  serverInput: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    backgroundColor: '#ffffff',
    paddingHorizontal: 10,
    height: 40,
    fontSize: 13,
    color: '#0f172a',
  },
  serverHint: { fontSize: 11, color: '#64748b', marginTop: 4 },
  testBtn: {
    marginTop: 10,
    backgroundColor: '#dbeafe',
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: 'center',
  },
  testBtnText: { color: '#1d4ed8', fontSize: 13, fontWeight: '700' },
  healthPill: { marginTop: 10, padding: 8, borderRadius: 8 },
  healthOk: { backgroundColor: '#dcfce7' },
  healthFail: { backgroundColor: '#fee2e2' },
  healthText: { fontSize: 12, fontWeight: '600' },
  healthOkText: { color: '#166534' },
  healthFailText: { color: '#991b1b' },
});
