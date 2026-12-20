# Working style

- Use subagents as much as possible. Parallelize as much as possible.

# Engineering

- Backwards compatibility does not matter. If something needs refactoring, refactor it. Focus on long-term maintenance and best practices.
- Use bun.
- Use Effect's `Console` for output and Effect `Config` for runtime configuration. Never write to `console` or access `process.env`.
- Do not suppress oxlint rules unless absolutely justified. Explain and surface every suppression.
- Never suppress errors unless explicitly allowed.
- Do not add tests for straightforward code. Write a test only for genuinely tricky logic: non-obvious behavior, subtle regressions, complex branching or algorithms, so it earns its maintenance cost.
- Never add tests that only restate the implementation or assert trivial behavior.
- Keep the suite meaningful: remove or fix tests that no longer protect anything real.
- Do not write comments unless they explain a hard "why this way?" question.
- Keep `README.md`, `skills/rata/SKILL.md` and `skills/rata/reference.md` in step with command, flag and shape changes.

# Database

- Generate every migration with `bun run db:generate`. For a custom migration use `bunx drizzle-kit generate --custom --name=<name>`. Never create migration files manually or run ad-hoc DDL.
- Apply migrations only through Drizzle's migrator, which runs when the database opens. Never edit the database by hand.

# File naming

- Never repeat a shared leading prefix across sibling files. When two or more files in one directory share a leading hyphenated prefix, group them into a directory named after that prefix and drop the prefix from the filenames: `company-admin-options.ts` and `company-member-access.ts` become `company/admin-options.ts` and `company/member-access.ts`.
- Stacked prefixes collapse the same way, one directory per prefix segment: `advertisement-lead-chat-inbox-rows.ts` becomes `advertisement/lead/chat/inbox/rows.ts`.
- When the directory already names the concept (singular or plural), drop the redundant prefix in place: `companies/company-card.tsx` becomes `companies/card.tsx`.
- A file named exactly after the prefix (or its plural) stays as the entry file next to the group directory: `schedule.ts` next to `schedule/`.
- Cross-directory imports use the `@/*` alias, which maps to `src/*`; parent-relative imports are lint errors.

## Agent skills

### Issue tracker

Linear for issues and specs; GitHub for pull requests. Load the `rata` skill for Linear operations. See `docs/agents/issue-tracker.md`.

### Triage labels

Default triage labels and wayfinder labels with their template colors. See `docs/agents/triage-labels.md`.
