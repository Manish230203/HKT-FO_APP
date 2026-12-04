import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, Alert, TouchableOpacity, Modal, FlatList, Image, Keyboard, KeyboardAvoidingView, Platform } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import * as Location from 'expo-location';
import * as ImagePicker from 'expo-image-picker';
import { Sun, Plus, Trash2, CheckCircle2, ChevronDown, ChevronUp, Building, X, Clock, MapPin, Camera, Lock, Users, CheckSquare, MessageSquare, Lightbulb, Layers, SlidersHorizontal, Hash, AlignLeft } from 'lucide-react-native';
import { useAuth } from '../../../context/AuthContext';
import { useLanguage } from '../../../context/LanguageContext';
import { getSites, getClients, getSiteGuards, Site, Client, checkOutSiteVisit } from '../../../services/siteService';
import { submitDayVisitReport, getDayVisitTemplates, getSitePreviousQuestions } from '../../../services/visitService';
import { clearActiveCheckIn, markReportSubmittedForCheckIn } from '../../../services/db';
import { THEME } from '../../../constants/theme';
import { useTheme } from '../../../context/ThemeContext';
import { Card } from '../../../components/ui/Card';
import { Input } from '../../../components/ui/Input';
import { Button } from '../../../components/ui/Button';
import { Badge } from '../../../components/ui/Badge';
import { StepIndicator } from '../../../components/ui/StepIndicator';
import { CustomAlertModal } from '../../../components/ui/CustomAlertModal';
import { TimePicker24Modal } from '../../../components/ui/TimePicker24Modal';
import { StatusBar } from 'react-native';
import { fuzzyFilter } from '../../../utils/fuzzySearch';

const STEPS = ['General Info', 'Guards', 'Checklist', 'Feedback', 'Suggestions', 'Review'];

const DEFAULT_DAY_MANDATORY_QUESTIONS = [
  { id: 'dq1', section: 'Turn-Out & Uniform', question: 'Are all turn-out security guards wearing clean, full uniform with ID cards?' },
  { id: 'dq2', section: 'Alertness & Post Discipline', question: 'Is guard alertness, posture, and post discipline satisfactory?' },
  { id: 'dq3', section: 'Access & Visitor Control', question: 'Are main entry/exit gates, visitor logs, and vehicle registers properly maintained?' },
  { id: 'dq4', section: 'Material & Gate Pass Log', question: 'Are material inward/outward registers updated accurately with gate passes?' },
  { id: 'dq5', section: 'Client Representative Brief', question: 'Was client representative briefing conducted and feedback recorded?' },
  { id: 'dq6', section: 'Emergency & Safety Preparedness', question: 'Are emergency contact numbers, fire extinguishers, and first aid kits accessible?' },
];

export default function CreateDayVisitReportScreen() {
  const { colors, isDark } = useTheme();
  const styles = React.useMemo(() => getStyles(colors, isDark), [colors, isDark]);
  const { user } = useAuth();
  const { t } = useLanguage();
  const router = useRouter();
  const params = useLocalSearchParams<{
    clientId?: string;
    siteId?: string;
    plannedId?: string;
    checkInTime?: string;
    checkOutTime?: string;
    customVisitId?: string;
    isCustom?: string;
    customClientName?: string;
    customSiteName?: string;
  }>();
  const isCustomVisit = Boolean(params.customVisitId || params.isCustom === '1');

  const [currentStep, setCurrentStep] = useState(0);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const steps = React.useMemo(() => [
    t('step_general_info'),
    t('step_guards'),
    t('step_checklist'),
    t('step_feedback'),
    t('step_suggestions'),
    t('step_review'),
  ], [t]);

  // Form State
  const [clients, setClients] = useState<Client[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [clientId, setClientId] = useState(params.clientId || '');
  const [clientName, setClientName] = useState(params.customClientName ? decodeURIComponent(params.customClientName) : '');
  const [siteId, setSiteId] = useState(params.siteId || '');
  const [siteName, setSiteName] = useState(params.customSiteName ? decodeURIComponent(params.customSiteName) : '');
  const [shift, setShift] = useState('Morning');
  const [visitDate, setVisitDate] = useState(new Date().toISOString().split('T')[0]);
  const [startTime, setStartTime] = useState(
    params.checkInTime || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
  );
  const [endTime, setEndTime] = useState(
    params.checkOutTime || null
  );

  // Custom On-Spot Questions State
  const [customQuestions, setCustomQuestions] = useState<Array<{ id: string; section?: string; question: string; isCustom?: boolean }>>([]);
  const [newQuestionText, setNewQuestionText] = useState('');
  const [isPreviousQuestionsLoaded, setIsPreviousQuestionsLoaded] = useState(false);

  // Custom Answer Types State ('satisfactory' | 'yes_no' | 'number' | 'text')
  const [questionAnswerTypes, setQuestionAnswerTypes] = useState<Record<string, 'satisfactory' | 'yes_no' | 'number' | 'text'>>({});
  const [answerTypeModalVisible, setAnswerTypeModalVisible] = useState(false);
  const [selectedQuestionForTypeChange, setSelectedQuestionForTypeChange] = useState<string | null>(null);

  const handleSelectAnswerType = (type: 'satisfactory' | 'yes_no' | 'number' | 'text') => {
    if (!selectedQuestionForTypeChange) return;
    const qText = selectedQuestionForTypeChange;
    setQuestionAnswerTypes((prev) => ({ ...prev, [qText]: type }));
    setChecklist((prev) => {
      let newVal = 'Satisfactory';
      if (type === 'yes_no') newVal = 'Yes';
      else if (type === 'satisfactory') newVal = 'Satisfactory';
      else if (type === 'number') newVal = '0';
      else if (type === 'text') newVal = '';
      return { ...prev, [qText]: newVal };
    });
    setAnswerTypeModalVisible(false);
    setSelectedQuestionForTypeChange(null);
  };

  const handleCheckInNow = () => {
    const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
    setStartTime(now);
  };

  const handleCheckOutNow = () => {
    const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
    setEndTime(now);
  };

  const getSiteDurationText = () => {
    try {
      if (!startTime || !endTime) return null;
      const [sH, sM] = startTime.split(':').map(Number);
      const [eH, eM] = endTime.split(':').map(Number);
      if (isNaN(sH) || isNaN(sM) || isNaN(eH) || isNaN(eM)) return null;

      let startMins = sH * 60 + sM;
      let endMins = eH * 60 + eM;
      if (endMins < startMins) endMins += 24 * 60;

      const diff = endMins - startMins;
      const hrs = Math.floor(diff / 60);
      const mins = diff % 60;

      if (hrs > 0) return `${hrs} hr ${mins} mins`;
      return `${mins} mins`;
    } catch {
      return null;
    }
  };

  // Dynamic Template Questions from DB (FIELD_OFFICER_DAY_VISIT_TEMPLATES)
  const [allTemplatePool, setAllTemplatePool] = useState<Array<{ id: string; section?: string; question: string; required?: boolean }>>([]);

  // Collapsible Accordion Sections in Review Step
  const [reviewExpandedSections, setReviewExpandedSections] = useState<Record<string, boolean>>({
    general: true,
    guards: true,
    checklist: true,
    feedback: true,
    suggestions: true,
  });

  const toggleReviewSection = (sec: string) => {
    setReviewExpandedSections((prev) => ({ ...prev, [sec]: !prev[sec] }));
  };

  const areAllReviewExpanded = Object.values(reviewExpandedSections).every(Boolean);

  const toggleAllReviewSections = () => {
    const nextState = !areAllReviewExpanded;
    setReviewExpandedSections({
      general: nextState,
      guards: nextState,
      checklist: nextState,
      feedback: nextState,
      suggestions: nextState,
    });
  };
  const [templateQuestions, setTemplateQuestions] = useState<Array<{ id: string; section?: string; question: string; required?: boolean }>>([]);
  const [onSpotModalVisible, setOnSpotModalVisible] = useState(false);
  const [bankSearchQuery, setBankSearchQuery] = useState('');

  // Time Picker 24h State
  const [timePickerConfig, setTimePickerConfig] = useState<{
    visible: boolean;
    mode: 'start' | 'end';
    title: string;
    value: string;
  }>({
    visible: false,
    mode: 'start',
    title: '',
    value: '09:00',
  });

  // Modal selector states
  const [clientModalVisible, setClientModalVisible] = useState(false);
  const [siteModalVisible, setSiteModalVisible] = useState(false);

  // Guards List
  const [guards, setGuards] = useState<Array<{ name: string; empCode: string; dutyType: string; rating: string; isTemporary?: boolean }>>([]);
  const [newGuardName, setNewGuardName] = useState('');
  const [newGuardCode, setNewGuardCode] = useState('');

  // Question Photo Capture State (Multiple Photos per Question)
  const [questionPhotos, setQuestionPhotos] = useState<Record<string, string[]>>({});

  // Overall Suggestion Photos State
  const [suggestionPhotos, setSuggestionPhotos] = useState<string[]>([]);

  const handleAddQuestionPhoto = (qText: string) => {
    Alert.alert(
      t('attach_photo') || 'Attach Question Photo',
      'Choose an option:',
      [
        {
          text: t('camera_option') || 'Take Photo',
          onPress: async () => {
            try {
              const perm = await ImagePicker.requestCameraPermissionsAsync();
              if (!perm.granted) {
                Alert.alert(t('permission_denied'), t('camera_permission_required'));
                return;
              }
              const result = await ImagePicker.launchCameraAsync({
                quality: 0.5,
                base64: true,
              });
              if (!result.canceled && result.assets && result.assets[0]) {
                const asset = result.assets[0];
                const pData = asset.base64 ? `data:image/jpeg;base64,${asset.base64}` : asset.uri;
                setQuestionPhotos((prev) => ({
                  ...prev,
                  [qText]: [...(prev[qText] || []), pData],
                }));
              }
            } catch (e) {
              console.warn('Error capturing question photo:', e);
            }
          },
        },
        {
          text: t('gallery_option') || 'Choose from Gallery',
          onPress: async () => {
            try {
              const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
              if (!perm.granted) {
                Alert.alert(t('permission_denied'), t('gallery_permission_required'));
                return;
              }
              const result = await ImagePicker.launchImageLibraryAsync({
                mediaTypes: ImagePicker.MediaTypeOptions.Images,
                allowsMultipleSelection: true,
                selectionLimit: 5,
                quality: 0.5,
                base64: true,
              });
              if (!result.canceled && result.assets && result.assets.length > 0) {
                const newPhotos = result.assets.map((asset) =>
                  asset.base64 ? `data:image/jpeg;base64,${asset.base64}` : asset.uri
                );
                setQuestionPhotos((prev) => ({
                  ...prev,
                  [qText]: [...(prev[qText] || []), ...newPhotos],
                }));
              }
            } catch (e) {
              console.warn('Error choosing gallery photo for question:', e);
            }
          },
        },
        { text: t('cancel') || 'Cancel', style: 'cancel' },
      ]
    );
  };

  const handleRemoveQuestionPhoto = (qText: string, photoIdx: number) => {
    setQuestionPhotos((prev) => ({
      ...prev,
      [qText]: (prev[qText] || []).filter((_, i) => i !== photoIdx),
    }));
  };

  const handlePickSuggestionPhoto = async () => {
    try {
      Alert.alert(
        t('attach_suggestion_photo'),
        t('attach_photo_desc'),
        [
          {
            text: t('camera_option'),
            onPress: async () => {
              const perm = await ImagePicker.requestCameraPermissionsAsync();
              if (!perm.granted) {
                Alert.alert(t('permission_denied'), t('camera_permission_required'));
                return;
              }
              const result = await ImagePicker.launchCameraAsync({
                quality: 0.5,
                base64: true,
              });
              if (!result.canceled && result.assets && result.assets[0]) {
                const asset = result.assets[0];
                const pData = asset.base64 ? `data:image/jpeg;base64,${asset.base64}` : asset.uri;
                setSuggestionPhotos((prev) => [...prev, pData]);
              }
            },
          },
          {
            text: t('gallery_option'),
            onPress: async () => {
              const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
              if (!perm.granted) {
                Alert.alert(t('permission_denied'), t('gallery_permission_required'));
                return;
              }
              const result = await ImagePicker.launchImageLibraryAsync({
                quality: 0.5,
                base64: true,
              });
              if (!result.canceled && result.assets && result.assets[0]) {
                const asset = result.assets[0];
                const pData = asset.base64 ? `data:image/jpeg;base64,${asset.base64}` : asset.uri;
                setSuggestionPhotos((prev) => [...prev, pData]);
              }
            },
          },
          { text: 'Cancel', style: 'cancel' },
        ]
      );
    } catch (e) {
      console.warn('Error attaching suggestion photo:', e);
    }
  };

  const handleRemoveSuggestionPhoto = (index: number) => {
    setSuggestionPhotos((prev) => prev.filter((_, i) => i !== index));
  };

  // Checklist
  const [checklist, setChecklist] = useState<Record<string, string>>({});

  // Observations
  const [overallRemarks, setOverallRemarks] = useState('');
  const [keyImprovements, setKeyImprovements] = useState('');

  // Customer Feedback
  const [clientRepName, setClientRepName] = useState('');
  const [clientRepDesignation, setClientRepDesignation] = useState('');
  const [clientFeedback, setClientFeedback] = useState('Good');

  // Modal alert
  const [alertInfo, setAlertInfo] = useState<{ visible: boolean; title: string; message: string; type: 'success' | 'error' }>({
    visible: false,
    title: '',
    message: '',
    type: 'success',
  });

  // GPS Location State
  const [gps, setGps] = useState('');
  const [fetchingGps, setFetchingGps] = useState(false);

  useEffect(() => {
    loadClientsAndSites();
    fetchCurrentLocation();
  }, []);

  const fetchCurrentLocation = async (): Promise<string> => {
    setFetchingGps(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status === 'granted') {
        let loc = null;
        try {
          loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        } catch {
          loc = await Location.getLastKnownPositionAsync();
        }
        if (loc && loc.coords) {
          const coordsStr = `${loc.coords.latitude.toFixed(6)}, ${loc.coords.longitude.toFixed(6)}`;
          setGps(coordsStr);
          return coordsStr;
        }
      }
    } catch (e) {
      console.warn('GPS location fetch error:', e);
    } finally {
      setFetchingGps(false);
    }
    return '';
  };

  useEffect(() => {
    if (siteId) {
      fetchGuards(siteId, shift);
    }
  }, [siteId, shift]);

  const fetchGuards = async (sId: string, sShift?: string) => {
    try {
      const fetched = await getSiteGuards(sId, sShift);
      if (fetched && fetched.length > 0) {
        setGuards((prev) => {
          const tempGuards = prev.filter((g) => g.isTemporary);
          const regularGuards = fetched.map((g) => ({
            name: g.name,
            empCode: g.empCode || `G${g.empOid || '001'}`,
            dutyType: g.dutyType || 'Security Guard',
            rating: g.rating || 'Satisfactory',
            isTemporary: false,
          }));
          return [...regularGuards, ...tempGuards];
        });
      }
    } catch (e) {
      console.error('Failed to fetch site guards from DB', e);
    }
  };

  const loadQuestionsForSite = async (targetSiteId: string, poolOverride?: any[]) => {
    if (!targetSiteId) return;
    try {
      const prevData = await getSitePreviousQuestions(targetSiteId, 'DAY_VISIT');
      if (prevData && prevData.has_previous && prevData.questions && prevData.questions.length > 0) {
        const prevTemplateQs = (prevData.template_questions && prevData.template_questions.length > 0)
          ? prevData.template_questions
          : prevData.questions.filter((q: any) => !q.isCustom);

        const prevCustomQs = (prevData.custom_questions && prevData.custom_questions.length > 0)
          ? prevData.custom_questions
          : prevData.questions.filter((q: any) => !!q.isCustom);

        const finalTemplateQs = prevTemplateQs.length > 0 ? prevTemplateQs : prevData.questions.slice(0, 10);
        const finalCustomQs = prevTemplateQs.length > 0 ? prevCustomQs : prevData.questions.slice(10);

        setTemplateQuestions(finalTemplateQs);
        setCustomQuestions(finalCustomQs);
        setIsPreviousQuestionsLoaded(true);

        const initialAnswerTypes: Record<string, 'satisfactory' | 'yes_no' | 'number' | 'text'> = {};
        const initChecklist: Record<string, string> = {};
        [...finalTemplateQs, ...finalCustomQs].forEach((qItem: any) => {
          const text = qItem.question || String(qItem);
          const rawType = String(qItem.answerType || 'satisfactory').toLowerCase();
          const aType: 'satisfactory' | 'yes_no' | 'number' | 'text' =
            rawType.includes('yes') ? 'yes_no' :
            rawType.includes('num') || rawType.includes('count') ? 'number' :
            rawType.includes('text') || rawType.includes('remark') ? 'text' : 'satisfactory';
          initialAnswerTypes[text] = aType;
          if (aType === 'yes_no') initChecklist[text] = 'Yes';
          else if (aType === 'number') initChecklist[text] = '0';
          else if (aType === 'text') initChecklist[text] = '';
          else initChecklist[text] = 'Satisfactory';
        });
        setQuestionAnswerTypes(initialAnswerTypes);
        setChecklist(initChecklist);
        return;
      }
    } catch (e) {
      console.warn('Error loading previous site questions:', e);
    }

    // Fallback to default questions if no previous visit questions exist for this site
    setIsPreviousQuestionsLoaded(false);
    const pool = poolOverride || allTemplatePool;
    const poolQuestions = pool && pool.length > 0 ? pool : DEFAULT_DAY_MANDATORY_QUESTIONS;
    const requiredQs = poolQuestions.filter(
      (q: any) => q.required === true || q.is_required === true || q.required === 1 || q.is_required === 1 || q.mandatory === true
    );
    const defaultList = requiredQs.length > 0 ? requiredQs : poolQuestions.slice(0, 5);
    setTemplateQuestions(defaultList);
    setCustomQuestions([]);

    const initChecklist: Record<string, 'Satisfactory' | 'Unsatisfactory' | 'NA'> = {};
    defaultList.forEach((qItem: any) => {
      const text = qItem.question || String(qItem);
      initChecklist[text] = 'Satisfactory';
    });
    setChecklist(initChecklist);
  };

  const loadClientsAndSites = async () => {
    try {
      const empOidVal = user?.id || (user as any)?.empOid || user?.employee_id || 7558;
      const branchNameVal = user?.branch_name || undefined;
      const [clientData, siteData, templates] = await Promise.all([
        getClients(empOidVal, branchNameVal),
        getSites(empOidVal, undefined, branchNameVal),
        getDayVisitTemplates(),
      ]);
      setClients(clientData || []);
      setSites(siteData || []);

      // Load DB template questions from FIELD_OFFICER_DAY_VISIT_TEMPLATES
      let allQs: any[] = [];
      if (templates && templates.length > 0 && templates[0].questions?.length > 0) {
        allQs = templates[0].questions;
      } else {
        allQs = DEFAULT_DAY_MANDATORY_QUESTIONS;
      }
      setAllTemplatePool(allQs);

      // Only show required questions in the initial checklist
      const requiredQs = allQs.filter(
        (q: any) => q.required === true || q.is_required === true || q.required === 1 || q.is_required === 1 || q.mandatory === true
      );
      const defaultList = requiredQs.length > 0 ? requiredQs : allQs.slice(0, 5);
      setTemplateQuestions(defaultList);

      const initChecklist: Record<string, 'Satisfactory' | 'Unsatisfactory' | 'NA'> = {};
      defaultList.forEach((qItem: any) => {
        const text = qItem.question || String(qItem);
        initChecklist[text] = 'Satisfactory';
      });
      setChecklist(initChecklist);

      if (isCustomVisit) {
        setClientId('');
        setSiteId('');
        const cName = params.customClientName ? decodeURIComponent(params.customClientName) : 'Custom Client';
        const sName = params.customSiteName ? decodeURIComponent(params.customSiteName) : 'Custom Location';
        setClientName(cName);
        setSiteName(sName);
      } else if (params.siteId && siteData) {
        const foundSite = siteData.find((s) => String(s.id) === String(params.siteId));
        if (foundSite) {
          setSiteId(String(foundSite.id));
          setSiteName(foundSite.name);
          fetchGuards(String(foundSite.id), shift);
          await loadQuestionsForSite(String(foundSite.id), allQs);
          const cId = foundSite.client_id || params.clientId;
          if (cId) {
            setClientId(String(cId));
            const foundClient = (clientData || []).find((c) => String(c.id) === String(cId));
            setClientName(foundClient?.name || foundSite.client_name || '');
          }
        }
      } else if (params.clientId && clientData) {
        const foundClient = (clientData || []).find((c) => String(c.id) === String(params.clientId));
        if (foundClient) {
          setClientId(String(foundClient.id));
          setClientName(foundClient.name);
        }
      }
    } catch (e) {
      console.error('Error loading client & site info', e);
    }
  };

  const [clientSearchQuery, setClientSearchQuery] = useState('');
  const [siteSearchQuery, setSiteSearchQuery] = useState('');

  const filteredClients = React.useMemo(() => {
    return fuzzyFilter(clients, clientSearchQuery, (c) => [c.name, c.code].filter(Boolean) as string[]);
  }, [clients, clientSearchQuery]);

  const filteredSites = sites.filter((s) => {
    const matchesClient = clientId ? String(s.client_id) === String(clientId) : false;
    const matchesSearch = s.name.toLowerCase().includes(siteSearchQuery.toLowerCase()) ||
                          (s.client_name && s.client_name.toLowerCase().includes(siteSearchQuery.toLowerCase()));
    return matchesClient && matchesSearch;
  });

  const handleAddGuard = () => {
    if (!newGuardName.trim()) return;
    const tempGuard = {
      name: newGuardName.trim(),
      empCode: newGuardCode.trim() || `TEMP${Math.floor(1000 + Math.random() * 9000)}`,
      dutyType: 'Temporary Guard',
      rating: 'Satisfactory',
      isTemporary: true,
    };
    setGuards([...guards, tempGuard]);
    setNewGuardName('');
    setNewGuardCode('');
  };

  const handleRemoveGuard = (idx: number) => {
    setGuards(guards.filter((_, i) => i !== idx));
  };

  const availableBankQuestions = allTemplatePool.filter((q: any) => {
    const qText = (q.question || String(q)).toLowerCase().trim();
    const inRequired = templateQuestions.some((t: any) => (t.question || String(t)).toLowerCase().trim() === qText);
    const inCustom = customQuestions.some((c: any) => (c.question || String(c)).toLowerCase().trim() === qText);
    return !inRequired && !inCustom;
  });

  const filteredBankQuestions = availableBankQuestions.filter((q: any) => {
    const qText = (q.question || String(q)).toLowerCase();
    const qSec = (q.section || '').toLowerCase();
    const query = bankSearchQuery.toLowerCase();
    return qText.includes(query) || qSec.includes(query);
  });

  const handleAddFromBank = (qItem: any) => {
    const qText = qItem.question || String(qItem);
    const newQ = {
      id: qItem.id || `bank_${Date.now()}`,
      section: qItem.section || 'On-Spot Inspection',
      question: qText,
      isCustom: true,
    };
    setCustomQuestions((prev) => [...prev, newQ]);
    setChecklist((prev) => ({ ...prev, [qText]: 'Satisfactory' }));
    setOnSpotModalVisible(false);
    setBankSearchQuery('');
    Alert.alert(t('question_added'), t('question_added_msg', { question: qText }));
  };

  const handleAddCustomQuestion = () => {
    const qText = newQuestionText.trim();
    if (!qText) {
      Alert.alert(t('question_required_title'), t('question_required_desc'));
      return;
    }
    const exists = [...templateQuestions, ...customQuestions].some(
      (q: any) => (q.question || String(q)).toLowerCase() === qText.toLowerCase()
    );
    if (exists) {
      Alert.alert(t('duplicate_item'), t('duplicate_checklist_item'));
      return;
    }
    const newQ = {
      id: `spot_${Date.now()}`,
      section: 'Custom Inspection',
      question: qText,
      isCustom: true,
    };
    setCustomQuestions((prev) => [...prev, newQ]);
    setChecklist((prev) => ({ ...prev, [qText]: 'Satisfactory' }));
    setNewQuestionText('');
    Keyboard.dismiss();
    Alert.alert(t('question_added'), t('question_added_msg', { question: qText }));
  };

  const handleRemoveCustomQuestion = (qText: string) => {
    setCustomQuestions((prev) => prev.filter((q) => (q.question || String(q)) !== qText));
    setChecklist((prev) => {
      const updated = { ...prev };
      delete updated[qText];
      return updated;
    });
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    try {
      let currentGps = gps;
      if (!currentGps) {
        currentGps = await fetchCurrentLocation();
      }

      const allQuestionPhotos: string[] = [];
      Object.values(questionPhotos).forEach((pList) => {
        if (Array.isArray(pList)) {
          pList.forEach((p) => {
            if (p && typeof p === 'string') allQuestionPhotos.push(p);
          });
        } else if (pList && typeof pList === 'string') {
          allQuestionPhotos.push(pList);
        }
      });

      const capturedPhotos = [
        ...allQuestionPhotos,
        ...suggestionPhotos,
      ];

      const payload: any = {
        client_id: isCustomVisit ? null : (parseInt(clientId, 10) || 1),
        site_id: isCustomVisit ? null : (parseInt(siteId, 10) || 1),
        custom_visit_id: isCustomVisit ? (parseInt(params.customVisitId || '0', 10) || null) : null,
        customVisitId: isCustomVisit ? (parseInt(params.customVisitId || '0', 10) || null) : null,
        site_name: siteName || (isCustomVisit ? decodeURIComponent(params.customSiteName || 'Custom Location') : 'Selected Site'),
        unit: siteName || (isCustomVisit ? decodeURIComponent(params.customSiteName || 'Custom Location') : 'Selected Site'),
        visit_date: visitDate,
        visit_type: isCustomVisit ? 'Custom Visit' : 'Scheduled',
        shift: shift,
        officer: user?.name || 'Officer',
        'check-in_time': startTime,
        start_time: startTime,
        startTime: startTime,
        check_in_time: startTime,
        'check-out_time': endTime,
        end_time: endTime,
        endTime: endTime,
        check_out_time: endTime,
        gps: currentGps,
        guards: guards,
        checklist: [...templateQuestions, ...customQuestions].map((qItem: any) => {
          const text = qItem.question || String(qItem);
          const qPhotos = Array.isArray(questionPhotos[text])
            ? questionPhotos[text]
            : (questionPhotos[text] ? [questionPhotos[text]] : []);
          const aType = questionAnswerTypes[text] || qItem.answerType || 'satisfactory';
          return {
            section: qItem.section || 'General',
            question: text,
            answerType: aType,
            status: checklist[text] !== undefined ? checklist[text] : (aType === 'yes_no' ? 'Yes' : aType === 'number' ? '0' : 'Satisfactory'),
            isCustom: !!qItem.isCustom,
            photos: qPhotos,
            photo: qPhotos[0] || null,
          };
        }),
        photos: capturedPhotos,
        attachments: suggestionPhotos,
        suggestion_photos: suggestionPhotos,
        client_rep_name: clientRepName,
        client_rep_designation: clientRepDesignation,
        client_feedback: clientFeedback,
        overall_remarks: overallRemarks,
        key_improvements: keyImprovements,
        status: 'Completed',
      };

      const res = await submitDayVisitReport(payload);

      const markTargetId = params.plannedId || params.customVisitId || siteId;
      if (markTargetId) {
        await markReportSubmittedForCheckIn(markTargetId, siteId || params.customVisitId, (res as any)?.report_id || (res as any)?.oid, 'Day Visit');
      }

      setAlertInfo({
        visible: true,
        title: t('day_visit_submitted') || 'Report Submitted',
        message: 'Day Visit Report submitted successfully! Redirecting to Completed Visits...',
        type: 'success',
      });
    } catch (e: any) {
      console.error('Day visit submit failed', e);
      setAlertInfo({
        visible: true,
        title: t('missing_fields'),
        message: e.response?.data?.detail || 'Failed to submit Day Visit Report.',
        type: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
      <StepIndicator steps={steps} currentStep={currentStep} />

      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingBottom: 140 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={true}
        indicatorStyle="white"
      >
        {/* STEP 0: General Info */}
        {currentStep === 0 && (
          <Card style={styles.stepCard}>
            <Text style={styles.stepTitle}>General Information</Text>

            {/* Client Selector Dropdown */}
            <Text style={styles.fieldLabel}>CLIENT {Boolean(params.siteId || params.plannedId || isCustomVisit) ? (isCustomVisit ? '(CUSTOM VISIT)' : '(LOCKED)') : ''}</Text>
            <TouchableOpacity
              activeOpacity={Boolean(params.siteId || params.plannedId || isCustomVisit) ? 1 : 0.8}
              disabled={Boolean(params.siteId || params.plannedId || isCustomVisit)}
              onPress={() => {
                setClientSearchQuery('');
                setClientModalVisible(true);
              }}
              style={[styles.pickerButton, Boolean(params.siteId || params.plannedId || isCustomVisit) ? styles.pickerButtonLocked : null]}
            >
              <Text style={[styles.pickerButtonText, Boolean(params.siteId || params.plannedId || isCustomVisit) ? styles.pickerButtonTextLocked : null]}>
                {clientName || clients.find((c) => String(c.id) === String(clientId))?.name || 'Select Client...'}
              </Text>
              {Boolean(params.siteId || params.plannedId || isCustomVisit) ? (
                <Lock color="#64748B" size={16} />
              ) : (
                <ChevronDown color={THEME.textVariant} size={20} />
              )}
            </TouchableOpacity>

            {/* Site Selector Dropdown */}
            <Text style={styles.fieldLabel}>SITE {Boolean(params.siteId || params.plannedId || isCustomVisit) ? (isCustomVisit ? '(CUSTOM VISIT)' : '(LOCKED)') : ''}</Text>
            <TouchableOpacity
              activeOpacity={Boolean(params.siteId || params.plannedId || isCustomVisit) ? 1 : 0.8}
              disabled={Boolean(params.siteId || params.plannedId || isCustomVisit)}
              onPress={() => setSiteModalVisible(true)}
              style={[styles.pickerButton, Boolean(params.siteId || params.plannedId || isCustomVisit) ? styles.pickerButtonLocked : null]}
            >
              <Text style={[styles.pickerButtonText, Boolean(params.siteId || params.plannedId || isCustomVisit) ? styles.pickerButtonTextLocked : null]}>
                {siteName || sites.find((s) => String(s.id) === String(siteId))?.name || 'Select Site...'}
              </Text>
              {Boolean(params.siteId || params.plannedId || isCustomVisit) ? (
                <Lock color="#64748B" size={16} />
              ) : (
                <ChevronDown color={THEME.textVariant} size={20} />
              )}
            </TouchableOpacity>

            <Input label="Shift" value={shift} onChangeText={setShift} />
            <Input label="Visit Date" value={visitDate} onChangeText={setVisitDate} />

            {/* GPS Location Status Banner */}
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: isDark ? 'rgba(16, 185, 129, 0.1)' : '#ECFDF5', padding: 12, borderRadius: 10, marginTop: 8, marginBottom: 12, borderWidth: 1, borderColor: isDark ? 'rgba(16, 185, 129, 0.25)' : '#A7F3D0' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                <MapPin color="#10B981" size={18} style={{ marginRight: 8 }} />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 10, fontWeight: '800', color: isDark ? '#6EE7B7' : '#047857' }}>GPS LOCATION</Text>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text, marginTop: 2 }}>
                    {fetchingGps ? 'Fetching GPS coordinates...' : gps || 'Acquiring GPS location...'}
                  </Text>
                </View>
              </View>
              <TouchableOpacity
                onPress={fetchCurrentLocation}
                disabled={fetchingGps}
                style={{ backgroundColor: isDark ? 'rgba(16, 185, 129, 0.2)' : '#D1FAE5', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6 }}
              >
                <Text style={{ fontSize: 11, fontWeight: '800', color: isDark ? '#10B981' : '#059669' }}>
                  {fetchingGps ? 'Locating...' : 'Refresh GPS'}
                </Text>
              </TouchableOpacity>
            </View>

            <Input label="Submitting Officer" value={user?.name || 'Officer'} editable={false} />
          </Card>
        )}

        {/* STEP 1: Guards Inspection */}
        {currentStep === 1 && (
          <Card style={styles.stepCard}>
            <Text style={styles.stepTitle}>Guards Inspection ({guards.length} Deployed)</Text>
            {guards.length === 0 ? (
              <Text style={{ fontSize: 13, color: '#94A3B8', marginVertical: 10 }}>
                No active regular guards found for this site in DB. You can add temporary guards below.
              </Text>
            ) : (
              guards.map((g, idx) => (
                <View key={idx} style={styles.guardRow}>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={styles.guardName}>{g.name} ({g.empCode})</Text>
                    <Text style={styles.guardMeta}>Role: {g.dutyType} | Rating: {g.rating}</Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => handleRemoveGuard(idx)}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    style={{ padding: 6 }}
                  >
                    <X color="#EF4444" size={20} strokeWidth={2.5} />
                  </TouchableOpacity>
                </View>
              ))
            )}

            <Text style={[styles.stepTitle, { marginTop: 16 }]}>Add Temporary Guard</Text>
            <Input label="Temporary Guard Name" value={newGuardName} onChangeText={setNewGuardName} placeholder="e.g. Vikram Sharma" />
            <Input label="Employee Code / ID" value={newGuardCode} onChangeText={setNewGuardCode} placeholder="e.g. EMP8421 or Temp ID" />
            <Button title="Add Temporary Guard to Report" variant="outline" onPress={handleAddGuard} icon={<Plus color={THEME.primary} size={18} />} />
          </Card>
        )}

        {/* STEP 2: Checklist */}
        {currentStep === 2 && (
          <Card style={styles.stepCard}>
            <Text style={styles.stepTitle}>
              Day Visit Inspection Checklist ({templateQuestions.length + customQuestions.length} Items)
            </Text>

            {isPreviousQuestionsLoaded && (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  backgroundColor: isDark ? 'rgba(59, 130, 246, 0.15)' : '#EFF6FF',
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                  borderRadius: 8,
                  marginBottom: 14,
                  borderWidth: 1,
                  borderColor: isDark ? 'rgba(59, 130, 246, 0.3)' : '#BFDBFE',
                }}
              >
                <Clock size={14} color="#3B82F6" style={{ marginRight: 8 }} />
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: '600',
                    color: isDark ? '#93C5FD' : '#1D4ED8',
                    flex: 1,
                  }}
                >
                  Questions remembered from previous report at this site (including custom on-spot items)
                </Text>
              </View>
            )}
            
            {[...templateQuestions, ...customQuestions].map((item: any, idx) => {
              const qText = item.question || String(item);
              const isCustom = !!item.isCustom;
              const aType = questionAnswerTypes[qText] || item.answerType || 'satisfactory';
              const status = checklist[qText] !== undefined ? checklist[qText] : (aType === 'yes_no' ? 'Yes' : aType === 'number' ? '0' : aType === 'text' ? '' : 'Satisfactory');

              return (
                <View key={item.id || idx} style={{ marginBottom: 16, backgroundColor: isDark ? 'rgba(255, 255, 255, 0.03)' : colors.surfaceSecondary, padding: 12, borderRadius: 10, borderWidth: 1, borderColor: isDark ? 'rgba(255, 255, 255, 0.08)' : colors.border }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                    <View style={{ flex: 1, paddingRight: 8 }}>
                      {item.section ? (
                        <Text style={{ fontSize: 10, fontWeight: '800', color: THEME.primary, marginBottom: 2 }}>
                          {item.section.toUpperCase()}
                        </Text>
                      ) : null}
                      <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{qText}</Text>
                    </View>

                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                      {/* Answer Type Switcher Button */}
                      <TouchableOpacity
                        activeOpacity={0.7}
                        onPress={() => {
                          setSelectedQuestionForTypeChange(qText);
                          setAnswerTypeModalVisible(true);
                        }}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#F1F5F9',
                          paddingHorizontal: 8,
                          paddingVertical: 3,
                          borderRadius: 6,
                          borderWidth: 1,
                          borderColor: isDark ? 'rgba(255, 255, 255, 0.15)' : '#CBD5E1',
                          marginRight: 6,
                        }}
                      >
                        <SlidersHorizontal size={11} color={colors.textSecondary} style={{ marginRight: 4 }} />
                        <Text style={{ fontSize: 10, fontWeight: '700', color: colors.textSecondary }}>
                          {aType === 'satisfactory' ? 'Sat/Unsat' : aType === 'yes_no' ? 'Yes/No' : aType === 'number' ? 'Count' : 'Text'}
                        </Text>
                        <ChevronDown size={11} color={colors.textSecondary} style={{ marginLeft: 2 }} />
                      </TouchableOpacity>

                      <View
                        style={{
                          backgroundColor: isCustom ? 'rgba(245, 158, 11, 0.2)' : 'rgba(59, 130, 246, 0.2)',
                          paddingHorizontal: 6,
                          paddingVertical: 2,
                          borderRadius: 4,
                          marginRight: isCustom ? 6 : 0,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 10,
                            fontWeight: '800',
                            color: isCustom ? '#F59E0B' : '#60A5FA',
                          }}
                        >
                          {isCustom ? 'ON SPOT' : 'MANDATORY'}
                        </Text>
                      </View>

                      {isCustom ? (
                        <TouchableOpacity onPress={() => handleRemoveCustomQuestion(qText)} style={{ padding: 4 }}>
                          <Trash2 color={THEME.danger} size={16} />
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  </View>

                  {/* Render Controls Based on Answer Type */}
                  {aType === 'satisfactory' && (
                    <View style={{ flexDirection: 'row', gap: 6, marginBottom: 8 }}>
                      {(['Satisfactory', 'Unsatisfactory', 'NA'] as const).map((val) => {
                        const isSelected = status === val;
                        let bg = isDark ? 'rgba(255, 255, 255, 0.05)' : colors.card;
                        let border = isDark ? 'rgba(255, 255, 255, 0.15)' : colors.border;
                        let color = colors.textSecondary;
                        if (isSelected) {
                          if (val === 'Satisfactory') {
                            bg = isDark ? 'rgba(16, 185, 129, 0.25)' : '#DCFCE7';
                            border = '#10B981';
                            color = isDark ? '#6EE7B7' : '#15803D';
                          } else if (val === 'Unsatisfactory') {
                            bg = isDark ? 'rgba(239, 68, 68, 0.25)' : '#FEE2E2';
                            border = '#EF4444';
                            color = isDark ? '#FCA5A5' : '#B91C1C';
                          } else {
                            bg = isDark ? 'rgba(148, 163, 184, 0.25)' : '#F1F5F9';
                            border = '#94A3B8';
                            color = isDark ? '#E2E8F0' : '#475569';
                          }
                        }
                        return (
                          <TouchableOpacity
                            key={val}
                            activeOpacity={0.8}
                            onPress={() => setChecklist((prev) => ({ ...prev, [qText]: val }))}
                            style={{
                              flex: 1,
                              paddingVertical: 8,
                              borderRadius: 6,
                              borderWidth: 1,
                              backgroundColor: bg,
                              borderColor: border,
                              alignItems: 'center',
                            }}
                          >
                            <Text style={{ fontSize: 11, fontWeight: isSelected ? '800' : '600', color }}>{val}</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  )}

                  {aType === 'yes_no' && (
                    <View style={{ flexDirection: 'row', gap: 6, marginBottom: 8 }}>
                      {(['Yes', 'No', 'NA'] as string[]).map((val) => {
                        const isSelected = status === val;
                        let bg = isDark ? 'rgba(255, 255, 255, 0.05)' : colors.card;
                        let border = isDark ? 'rgba(255, 255, 255, 0.15)' : colors.border;
                        let color = colors.textSecondary;
                        if (isSelected) {
                          if (val === 'Yes') {
                            bg = isDark ? 'rgba(16, 185, 129, 0.25)' : '#DCFCE7';
                            border = '#10B981';
                            color = isDark ? '#6EE7B7' : '#15803D';
                          } else if (val === 'No') {
                            bg = isDark ? 'rgba(239, 68, 68, 0.25)' : '#FEE2E2';
                            border = '#EF4444';
                            color = isDark ? '#FCA5A5' : '#B91C1C';
                          } else {
                            bg = isDark ? 'rgba(148, 163, 184, 0.25)' : '#F1F5F9';
                            border = '#94A3B8';
                            color = isDark ? '#E2E8F0' : '#475569';
                          }
                        }
                        return (
                          <TouchableOpacity
                            key={val}
                            activeOpacity={0.8}
                            onPress={() => setChecklist((prev) => ({ ...prev, [qText]: val }))}
                            style={{
                              flex: 1,
                              paddingVertical: 8,
                              borderRadius: 6,
                              borderWidth: 1,
                              backgroundColor: bg,
                              borderColor: border,
                              alignItems: 'center',
                            }}
                          >
                            <Text style={{ fontSize: 11, fontWeight: isSelected ? '800' : '600', color }}>{val}</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  )}

                  {aType === 'number' && (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                      <TouchableOpacity
                        activeOpacity={0.8}
                        onPress={() => {
                          const currentNum = parseInt(status, 10) || 0;
                          setChecklist((prev) => ({ ...prev, [qText]: String(Math.max(0, currentNum - 1)) }));
                        }}
                        style={{
                          width: 44,
                          height: 44,
                          borderRadius: 8,
                          backgroundColor: isDark ? 'rgba(255, 255, 255, 0.1)' : '#E2E8F0',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Text style={{ fontSize: 22, fontWeight: '800', color: colors.text }}>-</Text>
                      </TouchableOpacity>

                      <View style={{ flex: 1 }}>
                        <Input
                          placeholder="Count"
                          keyboardType="numeric"
                          value={String(status || '0')}
                          onChangeText={(val) => setChecklist((prev) => ({ ...prev, [qText]: val }))}
                          style={{ textAlign: 'center', fontWeight: '800', fontSize: 16 }}
                        />
                      </View>

                      <TouchableOpacity
                        activeOpacity={0.8}
                        onPress={() => {
                          const currentNum = parseInt(status, 10) || 0;
                          setChecklist((prev) => ({ ...prev, [qText]: String(currentNum + 1) }));
                        }}
                        style={{
                          width: 44,
                          height: 44,
                          borderRadius: 8,
                          backgroundColor: THEME.primary,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Text style={{ fontSize: 22, fontWeight: '800', color: '#FFF' }}>+</Text>
                      </TouchableOpacity>
                    </View>
                  )}

                  {aType === 'text' && (
                    <View style={{ marginBottom: 8 }}>
                      <Input
                        placeholder="Type observation or remarks..."
                        value={String(status || '')}
                        onChangeText={(val) => setChecklist((prev) => ({ ...prev, [qText]: val }))}
                      />
                    </View>
                  )}

                  {/* Per-Question Photo Attachment & Multi-Photo Preview */}
                  {(() => {
                    const currentPhotos = questionPhotos[qText] || [];
                    return (
                      <View style={{ marginTop: 8 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                          <TouchableOpacity
                            activeOpacity={0.8}
                            onPress={() => handleAddQuestionPhoto(qText)}
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              backgroundColor: currentPhotos.length > 0 ? 'rgba(16, 185, 129, 0.2)' : 'rgba(59, 130, 246, 0.15)',
                              borderColor: currentPhotos.length > 0 ? '#10B981' : '#3B82F6',
                              borderWidth: 1,
                              paddingHorizontal: 10,
                              paddingVertical: 6,
                              borderRadius: 6,
                            }}
                          >
                            <Camera size={14} color={currentPhotos.length > 0 ? '#10B981' : '#3B82F6'} style={{ marginRight: 6 }} />
                            <Text style={{ fontSize: 11, fontWeight: '700', color: currentPhotos.length > 0 ? '#10B981' : '#3B82F6' }}>
                              {currentPhotos.length > 0 ? `Add Photo (${currentPhotos.length})` : 'Attach Photo'}
                            </Text>
                          </TouchableOpacity>

                          {currentPhotos.map((photoUri, pIdx) => (
                            <View key={pIdx} style={{ position: 'relative' }}>
                              <Image
                                source={{ uri: photoUri }}
                                style={{ width: 38, height: 38, borderRadius: 6, borderWidth: 1, borderColor: '#10B981' }}
                              />
                              <TouchableOpacity
                                onPress={() => handleRemoveQuestionPhoto(qText, pIdx)}
                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                style={{
                                  position: 'absolute',
                                  top: -5,
                                  right: -5,
                                  backgroundColor: '#EF4444',
                                  borderRadius: 10,
                                  width: 18,
                                  height: 18,
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                }}
                              >
                                <X size={10} color="#FFFFFF" />
                              </TouchableOpacity>
                            </View>
                          ))}
                        </View>
                      </View>
                    );
                  })()}
                </View>
              );
            })}

            <View style={{ marginTop: 20, paddingTop: 16, borderTopWidth: 1, borderTopColor: 'rgba(255, 255, 255, 0.1)' }}>
              <Text style={[styles.stepTitle, { marginBottom: 4 }]}>Add On-Spot Inspection Question</Text>
              <Text style={{ fontSize: 12, color: THEME.textVariant, marginBottom: 14 }}>
                Add extra inspection points from the question pool or type a new custom item.
              </Text>

              {/* 1. Dropdown / Picker from Template Pool */}
              {availableBankQuestions.length > 0 ? (
                <View style={{ marginBottom: 16 }}>
                  <Text style={styles.fieldLabel}>CHOOSE FROM QUESTION POOL ({availableBankQuestions.length} AVAILABLE)</Text>
                  <TouchableOpacity
                    style={styles.pickerButton}
                    activeOpacity={0.8}
                    onPress={() => { setBankSearchQuery(''); setOnSpotModalVisible(true); }}
                  >
                    <Text style={[styles.pickerButtonText, { color: '#E2E8F0' }]}>
                      Select from Question Bank...
                    </Text>
                    <ChevronDown size={20} color={THEME.textVariant} />
                  </TouchableOpacity>
                </View>
              ) : null}

              {/* 2. Custom Question Input */}
              <View>
                <Input
                  label="OR Type a New Custom Question"
                  value={newQuestionText}
                  onChangeText={setNewQuestionText}
                  placeholder="e.g. Is rear emergency fire exit clear of obstruction?"
                  returnKeyType="done"
                  onSubmitEditing={handleAddCustomQuestion}
                />
                <Button
                  title="Add Custom Question to Checklist"
                  variant="outline"
                  onPress={handleAddCustomQuestion}
                  icon={<Plus color={THEME.primary} size={18} />}
                />
              </View>
            </View>
          </Card>
        )}

        {/* STEP 3: Customer Feedback */}
        {currentStep === 3 && (
          <Card style={styles.stepCard}>
            <Text style={styles.stepTitle}>Customer Feedback</Text>
            <Input label="Client Representative Name" value={clientRepName} onChangeText={setClientRepName} placeholder="e.g. John Doe" />
            <Input label="Position / Title" value={clientRepDesignation} onChangeText={setClientRepDesignation} placeholder="e.g. Security Manager" />
            <Input label="Feedback Rating" value={clientFeedback} onChangeText={setClientFeedback} placeholder="e.g. Good / Excellent" />
          </Card>
        )}

        {/* STEP 4: Suggestions */}
        {currentStep === 4 && (
          <Card style={styles.stepCard}>
            <Text style={styles.stepTitle}>Suggestions & Overall Remarks</Text>
            <Input label="Overall Remarks" value={overallRemarks} onChangeText={setOverallRemarks} multiline numberOfLines={3} style={{ height: 80 }} placeholder="Enter overall remarks or findings..." />
            <Input label="Key Improvements Needed" value={keyImprovements} onChangeText={setKeyImprovements} multiline numberOfLines={3} style={{ height: 80 }} placeholder="Key points for security improvement..." />

            {/* Photo Attachment Section */}
            <View style={{ marginTop: 14 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                  Suggestion Photos ({suggestionPhotos.length})
                </Text>
                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={handlePickSuggestionPhoto}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    backgroundColor: 'rgba(59, 130, 246, 0.15)',
                    paddingHorizontal: 12,
                    paddingVertical: 7,
                    borderRadius: 8,
                    borderWidth: 1,
                    borderColor: '#3B82F6',
                    gap: 6,
                  }}
                >
                  <Camera color="#3B82F6" size={15} />
                  <Text style={{ fontSize: 12, fontWeight: '700', color: '#3B82F6' }}>Add Photo</Text>
                </TouchableOpacity>
              </View>

              {suggestionPhotos.length > 0 ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 4 }}>
                  {suggestionPhotos.map((photoUri, pIdx) => (
                    <View
                      key={pIdx}
                      style={{
                        width: 78,
                        height: 78,
                        borderRadius: 10,
                        overflow: 'hidden',
                        borderWidth: 1.5,
                        borderColor: '#3B82F6',
                        position: 'relative',
                      }}
                    >
                      <Image source={{ uri: photoUri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                      <TouchableOpacity
                        activeOpacity={0.8}
                        onPress={() => handleRemoveSuggestionPhoto(pIdx)}
                        style={{
                          position: 'absolute',
                          top: 3,
                          right: 3,
                          backgroundColor: 'rgba(239, 68, 68, 0.9)',
                          width: 22,
                          height: 22,
                          borderRadius: 11,
                          justifyContent: 'center',
                          alignItems: 'center',
                        }}
                      >
                        <Trash2 color="#FFFFFF" size={12} />
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              ) : (
                <Text style={{ fontSize: 12, color: colors.textMuted, fontStyle: 'italic', marginTop: 2 }}>
                  No photos attached to overall suggestions. Tap "Add Photo" to attach photos.
                </Text>
              )}
            </View>
          </Card>
        )}

        {/* STEP 5: Review & Submit */}
        {currentStep === 5 && (
          <View style={{ gap: 12 }}>
            {/* Header & Toggle All */}
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 2 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Layers color="#3B82F6" size={18} />
                <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>Filled Inspection Details</Text>
              </View>
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={toggleAllReviewSections}
                style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: colors.border }}
              >
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#3B82F6' }}>
                  {areAllReviewExpanded ? 'Collapse All' : 'Expand All'}
                </Text>
              </TouchableOpacity>
            </View>

            {/* MODULE 1: General Info */}
            <Card style={styles.reviewAccordionCard}>
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => toggleReviewSection('general')}
                style={styles.reviewAccordionHeader}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                  <Building color="#3B82F6" size={18} />
                  <Text style={[styles.reviewAccordionTitle, { color: colors.text }]}>1. General Information</Text>
                </View>
                {reviewExpandedSections.general ? <ChevronUp color={colors.textSecondary} size={18} /> : <ChevronDown color={colors.textSecondary} size={18} />}
              </TouchableOpacity>
              {reviewExpandedSections.general && (
                <View style={styles.reviewAccordionBody}>
                  <View style={styles.reviewRow}>
                    <Text style={styles.reviewLabel}>Client:</Text>
                    <Text style={styles.reviewVal}>{clientName || 'N/A'}</Text>
                  </View>
                  <View style={styles.reviewRow}>
                    <Text style={styles.reviewLabel}>Site:</Text>
                    <Text style={styles.reviewVal}>{siteName || siteId || 'N/A'}</Text>
                  </View>
                  <View style={styles.reviewRow}>
                    <Text style={styles.reviewLabel}>Officer:</Text>
                    <Text style={styles.reviewVal}>{user?.name || 'Field Officer'}</Text>
                  </View>
                  <View style={styles.reviewRow}>
                    <Text style={styles.reviewLabel}>Date & Time:</Text>
                    <Text style={styles.reviewVal}>{visitDate} ({startTime})</Text>
                  </View>
                  <View style={styles.reviewRow}>
                    <Text style={styles.reviewLabel}>Shift:</Text>
                    <Text style={styles.reviewVal}>{shift}</Text>
                  </View>
                </View>
              )}
            </Card>

            {/* MODULE 2: Guards Inspected */}
            <Card style={styles.reviewAccordionCard}>
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => toggleReviewSection('guards')}
                style={styles.reviewAccordionHeader}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                  <Users color="#10B981" size={18} />
                  <Text style={[styles.reviewAccordionTitle, { color: colors.text }]}>
                    2. Guards Inspected ({guards.length})
                  </Text>
                </View>
                {reviewExpandedSections.guards ? <ChevronUp color={colors.textSecondary} size={18} /> : <ChevronDown color={colors.textSecondary} size={18} />}
              </TouchableOpacity>
              {reviewExpandedSections.guards && (
                <View style={styles.reviewAccordionBody}>
                  {guards.length > 0 ? (
                    guards.map((g, idx) => (
                      <View key={idx} style={[styles.reviewGuardItem, { borderColor: colors.border }]}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                          <Text style={{ fontWeight: '700', color: colors.text, fontSize: 13 }}>
                            {idx + 1}. {g.name}
                          </Text>
                          <Badge variant={g.rating === 'Satisfactory' ? 'success' : 'default'} label={g.rating || 'Satisfactory'} />
                        </View>
                        <Text style={{ fontSize: 11, color: colors.textSecondary, marginTop: 2 }}>
                          {g.dutyType || 'Security Guard'} {g.empCode ? `• ID: ${g.empCode}` : ''} {g.isTemporary ? '(Temp)' : ''}
                        </Text>
                      </View>
                    ))
                  ) : (
                    <Text style={{ fontSize: 12, color: colors.textSecondary, fontStyle: 'italic' }}>
                      No guards added to this inspection report.
                    </Text>
                  )}
                </View>
              )}
            </Card>

            {/* MODULE 3: Site Checklist */}
            <Card style={styles.reviewAccordionCard}>
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => toggleReviewSection('checklist')}
                style={styles.reviewAccordionHeader}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                  <CheckSquare color="#6366F1" size={18} />
                  <Text style={[styles.reviewAccordionTitle, { color: colors.text }]}>
                    3. Site Checklist ({[...templateQuestions, ...customQuestions].length} items)
                  </Text>
                </View>
                {reviewExpandedSections.checklist ? <ChevronUp color={colors.textSecondary} size={18} /> : <ChevronDown color={colors.textSecondary} size={18} />}
              </TouchableOpacity>
              {reviewExpandedSections.checklist && (
                <View style={styles.reviewAccordionBody}>
                  {[...templateQuestions, ...customQuestions].map((qItem: any, idx) => {
                    const qText = qItem.question || String(qItem);
                    const ans = checklist[qText] || 'Satisfactory';
                    const isSat = ans === 'Satisfactory';
                    const isUnsat = ans === 'Unsatisfactory';
                    const photos = questionPhotos[qText] || [];

                    return (
                      <View key={qItem.id || idx} style={[styles.reviewChecklistItem, { borderColor: colors.border }]}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                          <Text style={{ flex: 1, fontSize: 12, fontWeight: '600', color: colors.text, lineHeight: 17 }}>
                            {idx + 1}. {qText}
                          </Text>
                          <View
                            style={{
                              backgroundColor: isSat ? 'rgba(34, 197, 94, 0.15)' : isUnsat ? 'rgba(239, 68, 68, 0.15)' : 'rgba(148, 163, 184, 0.15)',
                              paddingHorizontal: 8,
                              paddingVertical: 3,
                              borderRadius: 6,
                            }}
                          >
                            <Text style={{ fontSize: 11, fontWeight: '800', color: isSat ? '#22C55E' : isUnsat ? '#EF4444' : '#94A3B8' }}>
                              {ans}
                            </Text>
                          </View>
                        </View>
                        {photos.length > 0 && (
                          <View style={{ marginTop: 6 }}>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                              {photos.map((pUri: string, pIdx: number) => (
                                <Image key={pIdx} source={{ uri: pUri }} style={{ width: 60, height: 60, borderRadius: 6 }} resizeMode="cover" />
                              ))}
                            </ScrollView>
                          </View>
                        )}
                      </View>
                    );
                  })}
                </View>
              )}
            </Card>

            {/* MODULE 4: Client Feedback */}
            <Card style={styles.reviewAccordionCard}>
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => toggleReviewSection('feedback')}
                style={styles.reviewAccordionHeader}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                  <MessageSquare color="#F59E0B" size={18} />
                  <Text style={[styles.reviewAccordionTitle, { color: colors.text }]}>4. Client Feedback</Text>
                </View>
                {reviewExpandedSections.feedback ? <ChevronUp color={colors.textSecondary} size={18} /> : <ChevronDown color={colors.textSecondary} size={18} />}
              </TouchableOpacity>
              {reviewExpandedSections.feedback && (
                <View style={styles.reviewAccordionBody}>
                  <View style={styles.reviewRow}>
                    <Text style={styles.reviewLabel}>Client Person Met:</Text>
                    <Text style={styles.reviewVal}>{clientRepName || 'N/A'}</Text>
                  </View>
                  <View style={styles.reviewRow}>
                    <Text style={styles.reviewLabel}>Position / Title:</Text>
                    <Text style={styles.reviewVal}>{clientRepDesignation || 'N/A'}</Text>
                  </View>
                  <View style={styles.reviewRow}>
                    <Text style={styles.reviewLabel}>Feedback Rating:</Text>
                    <Text style={styles.reviewVal}>{clientFeedback || 'Good'}</Text>
                  </View>
                </View>
              )}
            </Card>

            {/* MODULE 5: Suggestions & Remarks */}
            <Card style={styles.reviewAccordionCard}>
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => toggleReviewSection('suggestions')}
                style={styles.reviewAccordionHeader}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                  <Lightbulb color="#EC4899" size={18} />
                  <Text style={[styles.reviewAccordionTitle, { color: colors.text }]}>5. Suggestions & Photos</Text>
                </View>
                {reviewExpandedSections.suggestions ? <ChevronUp color={colors.textSecondary} size={18} /> : <ChevronDown color={colors.textSecondary} size={18} />}
              </TouchableOpacity>
              {reviewExpandedSections.suggestions && (
                <View style={styles.reviewAccordionBody}>
                  <View style={{ gap: 4 }}>
                    <Text style={styles.reviewLabel}>Overall Remarks:</Text>
                    <Text style={[styles.reviewVal, { fontSize: 13 }]}>{overallRemarks || 'Satisfactory'}</Text>
                  </View>
                  {keyImprovements ? (
                    <View style={{ gap: 4, marginTop: 8 }}>
                      <Text style={styles.reviewLabel}>Key Improvements Needed:</Text>
                      <Text style={[styles.reviewVal, { fontSize: 13 }]}>{keyImprovements}</Text>
                    </View>
                  ) : null}
                  {suggestionPhotos.length > 0 && (
                    <View style={{ marginTop: 10 }}>
                      <Text style={[styles.reviewLabel, { marginBottom: 6 }]}>
                        Attached Photos ({suggestionPhotos.length}):
                      </Text>
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                        {suggestionPhotos.map((uri, pIdx) => (
                          <Image key={pIdx} source={{ uri }} style={{ width: 70, height: 70, borderRadius: 8 }} resizeMode="cover" />
                        ))}
                      </ScrollView>
                    </View>
                  )}
                </View>
              )}
            </Card>
          </View>
        )}
      </ScrollView>

      {/* Footer Navigation Controls */}
      <View style={styles.footerRow}>
        {currentStep > 0 ? (
          <Button title={t('previous')} variant="ghost" onPress={() => setCurrentStep((s) => s - 1)} style={styles.flexBtn} />
        ) : null}

        {currentStep < steps.length - 1 ? (
          <Button title={t('next')} variant="primary" onPress={() => setCurrentStep((s) => s + 1)} style={styles.flexBtn} />
        ) : (
          <Button title={t('submit')} variant="secondary" onPress={handleSubmit} loading={submitting} style={styles.flexBtn} />
        )}
      </View>

      {/* Client Selection Modal */}
      <Modal visible={clientModalVisible} transparent animationType="slide" onRequestClose={() => setClientModalVisible(false)}>
        <KeyboardAvoidingView style={styles.modalOverlay} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select Client</Text>
              <TouchableOpacity onPress={() => setClientModalVisible(false)}>
                <X color="#94A3B8" size={24} />
              </TouchableOpacity>
            </View>

            <Input
              placeholder="Search Client..."
              value={clientSearchQuery}
              onChangeText={setClientSearchQuery}
              style={{ marginTop: 12, marginBottom: 12 }}
            />

            <FlatList
              data={filteredClients}
              keyExtractor={(item) => String(item.id)}
              showsVerticalScrollIndicator={true}
              persistentScrollbar={true}
              keyboardShouldPersistTaps="handled"
              style={{ flex: 1 }}
              contentContainerStyle={{ paddingBottom: 16 }}
              ListEmptyComponent={
                <View style={{ padding: 24, alignItems: 'center' }}>
                  <Text style={{ color: '#94A3B8', fontSize: 13, textAlign: 'center' }}>
                    {!clientSearchQuery.trim()
                      ? 'Type client name to search...'
                      : `No clients found matching "${clientSearchQuery}".`}
                  </Text>
                </View>
              }
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={styles.modalItem}
                  onPress={() => {
                    setClientId(String(item.id));
                    setClientName(item.name);
                    setSiteId('');
                    setSiteName('');
                    setIsPreviousQuestionsLoaded(false);
                    const requiredQs = allTemplatePool.filter(
                      (q: any) => q.required === true || q.is_required === true || q.required === 1 || q.is_required === 1 || q.mandatory === true
                    );
                    const defaultList = requiredQs.length > 0 ? requiredQs : allTemplatePool.slice(0, 5);
                    setTemplateQuestions(defaultList);
                    setCustomQuestions([]);
                    const initChecklist: Record<string, 'Satisfactory' | 'Unsatisfactory' | 'NA'> = {};
                    defaultList.forEach((qItem: any) => {
                      initChecklist[qItem.question || String(qItem)] = 'Satisfactory';
                    });
                    setChecklist(initChecklist);
                    setClientModalVisible(false);
                  }}
                >
                  <Building color="#3B82F6" size={18} style={{ marginRight: 10 }} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.modalItemText}>{item.name}</Text>
                    {item.code ? (
                      <Text style={{ fontSize: 11, color: '#94A3B8', marginTop: 2 }}>{item.code}</Text>
                    ) : null}
                  </View>
                </TouchableOpacity>
              )}
            />
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Site Selection Modal */}
      <Modal visible={siteModalVisible} transparent animationType="slide" onRequestClose={() => setSiteModalVisible(false)}>
        <KeyboardAvoidingView style={styles.modalOverlay} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select Site</Text>
              <TouchableOpacity onPress={() => setSiteModalVisible(false)}>
                <X color="#94A3B8" size={24} />
              </TouchableOpacity>
            </View>

            <Input
              placeholder="Search Site by Name..."
              value={siteSearchQuery}
              onChangeText={setSiteSearchQuery}
              style={{ marginTop: 12, marginBottom: 12 }}
            />

            <FlatList
              data={filteredSites}
              keyExtractor={(item) => String(item.id)}
              showsVerticalScrollIndicator={true}
              persistentScrollbar={true}
              keyboardShouldPersistTaps="handled"
              style={{ flex: 1 }}
              contentContainerStyle={{ paddingBottom: 16 }}
              ListEmptyComponent={
                <View style={{ padding: 20, alignItems: 'center' }}>
                  <Text style={{ color: '#94A3B8', fontSize: 13, textAlign: 'center' }}>
                    {!clientId ? (t('select_client_first') || 'Please select a client first.') : 'No sites found for this client.'}
                  </Text>
                </View>
              }
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={styles.modalItem}
                  onPress={() => {
                    const selectedSiteId = String(item.id);
                    setSiteId(selectedSiteId);
                    setSiteName(item.name);
                    fetchGuards(selectedSiteId, shift);
                    loadQuestionsForSite(selectedSiteId);
                    if (item.client_id) {
                      setClientId(String(item.client_id));
                      setClientName(item.client_name || '');
                    }
                    setSiteModalVisible(false);
                  }}
                >
                  <Building color="#10B981" size={18} style={{ marginRight: 10 }} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.modalItemText}>{item.name}</Text>
                    {item.client_name ? (
                      <Text style={{ fontSize: 11, color: '#94A3B8', marginTop: 2 }}>{item.client_name}</Text>
                    ) : null}
                  </View>
                </TouchableOpacity>
              )}
            />
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Answer Type Selection Modal */}
      <Modal
        visible={answerTypeModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setAnswerTypeModalVisible(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setAnswerTypeModalVisible(false)}
        >
          <View style={[styles.modalContainer, { maxHeight: 420 }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Change Answer Type</Text>
              <TouchableOpacity onPress={() => setAnswerTypeModalVisible(false)}>
                <X color="#94A3B8" size={24} />
              </TouchableOpacity>
            </View>
            <Text style={{ fontSize: 12, color: colors.textSecondary, marginBottom: 14 }}>
              Select answer format for this checkpoint:
            </Text>

            <TouchableOpacity
              style={[
                styles.modalItem,
                (questionAnswerTypes[selectedQuestionForTypeChange || ''] || 'satisfactory') === 'satisfactory' && {
                  borderColor: THEME.primary,
                  borderWidth: 1.5,
                  backgroundColor: isDark ? 'rgba(59, 130, 246, 0.1)' : '#EFF6FF',
                },
              ]}
              onPress={() => handleSelectAnswerType('satisfactory')}
            >
              <CheckCircle2 color="#10B981" size={20} style={{ marginRight: 12 }} />
              <View style={{ flex: 1 }}>
                <Text style={styles.modalItemText}>Satisfactory / Unsatisfactory</Text>
                <Text style={{ fontSize: 11, color: '#94A3B8', marginTop: 2 }}>
                  3-state toggle: Satisfactory, Unsatisfactory, or NA
                </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.modalItem,
                questionAnswerTypes[selectedQuestionForTypeChange || ''] === 'yes_no' && {
                  borderColor: THEME.primary,
                  borderWidth: 1.5,
                  backgroundColor: isDark ? 'rgba(59, 130, 246, 0.1)' : '#EFF6FF',
                },
              ]}
              onPress={() => handleSelectAnswerType('yes_no')}
            >
              <CheckSquare color="#3B82F6" size={20} style={{ marginRight: 12 }} />
              <View style={{ flex: 1 }}>
                <Text style={styles.modalItemText}>Yes / No</Text>
                <Text style={{ fontSize: 11, color: '#94A3B8', marginTop: 2 }}>
                  Direct confirmation: Yes, No, or NA
                </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.modalItem,
                questionAnswerTypes[selectedQuestionForTypeChange || ''] === 'number' && {
                  borderColor: THEME.primary,
                  borderWidth: 1.5,
                  backgroundColor: isDark ? 'rgba(59, 130, 246, 0.1)' : '#EFF6FF',
                },
              ]}
              onPress={() => handleSelectAnswerType('number')}
            >
              <Hash color="#F59E0B" size={20} style={{ marginRight: 12 }} />
              <View style={{ flex: 1 }}>
                <Text style={styles.modalItemText}>Number / Count</Text>
                <Text style={{ fontSize: 11, color: '#94A3B8', marginTop: 2 }}>
                  Numeric counter (+ / -) for quantity checks
                </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.modalItem,
                questionAnswerTypes[selectedQuestionForTypeChange || ''] === 'text' && {
                  borderColor: THEME.primary,
                  borderWidth: 1.5,
                  backgroundColor: isDark ? 'rgba(59, 130, 246, 0.1)' : '#EFF6FF',
                },
              ]}
              onPress={() => handleSelectAnswerType('text')}
            >
              <AlignLeft color="#8B5CF6" size={20} style={{ marginRight: 12 }} />
              <View style={{ flex: 1 }}>
                <Text style={styles.modalItemText}>Text / Remarks</Text>
                <Text style={{ fontSize: 11, color: '#94A3B8', marginTop: 2 }}>
                  Free-text input for detailed observations
                </Text>
              </View>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      <CustomAlertModal
        visible={alertInfo.visible}
        title={alertInfo.title}
        message={alertInfo.message}
        type={alertInfo.type}
        onClose={() => {
          setAlertInfo({ ...alertInfo, visible: false });
          if (alertInfo.type === 'success') {
            if (router.canDismiss()) {
              router.dismissAll();
            }
            router.push('/visits?tab=completed&fromSubmit=1');
          }
        }}
      />

      <TimePicker24Modal
        visible={timePickerConfig.visible}
        title={timePickerConfig.title}
        initialValue={timePickerConfig.value}
        onConfirm={(val) => {
          if (timePickerConfig.mode === 'start') setStartTime(val);
          else setEndTime(val);
        }}
        onClose={() => setTimePickerConfig((prev) => ({ ...prev, visible: false }))}
      />

      {/* On-Spot Question Bank Modal */}
      <Modal visible={onSpotModalVisible} transparent animationType="slide" onRequestClose={() => setOnSpotModalVisible(false)}>
        <KeyboardAvoidingView style={styles.modalOverlay} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select Question from Pool ({availableBankQuestions.length})</Text>
              <TouchableOpacity onPress={() => setOnSpotModalVisible(false)}>
                <X color="#94A3B8" size={20} />
              </TouchableOpacity>
            </View>

            <Input
              placeholder="Search questions in pool..."
              value={bankSearchQuery}
              onChangeText={setBankSearchQuery}
              containerStyle={{ marginVertical: 8 }}
            />

            <FlatList
              data={filteredBankQuestions}
              keyExtractor={(item, index) => item.id || `bank_q_${index}`}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={true}
              persistentScrollbar={true}
              style={{ flex: 1 }}
              contentContainerStyle={{ paddingBottom: 16 }}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={{
                    padding: 14,
                    borderBottomWidth: 1,
                    borderBottomColor: colors.border,
                    backgroundColor: isDark ? 'rgba(255, 255, 255, 0.02)' : colors.surfaceSecondary,
                    marginBottom: 6,
                    borderRadius: 8,
                  }}
                  activeOpacity={0.7}
                  onPress={() => handleAddFromBank(item)}
                >
                  {item.section ? (
                    <Text style={{ fontSize: 10, fontWeight: '800', color: THEME.primary, marginBottom: 2 }}>
                      {item.section.toUpperCase()}
                    </Text>
                  ) : null}
                  <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>
                    {item.question}
                  </Text>
                </TouchableOpacity>
              )}
              ListEmptyComponent={
                <View style={{ padding: 24, alignItems: 'center' }}>
                  <Text style={{ color: THEME.textVariant, textAlign: 'center' }}>
                    {availableBankQuestions.length === 0
                      ? 'All questions from the pool have been added.'
                      : 'No questions match your search.'}
                  </Text>
                </View>
              }
            />
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const getStyles = (colors: any, isDark: boolean) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.textSecondary,
    letterSpacing: 0.5,
    marginTop: 10,
    marginBottom: 6,
  },
  pickerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 10,
  },
  pickerButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  pickerButtonLocked: {
    backgroundColor: colors.surfaceSecondary,
    borderColor: colors.border,
  },
  pickerButtonTextLocked: {
    color: colors.textSecondary,
    fontWeight: '700',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: colors.modalOverlay,
    justifyContent: 'flex-end',
  },
  modalContainer: {
    backgroundColor: colors.card,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '85%',
    minHeight: 420,
    height: '75%',
    padding: 16,
    flexShrink: 1,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    marginBottom: 10,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },
  modalItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  modalItemText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 24,
  },
  stepCard: {
    padding: 16,
  },
  stepTitle: {
    fontSize: THEME.typography.md,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 12,
  },
  guardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surfaceSecondary,
    padding: 12,
    borderRadius: 10,
    marginVertical: 4,
  },
  guardName: {
    fontSize: THEME.typography.sm,
    fontWeight: '600',
    color: colors.text,
  },
  guardMeta: {
    fontSize: THEME.typography.xs,
    color: colors.textSecondary,
    marginTop: 2,
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  checkQuestion: {
    fontSize: THEME.typography.xs,
    color: colors.text,
    flex: 1,
    marginRight: 10,
  },
  reviewLabel: {
    fontSize: THEME.typography.sm,
    color: colors.textSecondary,
    marginVertical: 4,
  },
  reviewVal: {
    fontWeight: '700',
    color: colors.text,
  },
  reviewAccordionCard: {
    padding: 0,
    overflow: 'hidden',
  },
  reviewAccordionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
  },
  reviewAccordionTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  reviewAccordionBody: {
    paddingHorizontal: 14,
    paddingBottom: 14,
    gap: 8,
  },
  reviewRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 3,
  },
  reviewGuardItem: {
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    marginTop: 4,
  },
  reviewChecklistItem: {
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    marginTop: 4,
  },
  footerRow: {
    flexDirection: 'row',
    padding: 16,
    backgroundColor: colors.card,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    gap: 12,
  },
  flexBtn: {
    flex: 1,
  },
});
