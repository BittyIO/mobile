import React from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import {SettingsIcon, type SettingsIconName} from '@/components/SettingsIcon';
import {useStyles, type Colors} from '@/theme';

type Props = {title: string; sub?: string; chevron?: boolean; onPress: () => void} & ({icon: SettingsIconName; leading?: undefined} | {icon?: undefined; leading: React.ReactNode});

/** One choice as a large card of its own: a big icon (or `leading`, 40 across), its title (and optional second line), a chevron. */
export function BigCard({icon, leading, title, sub, chevron = true, onPress}: Props) {
  const styles = useStyles(makeStyles);
  return (
    <Pressable style={({pressed}) => [styles.card, pressed && styles.pressed]} onPress={onPress} accessibilityRole="button">
      {icon ? <SettingsIcon name={icon} size={40} /> : leading}
      <View style={styles.text}>
        <Text style={styles.title}>{title}</Text>
        {sub ? <Text style={styles.sub}>{sub}</Text> : null}
      </View>
      {chevron ? <Text style={styles.chev}>›</Text> : null}
    </Pressable>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    card: {flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 84, paddingVertical: 18, paddingHorizontal: 18, borderRadius: 20, backgroundColor: c.card},
    text: {flex: 1, gap: 3},
    title: {color: c.text, fontSize: 17, fontWeight: '600'},
    sub: {color: c.subtext, fontSize: 14},
    chev: {color: c.subtext, fontSize: 22},
    pressed: {opacity: 0.6},
  });
