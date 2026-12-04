import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  TextInput,
  Image,
  Modal,
  Platform,
  StatusBar,
  KeyboardAvoidingView,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import {
  ArrowLeft,
  CheckCircle2,
  Lock,
  QrCode,
  MapPin,
  ShieldCheck,
  AlertTriangle,
  Camera,
  X,
  Trash2,
  ChevronDown,
  ChevronUp,
  Star,
  Send,
  Flashlight,
  FlashlightOff,
  Info,
  LogOut,
} from 'lucide-react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import * as Haptics from 'expo-haptics';
import { useTheme } from '../../../context/ThemeContext';
import { useLanguage } from '../../../context/LanguageContext';
import { CustomAlertModal } from '../../../components/ui/CustomAlertModal';
import { FlowHintBanner } from '../../../components/ui/FlowHintBanner';
import api from '../../../services/api';
import {
  getQuickLocation,
  getHighAccuracyLocation,
  warmUpLocation,
  haversineDistanceMeters,
  TourDraft,
  TourCheckpoint,
  TourQuestion,
  LocalPhoto,
  QuestionResponse,
  getTourDraft,
  saveTourDraft,
  startTourVisit,
  getTourBlueprint,
  completeTourVisit,
  deleteTourDraft,
  verifyCheckpointOnServer,
  submitCheckpointResponses,
  uploadTourEvidence,
  generateUUID,
} from '../../../services/siteTourService';

export default function TourExecuteScreen() {
  const router = useRouter();
  const { colors, isDark } = useTheme();
  const { t } = useLanguage();

  const params = useLocalSearchParams<{
    executionUuid: string;
    tourOid: string;
    tourVisitOid?: string;
    siteId?: string;
    siteName?: string;
    customVisitId?: string;
    clientName?: string;
    sessionId?: string;
    plannedId?: string;
  }>();

  const executionUuid = params.executionUuid || '';
  const siteId = params.siteId ? parseInt(params.siteId, 10) : undefined;
  const siteName = params.siteName ? decodeURIComponent(params.siteName) : 'Site';
  const customVisitId = params.customVisitId ? parseInt(params.customVisitId, 10) : undefined;
  const clientName = params.clientName ? decodeURIComponent(params.clientName) : '';
  const sessionId = params.sessionId ? parseInt(params.sessionId, 10) : undefined;
  const plannedId = params.plannedId || '';

  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState<TourDraft | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [verifyingCpOid, setVerifyingCpOid] = useState<number | null>(null);

  // Active expanded checkpoint for viewing checklist
  const [expandedCpOid, setExpandedCpOid] = useState<number | null>(null);

  // QR Scanner Modal State
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [qrModalVisible, setQrModalVisible] = useState<boolean>(false);
  const [activeScanningCp, setActiveScanningCp] = useState<TourCheckpoint | null>(null);
  const [torchOn, setTorchOn] = useState<boolean>(false);

  // Custom Alert Modal State (replaces translucent iOS alert dialogs)
  const [alertModal, setAlertModal] = useState<{
    visible: boolean;
    title: string;
    message: string;
    type?: 'success' | 'error' | 'info';
    confirmText?: string;
    cancelText?: string;
    confirmVariant?: 'primary' | 'danger';
    buttonLayout?: 'row' | 'column';
    onConfirm?: () => void;
    onClose?: () => void;
  }>({
    visible: false,
    title: '',
    message: '',
  });

  // Load or auto-recover draft on screen mount
  useEffect(() => {
    let isMounted = true;
    void warmUpLocation();
    (async () => {
      try {
        setLoading(true);
        let d = executionUuid ? await getTourDraft(executionUuid) : null;

        // Auto-Recovery: if local draft file is missing, restore blueprint and draft from backend/database
        if (!d) {
          const effectiveTourOid = params.tourOid ? parseInt(params.tourOid, 10) : undefined;
          let activeTourData: any = null;

          if (!effectiveTourOid) {
            try {
              const activeRes = await api.get('/v1/tours/active-tour');
              if (activeRes.data && activeRes.data.success && activeRes.data.active_tour) {
                activeTourData = activeRes.data.active_tour;
              }
            } catch (err) {
              console.warn('Could not query active tour on recovery:', err);
            }
          }

          const targetTourOid = effectiveTourOid || (activeTourData?.tour_oid ? parseInt(activeTourData.tour_oid, 10) : undefined);

          if (targetTourOid) {
            try {
              const bp = await getTourBlueprint(targetTourOid);
              if (bp && isMounted) {
                const initialCheckpoints: Record<number, any> = {};
                (bp.checkpoints || []).forEach((cp) => {
                  initialCheckpoints[cp.oid] = {
                    checkpoint_oid: cp.oid,
                    status: 'active',
                    verification_status: 'unverified',
                    responses: {},
                  };
                });

                d = {
                  execution_uuid: executionUuid || activeTourData?.execution_uuid || generateUUID(),
                  tour_visit_oid: params.tourVisitOid ? parseInt(params.tourVisitOid, 10) : activeTourData?.tour_visit_oid,
                  tour_oid: targetTourOid,
                  tour_title: bp.title || activeTourData?.tour_title || 'Ongoing Tour',
                  site_id: siteId || activeTourData?.site_id,
                  custom_visit_id: customVisitId || activeTourData?.custom_visit_id,
                  site_name: siteName || activeTourData?.site_name || '',
                  client_name: clientName || activeTourData?.client_name || '',
                  session_id: sessionId || activeTourData?.session_id,
                  started_at: activeTourData?.started_at || new Date().toISOString(),
                  sync_status: 'in_progress',
                  checkpoints: initialCheckpoints,
                  blueprint: bp,
                  last_saved_at: new Date().toISOString(),
                  version: 1,
                };
                await saveTourDraft(d);
              }
            } catch (bpErr) {
              console.error('Failed to auto-recover tour draft from blueprint:', bpErr);
            }
          }
        }

        if (!isMounted) return;

        if (d) {
          setDraft(d);
          // Set first active or incomplete checkpoint as expanded
          const activeCp = (d.blueprint?.checkpoints || []).find(
            (cp) => d.checkpoints[cp.oid]?.status === 'active'
          );
          if (activeCp) {
            setExpandedCpOid(activeCp.oid);
          } else {
            setExpandedCpOid(d.blueprint?.checkpoints?.[0]?.oid || null);
          }
        } else {
          // Both local draft and blueprint recovery failed
          setAlertModal({
            visible: true,
            title: 'Tour Draft Missing',
            message: 'Could not locate the active tour draft on this device. Would you like to check out and finalize this tour from the server, or go back?',
            type: 'error',
            confirmText: 'Check Out & End Tour',
            cancelText: 'Go Back',
            confirmVariant: 'danger',
            buttonLayout: 'column',
            onConfirm: async () => {
              setAlertModal((prev) => ({ ...prev, visible: false }));
              try {
                const activeRes = await api.get('/v1/tours/active-tour');
                const tvOid = activeRes.data?.active_tour?.tour_visit_oid || params.tourVisitOid;
                if (tvOid) {
                  await completeTourVisit(tvOid, {
                    execution_uuid: executionUuid || activeRes.data?.active_tour?.execution_uuid,
                    notes: 'Checked out due to missing local draft',
                  });
                }
              } catch (forceEndErr) {
                console.warn('Error force ending tour:', forceEndErr);
              }
              router.back();
            },
            onClose: () => {
              setAlertModal((prev) => ({ ...prev, visible: false }));
              router.back();
            },
          });
        }
      } catch (e) {
        console.error('Error loading draft in execute:', e);
      } finally {
        if (isMounted) setLoading(false);
      }
    })();

    return () => {
      isMounted = false;
    };
  }, [executionUuid, params.tourOid]);

  // Persist updated draft
  const persistDraftUpdate = async (updated: TourDraft) => {
    setDraft(updated);
    await saveTourDraft(updated);
  };

  const getEffectiveTourVisitOid = async (): Promise<number> => {
    if (draft?.tour_visit_oid) return draft.tour_visit_oid;
    if (draft) {
      try {
        const startRes = await startTourVisit({
          tour_oid: draft.tour_oid,
          site_oid: draft.site_id,
          custom_visit_oid: draft.custom_visit_id,
          session_id: draft.session_id,
          execution_uuid: draft.execution_uuid,
        });
        if (startRes && startRes.tour_visit_oid) {
          draft.tour_visit_oid = startRes.tour_visit_oid;
          await persistDraftUpdate(draft);
          return startRes.tour_visit_oid;
        }
      } catch (err) {
        console.warn('Could not lazily initialize tour visit record on backend:', err);
      }
    }
    return draft?.tour_oid || 101;
  };

  // Checkpoint Verification Handler
  const handleOpenVerification = (cp: TourCheckpoint) => {
    if (cp.verification_mode === 'GPS_ONLY') {
      executeGpsVerification(cp);
    } else {
      void warmUpLocation();
      setActiveScanningCp(cp);
      setQrModalVisible(true);
    }
  };

  const executeGpsVerification = async (cp: TourCheckpoint) => {
    try {
      setVerifyingCpOid(cp.oid);
      if (Platform.OS !== 'web') {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      }

      // 1. High-accuracy live GPS query
      let lat = 0;
      let lng = 0;
      let accuracy = 10;
      const clientTimestamp = new Date().toISOString();

      try {
        const loc = await getHighAccuracyLocation();
        lat = loc.latitude;
        lng = loc.longitude;
        accuracy = loc.accuracy || 10;
      } catch (locErr) {
        console.warn('GPS location error:', locErr);
      }

      // 2. Local Pre-Check
      const targetLat = cp.latitude;
      const targetLng = cp.longitude;
      const allowedRadius = cp.geofence_radius || 30;

      if (lat !== 0 && lng !== 0 && targetLat != null && targetLng != null) {
        const localDistance = haversineDistanceMeters(lat, lng, targetLat, targetLng);
        if (localDistance > allowedRadius) {
          Alert.alert(
            'Too Far From Checkpoint',
            `You are ${Math.round(localDistance)} meters away from '${cp.name}'.\n\nPlease move within ${Math.round(allowedRadius)} meters of the checkpoint and try again.`
          );
          setVerifyingCpOid(null);
          return;
        }
      }

      // 3. Authoritative Backend Verification
      const targetVisitOid = await getEffectiveTourVisitOid();
      const res = await verifyCheckpointOnServer(targetVisitOid, {
        checkpoint_oid: cp.oid,
        latitude: lat,
        longitude: lng,
        accuracy_meters: accuracy,
        client_timestamp: clientTimestamp,
      });

      const isVerified = Boolean(
        res && (res.verification_status === 'VERIFIED' || res.verified === true)
      );

      if (isVerified && draft) {
        if (Platform.OS !== 'web') {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        }

        const calculatedDist = res.calculated_distance_meters != null
          ? res.calculated_distance_meters
          : (res.distance_meters != null ? res.distance_meters : 0);

        const updatedCp = {
          ...draft.checkpoints[cp.oid],
          verification_status: 'server_verified' as const,
          verified_at: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          verified_latitude: lat,
          verified_longitude: lng,
          accuracy_meters: accuracy,
          calculated_distance_meters: calculatedDist,
          client_timestamp: clientTimestamp,
        };

        const updatedDraft: TourDraft = {
          ...draft,
          checkpoints: {
            ...draft.checkpoints,
            [cp.oid]: updatedCp,
          },
          last_saved_at: new Date().toISOString(),
        };

        void persistDraftUpdate(updatedDraft);
        setExpandedCpOid(cp.oid);

        Alert.alert(
          t('verification_success_title') || 'Verification Successful',
          `Checkpoint '${cp.name}' verified successfully via GPS! Please complete the inspection questions.`
        );
      } else {
        const failReason = res?.failure_reason || res?.message || 'Unable to verify this checkpoint. Please try again.';
        Alert.alert('Verification Failed', failReason);
      }
    } catch (e: any) {
      const detail = e?.response?.data?.detail;
      let msg = 'Could not verify your GPS location for this checkpoint. Please check your location settings and try again.';
      if (typeof detail === 'string' && detail.trim()) {
        msg = detail;
      } else if (detail && typeof detail === 'object') {
        msg = detail.message || detail.failure_reason || msg;
      } else if (e?.message && !String(e.message).includes('status code')) {
        msg = e.message;
      }
      const alertTitle = msg.toLowerCase().includes('too far')
        ? 'Too Far From Checkpoint'
        : 'Verification Failed';
      Alert.alert(alertTitle, msg);
    } finally {
      setVerifyingCpOid(null);
    }
  };

  const handleBarcodeScanned = async (scannedCode: string) => {
    if (!activeScanningCp || verifyingCpOid !== null) return;
    setVerifyingCpOid(activeScanningCp.oid);
    setQrModalVisible(false);

    try {
      if (Platform.OS !== 'web') {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      }

      // 1. Acquire live device GPS on QR scan with high accuracy
      let lat = 0;
      let lng = 0;
      let accuracy = 10;
      const clientTimestamp = new Date().toISOString();

      try {
        const loc = await getHighAccuracyLocation();
        lat = loc.latitude;
        lng = loc.longitude;
        accuracy = loc.accuracy || 10;
      } catch (locErr) {
        console.warn('GPS location error during QR scan:', locErr);
      }

      // 2. Local Pre-Check (Instant UX Feedback)
      const targetLat = activeScanningCp.latitude;
      const targetLng = activeScanningCp.longitude;
      const allowedRadius = activeScanningCp.geofence_radius || 30;
      const verifMode = activeScanningCp.verification_mode || 'GPS_AND_QR';

      if (
        (verifMode === 'GPS_AND_QR' || (targetLat != null && targetLng != null)) &&
        lat !== 0 && lng !== 0 && targetLat != null && targetLng != null
      ) {
        const localDistance = haversineDistanceMeters(lat, lng, targetLat, targetLng);
        if (localDistance > allowedRadius) {
          Alert.alert(
            'Too Far From Checkpoint',
            `You are ${Math.round(localDistance)} meters away from '${activeScanningCp.name}'.\n\nPlease move within ${Math.round(allowedRadius)} meters of the checkpoint and try scanning again.`
          );
          setVerifyingCpOid(null);
          setActiveScanningCp(null);
          return;
        }
      }

      // 3. Backend API Request
      const targetVisitOid = await getEffectiveTourVisitOid();
      const res = await verifyCheckpointOnServer(targetVisitOid, {
        checkpoint_oid: activeScanningCp.oid,
        qr_code_scanned: scannedCode.trim(),
        qr_code: scannedCode.trim(),
        latitude: lat,
        longitude: lng,
        accuracy_meters: accuracy,
        client_timestamp: clientTimestamp,
      });

      // 4. Handling Backend Response
      const isVerified = Boolean(
        res && (res.verification_status === 'VERIFIED' || res.verified === true)
      );

      if (isVerified && draft) {
        if (Platform.OS !== 'web') {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        }

        const calculatedDist = res.calculated_distance_meters != null
          ? res.calculated_distance_meters
          : (res.distance_meters != null ? res.distance_meters : 0);

        const updatedCp = {
          ...draft.checkpoints[activeScanningCp.oid],
          verification_status: 'server_verified' as const,
          verified_at: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          verified_latitude: lat,
          verified_longitude: lng,
          accuracy_meters: accuracy,
          calculated_distance_meters: calculatedDist,
          client_timestamp: clientTimestamp,
          scanned_qr: scannedCode.trim(),
        };

        const updatedDraft: TourDraft = {
          ...draft,
          checkpoints: {
            ...draft.checkpoints,
            [activeScanningCp.oid]: updatedCp,
          },
          last_saved_at: new Date().toISOString(),
        };

        void persistDraftUpdate(updatedDraft);
        setExpandedCpOid(activeScanningCp.oid);

        Alert.alert(
          t('verification_success_title') || 'Verification Successful',
          `Checkpoint '${activeScanningCp.name}' scanned & verified successfully! You may now fill in the checklist.`
        );
      } else {
        const failReason = res?.failure_reason || res?.message || 'Unable to verify this checkpoint. Please check the QR code and try again.';
        Alert.alert('Verification Failed', failReason);
      }
    } catch (e: any) {
      const detail = e?.response?.data?.detail;
      let msg = 'Could not verify this checkpoint. Please make sure you are scanning the correct QR code and try again.';
      if (typeof detail === 'string' && detail.trim()) {
        msg = detail;
      } else if (detail && typeof detail === 'object') {
        msg = detail.message || detail.failure_reason || msg;
      } else if (e?.message && !String(e.message).includes('status code')) {
        msg = e.message;
      }
      const lower = msg.toLowerCase();
      const alertTitle = lower.includes('wrong qr')
        ? 'Wrong QR Code'
        : lower.includes('too far')
        ? 'Too Far From Checkpoint'
        : lower.includes('no qr')
        ? 'No QR Code Detected'
        : 'Verification Failed';
      Alert.alert(alertTitle, msg);
    } finally {
      setVerifyingCpOid(null);
      setActiveScanningCp(null);
    }
  };

  // Question Answer Value Change
  const handleAnswerChange = async (cpOid: number, q: TourQuestion, val: string) => {
    if (!draft) return;
    if (Platform.OS !== 'web') {
      Haptics.selectionAsync();
    }

    const currentCp = draft.checkpoints[cpOid] || { checkpoint_oid: cpOid, responses: {} };
    const matchedCp = draft.blueprint?.checkpoints?.find((c) => c.oid === cpOid);
    const currentResp = currentCp.responses[q.oid] || {
      question_oid: q.oid,
      question_text: q.text,
      response_value: '',
      comment: '',
      is_critical_violation: false,
      is_failure: false,
      photos: [],
      answered_at: new Date().toISOString(),
    };

    const isFailure = Boolean(q.failure_values && q.failure_values.includes(val));
    const isCriticalViolation = Boolean(isFailure && q.is_critical);

    const updatedResp: QuestionResponse = {
      ...currentResp,
      question_text: currentResp.question_text || q.text,
      response_value: val,
      is_failure: isFailure,
      is_critical_violation: isCriticalViolation,
      answered_at: new Date().toISOString(),
    };

    const updatedDraft: TourDraft = {
      ...draft,
      checkpoints: {
        ...draft.checkpoints,
        [cpOid]: {
          ...currentCp,
          checkpoint_name: currentCp.checkpoint_name || matchedCp?.name,
          responses: {
            ...currentCp.responses,
            [q.oid]: updatedResp,
          },
        },
      },
      last_saved_at: new Date().toISOString(),
    };

    await persistDraftUpdate(updatedDraft);
  };

  // Comment Change
  const handleCommentChange = async (cpOid: number, qOid: number, text: string) => {
    if (!draft) return;
    const currentCp = draft.checkpoints[cpOid];
    if (!currentCp) return;
    const currentResp = currentCp.responses[qOid];
    if (!currentResp) return;

    const updatedResp: QuestionResponse = {
      ...currentResp,
      comment: text,
    };

    const updatedDraft: TourDraft = {
      ...draft,
      checkpoints: {
        ...draft.checkpoints,
        [cpOid]: {
          ...currentCp,
          responses: {
            ...currentCp.responses,
            [qOid]: updatedResp,
          },
        },
      },
      last_saved_at: new Date().toISOString(),
    };

    await persistDraftUpdate(updatedDraft);
  };

  // Photo Capture
  const handleCapturePhoto = async (cpOid: number, q: TourQuestion) => {
    if (!draft) return;
    const currentCp = draft.checkpoints[cpOid];
    const currentResp = currentCp?.responses[q.oid];
    const currentPhotos = currentResp?.photos || [];

    if (currentPhotos.length >= q.max_photos) {
      Alert.alert(t('required') || 'Maximum Photos Reached', `This question allows up to ${q.max_photos} photos.`);
      return;
    }

    Alert.alert(
      t('attach_photo_title') || 'Attach Question Photo',
      t('choose_camera_gallery') || 'Take a picture of the inspected checkpoint item:',
      [
        {
          text: t('camera_option') || 'Camera',
          onPress: async () => {
            const perm = await ImagePicker.requestCameraPermissionsAsync();
            if (!perm.granted) {
              Alert.alert(t('perm_required_title') || 'Permission Denied', t('camera_perm_checkpoint_msg') || 'Camera access is required to attach inspection evidence.');
              return;
            }
            const res = await ImagePicker.launchCameraAsync({
              mediaTypes: ['images'],
              allowsEditing: true,
              quality: 0.6,
            });
            if (!res.canceled && res.assets && res.assets[0]) {
              await addPhotoToQuestion(cpOid, q.oid, res.assets[0].uri);
            }
          },
        },
        {
          text: t('gallery_option') || 'Gallery',
          onPress: async () => {
            const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
            if (!perm.granted) {
              Alert.alert(t('perm_required_title') || 'Permission Denied', t('gallery_perm_checkpoint_msg') || 'Gallery access is required.');
              return;
            }
            const res = await ImagePicker.launchImageLibraryAsync({
              mediaTypes: ['images'],
              allowsEditing: true,
              quality: 0.6,
            });
            if (!res.canceled && res.assets && res.assets[0]) {
              await addPhotoToQuestion(cpOid, q.oid, res.assets[0].uri);
            }
          },
        },
        { text: 'Cancel', style: 'cancel' },
      ]
    );
  };

  const addPhotoToQuestion = async (cpOid: number, qOid: number, localUri: string) => {
    if (!draft) return;
    const currentCp = draft.checkpoints[cpOid] || { checkpoint_oid: cpOid, responses: {} };
    const currentResp = currentCp.responses[qOid] || {
      question_oid: qOid,
      response_value: '',
      comment: '',
      is_critical_violation: false,
      is_failure: false,
      photos: [],
      answered_at: new Date().toISOString(),
    };

    const newPhoto: LocalPhoto = {
      id: generateUUID(),
      local_uri: localUri,
      upload_status: 'pending',
      captured_at: new Date().toISOString(),
    };

    const updatedPhotos = [...(currentResp.photos || []), newPhoto];
    const updatedResp: QuestionResponse = {
      ...currentResp,
      photos: updatedPhotos,
    };

    const updatedDraft: TourDraft = {
      ...draft,
      checkpoints: {
        ...draft.checkpoints,
        [cpOid]: {
          ...currentCp,
          responses: {
            ...currentCp.responses,
            [qOid]: updatedResp,
          },
        },
      },
      last_saved_at: new Date().toISOString(),
    };

    await persistDraftUpdate(updatedDraft);

    // Background upload attempt (non-blocking)
    try {
      const serverUrl = await uploadTourEvidence(localUri, {
        checkpoint_oid: cpOid,
        question_oid: qOid,
        execution_uuid: draft.execution_uuid,
      });
      newPhoto.uploaded_url = serverUrl;
      newPhoto.upload_status = 'uploaded';
      await persistDraftUpdate(updatedDraft);
    } catch (e) {
      console.warn('Local photo retained, background upload failed:', e);
    }
  };

  const handleRemovePhoto = async (cpOid: number, qOid: number, photoId: string) => {
    if (!draft) return;
    const currentCp = draft.checkpoints[cpOid];
    if (!currentCp) return;
    const currentResp = currentCp.responses[qOid];
    if (!currentResp) return;

    const filtered = (currentResp.photos || []).filter((p) => p.id !== photoId);
    const updatedResp: QuestionResponse = {
      ...currentResp,
      photos: filtered,
    };

    const updatedDraft: TourDraft = {
      ...draft,
      checkpoints: {
        ...draft.checkpoints,
        [cpOid]: {
          ...currentCp,
          responses: {
            ...currentCp.responses,
            [qOid]: updatedResp,
          },
        },
      },
      last_saved_at: new Date().toISOString(),
    };

    await persistDraftUpdate(updatedDraft);
  };

  // Submit Checkpoint Checklist
  const handlePressSubmitCheckpoint = (cp: TourCheckpoint) => {
    const cpExec = draft?.checkpoints[cp.oid];
    if (!cpExec || cpExec.verification_status !== 'server_verified') {
      Alert.alert(t('required') || 'Verification Required', t('verification_required_msg') || 'You must verify this checkpoint before submitting responses.');
      return;
    }

    // Validate mandatory questions, required comments on failure, min photos
    for (const q of cp.questions) {
      const resp = cpExec.responses[q.oid];
      if (q.is_mandatory && (!resp || !resp.response_value)) {
        Alert.alert(t('required') || 'Question Required', `${t('mandatory_question_prompt') || 'Please answer the mandatory question:'}\n"${q.text}"`);
        return;
      }
      if (resp && resp.is_failure && q.requires_comment_on_failure && (!resp.comment || !resp.comment.trim())) {
        Alert.alert(
          t('required') || 'Remark Required on Failure',
          `${t('remark_required_failed_q') || 'A written remark is required for the failed question:'}\n"${q.text}"`
        );
        return;
      }
      if (q.min_photos > 0) {
        const photoCount = resp?.photos?.length || 0;
        if (photoCount < q.min_photos) {
          const needed = q.min_photos - photoCount;
          Alert.alert(
            t('attach_photo_required') || 'Attach Photo (Required)',
            `Please attach at least ${q.min_photos} photo(s) (${needed} more required) for:\n\n"${q.text}"`
          );
          return;
        }
      }
    }

    // Confirmation dialog as requested
    setAlertModal({
      visible: true,
      title: t('confirm_submission') || 'Confirm Submission',
      message: t('confirm_checklist_checkpoint_msg', { checkpoint: cp.name }) || `Are you sure you want to submit the checklist answers for checkpoint '${cp.name}'?`,
      confirmText: t('submit') || 'SUBMIT',
      cancelText: t('cancel') || 'CANCEL',
      confirmVariant: 'primary',
      buttonLayout: 'row',
      onConfirm: () => {
        setAlertModal((prev) => ({ ...prev, visible: false }));
        executeSubmitCheckpoint(cp);
      },
      onClose: () => setAlertModal((prev) => ({ ...prev, visible: false })),
    });
  };

  const executeSubmitCheckpoint = async (cp: TourCheckpoint) => {
    if (!draft) return;
    try {
      setSubmitting(true);
      const cpExec = draft.checkpoints[cp.oid];

      // Format responses payload
      const responseItems = cp.questions.map((q) => {
        const r = cpExec.responses[q.oid] || {
          response_value: '',
          comment: '',
          is_critical_violation: false,
          is_failure: false,
          photos: [],
        };
        const photoUrls = (r.photos || [])
          .map((p) => p.uploaded_url)
          .filter((u): u is string => Boolean(u));

        return {
          question_oid: q.oid,
          response_value: r.response_value,
          comment: r.comment,
          is_critical_violation: r.is_critical_violation,
          is_failure: r.is_failure,
          photo_urls: photoUrls,
        };
      });

      // Submit to backend
      try {
        const targetVisitOid = await getEffectiveTourVisitOid();
        await submitCheckpointResponses(targetVisitOid, {
          checkpoint_oid: cp.oid,
          responses: responseItems,
          latitude: cpExec.verified_latitude,
          longitude: cpExec.verified_longitude,
        });
      } catch (subErr) {
        console.warn('Backend checkpoint response submission pending offline:', subErr);
      }

      // Mark this checkpoint COMPLETED (Open sequence mode: all remaining incomplete checkpoints remain active)
      const updatedCheckpoints = { ...draft.checkpoints };
      updatedCheckpoints[cp.oid] = {
        ...cpExec,
        checkpoint_name: cp.name,
        status: 'completed' as const,
      };

      const updatedDraft: TourDraft = {
        ...draft,
        checkpoints: updatedCheckpoints,
        last_saved_at: new Date().toISOString(),
      };

      await persistDraftUpdate(updatedDraft);

      if (Platform.OS !== 'web') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      }

      const remainingIncomplete = draft.blueprint.checkpoints.filter(
        (c) => c.oid !== cp.oid && updatedCheckpoints[c.oid]?.status !== 'completed'
      );

      if (remainingIncomplete.length === 0) {
        setExpandedCpOid(null);
        handleProceedToSummary();
      } else {
        setExpandedCpOid(remainingIncomplete[0]?.oid || null);
      }
    } catch (e: any) {
      setAlertModal({
        visible: true,
        title: t('error') || 'Submission Error',
        message: e?.message || 'Failed to submit checkpoint responses',
        type: 'error',
        confirmText: 'OK',
        onClose: () => setAlertModal((prev) => ({ ...prev, visible: false })),
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDirectCheckout = async () => {
    try {
      setSubmitting(true);
      const tvOid = draft?.tour_visit_oid || 0;
      const effectiveTourOid = draft?.tour_oid || (params.tourOid ? parseInt(params.tourOid, 10) : undefined);
      const effectiveSiteOid = draft?.site_id || siteId;
      const effectiveCustomOid = draft?.custom_visit_id || customVisitId;
      try {
        await completeTourVisit(tvOid, {
          execution_uuid: executionUuid,
          tour_oid: effectiveTourOid,
          site_oid: effectiveSiteOid,
          custom_visit_oid: effectiveCustomOid,
          notes: 'Officer checked out without scanning any checkpoints',
          checkpoints: {},
        });
      } catch (err) {
        console.warn('Backend completeTourVisit error on 0 checkpoint checkout:', err);
      }
      await deleteTourDraft(executionUuid);
      router.replace('/visits/tours/tour-select');
    } catch (e: any) {
      console.error('Error during direct checkout:', e);
      router.replace('/visits/tours/tour-select');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckoutTourPrompt = () => {
    const isFull = completedCount === totalCount && totalCount > 0;

    // When officer has not scanned any checkpoint (0 completed):
    // Directly check out without showing the summary page
    if (completedCount === 0) {
      setAlertModal({
        visible: true,
        title: 'Check Out Tour',
        message: 'No checkpoints have been scanned. Are you sure you want to check out and exit this tour?',
        confirmText: 'Yes, Check Out',
        cancelText: 'Continue Tour',
        confirmVariant: 'danger',
        buttonLayout: 'column',
        onConfirm: () => {
          setAlertModal((prev) => ({ ...prev, visible: false }));
          handleDirectCheckout();
        },
        onClose: () => setAlertModal((prev) => ({ ...prev, visible: false })),
      });
      return;
    }

    setAlertModal({
      visible: true,
      title: isFull ? 'Finalize Patrolling Tour' : 'Check Out Patrolling Tour',
      message: isFull
        ? `All ${totalCount} checkpoints have been completed! Proceed to view and finalize the inspection report?`
        : `You have completed ${completedCount} of ${totalCount} checkpoints.\n\nDo you want to check out now and exit patrolling? The inspection report will be generated accurately for the ${completedCount} completed checkpoint(s).`,
      confirmText: isFull ? 'Finalize Report' : 'Check Out Now',
      cancelText: 'Cancel',
      confirmVariant: isFull ? 'primary' : 'danger',
      buttonLayout: 'column',
      onConfirm: () => {
        setAlertModal((prev) => ({ ...prev, visible: false }));
        handleProceedToSummary();
      },
      onClose: () => setAlertModal((prev) => ({ ...prev, visible: false })),
    });
  };

  const handleProceedToSummary = () => {
    router.push({
      pathname: '/visits/tours/tour-summary',
      params: {
        executionUuid: executionUuid,
        tourOid: String(draft?.tour_oid || params.tourOid),
        tourVisitOid: String(draft?.tour_visit_oid || ''),
        siteId: siteId ? String(siteId) : '',
        siteName: encodeURIComponent(siteName),
        customVisitId: customVisitId ? String(customVisitId) : '',
        clientName: encodeURIComponent(clientName),
        sessionId: sessionId ? String(sessionId) : '',
        plannedId: plannedId,
      },
    });
  };

  if (loading || !draft) {
    return (
      <View style={[styles.centerBox, { backgroundColor: isDark ? '#0A1128' : '#F4F7FA' }]}>
        <ActivityIndicator size="large" color="#3B82F6" />
        <Text style={[styles.loadingText, { color: isDark ? '#94A3B8' : '#64748B' }]}>
          Loading tour checkpoints...
        </Text>
      </View>
    );
  }

  const checkpointsList = draft.blueprint.checkpoints || [];
  const completedCount = checkpointsList.filter(
    (cp) => draft.checkpoints[cp.oid]?.status === 'completed'
  ).length;
  const totalCount = checkpointsList.length;
  const allCompleted = totalCount > 0 && completedCount === totalCount;
  const progressPercent = totalCount > 0 ? (completedCount / totalCount) * 100 : 0;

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
          <Text style={[styles.headerTitle, { color: textColor }]} numberOfLines={1}>
            {draft.tour_title}
          </Text>
          <Text style={[styles.headerSubtitle, { color: subTextColor }]} numberOfLines={1}>
            {siteName}
          </Text>
        </View>
        <TouchableOpacity
          style={[
            styles.headerFinishBtn,
            {
              backgroundColor: allCompleted ? '#22C55E' : isDark ? 'rgba(239, 68, 68, 0.2)' : '#FEE2E2',
              borderColor: allCompleted ? '#16A34A' : '#EF4444',
              borderWidth: 1,
            },
          ]}
          onPress={allCompleted ? handleProceedToSummary : handleCheckoutTourPrompt}
          activeOpacity={0.8}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            {allCompleted ? (
              <CheckCircle2 color="#FFFFFF" size={14} />
            ) : (
              <LogOut color="#EF4444" size={14} />
            )}
            <Text
              style={[
                styles.headerFinishText,
                { color: allCompleted ? '#FFFFFF' : '#EF4444' },
              ]}
            >
              {allCompleted ? 'Finish' : 'Check Out'}
            </Text>
          </View>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Tour Progress Card */}
        <View style={[styles.progressCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
          <View style={styles.progressHeaderRow}>
            <Text style={[styles.progressHeading, { color: textColor }]}>Tour Progress</Text>
            <Text style={[styles.progressRatio, { color: allCompleted ? '#22C55E' : '#3B82F6' }]}>
              {completedCount} of {totalCount} Checkpoints Done
            </Text>
          </View>
          <View style={[styles.progressBarTrack, { backgroundColor: isDark ? '#1E293B' : '#E2E8F0' }]}>
            <View
              style={[
                styles.progressBarFill,
                {
                  width: `${progressPercent}%`,
                  backgroundColor: allCompleted ? '#22C55E' : '#3B82F6',
                },
              ]}
            />
          </View>
        </View>

        <FlowHintBanner
          title={t('flow_next_step_title')}
          tone={allCompleted ? 'success' : 'info'}
          message={allCompleted ? t('flow_tour_execute_done') : t('flow_tour_execute_active')}
          style={{ marginBottom: 14 }}
        />

        {/* Checkpoint Timeline */}
        <View style={styles.timelineContainer}>
          {checkpointsList.map((cp, index) => {
            const isLast = index === checkpointsList.length - 1;
            const cpExec = draft.checkpoints[cp.oid] || {
              checkpoint_oid: cp.oid,
              status: 'active',
              verification_status: 'unverified',
              responses: {},
            };

            const isCompleted = cpExec.status === 'completed';
            const isActive = !isCompleted;
            const isLocked = false;
            const isVerified = cpExec.verification_status === 'server_verified';
            const isExpanded = expandedCpOid === cp.oid;

            // Dot & Border styling
            let dotBg = '#334155';
            let dotBorder = '#475569';
            let cardBorderColor = cardBorder;

            if (isCompleted) {
              dotBg = '#22C55E';
              dotBorder = '#16A34A';
              cardBorderColor = 'rgba(34, 197, 94, 0.4)';
            } else if (isActive) {
              dotBg = '#3B82F6';
              dotBorder = '#60A5FA';
              cardBorderColor = 'rgba(59, 130, 246, 0.4)';
            }

            return (
              <View key={`cp_${cp.oid}`} style={styles.timelineRow}>
                {/* Left Timeline Marker */}
                <View style={styles.timelineLeftCol}>
                  <View style={[styles.markerCircle, { backgroundColor: dotBg, borderColor: dotBorder }]}>
                    {isCompleted ? (
                      <CheckCircle2 color="#FFFFFF" size={16} />
                    ) : (
                      <Text style={styles.markerOrderText}>{cp.order}</Text>
                    )}
                  </View>
                  {!isLast && (
                    <View
                      style={[
                        styles.timelineLine,
                        {
                          backgroundColor: isCompleted ? '#22C55E' : isDark ? '#1E293B' : '#E2E8F0',
                        },
                      ]}
                    />
                  )}
                </View>

                {/* Right Card */}
                <View
                  style={[
                    styles.checkpointCard,
                    {
                      backgroundColor: cardBg,
                      borderColor: cardBorderColor,
                      borderWidth: 1,
                      opacity: 1,
                    },
                  ]}
                >
                  {/* Card Header */}
                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() => setExpandedCpOid(isExpanded ? null : cp.oid)}
                    style={styles.cpCardHeader}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.cpNameText, { color: textColor }]}>
                        {cp.order}. {cp.name}
                      </Text>
                    </View>

                    {/* Status Pill - Only shown when completed */}
                    {isCompleted && (
                      <View style={styles.statePillCompleted}>
                        <Text style={styles.statePillCompletedText}>COMPLETED</Text>
                      </View>
                    )}
                  </TouchableOpacity>

                  {/* Completed info display */}
                  {isCompleted && (
                    <View style={styles.completedInfoBox}>
                      <View style={styles.verifiedRow}>
                        <ShieldCheck color="#22C55E" size={15} />
                        <Text style={styles.verifiedText}>GPS VERIFIED (WITHIN RANGE)</Text>
                      </View>
                      {cpExec.verified_at && (
                        <Text style={[styles.verifiedTimeText, { color: subTextColor }]}>
                          Completed at {cpExec.verified_at}
                        </Text>
                      )}
                    </View>
                  )}

                  {/* Active Card Body: Verification + Questions */}
                  {isActive && (
                    <View style={styles.activeCardBody}>
                      {/* Step 1: Verification Action Button Only */}
                      {!isVerified ? (
                        <TouchableOpacity
                          activeOpacity={0.85}
                          disabled={verifyingCpOid !== null}
                          onPress={() => handleOpenVerification(cp)}
                          style={styles.verifyActionBtn}
                        >
                          {verifyingCpOid === cp.oid ? (
                            <ActivityIndicator size="small" color="#FFFFFF" />
                          ) : cp.verification_mode === 'GPS_ONLY' ? (
                            <>
                              <MapPin color="#FFFFFF" size={16} />
                              <Text style={styles.verifyActionBtnText}>Verify GPS Location</Text>
                            </>
                          ) : (
                            <>
                              <QrCode color="#FFFFFF" size={16} />
                              <Text style={styles.verifyActionBtnText}>Scan Checkpoint QR</Text>
                            </>
                          )}
                        </TouchableOpacity>
                      ) : (
                        <View style={styles.verifiedSuccessBanner}>
                          <ShieldCheck color="#22C55E" size={16} />
                          <Text style={styles.verifiedSuccessText}>
                            GPS & Checkpoint Verified ({cpExec.verified_at || 'Ready'})
                          </Text>
                        </View>
                      )}

                      {/* Step 2: Nested Questions Checklist (Visible when verified) */}
                      {isVerified && (
                        <View style={styles.checklistContainer}>
                          <Text style={[styles.checklistHeading, { color: textColor }]}>
                            Inspection Checklist ({cp.questions.length})
                          </Text>

                          {cp.questions.map((q, qIndex) => {
                            const resp = cpExec.responses[q.oid] || {
                              question_oid: q.oid,
                              response_value: '',
                              comment: '',
                              is_critical_violation: false,
                              is_failure: false,
                              photos: [],
                            };

                            const isValFailed = Boolean(
                              resp.response_value &&
                                q.failure_values &&
                                q.failure_values.includes(resp.response_value)
                            );

                            return (
                              <View
                                key={`q_${q.oid}`}
                                style={[
                                  styles.questionCard,
                                  {
                                    backgroundColor: isDark ? '#1A2338' : '#F8FAFC',
                                    borderColor: isValFailed ? '#EF4444' : cardBorder,
                                  },
                                ]}
                              >
                                {/* Question Title and Badges */}
                                <View style={styles.qHeaderRow}>
                                  <Text style={[styles.qText, { color: textColor }]}>
                                    {qIndex + 1}. {q.text}
                                  </Text>
                                </View>

                                <View style={styles.badgeRow}>
                                  {q.is_mandatory && (
                                    <View style={styles.mandBadge}>
                                      <Text style={styles.mandBadgeText}>MANDATORY</Text>
                                    </View>
                                  )}
                                  {q.is_critical && (
                                    <View style={styles.critBadge}>
                                      <Text style={styles.critBadgeText}>CRITICAL</Text>
                                    </View>
                                  )}
                                  {isValFailed && (
                                    <View style={styles.failBadge}>
                                      <AlertTriangle color="#EF4444" size={11} />
                                      <Text style={styles.failBadgeText}>FAILED CHECK</Text>
                                    </View>
                                  )}
                                </View>

                                {/* Response Controls By Type */}
                                <View style={styles.responseControlBox}>
                                  {/* 1. YES / NO */}
                                  {q.response_type === 'YES_NO' && (
                                    <View style={styles.toggleRow}>
                                      {(['Yes', 'No'] as const).map((opt) => {
                                        const isSelected = resp.response_value === opt;
                                        return (
                                          <TouchableOpacity
                                            key={opt}
                                            activeOpacity={0.8}
                                            onPress={() => handleAnswerChange(cp.oid, q, opt)}
                                            style={[
                                              styles.toggleBtn,
                                              {
                                                backgroundColor: isSelected
                                                  ? opt === 'Yes'
                                                    ? '#22C55E'
                                                    : '#EF4444'
                                                  : isDark
                                                  ? '#1E293B'
                                                  : '#E2E8F0',
                                              },
                                            ]}
                                          >
                                            <Text
                                              style={[
                                                styles.toggleBtnText,
                                                { color: isSelected ? '#FFFFFF' : textColor },
                                              ]}
                                            >
                                              {opt}
                                            </Text>
                                          </TouchableOpacity>
                                        );
                                      })}
                                    </View>
                                  )}

                                  {/* 2. SATISFACTORY / UNSATISFACTORY */}
                                  {q.response_type === 'SATISFACTORY_UNSATISFACTORY' && (
                                    <View style={styles.toggleRow}>
                                      {(['Satisfactory', 'Unsatisfactory'] as const).map((opt) => {
                                        const isSelected = resp.response_value === opt;
                                        return (
                                          <TouchableOpacity
                                            key={opt}
                                            activeOpacity={0.8}
                                            onPress={() => handleAnswerChange(cp.oid, q, opt)}
                                            style={[
                                              styles.toggleBtn,
                                              {
                                                backgroundColor: isSelected
                                                  ? opt === 'Satisfactory'
                                                    ? '#22C55E'
                                                    : '#EF4444'
                                                  : isDark
                                                  ? '#1E293B'
                                                  : '#E2E8F0',
                                              },
                                            ]}
                                          >
                                            <Text
                                              style={[
                                                styles.toggleBtnText,
                                                { color: isSelected ? '#FFFFFF' : textColor },
                                              ]}
                                            >
                                              {opt}
                                            </Text>
                                          </TouchableOpacity>
                                        );
                                      })}
                                    </View>
                                  )}

                                  {/* 3. RATING (1-5) */}
                                  {q.response_type === 'RATING' && (
                                    <View style={styles.ratingRow}>
                                      {[1, 2, 3, 4, 5].map((starVal) => {
                                        const isSelected = resp.response_value === String(starVal);
                                        return (
                                          <TouchableOpacity
                                            key={starVal}
                                            activeOpacity={0.8}
                                            onPress={() => handleAnswerChange(cp.oid, q, String(starVal))}
                                            style={[
                                              styles.starBtn,
                                              {
                                                backgroundColor: isSelected
                                                  ? '#F59E0B'
                                                  : isDark
                                                  ? '#1E293B'
                                                  : '#E2E8F0',
                                              },
                                            ]}
                                          >
                                            <Star
                                              size={18}
                                              color={isSelected ? '#FFFFFF' : '#94A3B8'}
                                              fill={isSelected ? '#FFFFFF' : 'none'}
                                            />
                                            <Text
                                              style={[
                                                styles.starBtnText,
                                                { color: isSelected ? '#FFFFFF' : textColor },
                                              ]}
                                            >
                                              {starVal}
                                            </Text>
                                          </TouchableOpacity>
                                        );
                                      })}
                                    </View>
                                  )}

                                  {/* 4. TEXT */}
                                  {q.response_type === 'TEXT' && (
                                    <TextInput
                                      style={[
                                        styles.textInput,
                                        {
                                          backgroundColor: isDark ? '#1E293B' : '#FFFFFF',
                                          color: textColor,
                                          borderColor: cardBorder,
                                        },
                                      ]}
                                      placeholder="Type your response here..."
                                      placeholderTextColor="#94A3B8"
                                      value={resp.response_value}
                                      onChangeText={(txt) => handleAnswerChange(cp.oid, q, txt)}
                                    />
                                  )}

                                  {/* 5. MULTIPLE CHOICE */}
                                  {q.response_type === 'MULTIPLE_CHOICE' && q.options && (
                                    <View style={styles.optionsWrap}>
                                      {q.options.map((opt) => {
                                        const isSelected = resp.response_value === opt;
                                        return (
                                          <TouchableOpacity
                                            key={opt}
                                            activeOpacity={0.8}
                                            onPress={() => handleAnswerChange(cp.oid, q, opt)}
                                            style={[
                                              styles.choiceChip,
                                              {
                                                backgroundColor: isSelected
                                                  ? '#3B82F6'
                                                  : isDark
                                                  ? '#1E293B'
                                                  : '#E2E8F0',
                                              },
                                            ]}
                                          >
                                            <Text
                                              style={[
                                                styles.choiceChipText,
                                                { color: isSelected ? '#FFFFFF' : textColor },
                                              ]}
                                            >
                                              {opt}
                                            </Text>
                                          </TouchableOpacity>
                                        );
                                      })}
                                    </View>
                                  )}
                                </View>

                                {/* Written Remarks / Comments for Question */}
                                <View style={styles.commentContainer}>
                                  <Text style={[styles.commentLabel, { color: subTextColor }]}>
                                    {resp.is_failure
                                      ? 'Failure Explanation / Corrective Action (Required):'
                                      : 'Inspection Remarks & Observations (Optional):'}
                                  </Text>
                                  <TextInput
                                    style={[
                                      styles.commentInput,
                                      {
                                        backgroundColor: isDark ? '#1E293B' : '#FFFFFF',
                                        color: textColor,
                                        borderColor: resp.is_failure ? '#EF4444' : cardBorder,
                                      },
                                    ]}
                                    placeholder={resp.is_failure ? "Add mandatory remark on failure..." : "Add observation remark (optional)..."}
                                    placeholderTextColor="#94A3B8"
                                    multiline
                                    numberOfLines={2}
                                    value={resp.comment || ''}
                                    onChangeText={(txt) => handleCommentChange(cp.oid, q.oid, txt)}
                                  />
                                </View>

                                {/* Photo Evidence Section */}
                                <View style={styles.photoSection}>
                                  <View style={styles.photoHeaderRow}>
                                    <View style={styles.photoLabelGroup}>
                                      <Text style={[styles.photoSectionLabel, { color: textColor }]}>
                                        Attached Photos ({resp.photos?.length || 0}/{q.max_photos})
                                      </Text>
                                      {q.min_photos > 0 && (
                                        <Text
                                          style={[
                                            styles.photoMinBadge,
                                            {
                                              color:
                                                (resp.photos?.length || 0) < q.min_photos
                                                  ? '#EF4444'
                                                  : '#22C55E',
                                            },
                                          ]}
                                        >
                                          {(resp.photos?.length || 0) < q.min_photos
                                            ? `• Min ${q.min_photos} required (Need ${q.min_photos - (resp.photos?.length || 0)} more)`
                                            : '• Requirement Met ✓'}
                                        </Text>
                                      )}
                                    </View>
                                    {(resp.photos?.length || 0) < q.max_photos && (
                                      <TouchableOpacity
                                        activeOpacity={0.8}
                                        onPress={() => handleCapturePhoto(cp.oid, q)}
                                        style={styles.addPhotoBtn}
                                      >
                                        <Camera color="#FFFFFF" size={14} />
                                        <Text style={styles.addPhotoBtnText}>Snap Photo</Text>
                                      </TouchableOpacity>
                                    )}
                                  </View>

                                  {/* Photo Thumbnails */}
                                  {resp.photos && resp.photos.length > 0 && (
                                    <ScrollView
                                      horizontal
                                      showsHorizontalScrollIndicator={false}
                                      style={styles.thumbnailRow}
                                    >
                                      {resp.photos.map((p) => (
                                        <View key={p.id} style={styles.thumbWrapper}>
                                          <Image source={{ uri: p.local_uri }} style={styles.thumbImg} />
                                          <TouchableOpacity
                                            activeOpacity={0.8}
                                            onPress={() => handleRemovePhoto(cp.oid, q.oid, p.id)}
                                            style={styles.thumbRemoveBtn}
                                          >
                                            <X color="#FFFFFF" size={12} />
                                          </TouchableOpacity>
                                        </View>
                                      ))}
                                    </ScrollView>
                                  )}
                                </View>
                              </View>
                            );
                          })}

                          {/* Submit Checkpoint Answers Button */}
                          <TouchableOpacity
                            activeOpacity={0.85}
                            disabled={submitting}
                            onPress={() => handlePressSubmitCheckpoint(cp)}
                            style={styles.submitCpBtn}
                          >
                            {submitting ? (
                              <ActivityIndicator size="small" color="#FFFFFF" />
                            ) : (
                              <>
                                <Send color="#FFFFFF" size={16} />
                                <Text style={styles.submitCpBtnText}>Submit Checkpoint Answers</Text>
                              </>
                            )}
                          </TouchableOpacity>
                        </View>
                      )}
                    </View>
                  )}
                </View>
              </View>
            );
          })}
        </View>

        {/* Bottom Finish or Check Out Tour Button */}
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={allCompleted ? handleProceedToSummary : handleCheckoutTourPrompt}
          style={[
            styles.finishTourBtn,
            { backgroundColor: allCompleted ? '#22C55E' : '#DC2626' },
          ]}
        >
          {allCompleted ? (
            <>
              <CheckCircle2 color="#FFFFFF" size={20} />
              <Text style={styles.finishTourBtnText}>
                Finalize & View Tour Report ({completedCount}/{totalCount})
              </Text>
            </>
          ) : (
            <>
              <LogOut color="#FFFFFF" size={20} />
              <Text style={styles.finishTourBtnText}>
                Check Out Patrolling ({completedCount}/{totalCount} Covered)
              </Text>
            </>
          )}
        </TouchableOpacity>

        <View style={{ height: 40 }} />
      </ScrollView>

      {/* QR Scanner Modal */}
      <Modal visible={qrModalVisible} animationType="slide" transparent={false}>
        <View
          style={[
            styles.scannerSafeArea,
            {
              paddingTop: (Platform.OS === 'ios' ? Math.max(insets.top || 0, 54) : Math.max(insets.top || 0, 36)) + 16,
            },
          ]}
        >
          <StatusBar barStyle="light-content" />
          <View style={styles.scannerHeader}>
            <TouchableOpacity
              onPress={() => setQrModalVisible(false)}
              style={styles.scannerCloseBtn}
              hitSlop={{ top: 16, bottom: 16, left: 16, right: 16 }}
              activeOpacity={0.7}
            >
              <X color="#FFFFFF" size={22} />
            </TouchableOpacity>
            <Text style={styles.scannerTitle}>Scan Checkpoint QR</Text>
            <TouchableOpacity
              onPress={() => setTorchOn(!torchOn)}
              style={styles.scannerTorchBtn}
              hitSlop={{ top: 16, bottom: 16, left: 16, right: 16 }}
              activeOpacity={0.7}
            >
              {torchOn ? <FlashlightOff color="#FFFFFF" size={20} /> : <Flashlight color="#FFFFFF" size={20} />}
            </TouchableOpacity>
          </View>

          <View style={styles.scannerBody}>
            <CameraView
              style={StyleSheet.absoluteFill}
              enableTorch={torchOn}
              barcodeScannerSettings={{
                barcodeTypes: ['qr', 'code128', 'ean13'],
              }}
              onBarcodeScanned={({ data }) => handleBarcodeScanned(data)}
            />
            {/* Visual Frame */}
            <View style={styles.scannerFrame} />
            <Text style={styles.scannerHelpText}>
              Align the checkpoint QR code within the frame to verify
            </Text>
          </View>
        </View>
      </Modal>

      {/* Custom Alert Modal for Confirmations & Outcomes */}
      <CustomAlertModal
        visible={alertModal.visible}
        title={alertModal.title}
        message={alertModal.message}
        type={alertModal.type}
        confirmText={alertModal.confirmText}
        cancelText={alertModal.cancelText}
        confirmVariant={alertModal.confirmVariant}
        buttonLayout={alertModal.buttonLayout}
        onConfirm={alertModal.onConfirm}
        onClose={() => {
          if (alertModal.onClose) {
            alertModal.onClose();
          } else {
            setAlertModal((prev) => ({ ...prev, visible: false }));
          }
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  loadingText: {
    fontSize: 14,
    fontWeight: '500',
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
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  headerSubtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  headerFinishBtn: {
    backgroundColor: '#22C55E',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 8,
  },
  headerFinishText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
  },
  scrollContent: {
    padding: 16,
    gap: 14,
  },
  progressCard: {
    padding: 16,
    borderRadius: 14,
    borderWidth: 1,
  },
  progressHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  progressHeading: {
    fontSize: 15,
    fontWeight: '700',
  },
  progressRatio: {
    fontSize: 13,
    fontWeight: '700',
  },
  progressBarTrack: {
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    borderRadius: 4,
  },
  timelineContainer: {
    gap: 0,
  },
  timelineRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  timelineLeftCol: {
    width: 36,
    alignItems: 'center',
  },
  markerCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    zIndex: 2,
  },
  markerOrderText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  timelineLine: {
    width: 2,
    flex: 1,
    minHeight: 40,
    marginVertical: 4,
  },
  checkpointCard: {
    flex: 1,
    marginLeft: 10,
    marginBottom: 14,
    borderRadius: 14,
    padding: 14,
  },
  cpCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  cpNameText: {
    fontSize: 15,
    fontWeight: '700',
  },
  cpCoordText: {
    fontSize: 11,
    marginTop: 3,
  },
  statePillCompleted: {
    backgroundColor: 'rgba(34, 197, 94, 0.15)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  statePillCompletedText: {
    color: '#22C55E',
    fontSize: 10,
    fontWeight: '800',
  },
  statePillActive: {
    backgroundColor: 'rgba(59, 130, 246, 0.15)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  statePillActiveText: {
    color: '#3B82F6',
    fontSize: 10,
    fontWeight: '800',
  },
  statePillLocked: {
    backgroundColor: 'rgba(148, 163, 184, 0.15)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  statePillLockedText: {
    color: '#94A3B8',
    fontSize: 10,
    fontWeight: '800',
  },
  completedInfoBox: {
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.06)',
  },
  verifiedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  verifiedText: {
    color: '#22C55E',
    fontSize: 12,
    fontWeight: '700',
  },
  verifiedTimeText: {
    fontSize: 11,
    marginTop: 2,
    marginLeft: 21,
  },
  lockedInfoBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
  },
  lockedInfoText: {
    fontSize: 11,
    fontStyle: 'italic',
  },
  activeCardBody: {
    marginTop: 12,
  },
  verificationBox: {
    padding: 14,
    borderRadius: 12,
    alignItems: 'center',
    gap: 6,
  },
  verifyBoxTitle: {
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
  },
  verifyBoxSubtitle: {
    fontSize: 12,
    textAlign: 'center',
    marginBottom: 8,
  },
  verifyActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#3B82F6',
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: 10,
    gap: 8,
    width: '100%',
  },
  verifyActionBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  verifiedSuccessBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(34, 197, 94, 0.12)',
    padding: 10,
    borderRadius: 8,
    marginBottom: 10,
  },
  verifiedSuccessText: {
    color: '#22C55E',
    fontSize: 12,
    fontWeight: '700',
  },
  checklistContainer: {
    marginTop: 8,
    gap: 12,
  },
  checklistHeading: {
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 2,
  },
  questionCard: {
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    gap: 8,
  },
  qHeaderRow: {
    flexDirection: 'row',
  },
  qText: {
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 18,
    flex: 1,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  mandBadge: {
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  mandBadgeText: {
    color: '#EF4444',
    fontSize: 9,
    fontWeight: '800',
  },
  critBadge: {
    backgroundColor: 'rgba(245, 158, 11, 0.15)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  critBadgeText: {
    color: '#F59E0B',
    fontSize: 9,
    fontWeight: '800',
  },
  failBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(239, 68, 68, 0.2)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  failBadgeText: {
    color: '#EF4444',
    fontSize: 9,
    fontWeight: '800',
  },
  responseControlBox: {
    marginTop: 4,
  },
  toggleRow: {
    flexDirection: 'row',
    gap: 10,
  },
  toggleBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toggleBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  ratingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 6,
  },
  starBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  starBtnText: {
    fontSize: 11,
    fontWeight: '700',
  },
  textInput: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 10,
    fontSize: 13,
  },
  optionsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  choiceChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  choiceChipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  commentContainer: {
    marginTop: 4,
    gap: 4,
  },
  commentLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
  commentInput: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 8,
    fontSize: 12,
  },
  photoSection: {
    marginTop: 4,
    gap: 6,
  },
  photoHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 6,
  },
  photoLabelGroup: {
    flex: 1,
    minWidth: 160,
    paddingRight: 6,
  },
  photoSectionLabel: {
    fontSize: 12,
    fontWeight: '700',
  },
  photoMinBadge: {
    fontSize: 11,
    fontWeight: '600',
    marginTop: 2,
  },
  addPhotoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: '#3B82F6',
    flexShrink: 0,
  },
  addPhotoBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  thumbnailRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  thumbWrapper: {
    position: 'relative',
    marginRight: 8,
  },
  thumbImg: {
    width: 60,
    height: 60,
    borderRadius: 8,
  },
  thumbRemoveBtn: {
    position: 'absolute',
    top: -5,
    right: -5,
    backgroundColor: '#EF4444',
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitCpBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#22C55E',
    paddingVertical: 12,
    borderRadius: 10,
    marginTop: 6,
    gap: 8,
  },
  submitCpBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  finishTourBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#3B82F6',
    paddingVertical: 14,
    borderRadius: 12,
    gap: 8,
    marginTop: 10,
  },
  finishTourBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  scannerSafeArea: {
    flex: 1,
    backgroundColor: '#000000',
  },
  scannerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'android' ? 12 : 8,
    paddingBottom: 14,
    zIndex: 10,
  },
  scannerCloseBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scannerTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
    flex: 1,
    marginHorizontal: 8,
  },
  scannerTorchBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scannerBody: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scannerFrame: {
    width: 250,
    height: 250,
    borderWidth: 2,
    borderColor: '#3B82F6',
    borderRadius: 16,
    backgroundColor: 'rgba(59, 130, 246, 0.05)',
  },
  scannerHelpText: {
    color: '#FFFFFF',
    fontSize: 13,
    marginTop: 20,
    textAlign: 'center',
    paddingHorizontal: 30,
  },
});
