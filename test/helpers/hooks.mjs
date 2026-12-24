// Lets the tests import the app's own modules (src/lib/*.js) directly.
// The package is CommonJS and src/ uses ESM with the "@/" alias, which only
// Next.js understands, so: "@/x" -> src/x.js, and src/*.js loads as ESM.
import { pathToFileURL } from "node:url";
import { resolve as resolvePath } from "node:path";

const SRC = pathToFileURL(resolvePath("src") + "/").href;

export function resolve(specifier, context, next) {
  if (specifier.startsWith("@/")) {
    let url = new URL(specifier.slice(2), SRC).href;
    if (!/\.[cm]?js$/.test(url)) url += ".js";
    return next(url, context);
  }
  return next(specifier, context);
}

export function load(url, context, next) {
  if (url.startsWith(SRC) && url.endsWith(".js")) return next(url, { ...context, format: "module" });
  return next(url, context);
}
