# AGENTS.md

- Treat `pyproject.toml` (and `agent-web/package.json`), `Makefile`, and `.vscode/` as the
  source of truth for config, boundaries, and editor parity.
- Exercise the requested behavior with a focused example or regression test.
- Prefer public APIs. Isolate dependency workarounds in `_shims/` with
  `SHIM(package): reason` and `Remove when: package >= X.Y` comments.
- Run `make check` during development and `make gate-full` before delivery.
  Report what the example demonstrated and any relevant coverage gaps.
- Use Conventional Commits. Run `make check-commits` once a base branch
  exists. Activate local hooks with `make hooks`.

## Web development

- Before editing the web UI, CSS, or browser behavior, follow
  [.agents/skills/modern-web-guidance/SKILL.md](.agents/skills/modern-web-guidance/SKILL.md).
  Search for the applicable patterns, retrieve the guides, and verify the result.
- Use [.agents/skills/chrome-extensions/SKILL.md](.agents/skills/chrome-extensions/SKILL.md)
  for Chrome extension work only.
- Both skills come from [GoogleChrome/modern-web-guidance](https://github.com/GoogleChrome/modern-web-guidance/tree/583b65a74d801452949eee62242c1e432b804b1e/skills).
  Keep the project-local Claude links pointing at the same files.
