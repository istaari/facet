import { join } from "node:path";

import js from "@eslint/js";
import stylistic from "@stylistic/eslint-plugin";
import { defineConfig, includeIgnoreFile } from "eslint/config";
import importPlugin from "eslint-plugin-import-x";
import tseslint from "typescript-eslint";

import { sonarjsConfig } from "./tooling/sonarjs-config.mjs";

const FUNCTION_DECLARATION = {
  selector:
    'FunctionDeclaration, :matches(ExportNamedDeclaration, ExportDefaultDeclaration)[declaration.type="FunctionDeclaration"]',
};

// Separate module-level implementations, including function-valued bindings and test cases.
const MODULE_BLOCK = {
  selector: [
    "Program > :matches(FunctionDeclaration, ClassDeclaration)",
    'Program > :matches(ExportNamedDeclaration, ExportDefaultDeclaration):matches([declaration.type="FunctionDeclaration"], [declaration.type="ClassDeclaration"])',
    "Program > VariableDeclaration:has(VariableDeclarator > :matches(ArrowFunctionExpression, FunctionExpression).init)",
    "Program > ExportNamedDeclaration:has(> VariableDeclaration > VariableDeclarator > :matches(ArrowFunctionExpression, FunctionExpression).init)",
    "Program > ExpressionStatement:has(> CallExpression > :matches(ArrowFunctionExpression, FunctionExpression))",
  ].join(", "),
};

const sharedConfig = {
  name: "facet/shared-rules",
  files: ["**/*.{js,mjs,cjs,ts,mts,cts}"],
  plugins: {
    "@stylistic": stylistic,
    import: importPlugin,
  },
  rules: {
    // Imports
    "import/no-cycle": "error",
    "import/order": [
      "error",
      {
        groups: ["builtin", "external", "internal", "parent", "sibling", "index", "type"],
        alphabetize: { order: "asc", caseInsensitive: true },
        "newlines-between": "always",
      },
    ],

    // Control flow
    complexity: ["error", 20],
    "max-depth": ["warn", 4],

    // JavaScript behavior
    "array-callback-return": "error",
    eqeqeq: ["error", "always"],
    "no-eval": "error",
    "no-promise-executor-return": "error",
    "prefer-const": "error",

    // Function arguments
    "no-restricted-syntax": [
      "error",
      {
        selector: "CallExpression > ObjectExpression.arguments[properties.length>3]",
        message: "Move this object argument into a named variable.",
      },
    ],

    // Blank lines
    "@stylistic/padding-line-between-statements": [
      "error",
      {
        blankLine: "always",
        prev: FUNCTION_DECLARATION,
        next: FUNCTION_DECLARATION,
      },
      { blankLine: "always", prev: MODULE_BLOCK, next: "*" },
      { blankLine: "always", prev: "*", next: MODULE_BLOCK },
      {
        blankLine: "any",
        prev: "function-overload",
        next: FUNCTION_DECLARATION,
      },
    ],
    "@stylistic/lines-between-class-members": [
      "error",
      { enforce: [{ blankLine: "always", prev: "method", next: "method" }] },
    ],
  },
};

const javascriptConfig = {
  name: "facet/javascript",
  files: ["**/*.{js,mjs,cjs}"],
  rules: {
    "no-new-func": "error",
    "no-implied-eval": "error",
  },
};

const typescriptConfig = {
  name: "facet/typescript",
  files: ["**/*.{ts,mts,cts}"],
  extends: [tseslint.configs.recommendedTypeChecked],
  languageOptions: { parserOptions: { projectService: true } },
  rules: {
    // Type imports and exports
    "@typescript-eslint/consistent-type-imports": "error",
    "@typescript-eslint/consistent-type-exports": "error",

    // Conditions and nullable values
    "@typescript-eslint/switch-exhaustiveness-check": "error",
    "@typescript-eslint/no-non-null-assertion": "error",
    "@typescript-eslint/no-unnecessary-condition": "warn",
    "@typescript-eslint/prefer-nullish-coalescing": "error",
    "@typescript-eslint/prefer-optional-chain": "error",

    // Function returns
    "@typescript-eslint/explicit-function-return-type": ["error", { allowExpressions: true }],
    "@typescript-eslint/return-await": ["error", "in-try-catch"],

    // Naming and scope
    "@typescript-eslint/no-shadow": "error",
    "@typescript-eslint/naming-convention": [
      "error",
      { selector: "variable", format: ["camelCase", "UPPER_CASE"] },
      { selector: "function", format: ["camelCase"] },
      { selector: "typeLike", format: ["PascalCase"] },
    ],

    // Braces
    curly: ["error", "all"],
  },
};

// The node:test runner manages the promise that `test()` returns, so a floating
// promise is the intended usage in test files.
const testConfig = {
  name: "facet/tests",
  files: ["src/**/*.test.{ts,mts,cts}"],
  rules: {
    "@typescript-eslint/no-floating-promises": "off",
  },
};

export default defineConfig(
  includeIgnoreFile(join(import.meta.dirname, ".gitignore")),
  js.configs.recommended,
  sharedConfig,
  sonarjsConfig,
  javascriptConfig,
  typescriptConfig,
  testConfig,
);
