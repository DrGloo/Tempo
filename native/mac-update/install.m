#import <AppKit/AppKit.h>
#include <sys/stat.h>
#include <unistd.h>

static BOOL sameDirectory(const char *path, struct stat expected) {
    struct stat current;
    return lstat(path, &current) == 0 && S_ISDIR(current.st_mode) &&
        current.st_dev == expected.st_dev && current.st_ino == expected.st_ino;
}

static void launch(NSURL *installed, NSURL *candidate, BOOL swapped) {
    NSWorkspaceOpenConfiguration *config = [NSWorkspaceOpenConfiguration configuration];
    config.createsNewApplicationInstance = YES;
    [[NSWorkspace sharedWorkspace] openApplicationAtURL:installed configuration:config
        completionHandler:^(NSRunningApplication *app, NSError *error) {
            if (!app && swapped) {
                if (renamex_np(installed.fileSystemRepresentation, candidate.fileSystemRepresentation,
                               RENAME_SWAP) != 0) exit(1);
                launch(installed, candidate, NO);
                return;
            }
            if (app) {
                [[NSFileManager defaultManager] removeItemAtURL:candidate error:nil];
                rmdir(candidate.URLByDeletingLastPathComponent.fileSystemRepresentation);
            }
            exit(app && swapped ? 0 : 1);
        }];
}

int main(int argc, char **argv) {
    @autoreleasepool {
        if (argc != 3) return 1;
        pid_t parent = getppid();
        struct stat original, staged;
        if (parent <= 1 || lstat(argv[1], &original) || lstat(argv[2], &staged) ||
            !S_ISDIR(original.st_mode) || !S_ISDIR(staged.st_mode) ||
            original.st_dev != staged.st_dev || original.st_ino == staged.st_ino) return 1;

        NSURL *installed = [NSURL fileURLWithFileSystemRepresentation:argv[1] isDirectory:YES relativeToURL:nil];
        NSURL *candidate = [NSURL fileURLWithFileSystemRepresentation:argv[2] isDirectory:YES relativeToURL:nil];
        // Wait for Electron to release its single-instance lock and the old bundle.
        if (write(STDOUT_FILENO, "ready\n", 6) != 6) return 1;
        close(STDOUT_FILENO);
        for (int i = 0; i < 1200 && getppid() == parent; ++i) usleep(50000);
        if (getppid() == parent || !sameDirectory(argv[1], original) || !sameDirectory(argv[2], staged)) return 1;

        // Both paths remain valid even if the machine loses power during replacement.
        launch(installed, candidate, renamex_np(argv[1], argv[2], RENAME_SWAP) == 0);
        [[NSRunLoop mainRunLoop] run];
        return 1;
    }
}
