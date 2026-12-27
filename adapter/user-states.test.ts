import { expect, it } from "vitest";
import { parseUserStates } from "./user-states";

it("plans per-user states and the tracked-user list from the user document", () => {
  const raw = JSON.stringify({
    version: 1,
    users: [
      {
        name: "admin",
        enabled: true,
        phone: "ihome.0.phone.535f420a-d98f-4ec9-a179-d6828fdb7f7a",
        network: "ihome.0.network.Franz24U",
      },
      {
        name: "Sissi",
        enabled: true,
        phone: "ihome.0.phone.89f3ffa2-8d37-43b9-b575-977c9025b9a5",
        network: "ihome.0.network.A56Sissi",
      },
      { name: "Gast", enabled: true },
      { name: "Test", enabled: true, network: "ihome.0.network.Test" },
      {
        name: "Disabled",
        enabled: false,
        phone: "ihome.0.phone.disabled",
      },
    ],
  });
  const plan = parseUserStates(raw, "ihome.0");
  expect(plan.users.map((user) => user.name)).toEqual([
    "admin",
    "Sissi",
    "Gast",
    "Test",
  ]);
  expect(plan.tracked).toEqual([
    {
      name: "admin",
      phone: "ihome.0.phone.535f420a-d98f-4ec9-a179-d6828fdb7f7a",
      network: "ihome.0.network.Franz24U",
      message: "ihome.0.user.admin.message",
    },
    {
      name: "Sissi",
      phone: "ihome.0.phone.89f3ffa2-8d37-43b9-b575-977c9025b9a5",
      network: "ihome.0.network.A56Sissi",
      message: "ihome.0.user.Sissi.message",
    },
  ]);
});

it("drops malformed entries and invalid bases safely", () => {
  expect(parseUserStates("not json", "ihome.0")).toEqual({
    users: [],
    tracked: [],
  });
  expect(parseUserStates({ users: "nope" }, "ihome.0")).toEqual({
    users: [],
    tracked: [],
  });
  const plan = parseUserStates(
    {
      users: [
        { name: "bad name", enabled: true, phone: "ihome.0.phone.1" },
        { name: "Ok", enabled: true, phone: "bad", network: "bad" },
        {
          name: "OK",
          enabled: true,
          phone: "ihome.0.phone.other",
        },
      ],
    },
    "ihome.1",
  );
  expect(plan.users).toEqual([{ name: "Ok", phone: "", network: "" }]);
  expect(plan.tracked).toEqual([]);
  expect(
    parseUserStates(
      {
        users: [
          {
            name: "Sissi",
            enabled: true,
            phone: "ihome.1.phone.uuid",
          },
        ],
      },
      "ihome.1",
    ).tracked[0].message,
  ).toBe("ihome.1.user.Sissi.message");
});
