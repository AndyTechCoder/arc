#import <AppKit/AppKit.h>
#include <node_api.h>

static NSString *result;
static id tap;
static napi_value monitor(napi_env env, napi_callback_info info) {
  napi_value value, arg;
  size_t argc=1;
  bool start = false;
  napi_get_cb_info(env,info,&argc,&arg,NULL,NULL);
  if (argc) napi_get_value_bool(env,arg,&start);
  if (start) {
    if(tap) [NSNotificationCenter.defaultCenter removeObserver:tap];
    result = nil;
    tap = [NSNotificationCenter.defaultCenter addObserverForName:NSMenuDidBeginTrackingNotification object:nil queue:nil usingBlock:^(NSNotification *event) {
      NSMenu *menu = event.object;
      if (![menu isKindOfClass:NSMenu.class] || menu == NSApp.mainMenu || menu.supermenu) return;
      [NSNotificationCenter.defaultCenter removeObserver:tap];
      tap = nil;
      NSTimer *time = [NSTimer timerWithTimeInterval:0.18 repeats:NO block:^(NSTimer *timer) {
        NSMutableArray *titles = [NSMutableArray array];
        for (NSMenuItem *item in menu.itemArray) {
          if (item.isSeparatorItem) { [titles addObject:@"-"]; continue; }
          NSString *action = item.action ? NSStringFromSelector(item.action) : @"";
          [titles addObject:@[item.title?:@"", action, @(item.isEnabled), @(item.isHidden),@(item.submenu.numberOfItems)]];
          if ([item.title isEqualToString:@"Speech"]) {
            NSMenu *speech = item.submenu;
            id<NSMenuDelegate> delegate = speech.delegate;
            if ([delegate respondsToSelector:@selector(menuNeedsUpdate:)]) [delegate menuNeedsUpdate:speech];
            for(NSMenuItem *leaf in speech.itemArray) {
              [titles addObject:@[leaf.title?:@"", leaf.action ? NSStringFromSelector(leaf.action) : @"", @(leaf.isEnabled), ([NSApp targetForAction:leaf.action] ? @YES : @NO)]];
            }
          }
        }
        NSUInteger served=0, supported=0;
        NSMenu *services=NSApp.servicesMenu;
        NSResponder *responder = NSApp.keyWindow.firstResponder;
        id source = [responder validRequestorForSendType:NSPasteboardTypeString returnType:nil];
        id replace = [responder validRequestorForSendType:NSPasteboardTypeString returnType:NSPasteboardTypeString];
        id destination = [responder validRequestorForSendType:nil returnType:NSPasteboardTypeString];
        NSPasteboard *board = [NSPasteboard pasteboardWithUniqueName];
        BOOL canSend = NO;
        if (source && [source respondsToSelector:@selector(writeSelectionToPasteboard:types:)]) {
          canSend = [(id<NSServicesMenuRequestor>)source writeSelectionToPasteboard:board types:@[NSPasteboardTypeString]];
        }
        NSUInteger charCount = [[board stringForType:NSPasteboardTypeString] length];
        [board releaseGlobally];
        [services update];
        NSMutableArray *names = [NSMutableArray array];
        for (NSMenuItem *leaf in services.itemArray) {
          if (leaf.isSeparatorItem || !leaf.action) continue;
          served++;
          if (leaf.enabled && !leaf.isHidden) {
            supported++;
            [names addObject:@[leaf.title?:@"",@(leaf.hasSubmenu),@([services indexOfItem:leaf]),@(leaf.image!=nil)]];
          }
        }
        NSDictionary *snapshot = @{ @"commands":titles,
            @"respondsToText":@(source!=nil), @"receives":@(destination!=nil), @"both":@(replace!=nil),
            @"writes":@(canSend), @"chars":@(charCount), @"active":names,
            @"services":@(served), @"serviceActive":@(supported),
            @"system":[menu.title isEqualToString:@"Text"] ? @YES : @NO,
            @"view":NSStringFromClass(NSApp.keyWindow.firstResponder.class)?:@"none",
            @"allows":@(menu.allowsContextMenuPlugIns),
            @"speech": [NSApp targetForAction:@selector(startSpeaking:)] ? @YES : @NO,
            @"perform": [NSApp targetForAction:NSSelectorFromString(@"showWritingTools:")] ? @YES : @NO };
        NSData *bytes = [NSJSONSerialization dataWithJSONObject:snapshot options:0 error:NULL];
        result = [[NSString alloc] initWithData:bytes encoding:NSUTF8StringEncoding];
        [menu cancelTracking];
      }];
      [NSRunLoop.mainRunLoop addTimer:time forMode:NSEventTrackingRunLoopMode];
      [NSRunLoop.mainRunLoop addTimer:time forMode:NSDefaultRunLoopMode];
    }];
  }
  napi_create_string_utf8(env, result.UTF8String ?: "", NAPI_AUTO_LENGTH, &value);
  return value;
}
static napi_value systemMenu(napi_env env, napi_callback_info info) {
  NSWindow *window = NSApp.keyWindow;
  NSResponder *responder = window.firstResponder;
  NSView *view = [responder isKindOfClass:NSView.class] ? (NSView*)responder : nil;
  if (view) {
    NSMenu *menu = [[NSMenu alloc] initWithTitle:@"Text"];
    [menu addItemWithTitle:@"Copy" action:@selector(copy:) keyEquivalent:@""];
    NSPoint location = [view convertPoint:NSMakePoint(90,90) toView:nil];
    NSEvent *event = [NSEvent mouseEventWithType:NSEventTypeRightMouseDown location:location modifierFlags:0 timestamp:NSProcessInfo.processInfo.systemUptime windowNumber:window.windowNumber context:nil eventNumber:3131 clickCount:1 pressure:1.0];
    NSTimer *timeout=[NSTimer timerWithTimeInterval:1 repeats:NO block:^(NSTimer *timer) { [menu cancelTracking]; }];
    [NSRunLoop.mainRunLoop addTimer:timeout forMode:NSEventTrackingRunLoopMode];
    [NSMenu popUpContextMenu:menu withEvent:event forView:view];
    [timeout invalidate];
  }
  napi_value value;
  napi_get_boolean(env,view!=nil,&value);
  return value;
}
NAPI_MODULE_INIT() {
  napi_value fn;
  napi_create_function(env,"watch",NAPI_AUTO_LENGTH,monitor,NULL,&fn);
  napi_set_named_property(env,exports,"watch",fn);
  napi_create_function(env,"popup",NAPI_AUTO_LENGTH,systemMenu,NULL,&fn);
  napi_set_named_property(env,exports,"popup",fn);
  return exports;
}
