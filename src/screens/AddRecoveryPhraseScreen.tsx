import React from 'react';
import {useNavigation, useRoute, type RouteProp} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import {toHome} from '@/core/open-link';
import type {RootStackParamList} from '@/App';
import {useFormInsets} from '@/components/header-inset';
import {OnboardingScreen} from '@/screens/OnboardingScreen';

/**
 * Security › Recovery phrases › Create / Import: onboarding's own two flows, adding a phrase beside
 * the ones already here. Once it is named (NameWallet), returns to the list or, from Add wallet (`toTop`), to the new
 * phrase's first wallet, now in front.
 */
export function AddRecoveryPhraseScreen() {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const {mode, toTop} = useRoute<RouteProp<RootStackParamList, 'AddRecoveryPhrase'>>().params;
  const room = useFormInsets();
  const onDone = (added: {id: string; existing: boolean}) => {
    // Named already; one that is new is asked about.
    if (added.existing) return toTop ? toHome() : nav.goBack();
    nav.replace('NameWallet', {id: added.id, back: !toTop});
  };
  return <OnboardingScreen add={{mode, room, onDone}} />;
}
