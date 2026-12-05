/*
 * ImageLens native target collector — command line front end.
 *
 *   imagelens-collector --once [--out FILE]
 *       Collect one snapshot now and print the JSON to stdout
 *       (or write it to FILE). This is the Gate 1 data path:
 *       scp the binary to the target, run it over SSH, capture
 *       the JSON on the host. No resmgr, no daemon, no risk.
 *
 *   imagelens-collector --serve [--mount /dev/imagelens]
 *       Attach the /dev/imagelens resource manager (see resmgr.c)
 *       and serve a fresh snapshot on every read. Day 3 stretch:
 *       only after --once is proven on the target.
 *
 * Exit codes: 0 = snapshot written, 1 = collection failed,
 * 2 = usage error. Must run as root (devctl on /proc needs it).
 */

#include "collector.h"
#include "resmgr.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static void usage(FILE *out) {
    fprintf(out,
        "Usage:\n"
        "  imagelens-collector --once [--out FILE]\n"
        "  imagelens-collector --serve [--mount /dev/imagelens]\n");
}

static int do_once(const char *outfile) {
    il_snapshot_t snap;
    if (il_collect(&snap) != 0) {
        fprintf(stderr, "imagelens-collector: no processes collected\n");
        return 1;
    }
    FILE *out = stdout;
    if (outfile) {
        out = fopen(outfile, "w");
        if (!out) {
            perror("imagelens-collector: fopen");
            il_snapshot_free(&snap);
            return 1;
        }
    }
    int rc = il_snapshot_to_json(&snap, out, 0);
    if (outfile) fclose(out);
    fprintf(stderr,
            "imagelens-collector: %zu processes, %d skipped, %s\n",
            snap.nprocs, snap.errors,
            rc == 0 ? "snapshot written" : "WRITE ERROR");
    il_snapshot_free(&snap);
    return rc == 0 ? 0 : 1;
}

int main(int argc, char **argv) {
    const char *mode = NULL;
    const char *outfile = NULL;
    const char *mount = "/dev/imagelens";

    for (int i = 1; i < argc; i++) {
        if (strcmp(argv[i], "--once") == 0) mode = "once";
        else if (strcmp(argv[i], "--serve") == 0) mode = "serve";
        else if (strcmp(argv[i], "--out") == 0 && i + 1 < argc) outfile = argv[++i];
        else if (strcmp(argv[i], "--mount") == 0 && i + 1 < argc) mount = argv[++i];
        else if (strcmp(argv[i], "--help") == 0 || strcmp(argv[i], "-h") == 0) {
            usage(stdout);
            return 0;
        } else {
            fprintf(stderr, "imagelens-collector: unknown argument '%s'\n", argv[i]);
            usage(stderr);
            return 2;
        }
    }
    if (!mode) {
        usage(stderr);
        return 2;
    }
    if (strcmp(mode, "once") == 0) return do_once(outfile);
    /* --serve */
    fprintf(stderr, "imagelens-collector: serving snapshots at %s\n", mount);
    return il_serve(mount);
}
