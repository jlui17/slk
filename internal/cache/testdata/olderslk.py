#!/usr/bin/env python3
"""Writes internal/cache/olderslk_b1fd950b_fork_test.go: the store functions of
the pinned threads' four tables exactly as main had them at COMMIT, on a type
of their own (olderDB), so a test runs the older binary's own code against a
database the newer binary wrote.

Run from the repo's root:  python3 internal/cache/testdata/olderslk.py
After it, `git diff` shows nothing: the copy in the tree is this script's.
The only changes to the copied source are the renames in RENAMES and the
receiver's type; `git show COMMIT:<file>` is the original of each part.
"""
import re, subprocess

COMMIT = "b1fd950b"
FILES = [
    "internal/cache/agentthreadmarks.go",
    "internal/cache/pinnedthreads_fork.go",
    "internal/cache/pinnedthreadtitles_fork.go",
    "internal/cache/pinnedverdicts_fork.go",
    "internal/cache/pinnedthreadgroups_fork.go",
    "internal/cache/sessionoptions_fork.go",
    "internal/cache/claudesessions_fork.go",
]
# Package-level names of those files, which the newer code still declares.
RENAMES = [
    "keepPinnedTitles", "pinUnix", "pinTime", "sortThreadGroups", "threadGroupExists",
    "setThreadGroup", "dropEmptyThreadGroups", "errThreadGroupNotPinned", "errThreadGroupGone",
    "sessionOptionColumns", "PinnedVerdictClaim",
]

def older(name):
    return "older" + name[0].upper() + name[1:]

parts, imports = [], set()
for f in FILES:
    src = subprocess.run(["git", "show", f"{COMMIT}:{f}"], check=True, capture_output=True, text=True).stdout
    m = re.search(r'^import \(\n(.*?)\n\)\n', src, re.S | re.M)
    for line in m.group(1).splitlines():
        if line.strip():
            imports.add(line.strip())
    body = src[m.end():]
    body = body.replace("(db *DB)", "(db *olderDB)")
    for name in RENAMES:
        body = re.sub(r'\b' + name + r'\b', older(name), body)
    parts.append(f"// ---- {f} at {COMMIT} ----\n" + body.strip("\n") + "\n")

std = sorted(i for i in imports if "." not in i.split("/")[0])
ext = sorted(i for i in imports if i not in std)
head = f'''package cache

// Code generated from main at {COMMIT} by
// internal/cache/testdata/olderslk.py; DO NOT EDIT.
//
// The older slk's store (docs/fork.md, "A thread with no Slack thread"):
// every function of the pinned threads' four tables as main had it at
// {COMMIT}, before a thread could have no Slack thread, on olderDB. The
// only changes are the receiver's type and "older" before the package's
// own names the newer code still declares. olderslk_fork_test.go runs it
// against a database the newer binary wrote.

import (
{chr(10).join(chr(9) + i for i in std)}

{chr(10).join(chr(9) + i for i in ext)}
)

'''
out = head + "\n".join(parts)
open(f"internal/cache/olderslk_{COMMIT}_fork_test.go", "w").write(out)
print(len(out.splitlines()), "lines")
