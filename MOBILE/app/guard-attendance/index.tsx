import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  RefreshControl,
  StatusBar,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, Stack } from 'expo-router';
import {
  ArrowLeft,
  Search,
  ChevronRight,
  Shield,
  Users,
  AlertTriangle,
  CheckCircle2,
  Building2,
  RefreshCw,
} from 'lucide-react-native';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { FlowHintBanner } from '../../components/ui/FlowHintBanner';
import {
  getAssignedSitesAttendance,
  AssignedSiteItem,
  AssignedSitesSummary,
} from '../../services/guardAttendanceService';

export default function AssignedSitesScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const { colors, isDark } = useTheme();
  const { t } = useLanguage();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sites, setSites] = useState<AssignedSiteItem[]>([]);
  const [summary, setSummary] = useState<AssignedSitesSummary>({
    total_sites: 0,
    total_present: 0,
    total_required: 0,
    total_shortage: 0,
    overall_percentage: 0,
  });

  const officerCode = useMemo(() => {
    return (user as any)?.emp_code || (user as any)?.employee_code || (user as any)?.employee_id || `FO-${user?.id || 10208}`;
  }, [user]);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const res = await getAssignedSitesAttendance(user?.id);
      if (res) {
        setSites(res.sites || []);
        if (res.summary) {
          setSummary(res.summary);
        }
      }
    } catch (err) {
      console.error('Error fetching assigned sites attendance:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user?.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    loadData();
  }, [loadData]);

  // Filter sites by search
  const filteredSites = useMemo(() => {
    if (!searchQuery.trim()) return sites;
    const q = searchQuery.toLowerCase().trim();
    return sites.filter(
      (s) =>
        s.site_name.toLowerCase().includes(q) ||
        (s.site_code && s.site_code.toLowerCase().includes(q)) ||
        (s.client_name && s.client_name.toLowerCase().includes(q))
    );
  }, [sites, searchQuery]);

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
          <Text style={[styles.headerTitle, { color: colors.text }]}>{t('assigned_sites')}</Text>
          <View style={styles.officerBadgeRow}>
            <Shield color="#00D2FF" size={12} />
            <Text style={styles.officerCodeText}>{officerCode}</Text>
          </View>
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
        {/* SEARCH BAR */}
        <View style={[styles.searchContainer, { backgroundColor: isDark ? '#0F1A36' : colors.card, borderColor: colors.border }]}>
          <Search color={colors.textSecondary} size={18} style={styles.searchIcon} />
          <TextInput
            style={[styles.searchInput, { color: colors.text }]}
            placeholder={t('search_assigned_sites_placeholder')}
            placeholderTextColor={colors.placeholder}
            value={searchQuery}
            onChangeText={setSearchQuery}
            autoCapitalize="none"
          />
        </View>

        {/* AGGREGATE SUMMARY BANNER */}
        <View style={[styles.summaryBanner, { backgroundColor: isDark ? '#0F1A36' : '#EFF6FF', borderColor: isDark ? 'rgba(59, 130, 246, 0.45)' : '#BFDBFE' }]}>
          <View style={styles.summaryBannerLeft}>
            <Text style={[styles.summaryCountText, { color: colors.text }]}>{summary.total_sites}</Text>
            <Text style={[styles.summarySubText, { color: colors.textSecondary }]}>{t('assigned_sites_active')}</Text>
          </View>
          <View style={[styles.summaryBannerDivider, { backgroundColor: colors.border }]} />
          <View style={styles.summaryBannerRight}>
            <Text style={[styles.summaryDutyText, { color: colors.text }]}>
              {summary.total_live_present ?? summary.total_present} / {summary.total_required} {t('live_present')}
            </Text>
            <Text style={[styles.summaryDutySubText, { color: isDark ? '#60A5FA' : '#2563EB' }]}>
              Deployed: {summary.total_deployed ?? summary.total_present} • ({summary.overall_percentage}% Present)
            </Text>
          </View>
        </View>

        <FlowHintBanner
          title={t('flow_guide_title')}
          message={t('flow_guard_sites')}
          style={{ marginBottom: 12 }}
        />

        {/* SITES LIST */}
        {loading ? (
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color="#00D2FF" />
            <Text style={[styles.loadingText, { color: colors.textSecondary }]}>{t('loading_assigned_sites')}</Text>
          </View>
        ) : filteredSites.length === 0 ? (
          <View style={styles.emptyContainer}>
            <Building2 color={colors.textSecondary} size={48} />
            <Text style={[styles.emptyTitle, { color: colors.text }]}>{t('no_assigned_sites_found')}</Text>
            <Text style={[styles.emptyDesc, { color: colors.textSecondary }]}>
              {searchQuery ? 'No assigned sites match your search.' : 'No sites are currently assigned to your employee code in the database.'}
            </Text>
          </View>
        ) : (
          filteredSites.map((item) => {
            const livePresent = item.live_present ?? item.present;
            const deployed = item.deployed ?? item.present;
            const isOptimal = item.shortage === 0;
            return (
              <TouchableOpacity
                key={item.site_id}
                style={[styles.siteCard, { backgroundColor: colors.card, borderColor: colors.border }]}
                activeOpacity={0.85}
                onPress={() => {
                  router.push({
                    pathname: '/guard-attendance/[siteId]',
                    params: {
                      siteId: String(item.site_id),
                      siteName: item.site_name,
                      siteCode: item.site_code,
                      clientName: item.client_name,
                    },
                  });
                }}
              >
                <View style={styles.siteCardLeft}>
                  {/* Site Title */}
                  <Text style={[styles.siteNameText, { color: colors.text }]} numberOfLines={1}>
                    {item.site_name}
                  </Text>
                  {/* Client Subtitle */}
                  <Text style={[styles.siteClientText, { color: colors.textSecondary }]} numberOfLines={1}>
                    Client: {item.client_name}
                  </Text>

                  {/* Badges Row (Border-Free Metadata Boxes with Button-Matching Deployed Color) */}
                  <View style={styles.badgeRow}>
                    {/* Live Present Badge */}
                    <View
                      style={[
                        styles.presentBadge,
                        {
                          backgroundColor:
                            livePresent === 0
                              ? isDark
                                ? 'rgba(239, 68, 68, 0.16)'
                                : '#FEF2F2'
                              : isDark
                              ? 'rgba(34, 197, 94, 0.16)'
                              : '#F0FDF4',
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.presentBadgeText,
                          {
                            color:
                              livePresent === 0
                                ? isDark
                                  ? '#F87171'
                                  : '#DC2626'
                                : isDark
                                ? '#22C55E'
                                : '#15803D',
                          },
                        ]}
                      >
                        {livePresent} / {item.required} Live Present
                      </Text>
                    </View>

                    {/* Deployed Roster Strength Badge - Matching Primary Button Color */}
                    <View
                      style={[
                        styles.deployedBadge,
                        {
                          backgroundColor: isDark
                            ? 'rgba(59, 130, 246, 0.20)'
                            : '#EFF6FF',
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.deployedBadgeText,
                          {
                            color: isDark ? '#60A5FA' : '#2563EB',
                          },
                        ]}
                      >
                        {deployed} Deployed
                      </Text>
                    </View>

                    {/* Shortage or Optimal Badge */}
                    {isOptimal ? (
                      <View
                        style={[
                          styles.optimalBadge,
                          {
                            backgroundColor: isDark
                              ? 'rgba(34, 197, 94, 0.16)'
                              : '#F0FDF4',
                          },
                        ]}
                      >
                        <CheckCircle2 color={isDark ? '#22C55E' : '#15803D'} size={12} />
                        <Text
                          style={[
                            styles.optimalBadgeText,
                            {
                              color: isDark ? '#22C55E' : '#15803D',
                            },
                          ]}
                        >
                          Optimal
                        </Text>
                      </View>
                    ) : (
                      <View
                        style={[
                          styles.shortageBadge,
                          {
                            backgroundColor: isDark
                              ? 'rgba(239, 68, 68, 0.16)'
                              : '#FEF2F2',
                          },
                        ]}
                      >
                        <AlertTriangle color={isDark ? '#EF4444' : '#DC2626'} size={12} />
                        <Text
                          style={[
                            styles.shortageBadgeText,
                            {
                              color: isDark ? '#EF4444' : '#DC2626',
                            },
                          ]}
                        >
                          Shortage: -{item.shortage}
                        </Text>
                      </View>
                    )}
                  </View>
                </View>

                {/* Right Arrow Chevron */}
                <View style={styles.chevronContainer}>
                  <ChevronRight color="#00D2FF" size={22} />
                </View>
              </TouchableOpacity>
            );
          })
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
  },
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  officerBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  officerCodeText: {
    color: '#38BDF8',
    fontSize: 11,
    fontWeight: '600',
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 32,
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0F1A36',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    paddingHorizontal: 14,
    height: 46,
    marginBottom: 16,
  },
  searchIcon: {
    marginRight: 10,
  },
  searchInput: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 14,
  },
  summaryBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0F1A36',
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#06B6D4',
    padding: 14,
    marginBottom: 18,
    shadowColor: '#06B6D4',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 4,
  },
  summaryBannerLeft: {
    flex: 1,
  },
  summaryCountText: {
    color: '#FFFFFF',
    fontSize: 22,
    fontWeight: '800',
  },
  summarySubText: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '500',
    marginTop: 2,
  },
  summaryBannerDivider: {
    width: 1,
    height: 38,
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
    marginHorizontal: 14,
  },
  summaryBannerRight: {
    flex: 2,
  },
  summaryDutyText: {
    color: '#FFFFFF',
    fontSize: 19,
    fontWeight: '800',
  },
  summaryDutySubText: {
    color: '#38BDF8',
    fontSize: 11,
    fontWeight: '500',
    marginTop: 2,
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
  emptyContainer: {
    paddingVertical: 50,
    alignItems: 'center',
  },
  emptyTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
    marginTop: 12,
  },
  emptyDesc: {
    color: '#64748B',
    fontSize: 13,
    textAlign: 'center',
    marginTop: 6,
    paddingHorizontal: 24,
  },
  siteCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#0F1A36',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    padding: 14,
    marginBottom: 12,
  },
  siteCardLeft: {
    flex: 1,
    marginRight: 10,
  },
  siteNameText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 3,
  },
  siteClientText: {
    color: '#94A3B8',
    fontSize: 12,
    marginBottom: 10,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  presentBadge: {
    paddingHorizontal: 10,
    paddingVertical: 3.5,
    borderRadius: 20,
  },
  presentBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  deployedBadge: {
    paddingHorizontal: 10,
    paddingVertical: 3.5,
    borderRadius: 20,
  },
  deployedBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  optimalBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 3.5,
    borderRadius: 20,
  },
  optimalBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  shortageBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 3.5,
    borderRadius: 20,
  },
  shortageBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  deploymentPctText: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '600',
  },
  chevronContainer: {
    paddingLeft: 6,
  },
});
