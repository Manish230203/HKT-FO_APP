import React, { useEffect, useState, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  Linking,
  AppState,
  Platform,
  ActivityIndicator,
} from 'react-native';
import * as Network from 'expo-network';
import { WifiOff, Settings, RefreshCw, AlertCircle, Signal } from 'lucide-react-native';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';

export default function NetworkGuard({ children }: { children: React.ReactNode }) {
  const { t } = useLanguage();
  const { colors, isDark } = useTheme();

  const [isOffline, setIsOffline] = useState<boolean>(false);
  const [checking, setChecking] = useState<boolean>(false);
  const isCheckingRef = useRef<boolean>(false);

  // Fast HTTP reachability probe with a strict 3-second timeout
  const probeReachability = useCallback(async (): Promise<boolean> => {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3000);

      const res = await fetch('https://clients3.google.com/generate_204', {
        method: 'HEAD',
        cache: 'no-store',
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      return res.status === 204 || res.status === 200 || res.ok;
    } catch {
      return false;
    }
  }, []);

  const checkConnectionStatus = useCallback(async (showLoading = false) => {
    if (isCheckingRef.current) return;
    isCheckingRef.current = true;
    if (showLoading) setChecking(true);

    try {
      const state = await Network.getNetworkStateAsync();

      // If hardware connection is completely off (Mobile Data & Wi-Fi both disabled)
      if (!state.isConnected) {
        setIsOffline(true);
        return;
      }

      // If connected to network, verify actual internet reachability
      if (state.isInternetReachable === false) {
        const reachable = await probeReachability();
        setIsOffline(!reachable);
        return;
      }

      // If state says connected and reachable
      setIsOffline(false);
    } catch (err) {
      console.warn('Error reading network state, probing fallback:', err);
      const reachable = await probeReachability();
      setIsOffline(!reachable);
    } finally {
      if (showLoading) setChecking(false);
      isCheckingRef.current = false;
    }
  }, [probeReachability]);

  useEffect(() => {
    // 1. Initial check when app opens
    checkConnectionStatus(false);

    // 2. Network state listener for instant reaction
    let subscription: any = null;
    try {
      subscription = Network.addNetworkStateListener((state) => {
        if (!state.isConnected) {
          setIsOffline(true);
        } else if (state.isInternetReachable !== false) {
          setIsOffline(false);
        } else {
          checkConnectionStatus(false);
        }
      });
    } catch (e) {
      console.warn('Network listener error:', e);
    }

    // 3. AppState change listener (e.g. user pulls down notification shade or returns from Settings)
    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        checkConnectionStatus(false);
      }
    });

    // 4. Polling heartbeat only while offline to auto-resume as soon as data is turned on
    let interval: ReturnType<typeof setInterval> | null = null;
    if (isOffline) {
      interval = setInterval(() => {
        checkConnectionStatus(false);
      }, 4000);
    }

    return () => {
      if (subscription?.remove) subscription.remove();
      appStateSub.remove();
      if (interval) clearInterval(interval);
    };
  }, [checkConnectionStatus, isOffline]);

  const handleOpenSettings = async () => {
    if (Platform.OS === 'android') {
      try {
        await Linking.sendIntent('android.settings.WIRELESS_SETTINGS');
      } catch {
        try {
          await Linking.sendIntent('android.settings.DATA_ROAMING_SETTINGS');
        } catch {
          Linking.openSettings();
        }
      }
    } else {
      Linking.openSettings();
    }
  };

  const handleManualRetry = () => {
    checkConnectionStatus(true);
  };

  return (
    <View style={{ flex: 1 }}>
      {children}

      <Modal
        visible={isOffline}
        animationType="fade"
        transparent={true}
        statusBarTranslucent={true}
      >
        <View style={[styles.backdrop, { backgroundColor: isDark ? 'rgba(10, 17, 40, 0.95)' : 'rgba(15, 23, 42, 0.85)' }]}>
          <View style={[styles.card, { backgroundColor: isDark ? '#1E293B' : '#FFFFFF', borderColor: isDark ? 'rgba(255, 255, 255, 0.1)' : '#E2E8F0' }]}>
            {/* Header Badge */}
            <View style={styles.badgeRow}>
              <View style={styles.badge}>
                <Signal size={12} color="#EF4444" style={{ marginRight: 4 }} />
                <Text style={styles.badgeText}>
                  {t('internet_required_badge') || 'INTERNET REQUIRED'}
                </Text>
              </View>
            </View>

            {/* Glowing Icon */}
            <View style={styles.iconContainer}>
              <WifiOff size={42} color="#EF4444" />
            </View>

            {/* Title & Message */}
            <Text style={[styles.title, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>
              {t('no_internet_title') || 'No Internet Connection'}
            </Text>

            <Text style={[styles.message, { color: isDark ? '#94A3B8' : '#64748B' }]}>
              {t('no_internet_message') || 'Please turn on Mobile Data or Wi-Fi to use the Field Officer app. An active internet connection is required for attendance, patrolling, and visit reporting.'}
            </Text>

            {/* Helpful info box */}
            <View style={[styles.infoBox, { backgroundColor: isDark ? 'rgba(239, 68, 68, 0.08)' : '#FEF2F2', borderColor: isDark ? 'rgba(239, 68, 68, 0.2)' : '#FCA5A5' }]}>
              <AlertCircle size={16} color="#EF4444" style={{ marginRight: 8, marginTop: 1 }} />
              <Text style={[styles.infoText, { color: isDark ? '#FCA5A5' : '#B91C1C' }]}>
                {t('internet_sync_notice') || 'Attendance, tour checklists, and real-time site visits sync only when internet is enabled.'}
              </Text>
            </View>

            {/* Action Buttons */}
            <View style={styles.buttonContainer}>
              <TouchableOpacity
                style={styles.primaryButton}
                activeOpacity={0.8}
                onPress={handleOpenSettings}
              >
                <Settings size={18} color="#FFFFFF" style={{ marginRight: 8 }} />
                <Text style={styles.primaryButtonText}>
                  {t('open_network_settings') || 'Open Network Settings'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.secondaryButton, { borderColor: isDark ? '#334155' : '#CBD5E1', backgroundColor: isDark ? '#0F172A' : '#F8FAFC' }]}
                activeOpacity={0.7}
                onPress={handleManualRetry}
                disabled={checking}
              >
                {checking ? (
                  <ActivityIndicator size="small" color="#3B82F6" />
                ) : (
                  <>
                    <RefreshCw size={17} color={isDark ? '#94A3B8' : '#475569'} style={{ marginRight: 6 }} />
                    <Text style={[styles.secondaryButtonText, { color: isDark ? '#E2E8F0' : '#334155' }]}>
                      {t('check_internet_connection') || 'Check Connection'}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 400,
    borderRadius: 24,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.35,
    shadowRadius: 20,
    elevation: 12,
  },
  badgeRow: {
    width: '100%',
    alignItems: 'center',
    marginBottom: 16,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.3)',
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#EF4444',
    letterSpacing: 0.5,
  },
  iconContainer: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 18,
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.25)',
  },
  title: {
    fontSize: 21,
    fontWeight: '700',
    marginBottom: 10,
    textAlign: 'center',
    letterSpacing: -0.3,
  },
  message: {
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center',
    marginBottom: 18,
    paddingHorizontal: 4,
  },
  infoBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 22,
    width: '100%',
  },
  infoText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 18,
    fontWeight: '500',
  },
  buttonContainer: {
    width: '100%',
    gap: 10,
  },
  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#3B82F6',
    paddingVertical: 14,
    borderRadius: 14,
    width: '100%',
    shadowColor: '#3B82F6',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 13,
    borderRadius: 14,
    borderWidth: 1,
    width: '100%',
  },
  secondaryButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
});
