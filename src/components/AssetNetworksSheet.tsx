import React, {useEffect, useState} from 'react';
import {Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {SHEET_CARD_RADIUS} from '@/components/SheetCard';
import {Amount} from '@/components/Amount';
import {Leg, PositionLeg} from '@/components/AssetLeg';
import {MASK} from '@/components/HoldingRow';
import {Sheet} from '@/components/Sheet';
import {TokenIcon} from '@/components/TokenIcon';
import {mergeAssets, mergeLegs, placeToTrade} from '@/core/all-networks';
import {displaySymbol, fmtHolding, fmtShort} from '@/core/format';
import {networkLabel, useNetwork} from '@/core/network-store';
import {FIT} from '@/core/text-scale';
import {protocolDisplayName} from '@/core/protocols';
import type {HoldingData} from '@/vault/holding-rows';
import {useT} from '@/i18n';
import {useSheetStyles, useStyles, type Colors} from '@/theme';

/**
 * One asset on every network, in every wallet shown: what is held on each, tapped to trade it there. Where some of it earns,
 * the figure is "principal + earned"; tapped, it opens what makes it up under the row: the free balance,
 * then each position.
 *
 * `byWallet`, on Home: a wallet's on every network is one card, its total; tapped, Trade opens where the most of it is
 * ({placeToTrade}), and has the other networks to choose.
 */
export function AssetNetworksSheet({
  visible,
  row,
  hidden,
  byWallet = false,
  nameOf,
  canTrade,
  onSelect,
  earnOf,
  onClose,
  onClosed,
}: {
  visible: boolean;
  row: HoldingData | null;
  /** Mask every figure of the user's own. */
  hidden: boolean;
  byWallet?: boolean;
  /** Whose it is, where the rows are of several wallets. */
  nameOf?: (part: HoldingData) => string | undefined;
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
  const sheetStyles = useSheetStyles(makeStyles);
  /** The rows whose positions were closed: they are open from the start. */
  const [shut, setShut] = useState<string[]>([]);
  useEffect(() => setShut([]), [row]);
  const front = useNetwork((s) => s.network);
  const held = (row?.parts ?? []).flatMap((p) => (p.network ? [{...p, network: p.network}] : []));
  const items = (byWallet ? mergeAssets(held, (p) => String(p.wallet)) : held.map((p) => ({...p, parts: [p]}))).flatMap((part) => {
    const trade = placeToTrade(part.parts, canTrade, front);
    // Each position with the network it is on: its Earn page is that one's.
    const legs = part.parts.flatMap((at) => mergeLegs(at.legs, protocolDisplayName).map((leg) => ({leg, at})));
    return trade || (part.total ?? 0) > 0 ? [{part, on: byWallet ? undefined : part.network, id: `${part.wallet ?? ''}:${byWallet ? '' : part.network}`, trade, legs, whose: nameOf?.(part)}] : [];
  });
  return (
    <Sheet visible={visible} title={displaySymbol(row?.symbol)} bare onClose={onClose} onClosed={onClosed}>
      <ScrollView showsVerticalScrollIndicator={false} bounces={false} style={sheetStyles.scroll}>
        <View style={sheetStyles.list}>
          {items.map(({part, on, id, trade, legs, whose}) => {
            const open = legs.length > 0 && !shut.includes(id);
            return (
              <View key={id} style={sheetStyles.card}>
                <Pressable
                  disabled={!trade}
                  accessibilityRole={trade ? 'button' : undefined}
                  style={({pressed}) => [sheetStyles.row, pressed && sheetStyles.pressed]}
                  onPress={() => {
                    if (trade) onSelect(trade);
                    onClose();
                  }}>
                  {/* The asset's own mark with the network's on its corner; the network is also read aloud. */}
                  <TokenIcon symbol={part.symbol} uri={part.icon} size={36} network={on} />
                  <View style={sheetStyles.names}>
                    <Text
                      style={sheetStyles.name}
                      numberOfLines={1}
                      accessibilityLabel={on && t('mobile.home.asset_on_network', {symbol: displaySymbol(part.symbol), network: networkLabel(on, t)})}>
                      {displaySymbol(part.symbol)}
                    </Text>
                    {whose ? (
                      <Text style={sheetStyles.whose} numberOfLines={1}>
                        {whose}
                      </Text>
                    ) : null}
                  </View>
                  {/* Its own target where there is something to open; else a part of the row. */}
                  <Pressable
                    style={sheetStyles.amounts}
                    hitSlop={10}
                    disabled={!legs.length}
                    accessibilityRole={legs.length ? 'button' : undefined}
                    accessibilityState={legs.length ? {expanded: open} : undefined}
                    onPress={() => setShut((f) => (f.includes(id) ? f.filter((n) => n !== id) : [...f, id]))}>
                    <Text {...FIT} style={[sheetStyles.total, !hidden && !part.total && sheetStyles.none]}>
                      {hidden ? (
                        MASK
                      ) : part.total == null ? (
                        '—'
                      ) : part.earned > 0 ? (
                        <>
                          <Amount v={fmtHolding(part.total - part.earned)} size={16} weight="600" />{' '}
                          <Text style={sheetStyles.earned}>
                            + <Amount v={fmtShort(part.earned)} size={13} color={sheetStyles.earned.color} weight="600" />
                          </Text>
                        </>
                      ) : (
                        <Amount v={fmtHolding(part.total)} size={16} weight="600" color={part.total ? undefined : sheetStyles.none.color} />
                      )}
                    </Text>
                  </Pressable>
                </Pressable>
                {open ? (
                  <View style={sheetStyles.legs}>
                    <Leg
                      icon={<TokenIcon symbol={part.symbol} uri={part.icon} size={20} />}
                      label={t('vault.balance')}
                      amount={part.free}
                      symbol={part.symbol}
                      hidden={hidden}
                      small
                    />
                    {legs.map(({leg, at}) => {
                      const earn = earnOf(at, leg);
                      return (
                        <PositionLeg
                          key={`${at.network}-${leg.protocol}-${leg.kind}`}
                          where={on || !at.network ? undefined : networkLabel(at.network, t)}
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
    // A card for each network or wallet.
    card: {backgroundColor: c.card, borderRadius: SHEET_CARD_RADIUS, overflow: 'hidden'},
    row: {flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingHorizontal: 22, paddingVertical: 12},
    pressed: {opacity: 0.6},
    names: {flex: 1, gap: 2},
    name: {color: c.text, fontSize: 16, fontWeight: '600'},
    whose: {color: c.subtext, fontSize: 13},
    amounts: {flexShrink: 1, alignItems: 'flex-end'},
    total: {color: c.text, fontSize: 16, fontWeight: '600', fontVariant: ['tabular-nums']},
    // Nothing held there: the networks with some stand out.
    none: {color: c.subtext, fontWeight: '500'},
    earned: {color: c.success, fontSize: 13, fontWeight: '600'},
    // Its own panel inside the card, a step off it: its marks centred under the asset's, its
    // figures ending under the total.
    legs: {gap: 12, marginHorizontal: 12, marginBottom: 12, paddingVertical: 12, paddingLeft: 18, paddingRight: 10, borderRadius: 8, backgroundColor: c.cardAlt},
  });
