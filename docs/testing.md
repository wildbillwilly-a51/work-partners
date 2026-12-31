# Testing

## Offline checks

For the optional local tools, install the locked dependencies using the
[local setup instructions](../delegation/README.md). In `delegation`, run
`node --test test/local-partners.test.mjs`. Workers and API replies are simulated.

From this checkout, with Python 3.12+ and Git:

```powershell
python -B -m unittest discover -s tests -p test_desktop_partners.py
```

Use `python3` on systems where that is the compatible interpreter. Tests create
temporary Git fixtures and mock model responses. They cover all four pairings,
discussion context, strict delivery, caches/upgrades, shared cooldowns, quota
parsing, retry gates, locks, tracked changes, timeout termination, call bounds,
CLI restrictions, prerequisite checks and installation preservation/custom roots.
They make no model request or sign-in change. They do not prove vendor behavior,
account access or complete sandbox enforcement.

On Windows, run the launcher regressions separately:

```powershell
python -B -m unittest discover -s tests -p test_guided_launcher.py
```

Before releasing the ChatGPT launcher, start from a clean Windows user account
once with Codex desktop and once with Claude Code as the installing agent.
Follow the [agent workflow](../codex-launcher/PORTABLE.md). The user should
only perform the account actions and paste the key into the masked window.
Test a rejected paste, retry, and key replacement. Verify an actual regular
ChatGPT handoff, close setup, sign out and back in, and verify a fresh
handoff from regular ChatGPT. Exercise the packaged Codex app specifically.
Explicit-peer cases also cover saved-peer follow-ups, legacy binding, peer mismatch
without receipt mutation, preflight failures, actual-peer cooldowns/call limits,
ask/doctor CLI dispatch and checking one peer without requiring the other CLI.

## Installation and local checks

```powershell
python -B skills/work-partners/scripts/partner.py doctor --project .
python -B scripts/install-desktop-partners.py --home <temporary-directory>
```

An explicit temporary home isolates installation from the real user and ignores
agent-root environment variables unless explicit root options are also supplied.
Keep it outside this checkout. Check both apps' Stop hook settings (unless
you passed `--no-hooks`), the four installed files and ownership
manifest. Modified installed files must be preserved on refusal. Never copy
private state into the repository.

For a real installation, omit `--home`. The installed runner's `doctor` verifies
local advertised options with no model request or task-state write. Missing flags
fail without safety downgrades. Sign-ins, model access, quota, native settings and
sandbox efficacy remain unverified; the permission estimate is advisory.
`doctor --peer codex|claude` checks only that peer regardless of `--lead`.

## Explicit live acceptance

Live calls consume existing account limits. Run them only when authorized and
no shared cooldown is active. Never automatically retry a known quota failure.

For a Claude lead consulting Codex, the optional harness creates a separate Git
fixture by default and retains evidence outside the checkout:

```powershell
python -B tests/manual_desktop_partners.py --output "$env:USERPROFILE/.a51/work-partners/validation/acceptance"
```

It asks Claude to read the installed skill and invoke the specified runner once,
then checks the completed selected-peer receipt, cached redelivery and tracked bytes.
Add `--peer claude` to exercise an actual Claude lead consulting a Claude peer.
The arithmetic fixture intentionally omits the last value; inspect the result
to confirm the peer finds that defect. `--project <git-root>` selects an existing
authorized target instead. On POSIX, use the matching Python executable and
`$HOME` path. CLI support is required; Windows is the acceptance-tested platform.

For a Codex lead consulting Claude, invoke the installed runner with `--lead
codex`, pointing to a small Git fixture and request outside it. Use the returned
task ID for a focused follow-up. Check field types, evidence, an empty question
when resolved, unchanged tracked bytes and cached delivery. Keep within six
calls. Add `--peer codex` for an explicitly requested Codex-to-Codex check.
Native model usage alone does not prove the final answering model.

Native discovery and CLI function are distinct. Restricted Claude peers hide
personal skills; they receive their read-only instructions directly. Normal new
sessions discover personal skills; an existing session can read SKILL.md directly.
These tests do not certify desktop UI operation or live service health. macOS/Linux
live acceptance is unverified. See [usage](desktop-partners.md) and [NOTICE](../NOTICE).
