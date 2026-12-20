#import <AppKit/AppKit.h>
#include <node_api.h>
#include <math.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#include <stdlib.h>
#include <string.h>

static NSData *renderedPNG(NSImage *image, NSSize points) {
    if (points.width <= 0 || points.height <= 0 || points.width > 192 || points.height > 192) return nil;
    NSInteger width = (NSInteger)ceil(2 * points.width);
    NSInteger height = (NSInteger)ceil(2 * points.height);
    NSBitmapImageRep *map = [[NSBitmapImageRep alloc] initWithBitmapDataPlanes:NULL
        pixelsWide:width pixelsHigh:height bitsPerSample:8 samplesPerPixel:4 hasAlpha:YES isPlanar:NO
        colorSpaceName:NSDeviceRGBColorSpace bytesPerRow:0 bitsPerPixel:0];
    if (!map) return nil;
    map.size = points;
    NSGraphicsContext *context = [NSGraphicsContext graphicsContextWithBitmapImageRep:map];
    if (!context) return nil;
    [NSGraphicsContext saveGraphicsState];
    NSGraphicsContext.currentContext = context;
    NSRect frame = NSMakeRect(0, 0, points.width, points.height);
    [[NSColor clearColor] setFill];
    NSRectFillUsingOperation(frame, NSCompositingOperationCopy);
    [image drawInRect:frame fromRect:NSZeroRect operation:NSCompositingOperationSourceOver fraction:1];
    [NSGraphicsContext restoreGraphicsState];
    return [map representationUsingType:NSBitmapImageFileTypePNG properties:@{}];
}

// Render a monochrome AppKit symbol on this Mac. Alpha masks live in the
// running browser only. The package contains no copies of platform fonts.
static napi_value symbolImage(napi_env env, napi_callback_info info) {
  napi_value args[3], result;
  napi_get_undefined(env, &result);
  size_t count = 3, length = 0;
  char symbol[128];
  double size = 0;
  int32_t weight = 0;
  if (!NSThread.isMainThread ||
      napi_get_cb_info(env, info, &count, args, NULL, NULL) != napi_ok || count != 3 ||
      napi_get_value_string_utf8(env, args[0], NULL, 0, &length) != napi_ok ||
      !length || length >= sizeof(symbol) ||
      napi_get_value_string_utf8(env, args[0], symbol, sizeof(symbol), NULL) != napi_ok ||
      napi_get_value_double(env, args[1], &size) != napi_ok || !(size > 0 && size <= 64) ||
      napi_get_value_int32(env, args[2], &weight) != napi_ok) return result;
  @autoreleasepool {
    NSString *name = [[NSString alloc] initWithBytes:symbol length:length encoding:NSUTF8StringEncoding];
    if (!name.length) return result;
    NSImage *source = [NSImage imageWithSystemSymbolName:name accessibilityDescription:nil];
    if (!source) return result;
    NSFontWeight value = weight == 2 ? NSFontWeightSemibold :
                         weight == 1 ? NSFontWeightMedium : NSFontWeightRegular;
    NSImageSymbolConfiguration *config =
        [NSImageSymbolConfiguration configurationWithPointSize:size weight:value];
    NSImage *image = [source imageWithSymbolConfiguration:config];
    NSSize points = image.size;
    NSData *png = renderedPNG(image, points);
    if (png.length) napi_create_buffer_copy(env, png.length, png.bytes, NULL, &result);
  }
  return result;
}

// Resolve the Finder icon by type. Never read the file, open an application
// bundle or pass the user's path to a thumbnail provider for a small icon.
// NSWorkspace can need a round trip to Launch Services on a fresh login.
struct typeIconJob {
  napi_async_work work;
  napi_deferred promise;
  char extension[128];
  bool directory;
  CFDataRef png;
};

static void renderIcon(napi_env env, void *data) {
  struct typeIconJob *job = data;
  @autoreleasepool {
    NSString *ext = [NSString stringWithUTF8String:job->extension];
    UTType *type = job->directory ? UTTypeFolder :
      (ext.length ? [UTType typeWithFilenameExtension:ext] : nil);
    NSImage *image = [NSWorkspace.sharedWorkspace iconForContentType:(type ?: UTTypeData)];
    if (!image) return;
    NSData *bytes = renderedPNG(image, NSMakeSize(32, 32));
    if (bytes.length) job->png = (CFDataRef)CFBridgingRetain(bytes);
  }
}

static void finishIcon(napi_env env, napi_status status, void *data) {
  struct typeIconJob *job = data;
  napi_value result;
  napi_get_undefined(env, &result);
  if (job->png) {
    if (status == napi_ok)
      napi_create_buffer_copy(env, CFDataGetLength(job->png), CFDataGetBytePtr(job->png), NULL, &result);
    CFRelease(job->png);
  }
  napi_resolve_deferred(env, job->promise, result);
  if (job->work) napi_delete_async_work(env, job->work);
  free(job);
}

static napi_value typeIcon(napi_env env, napi_callback_info info) {
  napi_value args[2], fallback, promise, label;
  napi_get_undefined(env, &fallback);
  size_t count = 2, length = 0;
  struct typeIconJob *job = calloc(1, sizeof(struct typeIconJob));
  if (!job) return fallback;
  if (napi_get_cb_info(env, info, &count, args, NULL, NULL) != napi_ok || count != 2 ||
      napi_get_value_string_utf8(env, args[0], NULL, 0, &length) != napi_ok ||
      length >= sizeof(job->extension) ||
      napi_get_value_string_utf8(env, args[0], job->extension, sizeof(job->extension), NULL) != napi_ok ||
      memchr(job->extension, 0, length) ||
      napi_get_value_bool(env, args[1], &job->directory) != napi_ok ||
      napi_create_promise(env, &job->promise, &promise) != napi_ok) {
    free(job);
    return fallback;
  }
  if (napi_create_string_utf8(env, "ArcTypeIcon", NAPI_AUTO_LENGTH, &label) != napi_ok ||
      napi_create_async_work(env, NULL, label, renderIcon, finishIcon, job, &job->work) != napi_ok ||
      napi_queue_async_work(env, job->work) != napi_ok)
    finishIcon(env, napi_generic_failure, job);
  return promise;
}

bool registerSymbols(napi_env env, napi_value exports) {
  napi_property_descriptor props[] = {
      {"symbolImage", NULL, symbolImage, NULL, NULL, NULL, napi_default, NULL},
      {"typeIcon", NULL, typeIcon, NULL, NULL, NULL, napi_default, NULL}
  };
  return napi_define_properties(env, exports, sizeof(props) / sizeof(props[0]), props) == napi_ok;
}
