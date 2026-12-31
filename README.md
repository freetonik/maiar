# Maiar

A local canvas for exploring code with Codex, Claude Code, Antigravity, or Pi. Branch conversations, pin snippets, and review Git changes alongside the prompts that produced them.

![](maiar_screenshot_1.png)

## Quick start

Install Node.js 24+, Git, and your agent’s CLI. From the Maiar clone, run:

```sh
npm ci
# For cloud agents, run codex login, claude auth login --claudeai, or agy login
npm run live -- /absolute/path/to/project
```

## On the canvas

- Press `/` for a prompt. Choose **Explore** for read-only access or **Edit** (default) to allow changes. In Edit, Codex and Claude can also run commands such as tests. The node shows what the agent is doing while it runs, then how long it took, the tokens it used and the commands it ran.
- Ask Codex or Claude how something works and it can **draw a map in maiar**: code and notes joined by labelled arrows, grouped below its reply.
- Press `N` for a note. Paste or drop text, images and files anywhere. Open an image to draw on it and point something out to the agent.
- Images an agent makes appear under its reply, up to four per run. Other files it makes are listed on the node. Files in ignored folders show up only if the reply names them.
- Press `T` for a terminal in the project folder. The node shows its latest output, and you can attach it to a prompt. Its shell runs until you delete the node or stop Maiar.
- Blue links carry the conversation. Violet links carry extra context. Drag the violet link on a draft to any node to attach it, and check the chips for what the agent will receive.
- Open **Files** or click a path in a reply to browse the project tree next to one file. Select lines to ask a question or pin a snippet.
- Continue from a reply or branch from an earlier node. Shift-select nodes to move, group, or arrange them.

`Ctrl/⌘ K` finds nodes, files and actions. `Ctrl/⌘ Z` undoes canvas edits, not file changes. Press `?` for everything else. Theme and scroll behavior are in settings.

## Configuration and storage

Copy [`.env.example`](.env.example) to `.env.local` for optional settings. Pass `--port 4180` after `npm run live --` to override `MAIAR_PORT`.

Codex runs commands in its own sandbox. In Edit, Claude runs them inside [Claude Code’s sandbox](https://code.claude.com/docs/en/sandboxing). Linux needs `bubblewrap` and `socat` for that; macOS needs nothing extra. Without a working sandbox, Claude can still edit but not run anything. Claude’s commands:

- can write in the project, except its `.git` folder, and in a few temporary folders. They can delete uncommitted work.
- have no internet access, so install dependencies yourself first. Tests can start local servers. On macOS that also lets commands connect to anything else listening on your computer, such as a database or a dev server. On Linux they can’t.
- can read Maiar’s environment variables and most of your files, except where common browsers keep Maiar’s key. Whatever they print goes to Claude.

For [Antigravity](https://antigravity.google/docs/cli/headless/), install `agy` on your PATH and sign in. Maiar loads `agy models` at startup. Explore uses plan mode and denies writes, commands, MCP, browser execution and downloads. Edit uses accept-edits mode. It can’t receive images from Maiar.

At startup, Maiar looks for [Pi](https://pi.dev/) on `PATH` and lists models offline with extensions disabled. **Pi appears in the picker only if discovery succeeds and returns models.** If it’s missing, run this in the same terminal you use to start Maiar, then restart Maiar after fixing any errors or changing models.

```sh
pi --offline --no-approve --no-extensions --no-mcp --no-skills --no-prompt-templates --no-themes --list-models
```

Pi handles credentials and model connections. Check the provider before sending a prompt. Pi can list both local and hosted models.

Pi can read and search files in Explore mode. Edit adds file editing and writing. Shell commands, extensions and MCP are disabled. Pi has no filesystem sandbox. Use trusted projects only.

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
