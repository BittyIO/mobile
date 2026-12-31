import React, {useEffect, useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import type {NativeStackHeaderProps, NativeStackNavigationOptions} from '@react-navigation/native-stack';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import Svg, {Path} from 'react-native-svg';
import {create} from 'zustand';
import {CHROME_SCALE} from '@/core/text-scale';
import {useT} from '@/i18n';
import {useColors, useInSheet, useIsDark} from '@/theme';

/** Whether the pages that come up over the drawer are there (App `Over`): what is drawn over every page is then drawn over those instead. */
export const useOver = create<{on: boolean; /** How tall they are, a sheet on iOS. */ height?: number}>(() => ({on: false}));

/** A round button of the bar, as the system draws Back and the others on the rest of the pages. */
function Round({children}: {children: React.ReactNode}) {
  const c = useColors();
  const dark = useIsDark();
  return <View style={[styles.round, {backgroundColor: dark ? c.elevated : c.card, borderColor: c.border}, !dark && styles.raised]}>{children}</View>;
}

/** The top left of the first of them, in place of Back, and looking like it. */
export function CloseButton({onPress, bare}: {onPress: () => void; /** With nothing behind it: a sheet's. */ bare?: boolean}) {
  const {t} = useT();
  const c = useColors();
  const cross = (
    <Svg width={24} height={24} viewBox="0 0 24 24">
      <Path d="M6 6l12 12M18 6 6 18" stroke={c.text} strokeWidth={2.2} strokeLinecap="round" />
    </Svg>
  );
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      style={({pressed}) => pressed && styles.pressed}
      accessibilityRole="button"
      accessibilityLabel={t('vault.close')}>
      {bare ? <View style={styles.bare}>{cross}</View> : <Round>{cross}</Round>}
    </Pressable>
  );
}

type Items = NativeStackNavigationOptions['unstable_headerLeftItems'];
const drawn = (items: Items, tintColor: string) => items?.({tintColor, canGoBack: true}).map((x, i) => (x.type === 'custom' ? <React.Fragment key={i}>{x.element}</React.Fragment> : null));

/**
 * The bar of the pages over the drawer on iOS, a part of the page: the system's own was not there, neither its title nor its buttons.
 * Takes its own room, so nothing scrolls under it (header-inset `OwnBar`). What a page puts in its bar is the same as for the system's.
 */
export function PopupHeader({options, route, navigation, back}: NativeStackHeaderProps) {
  const {t} = useT();
  const c = useColors();
  const {top: clock} = useSafeAreaInsets();
  // A sheet starts under the clock.
  const top = useInSheet() ? 10 : clock;
  const tint = {tintColor: c.text, canGoBack: !!back};
  const title = typeof options.headerTitle === 'string' ? options.headerTitle : (options.title ?? route.name);
  const left = options.headerLeft ? options.headerLeft(tint) : null;
  const beside = drawn(options.unstable_headerLeftItems, c.text);
  const own = options.headerRight?.(tint);
  // The page's own, and beside it a sheet's ✕.
  const right = (
    <>
      {own ? <Round>{own}</Round> : null}
      {drawn(options.unstable_headerRightItems, c.text)}
    </>
  );
  return (
    <View style={{paddingTop: top, backgroundColor: c.bg}}>
      <View style={styles.bar}>
        <View style={styles.side}>
          {!options.headerLeft && options.headerBackVisible !== false ? (
            <Pressable onPress={() => navigation.goBack()} hitSlop={8} style={({pressed}) => pressed && styles.pressed} accessibilityRole="button" accessibilityLabel={t('common.back')}>
              <Round>
                <Svg width={24} height={24} viewBox="0 0 24 24">
                  <Path d="M15 5l-7 7 7 7" stroke={c.text} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
                </Svg>
              </Round>
            </Pressable>
          ) : null}
          {left}
          {beside}
        </View>
        {typeof options.headerTitle === 'function' ? (
          options.headerTitle({children: title, tintColor: c.text})
        ) : title ? (
          <Text accessibilityRole="header" numberOfLines={1} maxFontSizeMultiplier={CHROME_SCALE} style={[styles.title, {color: c.text}]}>
            {title}
          </Text>
        ) : null}
        <View style={[styles.side, styles.end]}>{right}</View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bare: {width: 36, height: 36, alignItems: 'center', justifyContent: 'center'},
  bar: {flexDirection: 'row', alignItems: 'center', gap: 8, height: 54, paddingHorizontal: 16},
  // As much on either side: the title is in the middle.
  side: {flexGrow: 1, flexBasis: 0, minWidth: 'auto', flexDirection: 'row', alignItems: 'center', gap: 8},
  end: {justifyContent: 'flex-end'},
  title: {flexShrink: 1, fontSize: 17, fontWeight: '600', textAlign: 'center'},
  // Wider with more than one button in it.
  round: {minWidth: 44, height: 44, borderRadius: 22, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 3, flexDirection: 'row', alignItems: 'center', justifyContent: 'center'},
  raised: {shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 8, shadowOffset: {width: 0, height: 2}},
  pressed: {opacity: 0.6},
});

/** Longer than it takes to come up. */
const UP_MS = 600;
/** Whether the page has come up. What takes long to draw waits for it: drawn first, it held the page back after the tap. */
export function useArrived(): boolean {
  const nav = useNavigation();
  const [arrived, setArrived] = useState(false);
  useEffect(() => {
    const done = () => setArrived(true);
    const off = nav.getParent()?.addListener('transitionEnd' as never, done as never);
    const late = setTimeout(done, UP_MS);
    return () => {
      off?.();
      clearTimeout(late);
    };
  }, [nav]);
  return arrived;
}
