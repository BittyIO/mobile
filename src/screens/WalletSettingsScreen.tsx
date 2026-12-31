import React from 'react';
import {ScrollView, StyleSheet, View} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {RootStackParamList} from '@/App';
import {usePageInsets} from '@/components/header-inset';
import {makeSettingsStyles, SettingsRow as Row} from '@/components/SettingsRow';
import {useT} from '@/i18n';
import {useStyles, type Colors} from '@/theme';

/**
 * A wallet's own settings, from the top right of its details page. The app's are in the drawer's Settings. A normal
 * wallet has none, nor a watched address that is no smart wallet: their pages have no way here.
 *
 * The security level and the network fee are of every network at once, a row each opening its own; the other rows' pages of one, chosen at its own top right (App.tsx `perNetwork`).
 */
export function WalletSettingsScreen() {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const {t} = useT();
  const insets = usePageInsets();
  const styles = useStyles(makeStyles);
  return (
    <ScrollView showsVerticalScrollIndicator={false} alwaysBounceVertical {...insets.scroll} style={styles.flex} contentContainerStyle={[styles.body, insets.content]}>
      {/* By itself: how well the wallet is guarded, on every network, each opening its own level. */}
      <View style={styles.group}>
        <Row icon="guard" title={t('mobile.vault.guard_level')} onPress={() => nav.navigate('PendingChanges')} last />
      </View>
      <View style={styles.group}>
        {/* One row for the whole subject: which coins a fee may be billed to, and the float
            that is never spent. They were two rows opening two sheets, and each left the
            other's question hanging. */}
        <Row icon="stableCoinAsGas" title={t('mobile.settings.network_fee')} onPress={() => nav.navigate('NetworkFees')} />
        {/* The vault's guardrails — how long a loosening has to wait, and how much may leave —
            behind one row, carrying the page's own title. */}
        <Row icon="security" title={t('mobile.app.security')} onPress={() => nav.navigate('VaultSecurity')} />
        {/* The smart contracts' versions — the vault's and each protocol adapter's — and their
            auto-upgrade switches, after Security. No number on the row: there is more than one. */}
        <Row icon="upgrade" title={t('mobile.settings.contract_upgrade')} onPress={() => nav.navigate('VaultUpgrade')} last />
      </View>
    </ScrollView>
  );
}

const makeStyles = (c: Colors) => StyleSheet.create({
  ...makeSettingsStyles(c),
  flex: {flex: 1, backgroundColor: c.bg},
  body: {flexGrow: 1, padding: 16, gap: 20},
});
