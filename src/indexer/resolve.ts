import { isBuiltin } from "node:module";
import { posix } from "node:path";

import ts from "typescript";
import { z } from "zod";

import { isRepositoryPath, sourcePath } from "../paths.ts";

const modules = [".ts", ".tsx", ".js", ".jsx", ".mts", ".cts", ".mjs", ".cjs", ".d.ts"];
const substitutions = new Map([
  [".js", [".ts", ".tsx", ".d.ts"]],
  [".jsx", [".tsx"]],
  [".mjs", [".mts"]],
  [".cjs", [".cts"]],
]);
const dependencies = z.record(z.string(), z.unknown()).optional();
const manifestFields = {
  dependencies,
  devDependencies: dependencies,
  optionalDependencies: dependencies,
  peerDependencies: dependencies,
  main: z.unknown().optional(),
  bin: z.unknown().optional(),
  exports: z.unknown().optional(),
};
const manifestSchema = z.object(manifestFields);
const optionsSchema = z.object({
  baseUrl: z.string().optional(),
  paths: z.record(z.string(), z.array(z.string())).optional(),
});

export interface Resolution {
  status: "resolved" | "unresolved" | "external" | "outside";
  target: string | null;
}

export interface Project {
  entries: Set<string>;
  resolve: (source: string, specifier: string) => Resolution;
}

function metadata(files: Map<string, string>, path: string): unknown {
  const text = files.get(path);
  if (!text) {
    return {};
  }
  // Parse snapshot metadata with comments. Do not follow extends or load plugins.
  const result = ts.parseConfigFileTextToJson(path, text);
  return result.error ? {} : result.config;
}

function entryPoints(values: unknown[], files: Map<string, string>): Set<string> {
  const entries = new Set<string>();
  while (values.length) {
    const item = values.pop();
    if (typeof item === "string") {
      const path = posix.normalize(item);
      if (files.has(path) && path !== "package.json" && path !== "tsconfig.json") {
        entries.add(path);
      }
    } else if (item && typeof item === "object") {
      for (const value of Object.values(item)) {
        values.push(value);
      }
    }
  }
  return entries;
}

function candidates(path: string, files: Map<string, string>): string[] {
  if (files.has(path) && sourcePath(path)) {
    return [path];
  }
  const ext = posix.extname(path);
  const paths = [
    ...modules.map((suffix) => path + suffix),
    ...modules.map((suffix) => posix.join(path, "index" + suffix)),
  ];
  for (const suffix of substitutions.get(ext) ?? []) {
    paths.push(path.slice(0, -ext.length) + suffix);
  }
  return paths.filter((value) => files.has(value));
}

function expandAliases(specifier: string, options: z.infer<typeof optionsSchema>): string[] {
  const base = options.baseUrl ?? ".";
  const matches: string[] = [];
  for (const [alias, values] of Object.entries(options.paths ?? {})) {
    const star = alias.indexOf("*");
    const start = alias.slice(0, star);
    const end = alias.slice(star + 1);
    if (
      star === -1
        ? alias !== specifier
        : !specifier.startsWith(start) ||
          !specifier.endsWith(end) ||
          start.length + end.length > specifier.length
    ) {
      continue;
    }
    const wildcard =
      star === -1 ? "" : specifier.slice(start.length, specifier.length - end.length);
    for (const value of values) {
      const mapped = value.replace("*", () => wildcard);
      if (!posix.isAbsolute(mapped)) {
        matches.push(posix.join(base, mapped));
      }
    }
  }
  if (!matches.length && options.baseUrl !== undefined) {
    matches.push(posix.join(base, specifier));
  }
  return matches;
}

export function project(files: Map<string, string>): Project {
  const manifest = manifestSchema.catch({}).parse(metadata(files, "package.json"));
  const config = z
    .object({ compilerOptions: z.unknown() })
    .safeParse(metadata(files, "tsconfig.json"));
  const options = optionsSchema.catch({}).parse(config.data?.compilerOptions);
  const packages = new Set(
    [
      manifest.dependencies,
      manifest.devDependencies,
      manifest.peerDependencies,
      manifest.optionalDependencies,
    ].flatMap((value) => Object.keys(value ?? {})),
  );
  const entries = entryPoints([manifest.main, manifest.bin, manifest.exports], files);
  const resolve = (source: string, specifier: string): Resolution => {
    const relative =
      specifier === "." ||
      specifier === ".." ||
      specifier.startsWith("./") ||
      specifier.startsWith("../");
    const paths = relative
      ? [posix.join(posix.dirname(source), specifier)]
      : expandAliases(specifier, options);
    if (
      posix.isAbsolute(specifier) ||
      paths.some((path) => path !== "." && !isRepositoryPath(path))
    ) {
      return { status: "outside", target: null };
    }
    const matches = new Set(paths.flatMap((path) => candidates(path, files)));
    if (matches.size === 1) {
      return { status: "resolved", target: [...matches][0] ?? null };
    }
    const name = specifier
      .split("/")
      .slice(0, specifier.startsWith("@") ? 2 : 1)
      .join("/");
    if (!relative && !matches.size && (packages.has(name) || isBuiltin(specifier))) {
      return { status: "external", target: null };
    }
    return { status: "unresolved", target: null };
  };
  return { entries, resolve };
}
