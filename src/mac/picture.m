#import <AppKit/AppKit.h>
#import <QuartzCore/QuartzCore.h>
#include <node_api.h>
#include <string.h>
#include <math.h>

// Chromium owns the video widget. This module deals exclusively with
// AppKit windows belonging to this process, without reading their pixels.
// Chromium updates the native window's opacity throughout a 500 ms
// animation. Arc presents the first video frame at full strength. Observe
// only the newly identified video widget, and leave an alpha of zero alone:
// the compositor can still be waiting for its first frame, or closing.
@interface ArcVideoEntry : NSObject
@property(nonatomic, weak) NSWindow *window;
@end
static char videoAlphaContext;
@implementation ArcVideoEntry
- (void)observeValueForKeyPath:(NSString *)path ofObject:(id)object
                        change:(NSDictionary *)change context:(void *)context {
  if (context != &videoAlphaContext) {
    [super observeValueForKeyPath:path ofObject:object change:change context:context];
    return;
  }
  NSWindow *window = self.window;
  if (window == object && window.isVisible && window.alphaValue > 0 && window.alphaValue < 1)
    window.alphaValue = 1;
}
@end

// The fade can start late on a busy display, even after the controls
// are on screen. Tie the observer to the active video entry, not a
// wall-clock timeout. Keep only a weak reference to its native window.
static ArcVideoEntry *presentation;
static void endPresentation(void) {
  ArcVideoEntry *entry = presentation;
  presentation = nil;
  if (entry)
    [entry.window removeObserver:entry forKeyPath:@"alphaValue" context:&videoAlphaContext];
}

static void presentVideo(NSWindow *window) {
  endPresentation();
  presentation = [ArcVideoEntry new];
  presentation.window = window;
  [window addObserver:presentation forKeyPath:@"alphaValue"
             options:NSKeyValueObservingOptionInitial context:&videoAlphaContext];
}

static __weak NSWindow *video;
static __weak NSWindow *controls;
static id closeObserver, resignObserver, activateObserver;
static __weak NSWindow *documentPanel;
static uint32_t panelOwner;
static CGFloat panelHeader;

// The native video widget owns the video and the site indicator. Keep
// both in the original window. Move only our sandboxed controls and their
// transparent compositor into the same hit-testing hierarchy. Retain the
// unmodified two-window path if Electron changes either view hierarchy.
@interface ArcVideoHost : NSView
@property(nonatomic, strong) NSView *movie;
@property(nonatomic, strong) NSView *surface;
@property(nonatomic, strong) NSView *input;
@property(nonatomic, copy) NSString *previousRole;
@property(nonatomic) NSAutoresizingMaskOptions movieMask;
@property(nonatomic) NSAutoresizingMaskOptions surfaceMask;
@property(nonatomic) NSAutoresizingMaskOptions inputMask;
@end
@implementation ArcVideoHost
@end
static ArcVideoHost *host;

static BOOL viewKind(NSView *view, NSString *kind, NSRect bounds) {
  return view && !view.isHidden && NSEqualRects(view.frame,bounds) &&
      [NSStringFromClass(view.class) isEqualToString:kind];
}

static void joinVideo(void) {
  NSWindow *window = video, *panel = controls;
  NSView *movie = window.contentView, *source = panel.contentView;
  if (host || !window.isVisible || !panel.isVisible || panel.parentWindow != window ||
      ![NSStringFromClass(panel.class) isEqualToString:@"ElectronNSPanel"] ||
      !(panel.styleMask & NSWindowStyleMaskNonactivatingPanel) || !movie.superview || !source.superview ||
      !NSEqualRects(window.frame, panel.frame) || !NSEqualRects(movie.bounds,source.bounds) ||
      movie.subviews.count != 1 || source.subviews.count != 2 ||
      !viewKind(movie,@"BridgedContentView",movie.bounds) ||
      !viewKind(source,@"BridgedContentView",source.bounds) ||
      !viewKind(movie.subviews.firstObject,@"ViewsCompositorSuperview",movie.bounds)) return;
  NSView *surface = source.subviews[0], *input = source.subviews[1];
  if (!viewKind(surface,@"ViewsCompositorSuperview",source.bounds) ||
      !viewKind(input,@"WebContentsViewCocoa",source.bounds) || input.subviews.count != 1 ||
      !viewKind(input.subviews.firstObject,@"RenderWidgetHostViewCocoa",input.bounds)) return;
  ArcVideoHost *mount = [[ArcVideoHost alloc] initWithFrame:movie.frame];
  mount.movie = movie;
  mount.surface = surface;
  mount.input = input;
  mount.movieMask = movie.autoresizingMask;
  mount.surfaceMask = surface.autoresizingMask;
  mount.inputMask = input.autoresizingMask;
  mount.autoresizingMask = NSViewWidthSizable|NSViewHeightSizable;
  mount.wantsLayer = YES;
  mount.layer.cornerCurve = kCACornerCurveContinuous;
  mount.layer.cornerRadius = 6;
  mount.layer.masksToBounds = YES;
  BOOL hadFocus = panel.isKeyWindow;
  [window removeChildWindow:panel];
  [panel orderOut:nil];
  host = mount;
  window.contentView = mount;
  for (NSView *view in @[movie, surface, input]) {
    [mount addSubview:view];
    view.frame = mount.bounds;
    view.autoresizingMask = mount.autoresizingMask;
    view.hidden = NO;
  }
  if ([window respondsToSelector:@selector(setAccessibilitySubrole:)]) {
    mount.previousRole = [(id<NSAccessibility>)window accessibilitySubrole];
    [(id)window setAccessibilitySubrole:@"AXSystemDialog"];
  }
  if (hadFocus && NSApp.isActive) [window makeKeyAndOrderFront:nil];
}

static void unjoinVideo(NSWindow *window, NSWindow *panel) {
  ArcVideoHost *mount = host;
  host = nil;
  if (!mount) return;
  // Restore both hierarchies before either window releases its views.
  NSView *source = panel.contentView;
  if (source) {
    for (NSView *view in @[mount.surface, mount.input]) {
      if (view.superview != mount) continue;
      [source addSubview:view];
      view.autoresizingMask = view == mount.input ? mount.inputMask : mount.surfaceMask;
      view.frame = source.bounds;
    }
  }
  if (window.contentView == mount) {
    NSView *movie = mount.movie;
    window.contentView = movie;
    movie.autoresizingMask = mount.movieMask;
    movie.frame = mount.bounds;
    if (mount.previousRole) [(id)window setAccessibilitySubrole:mount.previousRole];
  }
}

// Outside the app, put only the two control views in a real nonactivating
// panel. A normal NSWindow reporting the style bit in its getter still
// lets the window server activate the browser on the first click.
@interface ArcVideoInputPanel : NSPanel
@end
@implementation ArcVideoInputPanel
- (BOOL)canBecomeMainWindow { return NO; }
- (BOOL)canBecomeKeyWindow { return YES; }
@end
static ArcVideoInputPanel *external;

static void placeControls(ArcVideoHost *mount, NSView *destination) {
  for (NSView *view in @[mount.surface, mount.input]) {
    [destination addSubview:view];
    view.frame = destination.bounds;
    view.autoresizingMask = NSViewWidthSizable|NSViewHeightSizable;
  }
}

static void reclaimControls(void) {
  NSPanel *panel = external;
  if (!panel) return;
  external = nil;
  if (host) placeControls(host,host);
  if (panel.parentWindow) [panel.parentWindow removeChildWindow:panel];
  [panel orderOut:nil];
  [panel close];
}

static void yieldControls(void) {
  NSWindow *window = video;
  if (external || !host || !window.isVisible || window.contentView != host) return;
  ArcVideoInputPanel *panel = [[ArcVideoInputPanel alloc]
      initWithContentRect:window.frame
      styleMask:NSWindowStyleMaskBorderless|NSWindowStyleMaskNonactivatingPanel
      backing:NSBackingStoreBuffered defer:NO];
  if (!panel) return;
  panel.releasedWhenClosed = NO;
  panel.hidesOnDeactivate = NO;
  panel.excludedFromWindowsMenu = YES;
  panel.becomesKeyOnlyIfNeeded = NO;
  panel.acceptsMouseMovedEvents = YES;
  panel.animationBehavior = NSWindowAnimationBehaviorNone;
  panel.collectionBehavior = window.collectionBehavior;
  panel.level = window.level;
  panel.opaque = NO;
  panel.backgroundColor = NSColor.clearColor;
  panel.movable = NO;
  panel.hasShadow = NO;
  panel.contentView.wantsLayer = YES;
  panel.contentView.layer.cornerRadius = 6;
  panel.contentView.layer.cornerCurve = kCACornerCurveContinuous;
  panel.contentView.layer.masksToBounds = YES;
  external = panel;
  placeControls(host,panel.contentView);
  [window addChildWindow:panel ordered:NSWindowAbove];
  [panel orderFront:nil];
}

static void watchActivation(void) {
  if (activateObserver || resignObserver) return;
  NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
  resignObserver = [center addObserverForName:NSApplicationWillResignActiveNotification
      object:NSApp queue:nil usingBlock:^(NSNotification *notification) {
        yieldControls();
      }];
  activateObserver = [center addObserverForName:NSApplicationDidBecomeActiveNotification
      object:NSApp queue:nil usingBlock:^(NSNotification *notification) {
        reclaimControls();
      }];
}

static BOOL attachedControls(void) {
  if (!video.isVisible || !controls) return NO;
  if (host) {
    NSWindow *expected = external ?: video;
    return video.contentView == host && expected.isVisible && host.input.window == expected &&
           host.surface.window == expected;
  }
  return controls.isVisible && controls.parentWindow == video;
}

uint32_t arcVideoTarget(NSWindow *window) {
  // AppKit can assign the scroll and magnify portions of one gesture
  // to different members of this pair. Only accept the attached pair.
  if (!window || !attachedControls() ||
      (window != controls && window != video && window != external) || video.windowNumber <= 0) return 0;
  return (uint32_t)video.windowNumber;
}

static void detach(void) {
  if (activateObserver) [NSNotificationCenter.defaultCenter removeObserver:activateObserver];
  if (resignObserver) [NSNotificationCenter.defaultCenter removeObserver:resignObserver];
  activateObserver = nil;
  resignObserver = nil;
  if (closeObserver) [NSNotificationCenter.defaultCenter removeObserver:closeObserver];
  closeObserver = nil;
  reclaimControls();
  NSWindow *child = controls, *parent = video;
  video = nil;
  controls = nil;
  unjoinVideo(parent, child);
  if (child && child.parentWindow == parent) [parent removeChildWindow:child];
  [child orderOut:nil];
}
static void cleanup(void *context) {
  documentPanel = nil;
  panelOwner = 0;
  endPresentation();
  detach();
}

// Called only during a trusted enterpictureinpicture event. Never match
// an ordinary application window, menu, sheet or another application.
static NSWindow *candidate(int32_t wanted) {
  NSWindow *result = nil;
  for (NSWindow *window in NSApp.windows) {
    if (!window.isVisible || window.isMiniaturized || window.parentWindow ||
        window.windowNumber <= 0 || (wanted && window.windowNumber != wanted)) continue;
    if (![NSStringFromClass(window.class) containsString:@"NativeWidgetMac"] ||
        window.level != NSFloatingWindowLevel || window.frame.size.width < 80 ||
        window.frame.size.height < 50) continue;
    if (result) return nil;
    result = window;
  }
  return result;
}
static bool containsHandle(NSView *view, void *pointer) {
  if (!view || !pointer) return false;
  if ((__bridge void *)view == pointer) return true;
  for (NSView *child in view.subviews)
    if (containsHandle(child,pointer)) return true;
  return false;
}
static NSWindow *overlay(napi_env env, napi_value value) {
  void *bytes = NULL, *pointer = NULL;
  size_t length = 0;
  if (napi_get_buffer_info(env,value,&bytes,&length) != napi_ok || !bytes || length != sizeof(void *)) return nil;
  memcpy(&pointer, bytes, sizeof(pointer));
  // The handle comes from the dedicated controls BrowserWindow in main.
  for (NSWindow *window in NSApp.windows) {
    if (containsHandle(window.contentView,pointer)) return window;
  }
  return nil;
}

// Document PiP owns its own AppKit window, independent of the video
// widget. Never claim gestures in the page's scrollable call transcript.
uint32_t arcDocumentTarget(NSWindow *window, NSPoint point, bool magnify) {
  if (!window || window != documentPanel || !window.isVisible) return 0;
  const NSSize size = window.frame.size;
  if (point.x < 0 || point.x >= size.width || point.y < 0 || point.y >= size.height) return 0;
  return magnify || point.y >= size.height - panelHeader ? panelOwner : 0;
}

static napi_value watchDocument(napi_env env, napi_callback_info info) {
  size_t argc = 3;
  napi_value args[3], result;
  uint32_t owner = 0;
  double height;
  napi_get_boolean(env,false,&result);
  if (!NSThread.isMainThread || !NSApp ||
      napi_get_cb_info(env,info,&argc,args,NULL,NULL) != napi_ok || argc != 3 ||
      napi_get_value_uint32(env,args[1],&owner) != napi_ok || !owner ||
      napi_get_value_double(env,args[2],&height) != napi_ok ||
      !isfinite(height) || height < 16 || height > 80) return result;
  NSWindow *window = overlay(env,args[0]);
  if (!window || window == video || window == controls) return result;
  documentPanel = window;
  panelOwner = owner;
  panelHeader = height;
  window.collectionBehavior = NSWindowCollectionBehaviorCanJoinAllSpaces |
    NSWindowCollectionBehaviorFullScreenAuxiliary | NSWindowCollectionBehaviorIgnoresCycle;
  if (window.contentView.layer) {
    window.contentView.layer.cornerCurve = kCACornerCurveContinuous;
    window.contentView.layer.cornerRadius = 6;
    window.contentView.layer.masksToBounds = YES;
  }
  napi_get_boolean(env,true,&result);
  return result;
}

static napi_value holdingDocument(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value arg, result;
  uint32_t owner = 0;
  BOOL held = NSThread.isMainThread && documentPanel.isVisible &&
    napi_get_cb_info(env,info,&argc,&arg,NULL,NULL) == napi_ok && argc == 1 &&
    napi_get_value_uint32(env,arg,&owner) == napi_ok && owner == panelOwner &&
    (NSEvent.pressedMouseButtons & 1);
  napi_get_boolean(env,held,&result);
  return result;
}

static napi_value pictureWindow(napi_env env, napi_callback_info info) {
  size_t argc = 7;
  napi_value args[7], empty;
  int32_t op = 0, number = 0;
  napi_get_undefined(env,&empty);
  if (!NSThread.isMainThread || !NSApp ||
      napi_get_cb_info(env,info,&argc,args,NULL,NULL) != napi_ok || argc < 2 ||
      napi_get_value_int32(env,args[0],&op) != napi_ok ||
      napi_get_value_int32(env,args[1],&number) != napi_ok) return empty;
  if (op == 3) {
    if (!presentation.window || presentation.window.windowNumber == number) endPresentation();
    if (video.windowNumber == number) detach();
    return empty;
  }
  NSWindow *parent = number && video.windowNumber == number ? video : candidate(number);
  NSScreen *primary = NSScreen.screens.firstObject;
  if (!parent || !parent.isVisible || !primary) return empty;
  if (op == 0 && !number) presentVideo(parent);
  const CGFloat top = NSMaxY(primary.frame);
  if (op == 1) {
    if (argc != 3 || !number) return empty;
    NSWindow *child = overlay(env,args[2]);
    if (!child || child == parent || child.parentWindow || child.hasShadow) return empty;
    detach();
    video = parent;
    controls = child;
    NSWindowCollectionBehavior behavior = NSWindowCollectionBehaviorCanJoinAllSpaces |
        NSWindowCollectionBehaviorFullScreenAuxiliary | NSWindowCollectionBehaviorIgnoresCycle;
    parent.collectionBehavior = behavior;
    child.collectionBehavior = behavior;
    child.level = parent.level;
    child.movable = NO;
    child.opaque = NO;
    child.backgroundColor = NSColor.clearColor;
    parent.hasShadow = YES;
    if (parent.contentView.layer) {
      parent.contentView.layer.cornerCurve = kCACornerCurveContinuous;
      parent.contentView.layer.cornerRadius = 6;
      parent.contentView.layer.masksToBounds = YES;
    }
    [child setFrame:parent.frame display:NO];
    [parent addChildWindow:child ordered:NSWindowAbove];
    closeObserver = [NSNotificationCenter.defaultCenter addObserverForName:NSWindowWillCloseNotification
      object:nil queue:nil usingBlock:^(NSNotification *notification) {
        if (notification.object == presentation.window) endPresentation();
        if (notification.object == video || notification.object == controls) detach();
      }];
  } else if (op == 7) {
    if (argc != 2 || !number || parent != video || !controls) return empty;
    joinVideo();
    if (host) {
      watchActivation();
      if (!NSApp.isActive) yieldControls();
    }
  } else if (op == 5 || op == 6) {
    // Change the video and the transparent controls as a pair, only
    // while the originally attached Chromium window is still present.
    if (argc != 2 || !number || parent != video || !attachedControls()) return empty;
    NSWindowLevel level = op == 5 ? NSFloatingWindowLevel : NSNormalWindowLevel;
    parent.level = level;
    controls.level = level;
    external.level = level;
  } else if (op == 2 || op == 4) {
    if (argc != 6 || !number) return empty;
    // The video exists before the transparent controls finish loading.
    // Move only the exact Chromium widget found during this entry.
    if (op == 2 && (parent != video || !controls)) return empty;
    if (op == 4 && (parent == video || candidate(number) != parent)) return empty;
    double p[4];
    for (int i=0; i<4; i++) {
      if (napi_get_value_double(env,args[2+i],&p[i]) != napi_ok ||
          !isfinite(p[i]) || fabs(p[i]) > 131072) return empty;
    }
    if (p[2] < 20 || p[3] < 20 || p[2] > 16384 || p[3] > 16384) return empty;
    NSRect frame = NSMakeRect(p[0],top-p[1]-p[3],p[2],p[3]);
    if (!NSEqualRects(parent.frame,frame)) {
      if (parent.minSize.width > p[2] || parent.minSize.height > p[3])
        parent.minSize = NSMakeSize(MIN(p[2],224),MIN(p[3],126));
      // Keep the native video surface and its child controls in the same
      // transaction. A synchronous display of the new video frame here
      // would still have the old size for the rounded overlay.
      NSWindow *child = parent == video ? controls : nil;
      [CATransaction begin];
      [CATransaction setDisableActions:YES];
      [parent setFrame:frame display:NO];
      if (child && (host || child.parentWindow == parent) && !NSEqualRects(child.frame,parent.frame))
        [child setFrame:parent.frame display:NO];
      if (external && !NSEqualRects(external.frame,parent.frame))
        [external setFrame:parent.frame display:NO];
      [parent displayIfNeeded];
      [child displayIfNeeded];
      [CATransaction commit];
    }
  }
  if (parent == video && controls && !NSEqualRects(parent.frame,controls.frame))
    [controls setFrame:parent.frame display:YES];
  if (parent == video && external && !NSEqualRects(parent.frame,external.frame))
    [external setFrame:parent.frame display:YES];
  NSRect frame = parent.frame;
  double values[] = {parent.windowNumber,frame.origin.x,top-NSMaxY(frame),frame.size.width,frame.size.height};
  napi_value result;
  if (napi_create_array_with_length(env,5,&result)!=napi_ok) return empty;
  for(uint32_t i=0;i<5;i++){
    napi_value value;
    if (napi_create_double(env, values[i], &value)!=napi_ok ||
        napi_set_element(env,result,i,value)!=napi_ok) return empty;
  }
  return result;
}

bool registerVideoPicture(napi_env env, napi_value exports) {
  napi_value handler;
  return napi_create_function(env,"pictureWindow",NAPI_AUTO_LENGTH,pictureWindow,NULL,&handler) == napi_ok &&
         napi_set_named_property(env,exports,"pictureWindow",handler) == napi_ok &&
         napi_create_function(env,"watchDocument",NAPI_AUTO_LENGTH,watchDocument,NULL,&handler) == napi_ok &&
         napi_set_named_property(env,exports,"watchDocument",handler) == napi_ok &&
         napi_create_function(env,"holdingDocument",NAPI_AUTO_LENGTH,holdingDocument,NULL,&handler) == napi_ok &&
         napi_set_named_property(env,exports,"holdingDocument",handler) == napi_ok &&
         napi_add_env_cleanup_hook(env,cleanup,NULL) == napi_ok;
}
