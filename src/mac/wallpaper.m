// Read only the picture selected for our own window's display. Never take a
// screenshot, inspect other windows or accept a path from the renderer.
#import <AppKit/AppKit.h>
#import <ImageIO/ImageIO.h>
#include <node_api.h>
#include <stdlib.h>

struct picture {
  napi_async_work task;
  napi_deferred promise;
  CFURLRef url;
  CFMutableDataRef jpeg;
};

static void renderPicture(napi_env env, void *data) {
  struct picture *job = data;
  @autoreleasepool {
    NSURL *url = (__bridge NSURL *)job->url;
    NSArray *keys = @[NSURLIsRegularFileKey, NSURLIsSymbolicLinkKey, NSURLFileSizeKey,
                      NSURLIsUbiquitousItemKey, NSURLVolumeIsLocalKey];
    NSDictionary *info = [url resourceValuesForKeys:keys error:NULL];
    if (![info[NSURLIsRegularFileKey] boolValue] || [info[NSURLIsSymbolicLinkKey] boolValue] ||
        ![info[NSURLVolumeIsLocalKey] boolValue] || [info[NSURLIsUbiquitousItemKey] boolValue] ||
        [info[NSURLFileSizeKey] unsignedLongLongValue] > 80000000) return;
    CGImageSourceRef source = CGImageSourceCreateWithURL(job->url, NULL);
    if (!source) return;
    NSDictionary *opts = @{
      (__bridge NSString *)kCGImageSourceCreateThumbnailFromImageAlways: @YES,
      (__bridge NSString *)kCGImageSourceCreateThumbnailWithTransform: @YES,
      (__bridge NSString *)kCGImageSourceThumbnailMaxPixelSize: @5088,
    };
    CGImageRef image = CGImageSourceCreateThumbnailAtIndex(source, 0, (__bridge CFDictionaryRef)opts);
    CFRelease(source);
    if (!image) return;
    // Re-encoding pixels omits the URL, original filename, EXIF and location.
    CFMutableDataRef bytes = CFDataCreateMutable(NULL, 0);
    CGImageDestinationRef dest = bytes ?
        CGImageDestinationCreateWithData(bytes, CFSTR("public.jpeg"), 1, NULL) : NULL;
    if (dest) {
      NSDictionary *quality = @{ (__bridge NSString *)kCGImageDestinationLossyCompressionQuality: @0.94 };
      CGImageDestinationAddImage(dest, image, (__bridge CFDictionaryRef)quality);
      if (CGImageDestinationFinalize(dest) && CFDataGetLength(bytes) <= 24000000) job->jpeg = bytes;
      CFRelease(dest);
    }
    if (bytes && !job->jpeg) CFRelease(bytes);
    CGImageRelease(image);
  }
}

static void completePicture(napi_env env, napi_status status, void *data) {
  struct picture *job = data;
  napi_value result;
  napi_get_undefined(env, &result);
  if (job->jpeg) {
    if (status == napi_ok)
      napi_create_buffer_copy(env, CFDataGetLength(job->jpeg), CFDataGetBytePtr(job->jpeg), NULL, &result);
    CFRelease(job->jpeg);
  }
  napi_resolve_deferred(env, job->promise, result);
  napi_delete_async_work(env, job->task);
  CFRelease(job->url);
  free(job);
}

static napi_value desktopPicture(napi_env env, napi_callback_info info) {
  napi_value result, label;
  napi_get_undefined(env, &result);
  if (!NSThread.isMainThread || !NSApp.isActive || !NSApp.keyWindow.screen) return result;
  NSURL *url = [NSWorkspace.sharedWorkspace desktopImageURLForScreen:NSApp.keyWindow.screen];
  if (!url.isFileURL || url.host.length > 0) return result;
  struct picture *job = calloc(1, sizeof(struct picture));
  if (!job) return result;
  job->url = (CFURLRef)CFBridgingRetain(url);
  napi_value promise;
  if (napi_create_promise(env, &job->promise, &promise) == napi_ok &&
      napi_create_string_utf8(env, "ArcDesktopPicture", NAPI_AUTO_LENGTH, &label) == napi_ok &&
      napi_create_async_work(env, NULL, label, renderPicture, completePicture, job, &job->task) == napi_ok &&
      napi_queue_async_work(env, job->task) == napi_ok) return promise;
  if (job->task) napi_delete_async_work(env, job->task);
  if (job->promise) napi_resolve_deferred(env, job->promise, result);
  CFRelease(job->url);
  free(job);
  return result;
}

bool registerDesktopPicture(napi_env env, napi_value exports) {
  napi_value handler;
  return napi_create_function(env, "desktopPicture", NAPI_AUTO_LENGTH, desktopPicture, NULL, &handler) == napi_ok &&
      napi_set_named_property(env, exports, "desktopPicture", handler) == napi_ok;
}
