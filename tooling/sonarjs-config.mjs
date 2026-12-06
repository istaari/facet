import sonarjs from "eslint-plugin-sonarjs";

// Keep SonarJS in its own module so the main config stays readable and the rule
// source is easy to find when a warning needs triage.
export const sonarjsConfig = {
  ...sonarjs.configs.recommended,
  name: "facet/sonarjs",
  files: ["src/**/*.{js,mjs,cjs,ts,mts,cts}"],
};
