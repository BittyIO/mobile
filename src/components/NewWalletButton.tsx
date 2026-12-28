import React, {useLayoutEffect, useState} from 'react';
import {Pressable, StyleSheet} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import Svg, {Path} from 'react-native-svg';
import type {RootStackParamList} from '@/App';
import {AddAccountSheet} from '@/components/AddAccountSheet';
import {useT} from '@/i18n';
import {useColors} from '@/theme';

/**
 * Account details, the plus at the top right: another wallet in account `group`. A sheet asks which way first
 * (AddAccountSheet): the seed phrase's next one, or one from elsewhere, which goes in this account.
 *
 * It puts the plus in the page's header and draws only the sheet, which stays in the page: a modal does not
 * belong in the native header.
 */
export function NewWalletButton({group}: {group: string}) {
  const {t} = useT();
  const c = useColors();
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [choosing, setChoosing] = useState(false);
  useLayoutEffect(() => {
    nav.setOptions({
      headerRight: () => (
        <Pressable
          style={({pressed}) => [styles.plus, pressed && styles.pressed]}
          onPress={() => setChoosing(true)}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={t('mobile.account.add_wallet')}>
          <Svg width={22} height={22} viewBox="0 0 24 24">
            <Path d="M12 5v14M5 12h14" stroke={c.accent} strokeWidth={2.2} strokeLinecap="round" fill="none" />
          </Svg>
        </Pressable>
      ),
    });
  }, [nav, c, t]);
  return <AddAccountSheet visible={choosing} into={group} onClose={() => setChoosing(false)} />;
}

const styles = StyleSheet.create({
  plus: {width: 36, height: 36, alignItems: 'center', justifyContent: 'center'},
  pressed: {opacity: 0.6},
});
