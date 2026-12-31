# Maiar

A visual canvas for multi-agent work. Development environment as a mindmape, basically. Watch this video for an overview.

![](maiar_screenshot_1.png)

## Video overview

[![Maiar overview video](https://img.youtube.com/vi/9C2wIZ6R-ck/0.jpg)](https://www.youtube.com/watch?v=9C2wIZ6R-ck)

## Quick start

Install Node.js 24+, Git, and your agent’s CLI. From the Maiar clone, run:

```sh
npm ci
# For cloud agents, run codex login, claude auth login --claudeai, or agy login
npm run live -- /absolute/path/to/project
```

## On the canvas

- Press `/` for a prompt. Choose **Explore** for read-only access or **Edit** (default) to allow changes.
- Ask an agent to **draw a map in maiar** to explain something
- Paste or drop text, images and files anywhere. Open an image to annotate it. Provide is as context for a prompt.
- Press `T` for a terminal in the project folder. The node shows its output live, and you can attach it to a prompt.
- Drag the violet link on a draft to any node to attach it as context.
- Open **Files** or click a path in a reply to browse the project tree next to one file. Select lines to ask a question or pin a snippet.
- Continue from a reply or branch from an earlier node. Shift-select nodes to move, group, or arrange them.

`Ctrl/⌘ K` finds nodes, files and actions. `Ctrl/⌘ Z` undoes canvas edits, not file changes. Press `?` for everything else. Theme and scroll behavior are in settings.

## Configuration and storage

Copy [`.env.example`](.env.example) to `.env.local` for optional settings. Pass `--port 4180` after `npm run live --` to override `MAIAR_PORT`.

Codex runs commands in its own sandbox. In Edit, Claude runs them inside [Claude Code’s sandbox](https://code.claude.com/docs/en/sandboxing). Linux needs `bubblewrap` and `socat` for that; macOS needs nothing extra. Without a working sandbox, Claude can still edit but not run anything.

For [Antigravity](https://antigravity.google/docs/cli/headless/), install `agy` on your PATH and sign in. Maiar loads `agy models` at startup. Explore uses plan mode and denies writes, commands, MCP, browser execution and downloads. Edit uses accept-edits mode. It can’t receive images from Maiar.

At startup, Maiar looks for [Pi](https://pi.dev/) on `PATH` and lists models offline with extensions disabled. **Pi appears in the picker only if discovery succeeds and returns models.** If it’s missing, run this in the same terminal you use to start Maiar, then restart Maiar after fixing any errors or changing models.

```sh
pi --offline --no-approve --no-extensions --no-mcp --no-skills --no-prompt-templates --no-themes --list-models
```

Canvases live in browser storage per port and project path. CLIs keep separate session histories on disk. Switching agents shares branch text with the new provider. Agents may also send file contents, including ignored files.

Terminals run as you, with no sandbox. Maiar listens only on this computer, and accepts only browsers you connected with its link. To disconnect them all, delete `~/.cache/maiar/browsers` and restart Maiar.

## Development

```sh
npm test
npm run lint
npm run build
```

# Some random ideas

- Worktrees (per node? per linear path?)
- Context as a programmable pipeline (Connect several inputs to a node that transforms them. Summarize branches into a decision, extract constraints, request an independent critique, compress a session, etc. Reuse the result in later prompts and keep links to its sources.)
- Living requirements (Write a property the implementation must maintain. Connect it to an implementation branch and check it again after relevant.)
- Conditional/speculative execution (Draw paths that run with conditions, e.g. test fail -> fix/review path triggered)
- Time travel (Edit an earlier prompt and generate an alternative downstream path; preserve the original, both can be used for further context)
- Fork & merge with conditions (e.g. fork - give two agents the same problem independently, ask a third to pick the solution, merge - chosen solution continues the linear path downstream)
- Background agents (prompt node watches for file change, db commit, signal etc and runs)
- Export canvas (maybe attach it to a pull request)
- Multiplayer!

## License

[MIT](LICENSE)
