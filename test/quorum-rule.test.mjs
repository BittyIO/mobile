import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sharedQuorum} from '../src/core/quorum-rule.ts';

const q = (threshold, owners) => ({threshold, owners});

test('every network the same: shown', () => {
  assert.deepEqual(sharedQuorum([q(2, 3), q(2, 3)]), q(2, 3));
  assert.deepEqual(sharedQuorum([q(2, 3), 'absent']), q(2, 3));
});

test('one network that is no multisig: not shown', () => {
  assert.equal(sharedQuorum([q(2, 3), 'single']), null);
  assert.equal(sharedQuorum(['single', q(2, 3)]), null);
  assert.equal(sharedQuorum([q(2, 3), q(2, 2), 'single']), null);
});

test('multisigs, but another n of m: only that it is one', () => {
  assert.equal(sharedQuorum([q(2, 3), q(1, 3)]), 'mixed');
  assert.equal(sharedQuorum([q(2, 3), q(2, 2), q(2, 3), 'absent']), 'mixed');
  assert.equal(sharedQuorum([q(2, 3), q(2, 2), 'unknown']), null);
});

test('not known everywhere: not shown', () => {
  assert.equal(sharedQuorum([q(2, 3), 'unknown']), null);
  assert.equal(sharedQuorum(['absent']), null);
  assert.equal(sharedQuorum([]), null);
});
