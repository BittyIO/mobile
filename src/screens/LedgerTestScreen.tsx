import React, {useEffect, useRef, useState} from 'react';
import {ScrollView, StyleSheet, Text, View} from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import {decodeAbiParameters, encodeFunctionData, formatEther, parseAbi, parseEther, sliceHex, type Address, type LocalAccount} from 'viem';
import {publicClientFor} from '@/core/chain';
import {knownAssets} from '@/core/assets';
import {ammAdapters} from '@/core/protocols';
import {GPV2_SETTLEMENT, ORDER_712_TYPES} from '@/core/cow';
import {Button} from '@/components/Button';
import {fetchUniversalRoute} from '@/vault/universal-route';
import {sendFromOwner} from '@/vault/direct';
import {walletLimitOrder, walletMarketSell} from '@/wallet/trade';
import {connectLedger, disconnectLedger, ledgerAccount, ledgerAddress, ledgerError, ledgerPath, scanLedgers, type LedgerDevice, type LedgerStep} from '@/wallet/ledger';
import {useStyles, type Colors, MONO} from '@/theme';

/**
 * TEMPORARY, step 1 of Ledger support: does a real Ledger connect, and what does it show for each
 * kind of signature the normal wallet makes? Removed when the real flow lands. English only.
 *
 * What it sends is on Sepolia. The two mainnet checks are signed to see whether the Ledger can read
 * them there, and thrown away: the swap's nonce is far ahead and its gas price is 1 wei, and the
 * order had expired before it was signed.
 */
const NET = 'sepolia' as const;
const ROUTER_ABI = parseAbi(['function execute(bytes commands, bytes[] inputs, uint256 deadline) payable']);
const ADAPTER_ABI = parseAbi(['function universalRouter() view returns (address)']);
const token = (network: 'sepolia' | 'mainnet', symbol: string): Address => knownAssets(network).find((a) => a.symbol === symbol)!.address as Address;

export function LedgerTestScreen() {
  const styles = useStyles(makeStyles);
  const [log, setLog] = useState<string[]>([]);
  const [found, setFound] = useState<LedgerDevice[]>([]);
  const [session, setSession] = useState<string | null>(null);
  const [address, setAddress] = useState<Address | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const last = useRef('');

  const say = (line: string) => setLog((l) => [...l, `${new Date().toLocaleTimeString()}  ${line}`]);
  const onStep = (s: LedgerStep) => {
    const line = `· ${s.step.replace('signer.eth.steps.', '')}${s.needs !== 'none' ? `  → on the Ledger: ${s.needs}` : ''}`;
    if (line === last.current) return;
    last.current = line;
    say(line);
  };
  useEffect(() => () => stop.current?.(), []);

  const job = (name: string, f: () => Promise<void>) => async () => {
    setBusy(name);
    say(`— ${name}`);
    last.current = '';
    try {
      await f();
      say(`OK: ${name}`);
    } catch (e) {
      const x = e as {shortMessage?: string; message?: string};
      say(`FAILED: ${x?.shortMessage ?? x?.message ?? ledgerError(e).message}`);
    } finally {
      setBusy(null);
    }
  };

  const scan = () => {
    stop.current?.();
    setFound([]);
    say('— Looking for a Ledger');
    stop.current = scanLedgers(setFound, (e) => say(`FAILED: ${e.message}`));
  };
  const connect = (d: LedgerDevice) =>
    job(`Connect ${d.name}`, async () => {
      stop.current?.();
      stop.current = null;
      const id = await connectLedger(d);
      setSession(id);
      setFound([]);
      say(`Model: ${d.deviceModel.name}`);
    });
  const account = (): LocalAccount => {
    const a = ledgerAccount({sessionId: session!, address: address!, path: ledgerPath(0), onStep});
    // Counted, so a flow that asks for several confirmations says so.
    let n = 0;
    const count = <A extends unknown[], R>(kind: string, f: (...x: A) => R) => (...x: A): R => {
      say(`Signature ${++n}: ${kind}`);
      last.current = '';
      return f(...x);
    };
    return {...a, signTransaction: count('transaction', a.signTransaction), signTypedData: count('typed data', a.signTypedData)} as LocalAccount;
  };

  const readAddress = job('Read the address, and check it on the Ledger', async () => {
    const a = await ledgerAddress(session!, ledgerPath(0), true, onStep);
    setAddress(a);
    say(`Address: ${a}`);
    say(`Sepolia balance: ${formatEther(await publicClientFor(NET).getBalance({address: a}))} ETH`);
  });
  const send = job('Send 0.0001 ETH to itself (Sepolia)', async () => {
    const {hash} = await sendFromOwner({account: account(), network: NET, to: address!, value: parseEther('0.0001')});
    say(hash);
    const r = await publicClientFor(NET).waitForTransactionReceipt({hash, timeout: 90_000});
    say(`On chain: ${r.status}`);
  });
  const swap = job('Swap 0.001 WETH to USDC (Sepolia)', async () => {
    const {hash} = await walletMarketSell({account: account(), network: NET, wallet: address!, sellToken: token(NET, 'WETH'), buyToken: token(NET, 'USDC'), amountIn: parseEther('0.001'), slippageBps: 300});
    say(hash);
    const r = await publicClientFor(NET).waitForTransactionReceipt({hash, timeout: 90_000});
    say(`On chain: ${r.status}. The Ledger may now ask once more, for Bitty's fee.`);
  });
  const order = job('CoW order, 10 minutes, priced not to fill (Sepolia)', async () => {
    const uid = await walletLimitOrder({
      account: account(),
      network: NET,
      wallet: address!,
      sellToken: token(NET, 'WETH'),
      buyToken: token(NET, 'USDC'),
      sellAmount: parseEther('0.001'),
      buyAmount: BigInt(1_000_000_000_000),
      validSeconds: 600,
    });
    say(uid);
  });
  const mainnetSwap = job('Mainnet swap: sign only, never sent', async () => {
    const amm = ammAdapters('mainnet')[0];
    const router = await publicClientFor('mainnet').readContract({address: amm, abi: ADAPTER_ABI, functionName: 'universalRouter'});
    const q = await fetchUniversalRoute({network: 'mainnet', tokenIn: token('mainnet', 'WETH'), tokenOut: token('mainnet', 'USDC'), amountIn: parseEther('0.001'), slippageBps: 100});
    if (!q) throw new Error('No route');
    const [commands, inputs, deadline] = decodeAbiParameters([{type: 'bytes'}, {type: 'bytes[]'}, {type: 'uint256'}], sliceHex(q.route, 4));
    await account().signTransaction({
      type: 'eip1559',
      chainId: 1,
      nonce: 9_999_999,
      to: router,
      value: BigInt(0),
      gas: BigInt(300_000),
      maxFeePerGas: BigInt(1),
      maxPriorityFeePerGas: BigInt(1),
      data: encodeFunctionData({abi: ROUTER_ABI, functionName: 'execute', args: [commands, [...inputs], deadline]}),
    });
  });
  const mainnetOrder = job('Mainnet CoW order: sign only, already expired', async () => {
    await account().signTypedData({
      domain: {name: 'Gnosis Protocol', version: 'v2', chainId: 1, verifyingContract: GPV2_SETTLEMENT},
      types: ORDER_712_TYPES,
      primaryType: 'Order',
      message: {
        sellToken: token('mainnet', 'WETH'),
        buyToken: token('mainnet', 'USDC'),
        receiver: address!,
        sellAmount: parseEther('0.001'),
        buyAmount: BigInt(1_000_000_000_000),
        validTo: Math.floor(Date.now() / 1000) - 86_400,
        appData: `0x${'00'.repeat(32)}`,
        feeAmount: BigInt(0),
        kind: 'sell',
        partiallyFillable: false,
        sellTokenBalance: 'erc20',
        buyTokenBalance: 'erc20',
      },
    });
  });
  const disconnect = job('Disconnect', async () => {
    await disconnectLedger(session!);
    setSession(null);
    setAddress(null);
  });

  const off = !!busy;
  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" style={styles.container} contentContainerStyle={styles.body}>
      <Text style={styles.hint}>Test page. Use an account with only Sepolia ETH. Never type your Ledger’s 24 words here.</Text>
      {!session ? <Button title="1. Find my Ledger" onPress={scan} disabled={off} /> : null}
      {found.map((d) => (
        <Button key={d.id} title={`Connect ${d.name}`} onPress={connect(d)} loading={busy === `Connect ${d.name}`} disabled={off} />
      ))}
      {session ? <Button title="2. Read and check the address" onPress={readAddress} disabled={off} /> : null}
      {session && address ? (
        <>
          <Button title="3. Send 0.0001 ETH to itself" onPress={send} disabled={off} />
          <Button title="4. Swap 0.001 WETH to USDC" onPress={swap} disabled={off} />
          <Button title="5. Place a CoW order" onPress={order} disabled={off} />
          <Button title="6. Mainnet swap (not sent)" variant="secondary" onPress={mainnetSwap} disabled={off} />
          <Button title="7. Mainnet CoW order (not sent)" variant="secondary" onPress={mainnetOrder} disabled={off} />
        </>
      ) : null}
      {session ? <Button title="Disconnect" variant="secondary" onPress={disconnect} disabled={off} /> : null}
      <View style={styles.log}>
        {log.map((l, i) => (
          <Text key={i} selectable style={styles.line}>
            {l}
          </Text>
        ))}
      </View>
      {log.length ? <Button title="Copy the log" variant="secondary" onPress={() => Clipboard.setString(log.join('\n'))} /> : null}
    </ScrollView>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    container: {flex: 1, backgroundColor: c.bg},
    body: {padding: 16, gap: 12, paddingBottom: 60},
    hint: {color: c.subtext, fontSize: 14},
    log: {gap: 4},
    line: {color: c.text, fontFamily: MONO, fontSize: 12},
  });
