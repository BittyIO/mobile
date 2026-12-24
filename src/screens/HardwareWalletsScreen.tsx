import React from 'react';
import {Alert, Platform, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {RootStackParamList} from '@/App';
import {BigCard} from '@/components/BigCard';
import {useStyles, type Colors} from '@/theme';
import {useT} from '@/i18n';

type Brand = {name: string; tint: string; via: 'bluetooth' | 'qr' | null};

/**
 * Each brand talks to a phone its own way, so each needs its own connection: Ledger and OneKey over
 * Bluetooth (Ledger by USB cable on Android), Keystone by showing and scanning QR codes, Trezor through its own Trezor Suite app.
 * Only Ledger's is built (wallet/ledger); the rest say so when tapped.
 */
const BRANDS: Brand[] = [
  {name: 'Ledger', tint: '#1D1D1F', via: 'bluetooth'},
  {name: 'Keystone', tint: '#1F5AFF', via: 'qr'},
  {name: 'OneKey', tint: '#00A53C', via: 'bluetooth'},
  {name: 'Trezor', tint: '#0F6148', via: null},
];

/** Add a new wallet › Connect hardware wallet: which one to connect, a large card for each. */
export function HardwareWalletsScreen() {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  const open = (b: Brand) =>
    b.name === 'Ledger' ? nav.navigate('LedgerTest') : Alert.alert(t('mobile.hardware.soon'), t('mobile.hardware.soon_body', {brand: b.name}));

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      alwaysBounceVertical
      contentInsetAdjustmentBehavior="automatic"
      style={styles.container}
      contentContainerStyle={styles.body}>
      {BRANDS.map((b) => {
        const ready = b.name === 'Ledger';
        const via = ready && Platform.OS === 'android' ? 'USB' : b.via ? t(`mobile.hardware.${b.via}`) : 'Trezor Suite';
        return (
          <BigCard
            key={b.name}
            leading={
              <View style={[styles.mark, {backgroundColor: b.tint}]}>
                <Text style={styles.letter} allowFontScaling={false}>
                  {b.name[0]}
                </Text>
              </View>
            }
            title={b.name}
            sub={ready ? via : `${via} · ${t('mobile.hardware.soon')}`}
            chevron={ready}
            onPress={() => open(b)}
          />
        );
      })}
      <Text style={styles.note}>{t('mobile.hardware.note')}</Text>
    </ScrollView>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    container: {flex: 1, backgroundColor: c.bg},
    body: {padding: 16, gap: 12, paddingBottom: 32},
    note: {color: c.subtext, fontSize: 13, lineHeight: 18, paddingHorizontal: 16},
    mark: {width: 40, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center'},
    letter: {color: '#fff', fontSize: 21, fontWeight: '700'},
  });
