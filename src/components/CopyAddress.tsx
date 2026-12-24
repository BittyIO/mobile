import {asShown} from '@/core/format';
import React, {useEffect, useRef, useState} from 'react';
import {Pressable, StyleSheet, Text, View, type StyleProp, type TextStyle} from 'react-native';
import Svg, {Path, Rect} from 'react-native-svg';
import Clipboard from '@react-native-clipboard/clipboard';
import {useColors, useStyles, type Colors, MONO} from '@/theme';

/**
 * An address with a copy control, as on the web: tap anywhere on it to copy, and the small copy
 * icon after the text turns into a check for a moment. No dialog, nothing to dismiss.
 *
 * `label` overrides what is shown (a shortened form, or a sentence containing the address); the full
 * `address` is what gets copied.
 *
 * With `onPressText`, the text does that instead (the Overview opens its Receive sheet) and only the
 * copy icon copies.
 */
export function CopyAddress({
  address,
  label,
  textStyle,
  iconSize = 14,
  numberOfLines,
  onPressText,
}: {
  address: string;
  onPressText?: () => void;
  label?: string;
  textStyle?: StyleProp<TextStyle>;
  iconSize?: number;
  numberOfLines?: number;
}) {
  const c = useColors();
  const styles = useStyles(makeStyles);
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const copy = () => {
    Clipboard.setString(asShown(address));
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1500);
  };
  const stroke = {stroke: copied ? c.success : c.subtext, strokeWidth: 2, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const};
  const text = (
    <Text style={[styles.text, textStyle]} numberOfLines={numberOfLines}>
      {label ?? asShown(address)}
    </Text>
  );
  const icon = (
    <Svg width={iconSize} height={iconSize} viewBox="0 0 24 24">
          {copied ? (
            <Path d="M20 6L9 17l-5-5" {...stroke} />
          ) : (
            <>
              <Rect x={9} y={9} width={11} height={11} rx={2} {...stroke} />
              <Path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" {...stroke} />
            </>
          )}
        </Svg>
  );
  if (onPressText) {
    return (
      <View style={styles.row}>
        <Pressable onPress={onPressText} hitSlop={6} style={styles.textHit} accessibilityRole="button" accessibilityLabel={address}>
          {text}
        </Pressable>
        <Pressable onPress={copy} hitSlop={8} style={styles.icon} accessibilityRole="button" accessibilityLabel="Copy">
          {icon}
        </Pressable>
      </View>
    );
  }
  return (
    <Pressable onPress={copy} hitSlop={6} style={styles.row} accessibilityRole="button" accessibilityLabel={address}>
      {text}
      <View style={styles.icon}>{icon}</View>
    </Pressable>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    row: {flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1},
    text: {color: c.text, fontSize: 14, fontFamily: MONO, flexShrink: 1},
    icon: {flexShrink: 0},
    textHit: {flexShrink: 1},
  });
