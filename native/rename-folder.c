#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <linux/fs.h>
#include <stdio.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <unistd.h>

/* Never fall back to rename(): an occupied empty directory must survive. */
int main(int argc, char **argv) {
  struct stat source;
  if (argc != 3) {
    errno = EINVAL;
  } else if (lstat(argv[1], &source) != 0) {
    /* Preserve lstat's errno. */
  } else if (!S_ISDIR(source.st_mode)) {
    errno = ENOTDIR;
  } else {
#ifdef SYS_renameat2
    if (syscall(SYS_renameat2, AT_FDCWD, argv[1], AT_FDCWD, argv[2],
                RENAME_NOREPLACE) == 0)
      return 0;
#else
    errno = ENOSYS;
#endif
  }
  fprintf(stderr, "errno:%d\n", errno);
  return 1;
}
