#import <AppKit/AppKit.h>
#include <unistd.h>

@interface CoverWindow : NSWindow
@end
@implementation CoverWindow
- (BOOL)canBecomeKeyWindow { return YES; }
@end

// A separate local process with one opaque window. Its only inputs are
// the fixture browser's bounds and the lifetime of the parent pipe.
int main(int argc, char **argv) {
  @autoreleasepool {
    if (argc != 5) return 1;
    [NSApplication sharedApplication];
    [NSApp setActivationPolicy:NSApplicationActivationPolicyRegular];
    [NSApp finishLaunching];
    NSRect rect = NSMakeRect(atoi(argv[1]), atoi(argv[2]), atoi(argv[3]), atoi(argv[4]));
    rect.origin.y = NSMaxY(NSScreen.screens.firstObject.frame) - NSMaxY(rect);
    NSWindow *cover = [[CoverWindow alloc] initWithContentRect:rect
        styleMask:NSWindowStyleMaskBorderless backing:NSBackingStoreBuffered defer:NO];
    cover.opaque = YES;
    cover.backgroundColor = NSColor.windowBackgroundColor;
    cover.hasShadow = NO;
    cover.releasedWhenClosed = NO;
    // Request key focus as another app would, even on a hosted Mac.
    [NSApp activateIgnoringOtherApps:YES];
    [cover makeKeyAndOrderFront:nil];
    [cover orderFrontRegardless];
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
      char byte;
      (void)read(STDIN_FILENO, &byte, 1);
      dispatch_async(dispatch_get_main_queue(), ^{ [NSApp terminate:nil]; });
    });
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 45 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
      [NSApp terminate:nil];
    });
    [NSApp run];
    [cover close];
  }
  return 0;
}
