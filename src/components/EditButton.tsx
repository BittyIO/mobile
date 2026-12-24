import React from 'react';
import {Pressable, StyleSheet} from 'react-native';
import Svg, {Path} from 'react-native-svg';
import {useColors} from '@/theme';

/** lucide Pencil. */
export function PencilIcon({color, size = 21}: {color: string; size?: number}) {
  const st = {stroke: color, strokeWidth: 2, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const};
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497zM15 5l4 4"
        {...st}
      />
    </Svg>
  );
}

/** A header button that renames what the page is about (lucide Pencil). */
export function EditButton({onPress, label}: {onPress: () => void; label: string}) {
  const c = useColors();
  return (
    <Pressable
      style={({pressed}) => [styles.btn, pressed && styles.pressed]}
      onPress={onPress}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={label}>
      <PencilIcon color={c.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: {width: 36, height: 36, alignItems: 'center', justifyContent: 'center'},
  pressed: {opacity: 0.5},
});
