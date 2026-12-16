// Preloaded by bunfig.toml. Plain JS, so that the host app's `tsc` never needs happy-dom types.
import { GlobalRegistrator } from "@happy-dom/global-registrator";

// Keep Bun's native fetch primitives: the real client sends real Request and Response objects.
const native = { Request, Response, Headers, AbortController, AbortSignal, URL, URLSearchParams, crypto };
GlobalRegistrator.register({ url: "http://localhost:3000/" });
for (const [name, value] of Object.entries(native)) {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
