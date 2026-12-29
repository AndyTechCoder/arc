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
      NSTimer *time = [NSTimer timerWithTimeInterval:0.35 repeats:NO block:^(NSTimer *timer) {
        NSMutableArray *titles = [NSMutableArray array];
        for (NSMenuItem *item in menu.itemArray) {
          if (!item.isSeparatorItem) [titles addObject:item.title ?: @""];
        }
        NSMutableArray *windows = [NSMutableArray array];
        for(NSWindow *w in NSApp.windows) {
          if(!w.isVisible || !w.contentView) continue;
          for(NSView *v in w.contentView.subviews) {
            if (![NSStringFromClass(v.class) isEqualToString:@"ArcPaletteMaterial"]) continue;
            NSImage *mask = [(NSVisualEffectView *)v maskImage];
            if(!mask)continue;
            NSBitmapImageRep *pixels = [[NSBitmapImageRep alloc] initWithData:mask.TIFFRepresentation];
            CGFloat s=pixels.pixelsWide/250.;
            NSMutableArray *alpha=[NSMutableArray array];
            for(NSValue *entry in @[[NSValue valueWithPoint:NSMakePoint(10,340)], [NSValue valueWithPoint:NSMakePoint(18,340)], [NSValue valueWithPoint:NSMakePoint(25,150)], [NSValue valueWithPoint:NSMakePoint(225,430)]]){
              NSPoint p=entry.pointValue;
              [alpha addObject:@([pixels colorAtX:round(p.x*s) y:round(p.y*s)].alphaComponent)];
            }
            [windows addObject:@[@(w.isKeyWindow), @(w.contentView.bounds.size.width), @(v.alphaValue), @([v hitTest:NSMakePoint(190,340)]==nil),alpha]];
          }
        }
        NSData *bytes = [NSJSONSerialization dataWithJSONObject:@[titles,windows] options:0 error:nil];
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
NAPI_MODULE_INIT() {
  napi_value fn;
  napi_create_function(env,"watch",NAPI_AUTO_LENGTH,monitor,NULL,&fn);
  napi_set_named_property(env,exports,"watch",fn);
  return exports;
}
