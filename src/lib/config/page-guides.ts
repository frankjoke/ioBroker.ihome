/** Page-level help text, shown when a list page's header row is opened. */
export const SECURITY_GUIDE = `## What this page is for

Security guards the configuration and controls who may reach this iHome from
outside the local network.

- **Security Pin** — the shared PIN for configuration. It is a convenience
  lock against a curious tap, not a security boundary; anyone with broker
  access can read or remove it.
- **Push notifications / This phone** — phone presence, the shared home point
  and the phones that receive messages from logics.
- **External sessions** — whether a browser outside this network may open the
  configuration.
- **Backup & restore** — export the full setup as one JSON file and selectively
  restore parts here or into another instance. The file is unencrypted and
  contains secrets (plugin tokens, VAPID keys, push subscriptions, password
  hashes). A safety backup of the current setup is downloaded before applying.
- **Caddy services** — public routes served by Caddy.`;

export const DEVICES_GUIDE = `## What this page is for

A device is one thing iHome monitors and controls — a lamp, a thermostat, a
meter, a TV or a phone. It keeps the ioBroker states behind its controls and the
icon and type that tiles, logic and templates reuse.

**Functions**

- Create a device and bind its states as controls.
- See the live readings and the last update on each row.
- Filter by room and type, search, and sort the list.
- Open a row to edit its states, controls and history.

**Usages**

Lights, switches, blinds, thermostats, meters, media players, phones — anything
with an ioBroker state.

**Benefits**

One device definition feeds tiles, logic, history and templates. Change a state
or a label once and every view follows.`;

export const STATES_GUIDE = `## What this page is for

The States tab is the complete view of one broker state: its common metadata,
the iHome override and the history adapters that store it.

**Functions**

- Search and filter all states by instance, role, room, function, override or
  history.
- Open a state to edit its name, type, role, unit, rooms/functions and
  min/max/step.
- Add a repair override or a history item without leaving the page.

**Benefits**

Every tile, variable and logic points at the same broker state; changing it
here updates the definitions that reference it.`;

export const VARIABLES_GUIDE = `## What this page is for

A variable gives a friendly name to an ioBroker state. Formulas, logic and
templates use the name instead of the raw state id.

**Functions**

- Add a variable and point it at an existing state, or create a new one.
- Filter by room and function; search; sort the list.
- Open a row to edit its name, value type, unit, rooms/functions and notes.

**Usages**

A variable wraps anything the broker carries — a sensor, a setpoint, a device
state. Shared fixed values live in the Options tab as real states.

**Benefits**

One name is reused everywhere: a state can move or be renamed and the formulas
and logic that use the variable keep working.

A variable names one ioBroker state — in \`ihome.0.Variables\` or anywhere else,
e.g. \`0_userdata.0\`. New states are created when you save.`;

export const TEMPLATES_GUIDE = `## What this page is for

Templates are reusable definitions. Build one once, then apply it or insert it
instead of repeating the same device, logic or snippet.

**Code**

- **Formula** — the expression used by a device-control formula.
- **Function** — a reusable code snippet for formula, action or function fields.

Code templates are selected from their entry forms; they are not applied here.

**Templates**

- **Device** — a visual tile/control template applied to a device.
- **Logic** — a logic definition inserted into the logic document.
- **Both / API** — a logic plus a visual device, or the API states + logic +
  optional device flow.

**Benefits**

One definition is reused by devices, tiles, logic and formulas. Import and
export share a template as a JSON file; an applied copy stays independent.`;

export const LOGIC_GUIDE = `## What this page is for

Logics are the automations the adapter runs. A **Logic** reacts to switches,
sensors and timers; an **Action** computes a value. A logic without an external
output works inside the adapter only.

**Functions**

- Add a **Logic** and give it states, events and actions.
- Add an **Action** for a computed value or a reusable function.
- A **Variable** holds one or more states (or a pattern) under one name;
  a **Timer** is a schedule (every, cron or astro). Every new value or fire
  runs the action.
- Start from a built-in logic with **From template**.
- Open a row to edit it; Save sits on its line.
- Show the adapter log, and filter by room or function.

**Usages**

Motion lights, timers, heating and blind automations, computed sensors and
values that other tiles or logics reuse.

**Benefits**

The same logic can read regular states, variables and other logics, and can
write states or memory. The editor validates the document before the adapter
runs it.`;

export const FUNCTIONS_GUIDE = `## What this page is for

A callable function is named code with parameters, defined once and used everywhere. An action or logic calls it as \`fn("name", …args)\` instead of carrying a copy of the body.

**Functions**

- Add a **Function**, give it a name, parameters and a body.
- Mark a parameter **Optional** to allow leaving it out; an empty **default** input adds one. Missing values are \`undefined\` or the default.
- Leave **Snippet** off to call it as \`fn("name", …args)\`.
- Check **Snippet** to keep the code insertable in a code field instead; it is not callable and gets no parameters or Test.
- The insert picker offers **ƒ Functions** (calls) and **<> Snippets** (raw code). Formulas are expression snippets for formula fields; their description says so.
- Export a row with the download icon; import a JSON snippet or formula file with the upload icon.
- **Test** runs the saved function with literal values. Writes, messages and notifications are shown, not applied.
- \`this\` is always the caller's action/logic state; Test starts with a fresh object. Formula fields have no \`this\`, so call a function from an action or logic instead.
- Functions are synchronous. \`fetchJson\` and plugin results stay in the action's callback.

**Usages**

Conversions (cToF, dew point), schedule checks, repeated calculations and small helpers shared by several actions or logics.`;

export const OPTIONS_GUIDE = `## What this page is for

Options are shared settings and values for every iHome instance, kept as real
ioBroker states under \`ihome.meta.Options\`.

**How the store is shaped**

- A **group** is a channel; an **option** is a state directly under it.
- Logic, tiles and settings reference the full state id, for example
  \`ihome.meta.Options.Heizung.Solltemperatur\`.
- \`common.name\` is only the display name; the id changes only through the
  managed **Rename id** action.
- A read-only option (\`common.write = false\`) is still writable from here with
  **Ack** checked; that records a confirmed reading instead of a command.

**Renaming and deleting**

- A rename moves the option, group or the whole store, previews every new id and
  refuses an occupied destination.
- References in logic, pages, variables, history, overrides and templates are
  listed as a warning; they are **not** rewritten.
- Broker/InfluxDB history stays under the old ids after a rename or delete.
- Deleting a group or the store removes every option object and value below it.`;
