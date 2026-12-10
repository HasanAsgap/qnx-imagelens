/* Minimal static resmgr — diagnostic only, NOT part of the repo.
 * Serves a fixed string on every read, canonical QNX pattern:
 * iofunc_read_verify + offset advance + SETIOV/_RESMGR_NPARTS.
 * If this serves data and the imagelens handler does not, the bug is
 * in the imagelens handler; if this also returns 0 bytes, the problem
 * is environmental (attach / target /dev handling). */
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/dispatch.h>
#include <sys/iofunc.h>
#include <sys/neutrino.h>
#include <sys/resmgr.h>

static const char MSG[] = "HELLO-RESMGR-STATIC-0123456789\n";
static const size_t MSG_LEN = sizeof(MSG) - 1;

static int mini_io_read(resmgr_context_t *ctp, io_read_t *msg, RESMGR_OCB_T *ocb) {
    iofunc_ocb_t *o = (iofunc_ocb_t *)ocb;
    int nonblock = 0;
    int status = iofunc_read_verify(ctp, msg, o, &nonblock);
    fprintf(stderr, "mini: read offset=%lld nbytes=%u verify=%d nonblock=%d\n",
            (long long)o->offset, (unsigned)msg->i.nbytes, status, nonblock);
    if (status != EOK)
        return status;
    size_t off = (size_t)o->offset;
    if (off >= MSG_LEN) {
        MsgReply(ctp->rcvid, EOK, NULL, 0);
        return _RESMGR_NOREPLY;
    }
    size_t avail = MSG_LEN - off;
    size_t n = (size_t)msg->i.nbytes;
    if (n > avail) n = avail;
    o->offset += (off_t)n;
    /* Direct MsgReply (not SETIOV/_RESMGR_NPARTS): isolates whether the
     * framework reply path is the problem. */
    int mrc = MsgReply(ctp->rcvid, EOK, MSG + off, n);
    fprintf(stderr, "mini: serve %zu bytes via MsgReply rc=%d, new offset=%lld\n",
            n, mrc, (long long)o->offset);
    return _RESMGR_NOREPLY;
}

int main(int argc, char **argv) {
    /* Mount under /tmp, NOT /dev: isolates whether the 0-byte reads
     * are specific to /dev (procnto device filesystem) or to the
     * resmgr reply path itself. */
    const char *mount = "/tmp/imagelens-mini";
    dispatch_t *dpp = dispatch_create();
    if (!dpp) { perror("dispatch_create"); return 1; }
    resmgr_attr_t ra;
    memset(&ra, 0, sizeof(ra));
    ra.nparts_max = 1;
    ra.msg_max_size = 4096;
    resmgr_connect_funcs_t cf;
    resmgr_io_funcs_t io;
    iofunc_attr_t attr;
    iofunc_func_init(_RESMGR_CONNECT_NFUNCS, &cf, _RESMGR_IO_NFUNCS, &io);
    io.read = mini_io_read;
    iofunc_attr_init(&attr, S_IFCHR | 0666, 0, 0);
    int id = resmgr_attach(dpp, &ra, mount, _FTYPE_ANY, 0, &cf, &io, &attr);
    if (id == -1) { perror("resmgr_attach"); return 1; }
    /* Resmgr-specific dispatch loop (resmgr_block/resmgr_handler),
     * the pattern from the QNX resmgr examples — instead of the
     * generic dispatch_block/dispatch_handler used before. */
    resmgr_context_t *ctp = resmgr_context_alloc(dpp);
    if (!ctp) { perror("resmgr_context_alloc"); return 1; }
    fprintf(stderr, "mini: attached at %s\n", mount);
    for (;;) {
        if ((ctp = resmgr_block(ctp)) == NULL) { perror("resmgr_block"); continue; }
        resmgr_handler(ctp);
    }
    return 0;
}
