#!/usr/bin/env python3
"""Generate complex.build — the application-heavy QNX 8.0 image for
ImageLens ronde A15 (Rank 1).

Base: the stock mkqnximage x86_64 ifs.build from Gate 1 (verbatim except
the replacements listed below), plus the stacks the judge asked for:

  - Python 3.13 runtime (binary + libpython + curated stdlib .py +
    ALL 75 lib-dynload extension .so files) for the app server
  - OpenSSL CLI + curl + iperf3 tooling (crypto / network workloads)
  - GPU stack (EGL / GLESv2 / Vulkan / screen / WFD / swblit) and TPM2
    stack (tss2-*) as shipped by SDP 8.0 but never loaded headless
  - Support libs the workloads need (libssl, libcurl, libcares,
    libiperf, libintl, libbz2, liblzma, libexpat, libzstd, libxml2,
    libncursesw) — plus a few more unused SDP libs (libc++.so.2.0)

What is deliberately NOT included (documented, not hidden):
  - libsqlite3.so.1: does not exist anywhere in the SDP 8.0 target
    tree, so Python's _sqlite3 extension can never load on target;
    the SQLite workload was dropped (see README).
  - libicudata.so.67.1 (28 MB): nothing in the image links ICU;
    including it only to delete it would be padding, not a workload.
  - Python test suites / GUI / IDE extras (test, tkinter, idlelib,
    lib2to3, turtledemo, ensurepip, config-3.13, pydoc_data,
    asyncio, multiprocessing, unittest, _pyrepl, concurrent, xml,
    pydoc): not part of the app server's import closure.
  - .sym files: debug symbols, never shipped in the stock image.

Replacements vs the stock ifs.build (all paths are repo-local copies
under docs/evidence/complex-image/):
  [image=20m] -> [image=128m]; LD_LIBRARY_PATH gains /proc/boot/usr/lib;
  startup.sh / mount_fs.sh / start_net.sh -> local-*.sh copies
  (startup gains the app-server + iperf3 launch at the end);
  build/options* / build/system.build / build/data.build / build.date /
  qtd_public_key.pem -> local copies.

Usage: python3 gen-complex-build.py  (run from this directory)
Output: complex.build (deterministic given the same sysroot).
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SYSROOT = "/home/hatch/qnx800/target/qnx/x86_64"
STOCK_BUILD = ("/home/hatch/workspace/goals/qnx-global-hackathon/hidden_files/"
               "gate1-20261205-003940/mkqnximage-out/output/build/ifs.build")
OUT = os.path.join(HERE, "complex.build")

# Stdlib dirs excluded from the .py walk (see docstring).
PY_EXCLUDE_DIRS = {
    "test", "tests", "tkinter", "idlelib", "lib2to3", "turtledemo",
    "ensurepip", "config-3.13", "pydoc_data", "__phello__", "asyncio",
    "multiprocessing", "unittest", "_pyrepl", "concurrent", "xml",
    "pydoc", "zoneinfo", "venv", "ctypes",
}
# Keep ctypes/*.py out (its _ctypes extension cannot load: no libffi),
# but the package dir itself is excluded wholesale above. NOTE: ctypes is
# in PY_EXCLUDE_DIRS, so no ctypes .py files are shipped at all.

REPLACEMENTS = [
    ("[image=20m]", "[image=128m]"),
    ("LD_LIBRARY_PATH=/proc/boot:/system/lib:/system/lib/dll",
     "LD_LIBRARY_PATH=/proc/boot:/proc/boot/usr/lib:/system/lib:/system/lib/dll"),
    ("startup.sh=output/build/startup.sh", "startup.sh=local-startup.sh"),
    ("mount_fs.sh=output/build/mount_fs.sh", "mount_fs.sh=local-mount-fs.sh"),
    ("[perms=0444] build/options=local/options",
     "[perms=0444] build/options=local-options"),
    ("[perms=0444] build/options.inc=output/inc/options.inc",
     "[perms=0444] build/options.inc=local-options.inc"),
    ("[perms=0444] build/ifs.build=output/build/ifs.build",
     "[perms=0444] build/ifs.build=local-ifs.build"),
    ("[perms=0444] build/system.build=output/build/system.build",
     "[perms=0444] build/system.build=local-system.build"),
    ("[perms=0444] build/data.build=output/build/data.build",
     "[perms=0444] build/data.build=local-data.build"),
    ("[perms=0444] build.date = output/build/build.date",
     "[perms=0444] build.date = local-build.date"),
    ("qtd_public_key.pem=local/misc_files/qtd_public_key.pem",
     "qtd_public_key.pem=local-qtd-key.pem"),
]


def python_py_files():
    """Curated stdlib .py files, sorted, as sysroot-relative paths.

    Emitted as target=source so mkifs preserves the package
    directories (a bare entry is flattened to the basename by mkifs,
    which collapses every package __init__.py into one file and
    breaks imports entirely).
    """
    base = os.path.join(SYSROOT, "usr/lib/python3.13")
    out = []
    for root, dirs, files in os.walk(base):
        dirs[:] = sorted(d for d in dirs if d not in PY_EXCLUDE_DIRS)
        for name in sorted(files):
            if not name.endswith(".py"):
                continue
            full = os.path.join(root, name)
            out.append(os.path.relpath(full, SYSROOT))
    return sorted(out)


def dynload_sos():
    """All lib-dynload extension .so files (no .sym siblings),
    emitted as target=source to keep them under lib-dynload/."""
    d = os.path.join(SYSROOT, "usr/lib/python3.13/lib-dynload")
    return sorted("usr/lib/python3.13/lib-dynload/" + n
                  for n in os.listdir(d) if n.endswith(".so"))


EXTRA_LIBS = [
    # Python runtime + workload support (live)
    "usr/lib/libpython3.13.so.1.0",
    "usr/lib/libssl.so.3",
    "usr/lib/libcurl.so.12",
    "usr/lib/libcares.so.8",
    "usr/lib/libiperf.so.0",
    "usr/lib/libintl.so.1",
    "usr/lib/libbz2.so.1",
    "usr/lib/liblzma.so.5",
    # Shipped-but-unused stacks (dead candidates, documented in README)
    "usr/lib/libEGL.so.1",
    "usr/lib/libGLESv2.so.1",
    "usr/lib/libvulkan.so.1",
    "usr/lib/libscreen.so.1",
    "usr/lib/libWFD.so.1",
    "usr/lib/libswblit.so.1",
    "usr/lib/libtss2-esys.so.1",
    "usr/lib/libtss2-mu.so.1",
    "usr/lib/libtss2-sys.so.1",
    "usr/lib/libzstd.so.1",
    "usr/lib/libexpat.so.2",
    "usr/lib/libxml2.so.2.10.3",
    "usr/lib/libncursesw.so.6.4",
    "usr/lib/libc++.so.2.0",
]

EXTRA_BINS = [
    "usr/bin/python3.13",
    "usr/bin/curl",
    "usr/bin/openssl",
    "usr/bin/iperf3",
]

APP_FILES = [
    "app/httpd.py=app/httpd.py",
    "app/workload.py=app/workload.py",
    "app/www/index.html=app/www/index.html",
    "app/www/testfile.bin=app/www/testfile.bin",
]


def main():
    with open(STOCK_BUILD, encoding="utf-8") as f:
        text = f.read()
    for old, new in REPLACEMENTS:
        if old not in text:
            print("ERROR: stock line not found: %r" % old, file=sys.stderr)
            return 1
        text = text.replace(old, new, 1)

    py_files = python_py_files()
    dynload = dynload_sos()
    print("stdlib .py files: %d" % len(py_files))
    print("lib-dynload .so files: %d" % len(dynload))

    extra = []
    extra.append("")
    extra.append("#############################################")
    extra.append("### ImageLens A15 complex image — additions")
    extra.append("### (generated by gen-complex-build.py; base above is the")
    extra.append("###  stock mkqnximage ifs.build from Gate 1, verbatim")
    extra.append("###  except the replacements listed in the generator)")
    extra.append("#############################################")
    extra.append("")
    extra.append("### Python 3.13 runtime: binaries + support libs")
    extra.extend(EXTRA_BINS)
    extra.extend(EXTRA_LIBS)
    extra.append("")
    extra.append("### Python 3.13 stdlib .py (curated; see generator docstring)")
    extra.extend(p + "=" + p for p in py_files)
    extra.append("")
    extra.append("### Python 3.13 lib-dynload extensions (ALL 75 .so files)")
    extra.extend(p + "=" + p for p in dynload)
    extra.append("")
    extra.append("### ImageLens complex-workload app")
    extra.extend(APP_FILES)
    extra.append("")

    with open(OUT, "w", encoding="utf-8") as f:
        f.write(text.rstrip("\n"))
        f.write("\n")
        f.write("\n".join(extra))

    # Self-copy for the in-image build/ifs.build provenance entry.
    with open(os.path.join(HERE, "local-ifs.build"), "w", encoding="utf-8") as f:
        with open(OUT, encoding="utf-8") as src:
            f.write(src.read())
    print("wrote %s (%d bytes)" % (OUT, os.path.getsize(OUT)))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
