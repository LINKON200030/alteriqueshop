import * as mod from "node:module";
import * as hooks from "./hooks.mjs";
// Synchronous hooks where Node has them (22.15+), the older API otherwise.
if (mod.registerHooks) mod.registerHooks(hooks);
else mod.register("./hooks.mjs", import.meta.url);
