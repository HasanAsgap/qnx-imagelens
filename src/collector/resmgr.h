/*
 * ImageLens native target collector — /dev/imagelens resource manager.
 *
 * Serves a fresh snapshot (il_collect) on every read of /dev/imagelens:
 * a host-side client reads the device and gets the current JSON document.
 * The snapshot engine is shared with --once (collector.c); only the
 * serving layer is new here.
 *
 * Serving model (deliberately minimal):
 *   - one global snapshot buffer, refreshed when a read starts at
 *     offset 0 (i.e. once per open/read cycle);
 *   - reads reply with MsgReply() directly and return _RESMGR_NOREPLY;
 *   - all other operations use the iofunc defaults.
 *
 * This is the LEAST-verified part of the collector (it cannot be tested
 * without a QNX target — see PORTING-NOTES.md). Gate 1 proves --once
 * first; --serve is the Day 3 stretch. If the resmgr misbehaves on
 * target, --once over SSH remains the working data path.
 */

#ifndef IMAGELENS_RESMGR_H
#define IMAGELENS_RESMGR_H

#ifdef __cplusplus
extern "C" {
#endif

/*
 * Attach /dev/imagelens (or `mountpoint`) and serve snapshots forever.
 * Returns only on fatal error (then the process exits non-zero).
 */
int il_serve(const char *mountpoint);

#ifdef __cplusplus
}
#endif

#endif /* IMAGELENS_RESMGR_H */
