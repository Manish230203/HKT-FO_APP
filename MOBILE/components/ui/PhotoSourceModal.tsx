import React from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Camera, Image as ImageIcon, X } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';

export interface PhotoSourceModalProps {
  visible: boolean;
  title: string;
  subtitle?: string;
  onSelectCamera: (allowCrop: boolean) => void;
  onSelectGallery: (allowCrop: boolean) => void;
  onClose: () => void;
}

export const PhotoSourceModal: React.FC<PhotoSourceModalProps> = ({
  visible,
  title,
  subtitle,
  onSelectCamera,
  onSelectGallery,
  onClose,
}) => {
  const { colors, isDark } = useTheme();
  const { t } = useLanguage();

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View
        style={[
          styles.overlay,
          { backgroundColor: isDark ? 'rgba(0, 0, 0, 0.78)' : 'rgba(15, 23, 42, 0.55)' },
        ]}
      >
        <View
          style={[
            styles.card,
            {
              backgroundColor: isDark ? '#0F1A36' : '#FFFFFF',
              borderColor: isDark ? 'rgba(59, 130, 246, 0.35)' : '#E2E8F0',
            },
          ]}
        >
          <View style={styles.headerRow}>
            <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <X color={colors.textSecondary} size={20} />
            </TouchableOpacity>
          </View>

          {subtitle ? (
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>{subtitle}</Text>
          ) : null}

          {/* Action Buttons */}
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => {
              onClose();
              onSelectCamera(true);
            }}
            style={styles.primaryBtn}
          >
            <Camera color="#FFFFFF" size={18} />
            <Text style={styles.primaryBtnText}>{t('camera_option')}</Text>
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => {
              onClose();
              onSelectGallery(true);
            }}
            style={[
              styles.secondaryBtn,
              {
                backgroundColor: isDark ? 'rgba(59, 130, 246, 0.15)' : '#EFF6FF',
                borderColor: isDark ? 'rgba(59, 130, 246, 0.35)' : '#BFDBFE',
              },
            ]}
          >
            <ImageIcon color={isDark ? '#60A5FA' : '#2563EB'} size={18} />
            <Text style={[styles.secondaryBtnText, { color: isDark ? '#60A5FA' : '#2563EB' }]}>
              {t('gallery_option')}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.8}
            onPress={onClose}
            style={[
              styles.cancelBtn,
              {
                backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : '#F1F5F9',
              },
            ]}
          >
            <Text style={[styles.cancelBtnText, { color: colors.textSecondary }]}>
              {t('cancel')}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 20,
    borderWidth: 1,
    padding: 20,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
  },
  subtitle: {
    fontSize: 13,
    marginBottom: 14,
    lineHeight: 18,
  },
  cropToggleBox: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 14,
  },
  cropToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cropLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    paddingRight: 8,
  },
  cropLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  cropHint: {
    fontSize: 11,
    marginTop: 6,
    fontWeight: '600',
  },
  primaryBtn: {
    backgroundColor: '#2563EB',
    borderRadius: 12,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 10,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryBtn: {
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 10,
  },
  secondaryBtnText: {
    fontSize: 15,
    fontWeight: '700',
  },
  cancelBtn: {
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    fontSize: 14,
    fontWeight: '600',
  },
});
