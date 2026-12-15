import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Image,
  Modal,
  FlatList,
  TextInput,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import {
  ArrowLeft,
  User,
  ChevronDown,
  Search,
  X,
  Building2,
  MapPin,
  CheckCircle2,
} from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { Config } from '../../constants/Config';
import {
  GuardAccessRequest,
  AssignmentClient,
  AssignmentSite,
  getGuardAssignmentClients,
  getGuardAssignmentSites,
  assignGuardRequest,
} from '../../services/guardRequestService';
import { getClients, getSites } from '../../services/siteService';
import { fuzzyFilter } from '../../utils/fuzzySearch';

const resolvePhotoUrl = (raw?: string | null): string | null => {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) return trimmed;
  return `${Config.BASE_URL}${trimmed.startsWith('/') ? '' : '/'}${trimmed}`;
};

export default function GuardAssignmentScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ oid: string; requestData?: string }>();
  const { colors, isDark } = useTheme();
  const { t } = useLanguage();
  const { user } = useAuth();

  const requestObj: GuardAccessRequest | null = useMemo(() => {
    if (!params.requestData) return null;
    try {
      return JSON.parse(params.requestData);
    } catch {
      return null;
    }
  }, [params.requestData]);

  const [clients, setClients] = useState<AssignmentClient[]>([]);
  const [allSites, setAllSites] = useState<AssignmentSite[]>([]);
  const [sites, setSites] = useState<AssignmentSite[]>([]);
  const [loadingClients, setLoadingClients] = useState(true);
  const [loadingSites, setLoadingSites] = useState(false);

  const [selectedClient, setSelectedClient] = useState<AssignmentClient | null>(null);
  const [selectedSite, setSelectedSite] = useState<AssignmentSite | null>(null);

  const [clientModalVisible, setClientModalVisible] = useState(false);
  const [siteModalVisible, setSiteModalVisible] = useState(false);
  const [clientSearch, setClientSearch] = useState('');
  const [siteSearch, setSiteSearch] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const isApprovedReadOnly = (requestObj?.FO_status || '').toUpperCase() === 'APPROVED';

  useEffect(() => {
    if (isApprovedReadOnly) {
      setLoadingClients(false);
      return;
    }
    (async () => {
      try {
        setLoadingClients(true);
        const empOidVal = user?.id || (user as any)?.empOid || user?.employee_id || 7558;
        const branchNameVal = user?.branch_name || undefined;
        const [grClientsRes, legacyClientsRes, legacySitesRes] = await Promise.allSettled([
          getGuardAssignmentClients(),
          getClients(empOidVal, branchNameVal),
          getSites(empOidVal, undefined, branchNameVal),
        ]);

        if (grClientsRes.status === 'fulfilled' && grClientsRes.value && grClientsRes.value.length > 0) {
          setClients(grClientsRes.value);
        } else if (legacyClientsRes.status === 'fulfilled' && legacyClientsRes.value) {
          setClients(legacyClientsRes.value);
        }

        if (legacySitesRes.status === 'fulfilled' && legacySitesRes.value) {
          setAllSites(
            legacySitesRes.value.map((s) => ({
              id: s.id,
              name: s.name,
              client_id: s.client_id ?? '',
              client_name: s.client_name,
              branch_name: s.branch_name ?? null,
            }))
          );
        }
      } catch (e) {
        console.warn('Failed to fetch clients for guard assignment:', e);
      } finally {
        setLoadingClients(false);
      }
    })();
  }, [user]);

  const handleSelectClient = async (client: AssignmentClient) => {
    setSelectedClient(client);
    setSelectedSite(null);
    const localFiltered = allSites.filter((s) => String(s.client_id) === String(client.id));
    setSites(localFiltered);
    setClientModalVisible(false);
    setClientSearch('');
    try {
      setLoadingSites(true);
      let siteList = await getGuardAssignmentSites(client.id);
      if (!siteList || siteList.length === 0) {
        const empOidVal = user?.id || (user as any)?.empOid || user?.employee_id || 7558;
        const fallbackSites = await getSites(empOidVal, client.id);
        siteList = (fallbackSites || [])
          .filter((s) => String(s.client_id) === String(client.id))
          .map((s) => ({
            id: s.id,
            name: s.name,
            client_id: s.client_id ?? client.id,
            client_name: s.client_name,
            branch_name: s.branch_name ?? null,
          }));
      }
      if (siteList && siteList.length > 0) {
        setSites(siteList);
      }
    } catch (e) {
      console.warn('Failed to fetch sites for selected client:', e);
      if (localFiltered.length === 0) {
        try {
          const empOidVal = user?.id || (user as any)?.empOid || user?.employee_id || 7558;
          const fallbackSites = await getSites(empOidVal, client.id);
          setSites(
            (fallbackSites || [])
              .filter((s) => String(s.client_id) === String(client.id))
              .map((s) => ({
                id: s.id,
                name: s.name,
                client_id: s.client_id ?? client.id,
                client_name: s.client_name,
                branch_name: s.branch_name ?? null,
              }))
          );
        } catch {}
      }
    } finally {
      setLoadingSites(false);
    }
  };

  const filteredClients = useMemo(
    () => fuzzyFilter(clients, clientSearch, (c) => [c.name, c.code || '']),
    [clients, clientSearch]
  );

  const filteredSites = useMemo(() => {
    const q = siteSearch.trim().toLowerCase();
    const officerBranch = (user?.branch_name || '').trim().toLowerCase();
    return sites.filter((s) => {
      const matchesBranch =
        !officerBranch || !s.branch_name || s.branch_name.trim().toLowerCase() === officerBranch;
      const matchesSearch =
        !q ||
        (s.name || '').toLowerCase().includes(q) ||
        (s.client_name && s.client_name.toLowerCase().includes(q));
      return matchesBranch && matchesSearch;
    });
  }, [sites, siteSearch, user?.branch_name]);

  const handleSubmit = () => {
    if (!requestObj) return;
    if (!selectedClient) {
      Alert.alert(t('required'), t('select_client_first'));
      return;
    }
    if (!selectedSite) {
      Alert.alert(t('required'), t('select_site_alert'));
      return;
    }

    Alert.alert(
      t('confirm_assignment_title'),
      t('confirm_assignment_msg', {
        name: requestObj.name,
        site: selectedSite.name,
      }),
      [
        { text: t('cancel'), style: 'cancel' },
        {
          text: t('submit'),
          onPress: async () => {
            try {
              setSubmitting(true);
              const res = await assignGuardRequest(requestObj.oid, selectedClient.id, selectedSite.id);
              Alert.alert(
                t('success'),
                res?.message || t('assignment_submitted_success'),
                [
                  {
                    text: t('ok'),
                    onPress: () => router.back(),
                  },
                ]
              );
            } catch (err: any) {
              Alert.alert(
                t('error'),
                err?.response?.data?.message || err?.message || t('assignment_failed_msg')
              );
            } finally {
              setSubmitting(false);
            }
          },
        },
      ]
    );
  };

  if (!requestObj) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={styles.centerBox}>
          <Text style={{ color: colors.text }}>{t('error')}</Text>
        </View>
      </SafeAreaView>
    );
  }

  const photoUrl = resolvePhotoUrl(requestObj.id_photo_url);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top', 'left', 'right']}>
      {/* Header */}
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={[styles.iconBtn, { backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : colors.surfaceSecondary }]}
        >
          <ArrowLeft color={colors.text} size={20} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.text }]}>{t('guard_assignment_title')}</Text>
        <View style={{ width: 38 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Read-only Guard Info */}
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.sectionLabel, { color: '#3B82F6' }]}>{t('guard_information')}</Text>
          <View style={styles.guardHeaderRow}>
            <View style={[styles.photoBox, { backgroundColor: isDark ? '#1E293B' : '#F1F5F9', borderColor: colors.border }]}>
              {photoUrl ? (
                <Image
                  source={{ uri: photoUrl, headers: { 'ngrok-skip-browser-warning': 'true' } }}
                  style={styles.photoImg}
                />
              ) : (
                <User color={colors.textSecondary} size={30} />
              )}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.guardName, { color: colors.text }]}>{requestObj.name}</Text>
              <Text style={[styles.guardSub, { color: colors.textSecondary }]}>
                {requestObj.designation || 'Guard'}
              </Text>
            </View>
          </View>

          <View style={[styles.readOnlyRow, { borderTopColor: colors.border }]}>
            <Text style={[styles.roLabel, { color: colors.textSecondary }]}>{t('employee_code')}</Text>
            <Text style={[styles.roVal, { color: colors.text }]}>{requestObj.emp_code || '—'}</Text>
          </View>
          <View style={[styles.readOnlyRow, { borderTopColor: colors.border }]}>
            <Text style={[styles.roLabel, { color: colors.textSecondary }]}>{t('mobile_number')}</Text>
            <Text style={[styles.roVal, { color: colors.text }]}>{requestObj.new_mobile || '—'}</Text>
          </View>
          <View style={[styles.readOnlyRow, { borderTopColor: colors.border }]}>
            <Text style={[styles.roLabel, { color: colors.textSecondary }]}>{t('role')}</Text>
            <Text style={[styles.roVal, { color: colors.text }]}>{requestObj.designation || '—'}</Text>
          </View>
        </View>

        {/* Client & Site Selection (editable only while FO_status is PENDING) */}
        {!isApprovedReadOnly && (
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.sectionLabel, { color: '#3B82F6' }]}>{t('assign_site_heading')}</Text>

            <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('select_client')}</Text>
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => setClientModalVisible(true)}
              style={[styles.dropdownBtn, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}
            >
              <View style={styles.dropdownLeft}>
                <Building2 color="#3B82F6" size={18} />
                <Text style={[styles.dropdownText, { color: selectedClient ? colors.text : colors.placeholder }]} numberOfLines={1}>
                  {selectedClient ? selectedClient.name : loadingClients ? t('loading_clients') : t('select_client')}
                </Text>
              </View>
              <ChevronDown color={colors.textSecondary} size={18} />
            </TouchableOpacity>

            <Text style={[styles.fieldLabel, { color: colors.textSecondary, marginTop: 14 }]}>{t('select_site')}</Text>
            <TouchableOpacity
              activeOpacity={0.8}
              disabled={!selectedClient}
              onPress={() => setSiteModalVisible(true)}
              style={[
                styles.dropdownBtn,
                {
                  backgroundColor: colors.surfaceSecondary,
                  borderColor: colors.border,
                  opacity: selectedClient ? 1 : 0.5,
                },
              ]}
            >
              <View style={styles.dropdownLeft}>
                <MapPin color="#10B981" size={18} />
                <Text style={[styles.dropdownText, { color: selectedSite ? colors.text : colors.placeholder }]} numberOfLines={1}>
                  {!selectedClient
                    ? t('select_client_first')
                    : loadingSites
                    ? t('loading_assigned_sites')
                    : selectedSite
                    ? selectedSite.name
                    : t('select_site')}
                </Text>
              </View>
              {loadingSites ? <ActivityIndicator size="small" color="#3B82F6" /> : <ChevronDown color={colors.textSecondary} size={18} />}
            </TouchableOpacity>
          </View>
        )}

        {/* Assignment Summary */}
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.sectionLabel, { color: '#10B981' }]}>{t('assignment_summary')}</Text>
          <View style={styles.summaryRow}>
            <Text style={[styles.roLabel, { color: colors.textSecondary }]}>{t('guard_name_label')}</Text>
            <Text style={[styles.roVal, { color: colors.text }]}>{requestObj.name}</Text>
          </View>
          <View style={[styles.readOnlyRow, { borderTopColor: colors.border }]}>
            <Text style={[styles.roLabel, { color: colors.textSecondary }]}>{t('employee_code')}</Text>
            <Text style={[styles.roVal, { color: colors.text }]}>{requestObj.emp_code || '—'}</Text>
          </View>
          {!isApprovedReadOnly && (
            <View style={[styles.readOnlyRow, { borderTopColor: colors.border }]}>
              <Text style={[styles.roLabel, { color: colors.textSecondary }]}>{t('client')}</Text>
              <Text style={[styles.roVal, { color: colors.text }]}>{selectedClient?.name || '—'}</Text>
            </View>
          )}
          <View style={[styles.readOnlyRow, { borderTopColor: colors.border }]}>
            <Text style={[styles.roLabel, { color: colors.textSecondary }]}>{t('site')}</Text>
            <Text style={[styles.roVal, { color: colors.text }]}>
              {isApprovedReadOnly ? (requestObj.site || '—') : (selectedSite?.name || '—')}
            </Text>
          </View>
          <View style={[styles.readOnlyRow, { borderTopColor: colors.border }]}>
            <Text style={[styles.roLabel, { color: colors.textSecondary }]}>{t('assigned_officer')}</Text>
            <Text style={[styles.roVal, { color: colors.text }]}>
              {requestObj.field_officer_name || user?.name || '—'}
            </Text>
          </View>
          {isApprovedReadOnly && (
            <View style={[styles.readOnlyRow, { borderTopColor: colors.border }]}>
              <Text style={[styles.roLabel, { color: colors.textSecondary }]}>Admin Status</Text>
              <Text
                style={[
                  styles.roVal,
                  {
                    color:
                      (requestObj.Admin_status || '').toUpperCase() === 'APPROVED'
                        ? '#16A34A'
                        : (requestObj.Admin_status || '').toUpperCase() === 'REJECTED'
                        ? '#DC2626'
                        : '#D97706',
                  },
                ]}
              >
                {(requestObj.Admin_status || '').toUpperCase() === 'APPROVED'
                  ? t('both_approvals_done_msg')
                  : (requestObj.Admin_status || '').toUpperCase() === 'REJECTED'
                  ? t('admin_rejected_msg')
                  : t('admin_approval_pending_msg')}
              </Text>
            </View>
          )}
        </View>

        {!isApprovedReadOnly && (
          <TouchableOpacity
            activeOpacity={0.85}
            disabled={submitting || !selectedClient || !selectedSite}
            onPress={handleSubmit}
            style={[
              styles.submitBtn,
              (!selectedClient || !selectedSite || submitting) && { opacity: 0.55 },
            ]}
          >
            {submitting ? (
              <ActivityIndicator color="#FFFFFF" size="small" />
            ) : (
              <>
                <CheckCircle2 color="#FFFFFF" size={18} />
                <Text style={styles.submitBtnText}>{t('submit_assignment_to_admin')}</Text>
              </>
            )}
          </TouchableOpacity>
        )}
      </ScrollView>

      {/* Client Picker Modal */}
      <Modal visible={clientModalVisible} transparent animationType="slide" onRequestClose={() => setClientModalVisible(false)}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.modalOverlay}
        >
          <View style={[styles.modalSheet, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>{t('select_client')}</Text>
              <TouchableOpacity onPress={() => setClientModalVisible(false)}>
                <X color={colors.textSecondary} size={22} />
              </TouchableOpacity>
            </View>
            <View style={[styles.searchBox, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}>
              <Search color={colors.textSecondary} size={16} />
              <TextInput
                style={[styles.searchInput, { color: colors.text }]}
                placeholder={t('search_client')}
                placeholderTextColor={colors.placeholder}
                value={clientSearch}
                onChangeText={setClientSearch}
              />
            </View>
            <FlatList
              data={filteredClients}
              keyExtractor={(item) => String(item.id)}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item }) => (
                <TouchableOpacity
                  onPress={() => handleSelectClient(item)}
                  style={[styles.modalItem, { borderBottomColor: colors.border }]}
                >
                  <Text style={[styles.modalItemText, { color: colors.text }]}>{item.name}</Text>
                </TouchableOpacity>
              )}
              ListEmptyComponent={
                loadingSites ? (
                  <ActivityIndicator size="small" color="#3B82F6" style={{ marginVertical: 24 }} />
                ) : (
                  <Text style={[styles.emptyModalText, { color: colors.textSecondary }]}>{t('no_sites_found')}</Text>
                )
              }
            />
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Site Picker Modal */}
      <Modal visible={siteModalVisible} transparent animationType="slide" onRequestClose={() => setSiteModalVisible(false)}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.modalOverlay}
        >
          <View style={[styles.modalSheet, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>{t('select_site')}</Text>
              <TouchableOpacity onPress={() => setSiteModalVisible(false)}>
                <X color={colors.textSecondary} size={22} />
              </TouchableOpacity>
            </View>
            <View style={[styles.searchBox, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}>
              <Search color={colors.textSecondary} size={16} />
              <TextInput
                style={[styles.searchInput, { color: colors.text }]}
                placeholder={t('search_site')}
                placeholderTextColor={colors.placeholder}
                value={siteSearch}
                onChangeText={setSiteSearch}
              />
            </View>
            <FlatList
              data={filteredSites}
              keyExtractor={(item) => String(item.id)}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item }) => (
                <TouchableOpacity
                  onPress={() => {
                    setSelectedSite(item);
                    setSiteModalVisible(false);
                    setSiteSearch('');
                  }}
                  style={[styles.modalItem, { borderBottomColor: colors.border }]}
                >
                  <Text style={[styles.modalItemText, { color: colors.text }]}>{item.name}</Text>
                </TouchableOpacity>
              )}
              ListEmptyComponent={
                loadingSites ? (
                  <ActivityIndicator size="small" color="#3B82F6" style={{ marginVertical: 24 }} />
                ) : (
                  <Text style={[styles.emptyModalText, { color: colors.textSecondary }]}>{t('no_sites_found')}</Text>
                )
              }
            />
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  centerBox: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  iconBtn: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 17, fontWeight: '800' },
  scrollContent: { padding: 16, paddingBottom: 36 },
  card: { borderRadius: 20, borderWidth: 1, padding: 16, marginBottom: 14 },
  sectionLabel: { fontSize: 12, fontWeight: '800', letterSpacing: 0.6, marginBottom: 12 },
  guardHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 12 },
  photoBox: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  photoImg: { width: '100%', height: '100%' },
  guardName: { fontSize: 17, fontWeight: '800' },
  guardSub: { fontSize: 13, marginTop: 2 },
  readOnlyRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderTopWidth: 1,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 10,
  },
  roLabel: { fontSize: 12, fontWeight: '700' },
  roVal: { fontSize: 14, fontWeight: '700', textAlign: 'right', flexShrink: 1, marginLeft: 12 },
  fieldLabel: { fontSize: 12, fontWeight: '700', marginBottom: 6 },
  dropdownBtn: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dropdownLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, paddingRight: 8 },
  dropdownText: { fontSize: 14, fontWeight: '600', flex: 1 },
  submitBtn: {
    backgroundColor: '#2563EB',
    borderRadius: 14,
    paddingVertical: 15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
  submitBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  modalSheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1, padding: 20, maxHeight: '75%' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  modalTitle: { fontSize: 17, fontWeight: '800' },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
    marginBottom: 10,
  },
  searchInput: { flex: 1, fontSize: 14 },
  modalItem: { paddingVertical: 14, borderBottomWidth: 1 },
  modalItemText: { fontSize: 15, fontWeight: '600' },
  emptyModalText: { textAlign: 'center', paddingVertical: 24, fontSize: 14 },
});
