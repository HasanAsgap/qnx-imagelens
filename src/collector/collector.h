/*
 * ImageLens native target collector — snapshot engine.
 *
 * QNX 8.0 (x86_64) only. Walks /proc with the native devctl() API and
 * emits one JSON snapshot describing every process and every ELF object
 * it has mapped. The host-side Diff (src/diff/) consumes this JSON.
 *
 * All QNX API names below were taken verbatim from the installed SDP 8.0
 * headers (~/qnx800/target/qnx/usr/include/sys/procfs.h, sys/debug.h,
 * sys/mman.h) — see PORTING-NOTES.md for the assumptions Gate 1 must
 * verify by compiling and running this on the real QEMU target.
 *
 * Build (Gate 1, needs SDP + D1 go-ahead — do NOT run before then):
 *   source ~/qnx800/qnxsdp-env.sh
 *   qcc -Vgcc_ntox86_64 -O2 -Wall -o imagelens-collector \
 *       src/collector/collector.c src/collector/main.c src/collector/resmgr.c
 */

#ifndef IMAGELENS_COLLECTOR_H
#define IMAGELENS_COLLECTOR_H

#include <stddef.h>
#include <stdint.h>
#include <stdio.h>

#ifdef __cplusplus
extern "C" {
#endif

#define IL_MAX_MAPS_PER_PROC 8192
#define IL_MAX_PROCS 4096
#define IL_PATH_LEN 1024

/* One memory mapping of one process (from DCMD_PROC_MAPINFO). */
typedef struct {
    uint64_t vaddr;
    uint64_t size;
    uint32_t flags; /* MAP_* flags from <sys/mman.h>; MAP_ELF = 0x20 */
    char object[IL_PATH_LEN]; /* ELF object path from DCMD_PROC_MAPDEBUG
                                 ("" when the mapping has no object) */
} il_map_t;

/* One process (from DCMD_PROC_INFO + DCMD_PROC_MAPDEBUG_BASE). */
typedef struct {
    int pid;
    int parent;
    char exe[IL_PATH_LEN]; /* path of the initial executable */
    uint32_t threads;      /* procfs_info.num_threads */
    uint64_t private_mem;  /* procfs_info.private_mem (bytes) */
    uint64_t start_time_ns; /* procfs_info.start_time (nsec) */
    il_map_t *maps;
    size_t nmaps;
    size_t capmaps;
} il_proc_t;

typedef struct {
    il_proc_t *procs;
    size_t nprocs;
    size_t capprocs;
    uint64_t generated_unix; /* seconds since epoch (host clock) */
    int errors;              /* processes skipped (vanished mid-walk, etc.) */
} il_snapshot_t;

/*
 * Collect one snapshot of the live target. Returns 0 on success
 * (nprocs > 0), -1 when nothing could be collected at all.
 * The caller owns the snapshot and must call il_snapshot_free().
 */
int il_collect(il_snapshot_t *snap);

/* Release all memory owned by a snapshot. */
void il_snapshot_free(il_snapshot_t *snap);

/*
 * Write the snapshot as one JSON document (schema "imagelens-runtime/v1",
 * see PORTING-NOTES.md). Returns 0 on success, -1 on write error.
 * `synthetic` is always 0 for collector output; it exists so the
 * host-side test fixtures can share the schema with synthetic=true.
 */
int il_snapshot_to_json(const il_snapshot_t *snap, FILE *out, int synthetic);

#ifdef __cplusplus
}
#endif

#endif /* IMAGELENS_COLLECTOR_H */
