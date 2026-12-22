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

it("seeds admin and carries a configured settings pin", () => {
  const seeded = seedUserDocument("9876", 123, "fixed-token");
  expect(seeded.version).toBe(1);
  expect(seeded.updatedAt).toBe(123);
  expect(seeded.users).toHaveLength(1);
  expect(seeded.users[0]).toMatchObject({
    name: "admin",
    role: "admin",
    enabled: true,
    token: "fixed-token",
    configPin: { kind: "static", value: "9876" },
  });
  expect(seeded.users[0].uiPin).toBeUndefined();
  expect(seedUserDocument("4321", 123, "t").users[0].configPin).toEqual({
    kind: "static",
    value: "4321",
  });
  expect(seedUserDocument(undefined, 123, "t").users[0].configPin).toBeUndefined();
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
