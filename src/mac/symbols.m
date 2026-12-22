#import <AppKit/AppKit.h>
#include <node_api.h>
#include <math.h>

// Render a monochrome AppKit symbol on this Mac. Alpha masks live in the
// running browser only. The package contains no copies of platform fonts.
static napi_value symbolImage(napi_env env, napi_callback_info info) {
  napi_value args[4], result;
  napi_get_undefined(env, &result);
  size_t count = 4, length = 0;
  char symbol[128];
  double size = 0;
  int32_t weight = 0, scale = 2;
  if (!NSThread.isMainThread ||
      napi_get_cb_info(env, info, &count, args, NULL, NULL) != napi_ok || count < 3 ||
      napi_get_value_string_utf8(env, args[0], NULL, 0, &length) != napi_ok ||
      !length || length >= sizeof(symbol) ||
      napi_get_value_string_utf8(env, args[0], symbol, sizeof(symbol), NULL) != napi_ok ||
      napi_get_value_double(env, args[1], &size) != napi_ok || !(size > 0 && size <= 64) ||
      napi_get_value_int32(env, args[2], &weight) != napi_ok ||
      (count == 4 && napi_get_value_int32(env, args[3], &scale) != napi_ok) ||
      (scale != 2 && scale != 4)) return result;
  @autoreleasepool {
    NSString *name = [[NSString alloc] initWithBytes:symbol length:length encoding:NSUTF8StringEncoding];
    if (!name.length) return result;
    NSImage *source = [NSImage imageWithSystemSymbolName:name accessibilityDescription:nil];
    if (!source) return result;
    NSFontWeight value = weight == 3 ? NSFontWeightBold :
                         weight == 2 ? NSFontWeightSemibold :
                         weight == 1 ? NSFontWeightMedium : NSFontWeightRegular;
    NSImageSymbolConfiguration *config =
        [NSImageSymbolConfiguration configurationWithPointSize:size weight:value];
    NSImage *image = [source imageWithSymbolConfiguration:config];
    NSSize points = image.size;
    if (points.width <= 0 || points.height <= 0 || points.width > 192 || points.height > 192) return result;
    NSInteger width = (NSInteger)ceil(scale * points.width);
    NSInteger height = (NSInteger)ceil(scale * points.height);
    NSBitmapImageRep *map = [[NSBitmapImageRep alloc] initWithBitmapDataPlanes:NULL
        pixelsWide:width pixelsHigh:height bitsPerSample:8 samplesPerPixel:4 hasAlpha:YES isPlanar:NO
        colorSpaceName:NSDeviceRGBColorSpace bytesPerRow:0 bitsPerPixel:0];
    if (!map) return result;
    map.size = points;
    NSGraphicsContext *context = [NSGraphicsContext graphicsContextWithBitmapImageRep:map];
    if (!context) return result;
    [NSGraphicsContext saveGraphicsState];
    NSGraphicsContext.currentContext = context;
    NSRect frame = NSMakeRect(0, 0, points.width, points.height);
    [[NSColor clearColor] setFill];
    NSRectFillUsingOperation(frame, NSCompositingOperationCopy);
    [image drawInRect:frame fromRect:NSZeroRect operation:NSCompositingOperationSourceOver fraction:1];
    [NSGraphicsContext restoreGraphicsState];
    NSData *png = [map representationUsingType:NSBitmapImageFileTypePNG properties:@{}];
    if (png.length) napi_create_buffer_copy(env, png.length, png.bytes, NULL, &result);
  }
  return result;
}

// Only the internal Fonts page asks for this list. Read it on each visit so a
// family added or disabled in Font Book is visible without restarting.
static napi_value fontFamilies(napi_env env, napi_callback_info info) {
  napi_value result;
  if (napi_create_array(env, &result) != napi_ok) return NULL;
  if (!NSThread.isMainThread) return result;
  @autoreleasepool {
    uint32_t index = 0;
    for (NSString *family in NSFontManager.sharedFontManager.availableFontFamilies) {
      if (!family.length || [family hasPrefix:@"."]) continue;
      const char *name = family.UTF8String;
      if (!name) continue;
      napi_value entry;
      if (napi_create_string_utf8(env, name, NAPI_AUTO_LENGTH, &entry) != napi_ok ||
          napi_set_element(env, result, index++, entry) != napi_ok) return NULL;
    }
  }
  return result;
}

bool registerSymbols(napi_env env, napi_value exports) {
  napi_property_descriptor properties[] = {
      {"symbolImage", NULL, symbolImage, NULL, NULL, NULL, napi_default, NULL},
      {"fontFamilies", NULL, fontFamilies, NULL, NULL, NULL, napi_default, NULL},
  };
  return napi_define_properties(env, exports, 2, properties) == napi_ok;
}
