/** The Samsung TV remote document. `{{wakeDevice}}` is substituted on apply. */
export const SAMSUNG_REMOTE_HTML = `<!doctype html>
<html lang="de">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Samsung TV Fernbedienung</title>
<style>
  :root {
    color-scheme: dark
  }

  body {
    margin: 0;
    min-height: 100vh;
    display: grid;
    place-items: center;
    background: #111;
    color: #eee;
    font: 15px/1.3 system-ui, sans-serif
  }

  main {
    width: min(420px, 92vw);
    padding: 18px
  }

  h1 {
    font-size: 16px;
    font-weight: 600;
    margin: 0;
    color: #9ad
  }

  .head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    margin: 0 0 12px
  }

  .head #status {
    margin: 0;
    font-size: 12px;
    text-align: right
  }

  #pad {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 8px
  }

  #num {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 8px;
    margin-top: 8px
  }

  button {
    padding: 14px 6px;
    border: 1px solid #333;
    border-radius: 10px;
    background: #1c1c1c;
    color: #eee;
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    touch-action: manipulation
  }

  button:active {
    background: #2f6;
    color: #000
  }

  button:disabled {
    opacity: .45;
    cursor: default
  }

  .wide {
    grid-column: span 3
  }

  .row {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 8px;
    margin-top: 8px
  }

  #status {
    margin: 0;
    font-size: 12px;
    color: #888;
    min-height: 1.3em
  }

  button.small {
    padding: 8px 4px;
    font-size: 12px
  }

  .ok {
    color: #4d4 !important
  }

  .bad {
    color: #f66 !important
  }

  input[type=text] {
    width: 100%;
    box-sizing: border-box;
    padding: 10px;
    border-radius: 8px;
    border: 1px solid #333;
    background: #1c1c1c;
    color: #eee;
    margin-bottom: 8px
  }
</style>
<main>
  <header class="head">
    <h1>Samsung TV</h1>
    <p id="status">nicht verbunden</p>
  </header>
  <input id="host" type="text" value="" placeholder="TV host or IP" spellcheck="false">
  <div id="pad">
    <button id="power">Power</button>
    <button data-key="KEY_HOME" class="small">Home</button>
    <button data-key="KEY_RETURN" class="small">Zurück</button>
    <button data-key="KEY_INFO" class="small">i</button>
    <button data-key="KEY_UP">▲</button>
    <button data-key="KEY_VOLUMEUP">Vol +</button>
    <button data-key="KEY_LEFT">◀</button>
    <button data-key="KEY_ENTER">OK</button>
    <button data-key="KEY_RIGHT">▶</button>
    <button data-key="KEY_MUTE">Mute</button>
    <button data-key="KEY_DOWN">▼</button>
    <button data-key="KEY_VOLUMEDOWN">Vol −</button>
  </div>
  <div id="num">
    <button data-key="KEY_1">1</button>
    <button data-key="KEY_2">2</button>
    <button data-key="KEY_3">3</button>
    <button data-key="KEY_4">4</button>
    <button data-key="KEY_5">5</button>
    <button data-key="KEY_6">6</button>
    <button data-key="KEY_7">7</button>
    <button data-key="KEY_8">8</button>
    <button data-key="KEY_9">9</button>
    <button data-key="KEY_PRE_CH" title="letzter Sender">↩ letzter</button>
    <button data-key="KEY_0">0</button>
    <button data-key="KEY_EXIT" title="Exit">Exit</button>
  </div>
  <div class="row">
    <button data-key="KEY_CHANNELUP">CH +</button>
    <button data-key="KEY_CHANNELDOWN">CH −</button>
    <button data-key="KEY_PLAYPAUSE">Play</button>
    <button data-key="KEY_SOURCE">Source</button>
    <button data-key="KEY_MENU">Menü</button>
    <button data-key="KEY_GUIDE">Guide</button>
    <button id="apps">Apps testen</button>
    <button id="conn">Verbinden</button>
  </div>
</main>
<script>
  const NAME = btoa("opencode-remote"); // derselbe Name, den der TV kennt
  const WAKE_DEVICE = "{{wakeDevice}}";
  let ws = null;
  const $status = document.getElementById("status");
  const setStatus = (t, cls = "") => { $status.textContent = t; $status.className = cls; };
  const host = () => document.getElementById("host").value.trim();
  // Everything except Power and Verbinden needs the remote socket.
  const setEnabled = (on) => document.querySelectorAll("[data-key], #apps").forEach(b => b.disabled = !on);
  setEnabled(false);

  // Ein Verbindungsversuch: löst auf, sobald der TV ms.channel.connect schickt.
  function openSocket(timeout = 8000) {
    return new Promise((resolve, reject) => {
      const url = \`ws://\${host()}:8001/api/v2/channels/samsung.remote.control?name=\${encodeURIComponent(NAME)}\`;
      const s = new WebSocket(url);
      const timer = setTimeout(() => { s.close(); reject(new Error("TV antwortet nicht (an?)")); }, timeout);
      s.onopen = () => setStatus("Handshake … am TV ggf. bestätigen");
      s.onerror = () => { clearTimeout(timer); reject(new Error("keine Verbindung – TV an, gleiches WLAN?")); };
      s.onclose = () => { clearTimeout(timer); reject(new Error("Verbindung getrennt")); };
      s.onmessage = (e) => {
        const m = JSON.parse(e.data);
        if (m.event === "ms.channel.connect") {
          clearTimeout(timer);
          ws = s;
          s.onclose = () => { ws = null; setStatus("Verbindung getrennt"); setEnabled(false); };
          setStatus("verbunden mit " + host(), "ok");
          setEnabled(true);
          resolve(s);
        } else if (m.event === "ms.channel.unauthorized") {
          clearTimeout(timer); s.close();
          reject(new Error("TV hat abgelehnt – Geräteliste am TV prüfen"));
        } else if (m.event === "ms.channel.timeOut") {
          clearTimeout(timer); s.close();
          reject(new Error("TimeOut – am TV „Zulassen“ drücken"));
        } else if (m.event === "ed.installedApp.get") {
          const apps = m.data?.data ?? m.data ?? [];
          setStatus(\`OK – TV antwortet, \${Array.isArray(apps) ? apps.length : "?"} Apps\`, "ok");
        }
      };
    });
  }

  async function connect() {
    setStatus("verbinde …");
    try { await openSocket(); } catch (e) { setStatus(e.message, "bad"); }
  }

  // Power: verbunden → Standby. Getrennt → WoL über das Adapter-Plugin, dann warten.
  async function power() {
    if (ws && ws.readyState === 1) return send("KEY_POWER");
    setStatus("wecke TV per WoL …");
    try {
      await ihome.call("network.info", { id: WAKE_DEVICE, wake: true });
    } catch (error) {
      return setStatus("Einschalten braucht das Network device info Plugin: " + error.message, "bad");
    }
    for (let i = 1; i <= 12; i++) {
      setStatus(\`TV bootet … \${i * 3}s\`);
      await new Promise(r => setTimeout(r, 3000));
      try { await openSocket(4000); return; } catch { }
    }
    setStatus("TV nicht aufgewacht – WoL im TV aktiviert?", "bad");
  }

  function send(cmd) {
    if (!ws || ws.readyState !== 1) return setStatus("nicht verbunden", "bad");
    ws.send(JSON.stringify({
      method: "ms.remote.control",
      params: { Cmd: "Click", DataOfCmd: cmd, Option: "false", TypeOfRemote: "SendRemoteKey" }
    }));
  }

  document.getElementById("conn").onclick = connect;
  document.getElementById("power").onclick = power;
  document.getElementById("apps").onclick = () => {
    if (!ws || ws.readyState !== 1) return setStatus("nicht verbunden", "bad");
    ws.send(JSON.stringify({ method: "ms.channel.emit", params: { event: "ed.installedApp.get", to: "host" } }));
    setStatus("frage Apps ab …");
  };
  document.querySelectorAll("[data-key]").forEach(b => b.onclick = () => send(b.dataset.key));

  const KEYS = {
    ArrowUp: "KEY_UP", ArrowDown: "KEY_DOWN", ArrowLeft: "KEY_LEFT", ArrowRight: "KEY_RIGHT",
    Enter: "KEY_ENTER", Backspace: "KEY_RETURN", h: "KEY_HOME", m: "KEY_MUTE", "+": "KEY_VOLUMEUP",
    "-": "KEY_VOLUMEDOWN", p: "KEY_PLAYPAUSE", s: "KEY_SOURCE"
  };
  for (let i = 0; i <= 9; i++) KEYS[i] = "KEY_" + i;  // Ziffern = Kanalnummer
  addEventListener("keydown", e => {
    if (e.target.tagName === "INPUT") return;
    const k = KEYS[e.key];
    if (k) { e.preventDefault(); send(k); }
  });
  (async () => {
    try {
      const info = await ihome.call("network.info", { id: WAKE_DEVICE });
      if (info && info.host) document.getElementById("host").value = info.host;
    } catch {
      // The host field stays editable when the plugin is unavailable.
    }
    connect();
  })();
</script>

</html>`;
