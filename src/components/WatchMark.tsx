import React from 'react';
import Svg, {Circle, Path} from 'react-native-svg';
import {useT} from '@/i18n';
import {useColors} from '@/theme';

/** lucide Eye, after the name of a wallet this phone can only watch (vault/watch-only). */
export function WatchMark({size = 15}: {size?: number}) {
  const {t} = useT();
  const c = useColors();
  const st = {stroke: c.subtext, strokeWidth: 2, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const};
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessible accessibilityLabel={t('mobile.watch.label')}>
      <Path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0" {...st} />
      <Circle cx={12} cy={12} r={3} {...st} />
    </Svg>
  );
}
