import React from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import {Amount} from '@/components/Amount';
import {MASK} from '@/components/HoldingRow';
import {ProtocolIcon} from '@/components/ProtocolIcon';
import {displaySymbol, fmtHolding, fmtNum, fmtShort} from '@/core/format';
import {protocolDisplayName} from '@/core/protocols';
import type {HoldingData} from '@/vault/holding-rows';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';

/**
 * One line of the breakdown, indented to the asset name rather than to its icon.
 *
 * A position splits into what was put in and what it has made, the same way the row's total does
 * above it, so the green figure answers "which of these is actually earning, and how much".
 */
export function Leg({
  label,
  sub,
  icon,
  amount,
  earned = 0,
  symbol,
  hidden,
  small = false,
}: {
  label: string;
  /** The protocol holding this part, under the label. */
  sub?: string;
  icon: React.ReactNode;
  amount: number | null;
  earned?: number;
  symbol: string;
  hidden: boolean;
  /** Under a line that names the asset: a size below it, rounded as on the asset's row, no ticker. */
  small?: boolean;
}) {
  const styles = useStyles(makeStyles);
  const c = useColors();
  const say = small ? fmtHolding : fmtNum;
  return (
    <View style={[styles.legRow, small && styles.rowSmall]}>
      {icon}
      <View style={styles.legText}>
        <Text style={[styles.legLabel, small && styles.labelSmall]} numberOfLines={1}>
          {label}
        </Text>
        {sub ? (
          <Text style={[styles.legSub, small && styles.subSmall]} numberOfLines={1}>
            {sub}
          </Text>
        ) : null}
      </View>
      <Text style={[styles.legAmt, small && styles.amtSmall]}>
        {hidden ? (
          MASK
        ) : amount == null ? (
          '—'
        ) : earned > 0 ? (
          <>
            <Amount v={say(amount - earned)} size={small ? 12 : 15} weight="600" />{' '}
            <Text style={[styles.legEarned, small && styles.subSmall]}>
              + <Amount v={(small ? fmtShort : fmtNum)(earned)} size={small ? 11 : 14} color={c.success} weight="600" />
            </Text>
          </>
        ) : (
          <Amount v={say(amount)} size={small ? 12 : 15} weight="600" />
        )}
        {/* Nothing after the figure on a small line, so it ends where the figure above it does. */}
        {small ? null : ` ${displaySymbol(symbol)}`}
      </Text>
    </View>
  );
}

/**
 * A position as its line: its protocol's mark, whether it yields or lends, how much, what it has made.
 * Tapped, it opens its Earn page where there is one.
 */
export function PositionLeg({
  leg,
  symbol,
  hidden,
  small,
  where,
  onPress,
}: {
  leg: HoldingData['legs'][number];
  symbol: string;
  hidden: boolean;
  small?: boolean;
  /** The network it is on, where the lines are of several. */
  where?: string;
  onPress?: () => void;
}) {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  return (
    <Pressable
      style={({pressed}) => pressed && styles.pressed}
      hitSlop={{top: 5, bottom: 5}}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      onPress={onPress}>
      <Leg
        icon={<ProtocolIcon name={leg.protocol} size={small ? 20 : 28} />}
        sub={where ? `${protocolDisplayName(leg.protocol)} · ${where}` : protocolDisplayName(leg.protocol)}
        label={t(leg.kind === 'staked' ? 'vault.yielding' : leg.kind === 'unstaking' ? 'vault.unstaking' : 'vault.lending')}
        amount={leg.amount}
        earned={leg.earned}
        symbol={symbol}
        hidden={hidden}
        small={small}
      />
    </Pressable>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    pressed: {opacity: 0.6},
    rowSmall: {gap: 8},
    labelSmall: {fontSize: 13, fontWeight: '500'},
    subSmall: {fontSize: 11},
    amtSmall: {fontSize: 12},
    legText: {flex: 1, gap: 2, minWidth: 0},
    legSub: {color: c.subtext, fontSize: 12},
    legRow: {flexDirection: 'row', alignItems: 'center', gap: 12},
    legLabel: {color: c.text, fontSize: 15, fontWeight: '600'},
    legAmt: {color: c.text, fontSize: 15, fontVariant: ['tabular-nums']},
    legEarned: {color: c.success, fontSize: 14},
  });
