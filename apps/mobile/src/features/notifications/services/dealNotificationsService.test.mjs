import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const MOCK_KEY = Symbol.for("kan91.notificationsService.supabase");

globalThis[MOCK_KEY] = {
  rpc: async () => ({ data: [], error: null }),
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/supabase") {
      return { url: "mock:notifications-supabase", shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === "mock:notifications-supabase") {
      return {
        format: "module",
        shortCircuit: true,
        source: `const key = Symbol.for("kan91.notificationsService.supabase");
export const supabase = {
  rpc: (...args) => globalThis[key].rpc(...args),
};`,
      };
    }
    return nextLoad(url, context);
  },
});

const {
  acknowledgeDealNotifications,
  fetchDueDealNotifications,
  registerDevicePushToken,
  unregisterDevicePushToken,
} = await import("./dealNotificationsService.ts");

test("fetchDueDealNotifications maps rows and returns empty array on RPC error", async (t) => {
  globalThis[MOCK_KEY] = {
    rpc: async (name, args) => {
      assert.equal(name, "list_due_deal_notifications");
      assert.deepEqual(args, { p_limit: 10 });
      return {
        data: [
          {
            id: "n-1",
            deal_id: "d-1",
            category_id: "kawa",
            deal_title: "Latte -50%",
            location_name: "Costa",
            is_early_access: true,
            deliver_at: "2027-01-01T12:00:00.000Z",
          },
        ],
        error: null,
      };
    },
  };

  const rows = await fetchDueDealNotifications(10);
  assert.deepEqual(rows, [
    {
      id: "n-1",
      dealId: "d-1",
      categoryId: "kawa",
      dealTitle: "Latte -50%",
      locationName: "Costa",
      isEarlyAccess: true,
      deliverAt: "2027-01-01T12:00:00.000Z",
    },
  ]);

  t.mock.method(console, "error", () => {});
  globalThis[MOCK_KEY] = {
    rpc: async () => ({ data: null, error: { message: "boom" } }),
  };
  assert.deepEqual(await fetchDueDealNotifications(), []);
});

test("acknowledgeDealNotifications skips empty list and forwards IDs otherwise", async () => {
  const calls = [];
  globalThis[MOCK_KEY] = {
    rpc: async (name, args) => {
      calls.push({ name, args });
      return { data: 1, error: null };
    },
  };

  await acknowledgeDealNotifications([]);
  assert.equal(calls.length, 0);

  await acknowledgeDealNotifications(["n-1", "n-2"]);
  assert.deepEqual(calls, [
    {
      name: "acknowledge_deal_notifications",
      args: { p_notification_ids: ["n-1", "n-2"] },
    },
  ]);
});

test("registerDevicePushToken and unregisterDevicePushToken invoke matching RPCs", async () => {
  const calls = [];
  globalThis[MOCK_KEY] = {
    rpc: async (name, args) => {
      calls.push({ name, args });
      return { data: null, error: null };
    },
  };

  await registerDevicePushToken("ExponentPushToken[abc]", "android");
  await unregisterDevicePushToken("ExponentPushToken[abc]");

  assert.deepEqual(calls, [
    {
      name: "register_push_token",
      args: { p_token: "ExponentPushToken[abc]", p_platform: "android" },
    },
    {
      name: "unregister_push_token",
      args: { p_token: "ExponentPushToken[abc]" },
    },
  ]);
});
