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

## Run prompts

Write a prompt, choose one or more agents, and press Enter or the send button. The agents edit the project folder you opened. Runs in the same project happen one after another. Stop ends a run and leaves its edits on disk. Drag a draft’s blue connector to another node to add it as context.

## Coming from an earlier version

Checkpoints and worktrees were removed. Saved canvases still open, deferred drafts become normal drafts, and dependency links become context links.

Maiar leaves old worktree folders and the Git refs under `refs/worktree/maiar/` in place. List the folders with `git worktree list`, and remove one you no longer need with `git worktree remove <path>`.

## Where your data goes

| Data | Where it lives |
| --- | --- |
| Canvas nodes, drafts, replies, links, diffs, and dropped files | IndexedDB in your browser profile. Maiar uses the `maiar` database, with a record per absolute project path. |
| Subscription credentials | The Codex and Claude CLIs manage their own logins. Maiar does not store those credentials in the canvas. |
| Local model settings and API key | Environment variables or `.env.local` in the Maiar clone. The key stays out of the web bundle and canvas. Keep it out of Git. |

Maiar Live listens on `127.0.0.1` and uses a local browser connection. Maiar has no hosted canvas storage or telemetry. Clearing browser site data removes the canvas for that origin. It leaves project files on disk.

A run passes the prompt and selected reference material to the chosen agent. Attached text may be included in the prompt. Project file chips pass relative paths. The agent can read files in its checkout, including ignored files, and may send file contents or tool results to its model provider. Cloud subscription runs use the provider’s service and data terms. The **Local** option sends inference requests to the configured model server. That server and the agent CLI have their own settings and logs.

## Development

```sh
npm test
npm run lint
npm run build
```

This is a local prototype for trusted projects. Commit or back up your work before running agents. Agents edit your files directly, so review the changes before committing them. Agent permissions come from the agent CLI.
