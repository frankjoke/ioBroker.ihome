import { expect, it } from "vitest";
import {
  buildUserLinks,
  defaultLocalUser,
  generateToken,
  makeUser,
  parseUserList,
  resolveIdentity,
  routeAllowed,
  seedUserDocument,
  userByToken,
  userNameProblem,
  userListProblem,
  userStateFrom,
  validStateBase,
  validUserName,
  visiblePages,
  type IhomeUser,
  type UserListDocument,
} from "#lib/config/users.ts";

const user = (name: string, extra: Partial<IhomeUser> = {}): IhomeUser => ({
  name,
  role: "ui",
  enabled: true,
  token: `tok-${name}`,
  ...extra,
});

const admin = (name = "admin", extra: Partial<IhomeUser> = {}) =>
  user(name, { role: "admin", ...extra });

const doc = (users: IhomeUser[]): UserListDocument => ({
  version: 1,
  updatedAt: 1,
  users,
});

it("validates one-word names and case-insensitive uniqueness", () => {
  expect(validUserName("wife")).toBe(true);
  expect(validUserName("wife_2-a")).toBe(true);
  expect(validUserName("my wife")).toBe(false);
  expect(validUserName("my.wife")).toBe(false);
  expect(validUserName("")).toBe(false);
  expect(userNameProblem([user("wife")], "WIFE")).toMatch(/already/i);
  expect(userNameProblem([user("wife")], "WIFE", "wife")).toBeNull();
  expect(userNameProblem([], "bad name")).not.toBeNull();
});

it("validates and keeps phone/network state bases in the user list", () => {
  expect(validStateBase("ihome.0.phone.535f420a-d98f-4ec9-a179-d6828fdb7f7a")).toBe(true);
  expect(validStateBase("ihome.0.network.Franz24U")).toBe(true);
  expect(validStateBase("ihome.0.phone")).toBe(false);
  expect(validStateBase("ihome.0.phone.bad id")).toBe(false);
  expect(validStateBase("")).toBe(false);

  const withMaps = doc([
    admin("Franz", {
      phone: "ihome.0.phone.535f420a-d98f-4ec9-a179-d6828fdb7f7a",
      network: "ihome.0.network.Franz24U",
    }),
    user("Sissi", {
      phone: "ihome.0.phone.89f3ffa2-8d37-43b9-b575-977c9025b9a5",
      network: "ihome.0.network.A56Sissi",
    }),
  ]);
  expect(userListProblem(withMaps)).toBeNull();
  expect(parseUserList(JSON.stringify(withMaps))).toEqual(withMaps);

  expect(
    userListProblem(
      doc([admin("Franz", { phone: "ihome.0.phone.123" })]),
    ),
  ).toBeNull();
  expect(
    userListProblem(
      doc([admin("Franz", { phone: "ihome.0.phone.bad id" })]),
    ),
  ).toMatch(/phone/i);
  expect(
    userListProblem(
      doc([admin("Franz", { network: "not a base" })]),
    ),
  ).toMatch(/network/i);
  expect(
    userListProblem(
      doc([
        admin("Franz", { phone: "ihome.0.phone.same" }),
        user("Sissi", { phone: "ihome.0.phone.same" }),
      ]),
    ),
  ).toMatch(/already used/i);
  expect(
    userListProblem(
      doc([
        admin("Franz", { network: "ihome.0.network.same" }),
        user("Sissi", { network: "ihome.0.network.same" }),
      ]),
    ),
  ).toMatch(/already used/i);
  expect(
    parseUserList(
      JSON.stringify(doc([admin("Franz", { phone: "bad" })])),
    ),
  ).toBeNull();
});

it("enforces guest UI PIN and one enabled admin", () => {
  expect(userListProblem(doc([admin(), user("guest", { role: "guest" })]))).toMatch(
    /guest.*PIN|PIN.*guest/i,
  );
  const guest = user("guest", {
    role: "guest",
    uiPin: { kind: "static", value: "1234" },
    pages: ["p1"],
  });
  expect(userListProblem(doc([admin(), guest]))).toBeNull();
  expect(
    userListProblem(
      doc([
        admin(),
        {
          ...guest,
          configPin: { kind: "static", value: "1234" },
        },
      ]),
    ),
  ).toMatch(/guest.*config PIN/i);
  expect(userListProblem(doc([user("plain")]))).toMatch(/admin/i);
  expect(
    userListProblem(doc([admin("admin", { enabled: false })])),
  ).toMatch(/admin/i);
  expect(userListProblem(doc([admin(), admin("admin2")]))).toBeNull();
});

it("parses valid documents and rejects malformed ones", () => {
  const valid = doc([admin()]);
  expect(parseUserList(JSON.stringify(valid))).toEqual(valid);
  expect(parseUserList("not-json")).toBeNull();
  expect(parseUserList({ version: 2, users: [] })).toBeNull();
  expect(parseUserList({ version: 1, users: [{ name: "x" }] })).toBeNull();
  expect(
    parseUserList(
      JSON.stringify(doc([admin(), user("ADMIN", { role: "ui" })])),
    ),
  ).toBeNull();
  expect(
    parseUserList(
      JSON.stringify(
        doc([
          admin(),
          user("bad", { uiPin: { kind: "static", value: "12" } }),
        ]),
      ),
    ),
  ).toBeNull();
});

it("seeds an admin without PINs", () => {
  const seeded = seedUserDocument(123, "fixed-token");
  expect(seeded.version).toBe(1);
  expect(seeded.updatedAt).toBe(123);
  expect(seeded.users).toHaveLength(1);
  expect(seeded.users[0]).toMatchObject({
    name: "admin",
    role: "admin",
    enabled: true,
    token: "fixed-token",
  });
  expect(seeded.users[0].uiPin).toBeUndefined();
  expect(seeded.users[0].configPin).toBeUndefined();
});

it("generates URL-safe tokens", () => {
  const token = generateToken();
  expect(token).toMatch(/^[A-Za-z0-9_-]{20,}$/);
  expect(generateToken()).not.toBe(token);
});

it("looks up enabled users and local default admin", () => {
  const users = [
    user("off", { role: "admin", enabled: false }),
    admin("first"),
    user("wife", { role: "guest", uiPin: { kind: "static", value: "1111" } }),
  ];
  expect(userByToken(users, "tok-first")?.name).toBe("first");
  expect(userByToken(users, "tok-off")).toBeUndefined();
  expect(defaultLocalUser(users)?.name).toBe("first");
  expect(defaultLocalUser([user("plain")])).toBeUndefined();
});

it("filters guest pages and maps routes by role", () => {
  const pages = [{ id: "home" }, { id: "pool" }, { id: "secret" }];
  const guest = user("guest", { role: "guest", pages: ["pool"] });
  expect(visiblePages(guest, pages).map((p) => p.id)).toEqual(["pool"]);
  expect(visiblePages(user("normal"), pages).map((p) => p.id)).toEqual([
    "home",
    "pool",
    "secret",
  ]);

  const config = user("cfg", { role: "config" });
  const ui = user("ui");
  expect(routeAllowed(admin(), "/server")).toBe(true);
  expect(routeAllowed(config, "/server")).toBe(false);
  expect(routeAllowed(config, "/logic")).toBe(true);
  expect(routeAllowed(config, "/p/[id]")).toBe(true);
  expect(routeAllowed(config, "/tool/workbench?tab=logic")).toBe(true);
  expect(routeAllowed(config, "/tool/settings?tab=templates")).toBe(true);
  expect(routeAllowed(config, "/tool/settings?tab=security")).toBe(false);
  expect(routeAllowed(config, "/tool/settings")).toBe(true);
  expect(routeAllowed(config, "/tool/settings?tab=plugins")).toBe(false);
  expect(routeAllowed(ui, "/logic")).toBe(false);
  expect(routeAllowed(ui, "/tool/workbench?tab=states")).toBe(false);
  expect(routeAllowed(ui, "/p/[id]")).toBe(true);
  expect(routeAllowed(guest, "/")).toBe(true);
  expect(routeAllowed(null, "/")).toBe(false);
});

it("resolves external and local identities", () => {
  const users = [
    admin("admin"),
    user("wife", { token: "tok-wife", role: "ui" }),
    user("guest", {
      role: "guest",
      token: "tok-guest",
      uiPin: { kind: "static", value: "1234" },
      pages: ["home"],
    }),
  ];
  expect(
    resolveIdentity({ users, search: "?token=tok-wife", storedToken: "", local: false }),
  ).toEqual({ user: users[1], denied: false, tokenToStore: "tok-wife", reason: "token" });
  expect(
    resolveIdentity({ users, search: "", storedToken: "tok-guest", local: false }),
  ).toEqual({ user: users[2], denied: false, reason: "stored-token" });
  expect(
    resolveIdentity({ users, search: "", storedToken: "", local: false }),
  ).toEqual({ user: null, denied: true, reason: "denied" });
  expect(
    resolveIdentity({ users, search: "?user=wife", storedToken: "", local: false }),
  ).toEqual({ user: null, denied: true, reason: "denied" });
  expect(
    resolveIdentity({ users, search: "", storedToken: "", local: true }),
  ).toEqual({ user: users[0], denied: false, reason: "local-default" });
  expect(
    resolveIdentity({ users, search: "?user=WIFE", storedToken: "tok-guest", local: true }),
  ).toEqual({
    user: users[1],
    denied: false,
    localUserToStore: "wife",
    reason: "local-user",
  });
  expect(
    resolveIdentity({
      users,
      search: "",
      storedToken: "",
      storedLocalUser: "wife",
      local: true,
    }),
  ).toEqual({ user: users[1], denied: false, reason: "stored-local-user" });
  expect(
    resolveIdentity({
      users,
      search: "",
      storedToken: "",
      storedLocalUser: "deleted",
      local: true,
    }),
  ).toEqual({ user: users[0], denied: false, reason: "local-default" });
  expect(
    resolveIdentity({ users, search: "?user=wife&token=tok-guest", storedToken: "", local: true }),
  ).toEqual({ user: users[2], denied: false, tokenToStore: "tok-guest", reason: "token" });
  expect(
    resolveIdentity({ users, search: "", storedToken: "tok-guest", local: true }),
  ).toEqual({ user: users[0], denied: false, reason: "local-default" });
  expect(
    resolveIdentity({ users, search: "?user=missing", storedToken: "", local: true }),
  ).toEqual({ user: users[0], denied: false, reason: "local-default" });
});

it("denies a disabled user's token or name instead of falling back locally", () => {
  const users = [
    admin("admin"),
    admin("lost", { enabled: false }),
  ];
  const denied = { user: null, denied: true, reason: "denied" };
  expect(
    resolveIdentity({ users, search: "?token=tok-lost", storedToken: "", local: true }),
  ).toEqual(denied);
  expect(
    resolveIdentity({ users, search: "?token=tok-lost", storedToken: "", local: false }),
  ).toEqual(denied);
  expect(
    resolveIdentity({ users, search: "?user=lost", storedToken: "", local: true }),
  ).toEqual(denied);
  expect(
    resolveIdentity({
      users,
      search: "",
      storedToken: "",
      storedLocalUser: "lost",
      local: true,
    }),
  ).toEqual(denied);
  expect(
    resolveIdentity({
      users,
      search: "",
      storedToken: "tok-lost",
      local: true,
    }),
  ).toEqual(denied);
  // Still works normally when the disabled user was deleted, not disabled.
  expect(
    resolveIdentity({
      users: [users[0]],
      search: "",
      storedToken: "",
      storedLocalUser: "lost",
      local: true,
    }),
  ).toEqual({ user: users[0], denied: false, reason: "local-default" });
});

it("builds external and local links and state from", () => {
  const links = buildUserLinks({
    origin: "http://192.168.1.5:8082",
    basePath: "/ihome/",
    publicUrl: "https://home.example/",
    user: user("wife", { token: "abc" }),
  });
  expect(links.external).toBe("https://home.example/ihome/?token=abc");
  expect(links.local).toBe("http://192.168.1.5:8082/ihome/?user=wife");
  const hosted = buildUserLinks({
    origin: "http://192.168.1.5:8082",
    basePath: "http://192.168.1.5:8082/ihome/",
    publicUrl: "",
    user: user("wife", { token: "abc" }),
  });
  expect(hosted.local).toBe("http://192.168.1.5:8082/ihome/?user=wife");
  expect(hosted.external).toBe(
    "http://192.168.1.5:8082/ihome/?token=abc",
  );
  expect(
    buildUserLinks({
      origin: "http://192.168.1.5:8082",
      basePath: "/ihome/",
      publicUrl: "",
      user: user("wife", { token: "abc" }),
    }).external,
  ).toBe("http://192.168.1.5:8082/ihome/?token=abc");
  expect(userStateFrom("ihome.0", "alice")).toBe("ihome.0.alice");
  expect(userStateFrom("ihome.0")).toBe("ihome.0");
});

it("makeUser starts enabled with a token", () => {
  const made = makeUser("bob", "guest");
  expect(made.name).toBe("bob");
  expect(made.role).toBe("guest");
  expect(made.enabled).toBe(true);
  expect(parseUserList(JSON.stringify(doc([admin(), made])))).toBeNull(); // guest needs pin
});
