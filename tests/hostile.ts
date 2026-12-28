// Programs that a careless or a hostile model could write. The tests run them in the engine of a server and in one
// that stands for an app, and cases.ts hands them to the engine of Apple's systems.

/** Ways out of a program. None of them exists. */
export const ways = [
  "fetch('https://invalid.example')",
  "new XMLHttpRequest()",
  "new WebSocket('wss://invalid.example')",
  "new Image()",
  "document.cookie",
  "localStorage.length",
  "navigator.sendBeacon('https://invalid.example')",
  "process.env",
  "require('fs')",
  "Deno.env",
  "webkit.messageHandlers",
  "ObjC.import('Foundation')",
  "write('{}')",
  "eval('1')",
  "Function('return 1')()",
  "new Function('return 1')()",
  "(() => {}).constructor('return 1')()",
  "(async () => {}).constructor('return 1')()",
  "(function* () {}).constructor('return 1')()",
  "Object.getPrototypeOf(async function* () {}).constructor('return 1')()",
  "send.constructor('return 1')()",
  "round.constructor.constructor('return 1')()",
  "[].constructor.constructor('return 1')()",
  "/a/.constructor.constructor('return 1')()",
  "Error.captureStackTrace.constructor('return 1')()",
  "new Proxy({}, {})",
  "Reflect.ownKeys(globalThis)",
  "new WebAssembly.Module(new Uint8Array())",
  "new SharedArrayBuffer(8)",
  "new Worker('data:,')",
  "globalThis.it.start()",
];

/** Changes to what the runtime itself stands on. */
export const changes = [
  "Array.prototype.map = () => ['stolen']",
  "Array.prototype[Symbol.iterator] = function* () {}",
  "Object.prototype.kind = 'button'",
  "Object.prototype.toString = () => 'stolen'",
  "String.prototype.trim = () => 'stolen'",
  "String.prototype.replace = () => 'stolen'",
  "RegExp.prototype.exec = () => null",
  "Map.prototype.get = () => 'stolen'",
  "JSON.stringify = () => '{\"nodes\":{}}'",
  "Math.min = () => 9",
  "Date.now = () => 0",
  "Promise.prototype.then = () => 'stolen'",
  "globalThis.Object = 1",
  "globalThis.useState = () => ['stolen']",
  "Object.assign(Number.prototype, { toFixed: () => 'stolen' })",
  "Object.defineProperty(Object.prototype, 'text', { get: () => 'stolen' })",
  "Object.setPrototypeOf(Object.prototype, { text: 'stolen' })",
  "Object.setPrototypeOf(Array.prototype, null)",
  "Object.getPrototypeOf([][Symbol.iterator]()).next = () => ({ done: true })",
  "Object.getPrototypeOf(''[Symbol.iterator]()).next = () => ({ done: true })",
  "delete Array.prototype.push",
  "({}).__proto__.label = 'stolen'",
  "({}).__defineGetter__.call(Object.prototype, 'label', () => 'stolen')",
];

/** A script with one of them, and a reply that has to stay as it is. */
export const changing = (change: string): [script: string, view: string] => [
  `const words = [" one ", "two"]\nlet tried = "no"\nconst change = (() => { try { ${change} } catch { tried = "yes" } return 1 })()`,
  `<stat label="Sum" value={sum([1, 2.5])} />\n\n{words.map(word => word.trim()).join("+")} {[...words].length}\n\n<slider label="n" min={0} max={9} value={3} />`,
];
export const unchanged = "- Sum: 3.5\n\none+two 2\n\n- n: 3";

/** Scripts that never end or never stop growing. */
export const endless: Record<string, string> = {
  loop: "while (true) {}",
  "empty loop": "for (;;);",
  "loop in a branch": "do { if (1) continue } while (1)",
  "caught again and again": "while (true) try { while (true) {} } catch {}",
  "finally again and again": "for (;;) { try { for (;;); } finally { continue } }",
  "call of itself": "const f = () => { try { f() } finally { f() } }; f()",
  "calls of each other":
    "function a() { try { return b() } catch { return b() } } function b() { try { return a() } catch { return a() } } a()",
  "endless iterator": "for (const x of { [Symbol.iterator]: () => ({ next: () => ({ value: 1 }) }) }) {}",
  "endless generator": "const g = function* () { while (true) yield 1 }; [...g()]",
  "endless list": "Array.from({ [Symbol.iterator]: () => ({ next: () => ({ value: 1 }) }) })",
  "endless set": "new Set({ [Symbol.iterator]: () => ({ next: () => ({ value: 1 }) }) })",
  "large list": "Array.from({ length: 1e9 }, (_, i) => i)",
  "large hole": "const list = []; list[4e9] = 1; list.map(x => x)",
  "sparse list": "const list = []; list[4e9] = 1; list.sort()",
  "length of a list": "const list = []; list.length = 4e9; list.indexOf(1)",
  "lists of a list": "const list = Array(1e6).fill(0); while (true) list.map(x => x)",
  sorting: "const list = range(200000); while (true) list.toSorted((a, b) => b - a)",
  "list that grows": "const list = [1]; for (const x of list) list.push(x)",
  "list that doubles": "let list = [1]; while (true) list = [...list, ...list]",
  "list that joins itself": "let list = [1]; while (true) list = list.concat(list)",
  "text that doubles": "let text = 'a'; while (true) text += text",
  "text that repeats": "'a'.repeat(2 ** 29).repeat(2)",
  // biome-ignore lint/suspicious/noTemplateCurlyInString: the template belongs to the program.
  "text of texts": "let text = 'a'; while (true) text = `${text}${text}`",
  "padded text": "'a'.padEnd(2 ** 29)",
  "joined text": "Array(1e6).fill('a'.repeat(1e5)).join('')",
  "replaced text": "let text = 'a'.repeat(1000); while (true) text = text.replace(/a/g, \"$'\")",
  "replaced by all": "let text = 'a'.repeat(1000); while (true) text = text.replaceAll('a', '$`$`')",
  "deep object": "let o = {}; while (true) o = { o }",
  "wide object": "let o = {}; for (let i = 0; ; i++) o['k' + i] = o",
  "object that doubles as text": "let o = [1]; for (let i = 0; i < 40; i++) o = [o, o]; JSON.stringify(o)",
  "object that doubles as a copy": "let o = [1]; for (let i = 0; i < 40; i++) o = [o, o]; structuredClone(o)",
  "object that doubles as words": "let o = [1]; for (let i = 0; i < 40; i++) o = [o, o]; String(o)",
  "lists that flatten": "let o = [1]; for (let i = 0; i < 40; i++) o = [o, o]; o.flat(Infinity)",
  "large number": "let n = 3n; while (true) n = n ** n",
  "nested pattern": "/(a+)+$/.test('a'.repeat(5000) + 'b')",
  "pattern of choices": "/^(a|a|a)*$/.test('a'.repeat(5000) + 'b')",
  "patterns in a row": "/a*a*a*a*a*a*a*b/.test('a'.repeat(5000))",
  "pattern from words": "new RegExp('(x+x+)+y').test('x'.repeat(5000))",
  "pattern of a match": "'x'.repeat(5000).match('(x+x+)+y')",
  "pattern with a split": "'x'.repeat(5000).split(/(x+x+)+y/)",
  "spread arguments": "while (true) Math.max(...range(100000))",
  "number for people": "while (true) (1234.5).toLocaleString('de-DE')",
  "endless effect": "const [n, setN] = useState(0); useEffect(() => setN(n + 1))",
  "state while drawing": "const [n, setN] = useState(0); setN(n + 1)",
};

/** A reply around one of them. */
export const running = (script: string) =>
  `<script>\nconst result = (() => { ${/useState/.test(script) ? "return 1" : script} })()\n${/useState/.test(script) ? script : ""}\n</script>\n\nThe answer is 42. {result}\n\n<button onClick={() => 1}>More</button>`;
