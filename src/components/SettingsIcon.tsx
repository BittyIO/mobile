import React from 'react';
import {StyleSheet, View} from 'react-native';
import Svg, {Circle, Line, Path, Rect} from 'react-native-svg';

export type SettingsIconName =
  | 'vault'
  | 'language'
  | 'currency'
  | 'network'
  | 'appearance'
  | 'assets'
  | 'protocols'
  | 'security'
  | 'recovery'
  | 'lock'
  | 'lockOpen'
  | 'lockTemp'
  | 'lockForever'
  | 'eth'
  | 'timelock'
  | 'guard'
  | 'autoYield'
  | 'delegation'
  | 'ownership'
  | 'multisig'
  | 'premium'
  | 'stableCoinAsGas'
  | 'dailyLimit'
  | 'sendNew'
  | 'perTx'
  | 'settings'
  | 'allowlist'
  | 'whitelist'
  | 'follow'
  | 'audit'
  | 'terms'
  | 'privacy'
  | 'newKey'
  | 'wallet'
  | 'upgrade'
  | 'referral'
  | 'friend'
  | 'rate'
  | 'phrases'
  | 'importKey'
  | 'importPhrase'
  | 'importMultisig'
  | 'hidden'
  | 'add'
  | 'find'
  | 'delete'
  | 'watch'
  | 'activity'
  | 'actions'
  | 'bluetooth';

// iOS Settings row icons: a white glyph on a small rounded square, one tint per row. Glyphs follow
// the lucide set the web uses (Globe, Coins, Wrench, Shield, Key, Lock, Zap, Users, Fuel, CalendarClock, Receipt), drawn on a
// 24×24 grid.
export const TINT: Record<SettingsIconName, string> = {
  // The app's own accent: this is the row that decides what every row below it means.
  vault: '#0E85FF',
  language: '#0E85FF',
  currency: '#34C759',
  network: '#5856D6',
  appearance: '#5E5CE6',
  assets: '#F5A623',
  protocols: '#5AC8FA',
  security: '#34C759',
  recovery: '#FF9500',
  lock: '#FF3B30',
  // The three lock states, in the colours the status chip uses for them: open and normal, locked
  // for now, locked for good.
  lockOpen: '#34C759',
  lockTemp: '#FF9500',
  lockForever: '#FF3B30',
  eth: '#627EEA',
  timelock: '#5856D6',
  guard: '#0E85FF',
  autoYield: '#34C759',
  delegation: '#0E85FF',
  // The key in control of the vault: its own colour, so it never reads as the asset manager.
  ownership: '#FF2D55',
  // Several owners signing together: its own mint, apart from Ownership's single key.
  multisig: '#00C7BE',
  // Gold: the one row that is paid for.
  premium: '#FFB800',
  stableCoinAsGas: '#AF52DE',
  dailyLimit: '#FF9500',
  sendNew: '#5AC8FA',
  perTx: '#5856D6',
  settings: '#8E8E93',
  allowlist: '#30B0C7',
  whitelist: '#34C759',
  follow: '#0E85FF',
  audit: '#34C759',
  terms: '#8E8E93',
  privacy: '#5856D6',
  newKey: '#32ADE6',
  // The owner's own wallet paying the fee, beside the Bitty logo of the vault paying it.
  wallet: '#FF9500',
  // The vault's contract moving to a newer release: blue, an arrow up.
  upgrade: '#0E85FF',
  // Invite a friend: a gift, both sides get Premium time.
  referral: '#FF375F',
  // A friend invited with the referral code: a person.
  friend: '#32ADE6',
  // Rate the app in its store: a star.
  rate: '#FF9F0A',
  // Seed phrases, keys and the ways to add a wallet: a colour each.
  phrases: '#FF9500',
  importKey: '#0E85FF',
  importPhrase: '#AF52DE',
  importMultisig: '#34C759',
  watch: '#5856D6',
  activity: '#FF3B30',
  actions: '#5E5CE6',
  bluetooth: '#0A84FF',
  hidden: '#5856D6',
  add: '#0E85FF',
  find: '#34C759',
  delete: '#FF3B30',
};

/** `round` draws it in a circle rather than the rounded square of a Settings row (the header's lock). */
export function SettingsIcon({name, size = 29, round = false}: {name: SettingsIconName; size?: number; round?: boolean}) {
  const c = {stroke: '#fff', strokeWidth: 2, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const};
  // In a circle the glyph gets a little more room, and a padlock is lifted: its body is the heavy
  // part and sits in the lower half, so geometrically centred it reads as low in a round badge.
  const g = size * (round ? 0.56 : 0.62);
  const lift = round && (name === 'lock' || name === 'lockTemp' || name === 'lockOpen') ? 1.5 : 0;
  return (
    <View style={[styles.box, {width: size, height: size, borderRadius: round ? size / 2 : size * 0.24, backgroundColor: TINT[name]}]}>
      <Svg width={g} height={g} viewBox={`0 ${lift} 24 24`}>
        {name === 'add' ? (
          <Path d="M12 5v14M5 12h14" {...c} />
        ) : name === 'find' ? (
          <Path d="M11 4a7 7 0 1 0 0 14a7 7 0 0 0 0-14M20 20l-4-4" {...c} />
        ) : name === 'delete' ? (
          // lucide Trash.
          <Path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" {...c} />
        ) : name === 'language' ? (
          <>
            <Circle cx={12} cy={12} r={9} {...c} />
            <Path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" {...c} />
          </>
        ) : name === 'currency' ? (
          <>
            {/* lucide CircleDollarSign — a denomination in a coin. */}
            <Circle cx={12} cy={12} r={9} {...c} />
            <Path d="M15.4 8.7h-4.5a1.9 1.9 0 1 0 0 3.8h2.2a1.9 1.9 0 1 1 0 3.8H8.6M12 6.5v11" {...c} />
          </>
        ) : name === 'network' ? (
          <>
            <Circle cx={12} cy={5} r={2.2} {...c} />
            <Circle cx={5} cy={18} r={2.2} {...c} />
            <Circle cx={19} cy={18} r={2.2} {...c} />
            <Path d="M12 7.2v5M12 12.2l-5.6 4M12 12.2l5.6 4" {...c} />
          </>
        ) : name === 'appearance' ? (
          <>
            <Circle cx={12} cy={12} r={9} {...c} />
            <Path d="M12 3a9 9 0 0 1 0 18z" fill="#fff" stroke="none" />
          </>
        ) : name === 'assets' ? (
          <>
            <Circle cx={8} cy={8} r={6} {...c} />
            <Path d="M18.1 8.5a6 6 0 1 1-8.6 8.6M7 6h1v4M16.7 13.1l.7.7-2.8 2.8" {...c} />
          </>
        ) : name === 'protocols' ? (
          // Building blocks (lucide Blocks), the web's mark for the protocol list.
          <>
            <Rect x={14} y={3} width={7} height={7} rx={1} {...c} />
            <Path d="M10 21V8a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-5a1 1 0 0 0-1-1H3" {...c} />
          </>
        ) : name === 'security' ? (
          <Path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" {...c} />
        ) : name === 'recovery' ? (
          <>
            <Circle cx={7.5} cy={15.5} r={5.5} {...c} />
            <Path d="M21 2l-9.6 9.6M15.5 7.5l3 3M18.5 4.5l3 3" {...c} />
          </>
        ) : name === 'lock' ? (
          <>
            <Rect x={3} y={11} width={18} height={11} rx={2} {...c} />
            <Path d="M7 11V7a5 5 0 0 1 10 0v4" {...c} />
          </>
        ) : name === 'lockOpen' ? (
          // lucide LockOpen: the shackle lifted off one side.
          <>
            <Rect x={3} y={11} width={18} height={11} rx={2} {...c} />
            <Path d="M7 11V7a5 5 0 0 1 9.9-1" {...c} />
          </>
        ) : name === 'lockTemp' ? (
          // A closed lock: locked, for now — this key can open it again.
          <>
            <Rect x={3} y={11} width={18} height={11} rx={2} {...c} />
            <Path d="M7 11V7a5 5 0 0 1 10 0v4" {...c} />
          </>
        ) : name === 'lockForever' ? (
          // lucide Infinity: no lock at all, because there is no key that opens it — forever.
          <Path d="M12 12c-2-2.67-4-4-6-4a4 4 0 1 0 0 8c2 0 4-1.33 6-4Zm0 0c2 2.67 4 4 6 4a4 4 0 0 0 0-8c-2 0-4 1.33-6 4Z" {...c} />
        ) : name === 'guard' ? (
          // lucide shield-check: Guard, the smart wallet's theft protection — the top-left mark.
          <>
            <Path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" {...c} />
            <Path d="m9 12 2 2 4-4" {...c} />
          </>
        ) : name === 'whitelist' ? (
          // lucide BookUser: the address book.
          <>
            <Path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20" {...c} />
            <Circle cx={12} cy={8} r={2} {...c} />
            <Path d="M15 13a3 3 0 1 0-6 0" {...c} />
          </>
        ) : name === 'ownership' ? (
          // lucide KeyRound: the key in control of the vault. Rounder than the recovery phrase's Key,
          // and in its own colour, so the two rows never read as one.
          <>
            <Path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z" {...c} />
            <Circle cx={16.5} cy={7.5} r={0.5} {...c} />
          </>
        ) : name === 'multisig' ? (
          // lucide Users: more than one signer behind the wallet.
          <>
            <Path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" {...c} />
            <Circle cx={9} cy={7} r={4} {...c} />
            <Path d="M22 21v-2a4 4 0 0 0-3-3.87" {...c} />
            <Path d="M16 3.13a4 4 0 0 1 0 7.75" {...c} />
          </>
        ) : name === 'referral' ? (
          // lucide Gift: invite a friend, both get Premium.
          <>
            <Rect x={3} y={8} width={18} height={4} rx={1} {...c} />
            <Path d="M12 8v13" {...c} />
            <Path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" {...c} />
            <Path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5" {...c} />
          </>
        ) : name === 'actions' ? (
          // lucide Zap: Quick actions.
          <Path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z" {...c} />
        ) : name === 'activity' ? (
          // The clock of Home's Activity button (ActionIcon `history`): all that was done, not only trades.
          <>
            <Circle cx={12} cy={12} r={9} {...c} />
            <Path d="M12 7.5V12l3 2" {...c} />
          </>
        ) : name === 'rate' ? (
          // lucide Star: rate Bitty in the App Store or Google Play.
          <Path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z" {...c} />
        ) : name === 'friend' ? (
          // lucide User: one friend invited with the code.
          <>
            <Circle cx={12} cy={8} r={4} {...c} />
            <Path d="M20 21a8 8 0 0 0-16 0" {...c} />
          </>
        ) : name === 'premium' ? (
          // lucide Crown: premium, halving Bitty's fees.
          <>
            <Path d="M11.562 3.266a.5.5 0 0 1 .876 0L15.39 8.87a1 1 0 0 0 1.516.294L21.183 5.5a.5.5 0 0 1 .798.519l-2.834 10.246a1 1 0 0 1-.956.734H5.81a1 1 0 0 1-.957-.734L2.02 6.02a.5.5 0 0 1 .798-.519l4.276 3.664a1 1 0 0 0 1.516-.294z" {...c} />
            <Path d="M5 21h14" {...c} />
          </>
        ) : name === 'eth' ? (
          // Ether's diamond: the native coin the Legacy ETH row wraps.
          <>
            <Path d="M12 2L5 12.5 12 16.5 19 12.5z" {...c} />
            <Path d="M5 14l7 8 7-8-7 4z" {...c} />
          </>
        ) : name === 'timelock' ? (
          // A clock: the vault's change delay, the waiting period a loosening has to sit out.
          <>
            <Circle cx={12} cy={12} r={9} {...c} />
            <Path d="M12 7v5l3.5 2" {...c} />
          </>
        ) : name === 'autoYield' ? (
          <Path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" {...c} />
        ) : name === 'audit' ? (
          <>
            {/* A page, checked: the contracts' audit report. */}
            <Path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" {...c} />
            <Path d="M14 3v5h5M9 14.5l2 2 4-4" {...c} />
          </>
        ) : name === 'follow' ? (
          <>
            {/* X's own mark, drawn rather than fetched.
            
                FILLED, where every other glyph in this file is a 2pt white stroke. It had to be:
                the logo's two diagonals are different weights and its ends are mitred, which no
                uniform stroke produces — two crossing lines at an even thickness is a
                multiplication sign, which is what this row used to show. */}
            <Path
              fill="#fff"
              stroke="none"
              d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"
            />
          </>
        ) : name === 'terms' ? (
          <>
            {/* A page with ruled lines. */}
            <Path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" {...c} />
            <Path d="M14 3v5h5M9 13h6M9 17h4" {...c} />
          </>
        ) : name === 'wallet' ? (
          <>
            {/* A wallet: its body, the flap over it, and the clasp. */}
            <Rect x={3} y={7} width={18} height={13} rx={2.5} {...c} />
            <Path d="M17 7V5.5a1.5 1.5 0 0 0-1.9-1.45L6 6.5" {...c} />
            <Path d="M21 11h-4a2 2 0 0 0 0 4h4" {...c} />
          </>
        ) : name === 'phrases' ? (
          <>
            {/* A seed phrase: its words, two to a line. */}
            <Rect x={2.5} y={2.5} width={8} height={4.5} rx={1.5} {...c} />
            <Rect x={13.5} y={2.5} width={8} height={4.5} rx={1.5} {...c} />
            <Rect x={2.5} y={9.75} width={8} height={4.5} rx={1.5} {...c} />
            <Rect x={13.5} y={9.75} width={8} height={4.5} rx={1.5} {...c} />
            <Rect x={2.5} y={17} width={8} height={4.5} rx={1.5} {...c} />
            <Rect x={13.5} y={17} width={8} height={4.5} rx={1.5} {...c} />
          </>
        ) : name === 'importKey' ? (
          <>
            {/* lucide KeyRound: one private key. */}
            <Path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z" {...c} />
            <Circle cx={16.5} cy={7.5} r={0.7} {...c} fill="#fff" />
          </>
        ) : name === 'importPhrase' ? (
          <>
            {/* lucide Download: a phrase brought onto this phone. */}
            <Path d="M12 3v12M7 10l5 5 5-5" {...c} />
            <Path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" {...c} />
          </>
        ) : name === 'importMultisig' ? (
          <>
            {/* lucide UserPlus: a multisig this phone joins as one of its owners. */}
            <Path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" {...c} />
            <Circle cx={9} cy={7} r={4} {...c} />
            <Path d="M19 8v6M22 11h-6" {...c} />
          </>
        ) : name === 'bluetooth' ? (
          <Path d="m7 7 10 10-5 5V2l5 5L7 17" {...c} />
        ) : name === 'watch' ? (
          <>
            {/* lucide Eye: looked at, never moved. */}
            <Path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0" {...c} />
            <Circle cx={12} cy={12} r={3} {...c} />
          </>
        ) : name === 'hidden' ? (
          <>
            {/* lucide EyeOff: hidden from the list, and can be brought back. */}
            <Path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49" {...c} />
            <Path d="M14.084 14.158a3 3 0 0 1-4.242-4.242" {...c} />
            <Path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143" {...c} />
            <Path d="m2 2 20 20" {...c} />
          </>
        ) : name === 'newKey' ? (
          <>
            {/* lucide RotateCcwKey: new key after signing — the vault turning to a fresh key. */}
            <Path d="m14.5 9.5 1 1" {...c} />
            <Path d="m15.5 8.5-4 4" {...c} />
            <Path d="M3 12a9 9 0 1 0 9-9 9.74 9.74 0 0 0-6.74 2.74L3 8" {...c} />
            <Path d="M3 3v5h5" {...c} />
            <Circle cx={10} cy={14} r={2} {...c} />
          </>
        ) : name === 'privacy' ? (
          <>
            {/* A shield with a keyhole: the same guard as Security, but about what is kept. */}
            <Path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" {...c} />
            <Circle cx={12} cy={10.5} r={1.8} {...c} />
            <Path d="M12 12.3v3" {...c} />
          </>
        ) : name === 'dailyLimit' ? (
          <>
            {/* A calendar page: a day's budget. */}
            <Rect x={3} y={5} width={18} height={16} rx={2} {...c} />
            <Path d="M3 10h18M8 3v4M16 3v4" {...c} />
            <Path d="M12 13v3l2 1.2" {...c} />
          </>
        ) : name === 'sendNew' ? (
          <>
            {/* lucide Send, a paper plane: what may go out to an address that is not a payee. */}
            <Path d="M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z" {...c} />
            <Path d="m21.854 2.147-10.94 10.939" {...c} />
          </>
        ) : name === 'perTx' ? (
          <>
            {/* A receipt: one transaction's fee. */}
            <Path d="M5 3h14v18l-2.3-1.6L14.4 21l-2.4-1.6L9.6 21l-2.3-1.6L5 21z" {...c} />
            <Path d="M9 8h6M9 12h6M9 16h4" {...c} />
          </>
        ) : name === 'allowlist' ? (
          <>
            {/* lucide ListChecks: the list of what the smart wallet may use at all, each one ticked. */}
            <Path d="m3 17 2 2 4-4" {...c} />
            <Path d="m3 7 2 2 4-4" {...c} />
            <Path d="M13 6h8M13 12h8M13 18h8" {...c} />
          </>
        ) : name === 'delegation' ? (
          // lucide UserCog: the asset manager, someone who manages the wallet for its owner. Not
          // Users, which is the multisig's: more than one owner.
          <>
            <Circle cx={18} cy={15} r={3} {...c} />
            <Circle cx={9} cy={7} r={4} {...c} />
            <Path d="M10 15H6a4 4 0 0 0-4 4v2" {...c} />
            <Path d="m21.7 16.4-.9-.3M15.2 13.9l-.9-.3M16.6 18.7l.3-.9M19.1 12.2l.3-.9M19.6 18.7l-.4-1M16.8 12.3l-.4-1M14.3 16.6l1-.4M20.7 13.8l1-.4" {...c} />
          </>
        ) : name === 'upgrade' ? (
          <>
            {/* lucide CircleArrowUp. */}
            <Circle cx={12} cy={12} r={9} {...c} />
            <Path d="M12 16.5v-9M8 11.5l4-4 4 4" {...c} />
          </>
        ) : name === 'settings' ? (
          <>
            {/* lucide Settings — the cog. This row used to wear the app's own logo, the way an
                app's row looks in iOS Settings, which said "Bitty" where the row is about the
                VAULT's contract version and the upgrade behind it. */}
            <Path
              d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"
              {...c}
              strokeWidth={1.6}
            />
            <Circle cx={12} cy={12} r={3} {...c} />
          </>
        ) : name === 'vault' ? (
          <>
            {/* A safe: the door, its dial, and the handle beside it. The row used to wear a single
                figure, which said "account" — the thing being chosen is not a person but which
                strongbox every row below it is about. */}
            <Rect x={3} y={3} width={18} height={18} rx={2.5} {...c} />
            <Circle cx={10.5} cy={12} r={3} {...c} />
            <Path d="M10.5 8.2v-.9M10.5 15.8v.9M6.7 12h-.9M14.3 12h.9" {...c} />
            <Path d="M17.2 10.2v3.6" {...c} />
          </>
        ) : (
          <>
            <Line x1={3} y1={22} x2={15} y2={22} {...c} />
            <Line x1={4} y1={9} x2={14} y2={9} {...c} />
            <Path d="M14 22V4a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v18" {...c} />
            <Path d="M14 13h2a2 2 0 0 1 2 2v2a2 2 0 0 0 2 2h0a2 2 0 0 0 2-2V9.83a2 2 0 0 0-.59-1.42L18 5" {...c} />
          </>
        )}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {alignItems: 'center', justifyContent: 'center'},
});
