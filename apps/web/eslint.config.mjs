import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const nextPkgRequire = createRequire(require.resolve("eslint-config-next/package.json"));

const nextPlugin = nextPkgRequire("@next/eslint-plugin-next");
const tsParser = nextPkgRequire("@typescript-eslint/parser");
const tsPlugin = nextPkgRequire("@typescript-eslint/eslint-plugin");
const reactHooks = nextPkgRequire("eslint-plugin-react-hooks");

const config = [
  {
    ignores: [".next/**", "out/**", "public/cesium/**", "playwright-report/**", "test-results/**"],
  },
  nextPlugin.flatConfig.coreWebVitals,
  {
    files: ["src/**/*.{ts,tsx}", "tests/**/*.{ts,tsx}"],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: "latest",
        sourceType: "module",
        ecmaFeatures: { jsx: true },
      },
    },
    plugins: {
      "@typescript-eslint": tsPlugin,
      "react-hooks": reactHooks,
    },
    rules: {
      ...tsPlugin.configs.recommended.rules,
      ...reactHooks.configs.recommended.rules,
      "@next/next/no-img-element": "off",
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
];

export default config;
