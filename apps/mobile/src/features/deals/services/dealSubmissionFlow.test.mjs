import assert from "node:assert/strict";
import test from "node:test";

import { executeDealSubmission } from "./dealSubmissionFlow.ts";

function makeDeps(overrides = {}) {
  const calls = [];
  return {
    calls,
    deps: {
      imageUri: "file:///photo.jpg",
      prepareSubmission: () => {
        calls.push("prepare");
        return { title: "Kawa" };
      },
      uploadImage: async (uri) => {
        calls.push(`upload:${uri}`);
        return {
          path: "user-1/photo.jpg",
          publicUrl: "https://cdn.example/user-1/photo.jpg",
        };
      },
      insertDeal: async (_prepared, imagePath) => {
        calls.push(`insert:${imagePath ?? "none"}`);
        return { data: "deal-123", error: null };
      },
      deleteImage: async (path) => {
        calls.push(`delete:${path}`);
      },
      onPersisted: ({ dealId }) => {
        calls.push(`persisted:${dealId}`);
      },
      mapRpcError: (code, msg, details) =>
        `mapped:${code ?? "none"}:${msg ?? "none"}${details ? `:${details}` : ""}`,
      ...overrides,
    },
  };
}

test("runs beforeUpload before uploadImage and aborts without uploading or deleting on rejection", async () => {
  const { calls, deps } = makeDeps({
    beforeUpload: async () => {
      calls.push("beforeUpload:reject");
      throw new Error("duplicate found");
    },
  });

  await assert.rejects(executeDealSubmission(deps), /duplicate found/);
  assert.deepEqual(calls, ["prepare", "beforeUpload:reject"]);
});

test("forwards error.details from insertDeal to mapRpcError", async () => {
  const { calls, deps } = makeDeps({
    insertDeal: async () => {
      calls.push("insert:dup");
      return {
        data: null,
        error: {
          code: "23505",
          message: "duplicate active deal nearby",
          details: "Kawa Latte",
        },
      };
    },
  });

  await assert.rejects(
    executeDealSubmission(deps),
    /mapped:23505:duplicate active deal nearby:Kawa Latte/,
  );
  assert.deepEqual(calls, [
    "prepare",
    "upload:file:///photo.jpg",
    "insert:dup",
    "delete:user-1/photo.jpg",
  ]);
});

test("deletes uploaded image when insertDeal returns an RPC error", async () => {
  const { calls, deps } = makeDeps({
    insertDeal: async () => {
      calls.push("insert:error");
      return { data: null, error: { code: "23514", message: "invalid" } };
    },
  });

  await assert.rejects(executeDealSubmission(deps), /mapped:23514:invalid/);
  assert.deepEqual(calls, [
    "prepare",
    "upload:file:///photo.jpg",
    "insert:error",
    "delete:user-1/photo.jpg",
  ]);
});

test("deletes uploaded image when insertDeal throws an unexpected error", async () => {
  const { calls, deps } = makeDeps({
    insertDeal: async () => {
      calls.push("insert:throw");
      throw new Error("network timeout");
    },
  });

  await assert.rejects(executeDealSubmission(deps), /network timeout/);
  assert.deepEqual(calls, [
    "prepare",
    "upload:file:///photo.jpg",
    "insert:throw",
    "delete:user-1/photo.jpg",
  ]);
});

test("deletes uploaded image when insertDeal returns an empty or null dealId", async () => {
  for (const emptyDealId of [null, ""]) {
    const { calls, deps } = makeDeps({
      insertDeal: async () => {
        calls.push("insert:empty");
        return { data: emptyDealId, error: null };
      },
    });

    await assert.rejects(executeDealSubmission(deps), /mapped:none:none/);
    assert.deepEqual(calls, [
      "prepare",
      "upload:file:///photo.jpg",
      "insert:empty",
      "delete:user-1/photo.jpg",
    ]);
  }
});

test("skips upload and deleteImage when prepareSubmission throws", async () => {
  const { calls, deps } = makeDeps({
    prepareSubmission: () => {
      calls.push("prepare:throw");
      throw new Error("missing category");
    },
  });

  await assert.rejects(executeDealSubmission(deps), /missing category/);
  assert.deepEqual(calls, ["prepare:throw"]);
});

test("skips insertDeal and deleteImage when uploadImage itself fails", async () => {
  const { calls, deps } = makeDeps({
    uploadImage: async () => {
      calls.push("upload:throw");
      throw new Error("upload failed");
    },
  });

  await assert.rejects(executeDealSubmission(deps), /upload failed/);
  assert.deepEqual(calls, ["prepare", "upload:throw"]);
});

test("does not delete uploaded image if onPersisted throws after DB insert succeeded", async () => {
  const { calls, deps } = makeDeps({
    onPersisted: () => {
      calls.push("persisted:throw");
      throw new Error("listener failed");
    },
  });

  await assert.rejects(executeDealSubmission(deps), /listener failed/);
  assert.deepEqual(calls, [
    "prepare",
    "upload:file:///photo.jpg",
    "insert:user-1/photo.jpg",
    "persisted:throw",
  ]);
});

test("does not call deleteImage when submission has no imageUri and insertDeal fails", async () => {
  const { calls, deps } = makeDeps({
    imageUri: null,
    insertDeal: async () => {
      calls.push("insert:error");
      return { data: null, error: { code: "54000", message: "rate limit" } };
    },
  });

  await assert.rejects(executeDealSubmission(deps), /mapped:54000:rate limit/);
  assert.deepEqual(calls, ["prepare", "insert:error"]);
});

test("succeeds with imageUri: uploads image, inserts deal, notifies listener, and never deletes image", async () => {
  const persistedPayloads = [];
  const { calls, deps } = makeDeps({
    onPersisted: (payload) => {
      calls.push(`persisted:${payload.dealId}`);
      persistedPayloads.push(payload);
    },
  });

  const result = await executeDealSubmission(deps);
  assert.deepEqual(result, {
    dealId: "deal-123",
    imageUrl: "https://cdn.example/user-1/photo.jpg",
  });
  assert.deepEqual(calls, [
    "prepare",
    "upload:file:///photo.jpg",
    "insert:user-1/photo.jpg",
    "persisted:deal-123",
  ]);
  assert.deepEqual(persistedPayloads, [
    {
      dealId: "deal-123",
      publicImageUrl: "https://cdn.example/user-1/photo.jpg",
      prepared: { title: "Kawa" },
    },
  ]);
});

test("succeeds without imageUri: skips upload, passes undefined imagePath, and returns undefined imageUrl", async () => {
  const persistedPayloads = [];
  const { calls, deps } = makeDeps({
    imageUri: null,
    onPersisted: (payload) => {
      calls.push(`persisted:${payload.dealId}`);
      persistedPayloads.push(payload);
    },
  });

  const result = await executeDealSubmission(deps);
  assert.deepEqual(result, {
    dealId: "deal-123",
    imageUrl: undefined,
  });
  assert.deepEqual(calls, ["prepare", "insert:none", "persisted:deal-123"]);
  assert.deepEqual(persistedPayloads, [
    {
      dealId: "deal-123",
      publicImageUrl: undefined,
      prepared: { title: "Kawa" },
    },
  ]);
});
