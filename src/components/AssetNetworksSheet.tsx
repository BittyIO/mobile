import React, {useEffect, useState} from 'react';
import {Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {Amount} from '@/components/Amount';
import {Leg, PositionLeg} from '@/components/AssetLeg';
import {MASK} from '@/components/HoldingRow';
import {Sheet} from '@/components/Sheet';
import {TokenIcon} from '@/components/TokenIcon';
import {mergeLegs} from '@/core/all-networks';
import type {Network} from '@/core/chain';
import {displaySymbol, fmtHolding, fmtShort} from '@/core/format';
import {networkLabel} from '@/core/network-store';
import {FIT} from '@/core/text-scale';
import {protocolDisplayName} from '@/core/protocols';
import type {HoldingData} from '@/vault/holding-rows';
import {useT} from '@/i18n';
import {useStyles, type Colors} from '@/theme';

/**
 * One asset on every network: what is held on each, tapped to trade it there. Where some of it earns,
 * the figure is "principal + earned"; tapped, it opens what makes it up under the row: the free balance,
 * then each position.
 */
export function AssetNetworksSheet({
  visible,
  row,
  detailed,
  hidden,
  canTrade,
  onSelect,
  earnOf,
  onClose,
  onClosed,
}: {
  visible: boolean;
  row: HoldingData | null;
  /** Opened from the amount on the list: the positions are open from the start. */
  detailed: boolean;
  /** Mask every figure of the user's own. */
  hidden: boolean;
  /** Whether the asset can be traded there; one that cannot is only shown, if any of it is held. */
  canTrade: (part: HoldingData) => boolean;
  onSelect: (part: HoldingData) => void;
  /** Opens a position's Earn page once the sheet has gone; null where it has none. */
  earnOf: (part: HoldingData, leg: HoldingData['legs'][number]) => (() => void) | null;
  onClose: () => void;
  onClosed: () => void;
}) {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  /** The networks turned the other way from how the sheet opened. */
  const [flipped, setFlipped] = useState<Network[]>([]);
  useEffect(() => setFlipped([]), [row, detailed]);
  const items = (row?.parts ?? []).flatMap((part) => {
    const trade = canTrade(part);
    return part.network && (trade || (part.total ?? 0) > 0) ? [{part, on: part.network, trade}] : [];
  });
  return (
    <Sheet visible={visible} title={displaySymbol(row?.symbol)} bare onClose={onClose} onClosed={onClosed}>
      <ScrollView showsVerticalScrollIndicator={false} bounces={false} style={styles.scroll}>
        <View style={styles.list}>
          {items.map(({part, on, trade}) => {
            const legs = mergeLegs(part.legs, protocolDisplayName);
            const open = legs.length > 0 && detailed !== flipped.includes(on);
            return (
              <View key={on} style={styles.card}>
                <Pressable
                  disabled={!trade}
                  accessibilityRole={trade ? 'button' : undefined}
                  style={({pressed}) => [styles.row, pressed && styles.pressed]}
                  onPress={() => {
                    onSelect(part);
                    onClose();
                  }}>
                  {/* The asset's own mark with the network's on its corner; the network is also read aloud. */}
                  <TokenIcon symbol={part.symbol} uri={part.icon} size={36} network={on} />
                  <Text
                    style={styles.name}
                    numberOfLines={1}
                    accessibilityLabel={t('mobile.home.asset_on_network', {symbol: displaySymbol(part.symbol), network: networkLabel(on, t)})}>
                    {displaySymbol(part.symbol)}
                  </Text>
                  {/* Its own target where there is something to open; else a part of the row. */}
                  <Pressable
                    style={styles.amounts}
                    hitSlop={10}
                    disabled={!legs.length}
                    accessibilityRole={legs.length ? 'button' : undefined}
                    accessibilityState={legs.length ? {expanded: open} : undefined}
                    onPress={() => setFlipped((f) => (f.includes(on) ? f.filter((n) => n !== on) : [...f, on]))}>
                    <Text {...FIT} style={[styles.total, !hidden && !part.total && styles.none]}>
                      {hidden ? (
                        MASK
                      ) : part.total == null ? (
                        '—'
                      ) : part.earned > 0 ? (
                        <>
                          <Amount v={fmtHolding(part.total - part.earned)} size={16} weight="600" />{' '}
                          <Text style={styles.earned}>
                            + <Amount v={fmtShort(part.earned)} size={13} color={styles.earned.color} weight="600" />
                          </Text>
                        </>
                      ) : (
                        <Amount v={fmtHolding(part.total)} size={16} weight="600" color={part.total ? undefined : styles.none.color} />
                      )}
                    </Text>
                  </Pressable>
                </Pressable>
                {open ? (
                  <View style={styles.legs}>
                    <Leg
                      icon={<TokenIcon symbol={part.symbol} uri={part.icon} size={20} />}
                      label={t('vault.balance')}
                      amount={part.free}
                      symbol={part.symbol}
                      hidden={hidden}
                      small
                    />
                    {legs.map((leg) => {
                      const earn = earnOf(part, leg);
                      return (
                        <PositionLeg
                          key={`${leg.protocol}-${leg.kind}`}
                          leg={leg}
                          symbol={part.symbol}
                          hidden={hidden}
                          small
                          onPress={
                            earn
                              ? () => {
                                  earn();
                                  onClose();
                                }
                              : undefined
                          }
                        />
                      );
                    })}
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      </ScrollView>
    </Sheet>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    // As PickerSheet's, which asks the same of the user.
    scroll: {flex: 1},
    list: {gap: 8, paddingBottom: 8},
    // A card for each network, a step off the sheet: `card` is the sheet's own colour.
    card: {backgroundColor: c.cardAlt, borderRadius: 16, overflow: 'hidden'},
    row: {flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingHorizontal: 22, paddingVertical: 12},
    pressed: {opacity: 0.6},
    name: {flex: 1, color: c.text, fontSize: 16, fontWeight: '600'},
    amounts: {flexShrink: 1, alignItems: 'flex-end'},
    total: {color: c.text, fontSize: 16, fontWeight: '600', fontVariant: ['tabular-nums']},
    // Nothing held there: the networks with some stand out.
    none: {color: c.subtext, fontWeight: '500'},
    earned: {color: c.success, fontSize: 13, fontWeight: '600'},
    // Its own panel inside the card, in the sheet's colour: its marks centred under the asset's, its
    // figures ending under the total.
    legs: {gap: 12, marginHorizontal: 12, marginBottom: 12, paddingVertical: 12, paddingLeft: 18, paddingRight: 10, borderRadius: 12, backgroundColor: c.card},
  });
