import React from 'react';
import Svg, {Circle, Path} from 'react-native-svg';

/** Payees (address book) / Bridge / Send / Receive / History (clock) / Pending (hourglass) action icons. */
export function ActionIcon({name, color, size = 22}: {name: 'payees' | 'bridge' | 'send' | 'receive' | 'history' | 'guard' | 'energy'; color: string; size?: number}) {
  const c = {stroke: color, strokeWidth: 2.2, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const};
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {name === 'payees' ? (
        // The address book the vault pays from (lucide book-user).
        <>
          <Path d="M15 13a3 3 0 1 0-6 0" {...c} />
          <Path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20" {...c} />
          <Circle cx={12} cy={8} r={2} {...c} />
        </>
      ) : name === 'bridge' ? (
        // The mark the Bridge tab wore: one node linked out to others, money leaving for another network.
        <>
          <Path d="M5.931 6.936l1.275 4.249m5.607 5.609l4.251 1.275" {...c} />
          <Path d="M11.683 12.317l5.759 -5.759" {...c} />
          <Circle cx={5.5} cy={5.5} r={1.5} {...c} />
          <Circle cx={18.5} cy={5.5} r={1.5} {...c} />
          <Circle cx={18.5} cy={18.5} r={1.5} {...c} />
          <Circle cx={8.5} cy={15.5} r={4.5} {...c} />
        </>
      ) : name === 'send' ? (
        // Out and away: the diagonal arrow wallets use for Send (lucide arrow-up-right).
        <>
          <Path d="M7 17L17 7" {...c} />
          <Path d="M8 7h9v9" {...c} />
        </>
      ) : name === 'receive' ? (
        // In and down: its mirror for Receive (lucide arrow-down-left).
        <>
          <Path d="M17 7L7 17" {...c} />
          <Path d="M16 17H7V8" {...c} />
        </>
      ) : name === 'energy' ? (
        // Energy: TRX staked for it (lucide zap).
        <Path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z" {...c} />
      ) : name === 'guard' ? (
        // Guard: the timelock, the two daily limits and what is waiting out the timelock (lucide
        // shield-check; its level's colour once read, see GuardShield).
        <>
          <Path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" {...c} />
          <Path d="m9 12 2 2 4-4" {...c} />
        </>
      ) : (
        <>
          <Circle cx={12} cy={12} r={9} {...c} />
          <Path d="M12 7.5V12l3 2" {...c} />
        </>
      )}
    </Svg>
  );
}
