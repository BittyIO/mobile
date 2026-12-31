import React, {useRef, useState} from 'react';
import {Pressable, StyleSheet} from 'react-native';
import type {Address} from 'viem';
import {AccountPicker} from '@/components/AccountPicker';
import {QrIcon} from '@/components/QrButton';
import {showAddress, type ReceiveOf} from '@/components/ReceiveSheet';
import {WalletIcon} from '@/components/WalletIcon';
import {AccountTotal} from '@/components/WalletTotal';
import {useWalletMode, walletNumber} from '@/core/account-mode';
import {shortAddress} from '@/core/format';
import {useNetwork} from '@/core/network-store';
import {useVaults, vaultLabel} from '@/core/vault-store';
import {useGroupWallets} from '@/core/wallet-groups';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';

/** After an account's name: that it opens a code, and, at the end of the row, what it holds. */
export function QrAfter({index, address}: {index: number; address: Address}) {
  const c = useColors();
  const styles = useStyles(makeStyles);
  return (
    <>
      <QrIcon color={c.subtext} size={15} />
      <AccountTotal index={index} address={address} style={styles.total} />
    </>
  );
}

/**
 * The address of the wallet in front as a QR code, to copy there: never copied from here, as that page says which networks it
 * can be paid on. With several accounts in the wallet, asks which first, each with what it holds and its address in short.
 */
export function AccountQr() {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const normal = useWalletMode(useNetwork((s) => s.network));
  const all = useGroupWallets(normal);
  const vaults = useVaults((s) => s.vaults);
  const accounts = all.flatMap((w) => {
    const v = vaults.find((x) => x.index === w.index);
    if (!v) return [];
    const name = normal ? t('mobile.account.wallet_n', {n: walletNumber(v, vaults)}) : vaultLabel(v, (n) => t('mobile.app.vault_n', {n}));
    const of: ReceiveOf = normal ? {name, address: w.address} : {name, entry: v};
    return [{key: String(w.index), label: name, sub: shortAddress(w.address), after: <QrAfter index={w.index} address={w.address} />, icon: <WalletIcon icon={v.icon} of={normal ? undefined : v.index} size={32} />, of}];
  });

  const [open, setOpen] = useState(false);
  const chosen = useRef<ReceiveOf | null>(null);
  if (!accounts.length) return null;
  return (
    <>
      <Pressable
        onPress={() => (accounts.length === 1 ? showAddress(accounts[0].of) : setOpen(true))}
        hitSlop={10}
        style={({pressed}) => [styles.button, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={t('vault.receive')}>
        <QrIcon color={c.text} size={20} />
      </Pressable>
      <AccountPicker
        visible={open}
        menu
        title={t('mobile.account.choose_wallet')}
        items={accounts}
        onSelect={(key) => {
          chosen.current = accounts.find((a) => a.key === key)?.of ?? null;
        }}
        onClose={() => setOpen(false)}
        // One sheet at a time: the code comes up once this one has gone.
        onClosed={() => {
          const of = chosen.current;
          chosen.current = null;
          if (of) showAddress(of);
        }}
      />
    </>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    button: {width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: c.bg},
    // Whole: a long name gives way.
    total: {marginLeft: 'auto', flexShrink: 0, color: c.text, fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums']},
    pressed: {opacity: 0.6},
  });
