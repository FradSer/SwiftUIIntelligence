/** The engine as its package ships it. A server without files takes it along as a module of its own. */
export const engineFile = new URL(import.meta.resolve("quickjs-wasi/quickjs.wasm"));
