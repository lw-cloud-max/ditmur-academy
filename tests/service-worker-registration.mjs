import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function setup({ readyState = 'complete', supported = true, fail = false } = {}) {
  const source = fs.readFileSync('src/components/ServiceWorkerRegistration.tsx', 'utf8');
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
  }).outputText;
  const mod = { exports: {} };
  const calls = [];
  const errors = [];
  const listeners = new Map();
  const removed = [];
  let cleanup;
  const navigator = supported ? { serviceWorker: { register: path => {
    calls.push(path);
    return fail ? Promise.reject(new Error('registration failed')) : Promise.resolve({});
  } } } : {};
  const context = {
    module: mod, exports: mod.exports, navigator, document: { readyState },
    window: {
      addEventListener: (type, listener, options) => listeners.set(type, { listener, options }),
      removeEventListener: (type, listener) => removed.push({ type, listener })
    },
    console: { error: (...args) => errors.push(args) },
    require: name => {
      if (name === 'react') return { useEffect: effect => { cleanup = effect(); } };
      throw Error(`Unexpected dependency: ${name}`);
    }
  };
  vm.runInNewContext(js, context);
  assert.equal(mod.exports.default(), null);
  return { calls, errors, listeners, removed, cleanup };
}

test('root layout renders registration component in both session states without inline scripts', () => {
  const layout = fs.readFileSync('src/app/layout.tsx', 'utf8');
  assert.match(layout, /import ServiceWorkerRegistration from ["']@\/components\/ServiceWorkerRegistration["']/);
  assert.equal((layout.match(/<ServiceWorkerRegistration\s*\/>/g) || []).length, 2);
  assert.doesNotMatch(layout, /<script\b|dangerouslySetInnerHTML/);
});

test('registers immediately if the page has already loaded', () => {
  const { calls, listeners, removed, cleanup } = setup();
  assert.deepEqual(calls, ['/sw.js']);
  assert.equal(listeners.size, 0);
  cleanup();
  assert.equal(removed[0].type, 'load');
});

test('waits for load if necessary and cleans up the listener', () => {
  const { calls, listeners, removed, cleanup } = setup({ readyState: 'loading' });
  assert.deepEqual(calls, []);
  const load = listeners.get('load');
  assert.equal(load.options.once, true);
  load.listener();
  assert.deepEqual(calls, ['/sw.js']);
  cleanup();
  assert.equal(removed[0].listener, load.listener);
});

test('does nothing when service workers are unsupported', () => {
  const { calls, listeners, cleanup } = setup({ supported: false });
  assert.deepEqual(calls, []);
  assert.equal(listeners.size, 0);
  assert.equal(cleanup, undefined);
});

test('reports registration failures without an unhandled rejection', async () => {
  const { errors } = setup({ fail: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(errors.length, 1);
  assert.equal(errors[0][0], 'Service worker registration failed');
});
