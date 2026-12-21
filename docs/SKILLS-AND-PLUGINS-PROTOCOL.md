# Skills & plugins utilisation protocol (permanent)

Owner, 2026-12-21 19:16 IST: "PERMANENT SKILLS & PLUGINS UTILISATION PROTOCOL ... This is a permanent
instruction, not a one-time request."

This works together with — and does not replace or repeat — two existing rules:
* the `shantaz-erp-tool-router` skill, which picks the tools for each task type; and
* the "Required tools on every task" section of `CLAUDE.md` (tool-router + zero-mistake gate at start,
  review-council + code-review + qa-my-app before merge, post-deploy-watch after a Live deploy).

The approved tools, grouped by task type, are listed in `docs/SKILLS-REGISTRY.md`.

## Every task follows these steps
1. **Understand** the owner's requirement.
2. **Find** the relevant installed skills, plugins and tools (`shantaz-erp-tool-router` + `docs/SKILLS-REGISTRY.md`).
3. **Load** the applicable skills BEFORE implementation.
4. **Choose** the development approach: FAST / STANDARD / DEEP (`docs/DEVELOPMENT-SPEED-PROTOCOL.md`).
5. **Implement, test, review independently, and document.**

The owner never has to remind anyone to use skills. Every task report ends with a line
`Skills/plugins used: <names>` that names the tools used, or says why none applied.

## Rules for new tools
- Install only free tools (no paid subscriptions, services or infrastructure).
- Use official, maintained or trusted sources only.
- Review the code, the permissions it asks for and its security before installing.
- Test it in TRIAL first.
- Never expose credentials or company data to a tool.
- No third-party tool may get unrestricted production access.
- Install no duplicates of a tool already in the registry.
- Do not change TRIAL or LIVE integrations or configs to make a tool work.
- Ask the owner before granting any sensitive permission or making any production-related change.

A new tool is added to `docs/SKILLS-REGISTRY.md` only after all of the review steps above have passed.
