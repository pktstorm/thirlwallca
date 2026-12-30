import js from "@eslint/js"
import reactHooks from "eslint-plugin-react-hooks"
import tseslint from "typescript-eslint"

export default tseslint.config(
  { ignores: ["dist*", "playwright-report", "test-results", "src/routeTree.gen.ts"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      // Existing uses are capped by --max-warnings in package.json. Lower that
      // number as they are fixed; never raise it.
      "@typescript-eslint/no-explicit-any": "warn",
      "no-restricted-syntax": [
        "error",
        ...["Literal[value=", "TemplateElement[value.raw="].map((node) => ({
          selector: `${node}/text-\\[([0-9]|1[01])px\\]/]`,
          message: "Too small to read. Use text-xs (12px) or larger.",
        })),
      ],
    },
  },
  {
    // Drawn inside the chart, which people zoom
    files: ["src/components/tree/CoupleNode.tsx"],
    rules: { "no-restricted-syntax": "off" },
  },
)
