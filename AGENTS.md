# Kamaji

- Follow YAGNI. Keep changes small and reuse existing code.
- Run commands from the repository root. Use Node 24, npm workspaces and the root lockfile.
- Work on V2 in `frontend/apps/dashboard-v2`. Deploy V2 with `scripts/deploy.ps1`.
- Reuse `@kamaji/floorplan` for room geometry and sensor resolution.

## V2 dashboard

- Keep the UI minimal and mobile-first. Use British English.
- Prefer standard shadcn/ui components. Follow their patterns for custom components.
- Use Redux Toolkit for shared state, Lucide for icons and ECharts for charts.

## Verification

- For frontend changes, run `npm run check`, `npm run lint`, `npm test` and build the affected apps.
- For Go changes, run `go -C backend test ./...`.

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

When the user types `/graphify`, use the installed graphify skill or instructions before doing anything else.

Rules:
- When graphify-out/graph.json exists, run `graphify query "<question>"` before your first grep, search or source-file read for a codebase question, and put this rule in every subagent prompt that explores code. Read raw files only for lines the graph or an earlier read already located. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. When the answer is under a Markdown heading, `graphify section "<heading>"` prints that section's text, so the .md need not be opened. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- Dirty graphify-out/ files are expected after hooks or incremental updates; dirty graph files are not a reason to skip graphify. Only skip graphify if the task is about stale or incorrect graph output, or the user explicitly says not to use it.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
- A committed graphify-out/graph.json is rewritten whole on every build, so a large diff to it in a pull request is expected. Do not flag it as churn or suggest skipping the graph rebuild or its hooks.
