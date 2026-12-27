import { expect, it } from "vitest";
import {
  ensureUserWebhookEndpoint,
  userWebhookPath,
  userWebhookState,
} from "#lib/config/user-webhooks.ts";

it("builds the per-user message path and state", () => {
  expect(userWebhookPath("Franz")).toBe("message-Franz");
  expect(userWebhookState("ihome.0", "Franz")).toBe(
    "ihome.0.user.Franz.message",
  );
});

it("creates a missing endpoint with its own token and message target", () => {
  let tokens = 0;
  const plan = ensureUserWebhookEndpoint([], {
    userName: "Franz",
    namespace: "ihome.1",
    createToken: () => `tok-${++tokens}`,
  });
  expect(plan).toMatchObject({
    token: "tok-1",
    changed: true,
    created: true,
  });
  expect(plan.endpoints).toEqual([
    expect.objectContaining({
      path: "message-Franz",
      method: "POST",
      enabled: true,
      token: "tok-1",
      targets: [
        expect.objectContaining({
          state: "ihome.1.user.Franz.message",
          type: "string",
          value: "$",
        }),
      ],
    }),
  ]);
});

it("keeps an existing endpoint token and adds one when empty", () => {
  const existing = [
    { path: "/message-Sissi", method: "POST", token: "keep-me" },
    { path: "message-empty", method: "POST", token: "" },
  ];
  const keep = ensureUserWebhookEndpoint(existing, {
    userName: "Sissi",
    namespace: "ihome.0",
    createToken: () => "new",
  });
  expect(keep).toMatchObject({
    token: "keep-me",
    changed: false,
    created: false,
  });
  expect(keep.endpoints).toBe(existing);

  const added = ensureUserWebhookEndpoint(existing, {
    userName: "empty",
    namespace: "ihome.0",
    createToken: () => "fresh",
  });
  expect(added).toMatchObject({
    token: "fresh",
    changed: true,
    created: false,
  });
  expect(added.endpoints).toEqual([
    existing[0],
    expect.objectContaining({ path: "message-empty", token: "fresh" }),
  ]);
});
