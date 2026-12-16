import assert from "node:assert/strict";
import { test } from "node:test";

import { extract } from "./extract.ts";

test("static resolution uses only committed paths and project metadata", () => {
  const code = [
    'import {a} from "@lib/util";',
    'export * from "./dir";',
    'import "pkg/core";',
    'import "./ambiguous";',
    'import "../../escape";',
    'import "missing";',
    'import "./entry.js";',
    'import "lib/util";',
    'import("dynamic");',
    "export class Sample { run() {} }",
    "function named() {}",
    "export {named};",
  ].join("\n");
  const inputs = new Map([
    ["src/main.ts", code],
    ["src/dir/index.ts", ""],
    ["src/entry.ts", ""],
    ["src/ambiguous.ts", ""],
    ["src/ambiguous.js", ""],
    ["lib/util.ts", "export const a=0;"],
    [
      "tsconfig.json",
      '{// aliases\n"compilerOptions":{"baseUrl":".","paths":{"@lib/*":["lib/*"]}}}',
    ],
    [
      "package.json",
      '{"main":"./src/main.ts","exports":{".":{"import":"./lib/util.ts"}},"bin":{"demo":"src/entry.ts"},"dependencies":{"pkg":"*"}}',
    ],
  ]);
  const files = extract(inputs);
  const file = files[0];
  assert.deepEqual(
    files.filter((item) => item.entry).map((item) => item.path),
    ["src/main.ts", "src/entry.ts", "lib/util.ts"],
  );
  assert.deepEqual(
    file?.dependencies.map((edge) => [edge.line, edge.kind, edge.target ?? edge.status]),
    [
      [1, "import", "lib/util.ts"],
      [2, "reexport", "src/dir/index.ts"],
      [3, "import", "external"],
      [4, "import", "unresolved"],
      [5, "import", "outside"],
      [6, "import", "unresolved"],
      [7, "import", "src/entry.ts"],
      [8, "import", "lib/util.ts"],
    ],
  );
  assert.deepEqual(
    file.symbols.map((item) => [item.name, item.startLine, item.exported]),
    [
      ["Sample", 10, true],
      ["run", 10, false],
      ["named", 11, true],
    ],
  );
});

test("chunks keep exact line citations and bound oversized sections without breaking Unicode", () => {
  const text = [
    "# Plan",
    "body",
    "~~~",
    "# code",
    "~~~",
    "## Details",
    ...Array.from({ length: 200 }, (_, i) => "word ".repeat(9) + i),
  ].join("\n");
  const [docs, long, code] = extract(
    new Map([
      ["a.md", text],
      ["b.md", "a" + "🚀".repeat(2000)],
      ["c.ts", "function a(){}\nfunction a(){}"],
    ]),
  );
  assert.ok(docs && long && code);
  assert.equal(docs.passages[0]?.endLine, 5);
  assert.ok(docs.passages.length > 3);
  for (const part of docs.passages) {
    assert.equal(
      part.text,
      text
        .split("\n")
        .slice(part.startLine - 1, part.endLine)
        .join("\n"),
    );
    assert.ok(part.text.length <= 3200);
  }
  assert.equal(
    long.passages.map((part) => Buffer.from(part.text).toString()).join(""),
    "a" + "🚀".repeat(2000),
  );
  assert.equal(code.symbols.length, 2);
});

test("a final line terminator does not create an extra source line", () => {
  const line = "export const value=1;";
  const [lf, crlf, plain, empty, blank] = extract(
    new Map([
      ["a.ts", line + "\n"],
      ["b.ts", line + "\r\n"],
      ["c.ts", line],
      ["empty.md", ""],
      ["blank.md", "hello\n\n"],
    ]),
  );
  for (const file of [lf, crlf, plain]) {
    const part = file?.passages[0];
    assert.ok(part);
    assert.deepEqual([part.startLine, part.endLine, part.text], [1, 1, line]);
  }
  assert.deepEqual(empty?.passages, []);
  assert.equal(blank?.passages[0]?.endLine, 2);
});
