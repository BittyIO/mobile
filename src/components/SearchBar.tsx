import React from 'react';
import {Pressable, StyleSheet, TextInput, View} from 'react-native';
import Svg, {Circle, Path} from 'react-native-svg';
import {useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {RootStackParamList} from '@/App';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';

const HEIGHT = 50;
function Glass({color, size = 20}: {color: string; size?: number}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx={11} cy={11} r={7} stroke={color} strokeWidth={2} fill="none" />
      <Path d="m20 20-3.8-3.8" stroke={color} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  );
}

/** At the top of Home, before Activity: opens the search page. */
export function SearchButton() {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  return (
    <Pressable onPress={() => nav.navigate('Search')} style={({pressed}) => [styles.button, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={t('mobile.widgets.search')}>
      <Glass color={c.text} size={24} />
    </Pressable>
  );
}

/** At the top right of a page with a list: opens the field over it. */
export function FindButton({label, onPress}: {label: string; onPress: () => void}) {
  const c = useColors();
  const styles = useStyles(makeStyles);
  return (
    <Pressable onPress={onPress} hitSlop={8} style={({pressed}) => [styles.find, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={label}>
      <Glass color={c.accent} size={22} />
    </Pressable>
  );
}

export function SearchField({value, onChange, onSubmit, onClose, placeholder}: {value: string; onChange: (typed: string) => void; onSubmit?: () => void; onClose: () => void; placeholder?: string}) {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.bar}>
      <Glass color={c.subtext} />
      <TextInput
        style={styles.input}
        value={value}
        onChangeText={onChange}
        onSubmitEditing={onSubmit}
        placeholder={placeholder ?? t('mobile.widgets.search')}
        placeholderTextColor={c.subtext}
        autoFocus
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        returnKeyType="search"
        accessibilityLabel={placeholder ?? t('mobile.widgets.search')}
      />
      {/* Clears what was typed; with nothing typed, closes the page. */}
      <Pressable onPress={() => (value ? onChange('') : onClose())} hitSlop={12} style={({pressed}) => pressed && styles.pressed} accessibilityRole="button" accessibilityLabel={t('common.cancel')}>
        <Svg width={20} height={20} viewBox="0 0 24 24">
          <Path d="M6 6l12 12M18 6 6 18" stroke={c.subtext} strokeWidth={2} strokeLinecap="round" />
        </Svg>
      </Pressable>
    </View>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    button: {width: 44, height: 44, alignItems: 'center', justifyContent: 'center'},
    find: {width: 36, height: 36, alignItems: 'center', justifyContent: 'center'},
    bar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      height: HEIGHT,
      borderRadius: HEIGHT / 2,
      paddingHorizontal: 16,
      backgroundColor: c.card,
    },
    input: {color: c.text, fontSize: 16, flex: 1, padding: 0, height: HEIGHT},
    pressed: {opacity: 0.6},
  });
