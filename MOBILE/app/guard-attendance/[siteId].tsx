import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  StatusBar,
  NativeSyntheticEvent,
  NativeScrollEvent,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams, Stack } from 'expo-router';
import {
  ArrowLeft,
  CheckCircle2,
  AlertTriangle,
  Users,
  Shield,
  Clock,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import {
  getSiteManpowerDetails,
  SiteManpowerResponse,
  SiteShift,
  SiteDesignationBreakdown,
  SiteManpowerKPI,
} from '../../services/guardAttendanceService';

export default function SiteManpowerScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    siteId: string;
    siteName?: string;
    siteCode?: string;
    clientName?: string;
  }>();

  const siteId = params.siteId;
  const initialSiteName = params.siteName || 'Site Manpower';
  const initialSiteCode = params.siteCode || `SIT-${siteId}`;
  const initialClientName = params.clientName || 'Corporate Client';

  const { colors, isDark } = useTheme();
  const { t } = useLanguage();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedShift, setSelectedShift] = useState<string>('all');
  const [scrollProgress, setScrollProgress] = useState(0);
  const scrollOffsetXRef = useRef(0);
  const [data, setData] = useState<SiteManpowerResponse | null>(null);
  const shiftScrollRef = useRef<any>(null);

  const scrollLeft = () => {
    shiftScrollRef.current?.scrollTo({ x: Math.max(0, scrollOffsetXRef.current - 180), animated: true });
  };
  const scrollRight = () => {
    shiftScrollRef.current?.scrollTo({ x: scrollOffsetXRef.current + 180, animated: true });
  };

  const handleShiftScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, layoutMeasurement, contentSize } = event.nativeEvent;
    scrollOffsetXRef.current = contentOffset.x;
    const maxOffset = contentSize.width - layoutMeasurement.width;
    if (maxOffset > 0) {
      const newProgress = Math.min(1, Math.max(0, contentOffset.x / maxOffset));
      setScrollProgress((prev) => (Math.abs(prev - newProgress) > 0.05 ? newProgress : prev));
    }
  };

  const loadSiteData = useCallback(async (shift: string = selectedShift) => {
    if (!siteId) return;
    try {
      setLoading(true);
      const res = await getSiteManpowerDetails(siteId, shift);
      if (res) {
        setData(res);
      }
    } catch (err) {
      console.error('Error fetching site manpower:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [siteId, selectedShift]);

  useEffect(() => {
    loadSiteData(selectedShift);
  }, [selectedShift, loadSiteData]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    loadSiteData(selectedShift);
  }, [selectedShift, loadSiteData]);

  const siteName = data?.site?.site_name || initialSiteName;
  const siteCode = data?.site?.site_code || initialSiteCode;
  const clientName = data?.site?.client_name || initialClientName;

  const shifts: SiteShift[] = useMemo(() => {
    return data?.shifts && data.shifts.length > 0
      ? data.shifts
      : [
          { id: 'all', name: 'All Shifts', time_range: '24 Hours' },
          { id: 'morning', name: 'Morning Shift', time_range: '06:00 - 14:00' },
          { id: 'day', name: 'Day Shift', time_range: '14:00 - 22:00' },
          { id: 'night', name: 'Night Shift', time_range: '22:00 - 06:00' },
        ];
  }, [data?.shifts]);

  const kpi: SiteManpowerKPI = useMemo(() => {
    return data?.kpi || {
      required: 0,
      present: 0,
      shortage: 0,
      deployment_percentage: 0,
    };
  }, [data?.kpi]);

  const designations: SiteDesignationBreakdown[] = useMemo(() => {
    return data?.designations || [];
  }, [data?.designations]);

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
      <StatusBar barStyle={isDark ? "light-content" : "dark-content"} />
      {/* Hide Expo Router stack header to eliminate duplicate top bar & second back button */}
      <Stack.Screen options={{ headerShown: false }} />

      {/* TOP NAVIGATION BAR */}
      <View style={[styles.topBar, { borderBottomColor: colors.border }]}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={[styles.navIconButton, { backgroundColor: isDark ? 'rgba(255, 255, 255, 0.05)' : colors.surfaceSecondary }]}
          activeOpacity={0.7}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        >
          <ArrowLeft color={colors.text} size={22} />
        </TouchableOpacity>

        <View style={styles.headerCenter}>
          <Text style={[styles.siteHeaderTitle, { color: colors.text }]} numberOfLines={1}>
            {siteName}
          </Text>
          <Text style={[styles.siteHeaderSub, { color: colors.textSecondary }]} numberOfLines={1}>
            Site Code: {siteCode} • {clientName}
          </Text>
        </View>

        <TouchableOpacity onPress={onRefresh} style={[styles.navIconButton, { backgroundColor: isDark ? 'rgba(255, 255, 255, 0.05)' : colors.surfaceSecondary }]} activeOpacity={0.7}>
          <RefreshCw color={colors.textSecondary} size={18} />
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#00D2FF" />}
        showsVerticalScrollIndicator={false}
      >
        {/* SHIFT SELECTOR HORIZONTAL TABS (OPTION 1) */}
        <View style={styles.shiftSection}>
          <View style={styles.shiftSectionHeader}>
            <View style={styles.shiftTitleRow}>
              <Clock size={15} color="#00D2FF" style={{ marginRight: 6 }} />
              <Text style={[styles.shiftSectionTitle, { color: colors.text }]}>{t('shift_roster')}</Text>
            </View>
            <View style={[styles.shiftCountPill, { backgroundColor: isDark ? 'rgba(0, 210, 255, 0.1)' : '#E0F2FE', borderColor: isDark ? 'rgba(0, 210, 255, 0.28)' : '#BAE6FD' }]}>
              <Text style={[styles.shiftCountPillText, { color: isDark ? '#38BDF8' : '#0284C7' }]}>
                {shifts.length} Shifts
              </Text>
            </View>
          </View>

          <View style={styles.shiftScrollWrapper}>
            {/* Floating Left Chevron Button */}
            {shifts.length > 2 && scrollProgress > 0.05 && (
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={scrollLeft}
                style={[
                  styles.floatingArrow,
                  styles.floatingArrowLeft,
                  {
                    backgroundColor: isDark ? 'rgba(15, 26, 54, 0.94)' : 'rgba(255, 255, 255, 0.96)',
                    borderColor: isDark ? 'rgba(0, 210, 255, 0.45)' : '#BAE6FD',
                  },
                ]}
              >
                <ChevronLeft size={16} color="#00D2FF" />
              </TouchableOpacity>
            )}

            <ScrollView
              ref={shiftScrollRef}
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.shiftTabsScroll}
              onScroll={handleShiftScroll}
              scrollEventThrottle={16}
            >
              {shifts.map((sh) => {
                const isActive = selectedShift === sh.id;
                return (
                  <TouchableOpacity
                    key={sh.id}
                    style={[
                      styles.shiftTab,
                      { backgroundColor: isDark ? '#0F1A36' : colors.card, borderColor: colors.border },
                      isActive && styles.shiftTabActive,
                    ]}
                    activeOpacity={0.8}
                    onPress={() => setSelectedShift(sh.id)}
                  >
                    <View style={styles.shiftTabHeader}>
                      {isActive && <View style={styles.activeDot} />}
                      <Text style={[styles.shiftTabText, { color: colors.textSecondary }, isActive && styles.shiftTabTextActive]}>
                        {sh.name}
                      </Text>
                    </View>
                    {sh.time_range && (
                      <Text style={[styles.shiftTimeText, { color: colors.placeholder }, isActive && styles.shiftTimeTextActive]}>
                        {sh.time_range}
                      </Text>
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {/* Floating Right Chevron Button */}
            {shifts.length > 2 && scrollProgress < 0.9 && (
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={scrollRight}
                style={[
                  styles.floatingArrow,
                  styles.floatingArrowRight,
                  {
                    backgroundColor: isDark ? 'rgba(15, 26, 54, 0.94)' : 'rgba(255, 255, 255, 0.96)',
                    borderColor: isDark ? 'rgba(0, 210, 255, 0.45)' : '#BAE6FD',
                  },
                ]}
              >
                <ChevronRight size={16} color="#00D2FF" />
              </TouchableOpacity>
            )}
          </View>

          {/* Pagination Dots (Option 1) */}
          {shifts.length > 2 && (
            <View style={styles.dotsContainer}>
              {Array.from({ length: Math.min(Math.max(shifts.length, 3), 5) }).map((_, idx, arr) => {
                const activeDotIdx = Math.min(arr.length - 1, Math.floor(scrollProgress * arr.length));
                const isDotActive = idx === activeDotIdx;
                return (
                  <View
                    key={idx}
                    style={[
                      styles.dot,
                      isDotActive ? styles.dotActive : (isDark ? styles.dotInactiveDark : styles.dotInactiveLight),
                    ]}
                  />
                );
              })}
            </View>
          )}
        </View>

        {loading ? (
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color="#00D2FF" />
            <Text style={[styles.loadingText, { color: colors.textSecondary }]}>{t('fetching_manpower_counts')}</Text>
          </View>
        ) : (
          <>
            {/* DEPLOYMENT SUMMARY (2x2 GRID - Option B: Roster Deployed & Live Punches) */}
            <View style={styles.sectionHeaderBox}>
              <Text style={[styles.sectionHeaderText, { color: colors.text }]}>{t('deployment_summary')}</Text>
            </View>

            <View style={styles.kpiGrid}>
              {/* Row 1: Required & Deployed */}
              <View style={styles.kpiRow}>
                {/* Required Card */}
                <View style={[styles.kpiCard, styles.kpiCardRequired, { backgroundColor: isDark ? '#0F1A36' : colors.card }]}>
                  <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>{t('required_label')}</Text>
                  <Text style={[styles.kpiValueWhite, { color: colors.text }]}>{kpi.required} Guards</Text>
                </View>

                {/* Deployed (Roster Strength) Card */}
                <View style={[styles.kpiCard, styles.kpiCardDeployed, { backgroundColor: isDark ? '#0F1A36' : colors.card, borderColor: isDark ? 'rgba(59, 130, 246, 0.45)' : '#BFDBFE' }]}>
                  <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>{t('deployed_roster')}</Text>
                  <Text style={[styles.kpiValueCyan, { color: isDark ? '#60A5FA' : '#2563EB' }]}>{kpi.deployed ?? kpi.present} Guards</Text>
                </View>
              </View>

              {/* Row 2: Live Present & Shortage */}
              <View style={styles.kpiRow}>
                {/* Live Present (Today's Punches) Card */}
                {(() => {
                  const liveCount = kpi.live_present ?? kpi.present;
                  const isZero = liveCount === 0 && kpi.required > 0;
                  return (
                    <View style={[styles.kpiCard, isZero ? styles.kpiCardZero : styles.kpiCardPresent, { backgroundColor: isDark ? '#0F1A36' : colors.card }]}>
                      <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>{t('live_present')}</Text>
                      <Text style={isZero ? styles.kpiValueRed : styles.kpiValueGreen}>
                        {liveCount} Guards
                      </Text>
                    </View>
                  );
                })()}

                {/* Shortage Card with Attendance Percentage */}
                <View style={[styles.kpiCard, kpi.shortage > 0 ? styles.kpiCardShortage : styles.kpiCardPresent, { backgroundColor: isDark ? '#0F1A36' : colors.card }]}>
                  <View style={styles.kpiHeaderRow}>
                    <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>{t('shortage')}</Text>
                    <View style={kpi.shortage > 0 ? styles.shortagePill : styles.optimalPill}>
                      <Text style={kpi.shortage > 0 ? styles.shortagePillText : styles.optimalPillText}>
                        {kpi.shortage > 0 ? `-${kpi.shortage}` : '0'}
                      </Text>
                    </View>
                  </View>
                  <Text style={[styles.attendanceSubText, { color: colors.textSecondary }]}>{kpi.deployment_percentage}% Punched</Text>
                </View>
              </View>
            </View>

            {/* DESIGNATION-WISE BREAKDOWN */}
            <View style={[styles.sectionHeaderBox, { marginTop: 22 }]}>
              <Text style={[styles.sectionHeaderText, { color: colors.text }]}>{t('designation_breakdown')}</Text>
            </View>

            {designations.length === 0 ? (
              <View style={[styles.emptyDesignationCard, { backgroundColor: isDark ? '#0F1A36' : colors.card, borderColor: colors.border }]}>
                <Users color={colors.textSecondary} size={32} />
                <Text style={[styles.emptyDesignationText, { color: colors.textSecondary }]}>
                  No active guard roles recorded for this shift.
                </Text>
              </View>
            ) : (
              <View
                style={[
                  styles.insetMasterCard,
                  {
                    backgroundColor: isDark ? '#0F1A36' : colors.card,
                    borderColor: isDark ? 'rgba(56, 189, 248, 0.35)' : '#BAE6FD',
                  },
                ]}
              >
                {designations.map((desig, index) => {
                  const liveCount = desig.live_present ?? desig.present;
                  const deployedCount = desig.deployed ?? desig.required;
                  const hasShortage = desig.shortage > 0;
                  const isLast = index === designations.length - 1;

                  return (
                    <View
                      key={desig.key}
                      style={[
                        styles.insetRow,
                        !isLast && [styles.insetRowBorder, { borderBottomColor: isDark ? 'rgba(255, 255, 255, 0.08)' : colors.border }],
                      ]}
                    >
                      {/* Top Row: Role Title on Left, Status Pill on Right */}
                      <View style={styles.insetRowTop}>
                        <Text style={[styles.insetRoleTitle, { color: colors.text }]}>
                          {desig.title}
                        </Text>

                        {/* Status Badge (Reduced Compact Size, Border-Free) */}
                        {hasShortage ? (
                          <View style={[styles.shortagePillCompact, { backgroundColor: isDark ? 'rgba(239, 68, 68, 0.16)' : '#FEF2F2' }]}>
                            <Text style={[styles.shortagePillTextCompact, { color: isDark ? '#EF4444' : '#DC2626' }]}>-{desig.shortage} Shortage</Text>
                          </View>
                        ) : (
                          <View style={[styles.optimalPillCompact, { backgroundColor: isDark ? 'rgba(34, 197, 94, 0.16)' : '#F0FDF4' }]}>
                            <CheckCircle2 color={isDark ? '#22C55E' : '#15803D'} size={12} style={{ marginRight: 3 }} />
                            <Text style={[styles.optimalPillTextCompact, { color: isDark ? '#22C55E' : '#15803D' }]}>{t('optimal')}</Text>
                          </View>
                        )}
                      </View>

                      {/* Bottom Row: Compact Stat Chips (Req, Dep, Live) without percentage or borders */}
                      <View style={styles.statChipsRow}>
                        <View style={[styles.statChip, { backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : '#F1F5F9' }]}>
                          <Text style={[styles.statChipLabel, { color: colors.textSecondary }]}>{t('req_short')}</Text>
                          <Text style={[styles.statChipVal, { color: colors.text }]}>{desig.required}</Text>
                        </View>

                        <View style={[styles.statChip, { backgroundColor: isDark ? 'rgba(59, 130, 246, 0.18)' : '#EFF6FF' }]}>
                          <Text style={[styles.statChipLabel, { color: isDark ? '#60A5FA' : '#2563EB' }]}>{t('dep_short')}</Text>
                          <Text style={[styles.statChipVal, { color: isDark ? '#60A5FA' : '#2563EB' }]}>{deployedCount}</Text>
                        </View>

                        <View style={[styles.statChip, { backgroundColor: liveCount > 0 ? (isDark ? 'rgba(34, 197, 94, 0.16)' : '#F0FDF4') : (isDark ? 'rgba(239, 68, 68, 0.16)' : '#FEF2F2') }]}>
                          <Text style={[styles.statChipLabel, { color: liveCount > 0 ? (isDark ? '#22C55E' : '#15803D') : (isDark ? '#EF4444' : '#DC2626') }]}>{t('live_short')}</Text>
                          <Text style={[styles.statChipVal, { color: liveCount > 0 ? (isDark ? '#22C55E' : '#15803D') : (isDark ? '#EF4444' : '#DC2626') }]}>{liveCount}</Text>
                        </View>
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    minHeight: 56,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.08)',
  },
  navIconButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 8,
  },
  siteHeaderTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.3,
    textAlign: 'center',
  },
  siteHeaderSub: {
    color: '#94A3B8',
    fontSize: 11,
    marginTop: 2,
    textAlign: 'center',
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 36,
  },
  shiftSection: {
    marginBottom: 16,
  },
  shiftSectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
    paddingHorizontal: 2,
  },
  shiftTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  shiftSectionTitle: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  shiftCountPill: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 12,
    borderWidth: 1,
  },
  shiftCountPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  shiftScrollWrapper: {
    position: 'relative',
    justifyContent: 'center',
  },
  floatingArrow: {
    position: 'absolute',
    top: '50%',
    marginTop: -16,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.35,
    shadowRadius: 4,
    elevation: 6,
    zIndex: 10,
  },
  floatingArrowLeft: {
    left: 2,
  },
  floatingArrowRight: {
    right: 2,
  },
  dotsContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 10,
  },
  dot: {
    height: 4,
    borderRadius: 2,
  },
  dotActive: {
    width: 18,
    backgroundColor: '#00D2FF',
  },
  dotInactiveDark: {
    width: 5,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
  },
  dotInactiveLight: {
    width: 5,
    backgroundColor: '#CBD5E1',
  },
  shiftTabsScroll: {
    gap: 8,
    paddingVertical: 4,
  },
  shiftTab: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: '#0F1A36',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    alignItems: 'center',
  },
  shiftTabActive: {
    backgroundColor: '#00D2FF',
    borderColor: '#38BDF8',
    shadowColor: '#00D2FF',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.5,
    shadowRadius: 8,
    elevation: 4,
  },
  shiftTabHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  activeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#0A1128',
    marginRight: 6,
  },
  shiftTabText: {
    color: '#94A3B8',
    fontSize: 13,
    fontWeight: '600',
  },
  shiftTabTextActive: {
    color: '#0A1128',
    fontWeight: '800',
  },
  shiftTimeText: {
    color: '#64748B',
    fontSize: 10,
    marginTop: 2,
  },
  shiftTimeTextActive: {
    color: '#0A1128',
    fontWeight: '600',
  },

  sectionHeaderBox: {
    marginBottom: 12,
  },
  sectionHeaderText: {
    color: '#E2E8F0',
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  kpiGrid: {
    gap: 12,
  },
  kpiRow: {
    flexDirection: 'row',
    gap: 12,
  },
  kpiCard: {
    flex: 1,
    backgroundColor: '#0F1A36',
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    padding: 14,
    justifyContent: 'center',
    minHeight: 82,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28,
    shadowRadius: 8,
    elevation: 4,
  },
  kpiCardRequired: {
    borderColor: 'rgba(56, 189, 248, 0.4)',
  },
  kpiCardDeployed: {
    borderColor: 'rgba(0, 210, 255, 0.48)',
  },
  kpiCardPresent: {
    borderColor: 'rgba(34, 197, 94, 0.45)',
  },
  kpiCardZero: {
    borderColor: 'rgba(239, 68, 68, 0.45)',
  },
  kpiCardShortage: {
    borderColor: 'rgba(239, 68, 68, 0.45)',
  },
  kpiLabel: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '500',
    marginBottom: 4,
  },
  kpiValueWhite: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '800',
  },
  kpiValueGreen: {
    color: '#22C55E',
    fontSize: 17,
    fontWeight: '800',
  },
  kpiValueRed: {
    color: '#F87171',
    fontSize: 17,
    fontWeight: '800',
  },
  kpiValueCyan: {
    color: '#00D2FF',
    fontSize: 17,
    fontWeight: '800',
  },
  attendanceSubText: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '600',
    marginTop: 3,
    marginBottom: 2,
  },
  kpiHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  shortagePill: {
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.45)',
  },
  shortagePillText: {
    color: '#EF4444',
    fontSize: 14,
    fontWeight: '800',
  },
  optimalPill: {
    backgroundColor: 'rgba(34, 197, 94, 0.2)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(34, 197, 94, 0.5)',
  },
  optimalPillText: {
    color: '#10B981',
    fontSize: 14,
    fontWeight: '800',
  },
  insetMasterCard: {
    backgroundColor: '#0F1A36',
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: 'rgba(56, 189, 248, 0.35)',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28,
    shadowRadius: 8,
    elevation: 4,
    marginBottom: 20,
  },
  insetRow: {
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  insetRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.08)',
  },
  insetRowTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 8,
    gap: 8,
  },
  insetRoleTitle: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
    flex: 1,
    flexShrink: 1,
    lineHeight: 20,
  },
  shortagePillCompact: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    alignSelf: 'flex-start',
  },
  shortagePillTextCompact: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  optimalPillCompact: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
  },
  optimalPillTextCompact: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  statChipsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 9,
    paddingVertical: 4.5,
    borderRadius: 8,
    gap: 5,
  },
  statChipLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  statChipVal: {
    fontSize: 13.5,
    fontWeight: '800',
  },
  spacer: {
    flex: 1,
  },
  percentageHint: {
    fontSize: 12,
    fontWeight: '600',
  },

  emptyDesignationCard: {
    backgroundColor: '#0F1A36',
    borderRadius: 14,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  emptyDesignationText: {
    color: '#64748B',
    fontSize: 13,
    marginTop: 8,
    textAlign: 'center',
  },
  loadingContainer: {
    paddingVertical: 50,
    alignItems: 'center',
  },
  loadingText: {
    color: '#94A3B8',
    fontSize: 14,
    marginTop: 12,
  },
});
