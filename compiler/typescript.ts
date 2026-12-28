// Offset-preserving TypeScript syntax erasure for LLM-generated <script> blocks and {expr} containers.
// Pure JS inputs never reach this pass; compiler/syntax.ts invokes it only when Acorn rejects the raw input,
// and keeps the result only when Acorn parses strictly better.

const wordStart = /[\p{L}_$]/u;
const wordPart = /[\p{L}\p{N}_$]/u;
const typeModifiers = new Set(["readonly", "override", "public", "private", "protected", "abstract"]);
const declKeywords = new Set(["const", "let", "var", "function", "class", "type", "interface", "enum"]);
const valueKeywords = new Set(["return", "throw", "case", "new", "typeof", "void", "delete", "in", "of", "yield", "await"]);
const beforeNonNull = new Set([")", "]", "}"]);
const afterNonNull = new Set([".", "[", "(", ",", ";", ")", "]", "}", "=", "+", "-", "*", "/", "%", "<", ">", "&", "|", "^", "?", ":", "!"]);

export type Span = readonly [start: number, end: number];

/** Replace non-newline characters inside `spans` with ASCII spaces so AST offsets stay identical. */
export function blank(source: string, spans: readonly Span[]): string {
  if (!spans.length) return source;
  const chars = source.split("");
  for (const [start, end] of spans) {
    const from = Math.max(0, start);
    const to = Math.min(source.length, end);
    for (let at = from; at < to; at++) {
      if (chars[at] !== "\n" && chars[at] !== "\r") chars[at] = " ";
    }
  }
  return chars.join("");
}

/** Skip whitespace and JS comments starting at `at`. */
function skipTrivia(source: string, at: number): number {
  while (at < source.length) {
    const ch = source[at];
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === "\f" || ch === "\v") {
      at++;
    } else if (ch === "/" && source[at + 1] === "/") {
      at += 2;
      while (at < source.length && source[at] !== "\n") at++;
    } else if (ch === "/" && source[at + 1] === "*") {
      const end = source.indexOf("*/", at + 2);
      at = end < 0 ? source.length : end + 2;
    } else {
      break;
    }
  }
  return at;
}

/** Read an identifier starting at `at`, or return `undefined`. */
function readIdent(source: string, at: number): { word: string; end: number } | undefined {
  if (at >= source.length || !wordStart.test(source[at] ?? "")) return;
  let end = at + 1;
  while (end < source.length && wordPart.test(source[end] ?? "")) end++;
  return { word: source.slice(at, end), end };
}

/** Skip a quoted string or template literal (including nested `${...}` expressions). */
function skipString(source: string, at: number): number {
  const quote = source[at];
  at++;
  while (at < source.length) {
    const ch = source[at];
    if (ch === "\\") {
      at += 2;
      continue;
    }
    if (ch === quote) return at + 1;
    if (quote === "`" && ch === "$" && source[at + 1] === "{") {
      at = skipBalanced(source, at + 1, "{", "}");
      continue;
    }
    at++;
  }
  return at;
}

/** Skip balanced delimiters (`()`, `[]`, `{}`, `<>`) while ignoring strings and comments. */
function skipBalanced(source: string, at: number, open: string, close: string): number {
  let depth = 0;
  while (at < source.length) {
    const ch = source[at];
    if (ch === "'" || ch === '"' || ch === "`") {
      at = skipString(source, at);
      continue;
    }
    if (ch === "/" && source[at + 1] === "/") {
      at += 2;
      while (at < source.length && source[at] !== "\n") at++;
      continue;
    }
    if (ch === "/" && source[at + 1] === "*") {
      const end = source.indexOf("*/", at + 2);
      at = end < 0 ? source.length : end + 2;
      continue;
    }
    if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) return at + 1;
    }
    at++;
  }
  return at;
}

/** Skip balanced generic angle brackets `<...>` if they look like TypeScript type params/args. */
function skipGenerics(source: string, at: number): number | undefined {
  if (source[at] !== "<") return;
  let depth = 0;
  let cursor = at;
  let parenDepth = 0;
  let bracketDepth = 0;
  let braceDepth = 0;
  while (cursor < source.length) {
    const ch = source[cursor];
    if (ch === "'" || ch === '"' || ch === "`") {
      cursor = skipString(source, cursor);
      continue;
    }
    if (ch === "/" && source[cursor + 1] === "/") return;
    if (ch === "/" && source[cursor + 1] === "*") {
      const end = source.indexOf("*/", cursor + 2);
      if (end < 0) return;
      cursor = end + 2;
      continue;
    }
    // Reject obvious comparisons or JSX tags.
    if (ch === ";" || (ch === "\n" && source.slice(at, cursor).length > 300)) return;
    if (ch === "(") parenDepth++;
    else if (ch === ")") parenDepth--;
    else if (ch === "[") bracketDepth++;
    else if (ch === "]") bracketDepth--;
    else if (ch === "{") braceDepth++;
    else if (ch === "}") braceDepth--;
    else if (ch === "<" && !parenDepth && !bracketDepth && !braceDepth) {
      // `<<` or `<=` are operators, not generics.
      if (source[cursor + 1] === "<" || source[cursor + 1] === "=") return;
      depth++;
    } else if (ch === ">" && !parenDepth && !bracketDepth && !braceDepth) {
      // Ignore `=>` inside function type literals like `<(x: number) => void>`.
      if (source[cursor - 1] === "=") {
        cursor++;
        continue;
      }
      depth--;
      if (depth === 0) return cursor + 1;
    }
    cursor++;
  }
  return;
}

/** Skip a TypeScript type expression until one of the caller's delimiter characters at depth 0. */
function skipType(source: string, at: number, stop: ReadonlySet<string>, allowArrow = false): number {
  let paren = 0;
  let bracket = 0;
  let brace = 0;
  let angle = 0;
  let cursor = skipTrivia(source, at);
  let lastWord = "";
  let lineStart = false;
  while (cursor < source.length) {
    const ch = source[cursor] ?? "";
    if (ch === " " || ch === "\t" || ch === "\r" || ch === "\f" || ch === "\v") {
      cursor++;
      continue;
    }
    if (ch === "\n") {
      lineStart = true;
      cursor++;
      continue;
    }
    if (ch === "/" && source[cursor + 1] === "/") {
      cursor += 2;
      while (cursor < source.length && source[cursor] !== "\n") cursor++;
      lineStart = true;
      continue;
    }
    if (ch === "/" && source[cursor + 1] === "*") {
      const end = source.indexOf("*/", cursor + 2);
      cursor = end < 0 ? source.length : end + 2;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      cursor = skipString(source, cursor);
      lastWord = "literal";
      lineStart = false;
      continue;
    }
    const atTop = paren === 0 && bracket === 0 && brace === 0 && angle === 0;
    if (atTop) {
      if (ch === "=" && source[cursor + 1] === ">") {
        if (allowArrow) return cursor;
      } else if (stop.has(ch)) {
        return cursor;
      }
      if (lineStart && lastWord && !/^[|&?:,(\[<{]$/.test(lastWord)) {
        // ASI boundary when the next line starts a new value/statement (not `| Foo` or `& Bar`).
        if (ch !== "|" && ch !== "&" && ch !== "?" && ch !== ":" && ch !== "." && ch !== "[" && ch !== "<") {
          return cursor;
        }
      }
    }
    if (ch === "(") paren++;
    else if (ch === ")") paren = Math.max(0, paren - 1);
    else if (ch === "[") bracket++;
    else if (ch === "]") bracket = Math.max(0, bracket - 1);
    else if (ch === "{") brace++;
    else if (ch === "}") brace = Math.max(0, brace - 1);
    else if (ch === "<") angle++;
    else if (ch === ">") {
      if (source[cursor - 1] !== "=") angle = Math.max(0, angle - 1);
    }
    const ident = readIdent(source, cursor);
    if (ident) {
      lastWord = ident.word;
      cursor = ident.end;
    } else {
      lastWord = ch;
      cursor++;
    }
    lineStart = false;
  }
  return cursor;
}

/** Check whether `source[at]` is the opening `(` of a function/arrow parameter list and find its matching `)`. */
function skipReturnType(source: string, colonAt: number, allowArrow: boolean): number {
  let end = skipType(source, colonAt + 1, new Set(["{", ";", ",", ")", "]", "}"]), allowArrow);
  // Handle arrow return type literals / type predicates such as `(r): r is { v: number } => ...`
  // or `(x: number): { a: number } => ({ a: x })`.
  while (allowArrow) {
    const after = skipTrivia(source, end);
    if (source[after] !== "{") break;
    const close = skipBalanced(source, after, "{", "}");
    const afterBrace = skipTrivia(source, close);
    if (source.startsWith("=>", afterBrace) || source[afterBrace] === "|" || source[afterBrace] === "&" || source[afterBrace] === "[") {
      end = skipType(source, close, new Set(["{", ";", ",", ")", "]", "}"]), true);
    } else {
      break;
    }
  }
  return end;
}

function parameterListEnd(source: string, openParen: number): number | undefined {
  if (source[openParen] !== "(") return;
  const close = skipBalanced(source, openParen, "(", ")");
  if (close <= openParen || source[close - 1] !== ")") return;
  let after = skipTrivia(source, close);
  if (source[after] === ":") {
    after = skipReturnType(source, after, true);
    after = skipTrivia(source, after);
  }
  if (source.startsWith("=>", after) || source[after] === "{") return close;
  return;
}

const varStop = new Set(["=", ",", ";", ")"]);
const paramStop = new Set([",", "=", ")"]);
const exprStop = new Set([",", ";", ")", "]", "}", "?", ":", "+", "-", "*", "/", "%", "&", "|", "^", "<", ">", "="]);

/** Blank a parameter list's `: Type` and optional `?` markers in place. */
function eraseParamAnnotations(source: string, openParen: number, closeParen: number, spans: Span[]) {
  let cursor = openParen + 1;
  let depth = 0;
  let expectParam = true;
  let inPattern = 0;
  while (cursor < closeParen - 1) {
    cursor = skipTrivia(source, cursor);
    if (cursor >= closeParen - 1) break;
    const ch = source[cursor] ?? "";
    if (ch === "'" || ch === '"' || ch === "`") {
      cursor = skipString(source, cursor);
      continue;
    }
    if (expectParam && depth === 0) {
      if (ch === ".") {
        if (source.startsWith("...", cursor)) cursor += 3;
        else cursor++;
        continue;
      }
      if (ch === "{" || ch === "[") {
        const close = skipBalanced(source, cursor, ch, ch === "{" ? "}" : "]");
        const after = skipTrivia(source, close);
        if (source[after] === ":") {
          const end = skipType(source, after + 1, paramStop, true);
          spans.push([after, end]);
          cursor = end;
        } else {
          cursor = close;
        }
        expectParam = false;
        continue;
      }
      const ident = readIdent(source, cursor);
      if (ident) {
        if (typeModifiers.has(ident.word)) {
          const next = skipTrivia(source, ident.end);
          if (readIdent(source, next)) {
            spans.push([cursor, next]);
            cursor = next;
            continue;
          }
        }
        let after = skipTrivia(source, ident.end);
        if (source[after] === "?" && source[after + 1] !== "." && source[after + 1] !== "?") {
          spans.push([after, after + 1]);
          after = skipTrivia(source, after + 1);
        }
        if (source[after] === ":") {
          const end = skipType(source, after + 1, paramStop, true);
          spans.push([after, end]);
          cursor = end;
        } else {
          cursor = ident.end;
        }
        expectParam = false;
        continue;
      }
    }
    if (ch === "(" || ch === "[" || ch === "{") {
      if (ch === "{" || ch === "[") inPattern++;
      depth++;
    } else if (ch === ")" || ch === "]" || ch === "}") {
      if (inPattern > 0 && (ch === "}" || ch === "]")) inPattern--;
      depth = Math.max(0, depth - 1);
    } else if (ch === "," && depth === 0) {
      expectParam = true;
    }
    cursor++;
  }
}

/**
 * Strip common TypeScript constructs into same-length spaces.
 * Handles: `import type`, `export type`, `interface`, `type` aliases, `declare`, variable/parameter/return type
 * annotations, optional parameter `?`, generic type arguments/params on calls/new/functions/arrows,
 * `as Type`, `satisfies Type`, and non-null `!`.
 */
export function stripTypeScript(source: string): string {
  const spans: Span[] = [];
  let cursor = 0;
  let atStatementStart = true;
  let prevToken = "";
  let prevChar = "";
  let braceDepth = 0;
  let parenDepth = 0;
  let bracketDepth = 0;
  const classBraceDepths: number[] = [];
  let pendingClassBody = false;
  const expectVarStack: { brace: number; paren: number; bracket: number }[] = [];

  while (cursor < source.length) {
    const triviaEnd = skipTrivia(source, cursor);
    if (triviaEnd > cursor) {
      if (source.slice(cursor, triviaEnd).includes("\n")) {
        const canStartMember =
          classBraceDepths.at(-1) === braceDepth &&
          parenDepth === 0 &&
          bracketDepth === 0 &&
          !/[=?:+\-*/%&|^,!~<.([]/.test(prevChar) &&
          !(prevChar === ">" && source[cursor - 2] === "=");
        if (/[;{}]/.test(prevChar) || prevChar === "" || canStartMember) atStatementStart = true;
      }
      cursor = triviaEnd;
      continue;
    }
    const ch = source[cursor] ?? "";
    if (ch === "'" || ch === '"' || ch === "`") {
      cursor = skipString(source, cursor);
      prevToken = "literal";
      prevChar = '"';
      atStatementStart = false;
      continue;
    }
    // Treat numeric literals as value tokens so following `/` is always division, never a regex start.
    if (/[0-9]/.test(ch)) {
      let end = cursor + 1;
      while (end < source.length) {
        const c = source[end] ?? "";
        if ((c === "e" || c === "E") && (source[end + 1] === "+" || source[end + 1] === "-")) {
          end += 2;
          continue;
        }
        if (/[0-9a-fA-FxXoObBn._]/.test(c)) {
          end++;
          continue;
        }
        break;
      }
      cursor = end;
      prevToken = "number";
      prevChar = source[end - 1] ?? "0";
      atStatementStart = false;
      continue;
    }
    // Heuristic regex literal skip when `/` starts an expression (never after `)`, `]`, `}`, `<`, or numbers).
    if (
      ch === "/" &&
      (prevChar === "" ||
        valueKeywords.has(prevToken) ||
        /[=([,{;:!?&|+\-*%^~]/.test(prevChar))
    ) {
      let end = cursor + 1;
      let inClass = false;
      let closed = false;
      while (end < source.length && source[end] !== "\n") {
        const c = source[end];
        if (c === "\\") {
          end += 2;
          continue;
        }
        if (c === "[") inClass = true;
        else if (c === "]") inClass = false;
        else if (c === "/" && !inClass) {
          end++;
          while (end < source.length && /[a-z]/i.test(source[end] ?? "")) end++;
          closed = true;
          break;
        }
        end++;
      }
      if (closed) {
        cursor = end;
        prevToken = "regex";
        prevChar = "/";
        atStatementStart = false;
        continue;
      }
    }

    const ident = readIdent(source, cursor);
    if (ident) {
      const { word, end: wordEnd } = ident;
      const after = skipTrivia(source, wordEnd);

      // `export type Foo = ...` or `export interface Foo { ... }`
      if (atStatementStart && word === "export") {
        const next = readIdent(source, after);
        if (next && (next.word === "type" || next.word === "interface")) {
          const afterNext = skipTrivia(source, next.end);
          if (next.word === "interface" || source[afterNext] === "{" || readIdent(source, afterNext)) {
            const stmtEnd =
              next.word === "interface"
                ? skipInterface(source, next.end)
                : source[afterNext] === "{"
                  ? skipExportType(source, afterNext)
                  : skipTypeAlias(source, next.end);
            if (stmtEnd !== undefined) {
              spans.push([cursor, stmtEnd]);
              cursor = stmtEnd;
              atStatementStart = true;
              prevToken = "";
              prevChar = ";";
              continue;
            }
          }
        }
      }

      // `import type ...;`
      if (atStatementStart && word === "import") {
        const next = readIdent(source, after);
        if (next && next.word === "type") {
          const semi = skipImportType(source, cursor);
          spans.push([cursor, semi]);
          cursor = semi;
          atStatementStart = true;
          prevToken = "";
          prevChar = ";";
          continue;
        }
      }

      // `declare const|let|var|function|class|type|interface ...`
      if (atStatementStart && word === "declare") {
        const next = readIdent(source, after);
        if (next && declKeywords.has(next.word)) {
          const stmtEnd = skipDeclaration(source, next.word, next.end);
          spans.push([cursor, stmtEnd]);
          cursor = stmtEnd;
          atStatementStart = true;
          prevToken = "";
          prevChar = ";";
          continue;
        }
      }

      // `interface Foo { ... }`
      if (atStatementStart && word === "interface") {
        const stmtEnd = skipInterface(source, wordEnd);
        if (stmtEnd !== undefined) {
          spans.push([cursor, stmtEnd]);
          cursor = stmtEnd;
          atStatementStart = true;
          prevToken = "";
          prevChar = ";";
          continue;
        }
      }

      // `type Foo<T> = ...`
      if (atStatementStart && word === "type") {
        const stmtEnd = skipTypeAlias(source, wordEnd);
        if (stmtEnd !== undefined) {
          spans.push([cursor, stmtEnd]);
          cursor = stmtEnd;
          atStatementStart = true;
          prevToken = "";
          prevChar = ";";
          continue;
        }
      }

      // `class Foo { public value: number = 5; private label: string = "ok"; }`
      if (word === "class" && prevChar !== ".") {
        pendingClassBody = true;
      }

      // Class field visibility/readonly modifiers and bare field type annotations.
      if (classBraceDepths.length > 0 && classBraceDepths.at(-1) === braceDepth && atStatementStart) {
        if (typeModifiers.has(word)) {
          const next = skipTrivia(source, wordEnd);
          const field = readIdent(source, next);
          if (field) {
            spans.push([cursor, next]);
            const afterField = skipTrivia(source, field.end);
            const isStacked =
              source[afterField] !== ":" &&
              (typeModifiers.has(field.word) ||
                field.word === "static" ||
                field.word === "async" ||
                field.word === "get" ||
                field.word === "set");
            if (isStacked) {
              cursor = next;
              prevToken = word;
              prevChar = " ";
              // Keep atStatementStart = true so chained modifiers and `: Type` are processed next.
              continue;
            }
            let fieldAfter = afterField;
            if (
              (source[fieldAfter] === "?" || source[fieldAfter] === "!") &&
              source[fieldAfter + 1] !== "." &&
              source[fieldAfter + 1] !== "="
            ) {
              spans.push([fieldAfter, fieldAfter + 1]);
              fieldAfter = skipTrivia(source, fieldAfter + 1);
            }
            if (source[fieldAfter] === ":") {
              const typeEnd = skipType(source, fieldAfter + 1, new Set(["=", ";", "}"]), false);
              spans.push([fieldAfter, typeEnd]);
              cursor = typeEnd;
            } else {
              cursor = next;
            }
            atStatementStart = false;
            prevToken = word;
            prevChar = " ";
            continue;
          }
        } else if (word === "static") {
          prevToken = word;
          prevChar = "c";
          cursor = wordEnd;
          continue;
        } else if (word !== "get" && word !== "set" && word !== "async" && word !== "constructor") {
          let fieldAfter = skipTrivia(source, wordEnd);
          let optAt: number | undefined;
          if (
            (source[fieldAfter] === "?" || source[fieldAfter] === "!") &&
            source[fieldAfter + 1] !== "." &&
            source[fieldAfter + 1] !== "="
          ) {
            optAt = fieldAfter;
            fieldAfter = skipTrivia(source, fieldAfter + 1);
          }
          if (source[fieldAfter] === ":") {
            if (optAt !== undefined) spans.push([optAt, optAt + 1]);
            const typeEnd = skipType(source, fieldAfter + 1, new Set(["=", ";", "}"]), false);
            spans.push([fieldAfter, typeEnd]);
            cursor = typeEnd;
            atStatementStart = false;
            prevToken = word;
            prevChar = " ";
            continue;
          }
          if (
            optAt !== undefined &&
            (source[fieldAfter] === "=" ||
              source[fieldAfter] === ";" ||
              source[fieldAfter] === "}" ||
              source[fieldAfter] === "\n")
          ) {
            spans.push([optAt, optAt + 1]);
            cursor = fieldAfter;
            atStatementStart = false;
            prevToken = word;
            prevChar = " ";
            continue;
          }
        }
      }

      // `const x: Type = ...`, `let [a, b]: [number, string] = ...`
      if ((word === "const" || word === "let" || word === "var") && prevChar !== ".") {
        const varEnd = eraseVarDeclarationTypes(source, wordEnd, spans);
        prevToken = word;
        prevChar = word[word.length - 1] ?? "";
        atStatementStart = false;
        expectVarStack.push({ brace: braceDepth, paren: parenDepth, bracket: bracketDepth });
        cursor = varEnd;
        continue;
      }

      // `function foo<T>(a: number): string { ... }`
      if (word === "function" && prevChar !== ".") {
        let next = after;
        if (source[next] === "*") next = skipTrivia(source, next + 1);
        const fnName = readIdent(source, next);
        if (fnName) next = skipTrivia(source, fnName.end);
        const genEnd = skipGenerics(source, next);
        if (genEnd !== undefined) {
          spans.push([next, genEnd]);
          next = skipTrivia(source, genEnd);
        }
        if (source[next] === "(") {
          const close = skipBalanced(source, next, "(", ")");
          eraseParamAnnotations(source, next, close, spans);
          let ret = skipTrivia(source, close);
          if (source[ret] === ":") {
            const retEnd = skipType(source, ret + 1, new Set(["{"]), false);
            spans.push([ret, retEnd]);
            ret = retEnd;
          }
          cursor = close;
          prevToken = ")";
          prevChar = ")";
          atStatementStart = false;
          continue;
        }
      }

      // `expr as Type` / `expr satisfies Type`
      if (
        (word === "as" || word === "satisfies") &&
        prevChar !== "." &&
        prevChar !== "{" &&
        prevChar !== "," &&
        (prevToken !== "" || prevChar === "]" || prevChar === ")") &&
        !valueKeywords.has(prevToken) &&
        source[after] !== ":" &&
        source[after] !== "=" &&
        source[after] !== "("
      ) {
        // Avoid rewriting property/variable uses such as `let as = 1` or `as + 1`.
        const nextIsType =
          wordStart.test(source[after] ?? "") ||
          source[after] === "{" ||
          source[after] === "[" ||
          source[after] === "(" ||
          source[after] === "'" ||
          source[after] === '"' ||
          source[after] === "`";
        if (nextIsType) {
          const typeEnd = skipType(source, after, exprStop, true);
          spans.push([cursor, typeEnd]);
          cursor = typeEnd;
          continue;
        }
      }

      // Generic call args: `new Map<string, number>()`, `useState<Item[]>([])`, `fn<number>(x)`
      if (source[after] === "<" && prevChar !== "<" && word !== "return" && word !== "if" && word !== "for") {
        const genEnd = skipGenerics(source, after);
        if (genEnd !== undefined) {
          const afterGen = skipTrivia(source, genEnd);
          if (source[afterGen] === "(") {
            spans.push([after, genEnd]);
            cursor = genEnd;
            prevToken = word;
            prevChar = word[word.length - 1] ?? "";
            atStatementStart = false;
            continue;
          }
        }
      }

      prevToken = word;
      prevChar = word[word.length - 1] ?? "";
      atStatementStart = false;
      cursor = wordEnd;
      continue;
    }

    // Generic arrow: `<T,>(x: T) => ...` or `<T>(x: T) => ...`
    if (
      ch === "<" &&
      (prevChar === "=" || prevChar === "(" || prevChar === "," || prevChar === ":" || prevToken === "return")
    ) {
      const genEnd = skipGenerics(source, cursor);
      if (genEnd !== undefined) {
        const afterGen = skipTrivia(source, genEnd);
        if (source[afterGen] === "(" && parameterListEnd(source, afterGen) !== undefined) {
          spans.push([cursor, genEnd]);
          cursor = genEnd;
          continue;
        }
      }
    }

    // Arrow/function parameter list `(a: number, b?: string): Ret => ...`
    if (ch === "(") {
      const close = parameterListEnd(source, cursor);
      if (close !== undefined) {
        eraseParamAnnotations(source, cursor, close, spans);
        const afterClose = skipTrivia(source, close);
        if (source[afterClose] === ":") {
          const retEnd = skipReturnType(source, afterClose, true);
          spans.push([afterClose, retEnd]);
        }
      }
    }

    // Postfix non-null assertion `expr!`
    if (
      ch === "!" &&
      source[cursor + 1] !== "=" &&
      (prevToken === "regex" ||
        prevToken === "literal" ||
        (prevToken !== "" && wordPart.test(prevChar) && !valueKeywords.has(prevToken)) ||
        beforeNonNull.has(prevChar))
    ) {
      const after = skipTrivia(source, cursor + 1);
      const next = source[after] ?? "";
      if (after >= source.length || afterNonNull.has(next) || source.startsWith("?.", after)) {
        spans.push([cursor, cursor + 1]);
        cursor++;
        continue;
      }
    }

    if (ch === "(") parenDepth++;
    else if (ch === ")") parenDepth = Math.max(0, parenDepth - 1);
    else if (ch === "[") bracketDepth++;
    else if (ch === "]") bracketDepth = Math.max(0, bracketDepth - 1);
    else if (ch === "{") {
      braceDepth++;
      if (pendingClassBody) {
        classBraceDepths.push(braceDepth);
        pendingClassBody = false;
      }
      if (classBraceDepths.at(-1) === braceDepth) atStatementStart = true;
    } else if (ch === "}") {
      if (classBraceDepths.at(-1) === braceDepth) classBraceDepths.pop();
      braceDepth = Math.max(0, braceDepth - 1);
      while (expectVarStack.length && (expectVarStack.at(-1)?.brace ?? 0) > braceDepth) expectVarStack.pop();
      atStatementStart = true;
    } else if (ch === ",") {
      const top = expectVarStack.at(-1);
      if (top && top.brace === braceDepth && top.paren === parenDepth && top.bracket === bracketDepth) {
        const nextEnd = eraseVarDeclarationTypes(source, cursor + 1, spans);
        prevToken = "";
        prevChar = ch;
        atStatementStart = false;
        cursor = nextEnd > cursor + 1 ? nextEnd : cursor + 1;
        continue;
      }
    } else if (ch === ";") {
      while (expectVarStack.length) {
        const top = expectVarStack.at(-1);
        if (!top || top.brace !== braceDepth || top.paren !== parenDepth || top.bracket !== bracketDepth) break;
        expectVarStack.pop();
      }
      atStatementStart = true;
    } else {
      atStatementStart = false;
    }

    prevToken = "";
    prevChar = ch;
    cursor++;
  }

  return blank(source, spans);
}

/** Erase variable declaration type annotations across comma-separated declarators (`const a: T = 1, b: U = 2`). */
function eraseVarDeclarationTypes(source: string, from: number, spans: Span[]): number {
  let cursor = skipTrivia(source, from);
  let firstEnd: number | undefined;
  while (cursor < source.length) {
    const ch = source[cursor] ?? "";
    let after = cursor;
    if (ch === "{" || ch === "[") {
      const close = skipBalanced(source, cursor, ch, ch === "{" ? "}" : "]");
      after = skipTrivia(source, close);
    } else {
      const ident = readIdent(source, cursor);
      if (!ident) break;
      after = skipTrivia(source, ident.end);
      if (source[after] === "!" && source[after + 1] !== "=") {
        spans.push([after, after + 1]);
        after = skipTrivia(source, after + 1);
      }
    }
    if (source[after] === ":") {
      const end = skipType(source, after + 1, varStop, false);
      spans.push([after, end]);
      firstEnd ??= after;
      after = skipTrivia(source, end);
    }
    if (source[after] === "=") {
      // Skip initializer until `,` or `;` at depth 0 (preserving nested calls/arrows for main loop).
      return firstEnd ?? from;
    }
    if (source[after] === ",") {
      cursor = skipTrivia(source, after + 1);
      continue;
    }
    break;
  }
  return firstEnd ?? from;
}

function skipInterface(source: string, afterKeyword: number): number | undefined {
  let cursor = skipTrivia(source, afterKeyword);
  const name = readIdent(source, cursor);
  if (!name) return;
  cursor = skipTrivia(source, name.end);
  const gen = skipGenerics(source, cursor);
  if (gen !== undefined) cursor = skipTrivia(source, gen);
  const ext = readIdent(source, cursor);
  if (ext?.word === "extends") {
    cursor = skipType(source, ext.end, new Set(["{"]), false);
  }
  if (source[cursor] !== "{") return;
  return skipBalanced(source, cursor, "{", "}");
}

function skipTypeAlias(source: string, afterKeyword: number): number | undefined {
  let cursor = skipTrivia(source, afterKeyword);
  const name = readIdent(source, cursor);
  if (!name) return;
  cursor = skipTrivia(source, name.end);
  const gen = skipGenerics(source, cursor);
  if (gen !== undefined) cursor = skipTrivia(source, gen);
  if (source[cursor] !== "=" || source[cursor + 1] === ">") return;
  cursor = skipType(source, cursor + 1, new Set([";"]), false);
  if (source[cursor] === ";") cursor++;
  return cursor;
}

function skipExportType(source: string, openBrace: number): number {
  let cursor = skipBalanced(source, openBrace, "{", "}");
  const after = skipTrivia(source, cursor);
  const from = readIdent(source, after);
  if (from?.word === "from") {
    const quote = skipTrivia(source, from.end);
    if (source[quote] === "'" || source[quote] === '"') cursor = skipString(source, quote);
  }
  const end = skipTrivia(source, cursor);
  return source[end] === ";" ? end + 1 : cursor;
}

function skipImportType(source: string, start: number): number {
  let cursor = start;
  while (cursor < source.length) {
    const ch = source[cursor] ?? "";
    if (ch === "'" || ch === '"') {
      cursor = skipString(source, cursor);
      const end = skipTrivia(source, cursor);
      return source[end] === ";" ? end + 1 : cursor;
    }
    if (ch === ";") return cursor + 1;
    if (ch === "\n") return cursor;
    cursor++;
  }
  return cursor;
}

function skipDeclaration(source: string, kind: string, afterKind: number): number {
  if (kind === "interface") return skipInterface(source, afterKind) ?? afterKind;
  if (kind === "type") return skipTypeAlias(source, afterKind) ?? afterKind;
  let cursor = afterKind;
  let paren = 0;
  let bracket = 0;
  let brace = 0;
  while (cursor < source.length) {
    const ch = source[cursor] ?? "";
    if (ch === "'" || ch === '"' || ch === "`") {
      cursor = skipString(source, cursor);
      continue;
    }
    if (ch === "(") paren++;
    else if (ch === ")") paren = Math.max(0, paren - 1);
    else if (ch === "[") bracket++;
    else if (ch === "]") bracket = Math.max(0, bracket - 1);
    else if (ch === "{") brace++;
    else if (ch === "}") {
      brace = Math.max(0, brace - 1);
      if (!paren && !bracket && !brace) return cursor + 1;
    } else if (!paren && !bracket && !brace && (ch === ";" || ch === "\n")) {
      return ch === ";" ? cursor + 1 : cursor;
    }
    cursor++;
  }
  return cursor;
}
