# Maiar

A local canvas for exploring code with Codex, Claude Code, Antigravity, or Pi. Branch conversations, pin snippets, and review Git changes alongside the prompts that produced them.

## Quick start

Install Node.js 24+, Git, and your agent’s CLI. From the Maiar clone, run:

```sh
npm ci
# For cloud agents, run codex login, claude auth login --claudeai, or agy login
npm run live -- /absolute/path/to/project
```

Open [127.0.0.1:4173](http://127.0.0.1:4173/). Maiar rejects `localhost`. Keep the tab and terminal open while agents run.

## On the canvas

- Press `/` for a prompt. Choose **Explore** for read-only access or **Edit** (default) to allow changes. The node shows what the agent is doing while it runs.
- Press `N` for a note. Paste or drop text, images and files anywhere.
- Blue links carry the conversation. Violet links carry extra context. Drag the violet link on a draft to any node to attach it, and check the chips for what the agent will receive.
- Open **Files** or click a path in a reply. Select lines to ask a question or pin a snippet.
- Continue from a reply or branch from an earlier node. Shift-select nodes to move, group, or arrange them.
- Click the Git branch to review all changes.

`Ctrl/⌘ K` finds nodes, files and actions. `Ctrl/⌘ Z` undoes canvas edits, not file changes. Press `?` for everything else. Theme and scroll behavior are in settings.

**All branches share one checkout.** Stopping a run leaves edits on disk. Use trusted projects and back up your work first.

## Configuration and storage

Copy [`.env.example`](.env.example) to `.env.local` for optional settings. Pass `--port 4180` after `npm run live --` to override `MAIAR_PORT`.

For [Antigravity](https://antigravity.google/docs/cli/headless/), install `agy` on your PATH and sign in. Maiar loads `agy models` at startup. Explore uses plan mode and denies writes, commands, MCP, browser execution and downloads. Edit uses accept-edits mode. It can’t receive images from Maiar.

At startup, Maiar looks for [Pi](https://pi.dev/) on `PATH` and lists models offline with extensions disabled. **Pi appears in the picker only if discovery succeeds and returns models.** If it’s missing, run this in the same terminal you use to start Maiar, then restart Maiar after fixing any errors or changing models.

```sh
pi --offline --no-approve --no-extensions --no-mcp --no-skills --no-prompt-templates --no-themes --list-models
```

Pi handles credentials and model connections. Check the provider before sending a prompt. Pi can list both local and hosted models.

Pi can read and search files in Explore mode. Edit adds file editing and writing. Shell commands, extensions and MCP are disabled. Pi has no filesystem sandbox. Use trusted projects only.

Canvases live in browser storage per port and project path. CLIs keep separate session histories on disk. Switching agents shares branch text with the new provider. Agents may also send file contents, including ignored files.

## Development

```sh
npm test
npm run lint
npm run build
```
