const js = require("@eslint/js");
const globals = require("globals");

module.exports = [
  { ignores: ["coverage/", "node_modules/"] },
  js.configs.recommended,
  {
    files: ["**/*.js"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "commonjs",
      globals: globals.node,
    },
    rules: {
      // Express identifies error handlers by their 4-argument signature, so
      // an unused `next` there is required, not dead code
      "no-unused-vars": ["error", { argsIgnorePattern: "^next$" }],
    },
  },
  {
    files: ["tests/**/*.js"],
    languageOptions: { globals: { ...globals.node, ...globals.jest } },
  },
];
