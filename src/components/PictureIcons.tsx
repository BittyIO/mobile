import React from 'react';
import Svg, {Circle, Path, Rect} from 'react-native-svg';

type Props = {color: string; size: number};
const line = (color: string) => ({stroke: color, strokeWidth: 2, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const});

/** lucide Camera. */
export const CameraIcon = ({color, size}: Props) => (
  <Svg width={size} height={size} viewBox="0 0 24 24">
    <Path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z" {...line(color)} />
    <Circle cx={12} cy={13} r={3} {...line(color)} />
  </Svg>
);

/** lucide Image. */
export const PhotoIcon = ({color, size}: Props) => (
  <Svg width={size} height={size} viewBox="0 0 24 24">
    <Rect x={3} y={3} width={18} height={18} rx={2} {...line(color)} />
    <Circle cx={9} cy={9} r={2} {...line(color)} />
    <Path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" {...line(color)} />
  </Svg>
);

/** lucide Trash. */
export const RemoveIcon = ({color, size}: Props) => (
  <Svg width={size} height={size} viewBox="0 0 24 24">
    <Path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" {...line(color)} />
  </Svg>
);
