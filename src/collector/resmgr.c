/*
 * ImageLens native target collector — /dev/imagelens resource manager.
 *
 * Canonical QNX resource-manager skeleton (dispatch + resmgr_attach +
 * iofunc defaults), with a single custom operation: io_read serves the
 * current snapshot JSON. See resmgr.h for the serving model and
 * PORTING-NOTES.md for what Gate 1 must verify by running it.
 */

/* RESMGR_OCB_T defaults to void in <sys/resmgr.h>, so the handler
 * receives ocb as void* and casts it to the real iofunc_ocb_t
 * (defining RESMGR_OCB_T as iofunc_ocb_t does NOT work: resmgr.h is
 * pulled in by <sys/iofunc.h>/<sys/dispatch.h> before iofunc_ocb_t
 * is declared, and the struct members are parsed with void*). */
#include "collector.h"
#include "resmgr.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include <sys/dispatch.h>
#include <sys/iofunc.h>
#include <sys/neutrino.h>
#include <sys/resmgr.h>

/* Snapshot buffer served to readers. Refreshed on every read that
 * starts at offset 0; grown as needed (no fixed cap — a snapshot of
 * a busy target is still small, tens of KB). */
static char *g_buf = NULL;
static size_t g_len = 0;
static size_t g_cap = 0;

/* Collect a fresh snapshot into g_buf. Returns 0 on success. */
static int refresh_snapshot(void) {
    il_snapshot_t snap;
    if (il_collect(&snap) != 0) return -1;

    /* Render into a growing memory buffer via a temp file: neither
     * open_memstream nor fmemopen exists in QNX 8.0 libc (verified
     * against the SDP headers on Gate 1) — use tmpfile() instead
     * (PORTING-NOTES assumption 5 fallback, minus the 256 KB cap). */
    FILE *tf = tmpfile();
    if (!tf) {
        il_snapshot_free(&snap);
        return -1;
    }
    int rc = il_snapshot_to_json(&snap, tf, 0);
    il_snapshot_free(&snap);
    if (rc != 0) {
        fclose(tf);
        return -1;
    }
    if (fseek(tf, 0, SEEK_END) != 0) {
        fclose(tf);
        return -1;
    }
    long sz = ftell(tf);
    if (sz < 0) {
        fclose(tf);
        return -1;
    }
    if ((size_t)sz + 1 > g_cap) {
        char *nb = realloc(g_buf, (size_t)sz + 1);
        if (!nb) {
            fclose(tf);
            return -1;
        }
        g_buf = nb;
        g_cap = (size_t)sz + 1;
    }
    rewind(tf);
    if (sz > 0 && fread(g_buf, 1, (size_t)sz, tf) != (size_t)sz) {
        fclose(tf);
        return -1;
    }
    fclose(tf);
    g_buf[sz] = '\0';
    g_len = (size_t)sz;
    return 0;
}

static int il_io_read(resmgr_context_t *ctp, io_read_t *msg, RESMGR_OCB_T *ocb) {
    /* RESMGR_OCB_T is void: the real OCB is an iofunc_ocb_t. */
    iofunc_ocb_t *o = (iofunc_ocb_t *)ocb;
    /* A read starting at offset 0 means a new reader: refresh. */
    if (o->offset == 0) {
        if (refresh_snapshot() != 0) {
            /* Serve the previous snapshot if we have one; otherwise
             * fail the read so the client knows the data is stale. */
            if (g_len == 0) return EIO;
        }
    }
    size_t off = (size_t)o->offset;
    if (off >= g_len) {
        /* EOF: empty reply. */
        MsgReply(ctp->rcvid, EOK, NULL, 0);
        return _RESMGR_NOREPLY;
    }
    size_t avail = g_len - off;
    size_t n = (size_t)msg->i.nbytes;
    if (n > avail) n = avail;
    MsgReply(ctp->rcvid, EOK, g_buf + off, (int)n);
    return _RESMGR_NOREPLY;
}

int il_serve(const char *mountpoint) {
    dispatch_t *dpp;
    resmgr_attr_t resmgr_attr;
    dispatch_context_t *ctp;
    resmgr_connect_funcs_t connect_funcs;
    resmgr_io_funcs_t io_funcs;
    iofunc_attr_t attr;
    int id;

    if ((dpp = dispatch_create()) == NULL) {
        perror("imagelens-collector: dispatch_create");
        return 1;
    }
    memset(&resmgr_attr, 0, sizeof(resmgr_attr));
    resmgr_attr.nparts_max = 1;
    resmgr_attr.msg_max_size = 4096;

    iofunc_func_init(_RESMGR_CONNECT_NFUNCS, &connect_funcs,
                     _RESMGR_IO_NFUNCS, &io_funcs);
    io_funcs.read = il_io_read;

    iofunc_attr_init(&attr, S_IFCHR | 0666, 0, 0);

    id = resmgr_attach(dpp, &resmgr_attr, mountpoint, _FTYPE_ANY, 0,
                       &connect_funcs, &io_funcs, &attr);
    if (id == -1) {
        perror("imagelens-collector: resmgr_attach");
        return 1;
    }

    ctp = dispatch_context_alloc(dpp);
    if (!ctp) {
        perror("imagelens-collector: dispatch_context_alloc");
        return 1;
    }
    fprintf(stderr, "imagelens-collector: /dev/imagelens attached at %s\n",
            mountpoint);
    for (;;) {
        if ((ctp = dispatch_block(ctp)) == NULL) {
            perror("imagelens-collector: dispatch_block");
            continue;
        }
        dispatch_handler(ctp);
    }
    /* NOT REACHED */
    return 0;
}
