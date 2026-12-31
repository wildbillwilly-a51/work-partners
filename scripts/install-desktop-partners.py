"""Install matching personal skills and one shared runner; no services or sign-ins."""
import sys
if sys.version_info < (3, 12):
    raise SystemExit("work-partners requires Python 3.12 or newer; use a compatible Python executable")

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import time
import uuid

ROOT = Path(__file__).resolve().parents[1]
HOOK_ACTION = "stop-hook"  # Marks this installer's hook entries; other hooks are left as they are.


def checked_root(path):
    path = path.expanduser().absolute()
    if any(p.is_symlink() or p.is_junction() for p in (path, *path.parents)):
        raise RuntimeError("Installation roots must not traverse symlinks or junctions")
    return path.resolve()


def short_path(path):
    """Windows 8.3 form, as Codex's other hooks here use, quoted if it still contains a space."""
    text = str(path)
    if os.name == "nt":
        import ctypes
        buffer = ctypes.create_unicode_buffer(1024)
        if ctypes.windll.kernel32.GetShortPathNameW(text, buffer, 1024):
            text = buffer.value
    return f'"{text}"' if " " in text else text


def tokens(text):
    """Command-line words, unquoted."""
    return [word.strip("'\"") for word in re.findall(r"'[^']*'|\"[^\"]*\"|\S+", text)]


def ours(handler, runner):
    """This installer's own Stop handler: its arguments run exactly this runtime's partner.py with stop-hook."""
    if not isinstance(handler, dict):
        return False
    same = (lambda a, b: a.casefold() == b.casefold()) if os.name == "nt" else (lambda a, b: a == b)
    names = {str(runner), short_path(runner).strip('"')}
    for words in ([str(a) for a in handler.get("args") or []], tokens(str(handler.get("command", ""))),
                  tokens(str(handler.get("commandWindows", "")))):
        if any(any(same(word, name) for name in names) and next_word == HOOK_ACTION
               for word, next_word in zip(words, words[1:])):
            return True
    return False


def merge_stop_hook(settings, handler, runner):
    """Settings with exactly one Work Partners Stop handler (this one) and every other hook unchanged."""
    hooks = settings.setdefault("hooks", {})
    if not isinstance(hooks, dict) or not isinstance(hooks.setdefault("Stop", []), list):
        raise ValueError("unexpected hooks layout")
    groups = []
    for group in hooks["Stop"]:
        if isinstance(group, dict) and isinstance(group.get("hooks"), list):
            kept = [h for h in group["hooks"] if not ours(h, runner)]
            if kept:
                groups.append(dict(group, hooks=kept))
        else:
            groups.append(group)
    hooks["Stop"] = groups + [{"hooks": [handler]}]
    return settings


def plan_hooks(runtime, agents, python):
    """Reads both apps' hook settings before any installation write: {agent: (path, original bytes, updated
    settings or None, note)}. A file that is not valid JSON, or a link, is left alone and reported."""
    runner = runtime / "partner.py"
    targets = {
        "claude": (agents["claude"] / "settings.json", dict(
            type="command", command=str(python), args=["-B", str(runner), HOOK_ACTION, "--client", "claude"],
            timeout=60)),
        "codex": (agents["codex"] / "hooks.json", dict(
            type="command", command=f"'{python}' -B '{runner}' {HOOK_ACTION} --client codex",
            commandWindows=f"{short_path(python)} -B {short_path(runner)} {HOOK_ACTION} --client codex",
            timeout=60, statusMessage="Checking Work Partners questions for the owner")),
    }
    plans = {}
    for agent, (path, handler) in targets.items():
        if path.is_symlink() or path.is_junction():
            plans[agent] = (path, None, None, f"skipped: {path} is a symlink or junction")
            continue
        original = path.read_bytes() if path.exists() else None
        try:
            current = json.loads(original.decode("utf-8-sig")) if original is not None else {}
            if not isinstance(current, dict):
                raise ValueError("not a JSON object")
            updated = merge_stop_hook(json.loads(json.dumps(current)), handler, runner)
        except ValueError as exc:
            plans[agent] = (path, original, None, f"skipped: {path} is not valid hook settings ({exc}); add the hook by hand")
            continue
        plans[agent] = (path, original, None if updated == current else updated, "unchanged" if updated == current else
                        "added" + ("; trust it once with /hooks in Codex" if agent == "codex" else ""))
    return plans


def write_hooks(plans, rollback):
    """Writes planned settings, backing up each changed file; one that changed since it was read is left alone."""
    report = {}
    for agent, (path, original, updated, note) in plans.items():
        if updated is None:
            report[agent] = note
            continue
        if (path.read_bytes() if path.exists() else None) != original:
            report[agent] = f"skipped: {path} changed during installation; rerun the installer"
            continue
        if original is not None:
            rollback.mkdir(parents=True, exist_ok=True)
            (rollback / f"{agent}-{path.name}").write_bytes(original)
        path.parent.mkdir(parents=True, exist_ok=True)
        temporary = path.with_name(f"{path.name}.{uuid.uuid4().hex}.installing")
        with temporary.open("x", encoding="utf-8") as handle:
            handle.write(json.dumps(updated, indent=2) + "\n")
        os.replace(temporary, path)
        report[agent] = note
    return report


def install(home, codex_root=None, claude_root=None, hooks=True, python=None):
    home = checked_root(home)
    runtime = checked_root(home / ".a51/work-partners")
    agents = {"codex": checked_root(codex_root or home / ".codex"),
              "claude": checked_root(claude_root or home / ".claude")}
    destinations = [runtime, *(checked_root(root / "skills/work-partners") for root in agents.values())]
    for index, destination in enumerate(destinations):
        if destination.is_relative_to(ROOT):
            raise RuntimeError("Keep installation destinations outside the source checkout")
        for other in destinations[:index]:
            if destination.is_relative_to(other) or other.is_relative_to(destination):
                raise RuntimeError("Installation destinations must not overlap")
    manifest = runtime / "installation.json"
    if manifest.is_symlink() or manifest.is_junction():
        raise RuntimeError("Installation manifest must not be a symlink or junction")
    previous = json.loads(manifest.read_text(encoding="utf-8")) if manifest.exists() else {"files": {}}
    # Hook settings are read and checked before any installation write.
    hook_plans = plan_hooks(runtime, agents, Path(python or sys.executable)) if hooks else None
    source = ROOT / "skills/work-partners"
    planned = {runtime / "partner.py": source / "scripts/partner.py"}
    for agent, agent_root in agents.items():
        destination = agent_root / "skills/work-partners"
        planned[destination / "SKILL.md"] = source / "SKILL.md"
        if agent == "codex":
            planned[destination / "agents/openai.yaml"] = source / "agents/openai.yaml"
    hashes = {}
    for path, original in planned.items():
        checked_root(path.parent)
        if path.is_symlink() or path.is_junction():
            raise RuntimeError("Installation target is a symlink or junction")
        if path.exists():
            old = hashlib.sha256(path.read_bytes()).hexdigest()
            expected = previous["files"].get(str(path))
            if old != expected and path.read_bytes() != original.read_bytes():
                raise RuntimeError(f"Preserving an existing or locally modified file: {path}")
        hashes[str(path)] = hashlib.sha256(original.read_bytes()).hexdigest()
    # All preservation checks precede any installation writes. The manifest is last.
    for path, original in planned.items():
        path.parent.mkdir(parents=True, exist_ok=True)
        temporary = path.with_name(path.name + ".installing")
        shutil.copyfile(original, temporary)
        os.replace(temporary, path)
    result = {"version": 1, "source": str(ROOT), "files": hashes}
    if hook_plans is not None:
        rollback = runtime / "rollback" / ("hooks-" + time.strftime("%Y%m%dT%H%M%S"))
        result["stop_hook"] = write_hooks(hook_plans, rollback)
    temporary = manifest.with_name("installation.json.installing")
    temporary.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    os.replace(temporary, manifest)
    if any(hashlib.sha256(Path(p).read_bytes()).hexdigest() != h for p, h in hashes.items()):
        raise RuntimeError("Installed bytes do not match their source")
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--home", type=Path, help="Isolated personal home; ignores agent-root environment variables")
    parser.add_argument("--codex-root", type=Path, help="Explicit Codex configuration root")
    parser.add_argument("--claude-root", type=Path, help="Explicit Claude Code configuration root")
    parser.add_argument("--no-hooks", action="store_true",
                        help="Do not add the Stop hook that holds a lead's turn once for unasked owner questions")
    try:
        args = parser.parse_args()
        codex_root = args.codex_root or (Path(os.environ["CODEX_HOME"]) if args.home is None and os.environ.get("CODEX_HOME") else None)
        claude_root = args.claude_root or (Path(os.environ["CLAUDE_CONFIG_DIR"]) if args.home is None and os.environ.get("CLAUDE_CONFIG_DIR") else None)
        print(json.dumps(install(args.home or Path.home(), codex_root, claude_root, hooks=not args.no_hooks), indent=2))
    except Exception as exc:
        print(str(exc), file=sys.stderr)
        sys.exit(1)
