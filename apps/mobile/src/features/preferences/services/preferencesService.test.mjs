import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const MOCK_KEY = Symbol.for("kan82.preferencesService.asyncStorage");

globalThis[MOCK_KEY] = {
  getItem: async () => null,
  setItem: async () => undefined,
};

const dealsTypesUrl = new URL("../../deals/types.ts", import.meta.url).href;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@react-native-async-storage/async-storage") {
      return { url: "mock:async-storage", shortCircuit: true };
    }
    if (
      specifier === "../types" &&
      context.parentURL?.endsWith("/preferencesService.ts")
    ) {
      return nextResolve("../types.ts", context);
    }
    if (
      specifier === "@/features/deals/types" &&
      context.parentURL?.endsWith("/preferences/types.ts")
    ) {
      return { url: dealsTypesUrl, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === "mock:async-storage") {
      return {
        format: "module",
        shortCircuit: true,
        source: `const key = Symbol.for("kan82.preferencesService.asyncStorage");
export default {
  getItem: (...args) => globalThis[key].getItem(...args),
  setItem: (...args) => globalThis[key].setItem(...args),
};`,
      };
    }
    return nextLoad(url, context);
  },
});

const { LocalPreferencesService } = await import("./preferencesService.ts");

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test("serializes concurrent saves in FIFO order so an earlier slow write cannot overwrite a newer one", async () => {
  const data = new Map();
  const writes = [];
  globalThis[MOCK_KEY] = {
    getItem: async (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      const deferred = createDeferred();
      writes.push({ key, value, deferred });
      return deferred.promise.then(() => {
        data.set(key, value);
      });
    },
  };

  const service = new LocalPreferencesService();

  const p1 = service.savePreferences({ favoriteCategories: ["kawa"] });
  const p2 = service.savePreferences({
    favoriteCategories: ["kawa", "moda"],
  });
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(writes.length, 1);
  assert.equal(
    writes[0].value,
    JSON.stringify({ favoriteCategories: ["kawa"] }),
  );

  writes[0].deferred.resolve();
  await p1;
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(writes.length, 2);
  writes[1].deferred.resolve();
  await p2;

  assert.deepEqual(await service.getPreferences(), {
    favoriteCategories: ["kawa", "moda"],
    notificationsEnabled: true,
  });
});

test("snapshots payload eagerly so synchronous mutations after savePreferences do not leak", async () => {
  const data = new Map();
  globalThis[MOCK_KEY] = {
    getItem: async (key) => data.get(key) ?? null,
    setItem: async (key, value) => {
      data.set(key, value);
    },
  };

  const service = new LocalPreferencesService();
  const prefs = { favoriteCategories: ["kawa"] };

  const writePromise = service.savePreferences(prefs);
  prefs.favoriteCategories.push("elektronika");
  await writePromise;

  assert.deepEqual(await service.getPreferences(), {
    favoriteCategories: ["kawa"],
    notificationsEnabled: true,
  });
});

test("a failed write rejects its caller without blocking subsequent queued writes", async () => {
  const data = new Map();
  let call = 0;
  globalThis[MOCK_KEY] = {
    getItem: async (key) => data.get(key) ?? null,
    setItem: async (key, value) => {
      call += 1;
      if (call === 1) {
        throw new Error("disk full");
      }
      data.set(key, value);
    },
  };

  const service = new LocalPreferencesService();

  const first = service.savePreferences({ favoriteCategories: ["kawa"] });
  const second = service.savePreferences({ favoriteCategories: ["moda"] });

  await assert.rejects(first, /disk full/);
  await second;

  assert.deepEqual(await service.getPreferences(), {
    favoriteCategories: ["moda"],
    notificationsEnabled: true,
  });
});

test("waitForPendingWrites drains writes queued while already waiting and tolerates failed writes", async () => {
  const data = new Map();
  const writes = [];
  globalThis[MOCK_KEY] = {
    getItem: async (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      const deferred = createDeferred();
      writes.push({ value, deferred });
      return deferred.promise.then(() => {
        data.set(key, value);
      });
    },
  };

  const service = new LocalPreferencesService();

  const first = service.savePreferences({ favoriteCategories: ["kawa"] });
  let waitResolved = false;
  const waiting = service.waitForPendingWrites().then(() => {
    waitResolved = true;
  });

  const second = service.savePreferences({ favoriteCategories: ["rozrywka"] });
  await new Promise((r) => setTimeout(r, 0));

  writes[0].deferred.reject(new Error("transient io error"));
  await assert.rejects(first, /transient io error/);
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(waitResolved, false);
  assert.equal(writes.length, 2);

  writes[1].deferred.resolve();
  await Promise.all([second, waiting]);

  assert.equal(waitResolved, true);
  assert.deepEqual(await service.getPreferences(), {
    favoriteCategories: ["rozrywka"],
    notificationsEnabled: true,
  });
});

test("getPreferences recovers cleanly from null, malformed, empty, and partial JSON", async () => {
  const cases = [
    null,
    "{not-valid-json",
    "{}",
    "null",
    '{"unknownLegacyField": 123}',
  ];

  for (const raw of cases) {
    globalThis[MOCK_KEY] = {
      getItem: async () => raw,
      setItem: async () => undefined,
    };
    const service = new LocalPreferencesService();
    const loaded = await service.getPreferences();
    assert.deepEqual(loaded.favoriteCategories, []);
  }
});
