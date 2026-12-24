import type {RiskConfig, RiskField} from '@/vault/risk';
import {NO_LIMIT} from '@/vault/capabilities';

type T = (key: string, params?: Record<string, string | number>) => string;

/** Each risk field's name; its explanation is the same key with `_hint`. */
export const RISK_TITLE = {
  timelock: 'mobile.vault.change_timelock',
  sendDailyAllowance: 'mobile.vault.send_daily_allowance',
  marketTradeDailyLossAllowance: 'mobile.vault.market_trade_loss_allowance',
} as const satisfies Record<RiskField, string>;

/**
 * From vault 1.1.0 the loss limit covers bridges as well as market trades, and its explanations say
 * so; `bridges` is whether the vault in front is on that release.
 */
const LOSS_1_1 = 'mobile.vault.daily_loss_allowance';

/** Why a risk field matters, opened from the info button beside its title. */
export function riskWhyKey(field: RiskField, bridges = false): string {
  if (field === 'marketTradeDailyLossAllowance' && bridges) return `${LOSS_1_1}_why`;
  return `${RISK_TITLE[field]}_why`;
}

/**
 * The explanation under a risk field. Every number is bounded; an allowance's 0 is {riskZeroHintKey}.
 * `open`: the vault is on 1.1.1 or later, where the timelock may be none and an allowance no limit.
 */
export function riskHintKey(field: RiskField, bridges = false, open = false): string {
  if (open) {
    if (field === 'timelock') return 'mobile.vault.change_timelock_open_hint';
    return field === 'sendDailyAllowance' ? 'mobile.vault.send_daily_allowance_open_hint' : 'mobile.vault.daily_loss_allowance_open_hint';
  }
  if (field === 'marketTradeDailyLossAllowance') return bridges ? `${LOSS_1_1}_hint` : `${RISK_TITLE[field]}_hint`;
  return field === 'timelock' ? 'mobile.vault.change_timelock_bounded_hint' : 'mobile.vault.send_daily_allowance_bounded_hint';
}

/** What 0 does to an allowance, shown where the vault accepts 0. */
export function riskZeroHintKey(field: RiskField, bridges = false): string | null {
  if (field === 'sendDailyAllowance') return 'mobile.vault.send_allowance_zero_hint';
  if (field === 'marketTradeDailyLossAllowance') return bridges ? `${LOSS_1_1}_zero_hint` : 'mobile.vault.market_trade_allowance_zero_hint';
  return null;
}

const HOUR = 3600n;
const DAY = 86400n;

/** A timelock as a person would say it: none, whole days when it is days, minutes under an hour, otherwise hours. */
export function fmtDuration(s: bigint, t: T): string {
  if (s === 0n) return t('vault.none');
  if (s === DAY) return t('mobile.vault.duration_day');
  if (s % DAY === 0n) return t('mobile.vault.duration_days', {n: Number(s / DAY)});
  if (s === 60n) return t('mobile.vault.duration_minute');
  if (s < HOUR && s % 60n === 0n) return t('mobile.vault.duration_minutes', {n: Number(s / 60n)});
  const h = Number(s) / Number(HOUR);
  return t('mobile.vault.duration_hours', {n: Number.isInteger(h) ? h : Number(h.toFixed(2))});
}

/**
 * How long something waits out the timelock: as {fmtDuration}, but "At once" for none — a vault
 * from 1.1.1 (deployed as 1.2.0) starts with no timelock, and "Payee after: None" read as never.
 */
export function fmtWait(s: bigint, t: T): string {
  return s === 0n ? t('mobile.vault.no_wait') : fmtDuration(s, t);
}

/** The send cap, whole USD a day. 0 turns regular sends off, and reads just "Off". */
export function fmtAllowance(v: bigint, t: T): string {
  if (v === NO_LIMIT) return t('mobile.vault.no_limit');
  return v === 0n ? t('mobile.vault.protection_off') : `$${Number(v).toLocaleString()}`;
}

/** The daily loss cap, whole USD. 0 turns market trading (and, from 1.1.0, bridging) off. */
export function fmtLossAllowance(v: bigint, t: T): string {
  return fmtAllowance(v, t);
}

export function fmtRiskValue(field: RiskField, v: bigint, t: T): string {
  if (field === 'timelock') return fmtDuration(v, t);
  if (field === 'marketTradeDailyLossAllowance') return fmtLossAllowance(v, t);
  return fmtAllowance(v, t);
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * What is left, to the second: "2 days 03:12:45", or "03:12:45" inside the last day. Null once it
 * has run out.
 */
export function fmtCountdown(leftSeconds: number, t: T): string | null {
  if (leftSeconds <= 0) return null;
  const days = Math.floor(leftSeconds / 86_400);
  const clock = `${pad(Math.floor((leftSeconds % 86_400) / 3600))}:${pad(Math.floor((leftSeconds % 3600) / 60))}:${pad(leftSeconds % 60)}`;
  return days > 0 ? `${t('mobile.vault.duration_days', {n: days})} ${clock}` : clock;
}

/** "Pending: 48 hours · applies on 18/10/2026" for a loosening still waiting, else undefined. */
export function fmtPending(field: RiskField, risk: RiskConfig | null, t: T): string | undefined {
  const p = risk?.pending[field];
  if (!p) return undefined;
  const when = t('mobile.vault.on_date', {date: new Date(Number(p.at) * 1000).toLocaleDateString()});
  return `${t('mobile.vault.pending_timelock')}: ${fmtRiskValue(field, p.value, t)} · ${t('mobile.vault.applies', {when})}`;
}
