import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Alert, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View} from 'react-native';
import {useFocusEffect, useNavigation, useRoute, type RouteProp} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {RootStackParamList} from '@/App';
import {useTransparentHeaderInset} from '@/components/header-inset';
import {useArrived} from '@/components/Popup';
import {SearchField} from '@/components/SearchBar';
import {PencilIcon} from '@/components/EditButton';
import {PhraseAvatar, useGroupName} from '@/components/PhraseAvatar';
import {PictureSheet} from '@/components/PictureSheet';
import {WalletMenu} from '@/components/WalletMenu';
import {SettingsGroup} from '@/components/SettingsRow';
import {WalletStack} from '@/components/WalletStack';
import {WalletTotal} from '@/components/WalletTotal';
import {useHiddenWallets, useWalletMode} from '@/core/account-mode';
import {useNetwork} from '@/core/network-store';
import {useUserNames} from '@/core/user-names';
import {useUserPictures} from '@/core/user-pictures';
import {useVaults} from '@/core/vault-store';
import {groupOf, userKind, walletRows, walletsOf} from '@/core/wallet-groups';
import {listPhrases, renamePhrase, usePhrasesVersion} from '@/wallet/keyring';
import {useT} from '@/i18n';
import {VaultListScreen} from '@/screens/VaultListScreen';
import {WalletListScreen} from '@/screens/WalletListScreen';
import {useColors, useStyles, type Colors} from '@/theme';

/**
 * Choose account › an account's ⋯: its picture and its name, changed here and nowhere else; the wallets it holds,
 * each opening its own page (VaultListScreen, or WalletListScreen in wallet mode). Finding one, another account, the hidden ones and deleting it
 * are in the ⋯ at the top right (WalletMenu). Its secrets are elsewhere: Security › Seed phrases and Import a private key › Imported private keys.
 */
export function AccountDetailScreen() {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const {id} = useRoute<RouteProp<RootStackParamList, 'AccountDetail'>>().params;
  const arrived = useArrived();
  const top = useTransparentHeaderInset();
  // Search account, from the ⋯: the field stays at the top, over the ones found.
  const [finding, setFinding] = useState(false);
  const [typed, setTyped] = useState('');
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
  // Left with the name still being typed: Back does not end the field first.
  const typing = useRef<(() => void) | null>(null);
  typing.current = draft === null ? null : () => save(draft);
  useEffect(() => () => typing.current?.(), []);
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

  const vaults = useVaults((s) => s.vaults);
  const hidden = useHiddenWallets((s) => s.hidden);
  const shown = normal ? walletRows(vaults, hidden, 'shown').flatMap((r) => (groupOf(r.entry, vaults) === id ? [r.entry] : [])) : walletsOf(id, vaults);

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
        <View style={styles.text}>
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
          {/* Of the same ones, together. */}
          <WalletTotal group={id} style={styles.total} />
        </View>
        {/* Those not hidden, as the list under it has them. */}
        <View style={styles.stack} accessible accessibilityLabel={t('mobile.phrases.wallets_count', {count: shown.length})}>
          <WalletStack wallets={shown} on={c.card} exact />
        </View>
      </View>
    </SettingsGroup>
  );
  const List = normal ? WalletListScreen : VaultListScreen;

  return (
    <>
      <View style={styles.page}>
        {finding ? (
          <View style={[styles.find, {paddingTop: top + 8}]}>
            <SearchField
              value={typed}
              onChange={setTyped}
              onClose={() => {
                setTyped('');
                setFinding(false);
              }}
              placeholder={t('mobile.account.search_accounts')}
            />
          </View>
        ) : null}
        {arrived ? (
          <List group={id} header={finding ? null : header} find={typed} />
        ) : (
          // The accounts once the page is up (useArrived); laid out as their list is.
          <ScrollView contentInsetAdjustmentBehavior="automatic" style={styles.page} contentContainerStyle={styles.body}>
            {header}
          </ScrollView>
        )}
      </View>
      <WalletMenu group={id} name={name} onFind={shown.length > 1 ? () => setFinding(true) : undefined} />
      <PictureSheet visible={choosing} has={!!picture} onPick={(uri) => useUserPictures.getState().set(id, uri)} onClose={() => setChoosing(false)} />
    </>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    page: {flex: 1, backgroundColor: c.bg},
    body: {padding: 16, gap: 12, paddingBottom: 32},
    find: {paddingHorizontal: 16},
    head: {flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16},
    nameRow: {flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1},
    name: {color: c.text, fontSize: 19, fontWeight: '600', flexShrink: 1},
    // At the end of the row, whole however long the name.
    stack: {flexShrink: 0},
    input: {padding: 0},
    text: {flex: 1, gap: 4},
    total: {color: c.subtext, fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums']},
    pressed: {opacity: 0.6},
  });
