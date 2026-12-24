import React from 'react';
import {Image, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useGeneralWallet} from '@/core/account-mode';
import {SettingsGroup, SettingsRow as Row} from '@/components/SettingsRow';
import {SettingsIcon} from '@/components/SettingsIcon';
import {useStyles, type Colors} from '@/theme';
import {useT} from '@/i18n';

/**
 * Settings › General wallet: the switch that shows the general wallet beside the smart wallet, and
 * what the two are — above all that they come as a pair, one general wallet to one smart wallet, so
 * turning the general wallet on reads as showing what was already there rather than adding a wallet.
 */
export function GeneralWalletScreen() {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const enabled = useGeneralWallet((s) => s.enabled);
  const set = useGeneralWallet((s) => s.set);

  const generalMark = <SettingsIcon name="wallet" size={30} />;
  const smartMark = <Image source={require('@/assets/logo.png')} style={styles.logo} />;

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      alwaysBounceVertical
      contentInsetAdjustmentBehavior="automatic"
      style={styles.container}
      contentContainerStyle={styles.body}>
      <SettingsGroup footer={t(enabled ? 'mobile.account.gw_on_note' : 'mobile.account.gw_off_note')}>
        <Row icon="wallet" title={t('mobile.account.gw_show')} toggle={{value: enabled, onValueChange: set}} last />
      </SettingsGroup>

      {/* The pair: one general wallet, one smart wallet, the key of the first owning the second. */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>{t('mobile.account.gw_pair_title')}</Text>
        <View style={styles.pair}>
          <View style={styles.pairSide}>
            {generalMark}
            <Text style={styles.pairName} numberOfLines={2}>
              {t('mobile.account.wallet')}
            </Text>
          </View>
          <View style={styles.pairLink}>
            <Text style={styles.pairOne}>1 : 1</Text>
            <View style={styles.pairLine} />
          </View>
          <View style={styles.pairSide}>
            {smartMark}
            <Text style={styles.pairName} numberOfLines={2}>
              {t('mobile.account.vault')}
            </Text>
          </View>
        </View>
        <Text style={styles.cardBody}>{t('mobile.account.gw_pair_body')}</Text>
      </View>

      <View style={styles.card}>
        <View style={styles.cardHead}>
          {generalMark}
          <Text style={styles.cardTitle}>{t('mobile.account.wallet')}</Text>
        </View>
        <Text style={styles.cardBody}>{t('mobile.account.gw_general_body')}</Text>
      </View>

      <View style={styles.card}>
        <View style={styles.cardHead}>
          {smartMark}
          <Text style={styles.cardTitle}>{t('mobile.account.vault')}</Text>
        </View>
        <Text style={styles.cardBody}>{t('mobile.account.gw_smart_body')}</Text>
      </View>
    </ScrollView>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    container: {flex: 1, backgroundColor: c.bg},
    body: {flexGrow: 1, padding: 16, gap: 16},
    card: {backgroundColor: c.card, borderRadius: 20, padding: 16, gap: 10},
    cardHead: {flexDirection: 'row', alignItems: 'center', gap: 10},
    cardTitle: {color: c.text, fontSize: 16, fontWeight: '700'},
    cardBody: {color: c.subtext, fontSize: 14, lineHeight: 20},
    logo: {width: 30, height: 30, borderRadius: 7},
    pair: {flexDirection: 'row', alignItems: 'center', paddingVertical: 8},
    pairSide: {flex: 1, alignItems: 'center', gap: 6},
    pairName: {color: c.text, fontSize: 13, fontWeight: '600', textAlign: 'center'},
    pairLink: {width: 64, alignItems: 'center', gap: 4, marginBottom: 20},
    pairOne: {color: c.accent, fontSize: 15, fontWeight: '800', fontVariant: ['tabular-nums']},
    pairLine: {alignSelf: 'stretch', height: 2, borderRadius: 1, backgroundColor: c.accent},
  });
