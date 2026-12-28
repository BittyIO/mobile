import React, {useRef} from 'react';
import {PickerSheet} from '@/components/AssetPicker';
import {useGroupName} from '@/components/PhraseAvatar';
import {showToast} from '@/components/Toast';
import {WalletIcon} from '@/components/WalletIcon';
import {shortAddress} from '@/core/format';
import {useUserNames} from '@/core/user-names';
import {useVaults, vaultLabel, walletKeyOf} from '@/core/vault-store';
import {groupOf, importedElsewhere, moveToAccount, userKind} from '@/core/wallet-groups';
import {useT} from '@/i18n';

const KIND = {key: 'mobile.phrases.kind_key', safe: 'mobile.safemode.menu', watch: 'mobile.watch.label'} as const;

/**
 * Wallet details › the plus › From imported accounts: the imported keys, multisigs and watched addresses this phone
 * has in other wallets. The one tapped moves into `into`; nothing to import again.
 */
export function ImportedSheet({into, visible, onClose}: {into: string; visible: boolean; onClose: () => void}) {
  const {t} = useT();
  const vaults = useVaults((s) => s.vaults);
  const names = useUserNames((s) => s.of);
  const walletName = useGroupName();
  const items = importedElsewhere(into, vaults).map(({own, entry, alone}) => {
    const kind = userKind(own);
    const at = walletKeyOf(entry.index, vaults);
    const says = [kind === 'phrase' ? null : t(KIND[kind]), at.startsWith('0x') ? shortAddress(at) : null, alone ? null : walletName(groupOf(entry, vaults))];
    return {
      key: own,
      // By itself, it goes by its wallet's name, as in Choose wallet.
      label: alone ? walletName(own) : vaultLabel(entry, (n) => t('mobile.app.vault_n', {n})),
      sub: says.filter(Boolean).join(' · '),
      icon: <WalletIcon icon={entry.icon} size={36} />,
      entry,
      name: alone ? names[own] : undefined,
    };
  });
  const picked = useRef<(typeof items)[number] | null>(null);
  return (
    <PickerSheet
      visible={visible}
      title={t('mobile.walleticon.from_imported')}
      items={items}
      onSelect={(key) => {
        picked.current = items.find((x) => x.key === key) ?? null;
      }}
      onClose={onClose}
      // Once the sheet has gone: its row would go from under the finger.
      onClosed={() => {
        const it = picked.current;
        picked.current = null;
        if (!it) return;
        moveToAccount(it.key, into);
        // Its wallet's name would be gone with that wallet: the account keeps it, if it has none.
        if (it.name && !it.entry.name) useVaults.getState().rename(it.entry.index, it.name);
        showToast('success', t('mobile.walleticon.moved'));
      }}
    />
  );
}
