#import <AppKit/AppKit.h>

// Exercise the signed bundle's actual NSDockTilePlugIn methods without
// moving the user's Dock or requiring UI automation permissions.
@interface CheckTile : NSObject
@property(nonatomic, strong) NSView *contentView;
@property(nonatomic) NSInteger updates;
@end
@implementation CheckTile
- (void)display { self.updates++; }
- (NSSize)size { return NSMakeSize(128, 128); }
@end

static void selectIcon(int index) {
  CFPreferencesSetAppValue(CFSTR("DockIconChoice"), (__bridge CFNumberRef)@(index),
                           CFSTR("com.andytechcoder.arc-rebuilt"));
  CFPreferencesAppSynchronize(CFSTR("com.andytechcoder.arc-rebuilt"));
}

static void tileCheck(BOOL ok, NSString *message) {
  if (!ok) @throw [NSException exceptionWithName:@"DockTileCheck" reason:message userInfo:nil];
}

int main(int argc, char **argv) {
  @autoreleasepool {
    if (argc != 2 || ![NSProcessInfo.processInfo.environment[@"GITHUB_ACTIONS"] isEqualToString:@"true"]) return 2;
    [NSApplication sharedApplication];
    NSString *path = [[NSString stringWithUTF8String:argv[1]] stringByStandardizingPath];
    NSBundle *bundle = [NSBundle bundleWithPath:path];
    tileCheck(bundle.isLoaded || [bundle load], @"Cannot load the Dock tile bundle");
    NSObject<NSDockTilePlugIn> *plugin = [[bundle.principalClass alloc] init];
    tileCheck([plugin conformsToProtocol:@protocol(NSDockTilePlugIn)], @"Missing plug-in principal class");
    CheckTile *tile = [CheckTile new];
    CFStringRef domain = CFSTR("com.andytechcoder.arc-rebuilt");
    CFPropertyListRef previous = CFPreferencesCopyAppValue(CFSTR("DockIconChoice"),domain);
    int status = 0;
    @try {
      NSMutableSet<NSData *> *images = [NSMutableSet set];
      for (int i=0;i<=9;i++) {
        selectIcon(i);
        [plugin setDockTile:(NSDockTile *)(id)tile];
        tileCheck(tile.updates == i+1,@"Tile was not displayed");
        if (i==0 || i==9) {
          tileCheck(!tile.contentView,@"Default icon must be drawn by macOS");
        } else {
          NSImageView *view = (NSImageView *)tile.contentView;
          tileCheck([view isKindOfClass:NSImageView.class] && view.image.isValid,@"Icon missing");
          tileCheck(NSEqualSizes(view.frame.size,tile.size),@"Icon clipped");
          [images addObject:view.image.TIFFRepresentation];
        }
      }
      tileCheck(images.count==8,@"Alternate icon artwork is duplicated");
      selectIcon(8);
      NSDistributedNotificationCenter *center = NSDistributedNotificationCenter.defaultCenter;
      NSString *name = @"com.andytechcoder.arc-rebuilt.dockIconChanged";
      [center postNotificationName:name object:nil userInfo:@{@"index":@0} deliverImmediately:YES];
      NSDate *limit = [NSDate dateWithTimeIntervalSinceNow:3];
      while (tile.updates==10 && limit.timeIntervalSinceNow>0)
        [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.03]];
      tileCheck(tile.updates==11 && tile.contentView!=nil,@"Notification did not read the app's selection");
      [center postNotificationName:name object:nil userInfo:nil deliverImmediately:YES];
      [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.04]];
      [plugin setDockTile:nil];
      [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.3]];
      tileCheck(tile.updates==11,@"Detached tile was refreshed");
      puts("Checked the original Dock tile, eight alternatives, unknown selection, updates and detach.");
    } @catch (NSException *exception) {
      NSLog(@"%@",exception);
      status = 1;
    } @finally {
      [plugin setDockTile:nil];
      CFPreferencesSetAppValue(CFSTR("DockIconChoice"),previous,domain);
      CFPreferencesAppSynchronize(domain);
      if (previous) CFRelease(previous);
    }
    return status;
  }
}
