# rata: domain vocabulary

The shared language of the project. The engineering skills read this file before
they explore the codebase. Use these terms; do not drift to synonyms.

## Issue tracking

- **Workspace**: a Linear workspace. One API key belongs to one workspace. A
  workspace has a **url key**: a short slug, for example `acme`.
- **Viewer**: the user that owns the API key.
- **Team**: the Linear team that owns issues. It has a short **key** (for
  example `RAT`) and a name. An issue needs a team.
- **Project**: a Linear project that groups issues, possibly across teams.
- **Project status**: the named status of a project. Its type is one of
  `backlog`, `planned`, `started`, `paused`, `completed` or `canceled`. Only a
  project has a status; an issue has a **workflow state**.
- **Delete**: take an object out of use by moving it to the **trash**. Linear
  keeps a deleted object recoverable. _Avoid_: archive, remove.
- **Restore**: bring a deleted object back from the trash.
- **Trash**: the holding place for deleted objects. Linear keeps trashed objects
  recoverable, then removes them permanently.
- **Archive**: hide an object from the default lists without deleting it. A
  deleted object is also archived.
- **Issue**: a Linear issue. Avoid: task, card, ticket, when the general Linear
  object is meant.
- **Working set**: the one read of an issue: summary header, description, parsed
  sections, blockers, pull requests, lean child rows, the frontier, the next
  child and `comments: null`. `rata issue <ref>` prints it. Avoid: issue status,
  session read.
- **Issue reference** (short: **ref**): the string that names an issue in a
  command. Accepted forms: the identifier (`RAT-42`), the UUID, or a Linear URL.
- **Identifier**: the human-readable issue key, `<team key>-<number>`.
- **Workflow state** (short: **state**): a team's status for an issue, for
  example `Triage`, `Backlog`, `Todo`, `In Progress`, `Done`, `Canceled`. Each
  state has a **state type**: `triage`, `backlog`, `unstarted`, `started`,
  `completed`, `canceled`, `duplicate`. Avoid: status.
- **Open** / **closed**: an issue is **open** when its state type is not
  `completed`, `canceled` or `duplicate`; otherwise it is **closed**.
- **Priority**: how urgent an issue is. Values, most urgent first: `urgent`,
  `high`, `medium`, `low`; `none` means no priority is set. Avoid: severity,
  importance.
- **Label**: a Linear label attached to an issue. A label is **team-scoped** or
  **workspace-scoped**. A workspace-scoped label has no team and every team can
  use it. The triage roles are labels.
- **Label reference**: the string that names a label in a command. Accepted
  forms: the label name or the UUID. A name resolves case-insensitively against
  the team labels and the workspace-scoped labels.
- **Comment**: a markdown comment on an issue.
- **Section**: one heading of an issue description and the content under it. The
  heading is ATX (`#` to `######`), and the section ends at the next heading of
  the same or higher level. Deeper headings stay inside it. A heading inside a
  fenced code block is not a section. The heading text is trimmed, and the match
  is exact and case-sensitive. A repeated heading is **ambiguous**. A batch that
  edits a heading and a heading nested under it is also **ambiguous**. `append`
  creates a missing heading at the end of the body.
- **Body append**: adding content to the end of the description, or to the end
  of one section, without replacing the rest.
- **Safe body write**: a body edit that replaces the content under one heading
  and leaves every other section alone. `issue apply` with a `sections` entry is
  the safe body write: `--dry-run` previews the plan and `--if-unchanged` makes
  the write conditional. A whole-body write is not: it drops a heading that the
  new body leaves out. Avoid: body rewrite, whole-body edit.
- **updatedAt** (or **snapshot**): the Linear modification timestamp of an
  issue, as read at one moment. It is the snapshot for a best-effort conditional
  write. Pass it to `--if-unchanged`.
- **Conditional write**: a write that fails with `conflict` when the issue
  `updatedAt` differs from the value the caller read. Linear has no
  compare-and-swap, so the check races with other writers.
- **Attachment**: an external link on an issue, for example a Notion page or a
  pull request. It has a title, an optional subtitle, a url and a source type.
- **Relation**: a directional link between two issues. Linear types: `blocks`,
  `duplicate`, `related`, `similar`. "Blocked by" is the inverse of `blocks`; it
  is not a separate relation type. A read groups relations as `blocks`,
  `blockedBy`, `duplicates`, `duplicatedBy`, `related` and `similar`.
- **List row**: one item of a list result. It is the **summary**. With
  `issue list --relations` it also carries a `relations` object with the six
  relation groups. Each outgoing or inverse connection holds up to 250
  relations; `related` and `similar` merge both. Read a larger row with
  `issue <ref> --full`.
- **Apply document**: the one JSON object that `issue apply` takes. It holds
  the fields, labels, sections, one comment and relations to change.
- **Plan**: the ordered actions that an apply document resolves to before any
  write. A dry run prints the plan.
- **Apply result**: the `result` object of a write: `action`, `status`,
  `changed`, `dryRun`, `snapshot`, `actions` and, on failure, `failed` and
  `error`. `status` is `updated`, `skipped` or `failed`.
- **Post-write read**: the read a write command runs after a mutation, or after
  a dry-run plan, to print the current issue. A failed read returns `issue: null`
  and a warning; the result stays authoritative.
- **Publish node**: one node of an `issue publish` document. It has a `key`, a
  `kind`, a title and optional fields.
- **Publish node identity** (short: **node identity**): the stable UUID of a
  published node. It is derived from the parent issue and the node `key`, so a
  retry with the same parent and key reuses the issue and a new key creates a
  new issue. Linear does not store the publish `kind`.
- **Publish node `changed` flag**: the `changed` boolean and `changes` list on a
  publish node result. They are set when a reused issue's stored values differ
  from the effective document values. This is not the apply result `changed`
  list, which names the actions that a write applied.
- **Relation set**: the relation groups of an apply document. An edge that
  already exists is skipped; an omitted group is left alone.
- **Parent** / **child**: the sub-issue link. A map holds its tickets as child
  issues.

## Skill workflow

- **Triage role**: one of the five canonical states, or a category. States:
  `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`,
  `wontfix`. Categories: `bug`, `enhancement`.
- **Spec**: an issue that holds a spec, published by `/to-spec`. The spec's
  tickets are its child issues.
- **Ticket**: a tracer-bullet issue created by `/to-tickets`. It carries its
  **blocking edges** as Linear relations.
- **Blocking edge**: a relation that gates a ticket. A ticket is **unblocked**
  when every issue that blocks it is closed.
- **Map**: a `wayfinder:map` issue that indexes a wayfinding effort. Its body
  holds Destination, Notes, Decisions so far, Not yet specified, and Out of
  scope.
- **Decision ticket**: a wayfinder child issue that resolves one decision. Its
  type label is `wayfinder:research`, `wayfinder:prototype`, `wayfinder:grilling`
  or `wayfinder:task`.
- **Frontier**: the open, unblocked, unclaimed child issues of a map.
- **Claim**: assigning a ticket to yourself before any work. The assignee is the
  claim. `issue start` makes the claim.
- **Start**: the lifecycle command that claims an unassigned issue and moves it
  to the first started state. It skips a claim the viewer holds and exits 4 with
  the holder; `--take` reassigns.
- **Handoff**: the lifecycle command that attaches a pull request, applies the
  state and sections, and posts one deduped comment. A handoff retry is skipped.
- **Close**: the lifecycle command that refuses open children unless forced,
  moves the issue to the first completed state, and posts one comment. A closed
  issue is skipped; a new comment posts once.
- **Lifecycle**: the `start`, `handoff` and `close` commands. `start` claims an
  issue and moves it to a started state; `handoff` attaches the pull request,
  applies the state and sections, and posts one deduped comment; `close` checks
  the children, moves the issue to a completed state, and posts one comment.
- **Tracker document**: `docs/agents/issue-tracker.md`, the per-repo file that
  tells the skills how to use the tracker.
- **Agent documents**: the per-repo files under `docs/agents/` that configure
  the skills: the tracker document, `triage-labels.md` and `domain.md`.

## rata

- **rata**: this CLI. The binary name is `rata`; the package name is `rata-cli`.
- **Root**: the command tree and its **command surface**, built together by
  `createRoot`; `runCli` provides the surface to commands.
- **Command surface**: the command names, parameters, examples and global
  parameters derived from the root; status, doctor and the docs generator read
  it.
- **Repository config**: the team, project and workspace profile that rata
  applies to one repository. `rata admin link` writes it to the local database, and
  commands read it from any subdirectory.
- **Repository issue defaults** (short: **issue defaults**): the assignee,
  labels and priority that `rata admin config` stores for one repository.
  `issue create` applies them unless a flag overrides them. Avoid: preferences.
- **Context cache** (also **team context cache**): the SQLite copy of one
  team's states, labels, members and priorities, plus the viewer. It stays fresh
  for seven days. The cache key is the profile, the team UUID and the hash of
  the API key. A warm read uses the cache and makes no Linear request.
  Avoid: team cache, snapshot.
- **Linear gateway**: the one seam over Linear for reads. It holds the HTTP
  client, GraphQL documents, decoders and typed operations. It takes an API key
  and never reads config, runs a command or renders output. Tests replace it
  with the in-memory adapter.
- **Resolved context**: the value one command resolves once: the repository
  root, profile, viewer when the command needs it, team identity and cached
  detail, states, labels, defaults, project and stale-link warning. The issue
  reader and writer take it as an argument. Avoid: app context.
- **Cache age**: the seconds since rata read the team context from Linear.
  `rata status` reports it as `cache.ageSeconds`.
- **Warm read**: a read that resolves the team context from the cache. A cold
  read or `rata status --refresh` reads Linear and updates the cache.
- **Triage map**: the map from the canonical triage roles to the label strings
  in this tracker, parsed from `docs/agents/triage-labels.md`. The document
  declares a canonical label header; a document without it is a validation
  error.
- **Tracker document health**: whether `docs/agents/issue-tracker.md` exists
  and names the rata skill. `rata status` reports it in `docs.tracker`.
- **Read-after-write check** (short: **visibility check**): the bounded re-read
  that `issue comment` and `issue create --parent` run after a write. It reports
  **visible**: `true` when the new object appears, `false` when the bound
  expires, or `null` when the check is disabled or does not apply. The mutation
  payload stays authoritative.
- **Repository root**: the directory that identifies the repository config.
  Inside Git it is the Git common directory, so the main checkout and every
  worktree share one config. Outside Git it is the directory where `rata admin link`
  ran.
- **Profile** (or **workspace profile**): an API key in the local database,
  named after the Linear workspace url key. The name selects the workspace.
  Avoid: account, credential.
- **Default profile**: the profile marked as the default in the local database.
  `rata admin auth login` makes the first profile the default,
  `rata admin workspace use` selects a profile, and `rata admin auth logout`
  removes the default and promotes the next profile by name.
- **Resolution order**: the order rata uses to select the API key:
  `LINEAR_API_KEY`, the repository `workspace`, the default profile.
- **Page**: one call's slice of a list. Every list command returns one page by
  default. `--limit` sets the page size: 50 by default, 10 for `issue search`,
  250 at most. Add `--all` to drain every page; `--limit` stays the page size.
- **Cursor**: the value that continues a list. Pass the `endCursor` of a page
  to `--after`. A cursor is bound to its query: keep the filters and the order
  fixed across pages.
- **Page info**: the `pageInfo` object on every list result:
  `{ hasNextPage, endCursor }`. `hasNextPage` says whether a next page exists.
  With `--all`, `pageInfo` is `{ hasNextPage: false, endCursor: null }`.
- **Dedupe key**: a stable string that makes a comment retry-safe. It is scoped
  to one issue: rata derives a comment UUIDv4 from the issue id and the key.
  The same key on the same issue returns the existing comment with `skipped`; a
  different issue gets its own comment. Avoid: idempotency key.
- **Header fields**: the identity part of an issue read: `id`, `identifier`,
  `title`, `state`, `priority`, `assignee`, `project` and `parent`.
  `issue <ref> --summary` prints only these fields.
- **Summary** (or **issue summary**): the lean row of a list or a search:
  identifier, title, state, priority, labels, assignee, project, parent, url,
  `createdAt` and `updatedAt`. It carries no description, children, relations,
  attachments or comments. `issue list` and `issue search` print summaries.
  Avoid: header, metadata.
- **Full read**: the working set plus labels, URLs, timestamps, the six relation
  groups and full child rows. `issue <ref> --full` prints it.
- **Read shape**: the JSON shape of a read. A resource is the object itself,
  whether it has an identifier or is addressed by its heading. A collection is
  `{ <plural>, pageInfo }`. Many refs are `{ items, pageInfo }`. A context
  document, such as `status`, keeps its named sections. `--select` starts at the
  resource for a read, at each row for a list, and at each item for many refs.
- **CodedError**: a tagged error that carries its **error code**, so the CLI
  never re-derives the code from a tag or a message.
- **Error code**: the class of a failure, carried by the `code` field of the JSON
  error object: `usage`, `validation`, `not_linked`, `not_found`, `ambiguous`,
  `auth`, `forbidden`, `conflict`, `rate_limited`, `network` or `internal`.
- **Exit code**: the process status of a command, one number per failure class:
  `0` success, `1` internal, `2` usage or validation, `3` not found, `4`
  conflict, `5` auth, `6` retryable. A bulk write exits with its first failed
  result's code. Agents branch on this number. Avoid: status code, return code.
