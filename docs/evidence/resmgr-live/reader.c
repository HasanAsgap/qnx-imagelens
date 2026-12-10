/* Tiny resmgr reader — diagnostic only, NOT part of the repo.
 * Opens a device path, reads with explicit sizes, prints exactly what
 * read() returns (count, errno, first bytes). Bypasses dd/cat. */
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>

int main(int argc, char **argv) {
    if (argc < 2) { fprintf(stderr, "usage: reader <path>\n"); return 2; }
    int fd = open(argv[1], O_RDONLY);
    if (fd < 0) { perror("open"); return 1; }
    char buf[512];
    for (int i = 0; i < 3; i++) {
        errno = 0;
        ssize_t r = read(fd, buf, sizeof(buf));
        printf("read #%d -> %zd errno=%d (%s)\n", i, r, errno, strerror(errno));
        if (r > 0) {
            printf("first %zd bytes: ", r < 64 ? r : 64);
            fwrite(buf, 1, r < 64 ? (size_t)r : 64, stdout);
            printf("\n");
        }
        if (r == 0) break;
    }
    close(fd);
    return 0;
}
