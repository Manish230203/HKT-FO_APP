import React, { useState, useEffect, memo } from 'react';
import { Text, TextStyle, StyleProp } from 'react-native';

interface ActiveSessionTimerProps {
  isActive: boolean;
  startTime: Date | number | string | null;
  style?: StyleProp<TextStyle>;
  fallbackText?: string;
}

/**
 * Isolated Active Session Timer component.
 * Encapsulates the 1-second interval to avoid re-rendering entire parent screens (e.g. Dashboard, Attendance).
 */
export const ActiveSessionTimer = memo(function ActiveSessionTimer({
  isActive,
  startTime,
  style,
  fallbackText = '00:00:00',
}: ActiveSessionTimerProps) {
  const [timeStr, setTimeStr] = useState<string>(fallbackText);

  useEffect(() => {
    if (!isActive || !startTime) {
      setTimeStr(fallbackText);
      return;
    }

    let startMs: number;
    if (startTime instanceof Date) {
      startMs = startTime.getTime();
    } else if (typeof startTime === 'number') {
      startMs = startTime;
    } else {
      let parsed = new Date(startTime).getTime();
      if (isNaN(parsed) && typeof startTime === 'string') {
        parsed = new Date(startTime.replace(' ', 'T')).getTime();
      }
      startMs = !isNaN(parsed) ? parsed : Date.now();
    }

    const updateTimer = () => {
      // Math.max(0, ...) prevents clock drift between device and server from causing negative countdowns
      const diff = Math.max(0, Math.floor((Date.now() - startMs) / 1000));
      const hrs = String(Math.floor(diff / 3600)).padStart(2, '0');
      const mins = String(Math.floor((diff % 3600) / 60)).padStart(2, '0');
      const secs = String(diff % 60).padStart(2, '0');
      setTimeStr(`${hrs}:${mins}:${secs}`);
    };

    updateTimer();
    const timer = setInterval(updateTimer, 1000);

    return () => clearInterval(timer);
  }, [isActive, startTime, fallbackText]);

  return <Text style={style}>{timeStr}</Text>;
});

export default ActiveSessionTimer;
