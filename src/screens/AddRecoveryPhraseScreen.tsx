import React from 'react';
import {useNavigation, useRoute, type RouteProp} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {RootStackParamList} from '@/App';
import {useFormInsets} from '@/components/header-inset';
import {OnboardingScreen} from '@/screens/OnboardingScreen';

/**
 * Security › Recovery phrases › Create / Import: onboarding's own two flows, adding a phrase beside
 * the ones already here. Done returns to the list or, from Add a new wallet (`toTop`), to the new
 * phrase's first wallet, now in front.
 */
export function AddRecoveryPhraseScreen() {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const {mode, toTop} = useRoute<RouteProp<RootStackParamList, 'AddRecoveryPhrase'>>().params;
  const room = useFormInsets();
  return <OnboardingScreen add={{mode, room, onDone: () => (toTop ? nav.popToTop() : nav.goBack())}} />;
}
