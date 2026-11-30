import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { Alert } from 'react-native';
import { useAuth } from './AuthContext';
import { Config } from '../constants/Config';
import { getPunchRecords, savePunchRecord, updatePunchRecordsList, getActiveCheckIns, clearAllActiveCheckIns, reconcilePunchRecordsWithServer } from '../services/db';
import { gpsTracker } from '../services/gpsService';
import { violationService } from '../services/violationService';
import { getActiveSiteVisitSession } from '../services/siteService';

export interface AttendanceRecord {
  date: string;
  check_in: string | null;
  check_out: string | null;
  status: string;
  site_name?: string;
  duty_type?: string;
  is_shift_active?: boolean;
}

export interface AttendanceStats {
  totalDays: string;
  presentDays: string;
  absentDays: string;
}

export interface ProfileData {
  name: string;
  emp_code: string;
  email: string;
  mobile: string;
  date_of_joining: string;
  active: number;
  designation: string;
  site_id: number;
  site_name: string;
  client_name: string;
  branch_name: string;
  profile_photo: string | null;
  weekly_off: string;
}

interface AttendanceContextType {
  todayRecord: AttendanceRecord | null;
  attendanceLogs: AttendanceRecord[];
  monthlyStats: AttendanceStats | null;
  profileData: ProfileData | null;
  isLoading: boolean;
  refreshStatus: (force?: boolean, fetchAll?: boolean) => Promise<void>;
  markAttendance: (latitude: number | null, longitude: number | null, siteOid?: number, timestamp?: string) => Promise<{ success: boolean; message: string }>;
  validateSelfie: (uri: string) => Promise<{ success: boolean; message: string }>;
  unifiedPunch: (uri: string, latitude: number, longitude: number) => Promise<{ success: boolean; message: string }>;
}

const AttendanceContext = createContext<AttendanceContextType | undefined>(undefined);

export function AttendanceProvider({ children }: { children: React.ReactNode }) {
  const { user, syncRemoteProfilePhoto } = useAuth();
  const [todayRecord, setTodayRecord] = useState<AttendanceRecord | null>(null);
  const [attendanceLogs, setAttendanceLogs] = useState<AttendanceRecord[]>([]);
  const [monthlyStats, setMonthlyStats] = useState<AttendanceStats | null>(null);
  const [profileData, setProfileData] = useState<ProfileData | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const lastRefreshRef = useRef<number>(0);
  const inFlightRefreshRef = useRef<Promise<void> | null>(null);

  const getEmpOid = () => {
    if (!user) return null;
    return user.id || (user as any).oid || user.employee_id || (user as any).username;
  };

  const refreshStatus = async (force: boolean = false, fetchAll: boolean = false) => {
    const empOid = getEmpOid();
    if (!empOid) return;

    const now = Date.now();
    // Cache fresh status for 15 seconds to avoid spamming network when switching between tabs
    if (!force && now - lastRefreshRef.current < 15000) {
      return;
    }
    if (inFlightRefreshRef.current) {
      return inFlightRefreshRef.current;
    }

    const refreshPromise = (async () => {
      setIsLoading(true);

      const safeFetch = async (endpoint: string) => {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 7000);

      try {
        const response = await fetch(`${Config.BASE_URL}${endpoint}?empOid=${empOid}`, {
          headers: { 'ngrok-skip-browser-warning': 'true' },
          signal: controller.signal,
        });
        clearTimeout(timeoutId);

        const contentType = response.headers.get('content-type');
        if (!response.ok) {
          console.warn(`Fetch error for ${endpoint}: HTTP ${response.status}`);
          return null;
        }

        if (contentType && contentType.includes('application/json')) {
          return await response.json();
        } else {
          return null;
        }
      } catch (e) {
        clearTimeout(timeoutId);
        return null;
      }
    };

    try {
      const shouldFetchAll = fetchAll || !todayRecord || !profileData;
      const promises: Promise<any>[] = [safeFetch('/_AIP_getTodayStatus')];
      if (shouldFetchAll) {
        promises.push(
          safeFetch('/_AIP_getAttendanceLogs'),
          safeFetch('/_AIP_getMonthlyStats'),
          safeFetch('/_AIP_getProfile')
        );
      }

      const results = await Promise.all(promises);
      const todayData = results[0];
      const logsData = shouldFetchAll ? results[1] : null;
      const statsData = shouldFetchAll ? results[2] : null;
      const profileRes = shouldFetchAll ? results[3] : null;

      if (todayData?.success) {
        const isServerActive = !!(todayData.record && todayData.record.check_in && !todayData.record.check_out);
        setTodayRecord(todayData.record || ({ no_active_session: true } as any));
        if (isServerActive) {
          const pId = todayData.record.oid || todayData.record.id || todayData.record.punch_in_id;
          if (pId) violationService.setPunchInId(pId).catch(() => {});
        }
        const todayStr = new Date().toISOString().split('T')[0];
        await reconcilePunchRecordsWithServer(isServerActive, todayStr);
      }

      if (logsData?.success) {
        setAttendanceLogs(logsData.logs || []);
        // Also map to local SQLite format so local fallback is populated
        try {
          const empIdStr = String(empOid);
          const todayDateStr = new Date().toISOString().split('T')[0];
          const isTodayServerActive = !!(todayData?.success && todayData.record && todayData.record.check_in && !todayData.record.check_out);
          const mappedForLocal = (logsData.logs || []).map((l: any, index: number) => {
            let titleDate = l.date || 'Today';
            if (l.date) {
              try {
                const dt = new Date(l.date);
                titleDate = `${dt.toLocaleDateString('en-US', { weekday: 'long' })}, ${dt.getDate()} ${dt.toLocaleDateString('en-US', { month: 'short' })}`;
              } catch (e) {
                titleDate = l.date;
              }
            }
            // Only today's log when server is confirmed active can have PUNCHED-IN
            const isThisLogActive = isTodayServerActive && l.date === todayDateStr && l.check_in && !l.check_out;
            return {
              id: `remote_${index}_${l.date}`,
              employee_id: empIdStr,
              employeeId: user?.employee_id || empIdStr,
              timestamp: l.check_in ? new Date(l.check_in).getTime() : Date.now(),
              date: l.date,
              dayTitle: titleDate,
              punchInTime: l.check_in ? new Date(l.check_in).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '--:--',
              punchOutTime: l.check_out ? new Date(l.check_out).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : (isThisLogActive ? '--:--' : 'Completed'),
              check_in_lat: l.check_in_lat,
              check_in_long: l.check_in_long,
              check_out_lat: l.check_out_lat,
              check_out_long: l.check_out_long,
              siteName: l.site_name || null,
              clientName: 'Client',
              status: isThisLogActive ? 'PUNCHED-IN' : (l.check_out ? 'PRESENT' : 'COMPLETED'),
              officerName: user?.name || 'Officer',
            };
          });
          await updatePunchRecordsList(mappedForLocal);
        } catch (e) {
          console.warn('Sync to local db error:', e);
        }
      }


      if (statsData?.success) {
        setMonthlyStats(statsData.stats);
      }

      if (profileRes?.success) {
        setProfileData(profileRes.profile);
        if (profileRes.profile?.profile_photo) {
          const rawPhoto = String(profileRes.profile.profile_photo).trim();
          if (rawPhoto.length > 0 && rawPhoto !== 'null' && rawPhoto !== 'undefined') {
            const fullUrl = rawPhoto.startsWith('http')
              ? rawPhoto
              : `${Config.BASE_URL}${rawPhoto.startsWith('/') ? '' : '/'}${rawPhoto}`;
            syncRemoteProfilePhoto?.(fullUrl)?.catch(() => {});
          }
        }
      }

      lastRefreshRef.current = Date.now();
    } catch (error) {
      console.error('Refresh status unexpected error:', error);
    } finally {
      setIsLoading(false);
      inFlightRefreshRef.current = null;
    }
  })();

  inFlightRefreshRef.current = refreshPromise;
  return refreshPromise;
};

  useEffect(() => {
    // Immediately clear previous user's in-memory attendance state when switching accounts
    setTodayRecord(null);
    setAttendanceLogs([]);
    setMonthlyStats(null);
    setProfileData(null);
    lastRefreshRef.current = 0;

    const empOid = getEmpOid();
    if (empOid) {
      refreshStatus(true);
      gpsTracker?.startTracking(Number(empOid))?.catch(() => {});
      gpsTracker?.checkAndResumeTracking()?.catch(() => {});
    } else {
      gpsTracker?.stopTracking()?.catch(() => {});
    }
  }, [user]);

  const markAttendance = async (latitude: number | null, longitude: number | null, siteOid?: number, timestamp?: string) => {
    const empOid = getEmpOid();
    if (!empOid) return { success: false, message: 'User not authenticated' };

    // Enforce compulsory site check-out before duty punch-out if officer has an active site visit session
    const isCurrentlyPunchedIn = todayRecord && todayRecord.check_in && !todayRecord.check_out;
    if (isCurrentlyPunchedIn) {
      try {
        let activeSiteSession = await getActiveSiteVisitSession(empOid);
        if (!activeSiteSession) {
          const localCheckIns = await getActiveCheckIns();
          // Filter out check-ins where report is already submitted or marked checked out
          const activeKeys = Object.keys(localCheckIns).filter((k) => {
            const item = localCheckIns[k];
            return item && !item.reportSubmitted && !item.checkOutTime;
          });
          if (activeKeys.length > 0) {
            const firstActive = localCheckIns[activeKeys[0]];
            activeSiteSession = {
              id: 1,
              employee_id: Number(empOid) || 7558,
              site_id: Number(firstActive.siteId) || 1,
              site_name: firstActive.siteName || 'Site Visit',
              start_time: firstActive.checkInTime || 'Active',
              status: 'IN_PROGRESS',
              duration_minutes: 0,
            };
          } else {
            // Clean up any stale completed check-ins in storage
            await clearAllActiveCheckIns();
          }
        }

        if (activeSiteSession && activeSiteSession.status === 'IN_PROGRESS') {
          return {
            success: false,
            message: `Site Check-Out Required: You are currently checked into "${activeSiteSession.site_name || 'Site Visit'}". Please complete and check out from your active site visit before deactivating.`,
          };
        }
      } catch (e) {
        console.warn('Error checking active site session before punch-out:', e);
      }
    }

    try {
      const response = await fetch(`${Config.BASE_URL}/_AIP_markAttendance`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'ngrok-skip-browser-warning': 'true',
        },
        body: JSON.stringify({
          empOid,
          latitude,
          longitude,
          siteOid,
          timestamp: timestamp || new Date().toISOString(),
        }),
      });

      const contentType = response.headers.get('content-type');
      if (!response.ok) {
        let errorMsg = `Server Error (${response.status})`;
        if (contentType && contentType.includes('application/json')) {
          const errData = await response.json();
          errorMsg = errData.message || errorMsg;
        } else {
          const text = await response.text();
          if (text && text.trim().startsWith('<')) {
            errorMsg = `Server connection issue (HTTP ${response.status}). Please try again in a moment.`;
          } else {
            errorMsg = text.slice(0, 100) || errorMsg;
          }
        }
        return { success: false, message: errorMsg };
      }

      if (contentType && contentType.includes('application/json')) {
        const result = await response.json();
        if (result.success) {
          await refreshStatus();

          // Non-blocking GPS tracking start/stop based on punch action
          if (result.action === 'PUNCH_OUT' || result.type === 'PUNCH_OUT' || result.status === 'PUNCH_OUT') {
            gpsTracker?.stopTracking()?.catch(() => {});
            const pId = (result as any)?.oid || (result as any)?.id || (result as any)?.punch_in_id || (todayRecord as any)?.oid || (todayRecord as any)?.id || null;
            violationService.handlePunchOut(Number(empOid), pId, new Date().toISOString()).catch(() => {});
          } else {
            const pId = (result as any)?.oid || (result as any)?.id || (result as any)?.punch_in_id || null;
            if (pId) violationService.setPunchInId(pId).catch(() => {});
            gpsTracker?.startTracking(Number(empOid))?.catch((err) => {
              console.warn('GPS start tracking warning:', err);
            });
          }
        }
        return result;
      } else {
        return { success: false, message: 'Invalid response from server' };
      }
    } catch (error) {
      console.error('Mark attendance error:', error);
      return { success: false, message: error instanceof Error ? error.message : 'Connection Error' };
    }
  };

  const validateSelfie = async (uri: string) => {
    const empOid = getEmpOid();
    if (!empOid) return { success: false, message: 'User not authenticated' };

    try {
      const formData = new FormData();
      formData.append('empOid', empOid.toString());

      const filename = uri.split('/').pop() || 'selfie.jpg';
      const match = /\.(\w+)$/.exec(filename);
      const type = match ? `image/${match[1]}` : `image/jpeg`;

      formData.append('file', {
        uri: uri,
        name: filename,
        type: type,
      } as any);

      const url = `${Config.BASE_URL}/selfieValidation${Config.BASE_URL.includes('?') ? '&' : '?'}ngrok-skip-browser-warning=true`;
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'ngrok-skip-browser-warning': 'true',
          'User-Agent': 'FO-Mobile-App',
        },
        body: formData,
      });

      const contentType = response.headers.get('content-type');
      if (!response.ok) {
        let errorMsg = `Server Error (${response.status})`;
        if (contentType && contentType.includes('application/json')) {
          const errData = await response.json();
          errorMsg = errData.message || errorMsg;
        } else {
          const text = await response.text();
          errorMsg = text.trim().startsWith('<') ? 'Network tunnel error. Please try face verification again.' : (text.slice(0, 100) || errorMsg);
        }
        return { success: false, message: errorMsg };
      }

      if (contentType && contentType.includes('application/json')) {
        const result = await response.json();
        return result;
      } else {
        const text = await response.text();
        console.warn('validateSelfie non-JSON response:', text.slice(0, 100));
        const cleanMsg = text.trim().startsWith('<') 
          ? 'Network tunnel warning. Please retry face verification.' 
          : (text.slice(0, 100) || 'Server returned invalid response format');
        return { success: false, message: cleanMsg };
      }
    } catch (error) {
      console.error('Selfie validation error:', error);
      return { success: false, message: error instanceof Error ? error.message : 'Validation Failed' };
    }
  };

  const unifiedPunch = async (uri: string, latitude: number, longitude: number) => {
    const empOid = getEmpOid();
    if (!empOid) return { success: false, message: 'User not authenticated' };

    try {
      const formData = new FormData();
      formData.append('empOid', empOid.toString());
      formData.append('latitude', latitude.toString());
      formData.append('longitude', longitude.toString());

      const filename = uri.split('/').pop() || 'selfie.jpg';
      const match = /\.(\w+)$/.exec(filename);
      const type = match ? `image/${match[1]}` : `image/jpeg`;

      formData.append('file', {
        uri: uri,
        name: filename,
        type: type,
      } as any);

      const url = `${Config.BASE_URL}/_AIP_unifiedPunch${Config.BASE_URL.includes('?') ? '&' : '?'}ngrok-skip-browser-warning=true`;
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'ngrok-skip-browser-warning': 'true',
          'User-Agent': 'FO-Mobile-App',
        },
        body: formData,
      });

      const contentType = response.headers.get('content-type');
      if (!response.ok) {
        let errorMsg = `Server Error (${response.status})`;
        if (contentType && contentType.includes('application/json')) {
          const errData = await response.json();
          errorMsg = errData.message || errorMsg;
        } else {
          const text = await response.text();
          errorMsg = text.trim().startsWith('<') ? 'Network tunnel error. Please try again.' : (text.slice(0, 100) || errorMsg);
        }
        return { success: false, message: errorMsg };
      }

      if (contentType && contentType.includes('application/json')) {
        const result = await response.json();
        if (result.success) {
          await refreshStatus();

          // Non-blocking GPS tracking start/stop based on punch action
          if (result.action === 'PUNCH_OUT' || result.type === 'PUNCH_OUT' || result.status === 'PUNCH_OUT') {
            gpsTracker?.stopTracking()?.catch(() => {});
            const pId = (result as any)?.oid || (result as any)?.id || (result as any)?.punch_in_id || (todayRecord as any)?.oid || (todayRecord as any)?.id || null;
            violationService.handlePunchOut(Number(empOid), pId, new Date().toISOString()).catch(() => {});
          } else {
            const pId = (result as any)?.oid || (result as any)?.id || (result as any)?.punch_in_id || null;
            if (pId) violationService.setPunchInId(pId).catch(() => {});
            gpsTracker?.startTracking(Number(empOid))?.catch((err) => {
              console.warn('GPS start tracking warning:', err);
            });
          }
        }
        return result;
      } else {
        const text = await response.text();
        console.warn('unifiedPunch non-JSON response:', text.slice(0, 100));
        const cleanMsg = text.trim().startsWith('<') 
          ? 'Network tunnel warning. Please retry.' 
          : (text.slice(0, 100) || 'Server returned invalid response format');
        return { success: false, message: cleanMsg };
      }
    } catch (error) {
      console.error('Unified punch error:', error);
      return { success: false, message: error instanceof Error ? error.message : 'Connection Error' };
    }
  };

  return (
    <AttendanceContext.Provider
      value={{
        todayRecord,
        attendanceLogs,
        monthlyStats,
        profileData,
        isLoading,
        refreshStatus,
        markAttendance,
        validateSelfie,
        unifiedPunch,
      }}
    >
      {children}
    </AttendanceContext.Provider>
  );
}

export function useAttendance() {
  const context = useContext(AttendanceContext);
  if (context === undefined) {
    throw new Error('useAttendance must be used within an AttendanceProvider');
  }
  return context;
}
