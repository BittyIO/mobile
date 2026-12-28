import React, {useCallback, useState} from 'react';
import {Alert, Platform, Pressable, StyleSheet, Text, TextInput, View} from 'react-native';
import {useFocusEffect, useNavigation, useRoute, type RouteProp} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {RootStackParamList} from '@/App';
import {PencilIcon} from '@/components/EditButton';
import {PhraseAvatar, useGroupName} from '@/components/PhraseAvatar';
import {PictureSheet} from '@/components/PictureSheet';
import {canDeleteWallet, confirmDeleteWallet} from '@/components/delete-wallet';
import {NewWalletButton} from '@/components/NewWalletButton';
import {SettingsGroup} from '@/components/SettingsRow';
import {HiddenWalletsLink} from '@/components/WalletCard';
import {useWalletMode} from '@/core/account-mode';
import {useNetwork} from '@/core/network-store';
import {useUserNames} from '@/core/user-names';
import {useUserPictures} from '@/core/user-pictures';
import {useVaults} from '@/core/vault-store';
import {groupOf, userKind} from '@/core/wallet-groups';
import {listPhrases, renamePhrase, usePhrasesVersion} from '@/wallet/keyring';
import {useT} from '@/i18n';
import {VaultListScreen} from '@/screens/VaultListScreen';
import {WalletListScreen} from '@/screens/WalletListScreen';
import {useColors, useStyles, type Colors} from '@/theme';

/**
 * Choose account › an account's ⋯: its picture and its name, changed here and nowhere else; the wallets it holds,
 * each opening its own page (VaultListScreen, or WalletListScreen in wallet mode); the hidden ones; and,
 * last, deleting it, confirmed twice. Another
 * wallet is the plus at the top right (NewWalletButton). Its secrets are elsewhere: Security › Seed phrases and Import a private key › Imported private keys.
 */
export function AccountDetailScreen() {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const {id} = useRoute<RouteProp<RootStackParamList, 'AccountDetail'>>().params;
  const names = useUserNames((s) => s.of);
  const picture = useUserPictures((s) => s.of[id]);
  const name = useGroupName()(id);
  usePhrasesVersion();
  const normal = useWalletMode(useNetwork((s) => s.network));
  const kind = userKind(id);
  const given = kind === 'phrase' ? (listPhrases().find((p) => p.id === id)?.name ?? '') : (names[id] ?? '');

  // The last of its wallets gone from the phone, on a page opened from here: there is nothing left to show.
  useFocusEffect(
    useCallback(() => {
      const all = useVaults.getState().vaults;
      const here = kind === 'phrase' ? listPhrases().some((p) => p.id === id) : all.some((v) => groupOf(v, all) === id);
      if (!here && nav.canGoBack()) nav.goBack();
    }, [id, kind, nav]),
  );

  // Android has no dialog to type in: the name is typed in place.
  const [draft, setDraft] = useState<string | null>(null);
  const save = (x: string) => (kind === 'phrase' ? renamePhrase(id, x) : useUserNames.getState().set(id, x));
  const editName = () => {
    if (Platform.OS !== 'ios') return setDraft(given);
    Alert.prompt(
      t('mobile.phrases.rename'),
      undefined,
      [
        {text: t('common.cancel'), style: 'cancel'},
        {text: t('vault.save'), onPress: (x?: string) => save(x ?? '')},
      ],
      'plain-text',
      given,
    );
  };

  const [choosing, setChoosing] = useState(false);

  const header = (
    <SettingsGroup>
      <View style={styles.head}>
        <Pressable
          onPress={() => setChoosing(true)}
          hitSlop={8}
          style={({pressed}) => pressed && styles.pressed}
          accessibilityRole="button"
          accessibilityLabel={`${t('mobile.phrases.picture')}: ${name}`}>
          <PhraseAvatar group={id} size={56} own />
        </Pressable>
        {draft !== null ? (
          <TextInput
            style={[styles.name, styles.input]}
            value={draft}
            onChangeText={setDraft}
            onBlur={() => {
              save(draft);
              setDraft(null);
            }}
            placeholder={name}
            placeholderTextColor={c.subtext}
            returnKeyType="done"
            maxLength={40}
            autoFocus
            accessibilityLabel={t('mobile.phrases.rename')}
          />
        ) : (
          <View style={styles.nameRow}>
            <Text style={styles.name} numberOfLines={1}>
              {name}
            </Text>
            <Pressable
              onPress={editName}
              hitSlop={12}
              style={({pressed}) => pressed && styles.pressed}
              accessibilityRole="button"
              accessibilityLabel={`${t('mobile.phrases.rename')}: ${name}`}>
              <PencilIcon color={c.subtext} size={16} />
            </Pressable>
          </View>
        )}
      </View>
    </SettingsGroup>
  );
  const footer = (
    <>
      <HiddenWalletsLink group={id} />
      {canDeleteWallet(id) ? (
        <SettingsGroup>
          <Pressable
            style={({pressed}) => [styles.delete, pressed && styles.pressed]}
            onPress={() => confirmDeleteWallet(id, name, t, () => nav.canGoBack() && nav.goBack())}
            accessibilityRole="button">
            <Text style={styles.deleteText}>{t('mobile.phrases.delete_wallet')}</Text>
          </Pressable>
        </SettingsGroup>
      ) : null}
    </>
  );
  const List = normal ? WalletListScreen : VaultListScreen;

  return (
    <>
      <List group={id} header={header} footer={footer} />
      <NewWalletButton group={id} />
      <PictureSheet visible={choosing} has={!!picture} onPick={(uri) => useUserPictures.getState().set(id, uri)} onClose={() => setChoosing(false)} />
    </>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    head: {flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16},
    nameRow: {flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1},
    name: {color: c.text, fontSize: 19, fontWeight: '600', flexShrink: 1},
    input: {flex: 1, padding: 0},
    delete: {minHeight: 56, paddingVertical: 16, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center'},
    deleteText: {color: c.danger, fontSize: 17, fontWeight: '600', textAlign: 'center'},
    pressed: {opacity: 0.6},
  });
