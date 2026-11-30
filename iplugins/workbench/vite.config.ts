import { fileURLToPath } from "node:url";
import { createIPluginConfig } from "../vite.config.base.ts";

const root = fileURLToPath(new URL(".", import.meta.url));
const projectRoot = fileURLToPath(new URL("../..", import.meta.url));

export default createIPluginConfig({ id: "workbench", root, projectRoot });
