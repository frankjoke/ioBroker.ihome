import { fileURLToPath } from "node:url";
import { createIPluginConfig } from "../vite.config.base";

const root = fileURLToPath(new URL(".", import.meta.url));
const projectRoot = fileURLToPath(new URL("../..", import.meta.url));

export default createIPluginConfig({ id: "diagnostics", root, projectRoot });
