import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

const js = ts.transpileModule(readFileSync(new URL('../src/core/drag-order.ts', import.meta.url), 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText;
const m = {};
runInNewContext(js, {exports: m});
const plain = (x) => [...x];
const H = {a: 68, b: 72, c: 68, d: 80};
const ids = ['a', 'b', 'c', 'd'];

test('Held and not moved, a row stays, wherever it is', () => {
  for (const id of ids) assert.equal(m.droppedAt(ids, H, id, m.topIn(ids, H, id)), ids);
});

test('A row passes the next one by half of it, down and up', () => {
  assert.deepEqual(plain(m.droppedAt(ids, H, 'a', 35)), ids);
  assert.deepEqual(plain(m.droppedAt(ids, H, 'a', 37)), ['b', 'a', 'c', 'd']);
  assert.deepEqual(plain(m.droppedAt(ids, H, 'd', 208 - 33)), ids);
  assert.deepEqual(plain(m.droppedAt(ids, H, 'd', 208 - 35)), ['a', 'b', 'd', 'c']);
});

test('Pulled to either end it is the first or the last, and no row is ever lost or twice', () => {
  assert.deepEqual(plain(m.droppedAt(ids, H, 'd', 0)), ['d', 'a', 'b', 'c']);
  assert.deepEqual(plain(m.droppedAt(ids, H, 'a', 220)), ['b', 'c', 'd', 'a']);
  let order = ids;
  for (let i = 0; i < 5000; i++) {
    const id = ids[(i * 7) % 4];
    const top = (i * 37) % 289;
    order = m.droppedAt(order, H, id, top);
    assert.deepEqual([...order].sort(), ids);
    // At rest where it was let go: the same place again changes nothing.
    assert.equal(m.droppedAt(order, H, id, top), order);
  }
});
