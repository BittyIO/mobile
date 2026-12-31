import React, {useMemo, useState} from 'react';
import {ActivityIndicator, ScrollView, StyleSheet, Text, View} from 'react-native';
import Svg, {Circle, Line, Path} from 'react-native-svg';
import {Amount} from '@/components/Amount';
import {Leg, PositionLeg} from '@/components/AssetLeg';
import {HoldingRow, MASK} from '@/components/HoldingRow';
import {Sheet} from '@/components/Sheet';
import {SheetCard} from '@/components/SheetCard';
import {TokenIcon} from '@/components/TokenIcon';
import {mergeLegs} from '@/core/all-networks';
import type {Network} from '@/core/chain';
import {displaySymbol, fmtNum} from '@/core/format';
import {protocolDisplayName} from '@/core/protocols';
import type {HoldingData} from '@/vault/holding-rows';
import type {MarketStat} from '@/vault/useMarketStats';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';

/** Eye (visible) / eye-off (hidden) toggle icon. */
export function EyeIcon({off, color, size = 20}: {off: boolean; color: string; size?: number}) {
  const c = {stroke: color, strokeWidth: 1.8, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const};
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {off ? (
        <>
          <Path d="M9.9 5.1A10.4 10.4 0 0 1 12 5c6 0 10 7 10 7a18.5 18.5 0 0 1-2.4 3.3M6.6 6.6A18.6 18.6 0 0 0 2 12s4 7 10 7a10.3 10.3 0 0 0 4.3-.9" {...c} />
          <Path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" {...c} />
          <Line x1={3} y1={3} x2={21} y2={21} {...c} />
        </>
      ) : (
        <>
          <Path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7z" {...c} />
          <Circle cx={12} cy={12} r={3} {...c} />
        </>
      )}
    </Svg>
  );
}

const fmt = fmtNum;

type Row = HoldingData;
/** Where a position's Earn page is: its network put in front, then the page. */
type EarnOf = (row: Row, leg: Row['legs'][number]) => {prepare: () => void; open: () => void} | null;

type AssetListProps = {
  rows: Row[];
  /** The network of a row that names none of its own. */
  network: Network;
  /** Said above the rows, quietly. */
  loading: boolean;
  /** The eye above the total is off: every figure that is the user's own is masked. */
  hidden: boolean;
  /** Day change and market cap of an asset — see {useMarketStats}. */
  statOf: (symbol: string) => MarketStat | undefined;
  onTrade: (row: Row) => (() => void) | null;
  /** See {AssetRow}. */
  onDetails: (row: Row) => void;
  earnOf: EarnOf;
  /** What a row could earn, or does, as said on it, and where that opens. */
  offerOf?: (row: Row) => string | null;
  onOffer?: (row: Row) => void;
};

/** The assets card for one category: its rows, or the loading / empty state. */
export const AssetList = React.memo(function AssetList({
  rows,
  network,
  loading,
  hidden,
  onTrade,
  onDetails,
  earnOf,
  statOf,
  offerOf,
  onOffer,
}: AssetListProps) {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const c = useColors();

  return (
    <View style={styles.listCard}>
      {loading ? (
        <ActivityIndicator color={c.accent} style={{paddingVertical: 20}} />
      ) : rows.length === 0 ? (
        <Text style={styles.note}>{t('vault.no_assets')}</Text>
      ) : (
        <View style={styles.list}>
          {rows.map((r, i) => (
            <AssetRow
              key={r.parts ? `all:${displaySymbol(r.symbol)}` : `${r.network ?? network}:${r.address}`}
              row={r}
              first={i === 0}
              hidden={hidden}
              onTrade={onTrade(r)}
              onDetails={onDetails}
              earnOf={earnOf}
              stat={statOf(r.symbol)}
              offer={offerOf?.(r) ?? null}
              onOffer={onOffer}
            />
          ))}
        </View>
      )}
    </View>
  );
}, sameList);

/**
 * Whether a list would draw the same again: the Overview renders each time one of its many reads lands,
 * and most of those change no row. The rows are built afresh each time, so they are compared one by one,
 * and `statOf` by what it says of them.
 */
function sameList(a: AssetListProps, b: AssetListProps): boolean {
  return (
    a.network === b.network &&
    a.loading === b.loading &&
    a.hidden === b.hidden &&
    a.onTrade === b.onTrade &&
    a.onDetails === b.onDetails &&
    a.earnOf === b.earnOf &&
    a.onOffer === b.onOffer &&
    a.rows.length === b.rows.length &&
    a.rows.every((r, i) => r === b.rows[i] && a.statOf(r.symbol) === b.statOf(r.symbol) && a.offerOf?.(r) === b.offerOf?.(r))
  );
}

/**
 * One asset: the name with the unit price under it, and at the right the balance (principal +
 * earned in green when yield has accrued) with the holding's value under it.
 *
 * A row whose balance is spread across a yield or lending position opens on tap to show where each
 * part of it sits. The total on the right is the sum of all three, which answers "how much do I
 * have" but not "how much can I spend right now" — that is what the breakdown is for, and it is
 * hidden until asked for so the common single-source row stays one line.
 */
function AssetRow({
  row,
  first,
  hidden,
  onTrade,
  onDetails,
  earnOf,
  stat,
  offer,
  onOffer,
}: {
  row: Row;
  first: boolean;
  /** Mask the balance and its value. The unit price under the ticker is market data and stays. */
  hidden: boolean;
  /** Null when this asset has nothing to trade against, which leaves the name inert. */
  onTrade: (() => void) | null;
  /** Opens where an asset of every network is held and earns (AssetNetworksSheet). */
  onDetails: (row: Row) => void;
  /** The Earn page of one of its positions. */
  earnOf: EarnOf;
  /** This asset's figures, absent while they load and for anything the catalog has no id for. */
  stat: MarketStat | undefined;
  offer: string | null;
  onOffer?: (row: Row) => void;
}) {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const [open, setOpen] = useState(false);
  const afterClose = React.useRef<(() => void) | null>(null);
  // What it earns in. With nothing there is nothing to break down: the amount is no target of its own.
  const legs = useMemo(() => mergeLegs(row.legs, protocolDisplayName), [row.legs]);
  const splittable = legs.length > 0 && (row.total == null || row.total > 0);

  return (
    <>
      <HoldingRow
        symbol={row.symbol}
        icon={row.icon}
        price={row.price}
        change24h={row.change24h ?? stat?.change24h}
        total={row.total}
        earned={row.earned}
        usd={row.usd}
        hidden={hidden}
        first={first}
        offer={offer && onOffer ? {label: offer, onPress: () => onOffer(row)} : null}
        onPress={() => onTrade?.()}
        // A row of every network opens the sheet of its networks, the positions open, were it held on
        // only one and earning nothing; one network's row, its own.
        onAmountPress={row.parts ? ((row.total ?? 0) > 0 ? () => onDetails(row) : undefined) : splittable ? () => setOpen(true) : undefined}
      />
      {/* Where the total sits — free balance, then each position — in a sheet rather than opened
          under the row: the list keeps its shape, and the breakdown has room for its own lines. */}
      {/* Amounts only: the value is on the row already. The total sits where the ✕ would — the
          sheet is read and dismissed by the backdrop or a swipe, so it needs no close control. */}
      <Sheet
        visible={open}
        title={displaySymbol(row.symbol)}
        onClose={() => setOpen(false)}
        onClosed={() => {
          const then = afterClose.current;
          afterClose.current = null;
          then?.();
        }}
        height={150 + (legs.length + 1) * 52}
        right={
          <Text style={styles.legHeadAmt}>
            {hidden ? MASK : row.total == null ? '—' : <Amount v={fmt(row.total)} size={17} weight="700" />} {displaySymbol(row.symbol)}
          </Text>
        }>
        <ScrollView showsVerticalScrollIndicator={false} bounces={false} contentContainerStyle={styles.legsSheet}>
          <SheetCard style={styles.legsCard}>
          {/* Balance first: it is the part that can be spent without unwinding anything. Each
              position after it under its protocol's mark, so where the money sits is seen. */}
          <Leg
            label={t('vault.balance')}
            icon={<TokenIcon symbol={row.symbol} uri={row.icon} size={28} />}
            amount={row.free}
            symbol={row.symbol}
            hidden={hidden}
          />
          {legs.map((leg) => {
            const earn = earnOf(row, leg);
            return (
              <PositionLeg
                key={`${leg.protocol}-${leg.kind}`}
                leg={leg}
                symbol={row.symbol}
                hidden={hidden}
                onPress={
                  earn
                    ? () => {
                        afterClose.current = earn.open;
                        setOpen(false);
                      }
                    : undefined
                }
              />
            );
          })}
          </SheetCard>
        </ScrollView>
      </Sheet>
    </>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    note: {color: c.subtext, fontSize: 13, paddingVertical: 8},
    listCard: {backgroundColor: c.card, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 4},
    list: {gap: 0},
    legsSheet: {paddingBottom: 8},
    legsCard: {gap: 16},
    legHeadAmt: {color: c.text, fontSize: 17, fontWeight: '700'},
  });
