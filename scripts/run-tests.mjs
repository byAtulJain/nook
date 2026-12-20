import assert from 'node:assert';
import { build } from 'esbuild';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspect } from 'node:util';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const testsDir = resolve(rootDir, 'tests');
const require = createRequire(import.meta.url);

// ---------------------------------------------------------------------------
// Deterministic Fake Timers + Mock Functions (`vi`)
// ---------------------------------------------------------------------------

const realTimers = {
  setTimeout: globalThis.setTimeout.bind(globalThis),
  clearTimeout: globalThis.clearTimeout.bind(globalThis),
  setInterval: globalThis.setInterval.bind(globalThis),
  clearInterval: globalThis.clearInterval.bind(globalThis),
  dateNow: Date.now,
};

let fakeTimersActive = false;
let fakeNow = 0;
let nextTimerId = 1;
const fakeTimerMap = new Map();

function createFakeHandle(id) {
  return {
    id,
    ref() {
      return this;
    },
    unref() {
      return this;
    },
    hasRef() {
      return false;
    },
    refresh() {
      return this;
    },
    [Symbol.toPrimitive]() {
      return id;
    },
  };
}

function unwrapTimerId(handle) {
  if (typeof handle === 'number') return handle;
  if (handle && typeof handle === 'object' && typeof handle.id === 'number') {
    return handle.id;
  }
  return -1;
}

function useFakeTimers() {
  if (fakeTimersActive) {
    fakeTimerMap.clear();
    return;
  }
  fakeTimersActive = true;
  fakeNow = realTimers.dateNow();
  nextTimerId = 1;
  fakeTimerMap.clear();

  globalThis.setTimeout = (cb, delay = 0, ...args) => {
    const id = nextTimerId++;
    const ms = Math.max(0, Number(delay) || 0);
    fakeTimerMap.set(id, {
      id,
      cb,
      args,
      due: fakeNow + ms,
      interval: null,
      order: id,
    });
    return createFakeHandle(id);
  };

  globalThis.clearTimeout = (handle) => {
    fakeTimerMap.delete(unwrapTimerId(handle));
  };

  globalThis.setInterval = (cb, delay = 0, ...args) => {
    const id = nextTimerId++;
    const ms = Math.max(1, Number(delay) || 0);
    fakeTimerMap.set(id, {
      id,
      cb,
      args,
      due: fakeNow + ms,
      interval: ms,
      order: id,
    });
    return createFakeHandle(id);
  };

  globalThis.clearInterval = (handle) => {
    fakeTimerMap.delete(unwrapTimerId(handle));
  };

  Date.now = () => fakeNow;
}

function advanceTimersByTime(ms) {
  if (!fakeTimersActive) {
    throw new Error('vi.advanceTimersByTime() called without vi.useFakeTimers()');
  }
  const delta = Math.max(0, Number(ms) || 0);
  const targetTime = fakeNow + delta;

  while (true) {
    let next = null;
    for (const entry of fakeTimerMap.values()) {
      if (entry.due <= targetTime) {
        if (
          next === null ||
          entry.due < next.due ||
          (entry.due === next.due && entry.order < next.order)
        ) {
          next = entry;
        }
      }
    }
    if (!next) break;

    fakeNow = next.due;
    if (next.interval !== null) {
      next.due = fakeNow + next.interval;
    } else {
      fakeTimerMap.delete(next.id);
    }

    if (typeof next.cb === 'function') {
      next.cb(...next.args);
    }
  }

  fakeNow = targetTime;
}

function useRealTimers() {
  fakeTimerMap.clear();
  if (!fakeTimersActive) return;
  fakeTimersActive = false;
  globalThis.setTimeout = realTimers.setTimeout;
  globalThis.clearTimeout = realTimers.clearTimeout;
  globalThis.setInterval = realTimers.setInterval;
  globalThis.clearInterval = realTimers.clearInterval;
  Date.now = realTimers.dateNow;
}

function createMockFn(initialImpl) {
  let impl = typeof initialImpl === 'function' ? initialImpl : undefined;

  const mockFn = function (...args) {
    mockFn.mock.calls.push(args);
    if (impl) {
      try {
        const value = impl.apply(this, args);
        mockFn.mock.results.push({ type: 'return', value });
        return value;
      } catch (err) {
        mockFn.mock.results.push({ type: 'throw', value: err });
        throw err;
      }
    }
    mockFn.mock.results.push({ type: 'return', value: undefined });
    return undefined;
  };

  mockFn.__isMockFn = true;
  mockFn.mock = {
    calls: [],
    results: [],
  };
  mockFn.mockImplementation = (fn) => {
    impl = fn;
    return mockFn;
  };
  mockFn.mockReturnValue = (val) => {
    impl = () => val;
    return mockFn;
  };
  mockFn.mockClear = () => {
    mockFn.mock.calls.length = 0;
    mockFn.mock.results.length = 0;
    return mockFn;
  };
  mockFn.mockReset = () => {
    mockFn.mockClear();
    impl = undefined;
    return mockFn;
  };

  return mockFn;
}

const vi = {
  fn: createMockFn,
  useFakeTimers,
  advanceTimersByTime,
  useRealTimers,
};

// ---------------------------------------------------------------------------
// Assertion Matchers (`expect`)
// ---------------------------------------------------------------------------

function fmt(val) {
  return inspect(val, { depth: 6, breakLength: 100 });
}

function isDeepEqual(a, b) {
  try {
    assert.deepStrictEqual(a, b);
    return true;
  } catch {
    return false;
  }
}

function buildMatchers(actual, negated) {
  const check = (pass, message) => {
    const ok = negated ? !pass : pass;
    if (!ok) {
      throw new Error(message);
    }
  };

  const ensureMock = (matcherName) => {
    if (!actual || !actual.__isMockFn) {
      throw new Error(`expect(value).${matcherName}() requires a vi.fn() mock function`);
    }
  };

  return {
    toBe(expected) {
      check(
        Object.is(actual, expected),
        `Expected ${fmt(actual)} ${negated ? 'not ' : ''}to be ${fmt(expected)}`,
      );
    },
    toEqual(expected) {
      check(
        isDeepEqual(actual, expected),
        `Expected ${fmt(actual)} ${negated ? 'not ' : ''}to equal ${fmt(expected)}`,
      );
    },
    toStrictEqual(expected) {
      check(
        isDeepEqual(actual, expected),
        `Expected ${fmt(actual)} ${negated ? 'not ' : ''}to strictly equal ${fmt(expected)}`,
      );
    },
    toHaveLength(expected) {
      const len = actual != null && typeof actual.length === 'number' ? actual.length : undefined;
      check(
        len === expected,
        `Expected length ${fmt(len)} ${negated ? 'not ' : ''}to be ${fmt(expected)}`,
      );
    },
    toContain(expected) {
      let contains = false;
      if (typeof actual === 'string') {
        contains = actual.includes(String(expected));
      } else if (Array.isArray(actual)) {
        contains = actual.includes(expected);
      } else if (actual instanceof Set) {
        contains = actual.has(expected);
      }
      check(
        contains,
        `Expected ${fmt(actual)} ${negated ? 'not ' : ''}to contain ${fmt(expected)}`,
      );
    },
    toMatch(pattern) {
      const str = String(actual);
      const matched = pattern instanceof RegExp ? pattern.test(str) : str.includes(String(pattern));
      check(
        matched,
        `Expected ${fmt(actual)} ${negated ? 'not ' : ''}to match ${fmt(pattern)}`,
      );
    },
    toBeGreaterThan(expected) {
      check(
        actual > expected,
        `Expected ${fmt(actual)} ${negated ? 'not ' : ''}to be > ${fmt(expected)}`,
      );
    },
    toBeGreaterThanOrEqual(expected) {
      check(
        actual >= expected,
        `Expected ${fmt(actual)} ${negated ? 'not ' : ''}to be >= ${fmt(expected)}`,
      );
    },
    toBeLessThan(expected) {
      check(
        actual < expected,
        `Expected ${fmt(actual)} ${negated ? 'not ' : ''}to be < ${fmt(expected)}`,
      );
    },
    toBeLessThanOrEqual(expected) {
      check(
        actual <= expected,
        `Expected ${fmt(actual)} ${negated ? 'not ' : ''}to be <= ${fmt(expected)}`,
      );
    },
    toBeTruthy() {
      check(Boolean(actual), `Expected ${fmt(actual)} ${negated ? 'not ' : ''}to be truthy`);
    },
    toBeFalsy() {
      check(!actual, `Expected ${fmt(actual)} ${negated ? 'not ' : ''}to be falsy`);
    },
    toBeNull() {
      check(actual === null, `Expected ${fmt(actual)} ${negated ? 'not ' : ''}to be null`);
    },
    toBeUndefined() {
      check(actual === undefined, `Expected ${fmt(actual)} ${negated ? 'not ' : ''}to be undefined`);
    },
    toBeDefined() {
      check(actual !== undefined, `Expected ${fmt(actual)} ${negated ? 'not ' : ''}to be defined`);
    },
    toThrow(expected) {
      if (typeof actual !== 'function') {
        throw new Error('expect(fn).toThrow() requires a function');
      }
      let threw = false;
      let err;
      try {
        actual();
      } catch (e) {
        threw = true;
        err = e;
      }
      let matches = threw;
      if (threw && expected !== undefined) {
        const msg = err instanceof Error ? err.message : String(err);
        if (expected instanceof RegExp) {
          matches = expected.test(msg);
        } else if (typeof expected === 'string') {
          matches = msg.includes(expected);
        } else if (typeof expected === 'function') {
          matches = err instanceof expected;
        }
      }
      check(
        matches,
        `Expected function ${negated ? 'not ' : ''}to throw${expected !== undefined ? ` ${fmt(expected)}` : ''}`,
      );
    },
    toHaveBeenCalled() {
      ensureMock('toHaveBeenCalled');
      check(
        actual.mock.calls.length > 0,
        `Expected mock ${negated ? 'not ' : ''}to have been called (called ${actual.mock.calls.length} times)`,
      );
    },
    toHaveBeenCalledTimes(expected) {
      ensureMock('toHaveBeenCalledTimes');
      check(
        actual.mock.calls.length === expected,
        `Expected mock to have been called ${expected} time(s), got ${actual.mock.calls.length}`,
      );
    },
    toHaveBeenCalledWith(...expectedArgs) {
      ensureMock('toHaveBeenCalledWith');
      const matched = actual.mock.calls.some((callArgs) => isDeepEqual(callArgs, expectedArgs));
      check(
        matched,
        `Expected mock ${negated ? 'not ' : ''}to have been called with ${fmt(expectedArgs)}; actual calls: ${fmt(actual.mock.calls)}`,
      );
    },
  };
}

function expect(actual) {
  const api = buildMatchers(actual, false);
  api.not = buildMatchers(actual, true);
  return api;
}

// ---------------------------------------------------------------------------
// Suite / Test Collector & Runner
// ---------------------------------------------------------------------------

function createSuiteNode(name, parent = null) {
  return {
    name,
    parent,
    suites: [],
    tests: [],
    beforeAll: [],
    afterAll: [],
    beforeEach: [],
    afterEach: [],
  };
}

let rootSuite = createSuiteNode('');
let currentSuite = rootSuite;

function describe(name, fn) {
  const suite = createSuiteNode(name, currentSuite);
  currentSuite.suites.push(suite);
  const prev = currentSuite;
  currentSuite = suite;
  try {
    fn();
  } finally {
    currentSuite = prev;
  }
}

function it(name, fn) {
  currentSuite.tests.push({ name, fn });
}

function beforeAll(fn) {
  currentSuite.beforeAll.push(fn);
}

function afterAll(fn) {
  currentSuite.afterAll.push(fn);
}

function beforeEach(fn) {
  currentSuite.beforeEach.push(fn);
}

function afterEach(fn) {
  currentSuite.afterEach.push(fn);
}

globalThis.__NOOK_VITEST_SHIM__ = {
  describe,
  it,
  test: it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
  vi,
};

async function runSuite(suite, ancestry = []) {
  const results = [];
  const nextAncestry = suite.name ? [...ancestry, suite] : ancestry;

  for (const hook of suite.beforeAll) {
    await hook();
  }

  for (const testCase of suite.tests) {
    const label = [...nextAncestry.map((s) => s.name), testCase.name].join(' > ');
    const startMs = realTimers.dateNow();
    let error = null;

    const beforeHooks = nextAncestry.flatMap((s) => s.beforeEach);
    const afterHooks = [...nextAncestry].reverse().flatMap((s) => s.afterEach);

    try {
      for (const hook of beforeHooks) {
        await hook();
      }
      await testCase.fn();
    } catch (err) {
      error = err;
    } finally {
      for (const hook of afterHooks) {
        try {
          await hook();
        } catch (hookErr) {
          if (!error) error = hookErr;
        }
      }
      useRealTimers();
    }

    const durationMs = realTimers.dateNow() - startMs;
    results.push({ label, error, durationMs });
  }

  for (const child of suite.suites) {
    results.push(...(await runSuite(child, nextAncestry)));
  }

  for (const hook of suite.afterAll) {
    await hook();
  }

  return results;
}

const vitestShimPlugin = {
  name: 'nook-vitest-shim',
  setup(buildApi) {
    buildApi.onResolve({ filter: /^vitest$/ }, () => ({
      path: 'vitest',
      namespace: 'nook-vitest-shim',
    }));
    buildApi.onLoad({ filter: /.*/, namespace: 'nook-vitest-shim' }, () => ({
      contents: 'module.exports = globalThis.__NOOK_VITEST_SHIM__;',
      loader: 'js',
    }));
  },
};

async function main() {
  const testFiles = readdirSync(testsDir)
    .filter((f) => /\.test\.(ts|tsx|js|mjs)$/.test(f))
    .sort();

  if (testFiles.length === 0) {
    console.error('[test] No test files found in tests/');
    process.exit(1);
  }

  const bundleDir = join(tmpdir(), `nook-tests-${process.pid}-${Date.now()}`);
  mkdirSync(bundleDir, { recursive: true });

  const overallStart = realTimers.dateNow();
  let totalPassed = 0;
  let totalFailed = 0;
  const failures = [];

  try {
    for (const file of testFiles) {
      const entryPath = resolve(testsDir, file);
      const outFile = join(bundleDir, `${file}.cjs`);

      await build({
        entryPoints: [entryPath],
        outfile: outFile,
        bundle: true,
        platform: 'node',
        format: 'cjs',
        target: 'node20',
        external: ['electron'],
        alias: {
          '@shared': resolve(rootDir, 'src/shared'),
        },
        plugins: [vitestShimPlugin],
        logLevel: 'silent',
      });

      rootSuite = createSuiteNode('');
      currentSuite = rootSuite;

      delete require.cache[outFile];
      require(outFile);

      console.log(`\n tests/${file}`);
      const fileResults = await runSuite(rootSuite);
      for (const r of fileResults) {
        if (!r.error) {
          totalPassed++;
          console.log(`   PASS  ${r.label} (${r.durationMs}ms)`);
        } else {
          totalFailed++;
          failures.push({ file, ...r });
          console.log(`   FAIL  ${r.label} (${r.durationMs}ms)`);
        }
      }
    }
  } finally {
    useRealTimers();
    rmSync(bundleDir, { recursive: true, force: true });
  }

  const totalMs = realTimers.dateNow() - overallStart;
  const totalCount = totalPassed + totalFailed;

  if (failures.length > 0) {
    console.error('\nFailures:');
    for (const f of failures) {
      console.error(`\n[FAIL] tests/${f.file} :: ${f.label}`);
      console.error(f.error instanceof Error ? f.error.stack || f.error.message : String(f.error));
    }
  }

  console.log(
    `\nTest Files  ${testFiles.length} total\n` +
      `Tests       ${totalPassed} passed, ${totalFailed} failed (${totalCount} total)\n` +
      `Duration    ${totalMs}ms`,
  );

  if (totalFailed > 0 || totalCount === 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('[test] Runner crashed:', err);
  process.exit(1);
});
