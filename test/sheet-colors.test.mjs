import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync, statSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';

const src = fileURLToPath(new URL('../src', import.meta.url));
const files = (dir) => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : f.endsWith('.tsx') ? [join(dir, f)] : []));
const SURFACE = /\bc\.(bg|card|cardAlt|buttonSecondary|elevated|border)\b/;

// In the dark a sheet's ground is the pages' card colour, so a card in the page's own colours is
// not to be seen on it. A page's `styles` are made outside the sheet: there it needs `sheetStyles`.
test('nothing in a popup sheet is drawn in the page\'s surface colours', () => {
  const wrong = [];
  for (const file of files(src)) {
    const text = readFileSync(file, 'utf8');
    if (!/<(Form)?Sheet\b/.test(text)) continue;
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const surfaces = new Set();
    const find = (n) => {
      if (ts.isPropertyAssignment(n) && ts.isObjectLiteralExpression(n.initializer) && SURFACE.test(n.initializer.getText())) surfaces.add(n.name.getText());
      ts.forEachChild(n, find);
    };
    find(sf);
    const inside = (n) => {
      if (ts.isPropertyAccessExpression(n)) {
        const of = n.expression.getText();
        if ((of === 'styles' && surfaces.has(n.name.text)) || (/^(c|colors)$/.test(of) && SURFACE.test(`c.${n.name.text}`) && !/useSheetColors\(\)/.test(text)))
          wrong.push(`${file.slice(src.length + 1)}: ${n.getText()}`);
      }
      ts.forEachChild(n, inside);
    };
    const walk = (n) => {
      if (ts.isJsxElement(n) && /^(Form)?Sheet$/.test(n.openingElement.tagName.getText())) inside(n);
      else ts.forEachChild(n, walk);
    };
    walk(sf);
  }
  assert.deepEqual(wrong, []);
});
