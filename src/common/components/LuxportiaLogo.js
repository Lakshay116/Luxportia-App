import React from 'react';
import { View, Text, Image, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';

export default function LuxportiaLogo({
  layout = 'horizontal', // 'horizontal' | 'stacked'
  size = 'md',          // 'sm' | 'md' | 'lg'
  showSubtitle = false,
  style,
}) {
  const { colors } = useAppTheme();

  const iconDim = size === 'sm' ? 28 : size === 'lg' ? 56 : 36;
  const textSize = size === 'sm' ? 14 : size === 'lg' ? 22 : 17;
  const letterSpacing = size === 'lg' ? 4 : 3;

  if (layout === 'stacked') {
    return (
      <View style={[styles.stackedContainer, style]}>
        <Image
          source={require('../../../assets/icon.png')}
          style={{ width: iconDim, height: iconDim, borderRadius: 8 }}
          resizeMode="contain"
        />
        <Text
          style={[
            styles.brandText,
            {
              fontSize: textSize,
              letterSpacing,
              color: colors.text,
              marginTop: 8,
            },
          ]}
        >
          LUXPORTIA
        </Text>
        {showSubtitle && (
          <Text
            style={[
              styles.subtitleText,
              { color: colors.textTertiary, marginTop: 4 },
            ]}
          >
            BUSINESS INTELLIGENCE
          </Text>
        )}
      </View>
    );
  }

  return (
    <View style={[styles.horizontalContainer, style]}>
      <Image
        source={require('../../../assets/icon.png')}
        style={{ width: iconDim, height: iconDim, borderRadius: 6 }}
        resizeMode="contain"
      />
      <View style={styles.textColumn}>
        <Text
          style={[
            styles.brandText,
            {
              fontSize: textSize,
              letterSpacing,
              color: colors.text,
            },
          ]}
        >
          LUXPORTIA
        </Text>
        {showSubtitle && (
          <Text
            style={[
              styles.subtitleText,
              { color: colors.textTertiary },
            ]}
          >
            BUSINESS INTELLIGENCE
          </Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  horizontalContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  stackedContainer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  textColumn: {
    justifyContent: 'center',
  },
  brandText: {
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  subtitleText: {
    fontSize: 10,
    letterSpacing: 1.5,
    textTransform: 'uppercase',
  },
});
