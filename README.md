# Maiar v0.1

Maiar is an experimental canvas for working with coding agents. Put prompts, replies, changes, and files on the canvas. Follow a branch when you want to focus, or see several approaches together.

## Get started

You need Node.js 24 or newer, a recent Git, and at least one agent: Codex CLI, Claude Code, or a [local model](#use-omlx-or-another-local-responses-endpoint).

1. Install dependencies in the Maiar clone. Run this again if you move the clone to another operating system.

   ```sh
   npm ci
   ```

2. Sign in to the agent you want to use. Maiar only checks the login for the agent you run.

   ```sh
   codex login
   claude auth login --claudeai
   ```

3. Start Maiar with the full path of the Git project you want agents to work on.

   ```sh
   npm run live -- /absolute/path/to/your/project
   ```

4. Open [http://127.0.0.1:4173/](http://127.0.0.1:4173/). Use this exact address. Maiar rejects others, including `localhost`.

Keep the terminal and the browser tab open while agents run. Press Ctrl+C in the terminal to stop Maiar and any running agent. Press it again to stop at once.

### Use another port

Use `--port` to open another project on a different port:

```sh
npm run live -- --port 4180 /absolute/path/to/another/project
```

To change the default, set `MAIAR_PORT` in your shell or copy `.env.example` to `.env.local` and edit it. The `--port` option takes precedence. Each port has its own canvas because browsers store data per address.

### Start from the project folder

You can also run Maiar from inside your project. This way of starting does not read `.env.local`.

```sh
node /path/to/maiar/server/live.mjs .
```

### Use oMLX or another local Responses endpoint

Start the local model server. Choose a model that supports tool calls through the OpenAI Responses API. Copy `.env.example` to `.env.local` in the Maiar clone. Set the base URL and exact model ID:

```dotenv
MAIAR_LOCAL_BASE_URL=http://127.0.0.1:8000/v1
MAIAR_LOCAL_MODEL=your-model-id
# MAIAR_LOCAL_API_KEY=your-local-server-key
```

Use the port and authentication settings shown by your server. Restart Maiar and choose **Local** in the draft. This option uses Codex CLI with a local model provider and requires no ChatGPT sign-in. Maiar accepts loopback endpoints for this option. Servers that only implement Chat Completions need a Responses-compatible adapter. [oMLX setup](https://github.com/jundot/omlx) · [Codex custom providers](https://developers.openai.com/codex/config-advanced#custom-model-providers)

## Run prompts

Write a prompt, choose one or more agents, and press Enter or the send button. The agents edit the project folder you opened. Runs in the same project happen one after another. Stop ends a run, leaves its edits on disk and shows them in the result’s Diff. Closing the tab also stops runs, but their diff is not saved. Binary files and files over 1 MiB are listed in Diff without their contents. Drag a draft’s blue connector to another node to add it as context.

### Explore code and review changes

- Click a filename in **Files** or a path in a reply to open it. The viewer supports Git-listed text files up to 1 MiB. Select text or click the first line number and Shift-click the last. **Ask about lines** opens an Explore draft containing the selected code. **Pin snippet** saves a snapshot on the canvas.
- Choose **Explore** for read-only investigation. Codex and Local use the read-only sandbox. Claude gets only Read, Glob and Grep. **Edit** allows checkout changes and remains the default for new blank prompts. Changing modes starts a new CLI session with the branch text.
- Click the Git branch and changed-file count to view the combined changes from HEAD, including staged, unstaged and untracked files. The indicator refreshes every five seconds while the tab is visible.
- Click the bell to opt into desktop notifications. Leave Maiar open while agents work. Running nodes show elapsed time starting when they leave the queue.
- Use **Note** for standalone Markdown. A node’s menu lets you rename it, edit a note or copy a sent prompt into a new editable branch. **Arrange** lays out selected nodes in a grid and moves fully selected groups together.

### Continue a conversation

Reply to an agent node to continue from that point. A same-agent follow-up at the tip of a thread resumes the existing CLI session, including its tool history. This also works for Local runs through Codex. Branching from an earlier reply or retrying a prompt starts a new session with the branch text up to that point. All branches still see the same working directory and edits.

Switching agents sends the new provider the prompts and replies along that branch. Maiar also uses this text when a saved session is missing, a previous continuation was interrupted, or the reply predates session storage. Replay is limited to 64,000 characters, less for large requests. Longer histories keep the opening goal, excerpts from older turns and the latest text. Replay omits tool logs and past attachments. Link any files or other nodes you want to send again.

Remove the parent chip to start fresh. Quoting text or selecting a diff excerpt also starts a fresh conversation with just the selection and any other inputs you add. Linking a node as extra context includes that node alone.

## Coming from an earlier version

Checkpoints and worktrees were removed. Saved canvases still open, deferred drafts become normal drafts, and dependency links become context links.

The first time you open this version, it upgrades the canvas data in your browser. Close other Maiar tabs first. Older versions cannot open the data afterwards. Results no longer show which worktree they came from, so save any worktree changes you still need before upgrading.

Maiar leaves old worktree folders and the Git refs under `refs/worktree/maiar/` in place. List the folders with `git worktree list`, and remove one you no longer need with `git worktree remove <path>`.

## Where your data goes

| Data | Where it lives |
| --- | --- |
| Canvas nodes, drafts, replies, links, diffs, and dropped files | IndexedDB in your browser profile. Maiar uses the `maiar` database, with a record per absolute project path. |
| Agent conversations | Maiar saves CLI session IDs and tracks the latest reply for each session in IndexedDB. The CLIs store their own session histories on disk, which may include prompts, attachments and tool output. Deleting a canvas or node does not erase those histories. |
| Subscription credentials | The Codex and Claude CLIs manage their own logins. Maiar does not store those credentials in the canvas. |
| Local model settings and API key | Environment variables or `.env.local` in the Maiar clone. The key stays out of the web bundle and canvas. Keep it out of Git. |

Maiar Live listens on `127.0.0.1` and uses a local browser connection. Maiar has no hosted canvas storage or telemetry. Clearing browser site data removes the canvas for that origin. It leaves project files on disk.

A run passes the prompt, conversation history and selected reference material to the chosen agent. Attached text may be included in the prompt. Project file chips pass relative paths. The agent can read files in its checkout, including ignored files, and may send file contents or tool results to its model provider. Cloud subscription runs use the provider’s service and data terms. The **Local** option sends inference requests to the configured model server. That server and the agent CLI have their own settings and logs.

## Development

```sh
npm test
npm run lint
npm run build
```

This is a local prototype for trusted projects. Commit or back up your work before running agents. Agents edit your files directly, so review the changes before committing them. Agent permissions come from the agent CLI.
