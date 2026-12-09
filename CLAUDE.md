# HubWeld — project rules for Claude

Read `memory.md` for architecture and coding rules before changing code, and `mobile/AGENTS.md` before touching the Expo app in `mobile/`.

Always `git fetch origin` and branch from `origin/main`. The local `main` once fell 66 commits behind, and a whole review was done on stale code.

## Agents
- `hubweld-pm` — product manager. Start here for any goal, feature, plan or priority question. It plans, delegates to specialists and records in Notion.
- `hubweld-release` — code and revisions manager. Owns all git/GitHub work: branches, PRs, conflicts, CI, merges, versions, CHANGELOG, tags, releases.
- Specialists (global): `database-engineer`, `backend-developer`, `frontend-developer`, `security-engineer`, `devops-engineer`, `qa-lead`, `product-designer`, `documentation-manager`.

## Work rules
- One task = one branch = one owner. Two parallel tasks never edit the same files.
- Specialists commit on their own branch. They never push or merge; they hand off to `hubweld-release`.
- Verify before calling something done: `npx tsc --noEmit`, `npm run build`, and tests when they exist.
- Never run anything against the production database or change Railway settings. Production steps go to Farjad as a checklist.

## Merge policy
Merging to `main` deploys production, so every merge is a release.
- **Substantial** (security fix, production bug, data/deploy/infra change, new feature, dependency upgrade with advisories): can be released when ready.
- **Minor** (docs, copy, styling, chores, small refactors, non-urgent bumps): never merged alone. Label `batch-pending` and ship with the next substantial release.
- One release at a time. Each needs Farjad's explicit go, a version tag, a CHANGELOG entry and a GitHub Release.

## Memory and revisions
- `memory.md` — architecture and rules. Update it when a rule changes.
- `CHANGELOG.md` + git tags — revision history.
- Notion (HubWeld workspace) — the record of tasks, decisions, processes, work log and revisions. After every decision, finished task or release, brief `documentation-manager` to update it.
