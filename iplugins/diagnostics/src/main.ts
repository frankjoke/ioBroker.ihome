import { mount } from "svelte";
import App from "./App.svelte";
import "../../../src/app.css";

const app = mount(App, {
  target: globalThis.document.getElementById("app")!,
});

export default app;
