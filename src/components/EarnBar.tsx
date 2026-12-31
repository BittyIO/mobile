import React, {useMemo, useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import Svg, {Path, Rect} from 'react-native-svg';
import {PickerSheet} from '@/components/AssetPicker';
import {SettingsIcon} from '@/components/SettingsIcon';
import {TokenIcon} from '@/components/TokenIcon';
import {assetId} from '@/core/favorites-store';
import {displaySymbol} from '@/core/format';
import {CHROME_SCALE} from '@/core/text-scale';
import {useEarnMenus} from '@/vault/earn-menus';
import {useT} from '@/i18n';
import {useColors} from '@/theme';

const ALL = 'all';

/** Earn's title, right after the way back: the asset it is of, or all of them, which opens the list to choose from. */
export function EarnTitle({asset, onAsset}: {asset?: string; onAsset: (asset: string | undefined) => void}) {
  const {t, company} = useT();
  const c = useColors();
  const [open, setOpen] = useState(false);
  const menus = useEarnMenus();
  // Each once, whichever networks it is on; the dollars first.
  const assets = useMemo(() => {
    const by = new Map<string, {symbol: string; stable: boolean}>();
    for (const r of menus.flatMap((m) => [...m.stake, ...m.lend])) {
      const id = assetId(r.asset.symbol);
      if (!by.has(id)) by.set(id, {symbol: r.asset.symbol, stable: r.asset.kind === 'stable'});
    }
    return [...by].map(([id, a]) => ({id, ...a})).sort((a, b) => Number(b.stable) - Number(a.stable));
  }, [menus]);
  const every = t('mobile.trade.all_assets');
  const symbol = assets.find((a) => a.id === asset)?.symbol ?? asset ?? '';
  const shown = asset ? displaySymbol(symbol) : every;
  return (
    <>
      <View style={styles.box} pointerEvents="box-none">
        <Pressable
          onPress={() => setOpen(true)}
          hitSlop={6}
          style={({pressed}) => [styles.button, {backgroundColor: c.card}, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={`${t('mobile.app.earn')}, ${shown}`}>
          {asset ? <TokenIcon symbol={symbol} size={20} /> : <SettingsIcon name="assets" size={20} />}
          <Text style={[styles.asset, {color: c.subtext}]} numberOfLines={1} maxFontSizeMultiplier={CHROME_SCALE}>
            {shown}
          </Text>
        </Pressable>
      </View>
      <PickerSheet
        visible={open}
        title={t('vault.select_asset')}
        tall
        // All of them in a section of its own, over them.
        items={[{key: ALL, label: every, icon: <SettingsIcon name="assets" size={30} />}]}
        more={assets.map((a) => ({key: a.id, label: displaySymbol(a.symbol), sub: company(a.symbol), icon: <TokenIcon symbol={a.symbol} size={30} />}))}
        selected={asset ?? ALL}
        onSelect={(key) => onAsset(key === ALL ? undefined : key)}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

/** At the top right of a position's own page: what it made each day. */
export function CalendarButton({onPress}: {onPress: () => void}) {
  const {t} = useT();
  const c = useColors();
  return (
    <Pressable onPress={onPress} hitSlop={10} style={styles.calendar} accessibilityRole="button" accessibilityLabel={t('mobile.earn.daily_title')}>
      <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
        <Rect x={3.5} y={5} width={17} height={15.5} rx={3} stroke={c.accent} strokeWidth={2} />
        <Path d="M3.5 10h17M8 3v4M16 3v4" stroke={c.accent} strokeWidth={2} strokeLinecap="round" />
      </Svg>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  calendar: {width: 44, height: 44, alignItems: 'center', justifyContent: 'center'},
  // Always this wide: iOS centres what is in a bar's item as it changes size.
  box: {width: 132, height: 44, flexDirection: 'row', alignItems: 'center'},
  // As the account's at the other end (VaultSwitcher).
  button: {flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 6, height: 36, borderRadius: 18, paddingLeft: 10, paddingRight: 12},
  asset: {fontSize: 15, fontWeight: '600', flexShrink: 1},
  pressed: {opacity: 0.6},
});
