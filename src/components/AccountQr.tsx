import React, {useRef, useState} from 'react';
import {Pressable, StyleSheet} from 'react-native';
import {PickerSheet} from '@/components/AssetPicker';
import {QrIcon} from '@/components/QrButton';
import {showAddress, type ReceiveOf} from '@/components/ReceiveSheet';
import {WalletIcon} from '@/components/WalletIcon';
import {useWalletMode, walletNumber} from '@/core/account-mode';
import {useNetwork} from '@/core/network-store';
import {useVaults, vaultLabel} from '@/core/vault-store';
import {useGroupWallets} from '@/core/wallet-groups';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';

/**
 * The address of the wallet in front as a QR code, to copy there: never copied from here, as that page says which networks it
 * can be paid on. With several accounts in the wallet, asks which first.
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
    return [{key: String(w.index), label: name, icon: <WalletIcon icon={v.icon} of={normal ? undefined : v.index} size={32} />, of}];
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
      <PickerSheet
        visible={open}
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
    pressed: {opacity: 0.6},
  });
