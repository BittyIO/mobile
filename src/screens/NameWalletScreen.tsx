import React, {useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View} from 'react-native';
import {useNavigation, useRoute, type RouteProp} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {RootStackParamList} from '@/App';
import {Button} from '@/components/Button';
import {PhraseAvatar, useGroupName} from '@/components/PhraseAvatar';
import {CameraIcon} from '@/components/PictureIcons';
import {PictureSheet} from '@/components/PictureSheet';
import {CHROME_SCALE} from '@/core/text-scale';
import {useUserNames} from '@/core/user-names';
import {useUserPictures} from '@/core/user-pictures';
import {useVaults} from '@/core/vault-store';
import {userKind, walletsOf} from '@/core/wallet-groups';
import {renamePhrase} from '@/wallet/keyring';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';

/**
 * A new wallet's name and picture, however it was made ({afterAdding}). It is already on the phone: left as it is, by
 * Save or by Skip, it goes by its number. Changed later on its details (AccountDetailScreen).
 */
export function NameWalletScreen() {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const {id, back} = useRoute<RouteProp<RootStackParamList, 'NameWallet'>>().params;
  // What it goes by unnamed.
  const [given] = useState(useGroupName()(id));
  // Watched until its key came: the name its account had then.
  const [name, setName] = useState(() => {
    const its = userKind(id) === 'phrase' ? [] : walletsOf(id);
    return its.length === 1 ? its[0].name : '';
  });
  const [picture, setPicture] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);

  const leave = useCallback(() => {
    Keyboard.dismiss();
    if (back) nav.goBack();
    else nav.popToTop();
  }, [nav, back]);
  useLayoutEffect(() => {
    nav.setOptions({
      headerBackVisible: false,
      headerLeft: () => (
        <Pressable onPress={leave} hitSlop={12} style={({pressed}) => [styles.skip, pressed && styles.pressed]} accessibilityRole="button">
          <Text style={styles.skipText} numberOfLines={1} maxFontSizeMultiplier={CHROME_SCALE}>
            {t('mobile.phrases.skip')}
          </Text>
        </Pressable>
      ),
    });
  }, [nav, leave, styles, t]);
  // Ready to type in, once the page has come in: asked for sooner, Android brings up no keyboard.
  const input = useRef<TextInput>(null);
  useEffect(() => nav.addListener('transitionEnd', (e) => !e.data.closing && input.current?.focus()), [nav]);

  const save = () => {
    if (picture) useUserPictures.getState().set(id, picture);
    if (name.trim()) {
      if (userKind(id) === 'phrase') renamePhrase(id, name);
      else {
        useUserNames.getState().set(id, name);
        // It is this one account: they go by the same name.
        const its = walletsOf(id);
        if (its.length === 1) useVaults.getState().rename(its[0].index, name);
      }
    }
    leave();
  };

  return (
    <>
      <ScrollView
        showsVerticalScrollIndicator={false}
        alwaysBounceVertical
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        // Nothing moves for the keyboard: it all fits over it, and moved, the picture went under the header.
        contentInsetAdjustmentBehavior="automatic"
        style={styles.container}
        contentContainerStyle={styles.body}>
        <Pressable
          onPress={() => {
            Keyboard.dismiss();
            setChoosing(true);
          }}
          hitSlop={8}
          style={({pressed}) => [styles.picture, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={t('mobile.phrases.picture')}>
          <PhraseAvatar group={id} size={96} own picture={picture} />
          <View style={styles.camera}>
            <CameraIcon color={c.text} size={17} />
          </View>
        </Pressable>
        <View style={styles.part}>
          <Text style={styles.heading}>{t('mobile.walleticon.name')}</Text>
          <TextInput
            ref={input}
            value={name}
            onChangeText={setName}
            placeholder={given}
            placeholderTextColor={c.subtext}
            maxLength={40}
            autoCorrect={false}
            returnKeyType="done"
            clearButtonMode="while-editing"
            style={styles.name}
            accessibilityLabel={t('mobile.walleticon.name')}
          />
        </View>
        <Button title={t('vault.save')} onPress={save} />
      </ScrollView>
      <PictureSheet visible={choosing} has={!!picture} onPick={setPicture} onClose={() => setChoosing(false)} />
    </>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    container: {flex: 1, backgroundColor: c.bg},
    body: {padding: 16, gap: 20, paddingBottom: 40},
    skip: {paddingHorizontal: 8, paddingVertical: 6},
    skipText: {color: c.accent, fontSize: 17, fontWeight: '500'},
    picture: {alignSelf: 'center', marginTop: 8},
    camera: {position: 'absolute', right: -4, bottom: -4, width: 34, height: 34, borderRadius: 17, borderWidth: 3, borderColor: c.bg, backgroundColor: c.elevated, alignItems: 'center', justifyContent: 'center'},
    part: {gap: 8},
    heading: {color: c.subtext, fontSize: 13, fontWeight: '600', paddingHorizontal: 16},
    name: {color: c.text, fontSize: 17, minHeight: 56, backgroundColor: c.card, borderRadius: 20, paddingHorizontal: 16},
    pressed: {opacity: 0.6},
  });
