import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runTwapCancellation, TwapCancellationError} from '../src/vault/twap-cancellation.ts';
import {splitTwapGroups, twapCanCancel, twapVerdict} from '../src/vault/order-view.ts';

const appData = '0xabc';
const now = Math.floor(Date.now() / 1000);
const schedule = {
  appData,
  side: 'sell',
  status: 'active',
  startTime: now - 60,
  partDuration: 600,
  parts: 4,
  lastPostedPart: 0,
  windowEnd: now + 2400,
  twapId: 'twap-1',
};
const part = (status = 'open') => ({uid: '0x01', appData, status, validTo: now + 540});
const group = (status, stopState) =>
  splitTwapGroups([part(status)], new Map([[appData, schedule]]), undefined,
    stopState ? new Map([[appData, stopState]]) : undefined).groups[0];

const effects = (overrides = {}) => {
  const calls = [];
  return {
    calls,
    opts: {
      openPartUids: ['0x01'],
      submitParts: async () => { calls.push('submit'); return '0xhash'; },
      waitForReceipt: async () => { calls.push('receipt'); return {status: 'success'}; },
      onSubmitted: () => calls.push('submitted'),
      onPartsConfirmed: () => calls.push('parts-confirmed'),
      onDeleteStarted: () => calls.push('delete-started'),
      deleteSchedule: async () => { calls.push('delete'); return {ok: true, status: 204}; },
      ...overrides,
    },
  };
};

test('rejected DELETE leaves the schedule stop unconfirmed after part receipt', async () => {
  const {calls, opts} = effects({deleteSchedule: async () => { calls.push('delete'); throw new Error('offline'); }});
  await assert.rejects(runTwapCancellation(opts),
    (e) => e instanceof TwapCancellationError && e.stage === 'schedule_unknown');
  assert.deepEqual(calls, ['submit', 'submitted', 'receipt', 'parts-confirmed', 'delete-started', 'delete']);
});

test('HTTP 503 is a failure, even after a successful part receipt', async () => {
  const {calls, opts} = effects({deleteSchedule: async () => { calls.push('delete'); return {ok: false, status: 503}; }});
  await assert.rejects(runTwapCancellation(opts),
    (e) => e instanceof TwapCancellationError && e.stage === 'schedule_unknown' && e.message.includes('503'));
  assert.equal(calls.filter((call) => call === 'delete').length, 1);
});

test('DELETE and part completion wait for the relay transaction receipt', async () => {
  let resolveReceipt;
  const receipt = new Promise((resolve) => { resolveReceipt = resolve; });
  const {calls, opts} = effects({waitForReceipt: async () => { calls.push('receipt'); return receipt; }});
  const pending = runTwapCancellation(opts);
  await new Promise(setImmediate);
  assert.deepEqual(calls, ['submit', 'submitted', 'receipt']);
  resolveReceipt({status: 'success'});
  await pending;
  assert.deepEqual(calls.slice(-3), ['parts-confirmed', 'delete-started', 'delete']);
});

test('reverted relay transaction does not mark parts or send DELETE', async () => {
  const {calls, opts} = effects({waitForReceipt: async () => { calls.push('receipt'); return {status: 'reverted'}; }});
  await assert.rejects(runTwapCancellation(opts),
    (e) => e instanceof TwapCancellationError && e.stage === 'parts_reverted');
  assert.deepEqual(calls, ['submit', 'submitted', 'receipt']);
});

test('an unconfirmed relay receipt does not send DELETE', async () => {
  const {calls, opts} = effects({waitForReceipt: async () => { calls.push('receipt'); throw new Error('RPC timeout'); }});
  await assert.rejects(runTwapCancellation(opts),
    (e) => e instanceof TwapCancellationError && e.stage === 'parts_unknown');
  assert.deepEqual(calls, ['submit', 'submitted', 'receipt']);
});

test('a relay submission error does not request a schedule stop', async () => {
  const {calls, opts} = effects({submitParts: async () => { calls.push('submit'); throw new Error('signature declined'); }});
  await assert.rejects(runTwapCancellation(opts),
    (e) => e instanceof TwapCancellationError && e.stage === 'parts_submit');
  assert.deepEqual(calls, ['submit']);
});

test('a cancelled part does not hide an active schedule with future slots', () => {
  const g = group('cancelled');
  assert.equal(g.bucket, 'open');
  assert.equal(g.stopUnconfirmed, true);
  assert.equal(twapCanCancel(g), false);
  assert.equal(twapVerdict(g, (key) => key).label, 'mobile.trade.twap_stop_unconfirmed');
});

test('an uncertain DELETE with no open part stays visible without a repeat action', () => {
  const g = group('fulfilled', 'unconfirmed');
  assert.equal(g.bucket, 'open');
  assert.equal(g.stopUnconfirmed, true);
  assert.equal(twapCanCancel(g), false);
});

test('only an accepted stop or server cancelled status can close the schedule', () => {
  assert.equal(group('cancelled', 'confirmed').bucket, 'cancelled');
  const server = {...schedule, status: 'cancelled'};
  const g = splitTwapGroups([part('cancelled')], new Map([[appData, server]])).groups[0];
  assert.equal(g.bucket, 'cancelled');
  assert.equal(g.stopUnconfirmed, false);
});

test('a reported stopped schedule stays open if a current part is still open', () => {
  const server = {...schedule, status: 'cancelled'};
  const g = splitTwapGroups([part()], new Map([[appData, server]])).groups[0];
  assert.equal(g.bucket, 'open');
  assert.equal(g.stopUnconfirmed, true);
  assert.equal(twapCanCancel(g), false);
});
