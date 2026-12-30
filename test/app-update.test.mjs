import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/core/app-update.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
}).outputText;

async function ask(os) {
  const asked = [];
  const modules = {
    'react-native': {Alert: {}, Linking: {}, Platform: {OS: os}},
    '@/core/chain': {
      API_BASE: 'https://server',
      apiFetch: async (url) => {
        asked.push(url);
        return {ok: true, json: async () => ({latest: '9.0.0', minimum: '0.0.1', url: 'itms-beta://'})};
      },
    },
    '@/core/app-version': {APP_VERSION: 'v1.0.0'},
  };
  const exports = {};
  runInNewContext(compiled, {exports, require: (id) => modules[id]});
  return {info: await exports.fetchUpdateInfo(), asked};
}

test('Android is sent to our download page, never to TestFlight', async () => {
  const {info, asked} = await ask('android');
  assert.equal(info.url, 'https://bitty.io/download');
  assert.deepEqual(asked, ['https://server/api/app/version?platform=android']);
});

test('iPhone keeps the link the server gives', async () => {
  const {info, asked} = await ask('ios');
  assert.equal(info.url, 'itms-beta://');
  assert.deepEqual(asked, ['https://server/api/app/version?platform=ios']);
});
