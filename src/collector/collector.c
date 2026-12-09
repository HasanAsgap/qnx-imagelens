/*
 * ImageLens native target collector — snapshot engine.
 *
 * Walks /proc with the native devctl() API:
 *   open("/proc/<pid>/as")                                   (per process)
 *   devctl(fd, DCMD_PROC_INFO, &info, sizeof info, NULL)     -> debug_process_t
 *   devctl(fd, DCMD_PROC_MAPDEBUG_BASE, &dbg, bufsz, NULL)    -> exe path
 *   devctl(fd, DCMD_PROC_PAGEDATA, pages, cap, &info)         -> ALL maps
 *   devctl(fd, DCMD_PROC_MAPDEBUG, &dbg, bufsz, NULL)         -> object path
 *     (dbg.vaddr = map base address on input)
 *
 * PAGEDATA (not MAPINFO) enumerates the maps — Gate 1 probe, 2026-12-05,
 * live QNX 8.0.0 target: DCMD_PROC_MAPINFO IGNORES its input vaddr and
 * always returns the first (lowest) mapping (12 calls with advancing
 * vaddr all returned the same map), so it cannot iterate. PAGEDATA
 * returns the process's whole page-table map list in one call
 * (info = total count); entries are segment chunks, MAP_ELF-flagged
 * for ELF mappings. See PORTING-NOTES.md assumption 1 (REFUTED).
 *
 * Header facts (SDP 8.0, sys/procfs.h):
 *   procfs_info == debug_process_t  (pid, parent, num_threads,
 *     private_mem, start_time, base_address, ...)
 *   procfs_mapinfo == _procfs_map_info { vaddr, size, flags, dev,
 *     offset, ino, paddr }
 *   procfs_debuginfo == _procfs_debug_info { vaddr, char path[] }
 *   MAP_ELF = 0x20, MAP_STACK = 0x1000, MAP_ANON = 0x80000
 *     (sys/mman.h)
 *
 * Runs on the TARGET (QNX 8.0, x86_64). Must run as root: devctl() on
 * another process's /proc/<pid>/as requires privilege.
 *
 * This file deliberately has NO resmgr / networking code: the snapshot
 * engine is the part Gate 1 must prove first (--once over SSH). The
 * /dev/imagelens server lives in resmgr.c and reuses il_collect().
 */

#define _FILE_OFFSET_BITS 64

#include "collector.h"

#include <ctype.h>
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

#include <devctl.h>
#include <sys/mman.h>
#include <sys/procfs.h>

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */

static int is_pid_dir(const char *name) {
    if (name[0] == '\0') return 0;
    for (const char *p = name; *p; p++) {
        if (!isdigit((unsigned char)*p)) return 0;
    }
    return 1;
}

static int grow_maps(il_proc_t *proc) {
    if (proc->nmaps < proc->capmaps) return 0;
    size_t ncap = proc->capmaps ? proc->capmaps * 2 : 32;
    il_map_t *nm = realloc(proc->maps, ncap * sizeof(*nm));
    if (!nm) return -1;
    proc->maps = nm;
    proc->capmaps = ncap;
    return 0;
}

static int grow_procs(il_snapshot_t *snap) {
    if (snap->nprocs < snap->capprocs) return 0;
    size_t ncap = snap->capprocs ? snap->capprocs * 2 : 32;
    il_proc_t *np = realloc(snap->procs, ncap * sizeof(*np));
    if (!np) return -1;
    snap->procs = np;
    snap->capprocs = ncap;
    return 0;
}

/* Resolve the ELF object path for one mapping. `fd` is the open
 * /proc/<pid>/as descriptor. Returns 0 and fills `out` on success,
 * -1 when the kernel has no object for this mapping. */
static int map_object_path(int fd, uint64_t vaddr, char *out, size_t outsz) {
    size_t bufsz = sizeof(procfs_debuginfo) + PATH_MAX;
    char *buf = malloc(bufsz);
    if (!buf) return -1;
    procfs_debuginfo *dbg = (procfs_debuginfo *)buf;
    memset(buf, 0, bufsz);
    dbg->vaddr = vaddr;
    int rc = devctl(fd, DCMD_PROC_MAPDEBUG, dbg, bufsz, NULL);
    if (rc != EOK) {
        free(buf);
        return -1;
    }
    /* The returned path is the kernel's best guess at the ELF object,
     * which may be a HOST-side build path rather than the target path
     * (see PORTING-NOTES.md). The host Diff matches on basename. */
    snprintf(out, outsz, "%s", dbg->path);
    free(buf);
    return 0;
}

/* Read the initial-executable path for a process. */
static int exe_path(int fd, char *out, size_t outsz) {
    size_t bufsz = sizeof(procfs_debuginfo) + PATH_MAX;
    char *buf = malloc(bufsz);
    if (!buf) return -1;
    memset(buf, 0, bufsz);
    int rc = devctl(fd, DCMD_PROC_MAPDEBUG_BASE, buf, bufsz, NULL);
    if (rc != EOK) {
        free(buf);
        return -1;
    }
    procfs_debuginfo *dbg = (procfs_debuginfo *)buf;
    snprintf(out, outsz, "%s", dbg->path);
    free(buf);
    return 0;
}

/* ------------------------------------------------------------------ */
/* one process                                                         */
/* ------------------------------------------------------------------ */

static int collect_one(int pid, il_proc_t *proc) {
    char aspath[64];
    snprintf(aspath, sizeof(aspath), "/proc/%d/as", pid);
    int fd = open(aspath, O_RDONLY);
    if (fd < 0) return -1;

    procfs_info info;
    memset(&info, 0, sizeof(info));
    if (devctl(fd, DCMD_PROC_INFO, &info, sizeof(info), NULL) != EOK) {
        close(fd);
        return -1;
    }

    memset(proc, 0, sizeof(*proc));
    proc->pid = info.pid;
    proc->parent = info.parent;
    proc->threads = info.num_threads;
    proc->private_mem = info.private_mem;
    proc->start_time_ns = info.start_time;
    if (exe_path(fd, proc->exe, sizeof(proc->exe)) != 0) {
        /* Fall back to the numeric path; the host Diff still matches
         * this process by pid, just without a readable exe name. */
        snprintf(proc->exe, sizeof(proc->exe), "/proc/%d", pid);
    }

    /* Enumerate memory maps with DCMD_PROC_PAGEDATA.
     *
     * Gate 1 probe (2026-12-05, live QNX 8.0.0 target): DCMD_PROC_MAPINFO
     * IGNORES its input vaddr — every call returns the first (lowest)
     * mapping, so it cannot iterate (12 calls with advancing vaddr all
     * returned vaddr=0x1148000000, size 4096). PAGEDATA returns the
     * process's whole page-table map list in ONE call (info = total
     * count; entries are segment chunks, MAP_ELF-flagged for ELF
     * mappings). Each ELF chunk's object is resolved with
     * DCMD_PROC_MAPDEBUG (address within the module). */
    procfs_mapinfo *pages = NULL;
    size_t cap = 512;
    size_t nfilled = 0;
    for (int attempt = 0; attempt < 3; attempt++) {
        free(pages);
        pages = calloc(cap, sizeof(*pages));
        if (!pages) break;
        pages[0].vaddr = 0;
        int info = -1;
        int rc = devctl(fd, DCMD_PROC_PAGEDATA, pages, cap * sizeof(*pages), &info);
        if (rc != EOK) { free(pages); pages = NULL; break; }
        /* Kernel fills from index 0; entries stay zero after the last. */
        nfilled = 0;
        while (nfilled < cap && (pages[nfilled].size != 0 || pages[nfilled].vaddr != 0))
            nfilled++;
        /* info = total that could be returned; grow + retry if truncated. */
        if (info < 0 || (size_t)info <= nfilled) break;
        cap = (size_t)info + 64;
    }
    if (pages) {
        for (size_t i = 0; i < nfilled; i++) {
            if (grow_maps(proc) != 0) break;
            il_map_t *m = &proc->maps[proc->nmaps++];
            m->vaddr = pages[i].vaddr;
            m->size = pages[i].size;
            m->flags = pages[i].flags;
            m->object[0] = '\0';
            if (pages[i].flags & MAP_ELF) {
                /* Best effort: a mapping without a resolvable object is
                 * still recorded (vaddr/size/flags), just with an empty
                 * object string. */
                (void)map_object_path(fd, pages[i].vaddr, m->object, sizeof(m->object));
            }
        }
        free(pages);
    }

    close(fd);
    return 0;
}

/* ------------------------------------------------------------------ */
/* whole snapshot                                                      */
/* ------------------------------------------------------------------ */

int il_collect(il_snapshot_t *snap) {
    memset(snap, 0, sizeof(*snap));
    snap->generated_unix = (uint64_t)time(NULL);

    DIR *dir = opendir("/proc");
    if (!dir) return -1;
    struct dirent *ent;
    while ((ent = readdir(dir)) != NULL) {
        if (!is_pid_dir(ent->d_name)) continue;
        if (snap->nprocs >= IL_MAX_PROCS) break;
        int pid = atoi(ent->d_name);
        if (pid <= 0) continue;
        if (grow_procs(snap) != 0) break;
        il_proc_t *proc = &snap->procs[snap->nprocs];
        if (collect_one(pid, proc) != 0) {
            snap->errors++;
            continue;
        }
        snap->nprocs++;
    }
    closedir(dir);
    return snap->nprocs > 0 ? 0 : -1;
}

void il_snapshot_free(il_snapshot_t *snap) {
    if (!snap) return;
    for (size_t i = 0; i < snap->nprocs; i++) free(snap->procs[i].maps);
    free(snap->procs);
    memset(snap, 0, sizeof(*snap));
}

/* ------------------------------------------------------------------ */
/* JSON output                                                         */
/* ------------------------------------------------------------------ */

static void json_escape(FILE *out, const char *s) {
    for (const unsigned char *p = (const unsigned char *)s; *p; p++) {
        switch (*p) {
        case '"': fputs("\\\"", out); break;
        case '\\': fputs("\\\\", out); break;
        case '\b': fputs("\\b", out); break;
        case '\f': fputs("\\f", out); break;
        case '\n': fputs("\\n", out); break;
        case '\r': fputs("\\r", out); break;
        case '\t': fputs("\\t", out); break;
        default:
            if (*p < 0x20) fprintf(out, "\\u%04x", *p);
            else fputc(*p, out);
        }
    }
}

static void json_string(FILE *out, const char *s) {
    fputc('"', out);
    json_escape(out, s ? s : "");
    fputc('"', out);
}

int il_snapshot_to_json(const il_snapshot_t *snap, FILE *out, int synthetic) {
    char iso[64] = "";
    time_t t = (time_t)snap->generated_unix;
    struct tm tmv;
    if (gmtime_r(&t, &tmv)) {
        strftime(iso, sizeof(iso), "%Y-%m-%dT%H:%M:%SZ", &tmv);
    }

    fprintf(out, "{\n  \"schemaVersion\": 1,\n");
    fprintf(out, "  \"generator\": \"imagelens-collector 0.1.0\",\n");
#ifdef __aarch64__
    fprintf(out, "  \"target\": \"qnx8.0-aarch64le-qemu\",\n");
#else
    fprintf(out, "  \"target\": \"qnx8.0-x86_64-qemu\",\n");
#endif
    fprintf(out, "  \"generatedUnix\": %llu,\n",
            (unsigned long long)snap->generated_unix);
    fprintf(out, "  \"generatedIso\": ");
    json_string(out, iso);
    fprintf(out, ",\n");
    fprintf(out, "  \"synthetic\": %s,\n", synthetic ? "true" : "false");
    fprintf(out, "  \"errors\": %d,\n", snap->errors);
    fprintf(out, "  \"processes\": [");
    for (size_t i = 0; i < snap->nprocs; i++) {
        const il_proc_t *p = &snap->procs[i];
        fprintf(out, "%s\n    {\n", i == 0 ? "" : ",");
        fprintf(out, "      \"pid\": %d,\n", p->pid);
        fprintf(out, "      \"parent\": %d,\n", p->parent);
        fprintf(out, "      \"exe\": ");
        json_string(out, p->exe);
        fprintf(out, ",\n");
        fprintf(out, "      \"threads\": %u,\n", p->threads);
        fprintf(out, "      \"privateMemBytes\": %llu,\n",
                (unsigned long long)p->private_mem);
        fprintf(out, "      \"startTimeNs\": %llu,\n",
                (unsigned long long)p->start_time_ns);
        fprintf(out, "      \"maps\": [");
        for (size_t j = 0; j < p->nmaps; j++) {
            const il_map_t *m = &p->maps[j];
            fprintf(out, "%s\n        {", j == 0 ? "" : ",");
            fprintf(out, "\"vaddr\": %llu, \"size\": %llu, \"flags\": %u, \"object\": ",
                    (unsigned long long)m->vaddr,
                    (unsigned long long)m->size, m->flags);
            json_string(out, m->object);
            fputc('}', out);
        }
        fprintf(out, "%s]\n    }", p->nmaps ? "\n      " : "");
    }
    fprintf(out, "%s]\n}\n", snap->nprocs ? "\n  " : "");
    return ferror(out) ? -1 : 0;
}
