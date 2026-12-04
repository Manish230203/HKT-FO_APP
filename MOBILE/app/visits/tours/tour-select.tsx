import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Alert,
  StatusBar,
  TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams, useFocusEffect } from 'expo-router';
import {
  ArrowLeft,
  Building2,
  Compass,
  Clock,
  CheckCircle2,
  Play,
  RotateCcw,
  Shield,
  Layers,
  ChevronRight,
  Search,
  X,
} from 'lucide-react-native';
import { useTheme } from '../../../context/ThemeContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useAuth } from '../../../context/AuthContext';
import { CustomAlertModal } from '../../../components/ui/CustomAlertModal';
import { FlowHintBanner } from '../../../components/ui/FlowHintBanner';
import {
  getQuickLocation,
  TourItem,
  TourDraft,
  getAssignedToursForSite,
  getAssignedToursForCustomVisit,
  getAllDatabaseTours,
  getTourBlueprint,
  startTourVisit,
  saveTourDraft,
  getActiveTourDrafts,
  generateUUID,
} from '../../../services/siteTourService';
import * as Location from 'expo-location';

export default function TourSelectScreen() {
  const router = useRouter();
  const { colors, isDark } = useTheme();
  const { t } = useLanguage();
  const { user } = useAuth();

  const params = useLocalSearchParams<{
    siteId?: string;
    siteName?: string;
    customVisitId?: string;
    clientName?: string;
    sessionId?: string;
    plannedId?: string;
  }>();

  const customVisitId = params.customVisitId ? parseInt(params.customVisitId, 10) : undefined;
  const siteId = params.siteId ? parseInt(params.siteId, 10) : undefined;
  const isGlobalTourView = !customVisitId;
  const siteName = params.siteName ? decodeURIComponent(params.siteName) : '';
  const clientName = params.clientName ? decodeURIComponent(params.clientName) : '';
  const sessionId = params.sessionId ? parseInt(params.sessionId, 10) : undefined;
  const plannedId = params.plannedId || '';

  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [tours, setTours] = useState<TourItem[]>([]);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeDrafts, setActiveDrafts] = useState<Record<number, TourDraft>>({});
  const [completedDrafts, setCompletedDrafts] = useState<Record<string, string>>({});
  const [startingTourOid, setStartingTourOid] = useState<number | null>(null);

  const [activeTourAlert, setActiveTourAlert] = useState<{
    visible: boolean;
    tourTitle: string;
    ongoingTour: TourDraft | null;
  }>({
    visible: false,
    tourTitle: '',
    ongoingTour: null,
  });

  const [errorAlert, setErrorAlert] = useState<{
    visible: boolean;
    title: string;
    message: string;
  }>({
    visible: false,
    title: '',
    message: '',
  });

  const parseDateSafe = (dateStr?: string | null): Date | null => {
    if (!dateStr) return null;
    const trimmed = dateStr.trim();
    if (!trimmed) return null;
    const normalized =
      trimmed.includes(' ') && !trimmed.includes('T')
        ? trimmed.replace(' ', 'T')
        : trimmed;
    const d = new Date(normalized);
    return isNaN(d.getTime()) ? null : d;
  };

  const isSameLocalDay = (d: Date, ref: Date = new Date()): boolean => {
    return (
      d.getFullYear() === ref.getFullYear() &&
      d.getMonth() === ref.getMonth() &&
      d.getDate() === ref.getDate()
    );
  };

  const formatTodayCompletionDateTime = (dateStr?: string | null): string | null => {
    const d = parseDateSafe(dateStr);
    if (!d || !isSameLocalDay(d)) return null;

    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    let hours = d.getHours();
    const minutes = String(d.getMinutes()).padStart(2, '0');
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12;
    if (hours === 0) hours = 12;

    return `${day}/${month}/${year} at ${hours}:${minutes} ${ampm}`;
  };

  const getLatestTodayTimestamp = (timestamps: Array<string | null | undefined>): string | null => {
    const now = new Date();
    let latestTime = -1;
    let latestRaw: string | null = null;

    for (const raw of timestamps) {
      const parsed = parseDateSafe(raw);
      if (parsed && isSameLocalDay(parsed, now) && parsed.getTime() > latestTime) {
        latestTime = parsed.getTime();
        latestRaw = raw || null;
      }
    }

    return latestRaw;
  };

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      let tourList: TourItem[] = [];

      if (customVisitId) {
        tourList = await getAssignedToursForCustomVisit(customVisitId);
      } else {
        tourList = await getAllDatabaseTours();
      }

      setTours(tourList);

      // Check existing drafts for resume & today's recent completion
      const drafts = await getActiveTourDrafts();
      const draftMap: Record<number, TourDraft> = {};
      const completedMap: Record<string, string> = {};
      const now = new Date();

      drafts.forEach((d) => {
        if (
          isGlobalTourView ||
          (siteId && d.site_id === siteId) ||
          (customVisitId && d.custom_visit_id === customVisitId)
        ) {
          if (d.sync_status === 'in_progress') {
            draftMap[d.tour_oid] = d;
          } else if (d.completed_at) {
            const compDate = parseDateSafe(d.completed_at);
            if (compDate && isSameLocalDay(compDate, now)) {
              const keys = [`${d.tour_oid}_${d.site_id || 0}`, String(d.tour_oid)];
              for (const k of keys) {
                const prevDate = parseDateSafe(completedMap[k]);
                if (!prevDate || compDate.getTime() > prevDate.getTime()) {
                  completedMap[k] = d.completed_at;
                }
              }
            }
          }
        }
      });
      setActiveDrafts(draftMap);
      setCompletedDrafts(completedMap);
    } catch (e: any) {
      console.error('Error loading tours:', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [siteId, customVisitId, isGlobalTourView]);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  const onRefresh = () => {
    setRefreshing(true);
    loadData();
  };

  const filteredTours = useMemo(() => {
    if (!searchQuery.trim()) return tours;
    const q = searchQuery.toLowerCase().trim();
    return tours.filter((tour) => {
      const titleMatch = (tour.title || '').toLowerCase().includes(q);
      const descMatch = (tour.description || '').toLowerCase().includes(q);
      const siteMatch = (tour.site_name || '').toLowerCase().includes(q);
      const clientMatch = (tour.client_name || '').toLowerCase().includes(q);
      return titleMatch || descMatch || siteMatch || clientMatch;
    });
  }, [tours, searchQuery]);

  const handleStartOrResumeTour = async (tour: TourItem) => {
    try {
      setStartingTourOid(tour.tour_oid);

      const effectiveSiteId = siteId || tour.site_id;
      const effectiveSiteName = (!isGlobalTourView && siteName && siteName !== 'Site Location' && siteName !== 'Custom Site')
        ? siteName
        : (tour.site_name || 'Site Location');
      const effectiveClientName = clientName || tour.client_name || '';

      const existingDraft = activeDrafts[tour.tour_oid];
      if (existingDraft && existingDraft.sync_status === 'in_progress') {
        // Resume existing draft
        router.push({
          pathname: '/visits/tours/tour-execute',
          params: {
            executionUuid: existingDraft.execution_uuid,
            tourOid: String(tour.tour_oid),
            siteId: effectiveSiteId ? String(effectiveSiteId) : '',
            siteName: encodeURIComponent(effectiveSiteName),
            customVisitId: customVisitId ? String(customVisitId) : '',
            clientName: encodeURIComponent(effectiveClientName),
            sessionId: sessionId ? String(sessionId) : '',
            plannedId: plannedId,
          },
        });
        return;
      }

      // Restrict starting a new tour if another tour is already ongoing and has not been checked out
      const allDrafts = await getActiveTourDrafts();
      const ongoingTour = allDrafts.find((d) => d.sync_status === 'in_progress' && d.tour_oid !== tour.tour_oid);
      if (ongoingTour) {
        setActiveTourAlert({
          visible: true,
          tourTitle: ongoingTour.tour_title || 'Ongoing Tour',
          ongoingTour: ongoingTour,
        });
        return;
      }

      // Fetch Blueprint
      const blueprint = await getTourBlueprint(tour.tour_oid, effectiveSiteId, customVisitId);
      if (!blueprint || blueprint.checkpoints.length === 0) {
        setErrorAlert({
          visible: true,
          title: t('error') || 'Error',
          message: t('failed_load_checkpoints') || 'Failed to load tour checkpoints and questions. Please check network connection.',
        });
        return;
      }

      // Generate UUID for idempotency key
      const executionUuid = generateUUID();

      let lat = 0;
      let lng = 0;
      try {
        const loc = await getQuickLocation();
        lat = loc.latitude;
        lng = loc.longitude;
      } catch (err) {
        // Location fallback
      }

      // Initialize checkpoint executions (All active in open checkpoint mode - start from anywhere)
      const initialCheckpoints: Record<number, any> = {};
      blueprint.checkpoints.forEach((cp) => {
        initialCheckpoints[cp.oid] = {
          checkpoint_oid: cp.oid,
          status: 'active',
          verification_status: 'unverified',
          responses: {},
        };
      });

      const newDraft: TourDraft = {
        execution_uuid: executionUuid,
        tour_oid: tour.tour_oid,
        tour_title: tour.title,
        site_id: effectiveSiteId,
        custom_visit_id: customVisitId,
        site_name: effectiveSiteName,
        client_name: effectiveClientName,
        session_id: sessionId,
        started_at: new Date().toISOString(),
        sync_status: 'in_progress',
        checkpoints: initialCheckpoints,
        blueprint: blueprint,
        last_saved_at: new Date().toISOString(),
        version: 1,
      };

      // Start on backend (optional non-blocking)
      try {
        const startRes = await startTourVisit({
          tour_oid: tour.tour_oid,
          site_oid: effectiveSiteId,
          custom_visit_oid: customVisitId,
          session_id: sessionId,
          execution_uuid: executionUuid,
          start_latitude: lat,
          start_longitude: lng,
        });
        if (startRes && startRes.tour_visit_oid) {
          newDraft.tour_visit_oid = startRes.tour_visit_oid;
        }
      } catch (apiErr) {
        console.warn('Backend tour start call offline/pending:', apiErr);
      }

      // Save draft atomically
      await saveTourDraft(newDraft);

      // Navigate to execute
      router.push({
        pathname: '/visits/tours/tour-execute',
        params: {
          executionUuid: executionUuid,
          tourOid: String(tour.tour_oid),
          tourVisitOid: newDraft.tour_visit_oid ? String(newDraft.tour_visit_oid) : '',
          siteId: effectiveSiteId ? String(effectiveSiteId) : '',
          siteName: encodeURIComponent(effectiveSiteName),
          customVisitId: customVisitId ? String(customVisitId) : '',
          clientName: encodeURIComponent(effectiveClientName),
          sessionId: sessionId ? String(sessionId) : '',
          plannedId: plannedId,
        },
      });
    } catch (e: any) {
      console.error('Error starting tour:', e);
      setErrorAlert({
        visible: true,
        title: t('error') || 'Error',
        message: e?.message || 'Unable to start tour',
      });
    } finally {
      setStartingTourOid(null);
    }
  };

  const darkNavyBg = isDark ? '#0A1128' : '#F4F7FA';
  const cardBg = isDark ? '#131C33' : '#FFFFFF';
  const cardBorder = isDark ? 'rgba(255,255,255,0.08)' : '#E2E8F0';
  const textColor = isDark ? '#FFFFFF' : '#0F172A';
  const subTextColor = isDark ? '#94A3B8' : '#64748B';

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: darkNavyBg }]} edges={['top', 'left', 'right']}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />

      {/* Header Bar */}
      <View style={[styles.header, { borderBottomColor: cardBorder }]}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={[styles.backBtn, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#F1F5F9' }]}
          activeOpacity={0.8}
        >
          <ArrowLeft color={textColor} size={20} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={[styles.headerTitle, { color: '#3B82F6' }]}>
            Tours
          </Text>
          <Text style={[styles.headerSubtitle, { color: subTextColor }]}>
            Browse & execute tours in your branch
          </Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#3B82F6" />}
        showsVerticalScrollIndicator={false}
      >
        <FlowHintBanner
          title={t('flow_guide_title')}
          message={t('flow_tour_select')}
          style={{ marginBottom: 14 }}
        />

        {/* Search Bar across all Branch Tours */}
        <View style={[styles.searchContainer, { backgroundColor: cardBg, borderColor: cardBorder }]}>
          <Search color={subTextColor} size={18} style={{ marginRight: 8 }} />
          <TextInput
            style={[styles.searchInput, { color: textColor }]}
            placeholder="Search tours, sites, or clients..."
            placeholderTextColor={subTextColor}
            value={searchQuery}
            onChangeText={setSearchQuery}
            clearButtonMode="while-editing"
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <X color={subTextColor} size={16} />
            </TouchableOpacity>
          )}
        </View>

        {/* Section Title */}
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: textColor }]}>
            Available Tours
          </Text>
          <Text style={[styles.sectionCount, { color: '#3B82F6' }]}>
            {filteredTours.length} {filteredTours.length === 1 ? 'Tour' : 'Tours'}
          </Text>
        </View>

        {/* Tour Cards */}
        {loading ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator size="large" color="#3B82F6" />
            <Text style={[styles.loadingText, { color: subTextColor }]}>
              {isGlobalTourView ? 'Loading database tours...' : 'Loading assigned tours...'}
            </Text>
          </View>
        ) : filteredTours.length === 0 ? (
          <View style={[styles.emptyBox, { backgroundColor: cardBg, borderColor: cardBorder }]}>
            <Shield color="#64748B" size={40} />
            <Text style={[styles.emptyTitle, { color: textColor }]}>No Tours Found</Text>
            <Text style={[styles.emptyDesc, { color: subTextColor }]}>
              {isGlobalTourView
                ? (searchQuery ? 'No tours match your search query.' : 'There are no tours present in the database.')
                : `There are no tours assigned to ${siteName} at this time.`}
            </Text>
          </View>
        ) : (
          filteredTours.map((tour) => {
            const draft = activeDrafts[tour.tour_oid];
            const hasActiveDraft = Boolean(draft && draft.sync_status === 'in_progress');
            const isStarting = startingTourOid === tour.tour_oid;

            return (
              <View
                key={`tour_${tour.tour_oid}_${tour.site_id || 0}`}
                style={[
                  styles.tourCard,
                  {
                    backgroundColor: cardBg,
                    borderColor: hasActiveDraft ? '#EAB308' : cardBorder,
                  },
                ]}
              >
                {/* Category Banner at Top-Right Corner */}
                <View
                  style={[
                    styles.categoryBanner,
                    {
                      backgroundColor: isDark ? 'rgba(59, 130, 246, 0.18)' : '#EFF6FF',
                      borderColor: isDark ? 'rgba(59, 130, 246, 0.35)' : '#BFDBFE',
                    },
                  ]}
                >
                  <Shield size={11} color={isDark ? '#60A5FA' : '#2563EB'} style={{ marginRight: 4 }} />
                  <Text style={[styles.categoryBannerText, { color: isDark ? '#60A5FA' : '#2563EB' }]}>
                    {(tour.category || 'Security').toUpperCase()}
                  </Text>
                </View>

                {/* Tour Name + Location (Client Name | Site Name) */}
                <View style={styles.tourCardTopRow}>
                  <View
                    style={[
                      styles.tourIconCircle,
                      hasActiveDraft && { backgroundColor: isDark ? 'rgba(234, 179, 8, 0.18)' : '#FEF9C3' },
                    ]}
                  >
                    <Compass color={hasActiveDraft ? '#EAB308' : '#3B82F6'} size={24} />
                  </View>
                  <View style={styles.tourTitleContainer}>
                    <Text style={[styles.tourTitle, { color: textColor }]} numberOfLines={2}>
                      {tour.title}
                    </Text>

                    {/* Client Name | Site Name separated by pipe '|' */}
                    {(() => {
                      const client = (tour.client_name || clientName || (user?.client_name || '')).trim();
                      const site = (tour.site_name || siteName || '').trim();
                      const locationText = client && site
                        ? `${client} | ${site}`
                        : client || site || 'Assigned Site';

                      return (
                        <Text style={[styles.tourLocationText, { color: subTextColor }]} numberOfLines={2}>
                          {locationText}
                        </Text>
                      );
                    })()}
                  </View>
                </View>

                {/* Today's Recent Completion Banner Line */}
                {(() => {
                  if (hasActiveDraft) return null;
                  const recentTime = getLatestTodayTimestamp([
                    tour.last_completed_at,
                    completedDrafts[`${tour.tour_oid}_${tour.site_id || 0}`],
                    !tour.site_id ? completedDrafts[String(tour.tour_oid)] : undefined,
                  ]);
                  const formatted = formatTodayCompletionDateTime(recentTime);
                  if (!formatted) return null;
                  return (
                    <View
                      style={[
                        styles.recentlyDoneBanner,
                        {
                          backgroundColor: isDark ? 'rgba(16, 185, 129, 0.12)' : '#ECFDF5',
                          borderColor: isDark ? 'rgba(16, 185, 129, 0.3)' : '#A7F3D0',
                        },
                      ]}
                    >
                      <CheckCircle2 color="#10B981" size={14} style={{ marginRight: 6 }} />
                      <Text
                        style={[
                          styles.recentlyDoneText,
                          { color: isDark ? '#34D399' : '#059669' },
                        ]}
                      >
                        This tour is done on {formatted}
                      </Text>
                    </View>
                  );
                })()}

                {/* Start / Resume Action Button */}
                <TouchableOpacity
                  activeOpacity={0.85}
                  disabled={isStarting}
                  onPress={() => handleStartOrResumeTour(tour)}
                  style={[
                    styles.actionBtn,
                    {
                      backgroundColor: hasActiveDraft ? '#EAB308' : '#3B82F6',
                    },
                  ]}
                >
                  {isStarting ? (
                    <ActivityIndicator size="small" color={hasActiveDraft ? '#0F172A' : '#FFFFFF'} />
                  ) : hasActiveDraft ? (
                    <>
                      <RotateCcw color="#0F172A" size={18} strokeWidth={2.5} />
                      <Text style={[styles.actionBtnText, { color: '#0F172A', fontWeight: '800' }]}>
                        Resume Tour In Progress
                      </Text>
                    </>
                  ) : (
                    <>
                      <Play color="#FFFFFF" size={18} />
                      <Text style={styles.actionBtnText}>Start Tour</Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            );
          })
        )}
      </ScrollView>

      {/* Active Tour in Progress Alert Modal */}
      <CustomAlertModal
        visible={activeTourAlert.visible}
        title="Active Tour in Progress"
        message={`Tour "${activeTourAlert.tourTitle}" is currently in progress and has not been checked out.\n\nYou cannot start a new tour until you check out or complete the ongoing tour.`}
        confirmText="Go to Ongoing Tour"
        cancelText="Cancel"
        buttonLayout="column"
        onClose={() => setActiveTourAlert({ visible: false, tourTitle: '', ongoingTour: null })}
        onConfirm={() => {
          const ongoing = activeTourAlert.ongoingTour;
          setActiveTourAlert({ visible: false, tourTitle: '', ongoingTour: null });
          if (ongoing) {
            router.push({
              pathname: '/visits/tours/tour-execute',
              params: {
                executionUuid: ongoing.execution_uuid,
                tourOid: String(ongoing.tour_oid),
                siteId: ongoing.site_id ? String(ongoing.site_id) : '',
                siteName: encodeURIComponent(ongoing.site_name || 'Site Location'),
                customVisitId: ongoing.custom_visit_id ? String(ongoing.custom_visit_id) : '',
                clientName: encodeURIComponent(ongoing.client_name || ''),
                sessionId: ongoing.session_id ? String(ongoing.session_id) : '',
              },
            });
          }
        }}
      />

      {/* General Error Alert Modal */}
      <CustomAlertModal
        visible={errorAlert.visible}
        title={errorAlert.title}
        message={errorAlert.message}
        type="error"
        onClose={() => setErrorAlert({ visible: false, title: '', message: '' })}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    gap: 12,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  headerSubtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  scrollContent: {
    padding: 16,
    gap: 14,
  },
  siteCard: {
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  siteCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  siteIconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: 'rgba(59, 130, 246, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  siteNameText: {
    fontSize: 16,
    fontWeight: '700',
  },
  clientNameText: {
    fontSize: 13,
    marginTop: 2,
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    padding: 0,
  },
  tourSiteBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    marginTop: 10,
  },
  tourSiteBadgeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 6,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  sectionCount: {
    fontSize: 13,
    fontWeight: '600',
  },
  loadingBox: {
    paddingVertical: 40,
    alignItems: 'center',
    gap: 10,
  },
  loadingText: {
    fontSize: 13,
  },
  emptyBox: {
    padding: 30,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginTop: 4,
  },
  emptyDesc: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 18,
  },
  tourCard: {
    padding: 16,
    borderRadius: 16,
    borderWidth: 1.5,
    gap: 14,
    position: 'relative',
    overflow: 'hidden',
  },
  categoryBanner: {
    position: 'absolute',
    top: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: 6,
    borderWidth: 1,
    zIndex: 2,
  },
  categoryBannerText: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  tourCardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  tourIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: 'rgba(59, 130, 246, 0.12)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  tourTitleContainer: {
    flex: 1,
    marginLeft: 12,
    marginRight: 85,
  },
  tourTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  tourLocationText: {
    fontSize: 12.5,
    fontWeight: '600',
    marginTop: 3,
    lineHeight: 17,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 12,
    gap: 8,
    marginTop: 2,
  },
  actionBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  recentlyDoneBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  recentlyDoneText: {
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
});
