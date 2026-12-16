import ts from "typescript";

import { sourcePath } from "../paths.ts";

import { project } from "./resolve.ts";

import type { Project, Resolution } from "./resolve.ts";

export interface Span {
  startLine: number;
  endLine: number;
}
export interface Passage extends Span {
  text: string;
  name: string | null;
}
export interface Definition extends Span {
  name: string;
  kind: string;
  exported: boolean;
}
export interface Dependency extends Resolution {
  line: number;
  kind: "import" | "reexport";
  specifier: string;
}
export interface IndexedFile {
  path: string;
  entry: boolean;
  markdown: boolean;
  passages: Passage[];
  symbols: Definition[];
  dependencies: Dependency[];
}

const MAX_CHARS = 3200;
const OVERLAP = 2;

function splitLine(value: string, line: number, name: string | null, parts: Passage[]): void {
  let offset = 0;
  while (offset < value.length) {
    let end = Math.min(value.length, offset + MAX_CHARS);
    if (
      end < value.length &&
      value.charCodeAt(end - 1) >= 0xd800 &&
      value.charCodeAt(end - 1) <= 0xdbff
    ) {
      end--;
    }
    const piece = {
      startLine: line + 1,
      endLine: line + 1,
      name,
      text: value.slice(offset, end),
    };
    parts.push(piece);
    offset = end;
  }
}

function passages(text: string, sections: Map<number, string | null>): Passage[] {
  // The final line terminator belongs to the last line in the blob.
  const lines = text.replace(/\r?\n$/, "").split("\n");
  const parts: Passage[] = [];
  let name: string | null = null;
  let start = 0;
  let size = 0;
  function emit(end: number): void {
    const body = lines.slice(start, end).join("\n").replace(/\r$/, "");
    if (body.trim()) {
      const part = { startLine: start + 1, endLine: end, name, text: body };
      parts.push(part);
    }
    start = end;
    size = 0;
  }

  for (const [line, value] of lines.entries()) {
    if (sections.has(line)) {
      emit(line);
      name = sections.get(line) ?? null;
    }
    if (value.length > MAX_CHARS) {
      emit(line);
      splitLine(value, line, name, parts);
      start = line + 1;
      continue;
    }
    if (size + value.length > MAX_CHARS) {
      const prior = start;
      emit(line);
      while (start > prior + 1 && line - start < OVERLAP) {
        const length = (lines[start - 1]?.length ?? 0) + 1;
        if (size + length > 256 || size + length + value.length > MAX_CHARS) {
          break;
        }
        size += length;
        start--;
      }
    }
    size += value.length + 1;
  }
  emit(lines.length);
  return parts;
}

function headings(text: string): Map<number, string> {
  const sections = new Map<number, string>();
  let fence: string | undefined;
  for (const [line, value] of text.split("\n").entries()) {
    const delimiter = /^ {0,3}(\x60{3,}|~{3,})/.exec(value)?.[1];
    if (delimiter) {
      if (!fence) {
        fence = delimiter;
      } else if (delimiter.startsWith(fence)) {
        fence = undefined;
      }
    } else if (!fence) {
      const name = /^ {0,3}#{1,6}[ \t]+(.+)/.exec(value)?.[1];
      if (name) {
        sections.set(line, name.trim().slice(0, 256));
      }
    }
  }
  return sections;
}

function declarations(statement: ts.Statement): ts.NamedDeclaration[] {
  if (ts.isVariableStatement(statement)) {
    return [...statement.declarationList.declarations];
  }
  if (
    ts.isFunctionDeclaration(statement) ||
    ts.isClassDeclaration(statement) ||
    ts.isInterfaceDeclaration(statement) ||
    ts.isTypeAliasDeclaration(statement) ||
    ts.isEnumDeclaration(statement) ||
    ts.isModuleDeclaration(statement)
  ) {
    return [statement];
  }
  return [];
}

function recordImport(
  statement: ts.Statement,
  file: IndexedFile,
  line: number,
  context: Project,
  exports: Set<string>,
): void {
  if (ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) {
    const target = statement.moduleSpecifier;
    if (target && ts.isStringLiteral(target)) {
      const specifier = target.text;
      const edge: Dependency = {
        line,
        specifier,
        kind: ts.isImportDeclaration(statement) ? "import" : "reexport",
        ...context.resolve(file.path, specifier),
      };
      file.dependencies.push(edge);
    } else if (
      ts.isExportDeclaration(statement) &&
      statement.exportClause &&
      ts.isNamedExports(statement.exportClause)
    ) {
      for (const item of statement.exportClause.elements) {
        exports.add((item.propertyName ?? item.name).text);
      }
    }
  }
}

function parseCode(file: IndexedFile, text: string, context: Project): Map<number, string | null> {
  const source = ts.createSourceFile(file.path, text, ts.ScriptTarget.Latest);
  const lineAt = (offset: number): number => source.getLineAndCharacterOfPosition(offset).line + 1;
  const sections = new Map<number, string | null>();
  const exports = new Set<string>();
  const topLevelSymbols: Definition[] = [];
  const record = (
    node: ts.NamedDeclaration,
    topLevel: boolean,
    line: number,
    exported: boolean,
  ): void => {
    if (!node.name || (!ts.isIdentifier(node.name) && !ts.isStringLiteral(node.name))) {
      return;
    }
    const name = node.name.text;
    const startLine =
      topLevel && !ts.isVariableDeclaration(node) ? line : lineAt(node.getStart(source));
    const endLine = lineAt(node.end);
    const kind = ts.SyntaxKind[node.kind].replace(/Declaration$/, "").toLowerCase();
    const definition = { name, kind, startLine, endLine, exported: topLevel && exported };
    file.symbols.push(definition);
    if (topLevel) {
      topLevelSymbols.push(definition);
    }
    if (topLevel && !sections.has(line - 1)) {
      sections.set(line - 1, name);
    }
  };
  for (const statement of source.statements) {
    const line = lineAt(statement.getStart(source));
    recordImport(statement, file, line, context, exports);
    const exported =
      ts.canHaveModifiers(statement) &&
      Boolean(ts.getModifiers(statement)?.some((mod) => mod.kind === ts.SyntaxKind.ExportKeyword));
    for (const item of declarations(statement)) {
      record(item, true, line, exported);
      if (ts.isClassDeclaration(item) || ts.isInterfaceDeclaration(item)) {
        for (const member of item.members) {
          record(member, false, line, false);
        }
      }
    }
  }
  for (const symbol of topLevelSymbols) {
    if (exports.has(symbol.name)) {
      symbol.exported = true;
    }
  }
  return sections;
}

export function extract(files: Map<string, string>): IndexedFile[] {
  const context = project(files);
  const result: IndexedFile[] = [];
  for (const [path, text] of files) {
    if (!sourcePath(path)) {
      continue;
    }
    const markdown = /\.m(?:d|arkdown)$/i.test(path);
    const file: IndexedFile = {
      path,
      entry: context.entries.has(path),
      markdown,
      passages: [],
      symbols: [],
      dependencies: [],
    };
    const sections = markdown ? headings(text) : parseCode(file, text, context);
    file.passages = passages(text, sections);
    result.push(file);
  }
  return result;
}
