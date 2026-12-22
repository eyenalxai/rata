import type { OxlintConfig } from "oxlint"

import cloudflare from "@cloudflare/oxlint-config"
import { recommended } from "@effect/tsgo/oxlint-presets"
import { defineConfig } from "oxlint"

type PluginConfig = NonNullable<OxlintConfig["plugins"]>
type RuleConfig = NonNullable<OxlintConfig["rules"]>
type OverridesConfig = NonNullable<OxlintConfig["overrides"]>

// rata is a Bun CLI with no React, browser accessibility, or Vitest surface.
// Exclude those Cloudflare rule families, including the nkzw useEffect rule.
const excludedPlugin = /^(?:vitest|react|jsx-a11y)\//
const excludedCloudflareRules = new Set(["@nkzw/require-use-effect-arguments"])
const isApplicableRule = (rule: string) =>
  !excludedPlugin.test(rule) && !excludedCloudflareRules.has(rule)
const filterRules = (rules: RuleConfig | undefined): RuleConfig =>
  Object.fromEntries(
    Object.entries(rules ?? {}).filter(([rule]) => isApplicableRule(rule)),
  ) as RuleConfig
const cloudflareRules = filterRules(cloudflare.rules)
const cloudflareOverrides = (cloudflare.overrides ?? []).flatMap((override) => {
  if (override.rules === undefined) return [override]
  const rules = filterRules(override.rules)
  return Object.keys(rules).length === 0 ? [] : [{ ...override, rules }]
}) as OverridesConfig
// The Cloudflare test override relaxes several TypeScript rules. Drop it so
// tests stay as strict as production code.
const strictCloudflareOverrides = cloudflareOverrides.filter(
  (override) => override.rules?.["typescript/no-explicit-any"] !== "off",
)

// Adapted from vingroto's oxlint config.
const basePlugins: PluginConfig = ["typescript", "unicorn", "oxc", "promise", "import", "node"]

const categories: NonNullable<OxlintConfig["categories"]> = {
  correctness: "error",
  suspicious: "error",
  perf: "error",
  pedantic: "error",
  style: "error",
  restriction: "error",
}

const baseRules: RuleConfig = {
  "node/no-top-level-await": "off", // We don't care about CJS
  "unicorn/max-nested-calls": "off", // I don't like it
  "typescript/prefer-readonly-parameter-types": "off",
  "typescript/explicit-function-return-type": "off",
  "typescript/explicit-module-boundary-types": "off",
  "unicorn/prefer-global-this": "off",
  "func-style": ["error", "expression"],
  "no-magic-numbers": "off",
  "oxc/no-optional-chaining": "off",
  "oxc/no-rest-spread-properties": "off",
  "oxc/no-async-await": "off",
  "unicorn/no-null": "off",
  "sort-imports": "off",
  "no-undefined": "off",
  "max-statements": "off",
  "unicorn/no-process-exit": "off",
  "no-ternary": "off",
  "no-continue": "off",
  "prefer-destructuring": "off",
  "no-console": "error",
  "no-warning-comments": "off",
  "max-params": "off",
  "max-lines-per-function": "off",
  "id-length": "off",
  "no-inline-comments": "off",
  "unicorn/no-array-reduce": "error",
  // Effect combinators share names with array and Promise methods, and these six
  // rules match by name: `Effect.map` is read as an array iteration method,
  // `Effect.forEach` as `Array#forEach`, and `Effect.catch` as
  // `Promise.prototype.catch` (even its arity). No option scopes them to real
  // arrays or promises, and the repository has no raw promise chains or array
  // method references for them to protect, so they are disabled.
  "unicorn/no-array-for-each": "off",
  "unicorn/no-array-callback-reference": "off",
  "unicorn/no-array-method-this-argument": "off",
  "unicorn/prefer-top-level-await": "off",
  "promise/prefer-await-to-then": "off",
  "promise/valid-params": "off",
  "no-use-before-define": "error",
  "node/callback-return": "off", // Results in false positives
  "no-duplicate-imports": "off", // Does not work with oxfmt, yikes
  "no-void": "off",
  "typescript/explicit-member-accessibility": "off",
  // Aligned with `effecttsgo/async-function`: arrow thunks adapt native promise
  // APIs, so they are not forced to be `async`. Named functions and methods keep
  // the rule.
  "typescript/promise-function-async": ["error", { checkArrowFunctions: false }],
  complexity: "error",
  "max-classes-per-file": "off",
  "require-await": "off", // This rule is inferior to the accuracy of the type-aware typescript/require-await rule.
  "no-plusplus": "error",
  "init-declarations": "error",
  "sort-keys": "off",
  "oxc/erasing-op": "error",
  "no-nested-ternary": "off",
  "unicorn/no-nested-ternary": "off",
  "typescript/use-unknown-in-catch-callback-variable": "error",
  "typescript/no-non-null-assertion": "error",
  "typescript/consistent-type-definitions": ["error", "type"],
  "typescript/no-confusing-void-expression": "error",
  "typescript/parameter-properties": "error",
  "typescript/unified-signatures": "error",
  "no-useless-return": "error",
  "promise/no-multiple-resolved": "error",
  "import/no-named-default": "error",
  "import/unambiguous": "error",
  "unicorn/prefer-export-from": "off", // Conflicts with grouped typed imports.
  "unicorn/number-literal-case": "off", // Oxfmt lowercases hex digits.
  "oxc/no-map-spread": "off", // Keeping spread: Object.assign alternative causes accidental mutability
  "unicorn/no-await-expression-member": "error",
  "no-empty-function": "error",
  "unicorn/no-useless-collection-argument": "error",
  "unicorn/prefer-ternary": "error",
  "no-negated-condition": "error",
  "typescript/array-type": "error",
  // Effect builds errors, services and schemas through capitalized factory calls.
  "new-cap": ["error", { capIsNew: false }],
  "unicorn/throw-new-error": "off",
  "one-var": ["error", "never"],
  // Aligned with `effecttsgo/unnecessary-arrow-block`: forcing object-returning
  // arrows into block form (`requireReturnForObjectLiteral`) was the only reason
  // the Effect rule could not be followed. Concise object returns stay
  // parenthesized.
  "arrow-body-style": ["error", "as-needed"],
  "import/prefer-default-export": "off",
  "import/no-namespace": "off",
  "import/no-named-export": "off",
  "import/group-exports": "error",
  "promise/prefer-await-to-callbacks": "off",
  "node/no-process-env": "error",
  "import/exports-last": "error",
  "import/max-dependencies": "off",
  "import/consistent-type-specifier-style": ["error", "prefer-top-level"],
  "typescript/no-import-type-side-effects": "error",
  "import/no-relative-parent-imports": "error",
  "oxc/no-barrel-file": "error",
  "import/first": "error",
  "promise/avoid-new": "error",
  "import/no-nodejs-modules": "off", // This is a Bun process, not a browser app.
  "import/no-default-export": "error",
  "no-underscore-dangle": ["error", { allow: ["__dirname", "__filename", "_tag"] }],
}

// Effect diagnostics keep the recommended preset's warning severity unless a
// rule needs a different one.
const effectRuleSeverities: RuleConfig = {
  "effecttsgo/strict-effect-provide": "warn",
  "effecttsgo/unnecessary-arrow-block": "warn",
}

const disabledEffectRules: RuleConfig = {
  // This repo models records with Schema.Struct plus a same-name type alias and
  // constructs Schema.TaggedError classes with `new`, not `.make`.
  "effecttsgo/new-schema-class": "off",
  // Pipeable overloads are library API design; rata is an application.
  "effecttsgo/missing-pipeable-signature": "off",
  "effecttsgo/missed-pipeable-opportunity": "off",
  // Bun is the runtime; node builtins are the platform API.
  "effecttsgo/node-builtin-import": "off",
  // rata is a CLI. `effect/cli` is the CLI framework in Effect v4, and the
  // module is marked unstable as a whole, so the rule fires on every command
  // definition. The signal is not actionable here.
  "effecttsgo/unstable-api-usage": "off",
  // Effect v4 marks the modules that rata exports in its types as unstable as a
  // whole, so their public surfaces trip this maintainer rule.
  "effecttsgo/api-stability-leak": "off",
}

const ignorePatterns = [
  "**/node_modules/**",
  "**/dist/**",
  "**/*.d.ts",
  "**/*.config.{js,ts,mjs,cjs}",
  "**/tsconfig.tsbuildinfo",
]

export default defineConfig({
  plugins: [...basePlugins, "effecttsgo"],
  jsPlugins: cloudflare.jsPlugins ?? [],
  options: { ...recommended.options, ...cloudflare.options, typeCheck: false },
  categories,
  rules: {
    ...recommended.rules,
    ...cloudflareRules,
    ...baseRules,
    ...effectRuleSeverities,
    ...disabledEffectRules,
    // Schema-derived GraphQL and JSON boundary types replace the unsafe
    // dictionaries in the follow-up (RATA-201) and enable this rule.
    "quality/no-unsafe-dictionary-type": "off",
  },
  overrides: [
    ...strictCloudflareOverrides,
    {
      files: ["src/**/*.ts", "test/**/*.ts"],
      rules: {
        // Data models pair every Schema with a same-name type alias for its
        // decoded type. The rule does not distinguish the value and type
        // declaration spaces, so it reads the pair as a redeclaration.
        "no-redeclare": "off",
      },
    },
    {
      // The domain layer is pure: it owns the vocabulary and rules, and it must
      // not reach into the application, wire, storage or CLI layers.
      files: ["src/domain/**/*.ts"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            patterns: [
              {
                group: [
                  "@/api/**",
                  "@/cli/**",
                  "@/config/**",
                  "@/context/**",
                  "@/db/**",
                  "@/linear/**",
                  "@/local/**",
                  "@/tracker/**",
                ],
                message: "The domain layer must not import an outer layer.",
              },
            ],
          },
        ],
      },
    },
    {
      // main.ts is the application entry point. It owns the final platform
      // layer, so providing it there is the intended boundary.
      files: ["src/main.ts"],
      rules: {
        "effecttsgo/strict-effect-provide": "off",
      },
    },
    {
      // The in-memory Linear gateway and the apply behaviour matrix are long by
      // design: one fake keeps every mutation beside its document, and one test
      // file keeps the plan, dry-run, no-op and partial-failure cases together.
      files: ["test/fake-linear/**/*.ts", "test/apply/**/*.ts"],
      rules: {
        "max-lines": "off",
        "unicorn/no-await-expression-member": "off",
      },
    },
    {
      // The in-memory gateway narrows raw GraphQL variables at the test seam.
      // Those values are unknown by construction, so the unsafe-* rules have no
      // safer form here; the gateway itself is covered by behaviour tests.
      files: ["test/fake-linear/**/*.ts"],
      rules: {
        "typescript/no-unsafe-assignment": "off",
        "typescript/no-unsafe-call": "off",
        "typescript/no-unsafe-return": "off",
        "typescript/no-unsafe-type-assertion": "off",
      },
    },
    {
      files: ["test/**/*.ts"],
      rules: {
        // Test callbacks are native async functions that await `Effect.runPromise`;
        // the rule's advice to model the flow with Effect values does not fit the
        // test harness.
        "effecttsgo/async-function": "off",
        // Tests own their layers and provide them per case.
        "effecttsgo/strict-effect-provide": "off",
        // Tests build and parse wire JSON directly to assert CLI output.
        "effecttsgo/global-json": "off",
        // Behaviour tests read one field from one result. Splitting every case into
        // a local binding hides the assertion.
        "unicorn/no-await-expression-member": "off",
        // The covered in-memory gateway and the apply behaviour suite are one
        // scenario each; a file split would scatter the fake's state.
        "max-lines": "off",
      },
    },
  ],
  env: {
    builtin: true,
  },
  ignorePatterns,
})
