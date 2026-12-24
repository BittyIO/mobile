import React from 'react';
import {ScrollView, StyleSheet, View} from 'react-native';
import {TabIcon, type TabName} from '@/components/TabIcon';
import {TINT} from '@/components/SettingsIcon';
import {useGeneralWallet} from '@/core/account-mode';
import {useServices} from '@/core/services-store';
import {useVaults} from '@/core/vault-store';
import {SettingsGroup, SettingsRow as Row} from '@/components/SettingsRow';
import {useStyles, type Colors} from '@/theme';
import {useT} from '@/i18n';

/**
 * Settings › Services: one switch per part of the app — the general wallet, Bridge, Earn, Trade, and
 * the two kinds of asset. All on by default; a switch turned off hides that part everywhere it
 * shows (see {useServices}). Nothing is moved: balances and positions stay, and count in the total.
 */
/**
 * Bridge, Earn and Trade wear the marks they wear everywhere else — the Overview's Bridge button and
 * the two tabs — so the switch reads as the thing it hides. In the settings rows' tinted square.
 */
export function ServiceIcon({name, tint}: {name: TabName; tint: string}) {
  return (
    <View style={[iconStyles.box, {backgroundColor: tint}]}>
      <TabIcon name={name} color="#fff" size={18} />
    </View>
  );
}
const iconStyles = StyleSheet.create({box: {width: 29, height: 29, borderRadius: 29 * 0.24, alignItems: 'center', justifyContent: 'center'}});

export function ServicesScreen() {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const general = useGeneralWallet((s) => s.enabled);
  const setGeneral = useGeneralWallet((s) => s.set);
  const on = useServices((s) => s.on);
  const set = useServices((s) => s.set);
  /**
   * Off hides multisig smart wallets everywhere. One in front at the time can't stay in front
   * unlisted, so the first smart wallet that isn't one takes its place. Nothing is removed: switched
   * back on, every multisig is listed again.
   */
  const setMultisig = (v: boolean) => {
    set('multisig', v);
    if (v) return;
    const {vaults, activeIndex, select} = useVaults.getState();
    if (!vaults.find((x) => x.index === activeIndex)?.safe) return;
    const other = vaults.find((x) => !x.safe && !x.hidden);
    if (other) select(other.index);
  };

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      alwaysBounceVertical
      contentInsetAdjustmentBehavior="automatic"
      style={styles.container}
      contentContainerStyle={styles.body}>
      {/* What the app does. */}
      <SettingsGroup>
        <Row icon="network" leading={<ServiceIcon name="Bridge" tint={TINT.network} />} title={t('mobile.bridge.tab')} toggle={{value: on.bridge, onValueChange: (v) => set('bridge', v)}} />
        <Row icon="autoYield" leading={<ServiceIcon name="Earn" tint={TINT.autoYield} />} title={t('mobile.app.earn')} toggle={{value: on.earn, onValueChange: (v) => set('earn', v)}} />
        <Row icon="protocols" leading={<ServiceIcon name="Market" tint={TINT.protocols} />} title={t('mobile.app.trade')} toggle={{value: on.trade, onValueChange: (v) => set('trade', v)}} last />
      </SettingsGroup>
      {/* Which assets are listed. */}
      <SettingsGroup>
        <Row icon="eth" title={t('mobile.services.crypto')} toggle={{value: on.crypto, onValueChange: (v) => set('crypto', v)}} />
        <Row icon="assets" title={t('mobile.services.stocks')} toggle={{value: on.stocks, onValueChange: (v) => set('stocks', v)}} last />
      </SettingsGroup>
      {/* Which kinds of wallet are offered. Multisig off hides adding and importing one; a multisig
          already on the phone stays listed. */}
      <SettingsGroup>
        <Row icon="wallet" title={t('mobile.account.wallet')} toggle={{value: general, onValueChange: setGeneral}} />
        <Row icon="multisig" title={t('mobile.safemode.menu')} toggle={{value: on.multisig, onValueChange: setMultisig}} last />
      </SettingsGroup>
    </ScrollView>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    container: {flex: 1, backgroundColor: c.bg},
    body: {flexGrow: 1, padding: 16, gap: 16},
  });
