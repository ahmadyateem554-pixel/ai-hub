# Working on AI Hub

Rules for anyone (person or AI agent) changing this repository.

1. **Push and sync every change to the public repo, however small.** Code, docs, defaults, wording, a typo. Nothing
   stays only on one machine.
2. Before each commit: run `npm test` (must pass), add a line to `CHANGELOG.md` under "Unreleased", and record any
   choice in `docs/DECISIONS.md` (what, why, alternatives, how tested, what was not verified).
3. Never use permission-bypass flags (`--dangerously-skip-permissions`, `--yolo`, "approve everything"). Extra AIs get
   their `fullArgs` only when the user turns on Full control for them after the risk warning.
4. Never accept terms or sign in for the user. Installs and sign-ins run in a visible window.
5. Never install connectors or the council plugin into the user's own Claude, Codex, Copilot or agy configs.
6. Protect the ChatGPT and Gemini quotas: keep them on the tiers in `providers.js`.
7. Never commit `data/`, `dist/`, `node_modules/`, receipts, local notes, passwords, tokens or email addresses.
8. Report what was verified and what was not.

Docs: `README.md` (overview), `docs/SETUP.md`, `docs/USAGE.md`, `docs/TESTING.md`, `PLAN.md` (architecture and API),
`docs/DECISIONS.md` (decision log), `CHANGELOG.md`, `CONTRIBUTING.md`.
