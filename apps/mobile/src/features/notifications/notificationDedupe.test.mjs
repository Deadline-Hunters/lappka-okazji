import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      specifier === "../../messages/notifications" &&
      context.parentURL?.endsWith("/notificationDedupe.ts")
    ) {
      return nextResolve("../../messages/notifications.ts", context);
    }
    return nextResolve(specifier, context);
  },
});

const { notificationsMessages } =
  await import("../../messages/notifications.ts");
const {
  appendDeliveredNotificationIds,
  buildDealNotificationContent,
  filterUndeliveredNotifications,
  MAX_TRACKED_NOTIFICATION_IDS,
  parseDeliveredNotificationIds,
  serializeDeliveredNotificationIds,
} = await import("./notificationDedupe.ts");

function makeNotification(id, overrides = {}) {
  return {
    id,
    dealId: `deal-${id}`,
    categoryId: "kawa",
    dealTitle: "Kawa 2 za 1",
    locationName: "Żabka",
    isEarlyAccess: false,
    deliverAt: "2027-01-01T12:00:00.000Z",
    ...overrides,
  };
}

test("parseDeliveredNotificationIds recovers cleanly from null, invalid JSON, and non-string items", () => {
  assert.deepEqual(parseDeliveredNotificationIds(null), []);
  assert.deepEqual(parseDeliveredNotificationIds("{bad json"), []);
  assert.deepEqual(parseDeliveredNotificationIds('{"a":1}'), []);
  assert.deepEqual(
    parseDeliveredNotificationIds('["n1", "", 42, null, "n2"]'),
    ["n1", "n2"],
  );
});

test("appendDeliveredNotificationIds deduplicates and bounds list to max size", () => {
  const base = Array.from(
    { length: MAX_TRACKED_NOTIFICATION_IDS },
    (_, i) => `id-${i}`,
  );
  const updated = appendDeliveredNotificationIds(base, [
    "id-1",
    "new-1",
    "new-2",
  ]);
  assert.equal(updated.length, MAX_TRACKED_NOTIFICATION_IDS);
  assert.equal(updated[0], "id-2");
  assert.equal(updated.at(-2), "new-1");
  assert.equal(updated.at(-1), "new-2");

  assert.deepEqual(
    parseDeliveredNotificationIds(serializeDeliveredNotificationIds(updated)),
    updated,
  );
});

test("filterUndeliveredNotifications skips delivered and duplicate IDs while preserving order", () => {
  const items = [
    makeNotification("n1"),
    makeNotification("n2"),
    makeNotification("n2"),
    makeNotification("n3"),
  ];
  const fresh = filterUndeliveredNotifications(items, new Set(["n1"]));
  assert.deepEqual(
    fresh.map((item) => item.id),
    ["n2", "n3"],
  );
});

test("buildDealNotificationContent differentiates early access vs standard titles", () => {
  const early = buildDealNotificationContent(
    makeNotification("n1", { isEarlyAccess: true }),
  );
  assert.equal(early.title, notificationsMessages.info.earlyDealTitle);
  assert.equal(early.body, "Kawa 2 za 1 • Żabka");
  assert.deepEqual(early.data, { dealId: "deal-n1", notificationId: "n1" });

  const standard = buildDealNotificationContent(
    makeNotification("n2", { isEarlyAccess: false }),
  );
  assert.equal(standard.title, notificationsMessages.info.standardDealTitle);
});
