import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const MOCK_KEY = Symbol.for("kan82.personalDataService.supabase");

globalThis[MOCK_KEY] = {
  rpc: () => {
    throw new Error("Unexpected supabase.rpc() call");
  },
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/supabase") {
      return { url: "mock:personal-data-supabase", shortCircuit: true };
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
    if (url === "mock:personal-data-supabase") {
      return {
        format: "module",
        shortCircuit: true,
        source: `const key = Symbol.for("kan82.personalDataService.supabase");
export const supabase = {
  rpc: (...args) => globalThis[key].rpc(...args),
};`,
      };
    }
    return nextLoad(url, context);
  },
});

const { fetchMaskedPersonalData, revealPersonalData } =
  await import("./personalDataService.ts");

function mockRpc(handler) {
  globalThis[MOCK_KEY] = {
    rpc(fn, args) {
      return {
        maybeSingle: async () => handler(fn, args),
      };
    },
  };
}

test("fetchMaskedPersonalData maps masked values and normalizes null row or null fields", async () => {
  mockRpc((fn) => {
    assert.equal(fn, "get_my_personal_data_masked");
    return {
      data: {
        first_name: "K*****",
        last_name: null,
        email: "k****@e****.com",
      },
      error: null,
    };
  });

  assert.deepEqual(await fetchMaskedPersonalData(), {
    firstName: "K*****",
    lastName: null,
    email: "k****@e****.com",
  });

  mockRpc(() => ({ data: null, error: null }));
  assert.deepEqual(await fetchMaskedPersonalData(), {
    firstName: null,
    lastName: null,
    email: null,
  });
});

test("fetchMaskedPersonalData throws generic Polish error without leaking raw DB details", async (t) => {
  t.mock.method(console, "error", () => {});
  mockRpc(() => ({
    data: null,
    error: { message: "permission denied for function secret_details" },
  }));

  await assert.rejects(
    fetchMaskedPersonalData(),
    (err) =>
      err.message === "Nie udało się pobrać danych osobowych." &&
      !err.message.includes("secret_details"),
  );
});

test("revealPersonalData maps ok, invalid_password, and too_many_attempts accurately", async () => {
  mockRpc((fn, args) => {
    assert.equal(fn, "reveal_my_personal_data");
    assert.deepEqual(args, { p_password: "correct-password" });
    return {
      data: {
        status: "ok",
        first_name: "Anna",
        last_name: "Nowak",
        email: "anna@example.com",
      },
      error: null,
    };
  });

  assert.deepEqual(await revealPersonalData("correct-password"), {
    status: "ok",
    data: {
      firstName: "Anna",
      lastName: "Nowak",
      email: "anna@example.com",
    },
  });

  for (const status of ["invalid_password", "too_many_attempts"]) {
    mockRpc(() => ({
      data: { status, first_name: null, last_name: null, email: null },
      error: null,
    }));
    assert.deepEqual(await revealPersonalData("any"), { status });
  }
});

test("revealPersonalData rejects RPC errors, null payloads, and unexpected statuses without leaking secrets", async (t) => {
  const errorSpy = t.mock.method(console, "error", () => {});
  const secretPassword = "SuperSecretPassword123!";

  for (const rpcResult of [
    {
      data: null,
      error: { message: `bad auth for ${secretPassword}` },
    },
    { data: null, error: null },
    {
      data: {
        status: "unexpected_status",
        first_name: null,
        last_name: null,
        email: null,
      },
      error: null,
    },
  ]) {
    mockRpc(() => rpcResult);

    await assert.rejects(
      revealPersonalData(secretPassword),
      (err) =>
        err.message === "Nie udało się sprawdzić hasła. Spróbuj ponownie." &&
        !err.message.includes(secretPassword) &&
        !err.message.includes("unexpected_status"),
    );
  }

  for (const call of errorSpy.mock.calls) {
    const serialized = JSON.stringify(call.arguments);
    assert.equal(serialized.includes(secretPassword), false);
  }
});
