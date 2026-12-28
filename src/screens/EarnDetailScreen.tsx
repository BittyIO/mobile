import React, {useCallback, useEffect, useLayoutEffect, useMemo, useState} from 'react';
import {Pressable, RefreshControl, ScrollView, StyleSheet, Text, View} from 'react-native';
import Svg, {Path, Rect} from 'react-native-svg';
import {useNavigation, useRoute, type RouteProp} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {Address} from 'viem';
import {SheetCard} from '@/components/SheetCard';
import type {RootStackParamList} from '@/App';
import {TokenIcon} from '@/components/TokenIcon';
import {Amount} from '@/components/Amount';
import {PendingSwitch} from '@/components/PendingSwitch';
import {useConfirmAction} from '@/components/ConfirmAction';
import {showTx} from '@/components/Toast';
import {useWallet} from '@/wallet/store';
import {useWatching} from '@/vault/watch-only';
import {useNetwork} from '@/core/network-store';
import {isTronNetwork, publicClientFor} from '@/core/chain';
import {ADAPTER_ABI} from '@/core/abi';
import {useVaultBalances} from '@/vault/useVaultBalances';
import {useVaultPositions} from '@/vault/useVaultPositions';
import {useFlows} from '@/vault/useFlows';
import {closedPosition, earnedRaw} from '@/vault/flows';
import {balanceOfSymbol, balanceReadFailed} from '@/vault/read';
import {getAutoYields, setAutoYield} from '@/vault/autoyield';
import {fetchProtocolApy, EMPTY_APY, type ProtocolApy} from '@/vault/apy';
import {relayGasFor} from '@/vault/fee-quote';
import {fetchYieldFees} from '@/vault/yield-fee';
import {plannedProtocolUpgrade} from '@/vault/auto-upgrade';
import {InfoIcon} from '@/components/TradeMenu';
import {Sheet} from '@/components/Sheet';
import {useActiveFeePayer} from '@/vault/useFeePayer';
import {usePending} from '@/vault/pending';
import {
  claimLido,
  fetchLidoEta,
  fetchLidoWait,
  getLidoUnstake,
  isQueuedStake,
  NO_UNSTAKE,
  queueSymbol,
  queueUnits,
  type LidoUnstake,
} from '@/vault/lido';
import {TRON_STAKE, tronUnstakeDays} from '@/vault/tron-stake';
import {useOwnerEnergy} from '@/vault/useOwnerEnergy';
import {ProgressRing, leftUnit} from '@/components/ProgressRing';
import {useVaultWrite} from '@/components/useVaultWrite';

import {protocolDisplayName} from '@/core/protocols';
import {formatUnits} from 'viem';
import {displaySymbol, fmtNum} from '@/core/format';
import {useColors, useStyles, type Colors} from '@/theme';
import {useT} from '@/i18n';
import {useAssetCatalog} from '@/core/asset-catalog';
import {GateHint, LockIcon, useLockLevel} from '@/components/LockNotice';
import {EarnFeeRate, PremiumIcon, usePremiumCheck} from '@/components/PremiumNudge';
import {useYieldFeeRates} from '@/components/useYieldFeeRates';
import {useCapability} from '@/vault/gate';

/**
 * One Earn position, in full.
 *
 * The Earn row used to expand into a strip holding a toggle and two buttons, which fit the English
 * words and nothing longer. This is where that strip went, and the room it buys is spent on the
 * two things a row could never show: what Auto-Yield actually does, and what the rate has been
 * doing. Everything is re-derived live from the stores — the route is addressed by protocol and
 * asset, so nothing stale is carried through the navigation.
 */
export function EarnDetailScreen() {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const {params} = useRoute<RouteProp<RootStackParamList, 'EarnDetail'>>();
  const {protocol, asset, name, lend} = params;

  const network = useNetwork((s) => s.network);
  const getSigner = useWallet((s) => s.signer);
  // Watched only: the position is shown, its buttons are off.
  const watching = useWatching(useNetwork((s) => s.network));
  const c = useColors();
  const bal = useVaultBalances(network);
  // In wallet mode (core/account-mode) the wallet's own positions and queue; the vault's ledgers,
  // yield fee and Auto-Yield are the vault's alone.
  const walletOn = bal.kind === 'wallet';
  const pos = useVaultPositions(bal.readAt, network);
  const flows = useFlows(bal.vault, network);

  /**
   * Pull to re-read what the vault holds here.
   *
   * This page is opened straight after a deposit or a withdrawal, and those settle on chain some
   * seconds after the form that sent them has gone — so the figure it shows is routinely one
   * operation out of date, with no way to ask again short of leaving and coming back. All three
   * reads go: the balance funds the next deposit, the position is the deposited amount itself, and
   * the flows are what it has earned. The rate is asked again too, so Earned and APY are both
   * as of the pull.
   *
   * The spinner is tied to a load actually being in flight rather than to the gesture, so a pull
   * that finds nothing to fetch does not leave it turning. `pulled` clears whenever the reads go
   * quiet, which also covers a refresh that was already running when the gesture arrived.
   */
  const [pulled, setPulled] = useState(false);
  const busy = pos.loading || bal.loading || flows.loading;
  useEffect(() => {
    if (!busy) setPulled(false);
  }, [busy]);
  const [apyNonce, setApyNonce] = useState(0);
  const onRefresh = useCallback(() => {
    setPulled(true);
    bal.refresh();
    pos.refresh();
    flows.refresh();
    setApyNonce((n) => n + 1);
  }, [bal.refresh, pos.refresh, flows.refresh]);
  const {ask, sheet} = useConfirmAction();

  const catalog = useAssetCatalog(network);
  const meta = catalog.find((a) => a.address.toLowerCase() === asset.toLowerCase());
  const symbol = meta?.symbol ?? params.symbol;
  const sym = displaySymbol(symbol);

  const position = pos.positions.find(
    (p) => p.symbol === symbol && p.protocol?.toLowerCase() === protocol.toLowerCase(),
  );
  const free = bal.balances && !balanceReadFailed(bal.balances, symbol) ? balanceOfSymbol(bal.balances, symbol) : null;

  // The calendar in the header opens what the position made each UTC day. Not on Tron: the server
  // keeps no Tron history, and TRON Stake makes energy, not a daily amount.
  const decimals = position?.decimals ?? meta?.decimals;
  const noDaily = isTronNetwork(network);
  useLayoutEffect(() => {
    nav.setOptions({
      headerRight: () =>
        noDaily ? null : (
        <Pressable
          onPress={() => nav.navigate('DailyEarnings', {protocol, asset, symbol: sym, decimals})}
          hitSlop={10}
          style={styles.headerBtn}
          accessibilityRole="button"
          accessibilityLabel={t('mobile.earn.daily_title')}>
          <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
            <Rect x={3.5} y={5} width={17} height={15.5} rx={3} stroke={c.accent} strokeWidth={2} />
            <Path d="M3.5 10h17M8 3v4M16 3v4" stroke={c.accent} strokeWidth={2} strokeLinecap="round" />
          </Svg>
        </Pressable>
      ),
    });
  }, [nav, t, c, styles, protocol, asset, sym, decimals, noDaily]);
  const held = Number(position?.formatted ?? '0');
  /**
   * Anything at all in the vault opens the deposit form — the relayer's float is NOT subtracted
   * here.
   *
   * It was, and the button went dead on a vault holding four dollars against a ten dollar float:
   * a page showing a balance, with the one thing to do about it greyed out and no word on why.
   * The money is real and the owner should feel it; the float is a constraint on the AMOUNT, so
   * it belongs where the amount is set — the form's Max stops short of it, and its source sheet
   * names it as the row that cannot be chosen.
   *
   * Which is also why Available below is the plain balance: this page says what is held, the form
   * says what can be moved.
   */
  // A lock pauses deposits and the auto route; withdrawing and claiming stay open.
  const depositGate = useCapability('deposit');
  const lockLevel = useLockLevel();
  const depositLocked = !walletOn && lockLevel > 0 && !depositGate.allowed;
  const autoGate = useCapability('setAutoYielding');
  const canDeposit = (walletOn || depositGate.allowed) && free != null && Number(free) > 0;
  /**
   * What the position has made: its balance now, less the principal the flow ledger says went in.
   * Null until both the position and the ledger have landed — a zero there would read as "earned
   * nothing" when the truth is "not known yet".
   */
  const earned = (() => {
    if (!flows.flows || (!position && (pos.loading || pos.error))) return null;
    // Withdrawn in full, it still earned what it earned.
    const p = position ?? closedPosition(protocol, asset, lend ? 'supplied' : 'staked');
    const raw = earnedRaw(p, flows.flows, network);
    const decimals = position?.decimals ?? meta?.decimals;
    return raw != null && decimals != null ? Number(formatUnits(raw, decimals)) : null;
  })();

  // ── live rate, and the series it feeds ────────────────────────────────
  const [apy, setApy] = useState<ProtocolApy>(EMPTY_APY);
  useEffect(() => {
    let live = true;
    // Aave rates are per asset, Sky's and Lido's per adapter; ask for the one this route is.
    fetchProtocolApy({
      network,
      aaveAssets: lend ? [asset as Address] : [],
      skyProtocols: name === 'Sky' ? [protocol as Address] : [],
      lidoProtocols: name === 'Lido' ? [protocol as Address] : [],
    })
      .then((r) => live && setApy(r))
      .catch(() => {});
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [network, asset, protocol, name, lend, apyNonce]);
  const rate = useMemo(
    () => apy.protocolApy.get(protocol.toLowerCase()) ?? apy.assetApy.get(asset.toLowerCase()) ?? null,
    [apy, protocol, asset],
  );

  // ── Bitty's fee on what this earns ─────────────────────────────────────
  /**
   * The rate the vault's own adapter clone charges (none on a clone older than the fee, until the
   * owner upgrades it). What a position owes is not shown. Read again with every pull and after a
   * deposit or withdrawal.
   *
   * Builds before 1.2.0 take the fee when the position is withdrawn, and the sheet says so; the
   * 1.2.0 builds do not, so for them it does not. Null until the build's version is read.
   */
  // Premium halves the share of what is earned while it is on (adapter 1.3.0+).
  const premium = usePremiumCheck(bal.vault, network, walletOn);
  // Bitty's share, and a premium vault's (the same where the build has no premium rate).
  const {full: feeBps, premium: premiumBps} = useYieldFeeRates(bal.vault, network, protocol, `${pos.positions?.length}:${apyNonce}`);
  const [feeAtWithdraw, setFeeAtWithdraw] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    // With Auto upgrade on, the next call upgrades an old clone first, so the rate is the new build's.
    const next = bal.vault ? plannedProtocolUpgrade(bal.vault, network, protocol) : null;
    // The build the fee is charged by: the one Auto upgrade moves the clone to, else this one.
    publicClientFor(network)
      .readContract({address: (next ?? protocol) as Address, abi: ADAPTER_ABI, functionName: 'protocolVersion'})
      .then((v) => live && setFeeAtWithdraw(v < 1_002_000n))
      .catch(() => live && setFeeAtWithdraw(null));
    return () => {
      live = false;
    };
  }, [bal.vault, network, protocol, asset, pos.positions, apyNonce]);
  // Premium on, or bought with the next deposit: the premium rate, the full one struck beside it.
  const feeHalved = premium.halved && premiumBps < feeBps;
  const feePct = (feeHalved && premium.on ? premiumBps : feeBps) / 100;
  const [feeInfo, setFeeInfo] = useState(false);

  // ── auto-yield ────────────────────────────────────────────────────────
  const [autoOn, setAutoOn] = useState(false);
  const [autoBusy, setAutoBusy] = useState(false);
  /**
   * The route change the relayer accepted and the chain has not mined yet, with the position it
   * sets. The switch spins until the receipt is in: read back before then, the chain still has the
   * old route and the switch would jump back as if the change had not taken.
   */
  const [autoTx, setAutoTx] = useState<{hash: string; on: boolean} | null>(null);
  const autoReceipt = usePending((s) => s.txs.find((x) => x.hash === autoTx?.hash));
  const autoTxStatus = autoReceipt?.status;
  const autoConfirming = !!autoTx && (autoTxStatus === undefined || autoTxStatus === 'pending');
  // The keeper's sweeps are relayed and billed to the vault, so with the owner's wallet paying the
  // network fee nothing ever sweeps. Turning it on is refused and says why; one already on can
  // still be turned off.
  const ownerPays = useActiveFeePayer(network).payer === 'owner';
  const stable = catalog.find((a) => a.kind === 'stable');
  const loadAuto = () => {
    if (bal.vault) {
      getAutoYields(bal.vault, network, [asset as Address]).then((m) =>
        setAutoOn((m.get(asset.toLowerCase()) ?? '').toLowerCase() === protocol.toLowerCase()),
      );
    }
  };
  // Again once a write confirms (positions re-read then): a withdraw may have turned it off.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (!autoTx) loadAuto(); }, [bal.vault, network, asset, protocol, pos.positions]);
  // The route change settled: confirmed, the switch takes the position it set; otherwise the chain says.
  useEffect(() => {
    if (!autoTx || autoTxStatus === undefined || autoTxStatus === 'pending') return;
    if (autoTxStatus === 'confirmed') setAutoOn(autoTx.on);
    else loadAuto();
    setAutoTx(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoTx, autoTxStatus]);

  const toggleAuto = async () => {
    if (!bal.vault || !stable) return;
    setAutoBusy(true);
    const tx = showTx(t(autoOn ? 'mobile.actions.auto_yield_off' : 'mobile.actions.auto_yield_set', {token: sym}), network);
    try {
      const acct = await getSigner();
      const hash = await setAutoYield({
        account: acct,
        vault: bal.vault,
        network,
        asset: asset as Address,
        // Turning it off clears the route; the contract reads the zero address as "no route".
        protocol: (autoOn ? '0x0000000000000000000000000000000000000000' : protocol) as Address,
        stableCoin: stable.address,
      });
      tx.success(hash);
      setAutoTx({hash, on: !autoOn});
    } catch (e) {
      tx.error(String((e as Error)?.message ?? e));
    } finally {
      setAutoBusy(false);
    }
  };

  const go = (mode: 'deposit' | 'withdraw') =>
    nav.navigate('EarnAction', {
      mode,
      protocol,
      asset,
      symbol,
      decimals: meta?.decimals ?? 18,
      max: mode === 'deposit' ? free ?? '0' : position?.formatted ?? '0',
      // On a withdraw the form offers to turn this off in the same transaction: see EarnAction.
      autoOn: mode === 'withdraw' && autoOn,
      lend,
      firstDeposit: mode === 'withdraw' && !!position?.noClone,
    });

  const autoLabel = t(lend ? 'mobile.earn.auto_supply' : 'mobile.earn.auto_yield');

  // ── the staking queue (Lido's, or TRON Stake's unstake) ───────────────
  /**
   * A Lido withdraw files a request that finalizes days later and then has to be claimed, as WETH,
   * back into the vault. Until then the ETH is in neither the position nor the balance above, so
   * it is shown here — still unstaking, then claimable with the button to claim it. TRON Stake's
   * unstake is the same shape: Tron unlocks the TRX after its delay, and a claim brings it back as
   * WTRX.
   */
  const isLido = isQueuedStake(name);
  // TRON Stake pays energy to the owner rather than yield; its keeper-run Auto-Yield does not run
  // on Tron (the server indexes no Tron vault), so that card is not offered for it.
  const isTronStake = name === TRON_STAKE;
  // Only this network's wait: 14 days on mainnet, 1 on Nile.
  const unstakeDays = tronUnstakeDays(network);
  const unstakeWait = unstakeDays === 1 ? t('mobile.earn.unstake_wait_one') : t('mobile.earn.unstake_wait', {n: unstakeDays});
  const energy = useOwnerEnergy(network, pos.positions);
  // Lido's expected wait for a withdrawal asked for now, before anything is queued: what a withdraw
  // commits to. Rounded to whole days (it is an estimate that moves with the queue), hours below one.
  const [lidoWait, setLidoWait] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    setLidoWait(null);
    if (!isLido || isTronStake) return;
    fetchLidoWait(network)
      .then((w) => live && setLidoWait(w))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [isLido, isTronStake, network]);
  const lidoWaitText =
    lidoWait == null
      ? null
      : lidoWait >= 86_400
        ? `~${Math.round(lidoWait / 86_400) === 1 ? t('mobile.earn.unstake_wait_one') : t('mobile.earn.unstake_wait', {n: Math.round(lidoWait / 86_400)})}`
        : `~${leftUnit(lidoWait, t).join(' ')}`;
  const [unstake, setUnstake] = useState<LidoUnstake>(NO_UNSTAKE);
  const loadUnstake = useCallback(() => {
    if (!isLido || !bal.readAt) return;
    getLidoUnstake(bal.readAt, protocol as Address, network)
      .then(setUnstake)
      .catch(() => {});
  }, [isLido, bal.readAt, protocol, network]);
  // Again with every pull, and after a withdraw (this page is where that form returns to).
  useEffect(loadUnstake, [loadUnstake, pos.positions]);
  // Lido's estimate for what is still queued, and a clock for its ring (a minute is plenty: it is
  // shown in days or hours).
  const [eta, setEta] = useState<{start: number; end: number} | null>(null);
  const pendingKey = unstake.pendingIds.join(',');
  useEffect(() => {
    let live = true;
    setEta(null);
    // A queue that knows its own unlocks (Tron's) needs no estimate from anywhere else.
    if (unstake.eta !== undefined) {
      setEta(unstake.eta);
      return;
    }
    fetchLidoEta(network, unstake.pendingIds)
      .then((e) => live && setEta(e))
      .catch(() => {});
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [network, pendingKey]);
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    if (!eta) return;
    const id = setInterval(() => setNow(Date.now() / 1000), 60_000);
    return () => clearInterval(id);
  }, [eta]);
  const claim = useVaultWrite(() => {
    loadUnstake();
    bal.refresh();
  });
  /** The wallet claims in its own name: Lido's finalized requests, or Tron's unlocked TRX. */
  const claimFromWallet = async () => {
    const tx = showTx(`${t('vault.claim')} · ${fmtEth(unstake.claimable)} ${queueSym}`, network);
    try {
      const account = await useWallet.getState().walletSigner();
      const {walletClaim} = require('@/wallet/earn') as typeof import('@/wallet/earn');
      const {hash} = await walletClaim({account, network, protocol: protocol as Address, ids: unstake.claimableIds});
      tx.success(hash);
      setTimeout(() => {
        loadUnstake();
        bal.refresh();
      }, 6000);
    } catch (e) {
      tx.error(String((e as Error)?.message ?? e));
    }
  };
  // The queue pays back the native coin: ETH for Lido, TRX for TRON Stake.
  const fmtEth = (wei: bigint) => fmtNum(Number(formatUnits(wei, queueUnits(network))));
  const queueSym = queueSymbol(network);

  return (
    <ScrollView
      style={styles.container}
      // The header's room is left to iOS, as on every pushed page: the height known here is a guess for
      // the first moments, and the page moved when the real one came.
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={[styles.body, {paddingTop: 8}]}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={pulled && busy}
          onRefresh={onRefresh}
          tintColor={c.text}
          colors={[c.accent]}
        />
      }>
      {/* Who and what, with the rate it pays. */}
      <View style={styles.head}>
        <TokenIcon symbol={symbol} size={40} network={network} />
        <View style={styles.headText}>
          <Text style={styles.sym}>{sym}</Text>
          {/* The versioned name, as the Earn list's chip and the services list already show it.
              `name` itself stays the adapter's registry name — the rate lookup below compares
              against it — and Aave's happens to carry its version while Sky's and Lido's do not,
              which is what left this page naming the brand next to two that named the release. */}
          <Text style={styles.sub}>{protocolDisplayName(name)}</Text>
        </View>
        {rate != null ? (
          <View style={styles.apyPill}>
            <Text style={styles.apyText}>{t('mobile.earn.apy_rate', {rate: rate.toFixed(2)})}</Text>
          </View>
        ) : null}
        {isTronStake && energy && energy.perTrxPerDay > 0 ? (
          <View style={styles.apyPill}>
            <Text style={styles.apyText}>{t('mobile.earn.energy_rate', {rate: energy.perTrxPerDay.toFixed(1)})}</Text>
          </View>
        ) : null}
      </View>

      {/* What staking TRX buys: energy for the owner's own Tron transactions, not yield. */}
      {isTronStake ? (
        <View style={styles.card}>
          <Row
            label={t('mobile.earn.energy_yours')}
            value={energy ? `${fmtNum(Math.max(0, energy.limit - energy.used))} / ${fmtNum(energy.limit)}` : '—'}
          />
          <Row
            label={t('mobile.earn.energy_from_stake')}
            value={energy ? `≈ ${fmtNum(Math.floor(held * energy.perTrxPerDay))}` : '—'}
          />
          <Text style={styles.explain}>{t('mobile.earn.energy_what')}</Text>
        </View>
      ) : null}

      <View style={styles.card}>
        {/* No position because the read failed is not known to be empty: a dash, not 0. */}
        <Row label={t('mobile.earn.detail_position')} value={!position && pos.error ? '—' : `${fmtNum(held)} ${sym}`} />
        {earned != null && earned > 0 ? (
          <Row label={t('mobile.earn.detail_earned')} value={`+${fmtNum(earned)} ${sym}`} tone="good" />
        ) : null}
        {/* BALANCE, not "available". What the vault holds of this coin is a fact; whether any of it
            can be deposited is a question the form answers, and on a balance under the relayer's
            float the answer is none of it — so calling the figure available was the one thing it
            could not be called. */}
        <Row label={t('vault.balance')} value={free != null ? `${fmtNum(Number(free))} ${sym}` : '—'} />
        {/* Said, not left out: Bitty's share of what this earns - 0% on an adapter older than the
            fee - and, once there is one, what the position owes, paid when it is withdrawn. */}
        <View style={styles.row}>
          {premium.crown ? <PremiumIcon size={17} inline={false} /> : <Text style={styles.rowLabel}>{t('mobile.trade.bitty_fee')}</Text>}
          <View style={styles.feeValue}>
            <Text style={styles.rowValue}>
              {feeBps > 0 && feeHalved ? (
                // Premium on, or bought with the next deposit (the box over its Confirm).
                <EarnFeeRate full={feeBps / 100} half={premiumBps / 100} halved />
              ) : (
                <Amount v={feeBps > 0 ? t('mobile.earn.fee_of_earnings', {pct: feePct}) : '0%'} size={15} />
              )}
            </Text>
            {/* What the fee is, in a sheet: the line under the card said it, and crowded it. */}
            {feeBps > 0 ? (
              <Pressable onPress={() => setFeeInfo(true)} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('mobile.trade.bitty_fee')}>
                <InfoIcon color={c.subtext} size={16} />
              </Pressable>
            ) : null}
          </View>
        </View>
      </View>

      {/* Lido's withdrawal queue, a card of its own: what is still unstaking, and what is ready —
          with the claim on that row, where the amount it brings back is. Always drawn on Lido, as
          on the web, so the place to look exists before there is anything in it. */}
      {isLido ? (
        <View style={styles.card}>
          {/* Tron's own unstake delay on this network, before the amounts it applies to. */}
          {isTronStake ? <Row label={t('mobile.earn.unstake_wait_label')} value={unstakeWait} /> : null}
          {/* Lido's: its own current estimate for a new withdrawal. */}
          {!isTronStake && lidoWaitText ? <Row label={t('mobile.earn.unstake_wait_label')} value={lidoWaitText} /> : null}
          <View style={styles.row}>
            <Text style={styles.rowLabel}>{t('vault.unstaking')}</Text>
            <View style={styles.claimRight}>
              {/* Lido's estimate, while anything is queued: the ring runs from the first request to
                  the last one's expected finalization. Approximate, so "~" and never red. */}
              {unstake.unstaking > 0n && eta ? (
                <View style={styles.etaRow}>
                  <ProgressRing
                    size={16}
                    calm
                    done={Math.min(1, Math.max(0, (now - eta.start) / (eta.end - eta.start)))}
                    left={eta.end - now}
                  />
                  <Text style={styles.eta}>~{leftUnit(eta.end - now, t).join(' ')}</Text>
                </View>
              ) : null}
              <Text style={styles.rowValue}>
                <Amount v={`${fmtEth(unstake.unstaking)} ${queueSym}`} size={15} />
              </Text>
            </View>
          </View>
          <View style={styles.row}>
            <Text style={styles.rowLabel}>{t('vault.claimable')}</Text>
            <View style={styles.claimRight}>
              <Text style={[styles.rowValue, unstake.claimable > 0n && styles.rowValueGood]}>
                <Amount v={`${fmtEth(unstake.claimable)} ${queueSym}`} size={15} color={unstake.claimable > 0n ? c.success : undefined} />
              </Text>
              <Pressable
                style={({pressed}) => [styles.claimBtn, (watching || (!walletOn && !claim.ready) || unstake.claimableIds.length === 0) && styles.btnFaded, pressed && styles.pressed]}
                disabled={watching || (!walletOn && !claim.ready) || unstake.claimableIds.length === 0}
                hitSlop={6}
                onPress={() =>
                  walletOn
                    ? claimFromWallet()
                    : claim.run('claim', `${t('vault.claim')} · ${fmtEth(unstake.claimable)} ${queueSym}`, (b) =>
                        claimLido({...b, protocol: protocol as Address, ids: unstake.claimableIds}),
                      )
                }>
                <Text style={styles.claimText}>{t('vault.claim')}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}

      {isTronStake || walletOn ? null : (
      <View style={styles.card}>
        <View style={styles.autoRow}>
          <Text style={styles.autoLabel}>{autoLabel}</Text>
          <PendingSwitch
            value={autoOn}
            pending={autoBusy || autoConfirming}
            disabled={watching || (ownerPays && !autoOn) || !autoGate.allowed || autoConfirming}
            onValueChange={() =>
              ask({
                title: autoLabel,
                message: protocolDisplayName(name),
                gas: relayGasFor({}),
                run: toggleAuto,
              })
            }
          />
        </View>
        <Text style={styles.explain}>{autoReceipt?.confirmationUnavailable
          ? t('mobile.home.confirmation_unavailable')
          : t(lend ? 'mobile.earn.auto_supply_what' : 'mobile.earn.auto_yield_what', {symbol: sym})}</Text>
        <GateHint gate={autoGate} />
        {ownerPays ? (
          <Pressable onPress={() => nav.navigate('NetworkFee')} hitSlop={6}>
            <Text style={styles.ownerPays}>{t('mobile.earn.auto_needs_vault_fee')}</Text>
          </Pressable>
        ) : null}
        {/* No protocol mark here. The venue is already named at the top of the page, and under a
            sentence explaining what the switch does a logo read as part of the explanation —
            as if the paragraph were about the protocol rather than about the switch. */}
      </View>
      )}

      {/* Side by side, the same pills the pair screen's Buy / Sell bar uses — and in the same
          order it puts them: the quiet one left, the one that commits money right. */}
      <View style={styles.actions}>
        {/* Always drawn, greyed when there is nothing to take out: hiding it collapsed the pair
            into one full-width button, and the page changed shape depending on the balance. */}
        <Pressable
          style={[styles.btn, styles.wdBtn]}
          disabled={watching || held <= 0}
          onPress={() => go('withdraw')}>
          <Text style={[styles.secText, (watching || held <= 0) && styles.secTextOff]} numberOfLines={1}>
            {t(isTronStake ? 'vault.unstake' : 'vault.withdraw')}
          </Text>
        </Pressable>
        {/* Nothing free in the vault, nothing to put in — and null while the balances load, which
            is also not a moment to start a deposit. Faded rather than recoloured: that is what
            every other primary button in the app does when it is disabled. */}
        {/* A lock refuses a deposit (a withdrawal still goes through): the button keeps its words,
            disabled behind the lock's icon, as every refused confirm does. */}
        <Pressable
          style={[styles.btn, styles.depBtn, (watching || !canDeposit) && styles.btnFaded]}
          disabled={watching || !canDeposit}
          onPress={() => go('deposit')}>
          <View style={styles.btnRow}>
            {depositLocked ? <LockIcon level={lockLevel as 1 | 2} /> : null}
            <Text style={styles.priText} numberOfLines={1}>{t(isTronStake ? 'vault.stake' : lend ? 'vault.supply' : 'vault.deposit')}</Text>
          </View>
        </Pressable>
      </View>
      {depositLocked || walletOn ? null : <GateHint gate={depositGate} />}
      {sheet}
      {claim.sheet}
      <Sheet visible={feeInfo} title={t('mobile.trade.bitty_fee')} onClose={() => setFeeInfo(false)}>
        <SheetCard>
        <Text style={styles.feeSheetText}>
          {t('mobile.earn.fee_what', {pct: feePct})}
          {feeAtWithdraw ? ` ${t('mobile.earn.fee_at_withdraw')}` : ''}
        </Text>
        </SheetCard>
      </Sheet>
    </ScrollView>
  );
}

function Row({label, value, tone}: {label: string; value: string; tone?: 'good'}) {
  const styles = useStyles(makeStyles);
  const c = useColors();
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={[styles.rowValue, tone === 'good' && styles.rowValueGood]}>
        <Amount v={value} size={15} color={tone === 'good' ? c.success : undefined} />
      </Text>
    </View>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    headerBtn: {width: 44, height: 44, alignItems: 'center', justifyContent: 'center'},
    nudge: {paddingHorizontal: 0, paddingBottom: 4},
    container: {flex: 1, backgroundColor: c.bg},
    body: {flexGrow: 1, padding: 16, paddingBottom: 32, gap: 12},
    head: {flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 4},
    headText: {flex: 1},
    sym: {color: c.text, fontSize: 20, fontWeight: '700'},
    sub: {color: c.subtext, fontSize: 13, marginTop: 2},
    apyPill: {backgroundColor: c.successSoft, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4},
    apyText: {color: c.success, fontSize: 13, fontWeight: '700'},
    card: {backgroundColor: c.card, borderRadius: 20, borderCurve: 'continuous', padding: 16, gap: 10},
    row: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12},
    feeValue: {flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1},
    feeSheetText: {color: c.text, fontSize: 15, lineHeight: 22},
    rowLabel: {color: c.subtext, fontSize: 14, flexShrink: 1},
    rowValue: {color: c.text, fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums']},
    rowValueGood: {color: c.success},
    // A few points off the padding edge: a UISwitch fills its 51×31 box exactly, so flush
    // against the card it crowds the rounded corner it sits under.
    autoRow: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingRight: 4},
    autoLabel: {color: c.text, fontSize: 15, fontWeight: '600', flex: 1},
    explain: {color: c.subtext, fontSize: 13, lineHeight: 19},
    ownerPays: {color: c.warning, fontSize: 13, lineHeight: 19},
    actions: {flexDirection: 'row', gap: 12, marginTop: 8},
    btnRow: {flexDirection: 'row', alignItems: 'center', gap: 8},
    btn: {flex: 1, minHeight: 50, paddingVertical: 8, borderRadius: 25, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12},
    depBtn: {backgroundColor: c.accent},
    btnFaded: {opacity: 0.5},
    wdBtn: {backgroundColor: c.buttonSecondary},
    // Disabled changes the label only. The fill stays the one grey either way: switching it too
    // made the button look like a different control depending on the balance, and fading it with
    // `opacity` let the page show through and read as a rendering fault.
    secTextOff: {color: c.subtext},
    priText: {color: c.onAccent, fontSize: 17, fontWeight: '700'},
    secText: {color: c.textMuted, fontSize: 17, fontWeight: '700'},
    claimRight: {flexDirection: 'row', alignItems: 'center', gap: 10},
    etaRow: {flexDirection: 'row', alignItems: 'center', gap: 4},
    eta: {color: c.subtext, fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums']},
    claimBtn: {backgroundColor: c.accent, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6},
    claimText: {color: c.onAccent, fontSize: 14, fontWeight: '700'},
    pressed: {opacity: 0.7},
  });
