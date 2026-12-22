# Maiar v0.1

Maiar is an experimental canvas for working with coding agents. Put prompts, replies, changes, and files on the canvas. Follow a branch when you want to focus, or see several approaches together.

## Get started

Use Node.js 24 or newer and a recent Git. From the Maiar clone, install dependencies and pass the root of the Git project you want agents to work on.

```sh
npm ci
npm run live -- /absolute/path/to/your/project
```

Open [Maiar Live](http://127.0.0.1:4173/). Give each draft an agent using the picker. Install Codex CLI or Claude Code if you want to use that provider. Sign in with `codex login` or `claude auth login --claudeai` for subscription runs. Maiar only checks the login for the agent you run.

Keep the terminal open while you use Maiar. Press Ctrl+C in that terminal to stop it.

### Use oMLX or another local Responses endpoint

Start the local model server. Choose a model that supports tool calls through the OpenAI Responses API. Copy `.env.example` to `.env.local` in the Maiar clone. Set the base URL and exact model ID:

```dotenv
MAIAR_LOCAL_BASE_URL=http://127.0.0.1:8000/v1
MAIAR_LOCAL_MODEL=your-model-id
# MAIAR_LOCAL_API_KEY=your-local-server-key
```

Use the port and authentication settings shown by your server. Restart Maiar and choose **Local** in the draft. This option uses Codex CLI with a local model provider and requires no ChatGPT sign-in. Maiar accepts loopback endpoints for this option. Servers that only implement Chat Completions need a Responses-compatible adapter. [oMLX setup](https://github.com/jundot/omlx) · [Codex custom providers](https://developers.openai.com/codex/config-advanced#custom-model-providers)

## Run now or run later

- **Run now** starts unchecked on new Live drafts. Check it to send an individual prompt. The agent edits the project folder you opened.
- **Leave Run now unchecked** to prepare a draft. Drag its teal connector to a prerequisite draft, or use **Dependencies**. Context links pass reference material. Dependency links also determine when the agent can start and which saved code it receives.
- **Select the deferred drafts and click Run.** Use Shift-click, Shift-drag, or the selection tool. Select any unfinished prerequisites in the same batch. Independent jobs can run in parallel. Each job gets its own worktree. A dependent job waits for all its inputs. If their changes conflict, Maiar leaves the conflict in that job’s worktree and stops that branch.
- **Run in stages for manual approval.** Run the first group and leave later drafts unselected. Review the first results and select the next group when you are ready.

## Checkpoints and worktrees

A **checkpoint** is a saved picture of the project files. Maiar keeps it in local Git, including edits that you have not committed. A checkpoint leaves your branch and staging area alone. Use **Checkpoints** to save the current state or compare two saved states.

A **worktree** is a separate folder containing a copy of the project at a saved revision. For example, save a checkpoint before changing the API. Open Terminal at that checkpoint to inspect the old API while your usual project folder keeps the new code.

Direct runs edit your usual folder. Maiar tries to save a before and after checkpoint around each run. Deferred runs start from one checkpoint and edit separate folders. Open a result’s **Worktree** to copy its path or open macOS Terminal there.

On a completed worktree result, choose **Apply to checkout**. The preview shows the full Git patch from the starting checkpoint, including prerequisite changes. Check the patch and confirm **Apply unstaged changes**. Maiar rechecks the current files before applying and leaves the staging area as it was. If the check reports a conflict, review your local edits and choose **Check again**. The patch contains the saved result. Later edits you make in the worktree stay in that folder.

Checkpoints include tracked files and non-ignored untracked files. Git stores the files as Git sees them. Ignored build output, installed dependencies, and unsaved editor buffers are outside the snapshot. A worktree may need its own dependency install. The Terminal launch button uses macOS Terminal. You can copy the path and use another terminal.

## Where your data goes

| Data | Where it lives |
| --- | --- |
| Canvas nodes, drafts, replies, links, diffs, and dropped files | IndexedDB in your browser profile. Maiar uses the `maiar` database, with a record per absolute project path. |
| Checkpoints and saved worktree revisions | Git objects in the project’s local repository. Maiar uses worktree-scoped refs under `refs/worktree/maiar/`. These refs do not advance your branch. |
| Worktree files and local edits | Detached Git worktrees in your OS temporary directory, usually named `maiar-worktree-…`. Maiar leaves the folders on disk. Save any edits you want to keep before cleaning up a worktree. |
| Subscription credentials | The Codex and Claude CLIs manage their own logins. Maiar does not store those credentials in the canvas. |
| Local model settings and API key | Environment variables or `.env.local` in the Maiar clone. The key stays out of the web bundle and canvas. Keep it out of Git. |

Maiar Live listens on `127.0.0.1` and uses a local browser connection. Maiar has no hosted canvas storage or telemetry. Clearing browser site data removes the canvas for that origin. It leaves project files, Git checkpoints, and worktrees on disk.

A run passes the prompt and selected reference material to the chosen agent. Attached text may be included in the prompt. Project file chips pass relative paths. The agent can read files in its checkout, including ignored files, and may send file contents or tool results to its model provider. Cloud subscription runs use the provider’s service and data terms. The **Local** option sends inference requests to the configured model server. That server and the agent CLI have their own settings and logs.

## Development

```sh
npm test
npm run lint
npm run build
```

This is a local prototype for trusted projects. Keep backups. Review agent changes before applying them. A worktree isolates Git changes from your main checkout. Agent permissions come from the agent CLI. The browser coordinates deferred runs, so keep its tab open until they finish.
