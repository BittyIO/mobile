import React, {useEffect, useRef, useState} from 'react';
import {Animated, Easing, StyleSheet, Text, View} from 'react-native';
import {OptionRow, SettingsGroup, SettingsRow} from '@/components/SettingsRow';
import {Sheet} from '@/components/Sheet';
import {useVaultGate} from '@/vault/gate';
import {useNetwork} from '@/core/network-store';
import {isTronNetwork} from '@/core/chain';
import {isOpenRiskVersion, takesShortDelay} from '@/vault/risk';
import {versionAtLeast} from '@/vault/capabilities';
import {BRIDGE_SINCE} from '@/vault/bridge';
import {useStyles, type Colors} from '@/theme';
import {GuardShield} from '@/components/GuardShield';
import {RISK_TITLE, fmtRiskValue, riskHintKey, riskWhyKey} from '@/components/riskFormat';
import {GUARD_LEVEL_LIST, TRIAL_VALUES, guardShieldOf, guardValuesFor, type GuardLevel, type GuardValues} from '@/core/new-vault-defaults';
import {useT} from '@/i18n';

export type GuardChoice = GuardLevel | 'trial' | 'custom';

/**
 * The Guard levels as choices, each with its shield, on Guard › Guard level (with Custom).
 *
 * From vault {SHORT_DELAY_SINCE}, "Try it" sits between None and Low: a 1-minute delay
 * ({TRIAL_VALUES}), so a first look at the delay is not a day's commitment. Chosen, it shows its
 * values like any level, and nothing more.
 */
export function GuardLevelRows({
  selected,
  onSelect,
  onCustom,
  custom,
  disabled,
  loading,
}: {
  selected: GuardChoice | null;
  onSelect: (choice: GuardChoice) => void;
  /** Custom opens its own page instead of being chosen here. */
  onCustom?: () => void;
  /** Offer Custom, its shield the one `custom` earns. */
  custom?: GuardValues;
  disabled?: boolean;
  /** The choice being written: a spinner in place of its mark. */
  loading?: GuardChoice | null;
}) {
  const {t} = useT();
  // A vault before 1.1.1 refuses a 0 timelock, so None is not offered on it. Highest ($0 limits,
  // taken from 1.0.5) is offered on Tron's older vaults; elsewhere only from 1.1.1.
  const version = useVaultGate().vaultVersion;
  const open = isOpenRiskVersion(version);
  const tron = isTronNetwork(useNetwork((s) => s.network));
  const levels: GuardChoice[] = open ? [...GUARD_LEVEL_LIST] : GUARD_LEVEL_LIST.filter((l) => l !== 0 && (l !== 4 || tron));
  // Try it after None, where a first-timer starts.
  if (takesShortDelay(version)) levels.splice(levels.indexOf(0) + 1, 0, 'trial');
  const choices: GuardChoice[] = custom ? [...levels, 'custom'] : levels;
  const valuesOf = (l: GuardChoice): GuardValues => (l === 'custom' ? custom! : l === 'trial' ? TRIAL_VALUES : guardValuesFor(l, open));
  return (
    <>
      {choices.map((l, i) => (
        <OptionRow
          key={String(l)}
          leading={<GuardShield level={guardShieldOf(valuesOf(l))} trial={l === 'trial'} size={30} />}
          title={t(`mobile.vault.guard_level_${l}`)}
          // The security delay beside the name; the panel under the chosen level has the two limits.
          // Who each level is for, beside its name — Highest is for earning only.
          titleNote={t(`mobile.vault.guard_level_${l}_for`)}
          // The chosen level shows what it sets, under its name.
          below={
            <Expand open={selected === l}>
              <LevelValues values={valuesOf(l)} />
            </Expand>
          }
          // Under the title, past the 30-point shield and the row's 12-point gap.
          belowIndent={42}
          checked={selected === l}
          loading={loading === l}
          disabled={disabled}
          onPress={() => (l === 'custom' && onCustom ? onCustom() : onSelect(l))}
          last={i === choices.length - 1}
        />
      ))}
    </>
  );
}

/**
 * Opens and closes its content by animating its height (and fading it), measured off the content's
 * natural size, so a level's values slide in under it when chosen and away when another is.
 */
function Expand({open, children}: {open: boolean; children: React.ReactNode}) {
  const [h, setH] = useState(0);
  const anim = useRef(new Animated.Value(open ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(anim, {toValue: open ? 1 : 0, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: false}).start();
  }, [open, anim]);
  return (
    <Animated.View style={{height: anim.interpolate({inputRange: [0, 1], outputRange: [0, h]}), opacity: anim, overflow: 'hidden'}}>
      <View style={expandStyles.measure} onLayout={(e) => setH(e.nativeEvent.layout.height)}>
        {children}
      </View>
    </Animated.View>
  );
}

const expandStyles = StyleSheet.create({measure: {position: 'absolute', top: 0, left: 0, right: 0}});

/**
 * A security delay as "7 days" with the number in blue: minutes under an hour (Try it's 1), hours for
 * an odd custom one; none is 0 days.
 */
function DelayDays({seconds}: {seconds: bigint}) {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const days = seconds % 86_400n === 0n;
  const minutes = !days && seconds < 3600n && seconds % 60n === 0n;
  const n = days ? Number(seconds / 86_400n) : minutes ? Number(seconds / 60n) : Number((Number(seconds) / 3600).toFixed(2));
  // The unit's own wording around the number, so each language keeps its order ("7 days", "7 天").
  const MARK = '\u0001';
  // One is said on its own ("1 minute", "1 day"): its number still in blue.
  const key = days ? (n === 1 ? 'mobile.vault.duration_day' : 'mobile.vault.duration_days') : minutes ? (n === 1 ? 'mobile.vault.duration_minute' : 'mobile.vault.duration_minutes') : 'mobile.vault.duration_hours';
  const said = t(key, {n: MARK});
  const [before, after = ''] = (said.includes(MARK) ? said : said.replace('1', MARK)).split(MARK);
  return (
    <>
      {before}
      <Text style={styles.delayNum}>{n}</Text>
      {after}
    </>
  );
}

/** A level's security delay and both daily limits, as lines under its name. */
function LevelValues({values}: {values: GuardValues}) {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.values}>
      {FIELDS.map(({field}) => (
        <View key={field} style={styles.valueLine}>
          <Text style={styles.valueLabel} numberOfLines={2}>
            {field === 'marketTradeDailyLossAllowance'
              ? // Said as what it governs: at $0 trading and bridging are off; above, it is their slippage.
                t(values[field] === 0n ? 'mobile.vault.guard_trading_bridging' : 'mobile.vault.guard_market_slippage')
              : t(RISK_TITLE[field])}
          </Text>
          <Text style={styles.valueText}>
            {field === 'timelock' ? <DelayDays seconds={values.timelock} /> : fmtRiskValue(field, values[field], t)}
          </Text>
        </View>
      ))}
    </View>
  );
}

type Field = keyof GuardValues;
const FIELDS: {field: Field; icon: 'timelock' | 'sendNew' | 'dailyLimit'}[] = [
  {field: 'timelock', icon: 'timelock'},
  {field: 'sendDailyAllowance', icon: 'sendNew'},
  {field: 'marketTradeDailyLossAllowance', icon: 'dailyLimit'},
];

/**
 * What a level sets: the timelock and both daily limits, each with an ⓘ explaining it as its own page
 * does. With `onEdit` (Custom) each row opens a choice.
 */
export function GuardParams({values, onEdit}: {values: GuardValues; onEdit?: (field: Field) => void}) {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const version = useVaultGate().vaultVersion;
  const open = isOpenRiskVersion(version);
  const bridges = versionAtLeast(version, BRIDGE_SINCE);
  const [about, setAbout] = useState<Field | null>(null);
  return (
    <>
      <Sheet visible={about !== null} title={about ? t(RISK_TITLE[about]) : ''} onClose={() => setAbout(null)}>
        {about ? (
          <View style={styles.about}>
            <Text style={styles.aboutText}>{t(riskWhyKey(about, bridges))}</Text>
            <Text style={styles.aboutSub}>{t(riskHintKey(about, bridges, open))}</Text>
          </View>
        ) : null}
      </Sheet>
      <SettingsGroup>
      {FIELDS.map(({field, icon}, i) => (
        <SettingsRow
          key={field}
          icon={icon}
          title={t(RISK_TITLE[field])}
          value={fmtRiskValue(field, values[field], t)}
          // $0 of losses a day is no market trade at all: the vault turns trading and bridging off with it.
          sub={field === 'marketTradeDailyLossAllowance' && values[field] === 0n ? t('mobile.vault.guard_loss_off') : undefined}
          onPress={onEdit ? () => onEdit(field) : undefined}
          chevron={!!onEdit}
          info={() => setAbout(field)}
          last={i === FIELDS.length - 1}
        />
      ))}
      </SettingsGroup>
    </>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    // A surface one step off the card, so the chosen level's values read as its own panel.
    delayNum: {color: c.accent, fontWeight: '700'},
    values: {marginTop: 10, gap: 6, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 12, backgroundColor: c.cardAlt},
    valueLine: {flexDirection: 'row', justifyContent: 'space-between', gap: 8},
    valueLabel: {color: c.subtext, fontSize: 12, flexShrink: 1},
    valueText: {color: c.text, fontSize: 12, fontWeight: '600', textAlign: 'right'},
    about: {gap: 12, paddingHorizontal: 4, paddingBottom: 24},
    aboutText: {color: c.text, fontSize: 15, lineHeight: 22},
    aboutSub: {color: c.subtext, fontSize: 13, lineHeight: 19},
  });
