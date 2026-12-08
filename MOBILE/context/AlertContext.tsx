import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { Alert, AlertButton, AlertOptions as RNAlertOptions } from 'react-native';
import { CustomAlertModal, AlertButtonConfig } from '../components/ui/CustomAlertModal';
import { useLanguage } from './LanguageContext';

export interface ShowAlertParams {
  title: string;
  message?: string;
  type?: 'success' | 'error' | 'info';
  confirmText?: string;
  cancelText?: string;
  buttonLayout?: 'row' | 'column';
  confirmVariant?: 'primary' | 'danger' | 'secondary' | 'ghost';
  onConfirm?: () => void;
  onClose?: () => void;
  buttons?: AlertButtonConfig[];
}

interface AlertContextType {
  showAlert: (params: ShowAlertParams) => void;
  hideAlert: () => void;
}

const AlertContext = createContext<AlertContextType | undefined>(undefined);

export const AlertProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { t } = useLanguage();
  const [alertConfig, setAlertConfig] = useState<ShowAlertParams & { visible: boolean }>({
    visible: false,
    title: '',
    message: '',
  });

  const hideAlert = useCallback(() => {
    setAlertConfig((prev) => {
      if (prev.onClose) {
        try {
          prev.onClose();
        } catch (e) {
          console.error('Error in alert onClose:', e);
        }
      }
      return { ...prev, visible: false };
    });
  }, []);

  const showAlert = useCallback((params: ShowAlertParams) => {
    setAlertConfig({
      ...params,
      title: params.title ? t(params.title) : '',
      message: params.message ? t(params.message) : '',
      confirmText: params.confirmText ? t(params.confirmText) : undefined,
      cancelText: params.cancelText ? t(params.cancelText) : undefined,
      buttons: params.buttons?.map((b) => ({
        ...b,
        text: b.text ? t(b.text) : b.text,
      })),
      visible: true,
      buttonLayout: params.buttonLayout || (params.buttons && params.buttons.length === 2 ? 'column' : 'column'),
    });
  }, [t]);

  // Intercept global Alert.alert from 'react-native'
  useEffect(() => {
    const originalAlert = Alert.alert;

    Alert.alert = (
      title: string,
      message?: string,
      buttons?: AlertButton[],
      options?: RNAlertOptions
    ) => {
      const mappedButtons: AlertButtonConfig[] =
        buttons && buttons.length > 0
          ? buttons.map((b) => ({
              text: b.text,
              style: b.style,
              onPress: b.onPress,
            }))
          : [
              {
                text: t('ok'),
                style: 'default',
              },
            ];

      showAlert({
        title: title || '',
        message: message || '',
        buttons: mappedButtons,
        buttonLayout: mappedButtons.length === 2 ? 'column' : 'column',
        onClose: () => {
          if (options?.onDismiss) {
            options.onDismiss();
          }
        },
      });
    };

    return () => {
      Alert.alert = originalAlert;
    };
  }, [showAlert, t]);

  return (
    <AlertContext.Provider value={{ showAlert, hideAlert }}>
      {children}
      <CustomAlertModal
        visible={alertConfig.visible}
        title={alertConfig.title}
        message={alertConfig.message}
        type={alertConfig.type}
        confirmText={alertConfig.confirmText}
        cancelText={alertConfig.cancelText}
        buttonLayout={alertConfig.buttonLayout}
        confirmVariant={alertConfig.confirmVariant}
        buttons={alertConfig.buttons}
        onConfirm={alertConfig.onConfirm}
        onClose={hideAlert}
      />
    </AlertContext.Provider>
  );
};

export const useAlert = () => {
  const context = useContext(AlertContext);
  if (!context) {
    throw new Error('useAlert must be used within an AlertProvider');
  }
  return context;
};
