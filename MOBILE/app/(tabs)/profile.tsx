import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  ArrowLeft,
  Calendar,
  MapPin,
  ShieldCheck,
  User,
  LogOut,
} from 'lucide-react-native';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { CustomAlertModal } from '../../components/ui/CustomAlertModal';
import { SwipeableBackWrapper } from '../../components/SwipeableBackWrapper';
import { StatusBar } from 'react-native';
import { Config } from '../../constants/Config';
import { useAttendance } from '../../context/AttendanceContext';

export default function ProfileScreen() {
  const { colors, isDark } = useTheme();
  const styles = React.useMemo(() => getStyles(colors, isDark), [colors, isDark]);
  const { user, logout, profileImage } = useAuth();
  const { profileData } = useAttendance();
  const { t } = useLanguage();
  const router = useRouter();
  const [showSignOutConfirm, setShowSignOutConfirm] = useState(false);
  const [imageLoadFailed, setImageLoadFailed] = useState(false);

  const resolvedProfileUri = React.useMemo(() => {
    let raw = profileImage || (profileData && profileData.profile_photo);
    if (!raw && user) {
      const empId = user.id || (user as any).oid || user.employee_id || (user as any).emp_code;
      if (empId) raw = `/uploads/${empId}.jpg`;
    }
    if (!raw || String(raw).trim() === '' || String(raw) === 'null' || String(raw) === 'undefined') return null;
    const trimmed = String(raw).trim();
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('file://')) return trimmed;
    return `${Config.BASE_URL}${trimmed.startsWith('/') ? '' : '/'}${trimmed}`;
  }, [profileImage, profileData, user]);

  React.useEffect(() => {
    setImageLoadFailed(false);
  }, [resolvedProfileUri]);

  const handleSignOut = async () => {
    setShowSignOutConfirm(false);
    await logout();
    router.replace('/lang/lang-selection');
  };

  const formatJoinDate = (dStr?: string | null) => {
    if (!dStr) return 'Aug 29, 2016';
    try {
      const d = new Date(dStr);
      if (isNaN(d.getTime())) return dStr;
      return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    } catch {
      return dStr;
    }
  };

  const calculateTenure = (dStr?: string | null) => {
    if (!dStr) return '9 Years, 6 Months';
    try {
      const start = new Date(dStr);
      const now = new Date();
      if (isNaN(start.getTime())) return '9 Years, 6 Months';
      let years = now.getFullYear() - start.getFullYear();
      let months = now.getMonth() - start.getMonth();
      if (months < 0) {
        years--;
        months += 12;
      }
      return `${years} Years, ${months} Months`;
    } catch {
      return '9 Years, 6 Months';
    }
  };

  const joiningDateFormatted = formatJoinDate(user?.date_of_joining);
  const tenureFormatted = calculateTenure(user?.date_of_joining);
  const clientNameVal = user?.client_name || 'Unique Delta Force Pvt. Ltd.';
  const branchNameVal = user?.branch_name || 'Pune';
  const siteNameVal = user?.site_name || (user?.site_id === 192 ? 'UDF KASARWADI PUNE' : (user?.site_id ? `Site #${user.site_id}` : 'UDF KASARWADI PUNE'));

  return (
    <SwipeableBackWrapper>
      <SafeAreaView style={styles.container}>
        <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
        <ScrollView contentContainerStyle={styles.content}>
          {/* 1. EXECUTIVE PROFILE HEADER CARD */}
          <View style={styles.executiveHeaderCard}>
            <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
              <ArrowLeft color="#3B82F6" size={22} />
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => router.push({ pathname: '/settings', params: { autoUpload: 'true' } })}
              style={styles.avatarBox}
            >
              {resolvedProfileUri && !imageLoadFailed ? (
                <Image
                  source={{
                    uri: resolvedProfileUri,
                    headers: { 'ngrok-skip-browser-warning': 'true' },
                  }}
                  style={styles.avatarImage}
                  onError={() => setImageLoadFailed(true)}
                />
              ) : (
                <User color={colors.primary} size={36} />
              )}
            </TouchableOpacity>

            <Text style={styles.execLabel}>{t('exec_profile')}</Text>
            <Text style={styles.execName}>{user?.name || 'Manish Kenjale'}</Text>

            <View style={styles.pillsRow}>
              <View style={styles.activeBadge}>
                <ShieldCheck color="#10B981" size={14} style={{ marginRight: 4 }} />
                <Text style={styles.activeBadgeText}>{t('active_engagement')}</Text>
              </View>
            </View>
          </View>

          {/* 2. CAREER & DEPLOYMENT SECTION */}
          <Text style={styles.sectionHeaderTitle}>{t('career_deployment')}</Text>

          {/* Joining Date & Tenure Card */}
          <View style={styles.detailsCard}>
            <View style={styles.cardRowHeader}>
              <Text style={styles.fieldLabel}>{t('joining_date')}</Text>
              <Calendar color="#3B82F6" size={20} />
            </View>
            <Text style={styles.mainValText}>{joiningDateFormatted}</Text>

            <Text style={[styles.fieldLabel, { marginTop: 16 }]}>{t('tenure')}</Text>
            <Text style={styles.mainValText}>{tenureFormatted}</Text>
          </View>

          {/* Deployment Date & Site Card */}
          <View style={styles.detailsCard}>
            <View style={styles.cardRowHeader}>
              <Text style={styles.fieldLabel}>{t('deployment_date')}</Text>
              <MapPin color="#3B82F6" size={20} />
            </View>
            <Text style={styles.mainValText}>{joiningDateFormatted}</Text>

            <View style={styles.subDetailPill}>
              <Text style={styles.pillLabel}>{t('client')}</Text>
              <Text style={styles.pillValue}>{clientNameVal}</Text>
            </View>

            <View style={styles.subDetailPill}>
              <Text style={styles.pillLabel}>{t('branch')}</Text>
              <Text style={styles.pillValue}>{branchNameVal}</Text>
            </View>

            <View style={styles.subDetailPill}>
              <Text style={styles.pillLabel}>{t('site')}</Text>
              <Text style={styles.pillValue}>{siteNameVal}</Text>
            </View>
          </View>

          {/* Sign Out Action Button */}
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => setShowSignOutConfirm(true)}
            style={styles.signOutBtn}
          >
            <LogOut color="#FFFFFF" size={18} style={{ marginRight: 8 }} />
            <Text style={styles.signOutBtnText}>{t('sign_out_session')}</Text>
          </TouchableOpacity>

          <Text style={styles.copyrightText}>© 2026 HUMANKIND TECHNOLOGY</Text>
        </ScrollView>

        <CustomAlertModal
          visible={showSignOutConfirm}
          title={t('logout')}
          message={t('confirm_logout')}
          type="error"
          onClose={() => setShowSignOutConfirm(false)}
          onConfirm={handleSignOut}
          confirmText={t('logout').toUpperCase()}
        />
      </SafeAreaView>
    </SwipeableBackWrapper>
  );
}

const getStyles = (colors: any, isDark: boolean) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: 16,
    paddingBottom: 40,
  },

  /* EXECUTIVE PROFILE HEADER CARD */
  executiveHeaderCard: {
    backgroundColor: colors.card,
    borderRadius: 24,
    padding: 20,
    marginBottom: 24,
    position: 'relative',
    borderWidth: 1,
    borderColor: colors.border,
  },
  backBtn: {
    alignSelf: 'flex-start',
    padding: 4,
    marginBottom: 12,
  },
  avatarBox: {
    position: 'absolute',
    top: 20,
    right: 20,
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: isDark ? '#1E293B' : colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#3B82F6',
    overflow: 'hidden',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
    borderRadius: 34,
  },
  execLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: '#3B82F6',
    letterSpacing: 0.8,
  },
  execName: {
    fontSize: 24,
    fontWeight: '800',
    color: colors.text,
    marginTop: 4,
  },
  execRole: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
    marginTop: 2,
    letterSpacing: 0.5,
  },
  pillsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 16,
    flexWrap: 'wrap',
  },
  empBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: isDark ? '#1E293B' : colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },
  empBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.text,
  },
  activeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.3)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },
  activeBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#10B981',
  },

  /* SECTION TITLE */
  sectionHeaderTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
    marginBottom: 16,
  },

  /* DETAILS CARDS */
  detailsCard: {
    backgroundColor: colors.card,
    borderRadius: 24,
    padding: 20,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardRowHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.textSecondary,
    letterSpacing: 0.8,
  },
  mainValText: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.text,
    marginTop: 4,
  },
  subDetailPill: {
    backgroundColor: isDark ? '#1E293B' : colors.surfaceSecondary,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 16,
    marginTop: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  pillLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.textMuted,
    letterSpacing: 0.5,
  },
  pillValue: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },

  /* SIGN OUT BUTTON */
  signOutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#E11D48',
    paddingVertical: 14,
    borderRadius: 16,
    marginTop: 12,
    marginBottom: 8,
  },
  signOutBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  copyrightText: {
    textAlign: 'center',
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
    marginTop: 16,
  },
});
