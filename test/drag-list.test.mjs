import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

const compile = (path) => ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX}}).outputText;
const plain = (x) => JSON.parse(JSON.stringify(x));

/** The list with the screen's thread apart, as on the phone: a write from React waits until the task is over, a read does not wait for it. */
function list(ids) {
  let onScreen = false;
  let waiting = [];
  const reactions = [];
  const write = (fn) => (onScreen ? fn() : waiting.push(fn));
  const screen = (fn) => {
    onScreen = true;
    fn();
    for (const r of reactions) {
      const now = r.of();
      r.then(now, r.before);
      r.before = now;
    }
    onScreen = false;
  };
  const taskOver = () => {
    const now = waiting;
    waiting = [];
    screen(() => now.forEach((fn) => fn()));
  };
  const useSharedValue = (at) => ({
    get value() {
      return at;
    },
    set value(next) {
      write(() => (at = next));
    },
    modify: (change) => write(() => (at = change(at))),
  });
  const rows = {};
  const pan = () => {
    const g = {on: {}};
    for (const k of ['enabled', 'maxPointers', 'activateAfterLongPress', 'hitSlop']) g[k] = () => g;
    for (const k of ['onStart', 'onUpdate', 'onFinalize']) g[k] = (fn) => ((g.on[k] = fn), g);
    return g;
  };
  const load = (path, deps) => {
    const exports = {};
    runInNewContext(compile(path), {exports, require: (n) => deps[n] ?? assert.fail(`needs ${n}`)});
    return exports;
  };
  const jsx = (type, props, key) => ({type, props, key});
  const {DragList} = load('../src/components/DragList.tsx', {
    react: {useMemo: (fn) => fn(), useState: (v) => [v, () => {}]},
    'react/jsx-runtime': {jsx, jsxs: jsx, Fragment: 'fragment'},
    'react-native-gesture-handler': {Gesture: {Pan: pan}, GestureDetector: 'detector'},
    'react-native-reanimated': {
      default: {View: 'view'},
      Easing: {out: (x) => x, cubic: 0},
      interpolateColor: () => '',
      runOnJS: (fn) => fn,
      useAnimatedReaction: (of, then) => reactions.push({of, then, before: null}),
      useAnimatedStyle: (fn) => fn,
      useSharedValue,
      withTiming: (to) => to,
    },
    '@/core/drag-order': load('../src/core/drag-order.ts', {}),
  });
  const saved = [];
  const outer = DragList({ids, render: (id) => id, onOrder: (o) => saved.push(plain(o)), look: {radius: 0, inset: 0, rest: '', up: '', end: 52}});
  for (const el of outer.type(outer.props).props.children) {
    const {gesture, children: view} = el.type({...el.props, id: el.props.id}).props;
    rows[el.props.id] = {on: gesture.on, layout: view.props.onLayout, down: () => view.props.style[1]().transform[0].translateY};
  }
  // Every row is measured in the one task.
  for (const id of ids) rows[id].layout({nativeEvent: {layout: {height: 68}}});
  taskOver();
  return {
    saved,
    at: () => Object.fromEntries(ids.map((id) => [id, rows[id].down()])),
    hold: (id) => screen(() => rows[id].on.onStart()),
    move: (id, translationY) => screen(() => rows[id].on.onUpdate({translationY})),
    drop: (id) => screen(() => rows[id].on.onFinalize()),
  };
}

test('A held row follows the finger, the others make room, and it stays where it is let go', () => {
  const l = list(['a', 'b', 'c']);
  l.hold('a');
  l.move('a', 80);
  assert.deepEqual(l.at(), {a: 80, b: -68, c: 0});
  l.drop('a');
  assert.deepEqual(l.at(), {a: 68, b: -68, c: 0});
  assert.deepEqual(l.saved, [['b', 'a', 'c']]);
  // And again, from where they are now.
  l.hold('c');
  l.move('c', -200);
  l.drop('c');
  assert.deepEqual(l.at(), {a: 136, b: 0, c: -136});
  assert.deepEqual(l.saved[1], ['c', 'b', 'a']);
});

test('Two rows change places, from either', () => {
  for (const [id, by] of [['a', 60], ['b', -60]]) {
    const l = list(['a', 'b']);
    l.hold(id);
    l.move(id, by);
    l.drop(id);
    assert.deepEqual(l.saved, [['b', 'a']]);
    assert.deepEqual(l.at(), {a: 68, b: -68});
  }
});

test('A row held and let go where it was changes nothing', () => {
  const l = list(['a', 'b']);
  l.hold('a');
  l.drop('a');
  assert.deepEqual(l.saved, []);
});
