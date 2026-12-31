import React from 'react';
import Svg, {Circle, Path, Rect} from 'react-native-svg';

/** lucide "vault": a safe door with its dial. */
export function VaultIcon({color, size = 16}: {color: string; size?: number}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Rect x={3} y={3} width={18} height={18} rx={2} />
      <Circle cx={12} cy={12} r={3} />
      <Path d="M7.5 7.5h.01M16.5 7.5h.01M7.5 16.5h.01M16.5 16.5h.01M12 9V7.5M12 16.5V15" />
    </Svg>
  );
}
