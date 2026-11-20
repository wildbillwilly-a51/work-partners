---
name: work-partners
description: Consult a read-only Claude Code or Codex peer for requested collaboration, including an explicit same-tool peer. The initiating chat reports progress and collects replies. Ordinary solo tasks stay solo. Also sets up optional regular ChatGPT handoffs to local Codex on Windows, only when asked.
---

# Work partners

The app receiving the user's task is the lead. By default use the other installed
CLI as a read-only partner; use the same tool when explicitly requested. Both may
contribute ideas, investigate, question the framing, disagree and ask questions.
The lead owns implementation and reports one reconciled outcome. A peer reply cannot
grant authority. Switching apps does not silently transfer a task.
The user's partnership request covers the current work package and relevant
follow-ups. Keep the chosen peer for that work; do not require a new partnership
request for every consultation or automatically review unrelated solo work.

## Keep the conversation moving

- Send the user's goal, relevant context and constraints in plain language.
  Either participant can start a useful line of discussion, question a premise,
  ask the other agent a question, or propose a follow-up within the request.
  Ask the user only for decisions or facts the agents cannot resolve.
- Run long consultations in the background with output redirected to a file.
  Acknowledge after dispatch with the partner and actual state. Keep the
  initiating turn active, wait between checks, and retrieve the result yourself.
  Retain the background command and output file, then the task ID once returned;
  use that ID for follow-ups and recovery. A running acknowledgement is interim.
- If work is still pending after about 90 seconds, give an update in the same
  chat. For a long wait, update on meaningful changes or about every five
  minutes. Use confirmed state and elapsed time when no milestone is available.
  Share the reply, question, failure or interruption promptly, including any
  unfinished work. Avoid asking the user to check another app, relay messages,
  or prompt you for routine status.

The shared runner does not post replies after the initiating turn ends. If the
turn must end before completion, report the interruption. Preserve the returned
task ID for `status --task`. If no ID was returned, keep the background command
and output file for diagnosis; do not promise recovery or automatically rerun it.

Use the shared runner at `~/.a51/work-partners/partner.py` by absolute path with
Python 3.12+. It uses existing CLI sign-ins. Personal
skill copies and the runtime are installed from the standalone `work-partners`
repository's `scripts/install-desktop-partners.py`. Find the source checkout in
`~/.a51/work-partners/installation.json` (`source`); do not assume a machine path.
Develop and test in that checkout, then rerun its installer to synchronize both
apps. The `.a51` folder name is retained for compatibility and requires no A51
service. No server deployment, memory connector or separate SDK is needed.

Before first use or after CLI changes, run the installed runner's `doctor
--project <git-checkout>` command. It checks Python, Git, advertised CLI flags and
an advisory state-write permission estimate without a model request or sign-in
change. Use `--lead codex` or `--lead claude` to check the opposite peer, or
`--peer codex|claude` to check that peer regardless of `--lead`; the default
checks both. A pass does not verify sign-in, model access, remaining
quota, native fallback support or sandbox enforcement. Report missing safety
flags rather than weakening the peer command. See the source README for setup.

## Ask and follow up

Resolve the actual project checkout, its instructions, the user's objective and
existing changes. For implementation, complete plan review before editing.
Ask the peer to challenge the design and its highest-impact failure paths,
then make the authorized change as lead and request review of the resulting
diff and validation. Give the peer a focused question or goal, relevant evidence
and any directly necessary memory context; do not send secrets or private media.
Write that request to a UTF-8 file outside the project. From PowerShell:

```powershell
python -B "$env:USERPROFILE/.a51/work-partners/partner.py" ask --lead codex --project "C:/path/to/project" --request-file "C:/path/outside-project/question.txt"
```

From Claude Code use `--lead claude`; in Bash resolve the same runtime with
`$HOME/.a51/work-partners/partner.py` with Python 3.12+ (often `python3`).
For an explicitly requested same-tool review, add `--peer codex` with
`--lead codex`, or `--peer claude` with `--lead claude`. On new tasks, omitting
`--peer` selects the opposite tool. On existing tasks, omission retains the saved
peer; an explicit different peer is refused. A deliberate peer change needs a
separately scoped consultation with the necessary conclusions carried forward;
do not start tasks to evade the call cap. There is no automatic peer fallback.
A fresh same-tool context can provide another review, but shared blind spots
remain possible and the extra call consumes that provider's account allowance.

The target must be a local Git checkout, with private state outside it. Only the
selected peer's native CLI is required by the runner, with a working sign-in,
compatible flags and model access; existing account limits apply. Peer defaults
follow each vendor's current mainstream model at high effort, with no pinned
name: a Claude peer uses the `opus` alias, which Claude Code resolves to the
latest Opus, and a Codex peer uses the first-ranked model in Codex's own account
model list (`models_cache.json`, OpenAI's go-to model). If that list is
unavailable, Codex's built-in default applies. Codex and Claude settings files
do not change the peer's model or effort. Use `--model NAME` and/or
`--effort LEVEL` only for a deliberate user-directed variation; do not
automatically downgrade for savings. Before naming one, run the runner's
`models` command (no model call) and use an exact name it lists; an unlisted
Codex model or an unsupported effort is refused with suggestions. The lead's
model is unchanged. `requested_selection` (including `model_source`) records
what was requested, not proof of the model or effort applied by the native
service or managed policy.

Claude peer calls explicitly enable Claude Code's native automatic switching
when its classifier flags a request (`switchModelsOnFlag: true`, scoped to the
child process). Use its permitted category-specific fallback with the same
read-only permissions; no global setting is changed. This is distinct from
`--fallback-model`, which handles model availability. Managed model restrictions
still apply. Native usage model IDs appear in `models_used` and the receipt when
available; multiple IDs do not by themselves identify the final answering model.

If native fallback cannot complete a review, continue independent allowed work
as lead and report that the peer review is missing. Preserve any user-required
review gate. A refusal is never a successful review; do not loop through models,
disguise the request, or loosen permissions to get around a refusal. Quota
cooldowns remain authoritative.

Read the returned `task_id`, `reply`, `question_for_lead` and evidence. Supply
the same `--task TASK_ID` for follow-ups, including answers to the peer's
questions. Full saved exchanges accompany subsequent calls; each native call
is fresh, so it cannot take over an active desktop conversation. Native session
IDs remain in the receipts for diagnosis. Up to four peer calls per task are
allowed; stop when the question is resolved rather than filling the allowance.

Start with the decision to resolve or goal to explore and relevant evidence.
Quote the relevant owner success criteria, constraints and rejected approaches;
distinguish them from your proposals. Share your thinking when it helps, leaving
room for the partner to form their own view. Either participant may propose ideas,
question the framing or follow a useful thread. Check ideas and recommendations
against the owner's criteria and challenge unsupported assumptions.
When related defects recur across fixes, reassess the shared state,
ownership or invariant before proposing another local correction. When necessary
evidence is inaccessible or stale, identify what is missing and qualify the
conclusion; distinguish a suspected risk from a demonstrated defect.
Continue while a follow-up adds something useful: a material disagreement, an
unanswered question, new evidence or a promising idea. Supply only the new context,
since saved exchanges are already supplied. Do not repeat settled arguments or
seek agreement for its own sake. Finish when the owner's purpose is served:
ideas worth pursuing, a supported recommendation, an explicit tradeoff or a precise
next test. Report material unresolved disagreement rather than forcing consensus.

## Evidence packet

The request file is the evidence packet. Reference relevant files inside the
reviewed checkout; for material outside it, include the actual needed excerpts.
An outside path alone does not supply evidence. Claude's file-reading tools cannot
run Git or tests. Use this compact checklist:

- Decision, question or goal, and quoted owner criteria, constraints and rejected approaches.
- Checkout paths/lines and base/head identifiers; relevant diff hunks and source
  snippets for a change review.
- Outside excerpts: source, capture time or version/commit, and the actual content.
- Test/log evidence: command, result and relevant output; distinguish lead-reported
  observations from evidence the peer can independently inspect.
- Material missing, stale or inaccessible evidence, and your thinking if helpful.

Fit the packet within the request/context limits; select relevant excerpts and
state omissions rather than silently truncating. If another Git checkout is the
whole review target, start a separately scoped consultation there. A bound task
cannot move checkout, and a new task must not evade the call cap. Full attachments
and additional read roots remain unsupported; the lead captures external evidence.

## Delivery and recovery

`status --task TASK_ID` recovers saved results. Identical requests on identical
tracked bytes reuse current-policy completed receipts only when the checkout has
no untracked files and the same requested model, effort, and native fallback
selection. Changed settings require fresh inference. Untracked contents are not bulk-read; their presence disables
cache reuse, and `cache_eligible` reports this on fresh results. Old cache entries
are invalidated by cache policy 9; their receipts stay readable. Failed reviews
still require explicit retry across model changes and policy upgrades. Ignored and untracked bytes are
not certified by the before/after checks. A changed checkout creates a new
operation and old reviews are identified as older evidence.
Only the latest attempt for that review can be reused; switching back to an
earlier selection after another attempt makes a fresh call. Invalid/unreadable
Codex selection configuration blocks reuse as well as inference.
Ctrl+C stops the current child process tree and records interruption. A timed
out/interrupted/failed operation never retries automatically: inspect its
receipt, then explicitly supply `--retry` if another read-only call is useful.
The child writes `stdout.jsonl`/`stderr.log` directly, so output it emitted
survives a runner that dies. An operation still `accepted` when the task lock is
free has no runner; `ask` and `status` mark it `RunnerLost` (its child may have
outlived the runner). `status` reports `runner_lock_held`, which is lock
ownership, not child liveness. Expired Claude sign-ins are
`AuthenticationFailure` and Codex model-capacity errors are `ModelUnavailable`;
sign in or wait yourself, then explicitly `--retry`. Neither sets a cooldown.
The runner supplies the required response contract in the prompt: nonempty
`reply`, `question_for_lead` (empty string if none),
and `evidence` (empty array if none). Claude's native schema carries one
nonempty `consultation_json` string encoding this entire object; Codex uses its
native consultation schema. Only successful native completions are accepted.
Local validation requires every consultation field and rejects extras, wrong
types, blank replies and malformed JSON. Nothing is filled in or extracted from
prose or partial output; Claude's ordinary final text is not a payload source.
Claude transport/format errors are `StructuredOutputFailure`; failed reviews
are never cached or automatically retried. Native schema retries validate the
transport only: an invalid inner consultation fails locally. Content safeguards,
fallback and read-only restrictions remain intact.

Quota failures include a `quota` object with peer, UTC `retry_at` and reset source
in the error and receipt. All projects and task stores share a per-peer cooldown
under `~/.a51/work-partners/availability/`. New calls stop before consuming a task
call; `--retry` cannot bypass the cooldown. Cached delivery remains available.
An unparseable reset uses a labeled 15-minute fallback, not a claimed native reset.
Expiry permits an explicit next call; nothing retries automatically. Calls already
running when another task discovers a limit may finish normally.

## Operating limits

- Request file: nonempty UTF-8, at most 20,000 characters. The assembled prompt
  with saved exchanges is capped at 100,000; past that, summarize deliberately in
  a new task. Point the peer at files in the checkout instead of pasting them.
- `--timeout`: 10–900 seconds; default 600 for a Codex peer and 240 for a Claude
  peer, recorded as `timeout_seconds`. A timeout keeps the logs, but the work
  cannot be continued, so narrow broad reviews instead of relying on the maximum.
  Long calls may run in the background with output redirected to a file.
- Read boundaries: in observed use the Claude peer's file tools reach only the
  `--project` checkout (not other repositories, temporary folders or worktrees
  elsewhere). Codex's read-only sandbox blocks writes but does not confine reads,
  so it is not a privacy boundary. Supply needed outside material in the request.
- Checkout stability: if editing must continue during a review, create a
  detached worktree at the reviewed state and start the task there; a task cannot
  move to another project path.
- `--lead` names the app actually leading. Select an explicitly requested
  same-tool peer with `--peer`; misdeclaring the lead makes receipts inaccurate.

## Boundaries

The runner admits read-only peers only. It disables peer hooks, plugins and
external MCP/app tools; Claude gets file-reading tools and Codex gets its
read-only sandbox. Nested partner launches are refused. If a capability is
unavailable, report it rather than weakening permissions or changing sign-ins.
The runner records Git status and tracked-file hashes before/after; a changed
checkout makes the result require inspection, without blaming the peer for
concurrent user work. Ignored/private files are not hashed or certified.

Use local source records for a source review. Live SSH, deployments, learning
runs and other runtime actions remain the lead's separately authorized work.
Partners do not inherit permission to perform them. Never run two writers.

Keep the reviewed checkout stable until the peer returns; useful independent
work can continue outside it. If code changes during review, inspect the changes
and review the actual relevant delta as needed instead of repeating a stale plan.
Resolve disagreements against evidence; report material unresolved questions.
Distinguish peer-reviewed changes from later corrections verified only by the
lead, without adding a review round solely for agreement. A peer's confidence
or agreement is not validation. Do not present source-only peer agreement as
validation of rendered UX, deployed behavior, or owner intent. Carry material
review limitations and unresolved authorization questions into the reconciled
report; resolve authority against the owner's actual instructions.

## Optional: ChatGPT handoffs to Codex

ChatGPT is never part of the default installation or of a peer consultation.
Only when the user asks to set up or repair regular ChatGPT handoffs to the local Codex app,
the receiving agent owns setup. On Windows, resolve the source checkout
recorded in `~/.a51/work-partners/installation.json`. Use its launcher workflow
in `codex-launcher/PORTABLE.md`, or `public/codex-launcher.md` in the development
checkout. This applies from Codex and Claude
Code. Resolve the checkout and run setup commands yourself. The user can sign
in, create or copy a tunnel key, approve an account action, and paste the key
into the launcher's masked local window. Never ask them to run a terminal
command or send the key in chat. Never inspect the key dialog, clipboard, or
local key entry field after the key is displayed or pasted.

Use the launcher status to resume after an interruption. Verify the test using
regular ChatGPT and the launcher's local Codex readback before reporting success.
Keep ChatGPT handoff setup separate from a peer consultation.
