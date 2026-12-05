#!/usr/bin/env python3
"""Stage a FLAT dir of the real image ELFs for the ImageLens CLI.

Why this exists (Gate 1 run 3, 2026-12-05): the CLI's readElfDir() is
NON-recursive, so passing the sysroot root as --elf-dir reads ~0 files
and every image file verdicts "data" with size 0 — the real Diff then
reports a false 0 dead. This script resolves each buildfile entry
through its [search] paths (plus the mkqnximage build tree for
generated files) and COPIES the real bytes into a flat dir, keyed by
basename — exactly what readElfDir expects.

Usage:
    stage-elf-dir.py <parse.json> <out-dir> [<mkqnximage-out-dir>]

parse.json is `imagelens parse <file.build> --json`. Exits non-zero
when implausibly few ELF files were staged (< 20): the Diff needs
them to tell dead from loaded.
"""
import json
import os
import shutil
import sys

ELF_MAGIC = b"\x7fELF"
MIN_ELF_STAGED = 20


def candidates(entry, search_paths, build_dir, parse_dir):
    """Host paths to try for one buildfile entry, in order."""
    target = entry.get("target", "")
    src = entry.get("source") or ""
    out = []
    if src:
        if os.path.isabs(src):
            out.append(src)
        out.append(os.path.join(parse_dir, src))
        out.extend(os.path.join(sp, src) for sp in search_paths)
        if build_dir:
            out.append(os.path.join(build_dir, src))
    if target:
        out.extend(os.path.join(sp, target) for sp in search_paths)
        out.extend(
            os.path.join(sp, os.path.basename(target)) for sp in search_paths
        )
        if build_dir:
            out.append(os.path.join(build_dir, target))
    return out


def main():
    if len(sys.argv) < 3:
        print("usage: stage-elf-dir.py <parse.json> <out-dir> [<build-out-dir>]",
              file=sys.stderr)
        return 2
    parse_path, out_dir = sys.argv[1], sys.argv[2]
    build_dir = sys.argv[3] if len(sys.argv) > 3 else ""
    parse_dir = os.path.dirname(os.path.abspath(parse_path))

    with open(parse_path, encoding="utf-8") as f:
        build = json.load(f)
    search_paths = build.get("searchPaths", [])
    entries = build.get("entries", [])

    os.makedirs(out_dir, exist_ok=True)
    staged, unresolved = 0, []
    for e in entries:
        if e.get("kind") not in ("file", "link"):
            continue
        if e.get("kind") == "link":
            continue
        target = e.get("target", "")
        hit = next(
            (c for c in candidates(e, search_paths, build_dir, parse_dir)
             if os.path.isfile(c)),
            None,
        )
        if not hit:
            unresolved.append(target)
            continue
        dest = os.path.join(out_dir, os.path.basename(target))
        if not os.path.exists(dest):
            shutil.copy2(hit, dest)
            staged += 1

    elf_count = 0
    for name in os.listdir(out_dir):
        with open(os.path.join(out_dir, name), "rb") as f:
            if f.read(4) == ELF_MAGIC:
                elf_count += 1
    print(f"STAGED: {staged} files -> {out_dir}")
    print(f"ELF files staged: {elf_count}")
    print(f"UNRESOLVED: {len(unresolved)}")
    for u in unresolved:
        print(f"  ! {u}")
    if elf_count < MIN_ELF_STAGED:
        print(f"ERROR: only {elf_count} ELF files staged "
              f"(need >= {MIN_ELF_STAGED})", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
