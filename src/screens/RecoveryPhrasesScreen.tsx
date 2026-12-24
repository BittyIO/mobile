import React, {useCallback, useState} from 'react';
import {ScrollView, StyleSheet, View} from 'react-native';
import {useFocusEffect, useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {RootStackParamList} from '@/App';
import {listPhrases, phraseLabel} from '@/wallet/keyring';
import {isPhraseVerified} from '@/wallet/phrase-backup';
import {phraseOf, useVaults} from '@/core/vault-store';
import {BigCard} from '@/components/BigCard';
import {useT} from '@/i18n';
import {useStyles, type Colors} from '@/theme';

/**
 * Security › Recovery phrases: every phrase on this phone, each with how many vaults it holds and
 * whether its backup has been checked. Tapping one opens it (reveal, verify, rename, delete — see
 * RecoveryPhraseScreen). Below, a new phrase can be created or one imported; each one added comes
 * with its first vault, which goes in front.
 *
 * Only phrases: a private key is managed in its wallet's details.
 *
 * Read again on focus: the phrase pages and the add flow change the list.
 */
export function RecoveryPhrasesScreen() {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const vaults = useVaults((s) => s.vaults);
  const [phrases, setPhrases] = useState(() => listPhrases());
  useFocusEffect(
    useCallback(() => {
      setPhrases(listPhrases());
    }, []),
  );
  const name = (n: number) => t('mobile.phrases.phrase_n', {n});

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      alwaysBounceVertical
      contentInsetAdjustmentBehavior="automatic"
      style={styles.container}
      contentContainerStyle={styles.body}>
      {phrases.map((p) => {
        const count = vaults.filter((v) => !v.imported && phraseOf(v) === p.id).length;
        return (
          <BigCard
            key={p.id}
            icon="phrases"
            title={phraseLabel(p, name)}
            sub={`${t('mobile.phrases.vaults_count', {count})}${isPhraseVerified(p.id) ? ` · ✓ ${t('mobile.settings.phrase_verified')}` : ''}`}
            onPress={() => nav.navigate('VaultRecoveryPhrase', {phrase: p.id})}
          />
        );
      })}
      {/* Set apart from the phrases themselves. */}
      <View style={styles.add}>
        <BigCard icon="newKey" title={t('mobile.phrases.create')} onPress={() => nav.navigate('AddRecoveryPhrase', {mode: 'create'})} />
        <BigCard icon="importPhrase" title={t('mobile.phrases.import')} onPress={() => nav.navigate('AddRecoveryPhrase', {mode: 'import'})} />
      </View>
    </ScrollView>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    container: {flex: 1, backgroundColor: c.bg},
    body: {padding: 16, gap: 12, paddingBottom: 32},
    add: {gap: 12, marginTop: 12},
  });
