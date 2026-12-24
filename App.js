import './src/theme/applyGlobalFont';
import 'react-native-gesture-handler';
import React from 'react';
import { StatusBar, Text, TextInput, View, ActivityIndicator } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import { Provider as PaperProvider } from 'react-native-paper';
import { Provider as AntdProvider } from '@ant-design/react-native';
import { ThemeProvider, useAppTheme } from './src/theme/ThemeContext';
import AppNavigator from './src/navigation/AppNavigator';

import { AppToastContainer } from './src/common/components/AppToast';
import { AppConfirmContainer } from './src/common/components/AppConfirmModal';

// Lock out Android OS font inflation / scaling to ensure consistent layout integrity
if (Text.defaultProps == null) Text.defaultProps = {};
Text.defaultProps.allowFontScaling = false;

if (TextInput.defaultProps == null) TextInput.defaultProps = {};
TextInput.defaultProps.allowFontScaling = false;

function RootApp() {
  const { colors, isDark } = useAppTheme();

  return (
    <>
      <StatusBar
        barStyle={isDark ? 'light-content' : 'dark-content'}
        backgroundColor={colors.surface}
        translucent={false}
      />
      <AppNavigator />
      <AppToastContainer />
      <AppConfirmContainer />
    </>
  );
}

export default function App() {
  const [fontsLoaded] = useFonts({
    'Inter-Regular': require('./assets/fonts/Inter-Regular.ttf'),
    'Inter-Medium': require('./assets/fonts/Inter-Medium.ttf'),
    'Inter-SemiBold': require('./assets/fonts/Inter-SemiBold.ttf'),
    'Inter-Bold': require('./assets/fonts/Inter-Bold.ttf'),
  });

  if (!fontsLoaded) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#ffffff' }}>
        <ActivityIndicator size="large" color="#0369a1" />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <PaperProvider
          theme={{
            fonts: {
              regular: { fontFamily: 'Inter-Regular' },
              medium: { fontFamily: 'Inter-Medium' },
              light: { fontFamily: 'Inter-Regular' },
              thin: { fontFamily: 'Inter-Regular' },
              bold: { fontFamily: 'Inter-Bold' },
            },
          }}
        >
          <AntdProvider>
            <RootApp />
          </AntdProvider>
        </PaperProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

