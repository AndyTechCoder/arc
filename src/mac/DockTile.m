#import <AppKit/AppKit.h>

// macOS hosts this small AppKit bundle when a tile stays in the Dock
// after Quit. It has no dependency on Electron or the browser database.
static NSString *const Changed = @"com.andytechcoder.arc-rebuilt.dockIconChanged";
static NSString *const Domain = @"com.andytechcoder.arc-rebuilt";

@interface ArcRebuiltDockTile : NSObject <NSDockTilePlugIn>
@property(nonatomic, strong) NSDockTile *tile;
@end

@implementation ArcRebuiltDockTile
- (void)refresh {
  NSDockTile *tile = self.tile;
  if (!tile) return;
  // A notification only tells us when to refresh. Never take a name,
  // file or drawing from its payload.
  CFStringRef domain = (__bridge CFStringRef)Domain;
  CFPreferencesAppSynchronize(domain);
  Boolean valid = false;
  CFIndex index = CFPreferencesGetAppIntegerValue(CFSTR("DockIconChoice"), domain, &valid);
  NSImageView *view = nil;
  if (valid && index >= 1 && index < DOCK_ICON_COUNT) {
    NSString *name = [NSString stringWithFormat:@"icon-%ld", (long)index];
    NSURL *url = [[NSBundle bundleForClass:self.class] URLForResource:name withExtension:@"png"];
    NSImage *image = url ? [[NSImage alloc] initWithContentsOfURL:url] : nil;
    if (image.isValid) {
      NSSize size = tile.size;
      view = [[NSImageView alloc] initWithFrame:NSMakeRect(0, 0, size.width, size.height)];
      view.imageScaling = NSImageScaleProportionallyUpOrDown;
      view.image = image;
    }
  }
  // With no selection the Dock supplies the application's normal .icns.
  tile.contentView = view;
  [tile display];
}

- (void)iconChanged:(NSNotification *)note {
  [NSObject cancelPreviousPerformRequestsWithTarget:self selector:@selector(refresh) object:nil];
  [self performSelector:@selector(refresh) withObject:nil afterDelay:0.25];
}

- (void)setDockTile:(NSDockTile *)tile {
  NSDistributedNotificationCenter *center = NSDistributedNotificationCenter.defaultCenter;
  [center removeObserver:self];
  [NSObject cancelPreviousPerformRequestsWithTarget:self];
  self.tile = tile;
  if (!tile) return;
  [center addObserver:self selector:@selector(iconChanged:) name:Changed object:nil
      suspensionBehavior:NSNotificationSuspensionBehaviorCoalesce];
  [self refresh];
}
@end
