import React from 'react';
import {Pressable, StyleSheet, Text} from 'react-native';
import Svg, {Circle, Path} from 'react-native-svg';
import {MoreIcon} from '@/components/TradeMenu';
import {useColors} from '@/theme';
import {useT} from '@/i18n';

/** The ⋯ at the right of a wallet's card on Choose wallet: opens its details (WalletDetailScreen). */
export function WalletMore({onPress, name}: {onPress: () => void; name: string}) {
  const {t} = useT();
  const c = useColors();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      style={({pressed}) => [styles.more, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={`${t('mobile.walletdetail.title')}: ${name}`}>
      <MoreIcon color={c.subtext} />
    </Pressable>
  );
}

/** lucide Pin, after the name of a wallet kept at the top of its list. */
export function PinMark() {
  const {t} = useT();
  const c = useColors();
  return (
    <Svg width={13} height={13} viewBox="0 0 24 24" accessibilityLabel={t('mobile.walletdetail.pin')}>
      <Path
        d="M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"
        stroke={c.subtext}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </Svg>
  );
}

/** The lists' header button: a cog (lucide Settings) that opens Manage wallets. */
export function ManageWalletsButton({onPress}: {onPress: () => void}) {
  const {t} = useT();
  const c = useColors();
  const st = {stroke: c.text, strokeWidth: 2, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const};
  return (
    <Pressable
      onPress={onPress}
      hitSlop={6}
      style={({pressed}) => [{width: 36, height: 36, alignItems: 'center', justifyContent: 'center'}, pressed && {opacity: 0.5}]}
      accessibilityRole="button"
      accessibilityLabel={t('mobile.account.manage_wallets')}>
      <Svg width={22} height={22} viewBox="0 0 24 24">
        <Path
          d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"
          {...st}
        />
        <Circle cx={12} cy={12} r={3} {...st} />
      </Svg>
    </Pressable>
  );
}

/** The lists' last card: Add a new wallet, large and centred. Opens every way to get one. */
export function AddWalletButton({onPress}: {onPress: () => void}) {
  const {t} = useT();
  const c = useColors();
  return (
    <Pressable
      style={({pressed}) => [
        {minHeight: 64, paddingVertical: 18, paddingHorizontal: 16, borderRadius: 20, backgroundColor: c.card, alignItems: 'center', justifyContent: 'center'},
        pressed && {opacity: 0.6},
      ]}
      onPress={onPress}
      accessibilityRole="button">
      <Text style={{color: c.accent, fontSize: 17, fontWeight: '600', textAlign: 'center'}}>{t('mobile.account.add_wallet')}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  more: {width: 36, height: 36, alignItems: 'center', justifyContent: 'center', marginRight: -8},
  pressed: {opacity: 0.6},
});
