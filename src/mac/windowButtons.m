#import <AppKit/AppKit.h>
#include <node_api.h>
#include <string.h>
#include <math.h>

// The buttons themselves stay in AppKit's title bar. Draw the quiet state
// behind them, so option-click, long press, tiling, accessibility and hit
// rectangles remain those of the three standard window buttons.
// The quiet button has a 12 pt neutral center. Its colored edge fades
// into the sidebar over roughly one physical pixel on either side. Use
// point radii so moving between displays doesn't change the hit area.
typedef struct {
  CGFloat radius;
  CGFloat alpha;
  CGFloat tint;
  CGFloat inactiveAlpha;
} ArcButtonStop;

static void drawQuietButton(CGContextRef context, CGPoint center, int index,
                            BOOL lightInk, BOOL active, BOOL retina) {
  static const ArcButtonStop standard[] = {
    {5.25, 0.300, 0,    0.308},
    {5.70, 0.300, 0.16, 0.230},
    {6.05, 0.300, 0.39, 0.170},
    {6.50, 0.282, 0.61, 0.090},
    {7.05, 0.146, 0.66, 0.030},
    {7.70, 0,     0.66, 0},
  };
  static const ArcButtonStop highDensity[] = {
    {5.50, 0.30, 0,    0.30},
    {5.75, 0.30, 0.06, 0.29},
    {6.00, 0.30, 0.35, 0.19},
    {6.35, 0.29, 0.78, 0.04},
    {6.65, 0.29, 0.96, 0.04},
    {6.90, 0.28, 0.80, 0.03},
    {7.30, 0,    0.80, 0},
  };
  // A standard-density outline has a different blended hue from a
  // two-pixel rim, especially on the zoom button.
  static const CGFloat standardHues[3][3] = {
    {1, 0.32, 0.24}, {1, 0.80, 0.02}, {0.38, 0.80, 0.05}
  };
  static const CGFloat highDensityHues[3][3] = {
    {1, 0.26, 0.24}, {1, 0.81, 0}, {0.22, 0.81, 0.24}
  };
  const CGFloat *hue = retina ? highDensityHues[index] : standardHues[index];
  const ArcButtonStop *stops = retina ? highDensity : standard;
  size_t count = (retina ? sizeof(highDensity) : sizeof(standard)) / sizeof(ArcButtonStop);
  CGFloat outer = stops[count - 1].radius;
  CGFloat locations[count], colors[4 * count];
  for (size_t j = 0; j < count; ++j) {
    ArcButtonStop stop = stops[j];
    locations[j] = stop.radius / outer;
    CGFloat mix = active ? stop.tint : 0;
    for (int c = 0; c < 3; ++c) {
      colors[4 * j + c] = (lightInk ? 1 - mix : 0) + mix * hue[c];
    }
    colors[4 * j + 3] = (active ? stop.alpha : stop.inactiveAlpha) * (lightInk ? 1 : 1.0 / 3);
  }
  CGColorSpaceRef space = CGColorSpaceCreateWithName(kCGColorSpaceDisplayP3);
  CGGradientRef gradient = CGGradientCreateWithColorComponents(space, colors, locations, count);
  CGContextDrawRadialGradient(context, gradient, center, 0, center, outer,
                              kCGGradientDrawsBeforeStartLocation);
  CGGradientRelease(gradient);
  CGColorSpaceRelease(space);
}

@interface ArcRestingButtons : NSView
@property(nonatomic, weak) NSButton *closeButton;
@property(nonatomic, weak) NSButton *miniButton;
@property(nonatomic, weak) NSButton *zoomButton;
@property(nonatomic) BOOL lightInk;
@property(nonatomic) BOOL library;
@property(nonatomic) BOOL tracking;
@property(nonatomic) BOOL positioning;
- (void)alignButtons;
@end

@implementation ArcRestingButtons

// The title bar on Tahoe can end 32 pt below the top of the window.
// In the Library, the lower edge of a button extends past its parent's
// hit region. Ask the button itself to hit-test that part of its frame.
// Leave the gaps to the web view for window dragging and double-clicks.
- (NSView *)hitTest:(NSPoint)point {
  if (!self.library || self.window.attachedSheet || ![super hitTest:point]) return nil;
  NSButton *buttons[] = {self.closeButton, self.miniButton, self.zoomButton};
  for (int i = 0; i < 3; i++) {
    NSButton *button = buttons[i];
    if (button.window != self.window || !button.enabled || [button isHiddenOrHasHiddenAncestor]) continue;
    NSPoint location = [button.superview convertPoint:point fromView:self.superview];
    NSView *hit = [button hitTest:location];
    if (hit == button || [hit isDescendantOf:button]) return hit;
  }
  return nil;
}
- (BOOL)isAccessibilityElement { return NO; }

// On Tahoe the title bar can also move *after* setWindowButtonPosition,
// in the layout pass for a newly visible group. Match the centers in the
// coordinate system of the sidebar and keep the hit targets native. Leave
// the older OS spacing (and the system's ordering) intact.
- (void)alignButtons {
  NSWindow *window = self.window;
  NSView *host = self.superview;
  if (!window || !host || self.positioning ||
      (window.styleMask & NSWindowStyleMaskFullScreen)) return;
  NSButton *buttons[] = {self.closeButton, self.miniButton, self.zoomButton};
  NSRect boxes[3];
  for (int i = 0; i < 3; i++) {
    NSButton *button = buttons[i];
    if (button.window != window || !button.superview || button.hidden) return;
    boxes[i] = [host convertRect:button.bounds fromView:button];
  }
  CGFloat pitch = (NSMidX(boxes[2]) - NSMidX(boxes[0])) / 2;
  if (fabs(pitch) < 14 || fabs(pitch) > 30) return;
  BOOL mirrored = pitch < 0;
  BOOL tahoe = NSProcessInfo.processInfo.operatingSystemVersion.majorVersion >= 26;
  // Match browserLightPosition and the moving controls on the Library rail.
  CGFloat leading = self.library ? 23 : 20;
  CGFloat top = self.library ? 28 : 24;
  CGFloat origin = mirrored ? NSMaxX(host.bounds) - leading : NSMinX(host.bounds) + leading;
  CGFloat cy = host.isFlipped ? NSMinY(host.bounds) + top : NSMaxY(host.bounds) - top;
  if (tahoe) pitch = mirrored ? -23 : 23;

  self.positioning = YES;
  for (int i = 0; i < 3; i++) {
    NSPoint goal = NSMakePoint(origin + i * pitch, cy);
    if (fabs(goal.x - NSMidX(boxes[i])) < 0.25 && fabs(goal.y - NSMidY(boxes[i])) < 0.25) continue;
    NSButton *button = buttons[i];
    NSPoint center = [host convertPoint:goal toView:button.superview];
    NSSize size = button.frame.size;
    [button setFrameOrigin:NSMakePoint(center.x - size.width / 2, center.y - size.height / 2)];
    boxes[i] = [host convertRect:button.bounds fromView:button];
    self.needsDisplay = YES;
  }
  NSRect group = NSInsetRect(NSUnionRect(boxes[0], NSUnionRect(boxes[1], boxes[2])), -3, -3);
  if (!NSEqualRects(group, self.frame) && NSContainsRect(host.bounds, group)) self.frame = group;
  self.positioning = NO;
}

- (void)windowUpdated:(NSNotification *)note {
  [self alignButtons];
}

- (void)windowFocusChanged:(NSNotification *)note {
  self.needsDisplay = YES;
}

- (void)setTracking:(BOOL)tracking {
  _tracking = tracking;
  // A nonzero alpha keeps the native views available to hit testing.
  CGFloat alpha = tracking ? 1 : 0.02;
  self.closeButton.alphaValue = alpha;
  self.miniButton.alphaValue = alpha;
  self.zoomButton.alphaValue = alpha;
  [self alignButtons];
  self.needsDisplay = YES;
}

- (void)mouseEntered:(NSEvent *)event { self.tracking = YES; }
- (void)mouseExited:(NSEvent *)event { self.tracking = NO; }

- (void)viewWillMoveToWindow:(NSWindow *)window {
  if (!window) {
    [NSNotificationCenter.defaultCenter removeObserver:self];
    self.closeButton.alphaValue = 1;
    self.miniButton.alphaValue = 1;
    self.zoomButton.alphaValue = 1;
  }
  [super viewWillMoveToWindow:window];
}

- (void)drawRect:(NSRect)dirty {
  if (self.tracking) return;
  NSColor *ink = self.lightInk ? [NSColor colorWithWhite:1 alpha:0.30]
                              : [NSColor colorWithWhite:0 alpha:0.10];
  BOOL tahoe = NSProcessInfo.processInfo.operatingSystemVersion.majorVersion >= 26;
  BOOL retina = self.window.backingScaleFactor >= 2;
  for (int i = 0; i < 3; i++) {
    NSButton *button = i == 0 ? self.closeButton : i == 1 ? self.miniButton : self.zoomButton;
    if (!button || button.window != self.window || button.hidden) continue;
    NSRect rect = [self convertRect:button.bounds fromView:button];
    NSPoint center = NSMakePoint(NSMidX(rect), NSMidY(rect));
    if (tahoe) {
      drawQuietButton(NSGraphicsContext.currentContext.CGContext, center, i, self.lightInk,
                      self.window.isKeyWindow, retina);
    } else {
      [ink setFill];
      [[NSBezierPath bezierPathWithOvalInRect:NSMakeRect(center.x - 6, center.y - 6, 12, 12)] fill];
    }
  }
}

@end

static void install(NSWindow *window, BOOL visible, BOOL lightInk, BOOL library) {
  NSView *host = window.contentView;
  if (!host) return;
  for (NSView *child in host.subviews) {
    if ([child isKindOfClass:ArcRestingButtons.class]) {
      [child removeFromSuperview];
      break;
    }
  }
  if (!visible || (window.styleMask & NSWindowStyleMaskFullScreen)) return;
  NSButton *close = [window standardWindowButton:NSWindowCloseButton];
  NSButton *mini = [window standardWindowButton:NSWindowMiniaturizeButton];
  NSButton *zoom = [window standardWindowButton:NSWindowZoomButton];
  if (close.window != window || mini.window != window || zoom.window != window) return;

  NSRect area = [host convertRect:close.bounds fromView:close];
  area = NSUnionRect(area, [host convertRect:mini.bounds fromView:mini]);
  area = NSUnionRect(area, [host convertRect:zoom.bounds fromView:zoom]);
  if (NSWidth(area) < 40 || NSWidth(area) > 85 || NSHeight(area) > 26 ||
      !NSContainsRect(host.bounds, area)) return;
  ArcRestingButtons *group = [[ArcRestingButtons alloc] initWithFrame:NSInsetRect(area, -3, -3)];
  group.autoresizingMask = NSViewMaxXMargin | (host.isFlipped ? NSViewMaxYMargin : NSViewMinYMargin);
  group.closeButton = close;
  group.miniButton = mini;
  group.zoomButton = zoom;
  group.lightInk = lightInk;
  group.library = library;
  [host addSubview:group];
  [group alignButtons];
  [NSNotificationCenter.defaultCenter addObserver:group selector:@selector(windowUpdated:)
                                             name:NSWindowDidUpdateNotification object:window];
  for (NSNotificationName name in @[NSWindowDidBecomeKeyNotification, NSWindowDidResignKeyNotification,
                                    NSWindowDidChangeBackingPropertiesNotification]) {
    [NSNotificationCenter.defaultCenter addObserver:group selector:@selector(windowFocusChanged:)
                                               name:name object:window];
  }
  NSPoint point = [group convertPoint:window.mouseLocationOutsideOfEventStream fromView:nil];
  group.tracking = NSPointInRect(point, group.bounds);
  NSTrackingAreaOptions options = NSTrackingMouseEnteredAndExited | NSTrackingActiveAlways |
                                  NSTrackingInVisibleRect | (group.tracking ? NSTrackingAssumeInside : 0);
  [group addTrackingArea:[[NSTrackingArea alloc] initWithRect:NSZeroRect options:options
                                                      owner:group userInfo:nil]];
}

static napi_value windowButtons(napi_env env, napi_callback_info info) {
  size_t argc = 4, length = 0;
  napi_value args[4], result;
  void *bytes = NULL, *pointer = NULL;
  bool visible, light, library;
  if (NSThread.isMainThread && napi_get_cb_info(env, info, &argc, args, NULL, NULL) == napi_ok &&
      argc == 4 && napi_get_buffer_info(env, args[0], &bytes, &length) == napi_ok &&
      length == sizeof(void *) && bytes && napi_get_value_bool(env, args[1], &visible) == napi_ok &&
      napi_get_value_bool(env, args[2], &light) == napi_ok &&
      napi_get_value_bool(env, args[3], &library) == napi_ok) {
    memcpy(&pointer, bytes, sizeof(pointer));
    for (NSWindow *window in NSApp.windows) {
      if (pointer && (__bridge void *)window.contentView == pointer) {
        install(window, visible, light, library);
        break;
      }
    }
  }
  napi_get_undefined(env, &result);
  return result;
}

bool registerWindowButtons(napi_env env, napi_value exports) {
  napi_value handler;
  return napi_create_function(env, "windowButtons", NAPI_AUTO_LENGTH, windowButtons, NULL, &handler) == napi_ok &&
         napi_set_named_property(env, exports, "windowButtons", handler) == napi_ok;
}
