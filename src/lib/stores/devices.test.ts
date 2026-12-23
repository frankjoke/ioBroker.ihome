import { it, expect, vi } from "vitest";

const h = vi.hoisted(() => ({ migrated: false }));

vi.mock("#lib/ioBrokerConnect.svelte.js", () => ({
  ioBroker: { namespace: "ihome.42" },
  DEFAULT_NAMESPACE: "ihome.0",
}));
vi.mock("#lib/stores/overrides.svelte.ts", () => ({
  getOverrideRegistry: () => ({ migratedDevices: h.migrated }),
}));

import {
  deviceListId,
  getUsedStateIds,
  setCanonicalRegistry,
} from "#lib/stores/devices.svelte.ts";

/**
 * Every id the *logic* reads has to be in the used set: the subscription and
 * the stateChange filter both come from it. A virtual control's expression is
 * the easy one to forget — it is not a control `stateId` and not a rule.
 */
it("the used set covers a virtual control's expression and the rules", () => {
  setCanonicalRegistry({
    version: 1,
    updatedAt: 0,
    devices: [
      {
        id: "dev-1",
        name: "Virtual",
        type: "Custom",
        icon: "",
        rooms: [],
        functions: [],
        favorites: [],
        watch: ["watch.0.one"],
        controls: [
          {
            id: "c-1",
            feature: "value",
            widget: "value",
            stateId: "state.0.read",
            virtual: {
              expr: 'get("alias.0.X.SET") * 2 > get("0_userdata.0.y")',
            },
            readable: true,
          },
          {
            id: "c-2",
            feature: "value",
            widget: "value",
            stateId: "",
            rules: [{ when: 'get("rule.0.input") == 1', style: {} }],
            readable: true,
          },
        ],
        rules: [],
        slots: [],
      },
    ],
  } as never);

  const used = [...getUsedStateIds()];
  expect(used).toContain(deviceListId());
  expect(used).toContain("state.0.read");
  expect(used).toContain("watch.0.one");
  expect(used).toContain("rule.0.input");
  expect(used).toContain("alias.0.X.SET");
  expect(used).toContain("0_userdata.0.y");
});

it("skips the legacy device document and its state ids once migrated", () => {
  setCanonicalRegistry({
    version: 1,
    updatedAt: 0,
    devices: [
      {
        id: "dev-migrated",
        name: "Legacy",
        type: "Custom",
        icon: "",
        rooms: [],
        functions: [],
        favorites: [],
        watch: ["legacy.0.watch"],
        controls: [
          {
            id: "c-1",
            feature: "value",
            widget: "value",
            stateId: "legacy.0.oldState",
            readable: true,
          },
        ],
        rules: [],
        slots: [],
      },
    ],
  } as never);
  h.migrated = false;
  const before = [...getUsedStateIds()];
  expect(before).toContain("legacy.0.oldState");
  h.migrated = true;
  try {
    const used = [...getUsedStateIds()];
    expect(used).not.toContain(deviceListId());
    expect(used).not.toContain("legacy.0.oldState");
    expect(used).not.toContain("legacy.0.watch");
  } finally {
    h.migrated = false;
  }
});

it("the used set covers a legacy document's slot source and its rules", () => {
  setCanonicalRegistry({
    version: 1,
    updatedAt: 0,
    devices: [
      {
        id: "dev-2",
        name: "Slotted",
        type: "Custom",
        icon: "",
        rooms: [],
        functions: [],
        favorites: [],
        slots: [
          {
            kind: "value",
            source: "slot.0.raw",
            rules: [{ when: 'get("slot.0.rule") > 1' }],
          },
          { kind: "value", source: "power" }, // a feature name is not a state id
        ],
        controls: [],
      },
    ],
  } as never);

  const used = [...getUsedStateIds()];
  expect(used).toContain("slot.0.raw");
  expect(used).toContain("slot.0.rule");
  expect(used).not.toContain("power");
});
