import React from 'react';
import { Modal, View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { THEME } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { Button } from './Button';

export interface AlertButtonConfig {
  text?: string;
  onPress?: (() => void) | Function;
  style?: 'default' | 'cancel' | 'destructive';
}

export interface CustomAlertModalProps {
  visible: boolean;
  title: string;
  message?: string;
  type?: 'success' | 'error' | 'info';
  onClose?: () => void;
  onConfirm?: () => void;
  confirmText?: string;
  cancelText?: string;
  buttonLayout?: 'row' | 'column';
  confirmVariant?: 'primary' | 'danger' | 'secondary' | 'ghost';
  buttons?: AlertButtonConfig[];
}

export const CustomAlertModal: React.FC<CustomAlertModalProps> = ({
  visible,
  title,
  message,
  type = 'info',
  onClose,
  onConfirm,
  confirmText,
  cancelText,
  buttonLayout = 'column',
  confirmVariant,
  buttons,
}) => {
  const { colors, isDark } = useTheme();
  const { t } = useLanguage();
  const resolvedConfirmText = confirmText || t('ok');
  const resolvedCancelText = cancelText || t('cancel');

  const handleDismiss = () => {
    if (onClose) onClose();
  };

  const renderButtons = () => {
    // If an explicit buttons array is provided (like Alert.alert)
    if (buttons && buttons.length > 0) {
      if (buttons.length === 1) {
        const btn = buttons[0];
        const isDestructive = btn.style === 'destructive';
        return (
          <Button
            title={btn.text || t('ok')}
            variant={isDestructive ? 'danger' : 'primary'}
            onPress={() => {
              handleDismiss();
              btn.onPress?.();
            }}
            style={{ width: '100%', borderRadius: 14, paddingVertical: 13 }}
          />
        );
      }

      // If 2 buttons and column layout (standard screenshot layout)
      if (buttons.length === 2 && buttonLayout !== 'row') {
        const cancelBtn = buttons.find((b) => b.style === 'cancel');
        const actionBtn = buttons.find((b) => b.style !== 'cancel') || buttons[0];
        const otherBtn = cancelBtn || (buttons[1] !== actionBtn ? buttons[1] : buttons[0]);

        const actionVariant =
          actionBtn.style === 'destructive'
            ? 'danger'
            : confirmVariant || (type === 'error' ? 'danger' : 'primary');

        return (
          <View style={styles.buttonCol}>
            <Button
              title={actionBtn.text || confirmText || t('confirm')}
              variant={actionVariant}
              onPress={() => {
                handleDismiss();
                actionBtn.onPress?.();
              }}
              style={{ width: '100%', borderRadius: 14, paddingVertical: 13 }}
            />
            <TouchableOpacity
              onPress={() => {
                handleDismiss();
                otherBtn.onPress?.();
              }}
              activeOpacity={0.8}
              style={[
                styles.cancelPillBtn,
                {
                  backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#F1F5F9',
                  borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : '#CBD5E1',
                },
              ]}
            >
              <Text style={[styles.cancelPillBtnText, { color: isDark ? '#E2E8F0' : '#475569' }]}>
                {otherBtn.text || resolvedCancelText}
              </Text>
            </TouchableOpacity>
          </View>
        );
      }

      // Multiple buttons or row layout
      return (
        <View style={buttonLayout === 'column' ? styles.buttonCol : styles.buttonRow}>
          {buttons.map((b, idx) => {
            const isCancel = b.style === 'cancel';
            if (isCancel && buttonLayout === 'column') {
              return (
                <TouchableOpacity
                  key={idx}
                  onPress={() => {
                    handleDismiss();
                    b.onPress?.();
                  }}
                  activeOpacity={0.8}
                  style={[
                    styles.cancelPillBtn,
                    {
                      backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#F1F5F9',
                      borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : '#CBD5E1',
                    },
                  ]}
                >
                  <Text style={[styles.cancelPillBtnText, { color: isDark ? '#E2E8F0' : '#475569' }]}>
                    {b.text || resolvedCancelText}
                  </Text>
                </TouchableOpacity>
              );
            }

            return (
              <Button
                key={idx}
                title={b.text || t('ok')}
                variant={b.style === 'destructive' ? 'danger' : isCancel ? 'ghost' : 'primary'}
                onPress={() => {
                  handleDismiss();
                  b.onPress?.();
                }}
                style={buttonLayout === 'row' ? styles.flexBtn : { width: '100%', borderRadius: 14, paddingVertical: 13 }}
              />
            );
          })}
        </View>
      );
    }

    // Default legacy support for onConfirm / onClose props
    const resolvedConfirmVariant = confirmVariant || (type === 'error' ? 'danger' : 'primary');

    if (onConfirm) {
      if (buttonLayout === 'column') {
        return (
          <View style={styles.buttonCol}>
            <Button
              title={resolvedConfirmText}
              variant={resolvedConfirmVariant}
              onPress={onConfirm}
              style={{ width: '100%', borderRadius: 14, paddingVertical: 13 }}
            />
            <TouchableOpacity
              onPress={handleDismiss}
              activeOpacity={0.8}
              style={[
                styles.cancelPillBtn,
                {
                  backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#F1F5F9',
                  borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : '#CBD5E1',
                },
              ]}
            >
              <Text style={[styles.cancelPillBtnText, { color: isDark ? '#E2E8F0' : '#475569' }]}>
                {resolvedCancelText}
              </Text>
            </TouchableOpacity>
          </View>
        );
      }

      return (
        <View style={styles.buttonRow}>
          <Button
            title={resolvedCancelText}
            variant="ghost"
            onPress={handleDismiss}
            style={styles.flexBtn}
          />
          <Button
            title={resolvedConfirmText}
            variant={resolvedConfirmVariant}
            onPress={onConfirm}
            style={styles.flexBtn}
          />
        </View>
      );
    }

    // Single confirm button
    return (
      <Button
        title={resolvedConfirmText}
        variant={resolvedConfirmVariant}
        onPress={handleDismiss}
        style={{ width: '100%', borderRadius: 14, paddingVertical: 13 }}
      />
    );
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleDismiss}>
      <View style={[styles.overlay, { backgroundColor: isDark ? 'rgba(0, 0, 0, 0.82)' : 'rgba(0, 0, 0, 0.60)' }]}>
        <View
          style={[
            styles.container,
            {
              backgroundColor: isDark ? '#0B132B' : '#FFFFFF',
              borderColor: isDark ? 'rgba(255, 255, 255, 0.14)' : '#E2E8F0',
            },
          ]}
        >
          {Boolean(title) && (
            <Text
              style={[
                styles.title,
                { color: isDark ? '#FFFFFF' : '#0F172A' },
                type === 'error' && { color: THEME.danger },
              ]}
            >
              {title}
            </Text>
          )}

          {Boolean(message) && (
            <Text style={[styles.message, { color: isDark ? '#CBD5E1' : '#334155' }]}>
              {message}
            </Text>
          )}

          <View style={styles.buttonContainer}>{renderButtons()}</View>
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
    padding: 24,
  },
  container: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 22,
    padding: 22,
    borderWidth: 1.5,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.45,
    shadowRadius: 20,
    elevation: 10,
  },
  title: {
    fontSize: 19,
    fontWeight: '800',
    marginBottom: 12,
    textAlign: 'center',
    letterSpacing: 0.2,
  },
  message: {
    fontSize: 14.5,
    lineHeight: 22,
    marginBottom: 22,
    textAlign: 'center',
  },
  buttonContainer: {
    width: '100%',
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 12,
  },
  buttonCol: {
    flexDirection: 'column',
    gap: 10,
    width: '100%',
  },
  flexBtn: {
    flex: 1,
    borderRadius: 12,
  },
  cancelPillBtn: {
    width: '100%',
    paddingVertical: 13,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelPillBtnText: {
    fontSize: 15,
    fontWeight: '600',
  },
});
