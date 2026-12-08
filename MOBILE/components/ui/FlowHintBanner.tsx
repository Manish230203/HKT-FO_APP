import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ViewStyle } from 'react-native';
import { Info, ChevronRight } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';

interface FlowHintBannerProps {
  title?: string;
  message: string;
  tone?: 'info' | 'success' | 'warning';
  onPress?: () => void;
  style?: ViewStyle;
}

export function FlowHintBanner({
  title,
  message,
  tone = 'info',
  onPress,
  style,
}: FlowHintBannerProps) {
  const { colors, isDark } = useTheme();

  const palette =
    tone === 'success'
      ? {
          bg: isDark ? 'rgba(16, 185, 129, 0.12)' : '#ECFDF5',
          border: isDark ? 'rgba(16, 185, 129, 0.35)' : '#A7F3D0',
          accent: '#10B981',
        }
      : tone === 'warning'
      ? {
          bg: isDark ? 'rgba(245, 158, 11, 0.12)' : '#FFFBEB',
          border: isDark ? 'rgba(245, 158, 11, 0.35)' : '#FDE68A',
          accent: '#F59E0B',
        }
      : {
          bg: isDark ? 'rgba(59, 130, 246, 0.12)' : '#EFF6FF',
          border: isDark ? 'rgba(59, 130, 246, 0.32)' : '#BFDBFE',
          accent: '#3B82F6',
        };

  const Container: any = onPress ? TouchableOpacity : View;

  return (
    <Container
      activeOpacity={onPress ? 0.85 : 1}
      onPress={onPress}
      style={[
        styles.banner,
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
        },
        style,
      ]}
    >
      <View style={[styles.iconWrap, { backgroundColor: `${palette.accent}20` }]}>
        <Info color={palette.accent} size={15} />
      </View>
      <View style={styles.textWrap}>
        {title ? (
          <Text style={[styles.title, { color: palette.accent }]}>{title}</Text>
        ) : null}
        <Text style={[styles.message, { color: isDark ? '#E2E8F0' : colors.textSecondary }]}>
          {message}
        </Text>
      </View>
      {onPress ? <ChevronRight color={palette.accent} size={16} /> : null}
    </Container>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
  },
  iconWrap: {
    width: 26,
    height: 26,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textWrap: {
    flex: 1,
  },
  title: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.3,
    textTransform: 'uppercase',
    marginBottom: 2,
  },
  message: {
    fontSize: 12.5,
    lineHeight: 17.5,
    fontWeight: '500',
  },
});
