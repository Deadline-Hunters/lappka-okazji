import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const SUPABASE_MOCK_KEY = Symbol.for("kan83.dealImageService.supabase");
const CRYPTO_MOCK_KEY = Symbol.for("kan83.dealImageService.crypto");

globalThis[CRYPTO_MOCK_KEY] = (byteCount) =>
  Uint8Array.from({ length: byteCount }, (_, index) => index % 256);

globalThis[SUPABASE_MOCK_KEY] = {
  storage: {
    from: () => {
      throw new Error("Unexpected supabase.storage.from() call");
    },
  },
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "expo-crypto") {
      return { url: "mock:deal-image-expo-crypto", shortCircuit: true };
    }
    if (specifier === "@/lib/supabase") {
      return { url: "mock:deal-image-supabase", shortCircuit: true };
    }
    if (specifier === "@/messages") {
      return {
        url: new URL("../../../messages/index.ts", import.meta.url).href,
        shortCircuit: true,
      };
    }
    if (
      specifier.startsWith("./") &&
      !specifier.endsWith(".ts") &&
      context.parentURL?.endsWith("/messages/index.ts")
    ) {
      return nextResolve(`${specifier}.ts`, context);
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === "mock:deal-image-expo-crypto") {
      return {
        format: "module",
        shortCircuit: true,
        source: `const key = Symbol.for("kan83.dealImageService.crypto");
export const getRandomBytes = (count) => globalThis[key](count);`,
      };
    }
    if (url === "mock:deal-image-supabase") {
      return {
        format: "module",
        shortCircuit: true,
        source: `const key = Symbol.for("kan83.dealImageService.supabase");
export const supabase = {
  storage: {
    from: (...args) => globalThis[key].storage.from(...args),
  },
};`,
      };
    }
    return nextLoad(url, context);
  },
});

const { deleteDealImage, resolveDealImageUrl, uploadDealImage } =
  await import("./dealImageService.ts");
const { dealsMessages } = await import("../../../messages/index.ts");

function setMockStorage(handler) {
  globalThis[SUPABASE_MOCK_KEY] = {
    storage: {
      from: handler,
    },
  };
}

test("resolveDealImageUrl handles empty values, external URLs, and storage paths", () => {
  let storageCalls = 0;
  setMockStorage((bucket) => {
    storageCalls += 1;
    assert.equal(bucket, "deal-images");
    return {
      getPublicUrl: (path) => ({
        data: { publicUrl: `https://cdn.local/storage/${path}` },
      }),
    };
  });

  assert.equal(resolveDealImageUrl(null), undefined);
  assert.equal(resolveDealImageUrl(undefined), undefined);
  assert.equal(resolveDealImageUrl(""), undefined);
  assert.equal(
    resolveDealImageUrl("http://example.com/photo.jpg"),
    "http://example.com/photo.jpg",
  );
  assert.equal(
    resolveDealImageUrl("https://example.com/photo.png"),
    "https://example.com/photo.png",
  );
  assert.equal(
    resolveDealImageUrl("HTTPS://EXAMPLE.COM/UPPER.WEBP"),
    "HTTPS://EXAMPLE.COM/UPPER.WEBP",
  );
  assert.equal(storageCalls, 0);

  assert.equal(
    resolveDealImageUrl("user-1/1234_abcd.jpg"),
    "https://cdn.local/storage/user-1/1234_abcd.jpg",
  );
  assert.equal(storageCalls, 1);
});

test("uploadDealImage resolves MIME types and URI extension fallbacks with random hex suffix", async (t) => {
  const fixedNow = 1765584000123;
  t.mock.timers.enable({ apis: ["Date"], now: fixedNow });
  globalThis[CRYPTO_MOCK_KEY] = (byteCount) =>
    Uint8Array.from({ length: byteCount }, (_, index) => (index + 1) * 7);

  const cases = [
    {
      label: "explicit image/png MIME",
      uri: "file:///camera/photo.tmp",
      blobType: "image/png",
      expectedExt: "png",
      expectedContentType: "image/png",
    },
    {
      label: "uppercase IMAGE/WEBP MIME",
      uri: "file:///camera/photo.tmp",
      blobType: "IMAGE/WEBP",
      expectedExt: "webp",
      expectedContentType: "image/webp",
    },
    {
      label: "image/jpeg MIME",
      uri: "file:///camera/photo.tmp",
      blobType: "image/jpeg",
      expectedExt: "jpg",
      expectedContentType: "image/jpeg",
    },
    {
      label: "image/jpg MIME",
      uri: "file:///camera/photo.tmp",
      blobType: "image/jpg",
      expectedExt: "jpg",
      expectedContentType: "image/jpeg",
    },
    {
      label: "URI .PNG fallback with query string",
      uri: "file:///gallery/photo.PNG?v=1",
      blobType: "",
      expectedExt: "png",
      expectedContentType: "image/png",
    },
    {
      label: "URI .webp fallback with query string",
      uri: "https://host.local/pic.webp?sig=abc",
      blobType: "application/octet-stream",
      expectedExt: "webp",
      expectedContentType: "image/webp",
    },
    {
      label: "unknown extension defaults to jpg",
      uri: "content://media/external/images/42",
      blobType: "",
      expectedExt: "jpg",
      expectedContentType: "image/jpeg",
    },
  ];

  for (const spec of cases) {
    let uploadedBucket = null;
    let uploadedPath = null;
    let uploadedBlob = null;
    let uploadedOptions = null;

    const fakeBlob = new Blob(["image-bytes"], { type: spec.blobType });
    t.mock.method(globalThis, "fetch", async (uri) => {
      assert.equal(uri, spec.uri);
      return {
        blob: async () => fakeBlob,
      };
    });

    setMockStorage((bucket) => {
      uploadedBucket = bucket;
      return {
        upload: async (path, blob, options) => {
          uploadedPath = path;
          uploadedBlob = blob;
          uploadedOptions = options;
          return { error: null };
        },
        getPublicUrl: (path) => ({
          data: { publicUrl: `https://cdn.local/${path}` },
        }),
      };
    });

    const result = await uploadDealImage(spec.uri, "user-abc");
    assert.equal(uploadedBucket, "deal-images", spec.label);
    assert.equal(uploadedBlob, fakeBlob, spec.label);
    assert.deepEqual(
      uploadedOptions,
      { contentType: spec.expectedContentType, upsert: false },
      spec.label,
    );
    assert.match(
      uploadedPath,
      new RegExp(`^user-abc/${fixedNow}_[0-9a-f]{32}\\.${spec.expectedExt}$`),
      spec.label,
    );
    assert.deepEqual(
      result,
      {
        path: uploadedPath,
        publicUrl: `https://cdn.local/${uploadedPath}`,
      },
      spec.label,
    );
  }
});

test("uploadDealImage enforces the exact 5 MB size limit before calling storage.upload", async (t) => {
  const maxBytes = 5 * 1024 * 1024;
  let uploadCalls = 0;

  setMockStorage(() => ({
    upload: async () => {
      uploadCalls += 1;
      return { error: null };
    },
    getPublicUrl: (path) => ({
      data: { publicUrl: `https://cdn.local/${path}` },
    }),
  }));

  t.mock.method(globalThis, "fetch", async () => ({
    blob: async () => ({ size: maxBytes, type: "image/jpeg" }),
  }));

  const exactResult = await uploadDealImage("file:///exact.jpg", "user-1");
  assert.ok(exactResult.path.endsWith(".jpg"));
  assert.equal(uploadCalls, 1);

  t.mock.method(globalThis, "fetch", async () => ({
    blob: async () => ({ size: maxBytes + 1, type: "image/jpeg" }),
  }));

  await assert.rejects(
    uploadDealImage("file:///too-big.jpg", "user-1"),
    (err) => err.message === dealsMessages.errors.imageTooLarge,
  );
  assert.equal(uploadCalls, 1);
});

test("uploadDealImage maps fetch, blob, and storage upload failures to Polish errors and logs context", async (t) => {
  const logged = [];
  t.mock.method(console, "error", (...args) => {
    logged.push(args);
  });

  t.mock.method(globalThis, "fetch", async () => {
    throw new Error("ENOENT secret local path");
  });
  await assert.rejects(
    uploadDealImage("file:///missing.jpg", "user-1"),
    (err) =>
      err.message === dealsMessages.errors.imageReadFailed &&
      !err.message.includes("ENOENT"),
  );

  t.mock.method(globalThis, "fetch", async () => ({
    blob: async () => {
      throw new Error("corrupt stream");
    },
  }));
  await assert.rejects(
    uploadDealImage("file:///corrupt.jpg", "user-1"),
    (err) =>
      err.message === dealsMessages.errors.imageReadFailed &&
      !err.message.includes("corrupt stream"),
  );

  t.mock.method(globalThis, "fetch", async () => ({
    blob: async () => ({ size: 1024, type: "image/png" }),
  }));
  setMockStorage(() => ({
    upload: async () => ({ error: { message: "bucket quota exceeded" } }),
    getPublicUrl: () => ({ data: { publicUrl: "" } }),
  }));
  await assert.rejects(
    uploadDealImage("file:///ok.png", "user-1"),
    (err) =>
      err.message === dealsMessages.errors.imageUploadFailed &&
      !err.message.includes("quota"),
  );

  assert.equal(logged.length, 3);
});

test("deleteDealImage calls storage.remove and logs without throwing on error or exception", async (t) => {
  const logged = [];
  t.mock.method(console, "error", (...args) => {
    logged.push(args);
  });

  const removedBatches = [];
  setMockStorage((bucket) => {
    assert.equal(bucket, "deal-images");
    return {
      remove: async (paths) => {
        removedBatches.push(paths);
        return { error: null };
      },
    };
  });

  await deleteDealImage("user-1/photo.jpg");
  assert.deepEqual(removedBatches, [["user-1/photo.jpg"]]);
  assert.equal(logged.length, 0);

  setMockStorage(() => ({
    remove: async () => ({ error: { message: "rls denied" } }),
  }));
  await assert.doesNotReject(() => deleteDealImage("user-1/fail-result.jpg"));
  assert.equal(logged.length, 1);

  setMockStorage(() => ({
    remove: async () => {
      throw new Error("network dropped");
    },
  }));
  await assert.doesNotReject(() => deleteDealImage("user-1/fail-throw.jpg"));
  assert.equal(logged.length, 2);
});
