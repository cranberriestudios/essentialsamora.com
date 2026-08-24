import eslint from "@eslint/js";
import eslintPluginAstro from "eslint-plugin-astro";
import eslintPluginVue from "eslint-plugin-vue";

export default [
  eslint.configs.recommended,
  ...eslintPluginAstro.configs.recommended,
  ...eslintPluginVue.configs["flat/recommended"],
  {
    languageOptions: {
      globals: {
        crypto: "readonly",
        fetch: "readonly",
        Response: "readonly",
        Request: "readonly",
        console: "readonly",
        document: "readonly",
        window: "readonly",
        btoa: "readonly",
      },
    },
    rules: {
      "vue/multi-word-component-names": "off",
    },
  },
  {
    ignores: ["dist/", ".astro/", ".wrangler/", "node_modules/", "coverage/", "playwright-report/"],
  },
];
