r"""Release tested files from the Marketplenum TEST site to the LIVE site (C9 Marketplenum, MKT-12).

Owner, 8 Dec 2026 (full separation): every Marketplenum change is built and pushed to the TEST repo first
(Giorgilomidze/marketplenum-test -> https://test.marketplenum.com, folder D:\Web Development\Marketplenum Test).
When the owner has checked it there and says "push", a release copies the tested files, unchanged, into the
LIVE repo (Giorgilomidze/marketplenum -> https://marketplenum.com, folder D:\Web Development\Marketplenum),
and the releasing session commits and pushes there. Replaces the release from solvephantasma.com (MKT-10).

Usage (from any folder; the script is the same in both repos):
    python "D:\Web Development\Marketplenum Test\tools\release.py" ads          campaigns/  (C4 Ads management)
    python "D:\Web Development\Marketplenum Test\tools\release.py" ecommerce    ecommerce/  (C7 Ecommerce)
    python "D:\Web Development\Marketplenum Test\tools\release.py" site         everything else (C9 Marketplenum)
    python "D:\Web Development\Marketplenum Test\tools\release.py" all
    add --dry-run to see what would change without copying anything.

What it does
- Stops unless the test repo's HEAD is its origin/main (= what test.marketplenum.com shows; it copies from
  that commit, so unfinished local edits never come along), and unless the live folder has no uncommitted
  changes and is not behind its origin/main.
- Stops if a live file it would replace or remove holds content the test repo never had (somebody changed
  the live site directly, or released from somewhere else): bring that change into the test repo first.
- Copies the part's files byte for byte and removes the part's live files the test repo no longer has.
  Never touches the files each site keeps for itself: CNAME, robots.txt, README.md. Local test pages
  (_harness*) never come along.
- Prints what changed and runs the English/Georgian check on the live folder. It does not commit or push:
  take the Marketplenum push lock in the library's SESSIONS.md, commit in the live folder only the files
  it lists, push after the owner's "push"; the live repo's pre-push hook runs the site check.
"""
import os
import subprocess
import sys

# MP_TEST / MP_LIVE name other folders (only for trying the script on copies).
TEST = os.environ.get("MP_TEST", r"D:\Web Development\Marketplenum Test")
LIVE = os.environ.get("MP_LIVE", r"D:\Web Development\Marketplenum")
LANG_CHECK = r"D:\Web Development\Solve Phantasma web page development\tests\lang-check.mjs"
APPS = {"ads": "campaigns", "ecommerce": "ecommerce"}       # part name -> folder
OWN = {"CNAME", "robots.txt", "README.md"}                   # each site keeps its own


def git(repo, *args):
    r = subprocess.run(["git", "-C", repo] + list(args), capture_output=True)
    if r.returncode:
        sys.exit("Stop: git %s failed in %s:\n%s" % (" ".join(args), repo, r.stderr.decode("utf-8", "replace").strip()))
    return r.stdout


def tree(repo):
    """path -> blob id of every file in the repo's HEAD."""
    files = {}
    for entry in git(repo, "ls-tree", "-r", "-z", "HEAD").split(b"\0"):
        if not entry:
            continue
        meta, path = entry.split(b"\t", 1)
        kind, blob = meta.split()[1:3]
        if kind == b"blob":
            files[path.decode("utf-8")] = blob.decode()
    return files


def part_of(path):
    top = path.split("/", 1)[0]
    for name, folder in APPS.items():
        if top == folder and "/" in path:
            return name
    return "site"


def released(path, parts):
    return (path not in OWN and not os.path.basename(path).startswith("_harness")
            and part_of(path) in parts)


def main():
    args = [a for a in sys.argv[1:] if a != "--dry-run"]
    dry = "--dry-run" in sys.argv[1:]
    choices = list(APPS) + ["site", "all"]
    if len(args) != 1 or args[0] not in choices:
        sys.exit("usage: release.py ads | ecommerce | site | all [--dry-run]")
    parts = set(APPS) | {"site"} if args[0] == "all" else {args[0]}

    # 1. The test repo: release only what test.marketplenum.com shows.
    git(TEST, "fetch", "-q", "origin")
    head = git(TEST, "rev-parse", "HEAD").decode().strip()
    origin = git(TEST, "rev-parse", "origin/main").decode().strip()
    if head != origin:
        sys.exit("Stop: the test repo's HEAD (%s) is not origin/main (%s). Push to the test site first "
                 "(or pull), check it there, then release." % (head[:7], origin[:7]))

    # 2. The live repo: no half-done work, not behind.
    dirty = git(LIVE, "status", "--porcelain").decode().strip()
    if dirty:
        sys.exit("Stop: the live folder has uncommitted changes (an unfinished release?):\n" + dirty)
    git(LIVE, "fetch", "-q", "origin")
    behind, ahead = git(LIVE, "rev-list", "--left-right", "--count", "origin/main...HEAD").decode().split()
    if int(behind):
        sys.exit("Stop: the live folder is %s commit(s) behind marketplenum.com: pull first." % behind)
    if int(ahead):
        print("Note: the live folder has %s commit(s) not pushed yet (an earlier release); they go with this push." % ahead)

    test_files = {p: b for p, b in tree(TEST).items() if released(p, parts)}
    live_files = {p: b for p, b in tree(LIVE).items() if released(p, parts)}
    add = sorted(p for p in test_files if p not in live_files)
    change = sorted(p for p in test_files if p in live_files and live_files[p] != test_files[p])
    remove = sorted(p for p in live_files if p not in test_files)

    # 3. Guard: never overwrite a live change the test site never had.
    known = set(git(TEST, "rev-list", "--all", "--objects").decode("utf-8", "replace").split())
    unknown = [p for p in change + remove if live_files[p] not in known]
    if unknown:
        sys.exit("Stop: these live files hold content the test repo never had, so a release would undo it:\n  "
                 + "\n  ".join(unknown) + "\nBring the change into the test repo (push it there), then release again.")

    # 4. Copy and remove.
    if not dry:
        for p in add + change:
            dst = os.path.join(LIVE, *p.split("/"))
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            with open(dst, "wb") as f:
                f.write(git(TEST, "cat-file", "blob", test_files[p]))
        for p in remove:
            dst = os.path.join(LIVE, *p.split("/"))
            os.remove(dst)
            folder = os.path.dirname(dst)
            while folder != LIVE and os.path.isdir(folder) and not os.listdir(folder):
                os.rmdir(folder)
                folder = os.path.dirname(folder)

    same = len(test_files) - len(add) - len(change)
    print("%s %s from the test site (%s): %d added, %d changed, %d removed, %d unchanged."
          % ("Would release" if dry else "Released", args[0], head[:7], len(add), len(change), len(remove), same))
    for label, items in (("added", add), ("changed", change), ("removed", remove)):
        for p in items:
            print("  %-8s %s" % (label, p))
    if dry:
        return
    if not (add or change or remove):
        print("Nothing to release: the live site already has these files.")
        return

    # 5. English and Georgian pages must say the same (owner, 30 Nov 2026: "check this always").
    try:
        check = subprocess.run(["node", LANG_CHECK, LIVE], capture_output=True, text=True, encoding="utf-8")
        print(check.stdout.strip() or check.stderr.strip())
    except FileNotFoundError:
        print("Language check not run: node is not installed.")
    print("Next: Marketplenum push lock in SESSIONS.md, then in the live folder commit exactly these files as "
          "\"Release %s from the test site (%s): ...\" and push after the owner's \"push\" "
          "(the pre-push hook runs the site check)." % (args[0], head[:7]))


if __name__ == "__main__":
    main()
