#import <Foundation/Foundation.h>
#include <stdio.h>

// Only called for disposable documents in the test Profile. Let the
// host volume supply the actual IDs, independent of the app's resolver.
int main(int argc, char **argv) {
  @autoreleasepool {
    for (int i = 1; i < argc; i++) {
      NSString *path = [NSString stringWithUTF8String:argv[i]];
      NSURL *url = [NSURL fileURLWithPath:path isDirectory:NO].fileReferenceURL;
      if (!url.isFileReferenceURL || !url.absoluteString.UTF8String) return 1;
      puts(url.absoluteString.UTF8String);
    }
  }
  return 0;
}
