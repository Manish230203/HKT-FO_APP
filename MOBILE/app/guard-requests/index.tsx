import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import {
  ArrowLeft,
  RefreshCw,
  User,
  Phone,
  Briefcase,
  Calendar,
  UserPlus,
  AlertCircle,
  ChevronRight,
  Info,
  MapPin,
  Clock,
  CheckCircle2,
  XCircle,
} from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { Config } from '../../constants/Config';
import {
  getPendingGuardRequests,
  getApprovedGuardRequests,
  GuardAccessRequest,
} from '../../services/guardRequestService';

const resolvePhotoUrl = (raw?: string | null): string | null => {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) return trimmed;
  return `${Config.BASE_URL}${trimmed.startsWith('/') ? '' : '/'}${trimmed}`;
};

export default function NewGuardRequestsScreen() {
  const router = useRouter();
  const { colors, isDark } = useTheme();
  const { t } = useLanguage();

  const [activeTab, setActiveTab] = useState<'pending' | 'approved'>('pending');
  const [pendingRequests, setPendingRequests] = useState<GuardAccessRequest[]>([]);
  const [approvedRequests, setApprovedRequests] = useState<GuardAccessRequest[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadRequests = useCallback(async (isPull = false) => {
    try {
      if (isPull) setRefreshing(true);
      else setLoading(true);
      setErrorMsg(null);
      const [pendingData, approvedData] = await Promise.all([
        getPendingGuardRequests(),
        getApprovedGuardRequests(),
      ]);
      setPendingRequests(pendingData);
      setApprovedRequests(approvedData);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.message || err?.message || t('failed_load_guard_requests'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [t]);

  const requests = activeTab === 'pending' ? pendingRequests : approvedRequests;

  useFocusEffect(
    useCallback(() => {
      loadRequests(false);
    }, [loadRequests])
  );

  const handleViewAndAssign = (req: GuardAccessRequest) => {
    router.push({
      pathname: '/guard-requests/[oid]',
      params: {
        oid: String(req.oid),
        requestData: JSON.stringify(req),
      },
    });
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top', 'left', 'right']}>
      {/* Header */}
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={[styles.iconBtn, { backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : colors.surfaceSecondary }]}
          activeOpacity={0.7}
        >
          <ArrowLeft color={colors.text} size={20} />
        </TouchableOpacity>
        <View style={styles.headerCenter}>
          <Text style={[styles.headerTitle, { color: colors.text }]}>{t('new_guard_requests')}</Text>
          <Text style={[styles.headerSub, { color: colors.textSecondary }]}>
            {requests.length} {activeTab === 'pending' ? t('pending') : t('approved_label')}
          </Text>
        </View>
        <TouchableOpacity
          onPress={() => loadRequests(true)}
          style={[styles.iconBtn, { backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : colors.surfaceSecondary }]}
          activeOpacity={0.7}
        >
          <RefreshCw color={colors.textSecondary} size={18} />
        </TouchableOpacity>
      </View>

      {/* Filter Tabs: Pending Requests | Approved Requests */}
      <View style={[styles.filterBar, { borderBottomColor: colors.border }]}>
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => setActiveTab('pending')}
          style={[
            styles.filterTab,
            {
              backgroundColor: activeTab === 'pending'
                ? '#2563EB'
                : (isDark ? 'rgba(255,255,255,0.06)' : colors.surfaceSecondary),
              borderColor: activeTab === 'pending' ? '#2563EB' : colors.border,
            },
          ]}
        >
          <Text
            style={[
              styles.filterTabText,
              { color: activeTab === 'pending' ? '#FFFFFF' : colors.textSecondary },
            ]}
          >
            {t('pending_requests_tab')} ({pendingRequests.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => setActiveTab('approved')}
          style={[
            styles.filterTab,
            {
              backgroundColor: activeTab === 'approved'
                ? '#2563EB'
                : (isDark ? 'rgba(255,255,255,0.06)' : colors.surfaceSecondary),
              borderColor: activeTab === 'approved' ? '#2563EB' : colors.border,
            },
          ]}
        >
          <Text
            style={[
              styles.filterTabText,
              { color: activeTab === 'approved' ? '#FFFFFF' : colors.textSecondary },
            ]}
          >
            {t('approved_requests_tab')} ({approvedRequests.length})
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadRequests(true)} tintColor="#3B82F6" />}
        showsVerticalScrollIndicator={false}
      >
        {loading ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color="#3B82F6" />
            <Text style={[styles.stateText, { color: colors.textSecondary }]}>{t('loading_guard_requests')}</Text>
          </View>
        ) : errorMsg ? (
          <View style={[styles.stateCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <AlertCircle color="#EF4444" size={40} />
            <Text style={[styles.stateTitle, { color: colors.text }]}>{t('error')}</Text>
            <Text style={[styles.stateText, { color: colors.textSecondary }]}>{errorMsg}</Text>
            <TouchableOpacity onPress={() => loadRequests(false)} style={styles.retryBtn} activeOpacity={0.85}>
              <Text style={styles.retryBtnText}>{t('retry')}</Text>
            </TouchableOpacity>
          </View>
        ) : requests.length === 0 ? (
          <View style={[styles.stateCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <UserPlus color={activeTab === 'pending' ? '#F59E0B' : '#22C55E'} size={44} />
            <Text style={[styles.stateTitle, { color: colors.text }]}>
              {activeTab === 'pending' ? t('no_guard_requests_title') : t('no_approved_requests_title')}
            </Text>
            <Text style={[styles.stateText, { color: colors.textSecondary }]}>
              {activeTab === 'pending' ? t('no_guard_requests_desc') : t('no_approved_requests_desc')}
            </Text>
          </View>
        ) : (
          <>
            {activeTab === 'pending' && (
              <View
                style={[
                  styles.infoBanner,
                  {
                    backgroundColor: isDark ? 'rgba(59, 130, 246, 0.12)' : '#EFF6FF',
                    borderColor: isDark ? 'rgba(59, 130, 246, 0.3)' : '#BFDBFE',
                  },
                ]}
              >
                <Info color="#3B82F6" size={18} style={{ marginTop: 1 }} />
                <Text style={[styles.infoBannerText, { color: isDark ? '#BFDBFE' : '#1E3A8A' }]}>
                  {t('guard_requests_info')}
                </Text>
              </View>
            )}
            {requests.map((req) => {
            const photoUrl = resolvePhotoUrl(req.id_photo_url);
            const dateStr = req.created_at
              ? new Date(req.created_at).toLocaleDateString('en-GB', {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                })
              : '—';

            return (
              <TouchableOpacity
                key={req.oid}
                activeOpacity={0.85}
                onPress={() => handleViewAndAssign(req)}
                style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}
              >
                <View style={styles.cardTopRow}>
                  <View style={[styles.avatarBox, { backgroundColor: isDark ? '#1E293B' : '#F1F5F9', borderColor: colors.border }]}>
                    {photoUrl ? (
                      <Image
                        source={{ uri: photoUrl, headers: { 'ngrok-skip-browser-warning': 'true' } }}
                        style={styles.avatarImg}
                      />
                    ) : (
                      <User color={colors.textSecondary} size={24} />
                    )}
                  </View>

                  <View style={{ flex: 1 }}>
                    <Text style={[styles.guardName, { color: colors.text }]}>{req.name}</Text>
                    <Text style={[styles.empCodeText, { color: '#3B82F6' }]}>
                      {t('employee_code')}: {req.emp_code || '—'}
                    </Text>
                  </View>

                  <View
                    style={[
                      styles.statusPill,
                      activeTab === 'approved' && {
                        backgroundColor: 'rgba(34, 197, 94, 0.15)',
                        borderColor: 'rgba(34, 197, 94, 0.4)',
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusPillText,
                        activeTab === 'approved' && { color: '#22C55E' },
                      ]}
                    >
                      {req.FO_status}
                    </Text>
                  </View>
                </View>

                <View style={[styles.metaBox, { backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#F8FAFC', borderColor: colors.border }]}>
                  <View style={styles.metaRow}>
                    <Phone color={colors.textSecondary} size={14} />
                    <Text style={[styles.metaText, { color: colors.text }]}>{req.new_mobile || '—'}</Text>
                  </View>
                  <View style={styles.metaRow}>
                    <Briefcase color={colors.textSecondary} size={14} />
                    <Text style={[styles.metaText, { color: colors.text }]}>{req.designation || 'Guard'}</Text>
                  </View>
                  {activeTab === 'approved' && !!req.site && (
                    <View style={styles.metaRow}>
                      <MapPin color={colors.textSecondary} size={14} />
                      <Text style={[styles.metaText, { color: colors.text }]}>
                        {t('assigned_site_label')}: {req.site}
                      </Text>
                    </View>
                  )}
                  <View style={styles.metaRow}>
                    <Calendar color={colors.textSecondary} size={14} />
                    <Text style={[styles.metaText, { color: colors.textSecondary }]}>
                      {t('request_date')}: {dateStr}
                    </Text>
                  </View>
                </View>

                {activeTab === 'pending' ? (
                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={() => handleViewAndAssign(req)}
                    style={styles.assignBtn}
                  >
                    <Text style={styles.assignBtnText}>{t('view_and_assign')}</Text>
                    <ChevronRight color="#FFFFFF" size={18} />
                  </TouchableOpacity>
                ) : (() => {
                  const adminSt = (req.Admin_status || '').toUpperCase();
                  const isBothDone = adminSt === 'APPROVED';
                  const isRejected = adminSt === 'REJECTED';
                  const statusBg = isBothDone
                    ? (isDark ? 'rgba(34, 197, 94, 0.14)' : '#ECFDF5')
                    : isRejected
                    ? (isDark ? 'rgba(239, 68, 68, 0.14)' : '#FEF2F2')
                    : (isDark ? 'rgba(245, 158, 11, 0.14)' : '#FFFBEB');
                  const statusBorder = isBothDone
                    ? (isDark ? 'rgba(34, 197, 94, 0.35)' : '#A7F3D0')
                    : isRejected
                    ? (isDark ? 'rgba(239, 68, 68, 0.35)' : '#FECACA')
                    : (isDark ? 'rgba(245, 158, 11, 0.35)' : '#FDE68A');
                  const statusColor = isBothDone ? '#16A34A' : isRejected ? '#DC2626' : '#D97706';

                  return (
                    <View style={[styles.approvalStatusBox, { backgroundColor: statusBg, borderColor: statusBorder }]}>
                      {isBothDone ? (
                        <CheckCircle2 color={statusColor} size={17} />
                      ) : isRejected ? (
                        <XCircle color={statusColor} size={17} />
                      ) : (
                        <Clock color={statusColor} size={17} />
                      )}
                      <Text style={[styles.approvalStatusText, { color: statusColor }]}>
                        {isBothDone
                          ? t('both_approvals_done_msg')
                          : isRejected
                          ? t('admin_rejected_msg')
                          : t('admin_approval_pending_msg')}
                      </Text>
                    </View>
                  );
                })()}
              </TouchableOpacity>
            );
          })}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCenter: { alignItems: 'center', flex: 1 },
  headerTitle: { fontSize: 17, fontWeight: '800' },
  headerSub: { fontSize: 12, marginTop: 2 },
  filterBar: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  filterTab: {
    flex: 1,
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterTabText: { fontSize: 13, fontWeight: '700' },
  approvalStatusBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  approvalStatusText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
  },
  scrollContent: { padding: 16, paddingBottom: 32 },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    marginBottom: 14,
  },
  infoBannerText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: '600',
  },
  centerBox: { paddingVertical: 60, alignItems: 'center', gap: 12 },
  stateCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 28,
    alignItems: 'center',
    gap: 10,
    marginTop: 20,
  },
  stateTitle: { fontSize: 17, fontWeight: '800', textAlign: 'center' },
  stateText: { fontSize: 13, textAlign: 'center', lineHeight: 19 },
  retryBtn: {
    marginTop: 8,
    backgroundColor: '#2563EB',
    paddingHorizontal: 22,
    paddingVertical: 10,
    borderRadius: 10,
  },
  retryBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
  card: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 16,
    marginBottom: 14,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12,
  },
  avatarBox: {
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImg: { width: '100%', height: '100%' },
  guardName: { fontSize: 16, fontWeight: '800' },
  empCodeText: { fontSize: 12, fontWeight: '700', marginTop: 2 },
  statusPill: {
    backgroundColor: 'rgba(245, 158, 11, 0.16)',
    borderColor: 'rgba(245, 158, 11, 0.4)',
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  statusPillText: { color: '#F59E0B', fontSize: 11, fontWeight: '800' },
  metaBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    gap: 6,
    marginBottom: 12,
  },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  metaText: { fontSize: 13, fontWeight: '600' },
  assignBtn: {
    backgroundColor: '#2563EB',
    borderRadius: 12,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  assignBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
});
