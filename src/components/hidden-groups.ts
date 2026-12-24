import {IMPORTED_SECTION, sectionOf, WATCH_SECTION, type VaultRef} from '@/core/vault-store';
import type {useT} from '@/i18n';
import {listPhrases, phraseLabel} from '@/wallet/keyring';

/**
 * Hidden wallets by where they come from, in the lists' own order: each seed phrase by its name, the
 * imported keys, then the multisigs (whichever key signs for them). Groups with none are left out.
 */
export function hiddenGroups<T>(items: T[], entryOf: (x: T) => VaultRef, t: ReturnType<typeof useT>['t']): {id: string; label?: string; items: T[]}[] {
  const MULTISIG = 'multisig';
  const idOf = (x: T) => (entryOf(x).safe ? MULTISIG : sectionOf(entryOf(x)));
  const named = [
    ...listPhrases().map((p) => ({id: p.id, label: phraseLabel(p, (n) => t('mobile.phrases.phrase_n', {n}))})),
    {id: IMPORTED_SECTION, label: t('mobile.phrases.imported_keys')},
    {id: MULTISIG, label: t('mobile.vaults.tag_safe')},
    {id: WATCH_SECTION, label: t('mobile.watch.label')},
  ];
  const known = new Set(named.map((g) => g.id));
  return [
    ...named.map((g) => ({...g, items: items.filter((x) => idOf(x) === g.id)})),
    // Never dropped: nothing else could bring one back.
    {id: 'other', label: undefined, items: items.filter((x) => !known.has(idOf(x)))},
  ].filter((g) => g.items.length);
}
