import React, {useEffect, useMemo, useState} from 'react';
import {ActivityIndicator, Alert, Image, Pressable, ScrollView, StyleSheet, Switch, Text, View} from 'react-native';
import {SettingsGroup, SettingsRow} from '@/components/SettingsRow';
import {useConfirmAction} from '@/components/ConfirmAction';
import {showTx} from '@/components/Toast';
import {useWallet} from '@/wallet/store';
import {useAssetCatalog} from '@/core/asset-catalog';
import {usePending} from '@/vault/pending';
import {relayGasFor} from '@/vault/fee-quote';
import {gateReasonKey, useCapability} from '@/vault/gate';
import {forgetVaultVersion} from '@/vault/vault-abi';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';
import {SettingsIcon} from '@/components/SettingsIcon';
import {ProtocolIcon} from '@/components/ProtocolIcon';
import {useVaultVersionRow} from '@/components/useVaultVersionRow';
import {useAdapterVersions} from '@/components/useAdapterVersions';
import {useNetwork} from '@/core/network-store';
import {useActiveVaultAddress} from '@/core/active-vault';
import {isNamedProtocol, protocolDisplayName, protocolMeta} from '@/core/protocols';
import {useGuardProtocols} from '@/core/guard-catalog';
import {
  autoUpgradeProtocol,
  autoUpgradeVault,
  setAutoUpgradeProtocol,
  setAutoUpgradeVault,
  useAutoUpgradeVersion,
} from '@/core/auto-upgrade-store';
import {useWatching} from '@/vault/watch-only';
import {formatVersion, upgradeAll} from '@/vault/upgrade-adapter';

/**
 * Upgrade — one card, the vault first and then each protocol, a row apiece and all drawn alike,
 * under a column header (Protocol · Auto) as the Earn cards carry theirs. Each row's second line is
 * its version — "1.0.6", or "1.0.5 → 1.0.6" when a newer one is out.
 *
 * A row names what it is, gives its version on the second line, and ends with its Auto upgrade
 * switch. Tapping the row checks THAT one for a new
 * version — or, when one is already known, upgrades to it now (with the usual confirmation).
 * With the switch on, the next operation that needs it carries the upgrade in front of itself in
 * one multicall (see vault/auto-upgrade); every switch starts on.
 */
export function UpgradeScreen() {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const network = useNetwork((s) => s.network);
  const vault = useActiveVaultAddress(network);
  const watching = useWatching(network);
  const version = useVaultVersionRow();
  const adapters = useAdapterVersions();
  const guardList = useGuardProtocols(network);
  // Redraw on a flip: the switches read through the store's functions.
  useAutoUpgradeVersion((s) => s.v);

  // A row per lineage that has a name: an adapter no table names is not something to decide about.
  const protocols = useMemo(
    () =>
      (adapters.statuses ?? []).flatMap((s) => {
        const name = s.addresses.map((a) => protocolMeta(network, a).name).find(isNamedProtocol);
        return name ? [{...s, name: protocolDisplayName(name)}] : [];
      }),
    // guardList: a bridge is named from the guard's own list (see {protocolMeta}), so redraw when it lands.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [adapters.statuses, network, guardList],
  );

  /**
   * Upgrade all: everything behind — the smart wallet and each adapter — in one transaction, one
   * confirmation and one fee, rather than a row at a time. First on the page while anything is.
   */
  const getSigner = useWallet((s) => s.signer);
  const stable = useAssetCatalog(network).find((a) => a.kind === 'stable');
  const upgradeGate = useCapability('upgradeVault');
  const allConfirm = useConfirmAction();
  const adapterUps = (adapters.statuses ?? []).flatMap((s) => (s.upgrade ? [s.upgrade] : []));
  const items = [
    ...(version.target ? [{key: 'vault', icon: <Image source={require('@/assets/logo.png')} style={styles.logo} />, label: t('mobile.settings.upgrade_vault_name'), from: version.target.from ?? '?', to: version.target.to ?? '?'}] : []),
    ...adapterUps.map((u) => ({
      key: u.oldProtocol as string,
      icon: <ProtocolIcon name={protocolDisplayName(u.name)} size={29} />,
      label: t('mobile.settings.upgrade_adapter', {name: protocolDisplayName(u.name)}),
      from: formatVersion(u.currentVersion),
      to: formatVersion(u.latestVersion),
    })),
  ];
  // As on the rows: the relayer accepting is not the upgrade landing, so the row says Confirming
  // until the receipt, then everything is read again.
  const [allTx, setAllTx] = useState<string | null>(null);
  const [allBusy, setAllBusy] = useState(false);
  const allPending = usePending((s) => s.txs.find((x) => x.hash === allTx && x.status === 'pending'));
  useEffect(() => {
    if (allTx && !allPending) {
      setAllTx(null);
      if (vault) forgetVaultVersion(vault, network);
      version.reload();
      adapters.reload();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allTx, allPending]);
  const allWorking = allBusy || !!allPending;
  const allStatus = allPending?.confirmationUnavailable ? 'mobile.home.confirmation_unavailable' : 'vault.confirming';
  const runAll = async () => {
    if (!vault || !stable) return;
    setAllBusy(true);
    const tx = showTx(t('mobile.settings.upgrade_all'), network);
    try {
      const acct = await getSigner();
      const hash = await upgradeAll({account: acct, vault, network, vaultImpl: version.target?.newImpl ?? null, adapters: adapterUps, stableCoin: stable.address});
      tx.success(hash);
      setAllTx(hash);
    } catch (e) {
      tx.error(String((e as Error)?.message ?? e));
    } finally {
      setAllBusy(false);
    }
  };
  const onAll = () => {
    if (allWorking || items.length === 0) return;
    if (!upgradeGate.allowed) return Alert.alert(t('mobile.settings.upgrade_all'), t(gateReasonKey(upgradeGate)!));
    allConfirm.ask({
      title: t('mobile.settings.upgrade_all'),
      rows: items.map((i) => ({key: i.key, icon: i.icon, label: i.label, value: `${i.from} → ${i.to}`})),
      gas: relayGasFor({setup: true}),
      run: runAll,
    });
  };

  const checking = t('mobile.settings.vault_checking');
  // The vault row's second line is its version. What the version row says besides — an app update
  // needed first, a lock in the way — still rides after it; "no new version" and "update available"
  // do not, the version already says both.
  const plain = [t('mobile.settings.vault_no_new_version'), t('vault.upgrade_available'), checking];
  const vaultNote = version.sub && !plain.includes(version.sub) ? version.sub : undefined;

  return (
    <ScrollView showsVerticalScrollIndicator={false} alwaysBounceVertical contentInsetAdjustmentBehavior="automatic" style={styles.container} contentContainerStyle={styles.page}>
      {items.length > 0 || allWorking ? (
        <SettingsGroup>
          <SettingsRow
            icon="upgrade"
            title={t('mobile.settings.upgrade_all')}
            sub={watching ? t('mobile.watch.label') : allWorking ? t(allStatus) : t(items.length === 1 ? 'mobile.settings.upgrade_all_sub_one' : 'mobile.settings.upgrade_all_sub', {n: items.length})}
            onPress={allWorking || watching ? undefined : onAll}
            chevron={!watching}
            last
          />
        </SettingsGroup>
      ) : null}
      <View style={styles.card}>
        <View style={styles.header}>
          <Text style={[styles.headerText, styles.headerName]}>{t('mobile.settings.upgrade_col_protocol')}</Text>
          <Text style={[styles.headerText, styles.autoHead]}>{t('mobile.settings.upgrade_col_auto')}</Text>
        </View>
        <UpgradeRow
          leading={<Image source={require('@/assets/logo.png')} style={styles.logo} />}
          title={t('mobile.settings.upgrade_vault_name')}
          sub={version.checking ? checking : vaultNote ? `${version.value ?? ''} · ${vaultNote}` : version.value}
          busy={version.confirming || version.checking}
          onPress={version.confirming || watching ? undefined : version.onPress}
          on={vault ? autoUpgradeVault(network, vault) : true}
          locked={watching}
          onToggle={(v) => vault && setAutoUpgradeVault(network, vault, v)}
        />
        {adapters.statuses == null ? (
          <UpgradeRow leading={<SettingsIcon name="protocols" />} title={checking} busy />
        ) : (
          protocols.map((p) => {
            // The upgrade the vault can take for this lineage, tapped to run now.
            const up = adapters.upgrades.find((u) => p.upgrade && u.key === `${network}:${p.upgrade.oldProtocol}`);
            const mine = adapters.checking === p.lineage;
            return (
              <UpgradeRow
                key={p.lineage}
                leading={<ProtocolIcon name={p.name} size={29} />}
                // An adapter, not the protocol itself: the vault's own contract that talks to it.
                title={t('mobile.settings.upgrade_adapter', {name: p.name})}
                sub={mine ? checking : up ? up.value : formatVersion(p.version)}
                busy={mine || !!up?.confirming}
                onPress={watching ? undefined : up ? (up.confirming ? undefined : up.onPress) : () => adapters.recheck(p.lineage)}
                on={vault ? autoUpgradeProtocol(network, vault, p.lineage) : true}
                locked={watching}
                onToggle={(v) => vault && setAutoUpgradeProtocol(network, vault, p.lineage, v)}
              />
            );
          })
        )}
      </View>
      {version.sheet}
      {adapters.sheet}
      {allConfirm.sheet}
    </ScrollView>
  );
}

/**
 * One row: mark, name, version under it, Auto upgrade switch.
 *
 * Its own row rather than {SettingsRow}, which is either a switch or a pressable row: this one is
 * both — the body checks or upgrades, the switch on its end flips Auto upgrade — so the switch sits
 * outside the pressable area, where its gesture cannot be taken for a tap on the row.
 */
function UpgradeRow({
  leading,
  title,
  sub,
  busy,
  onPress,
  on,
  locked,
  onToggle,
}: {
  leading: React.ReactNode;
  title: string;
  sub?: string;
  busy?: boolean;
  onPress?: () => void;
  on?: boolean;
  /** The switch shows and does not move: a wallet only watched. */
  locked?: boolean;
  onToggle?: (v: boolean) => void;
}) {
  const styles = useStyles(makeStyles);
  const c = useColors();
  return (
    <View style={styles.row}>
      <Pressable style={({pressed}) => [styles.rowBody, pressed && onPress && styles.pressed]} onPress={onPress} disabled={!onPress}>
        {leading}
        <View style={styles.text}>
          <View style={styles.titleLine}>
            <Text style={styles.title}>{title}</Text>
            {busy ? <ActivityIndicator color={c.subtext} size="small" /> : null}
          </View>
          {sub ? <Text style={styles.sub}>{sub}</Text> : null}
        </View>
      </Pressable>
      <View style={styles.autoCol}>{onToggle ? <Switch value={!!on} disabled={locked} onValueChange={onToggle} /> : null}</View>
    </View>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    container: {flex: 1, backgroundColor: c.bg},
    page: {flexGrow: 1, padding: 16, gap: 20},
    // The Earn card: the card carries the padding, the header sits inside it, and every row draws a
    // hairline on its top edge — one under the header, one between rows.
    card: {backgroundColor: c.card, borderRadius: 20, padding: 16, paddingTop: 20, paddingBottom: 4},
    header: {flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 10},
    headerText: {color: c.subtext, fontSize: 13, fontWeight: '600'},
    headerName: {flex: 1},
    // A fixed column, so the header's label sits over the switches whatever a name runs to.
    autoCol: {width: 64, alignItems: 'flex-end', textAlign: 'right'},
    // The header's label may run wider than the switch column under it; it stays right-aligned over it.
    autoHead: {minWidth: 64, textAlign: 'right'},
    row: {flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border},
    rowBody: {flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12},
    pressed: {opacity: 0.6},
    logo: {width: 29, height: 29, borderRadius: 7},
    text: {flex: 1},
    title: {color: c.text, fontSize: 15, fontWeight: '600'},
    sub: {color: c.subtext, fontSize: 13, marginTop: 2, fontVariant: ['tabular-nums']},
    titleLine: {flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6},
  });
