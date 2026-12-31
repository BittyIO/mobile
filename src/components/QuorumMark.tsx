import React from 'react';
import {StyleSheet, Text} from 'react-native';
import type {SharedQuorum} from '@/core/quorum-rule';
import {CHROME_SCALE} from '@/core/text-scale';
import {useT} from '@/i18n';
import {useColors} from '@/theme';

/** After a multisig account's name: its "2/3", or where that is not the same on every network, that it is a multisig. */
export function QuorumMark({of, size = 15}: {of: SharedQuorum | null | undefined; size?: number}) {
  const {t} = useT();
  const c = useColors();
  if (!of) return null;
  return of === 'mixed' ? (
    <Text style={[styles.tag, {color: c.subtext, borderColor: c.border}]} maxFontSizeMultiplier={CHROME_SCALE}>
      {t('mobile.vaults.tag_safe')}
    </Text>
  ) : (
    <Text style={[styles.numbers, {color: c.subtext, fontSize: size}]} maxFontSizeMultiplier={CHROME_SCALE}>
      {`${of.threshold}/${of.owners}`}
    </Text>
  );
}

/** That it is a multisig and, once known and the same on every network, how many of its owners sign, in one label: "Multisig 2/3". */
export function MultisigTag({numbers}: {numbers?: string}) {
  const {t} = useT();
  const c = useColors();
  return <Text style={[styles.label, {color: c.subtext, borderColor: c.border}]}>{[t('mobile.vaults.tag_safe'), numbers].filter(Boolean).join(' ')}</Text>;
}

const styles = StyleSheet.create({
  label: {flexShrink: 0, fontSize: 11, fontWeight: '600', borderWidth: StyleSheet.hairlineWidth, borderRadius: 6, paddingHorizontal: 5, paddingVertical: 1, overflow: 'hidden'},
  // Never cut: a long name gives way to it.
  numbers: {flexShrink: 0, fontWeight: '600'},
  tag: {flexShrink: 0, fontSize: 12, fontWeight: '600', borderWidth: StyleSheet.hairlineWidth, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2, overflow: 'hidden'},
});
