import React, { useState, useEffect, useMemo } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl, TouchableOpacity, Platform, StatusBar } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Building, Shield, ChevronRight, ChevronDown } from 'lucide-react-native';
import { getSites, Site } from '../../services/siteService';
import { useLanguage } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { THEME } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { Input } from '../../components/ui/Input';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { SwipeableBackWrapper } from '../../components/SwipeableBackWrapper';
import { FlowHintBanner } from '../../components/ui/FlowHintBanner';

export default function SitesScreen() {
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => getStyles(colors, isDark), [colors, isDark]);
  const { t } = useLanguage();
  const { user } = useAuth();
  const router = useRouter();
  const params = useLocalSearchParams<{ type?: string }>();
  const isBaseSiteOnly = params.type === 'base';

  const [sites, setSites] = useState<Site[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedClients, setExpandedClients] = useState<Record<string, boolean>>({});

  useEffect(() => {
    fetchSitesData();
  }, [user]);

  const fetchSitesData = async () => {
    setLoading(true);
    try {
      const empOid = user?.id || (user as any)?.empOid || user?.employee_id;
      const data = await getSites(empOid, undefined, user?.branch_name || undefined);
      setSites(data || []);
      const initialExpanded: Record<string, boolean> = {};
      (data || []).forEach((item) => {
        const client = item.client_name || 'Assigned Client';
        initialExpanded[client] = true;
      });
      setExpandedClients(initialExpanded);
    } catch (e) {
      console.error('Error fetching sites', e);
    } finally {
      setLoading(false);
    }
  };

  const activeSites = useMemo(() => {
    if (isBaseSiteOnly && sites.length > 0) {
      const primarySite = sites.find((s) => String(s.id) === String(user?.site_id)) || sites[0];
      return primarySite ? [primarySite] : [];
    }
    return sites;
  }, [sites, isBaseSiteOnly, user]);

  const groupedSites = useMemo(() => {
    const groups: Record<string, Site[]> = {};
    activeSites.forEach((site) => {
      const client = site.client_name || 'Assigned Client';
      if (!groups[client]) groups[client] = [];
      groups[client].push(site);
    });
    return groups;
  }, [activeSites]);

  const filteredGroupedSites = useMemo(() => {
    if (!searchQuery) return groupedSites;
    const query = searchQuery.toLowerCase();
    const result: Record<string, Site[]> = {};

    Object.keys(groupedSites).forEach((clientName) => {
      const matched = groupedSites[clientName].filter(
        (s) =>
          s.name?.toLowerCase().includes(query) ||
          clientName.toLowerCase().includes(query) ||
          s.branch_name?.toLowerCase().includes(query)
      );
      if (matched.length > 0) {
        result[clientName] = matched;
      }
    });
    return result;
  }, [groupedSites, searchQuery]);

  const toggleExpand = (clientName: string) => {
    setExpandedClients((prev) => ({
      ...prev,
      [clientName]: !prev[clientName],
    }));
  };

  return (
    <SwipeableBackWrapper>
      <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top', 'left', 'right']}>
        <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
        <View style={styles.searchBar}>
          <Input
            placeholder={t('search_sites')}
            value={searchQuery}
            onChangeText={setSearchQuery}
            style={styles.searchInput}
          />
        </View>

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={fetchSitesData} tintColor={colors.text} />}
        >
          <FlowHintBanner
            title={t('flow_guide_title')}
            message={t('flow_sites_tab')}
            style={{ marginBottom: 12 }}
          />
          {Object.keys(filteredGroupedSites).length === 0 ? (
            <Card style={styles.emptyCard}>
              <Building color={colors.textMuted} size={32} />
              <Text style={[styles.emptyText, { color: colors.textMuted }]}>{t('no_sites_found')}</Text>
            </Card>
          ) : (
            Object.keys(filteredGroupedSites).map((clientName) => {
              const clientSites = filteredGroupedSites[clientName];
              const isExpanded = !!expandedClients[clientName];

              return (
                <View key={clientName} style={styles.clientGroup}>
                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() => toggleExpand(clientName)}
                    style={[
                      styles.clientHeader,
                      { backgroundColor: colors.card, borderColor: colors.border }
                    ]}
                  >
                    <View style={styles.clientHeaderLeft}>
                      <Building color={colors.primary} size={20} />
                      <Text style={[styles.clientTitle, { color: colors.text }]}>{clientName}</Text>
                      <Badge label={`${clientSites.length}`} variant="info" />
                    </View>
                    {isExpanded ? (
                      <ChevronDown color={colors.textMuted} size={20} />
                    ) : (
                      <ChevronRight color={colors.textMuted} size={20} />
                    )}
                  </TouchableOpacity>

                  {isExpanded &&
                    clientSites.map((site) => (
                      <Card
                        key={site.id}
                        onPress={() =>
                          router.push(
                            `/visits/scan-checklist?clientId=${site.client_id || ''}&siteId=${site.id}&siteName=${encodeURIComponent(site.name)}`
                          )
                        }
                        style={styles.siteCard}
                      >
                        <View style={styles.siteRow}>
                          <View style={styles.shieldBox}>
                            <Shield color={colors.secondary} size={18} />
                          </View>
                          <View style={styles.siteInfo}>
                            <Text style={[styles.siteTitle, { color: colors.text }]}>{site.name}</Text>
                            {site.branch_name ? (
                              <Text style={[styles.branchText, { color: colors.textSecondary }]}>{site.branch_name}</Text>
                            ) : null}
                          </View>
                          <ChevronRight color={colors.textMuted} size={18} />
                        </View>
                      </Card>
                    ))}
                </View>
              );
            })
          )}
        </ScrollView>
      </SafeAreaView>
    </SwipeableBackWrapper>
  );
}

const getStyles = (colors: any, isDark: boolean) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  searchBar: {
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'ios' ? 20 : 16,
    paddingBottom: 8,
    marginTop: 8,
  },
  searchInput: {
    height: 44,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 32,
  },
  emptyCard: {
    alignItems: 'center',
    padding: 24,
  },
  emptyText: {
    color: colors.textSecondary,
    fontSize: 12,
    marginTop: 8,
  },
  clientGroup: {
    marginBottom: 16,
  },
  clientHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.card,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 8,
  },
  clientHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  clientTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
    textTransform: 'uppercase',
  },
  siteCard: {
    marginVertical: 4,
    marginLeft: 12,
    padding: 12,
  },
  siteRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  shieldBox: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  siteInfo: {
    flex: 1,
  },
  siteTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  branchText: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
});
