import React, {useMemo, useState} from 'react';
import {StyleSheet, Text, View} from 'react-native';
import Svg, {Circle, Line} from 'react-native-svg';
import {TokenIcon} from '@/components/TokenIcon';
import {fmtValue} from '@/core/prices';
import {displaySymbol} from '@/core/format';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';

export type PieSlice = {symbol: string; icon?: string; usd: number};
export type PieMode = 'circle' | 'list';

/** Below this share an asset is not a slice of its own: it goes into Others. */
const OTHERS_BELOW = 0.01;
const OTHERS = '__others__';

// Two decimals, and a floor rather than a rounded-away zero: a real holding that works out to a
// hundredth of a percent or less still says it is there ("< 0.01%"), never "0.00%".
const fmtPct = (p: number): string => (p > 0 && p < 0.01 ? '< 0.01%' : `${p.toFixed(2)}%`);

/**
 * Colours for the segments, in order of the largest holding down. Others is always the neutral grey
 * at the end, so it never reads as an asset of its own.
 */
const PALETTE = ['#3b82f6', '#22c55e', '#f59e0b', '#ef4444', '#a855f7', '#06b6d4', '#ec4899', '#84cc16', '#fb7185', '#14b8a6', '#eab308', '#8b5cf6'];
const OTHERS_COLOR = '#8E8E93';

type Seg = {key: string; symbol: string; icon?: string; usd: number; frac: number; offset: number; color: string; count: number};

/** The holdings as segments: largest first, everything under {OTHERS_BELOW} as one Others. */
function useSegments(slices: PieSlice[], total: number): Seg[] {
  return useMemo(() => {
    const denom = total > 0 ? total : 1;
    const sorted = [...slices].filter((s) => s.usd > 0).sort((a, b) => b.usd - a.usd);
    const main = sorted.filter((s) => s.usd / denom >= OTHERS_BELOW);
    const rest = sorted.filter((s) => s.usd / denom < OTHERS_BELOW);
    const rows: Omit<Seg, 'frac' | 'offset'>[] = main.map((s, i) => ({
      key: s.symbol,
      symbol: s.symbol,
      icon: s.icon,
      usd: s.usd,
      color: PALETTE[i % PALETTE.length],
      count: 1,
    }));
    if (rest.length) rows.push({key: OTHERS, symbol: OTHERS, usd: rest.reduce((n, s) => n + s.usd, 0), color: OTHERS_COLOR, count: rest.length});
    let cum = 0;
    return rows.map((r) => {
      const frac = Math.max(0, r.usd / denom);
      const seg = {...r, frac, offset: cum};
      cum += frac;
      return seg;
    });
  }, [slices, total]);
}

/**
 * A holdings distribution, as a ring or as a list.
 *
 * Every asset under {OTHERS_BELOW} of the total is one Others slice, so neither carries a tail of
 * dust. The ring names each slice BESIDE it — its name and share against the middle of its arc, on
 * the side the arc is on — so nothing has to be matched by colour against a legend.
 * The list is the same slices as rows, each with a bar in its colour as long as its share.
 */
export function PortfolioPie({slices, total, mode = 'circle'}: {slices: PieSlice[]; total: number; mode?: PieMode}) {
  const segs = useSegments(slices, total);
  // The ring leaves Others out — no arc, no label — so it shows the assets that matter; the sliver
  // they would fill stays the bare track. The list keeps it as its last row.
  const ringSegs = useMemo(() => segs.filter((s) => s.key !== OTHERS), [segs]);
  return mode === 'list' ? <PieList segs={segs} /> : <PieRing segs={ringSegs} total={total} />;
}

function useSegName() {
  const {t} = useT();
  return (s: Seg) => (s.key === OTHERS ? t('mobile.trade.others') : displaySymbol(s.symbol));
}

function SegIcon({seg, size}: {seg: Seg; size: number}) {
  const styles = useStyles(makeStyles);
  if (seg.key !== OTHERS) return <TokenIcon symbol={seg.symbol} size={size} uri={seg.icon} />;
  return (
    <View style={[styles.othersDot, {width: size, height: size, borderRadius: size / 2}]}>
      <Text style={styles.othersDotText}>{seg.count}</Text>
    </View>
  );
}

// --- Ring ------------------------------------------------------------------------------------

const RING_R = 66; // to the middle of the stroke
const RING_SW = 22;
const LABEL_H = 34; // two lines: name, share under it
const LABEL_GAP = 4;
/** The share line's middle, below the label's: where the line from the arc meets it. */
const LABEL_LINE_DY = 9;
/** How far past the ring's outer edge a label starts: room for the line to it. */
const LABEL_OUT = 24;

type Placed = {seg: Seg; side: 1 | -1; a: number; x: number; y: number};

/**
 * Where each label goes: beside its own arc, at the arc's middle angle, just past the ring — on the
 * right half reading outwards from there, on the left half ending there. Labels on one side are then
 * spread apart top to bottom so none overlap; a label nudged off its angle keeps its x on the ring's
 * curve at its new height, so it still sits against the ring rather than floating.
 */
function placeLabels(segs: Seg[], cx: number, cy: number, height: number): Placed[] {
  const out = RING_R + RING_SW / 2 + LABEL_OUT;
  const raw = segs
    .filter((s) => s.frac > 0)
    .map((seg) => {
      const a = (seg.offset + seg.frac / 2) * 2 * Math.PI - Math.PI / 2;
      const side: 1 | -1 = Math.cos(a) >= 0 ? 1 : -1;
      return {seg, side, a, x: 0, y: cy + out * Math.sin(a)};
    });
  for (const side of [1, -1] as const) {
    const col = raw.filter((p) => p.side === side).sort((x, y) => x.y - y.y);
    const step = LABEL_H + LABEL_GAP;
    for (let i = 0; i < col.length; i++) {
      const min = i === 0 ? LABEL_H / 2 : col[i - 1].y + step;
      if (col[i].y < min) col[i].y = min;
    }
    for (let i = col.length - 1; i >= 0; i--) {
      const max = i === col.length - 1 ? height - LABEL_H / 2 : col[i + 1].y - step;
      if (col[i].y > max) col[i].y = max;
    }
  }
  // x from y: on the circle of radius `out`, or level with the ring's edge above and below it.
  for (const p of raw) {
    const dy = Math.min(Math.abs(p.y - cy), out);
    p.x = cx + p.side * Math.sqrt(out * out - dy * dy);
  }
  return raw;
}

function PieRing({segs, total}: {segs: Seg[]; total: number}) {
  const c = useColors();
  const styles = useStyles(makeStyles);
  const name = useSegName();
  const [width, setWidth] = useState(0);

  // Tall enough for the ring and for every label on its busier side.
  const right = segs.filter((s) => s.frac > 0 && Math.cos((s.offset + s.frac / 2) * 2 * Math.PI - Math.PI / 2) >= 0).length;
  const perSide = Math.max(right, segs.filter((s) => s.frac > 0).length - right);
  const height = Math.max(2 * (RING_R + RING_SW / 2 + LABEL_OUT) + LABEL_H + 8, perSide * (LABEL_H + LABEL_GAP) + 8);
  const cx = width / 2;
  const cy = height / 2;
  const C = 2 * Math.PI * RING_R;
  // A hair of ground between segments, so neighbours read as two; none when one slice is the whole.
  const GAP = segs.length > 1 ? 2.5 : 0;
  const placed = width ? placeLabels(segs, cx, cy, height) : [];

  return (
    <View style={{height}} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {width ? (
        <>
          <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
            <Circle cx={cx} cy={cy} r={RING_R} stroke={c.border} strokeWidth={RING_SW} fill="none" />
            {segs.map((seg) => {
              if (seg.frac <= 0) return null;
              const len = Math.max(0.5, C * seg.frac - GAP);
              return (
                <Circle
                  key={seg.key}
                  cx={cx}
                  cy={cy}
                  r={RING_R}
                  stroke={seg.color}
                  strokeWidth={RING_SW}
                  fill="none"
                  strokeDasharray={`${len} ${C - len}`}
                  strokeDashoffset={-C * seg.offset}
                  transform={`rotate(-90 ${cx} ${cy})`}
                />
              );
            })}
            {/* A straight line from the middle of each arc to its label's share. */}
            {placed.map((p) => (
              <Line
                key={p.seg.key}
                x1={cx + (RING_R + RING_SW / 2 + 2) * Math.cos(p.a)}
                y1={cy + (RING_R + RING_SW / 2 + 2) * Math.sin(p.a)}
                x2={p.x - p.side * 3}
                y2={p.y + LABEL_LINE_DY}
                stroke={p.seg.color}
                strokeWidth={1.25}
              />
            ))}
          </Svg>
          <View
            style={[styles.ringCenter, {left: cx - RING_R + RING_SW / 2, top: cy - RING_R + RING_SW / 2, width: 2 * RING_R - RING_SW, height: 2 * RING_R - RING_SW}]}
            pointerEvents="none">
            <Text style={styles.centerVal} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5}>
              {fmtValue(total)}
            </Text>
          </View>
          {placed.map((p) => (
            <View
              key={p.seg.key}
              pointerEvents="none"
              style={[
                styles.label,
                {top: p.y - LABEL_H / 2},
                p.side === 1 ? {left: p.x, right: 0} : {left: 0, right: width - p.x, alignItems: 'flex-end'},
              ]}>
              {/* The name on its own line, the share under it in the slice's colour; the line from the
                  arc meets the share. */}
              <Text style={[styles.labelName, p.side === -1 && styles.textEnd]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                {name(p.seg)}
              </Text>
              <Text style={[styles.labelPct, {color: p.seg.color}, p.side === -1 && styles.textEnd]} numberOfLines={1}>
                {fmtPct(p.seg.frac * 100)}
              </Text>
            </View>
          ))}
        </>
      ) : null}
    </View>
  );
}

// --- List ------------------------------------------------------------------------------------

function PieList({segs}: {segs: Seg[]}) {
  const styles = useStyles(makeStyles);
  const name = useSegName();
  return (
    <View style={styles.legend}>
      {segs.map((s) => (
        <View key={s.key} style={styles.row}>
          <View style={styles.rowTop}>
            <SegIcon seg={s} size={24} />
            <Text style={styles.sym} numberOfLines={1}>
              {name(s)}
            </Text>
            <Text style={[styles.pct, {color: s.color}]}>{fmtPct(s.frac * 100)}</Text>
            <Text style={styles.val}>{fmtValue(s.usd)}</Text>
          </View>
          {/* The slice laid flat: its colour and its share. */}
          <View style={styles.track}>
            <View style={[styles.bar, {backgroundColor: s.color, width: `${Math.max(1.5, s.frac * 100)}%`}]} />
          </View>
        </View>
      ))}
    </View>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    ringCenter: {position: 'absolute', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8},
    centerVal: {color: c.text, fontSize: 17, fontWeight: '800', fontVariant: ['tabular-nums']},
    // Fixed line heights, so the share's middle is exactly LABEL_LINE_DY below the label's middle.
    label: {position: 'absolute', height: LABEL_H},
    textEnd: {textAlign: 'right'},
    labelName: {height: 18, lineHeight: 18, color: c.text, fontSize: 13, fontWeight: '700'},
    labelPct: {height: 16, lineHeight: 16, fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums']},
    othersDot: {backgroundColor: OTHERS_COLOR, alignItems: 'center', justifyContent: 'center'},
    othersDotText: {color: '#FFFFFF', fontSize: 11, fontWeight: '800'},
    legend: {alignSelf: 'stretch', gap: 4},
    row: {gap: 8, paddingVertical: 8},
    rowTop: {flexDirection: 'row', alignItems: 'center', gap: 10},
    sym: {color: c.text, fontSize: 15, fontWeight: '600', flex: 1},
    pct: {fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'], width: 68, textAlign: 'right'},
    val: {color: c.text, fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'], minWidth: 72, textAlign: 'right'},
    track: {height: 4, borderRadius: 2, backgroundColor: c.neutralSoft, marginLeft: 34, overflow: 'hidden'},
    bar: {height: 4, borderRadius: 2},
  });
