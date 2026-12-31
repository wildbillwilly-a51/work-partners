# Work partners

Let Codex and Claude Code discuss a project using their existing native CLIs.
The app receiving your task leads. In a consultation the selected peer stays
read-only and contributes ideas, evidence, questions and challenges. Work toward
useful ideas, a conclusion, tradeoff or next test. The default is the other tool;
an explicitly requested same-tool peer is also supported.

For hands-on assignments or chats that cannot run commands, add the
[optional local partner tools](delegation/README.md). The lead can give
another agent the edits you request and bring the result back here.
Ask in your own words, for example “Get another opinion on this plan” or
“Have another Codex fix the typo in the guide.” Follow up with “Ask them
why they chose that example” to continue with the same partner.

## Portable download

Download the versioned portable ZIP and `SHA256SUMS` from the
[latest release](https://github.com/wildbillwilly-a51/work-partners/releases/latest).
Compare the ZIP's SHA-256 with the checksum and the digest shown by GitHub
before extracting. On Windows use `Get-FileHash -Algorithm SHA256 <zip-path>`.
On Linux run `sha256sum -c SHA256SUMS` in the download directory.
The checksum detects changed bytes. It relies on your trust in this repository.
The ZIP contains the local tools, locked dependency list, tests and NOTICE.
Follow [local setup](delegation/README.md) to install the dependencies.
The desktop runner and optional extras are available in the full checkout.

ChatGPT is an optional extra step, never part of the default installation; see
[Optional: ChatGPT](#optional-chatgpt).

Source-available, free to install and use on your own computers. Redistribution,
commercial distribution and publication of modified versions require written
permission. This is not an open-source license. See [NOTICE](NOTICE).

## Desktop requirements

- Python 3.12+ and Git on the local computer.
- The selected peer's compatible native CLI, working sign-in, model access and
  available account quota. Same-tool use needs only that tool's CLI; exercising
  all four lead/peer pairings needs both CLIs.
- A local Git checkout to review, and permission to save private task state
  outside it, in your home directory.

The peer runner requires no server, SDK, private infrastructure or memory connector. Windows
is the acceptance-tested platform. macOS/Linux live operation is unverified.
Linked installation roots are refused, which can affect POSIX temporary paths.

## Install from Codex or Claude Code

Give either agent the Work Partners repository link or checkout path and say
**“Install Work Partners on this computer.”** This installs the Claude Code and
Codex skill, the shared runner and their prerequisites. It does not set up
ChatGPT.

The installing agent:

1. Checks the requirements above. If Python 3.12+, Git or the peer's CLI is
   missing, it tells the user what it will install and installs it with the
   computer's usual package manager (for example `winget` on Windows). The user
   completes any sign-in to the new CLI; the agent never handles credentials.
2. Runs the commands below from the checkout and reports the doctor result.

On Windows:

```powershell
python -B skills/work-partners/scripts/partner.py doctor --project .
python -B scripts/install-desktop-partners.py
python -B "$env:USERPROFILE/.a51/work-partners/partner.py" doctor --project "C:/path/to/project"
```

On macOS/Linux, use a Python 3.12+ executable, usually `python3`:

```bash
python3 -B skills/work-partners/scripts/partner.py doctor --project .
python3 -B scripts/install-desktop-partners.py
python3 -B "$HOME/.a51/work-partners/partner.py" doctor --project /path/to/project
```

The installer places matching personal skills in both agents' configuration
directories and one shared runner at `~/.a51/work-partners/partner.py`. It records
source ownership and hashes in `~/.a51/work-partners/installation.json`. The `.a51`
folder and `A51_PARTNER_*` environment names are compatibility names with no
private-service dependency. The installer changes no sign-ins or model settings.
It adds one Stop hook to each app's hook settings (`~/.claude/settings.json`,
`~/.codex/hooks.json`), keeping other hooks and backing up a changed file under
`~/.a51/work-partners/rollback/`; trust it once with `/hooks` in Codex, or pass
`--no-hooks` to skip it. The hook holds a lead's turn once when a partner's
questions for the owner were not shown to the owner word for word, then warns the
owner about any still missing.
It refuses locally modified files, linked/overlapping destinations and installation
inside the source checkout.

Custom config roots follow CODEX_HOME and CLAUDE_CONFIG_DIR. Explicit installer
`--codex-root <dir>` / `--claude-root <dir>` options take precedence; these must be
the roots used by the corresponding CLIs. Changing a root leaves the old copies
untouched. For an isolated test, `--home <temporary-dir>` ignores those environment
variables unless explicit root options are supplied.

## Check compatibility

`doctor` uses CLI version/help and Git metadata probes with bounded timeouts. It
makes no model request, sign-in change or task-state write. Vendor startup activity
is outside the check's control. Use `--lead codex` to check the Claude peer,
`--lead claude` for Codex, or the default to check both. `--peer codex` or
`--peer claude` checks only that peer, overriding `--lead`; use this on a
single-tool installation.

A pass verifies advertised flags only. Sign-in, model entitlement, remaining
quota, native settings/fallback support, sandbox enforcement and live delivery
remain unverified. The state-write estimate is advisory, especially for Windows
ACLs. Missing or hidden required flags fail the check; do not remove safety flags
to make an incompatible CLI pass. There is no minimum CLI-version guarantee.

CLIs are found on PATH; Windows can use an existing bundled Codex desktop engine.
`A51_PARTNER_CODEX_CLI` / `A51_PARTNER_CLAUDE_CLI` select explicit trusted files.
Git and peer executable paths are resolved to absolute paths, and executables
inside the reviewed checkout are refused.

## Use

Ask either agent to use work-partners for a second opinion or a discussion of
your current project. New chats discover the skill; an existing chat can reread
the installed SKILL.md. [Usage](docs/desktop-partners.md) covers manual commands,
follow-ups and safeguards. [Testing](docs/testing.md) covers offline and explicit
live checks.

For an explicitly requested same-tool review, use `ask --lead codex --peer codex`
or `ask --lead claude --peer claude` with the usual project/request arguments.
Follow-ups retain the saved peer when `--peer` is omitted. Peer selection does
not automatically change when a tool is missing or quota-limited.

Peer defaults follow each vendor's current mainstream model at high effort, so a
new release is picked up without editing anything: the latest Opus (Claude
Code's `opus` alias) and the first-ranked model in Codex's own account model
list. `partner.py models` lists valid choices; intentional `--model` / `--effort`
overrides are checked against them. Access depends on your account; no automatic capability
downgrade is made. Native classifier fallback remains subject to native policy.

Read-only access is not secret redaction. Peers can read untracked/ignored files
in the authorized project, and Codex's read-only sandbox blocks writes but does
not confine reads to the project. Context and source read by the peer go through
your native CLI account; choose approved projects and context. New tasks are
partner tasks: the peer also receives your recent typed messages and dialog
choices from the lead's chat, with the lead messages they answered (pasted
blocks and attachments the app marks are left out; likely secrets are removed by
pattern, which can miss some), may read a memory export folder you configure,
and can search and fetch public web pages. A lead's withheld position reaches the
peer only in the comparison call that follows its first view, and only when the
lead supplies `--lead-position`. `--sealed` starts a task without chat messages,
the memory folder or web access; files in the project checkout stay readable
either way. Runner receipts stay
under `~/.a51/work-partners/state/`; native CLIs can also keep local transcripts.
Keep these, sign-ins and private state out of Git. Provider processing follows
the provider's account terms. See [NOTICE](NOTICE) for usage rights and data flow.

## Optional: ChatGPT

These are separate steps, done only when asked, after the installation above.

- **Discuss a project with ordinary ChatGPT from Codex desktop:** install the
  [ChatGPT companion](chatgpt-companion/COMPANION.md).
- **Let regular ChatGPT send work to local Codex (Windows):** ask either agent
  **“Set up Work Partners so regular ChatGPT can send work to Codex.”** The
  agent runs the [launcher setup](codex-launcher/PORTABLE.md) and guides the
  account steps. Guided setup is a preview.
