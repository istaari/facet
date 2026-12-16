import { posix } from "node:path";

export function isRepositoryPath(path: string): boolean {
  return (
    path.length > 0 &&
    path.length <= 4096 &&
    !path.startsWith("/") &&
    !path.includes("\\") &&
    !/^[a-z]:/i.test(path) &&
    !/\p{Cc}/u.test(path) &&
    !path.includes("\uFFFD") &&
    path.split("/").every((part) => part !== "" && part !== "." && part !== "..")
  );
}

export function inPath(file: string, path: string): boolean {
  return file === path || file.startsWith(path + "/");
}

export function areaOf(path: string): string {
  return path.includes("/") ? path.slice(0, path.indexOf("/")) : ".";
}

export function sourcePath(path: string): boolean {
  return [
    ".ts",
    ".tsx",
    ".js",
    ".jsx",
    ".mts",
    ".cts",
    ".mjs",
    ".cjs",
    ".md",
    ".markdown",
  ].includes(posix.extname(path).toLowerCase());
}
