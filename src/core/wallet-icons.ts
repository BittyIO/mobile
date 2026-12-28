/** What a wallet can be marked with, by its owner, in the order offered. The first is every wallet's until then. */
export const WALLET_ICONS = ['wallet', 'treasury', 'saving', 'investing', 'spending', 'home', 'family', 'travel', 'study', 'work', 'health', 'emergency'] as const;
export type WalletIconName = (typeof WALLET_ICONS)[number];

/** The one kept as `icon`; the first for none, or for one this version does not have. */
export const walletIcon = (icon: string | undefined): WalletIconName => WALLET_ICONS.find((x) => x === icon) ?? WALLET_ICONS[0];
