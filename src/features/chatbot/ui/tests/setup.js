// Preloaded by bunfig.toml. Plain JS so the host app's `tsc` never needs happy-dom types.
import { GlobalRegistrator } from "@happy-dom/global-registrator";

// Keep Bun's native fetch primitives: the UI streams real `Response` bodies in tests.
const native = { Response, Headers, ReadableStream, TextDecoder, TextEncoder, AbortController };
GlobalRegistrator.register({ url: "http://localhost:3000/" });
Object.assign(globalThis, native);
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
