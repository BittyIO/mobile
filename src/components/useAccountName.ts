import {useVaults, vaultLabel} from '@/core/vault-store';
import {useT} from '@/i18n';

/** An account's name, by its entry on the list. */
export function useAccountName(): (index?: number) => string | undefined {
  const {t} = useT();
  const vaults = useVaults((s) => s.vaults);
  return (index) => {
    const v = index == null ? undefined : vaults.find((x) => x.index === index);
    return v && vaultLabel(v, (n) => t('mobile.app.vault_n', {n}));
  };
}
