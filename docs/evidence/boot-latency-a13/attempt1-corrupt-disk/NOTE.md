# Attempt 1 — INVALID (corrupt shared disk), 10 Dec 2026 ~07:05-07:11 WIB

11 runs (stock 1-6, optimized 1-5) all took the DEGRADED boot path
(mount /boot, /system, /data failed "Invalid argument", "No system
file system, giving up", `uname` failed; ~2.1-2.7 s to marker).

Cause: the shared Gate 1 disk image
(`mkqnximage-out/output/disk-qemu`, mtime Dec 10 06:41) was already
corrupt — its qnx6 superblocks no longer mount — after the A12 batch's
repeated SIGTERM kills mutated it. QEMU `-snapshot` freezes the base
image, so it froze the CORRUPT state: every run degraded.

Fix (A13): disk regenerated with the same Gate 1 command
(`mkqnximage --type=qemu --arch=x86_64 --ssh-ident=...`, see
`../mkqnximage-regen/` — not in this repo). Regenerated `ifs.build` /
`system.build` are byte-identical to Gate 1; regenerated `ifs.bin` is
the same size (10,852,928 B, sha differs only by build date). A probe
boot of the ORIGINAL stock IFS (sha 4a72434d...) against the regenerated
disk boots FULL (no mount errors, "Startup complete", 22 processes).

These 11 runs are NOT part of the A13 latency sample; the valid batch
was re-run from scratch against the regenerated disk.
