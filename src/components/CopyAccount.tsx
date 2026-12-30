import React, {useEffect, useRef, useState} from 'react';
import {Pressable, StyleSheet} from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import {PickerSheet} from '@/components/AssetPicker';
import {CopyIcon} from '@/components/CopyButton';
import {WalletIcon} from '@/components/WalletIcon';
import {useWalletMode, walletNumber} from '@/core/account-mode';
import {vaultAddressOf} from '@/core/active-vault';
import {asShown} from '@/core/format';
import {useNetwork} from '@/core/network-store';
import {useAllNetworks} from '@/core/network-view';
import {copyPlace} from '@/core/receive-places';
import {useVaults, vaultLabel} from '@/core/vault-store';
import {useGroupWallets} from '@/core/wallet-groups';
import {useGivenAway} from '@/vault/watch-only';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';

/**
 * Copies the address of the wallet in front, the one Receive starts on; with several accounts in it, asks which first.
 * The button says it is done, by a check for a moment.
 */
export function CopyAccount() {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const network = useNetwork((s) => s.network);
  const networks = useAllNetworks();
  const normal = useWalletMode(network);
  const all = useGroupWallets(normal);
  const vaults = useVaults((s) => s.vaults);
  const givenAway = useGivenAway();
  const accounts = all.flatMap((w) => {
    const v = vaults.find((x) => x.index === w.index);
    const address = normal ? w.address : v && copyPlace(v, networks, network, vaultAddressOf, givenAway);
    if (!v || !address) return [];
    return [{key: String(w.index), address, label: normal ? t('mobile.account.wallet_n', {n: walletNumber(v, vaults)}) : vaultLabel(v, (n) => t('mobile.app.vault_n', {n})), icon: <WalletIcon icon={v.icon} of={normal ? undefined : v.index} size={32} />}];
  });

  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chosen = useRef<string | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const copy = (address: string) => {
    Clipboard.setString(asShown(address));
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1500);
  };
  if (!accounts.length) return null;
  return (
    <>
      <Pressable
        onPress={() => (accounts.length === 1 ? copy(accounts[0].address) : setOpen(true))}
        hitSlop={10}
        style={({pressed}) => [styles.button, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={t(copied ? 'common.copied' : 'common.copy')}>
        <CopyIcon copied={copied} size={20} color={c.text} />
      </Pressable>
      <PickerSheet
        visible={open}
        title={t('mobile.account.choose_wallet')}
        items={accounts}
        onSelect={(key) => {
          chosen.current = accounts.find((a) => a.key === key)?.address ?? null;
        }}
        onClose={() => setOpen(false)}
        // Once the sheet is gone, for the check to be seen.
        onClosed={() => {
          const address = chosen.current;
          chosen.current = null;
          if (address) copy(address);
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
