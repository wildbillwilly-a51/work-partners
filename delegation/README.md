# Local Work Partners

“Have another Codex update the setup instructions in garden and tell me what changed.”
Then try “Ask them why they chose that example.” The lead follows up and brings
the answer back to this chat. Ask for an opinion when you only want discussion.

This optional connection works in a chat or coding app that supports local
MCP commands over stdio. The app starts it when needed. You can keep using
desktop consultations, the standalone runner and existing connections as before.

## Set up once

On the machine or inside the workspace containing the actual files, use Node
24.2 or later, Git and a signed-in Codex CLI. In this folder, run
`npm ci --ignore-scripts --no-audit --no-fund`. Add a local MCP command to
your trusted chat app. For example, for a checkout at `/projects/garden`:

```json
{
  "mcpServers": {
    "work-partners": {
      "command": "node",
      "args": ["/opt/work-partners/delegation/local-partners.mjs", "/projects/garden"]
    }
  }
}
```

Use the actual absolute path to the script and each Git checkout. Add more
paths as separate arguments if needed. Their folder names must be distinct.
For a worktree select that exact directory. A copy on another machine has
different files. Only enable this in trusted sessions that may assign work
in those folders. Scope the connection per project where available.

Start a new chat. The tools carry the conversation instructions, so a chat
that cannot run shell commands needs no file-reading step. Keep your host's
normal approvals. Ask in your own words for another opinion or for specific
work to be done. A request for an opinion does not authorize edits.
A supervised session can ask before allowing an external tool or reading a
separately installed skill. No native collaboration tools are needed.

## What runs

- Codex is the default. To offer an installed Claude Code too, set the command
  environment variable `WORK_PARTNERS_AGENTS` to `codex,claude`. Each CLI
  uses its own sign-in and account limits. The lead chooses the requested partner.
- `work_partner` starts a conversation or continues one using `follow_up`.
  Advice uses Codex read-only or Claude file-reading tools. Delegation gives
  Codex workspace-write or Claude normal permissions for editing and shell
  commands. Assign one writer at a time. Keep other editors out of that
  checkout during assigned edits. File read access can extend beyond it.
- `check_partner` retrieves the saved result by job ID. The lead keeps the
  chat active, answers questions and returns the outcome. A completed turn
  can still report a blocker. If interrupted, check the job before starting
  more work. A repeated request ID retrieves the original job. An unknown
  outcome means check the files first. There is no automatic resend or later post.
- Keep `~/.a51/work-partners/local` private and outside the checkouts.
  It holds job receipts, replies and CLI output. Native sessions have their
  own history. Set `WORK_PARTNERS_THREAD_ID` per conversation if your host
  provides no native session ID. Without an ID, chats share the default scope.
  Use unique
  request IDs and treat job IDs as private. This is a single-owner tool.

## Optional non-coding advice

Only for explicitly requested OpenAI API discussions, supply both
`WORK_PARTNERS_OPENAI_MODEL` and `WORK_PARTNERS_OPENAI_KEY` through the
host's protected environment settings. Keep the key out of files and chats.
Leave either unset to omit `ask_openai`. API calls may cost money. Leave
approval enabled for that tool. The lead must have the user's explicit
permission to use the API for this discussion. The tool sends the message and
its prior discussion on follow-up, with no project tools or automatic file
access. Text is saved locally. CLI workers do not receive this key.

## Offline check

Run `node --test test/local-partners.test.mjs` from this folder. The tests
use disposable checkouts and simulated workers and API replies.
