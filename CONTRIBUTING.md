# Contributing

Fork the repo, make your change on a branch, run `npm test`, and open a pull request.

## Every change is logged and pushed

This project keeps a complete public record. For **every** change, however small:

1. `npm test` passes.
2. `CHANGELOG.md` gets a line under "Unreleased".
3. Any choice you made (a default, a model, a flag, wording, an approach tried and dropped) goes into
   `docs/DECISIONS.md`: what, why, the alternatives, how you tested it, and what you could not verify.
4. The change is committed and pushed to the public repo the same day. Do not keep local-only edits.
5. `git status` shows no private files (`data/`, `dist/`, receipts, notes, tokens, email addresses).

## Add a connector (no code)

A connector is a service your AIs can use during a run, such as Canva or Lovable. Any service with an official
remote MCP server that signs in with OAuth works.

1. Add an entry to `connectors` in `catalog.json`:

   ```json
   { "id": "notion", "name": "Notion", "by": "Notion", "url": "https://<official MCP URL>",
     "does": "Read and write pages in your workspace" }
   ```

   - `id`: lowercase letters and digits only. It becomes the tool prefix (`mcp__notion` for Claude).
   - `url`: the vendor's own HTTPS address from its documentation, not a third-party gateway.
   - `note` (optional): anything the user should know, such as credits it uses.
2. Restart AI Hub. The connector appears in Setup.

Connectors load only on AI Hub's own runs, through one AI (the first one picked of Claude, ChatGPT, Copilot). AI Hub
never writes them into the user's own Claude, Codex or Copilot settings.

## Add an AI

Users can add any command-line AI in Setup (AIs tab, "+ Add your own AI"); it is stored in their data folder. To ship
one for everyone, add it to `ais` in `catalog.json`:

```json
{ "id": "myai", "name": "My AI", "by": "Vendor", "plan": "What account it needs",
  "install": "winget install Vendor.MyAI", "login": "myai login", "loginHint": "optional text shown during sign-in",
  "run": "myai -p {prompt}", "fullArgs": "", "strengths": "what the planner should send it",
  "risk": "what can happen with full control", "untested": true }
```

- `run` is the command for one task. `{prompt}` is replaced by the task; without it the task goes to standard input.
  The AI must print its answer and exit.
- **Full control is off by default.** The AI then answers from an empty temporary folder and never sees the project.
  The user can turn it on per AI in Setup after reading `risk`; only then does it run in the project folder with
  `fullArgs` added. Reviews always run without project access.
- `install` and `login` run in a visible PowerShell window, so the user accepts the vendor's terms there.
- Set `untested` until someone has run it end to end.

For deeper support (live progress, usage meters, file-change tracking, model tiers), write a dedicated adapter in
`providers.js` like `claude`, `codex`, `gemini` and `copilot`, and add a fake adapter so `npm test` covers it.

## Checked and left out (December 2026)

| AI | Why |
|---|---|
| Qwen Code, DeepSeek, GLM (Zhipu), MiniMax | Need an API key or plan key; no account sign-in. |

Grok Build, Kimi Code, Mistral Vibe and Kiro are offered with full control off by default; their commands come from
the vendors' docs and are marked untested.
