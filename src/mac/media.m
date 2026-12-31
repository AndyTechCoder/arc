#import <AppKit/AppKit.h>
#import <ImageIO/ImageIO.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#include <node_api.h>
#include <errno.h>
#include <stdlib.h>
#include <sys/stat.h>
#include <unistd.h>
#include <sys/xattr.h>
#include <limits.h>
#include <string.h>

static NSString *fileArgument(napi_env env, napi_callback_info info) {
  size_t argc = 1, length = 0;
  napi_value arg;
  char path[PATH_MAX + 1];
  if (napi_get_cb_info(env, info, &argc, &arg, NULL, NULL) != napi_ok || argc != 1 ||
      napi_get_value_string_utf8(env, arg, NULL, 0, &length) != napi_ok ||
      length == 0 || length > PATH_MAX ||
      napi_get_value_string_utf8(env, arg, path, sizeof(path), &length) != napi_ok ||
      path[0] != '/' || memchr(path, 0, length)) return nil;
  return [[NSString alloc] initWithBytes:path length:length encoding:NSUTF8StringEncoding];
}

// A file reference names an object on a volume, not a path Chromium
// can open. Ask Foundation for its current pathname without following
// Finder aliases or opening the document. Recheck the reference before
// returning. The ordinary grant path still rejects links and directories.
static napi_value fileReferencePath(napi_env env, napi_callback_info info) {
  napi_value result;
  @autoreleasepool {
    NSString *path = fileArgument(env, info);
    if ([path hasPrefix:@"/.file/id="]) {
      NSURL *reference = [NSURL URLWithString:[@"file://" stringByAppendingString:path]];
      NSURL *resolved = reference.isFileReferenceURL ? reference.filePathURL : nil;
      if (resolved.isFileURL && !resolved.isFileReferenceURL &&
          [resolved.fileReferenceURL.absoluteString isEqualToString:reference.absoluteString]) {
        const char *name = resolved.path.UTF8String;
        if (name && napi_create_string_utf8(env, name, NAPI_AUTO_LENGTH, &result) == napi_ok)
          return result;
      }
    }
  }
  if (napi_get_undefined(env, &result) != napi_ok) return NULL;
  return result;
}

// Finder names vary with the user's language. A renamed screenshot
// retains its system metadata and an unrelated PNG never qualifies by name.
static napi_value screenshot(napi_env env, napi_callback_info info) {
  napi_value result;
  BOOL matches = NO;
  @autoreleasepool {
    NSString *path = fileArgument(env, info);
    NSString *key = @"com.apple.metadata:kMDItemIsScreenCapture";
    if (path.fileSystemRepresentation) {
      uint8_t bytes[4096];
      ssize_t count = getxattr(path.fileSystemRepresentation, key.UTF8String, bytes, sizeof(bytes),
                               0, XATTR_NOFOLLOW);
      if (count > 0) {
        NSData *data = [NSData dataWithBytes:bytes length:(NSUInteger)count];
        id mark = [NSPropertyListSerialization propertyListWithData:data options:NSPropertyListImmutable
                                                             format:NULL error:NULL];
        matches = [mark isKindOfClass:NSNumber.class] && [mark boolValue];
      }
    }
  }
  if (napi_get_boolean(env, matches, &result) != napi_ok) return NULL;
  return result;
}

static napi_value screenshotFolder(napi_env env, napi_callback_info info) {
  napi_value result;
  @autoreleasepool {
    NSDictionary *prefs = [NSUserDefaults.standardUserDefaults persistentDomainForName:@"com.apple.screencapture"];
    id value = prefs[@"location"];
    NSString *path = [value isKindOfClass:NSString.class] ? [value stringByExpandingTildeInPath] : nil;
    if (path.isAbsolutePath && ![path isEqual:NSHomeDirectory()] && path.UTF8String) {
      if (napi_create_string_utf8(env, path.UTF8String, NAPI_AUTO_LENGTH, &result) != napi_ok) return NULL;
    } else if (napi_get_undefined(env, &result) != napi_ok) return NULL;
  }
  return result;
}

// Match the kind Finder assigns to this extension, including formats
// registered on this Mac. The browser never has to open the document.
static napi_value downloadKind(napi_env env, napi_callback_info info) {
  napi_value result;
  @autoreleasepool {
    NSString *ext = fileArgument(env, info).pathExtension;
    UTType *type = ext.length && ext.length <= 64 ? [UTType typeWithFilenameExtension:ext] : nil;
    const char *name = "";
    if ([type conformsToType:UTTypeImage]) name = "Image";
    else if ([type conformsToType:UTTypeDiskImage]) name = "Disk Image";
    else if ([type conformsToType:UTTypePDF]) name = "PDF";
    else if ([type conformsToType:UTTypeMovie]) name = "Movie";
    else if ([type conformsToType:UTTypeAudio]) name = "Audio";
    else if ([type conformsToType:UTTypeZIP]) name = "Zip Archive";
    else if ([type conformsToType:UTTypeArchive]) name = "Archive";
    if (napi_create_string_utf8(env, name, NAPI_AUTO_LENGTH, &result) != napi_ok) return NULL;
  }
  return result;
}

static napi_value copyFile(napi_env env, napi_callback_info info) {
  napi_value result;
  BOOL copied = NO;
  @autoreleasepool {
    NSString *path = fileArgument(env, info);
    if (path && NSThread.isMainThread) {
      NSPasteboard *board = NSPasteboard.generalPasteboard;
      [board clearContents];
      copied = [board writeObjects:@[[NSURL fileURLWithPath:path isDirectory:NO]]] &&
               [board.types containsObject:NSPasteboardTypeFileURL];
    }
  }
  if (napi_get_boolean(env, copied, &result) != napi_ok) return NULL;
  return result;
}

// Decode on a worker from the descriptor already checked by MediaIndex.
// Quick Look operates on a second lookup of a pathname, and some providers
// never respond in a newly opened desktop session.
struct mediaPreview {
  napi_async_work work;
  napi_deferred promise;
  int fd;
  int side;
  CFMutableDataRef png;
};

static void decodePreview(napi_env env, void *data) {
  struct mediaPreview *job = data;
  @autoreleasepool {
    struct stat info;
    if (fstat(job->fd, &info) || !S_ISREG(info.st_mode) || info.st_nlink != 1 ||
        info.st_size <= 0 || info.st_size > 64000000) return;
    size_t length = (size_t)info.st_size;
    NSMutableData *input = [NSMutableData dataWithLength:length];
    if (!input.mutableBytes) return;
    size_t offset = 0;
    // The full-size fallback still owns its position in this file.
    while (offset < length) {
      ssize_t n = pread(job->fd, (uint8_t *)input.mutableBytes + offset, length - offset, offset);
      if (n < 0 && errno == EINTR) continue;
      if (n <= 0) return;
      offset += n;
    }
    NSDictionary *noCache = @{(__bridge NSString *)kCGImageSourceShouldCache: @NO};
    CGImageSourceRef source = CGImageSourceCreateWithData((__bridge CFDataRef)input,
                                                          (__bridge CFDictionaryRef)noCache);
    if (!source) return;
    NSDictionary *props = CFBridgingRelease(CGImageSourceCopyPropertiesAtIndex(source, 0, NULL));
    double width = [props[(__bridge NSString *)kCGImagePropertyPixelWidth] doubleValue];
    double height = [props[(__bridge NSString *)kCGImagePropertyPixelHeight] doubleValue];
    CGImageRef image = NULL;
    if (width >= 1 && height >= 1 && width * height <= 100000000) {
      NSDictionary *options = @{
        (__bridge NSString *)kCGImageSourceCreateThumbnailFromImageAlways: @YES,
        (__bridge NSString *)kCGImageSourceCreateThumbnailWithTransform: @YES,
        (__bridge NSString *)kCGImageSourceThumbnailMaxPixelSize: @(job->side)
      };
      image = CGImageSourceCreateThumbnailAtIndex(source, 0, (__bridge CFDictionaryRef)options);
    }
    CFRelease(source);
    if (!image) return;
    CFMutableDataRef bytes = CFDataCreateMutable(NULL, 0);
    CGImageDestinationRef dst = bytes ?
        CGImageDestinationCreateWithData(bytes, CFSTR("public.png"), 1, NULL) : NULL;
    if (dst) {
      CGImageDestinationAddImage(dst, image, NULL);
      if (CGImageDestinationFinalize(dst) && CFDataGetLength(bytes) <= 32000000) job->png = bytes;
      CFRelease(dst);
    }
    if (bytes && !job->png) CFRelease(bytes);
    CGImageRelease(image);
  }
}

static void finishPreview(napi_env env, napi_status status, void *data) {
  struct mediaPreview *job = data;
  close(job->fd);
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

static napi_value imagePreview(napi_env env, napi_callback_info info) {
  napi_value args[2], fallback, promise, label;
  size_t argc = 2;
  int32_t fd = -1, side = 0;
  napi_get_undefined(env, &fallback);
  if (napi_get_cb_info(env, info, &argc, args, NULL, NULL) != napi_ok || argc != 2 ||
      napi_get_value_int32(env, args[0], &fd) != napi_ok || fd < 0 ||
      napi_get_value_int32(env, args[1], &side) != napi_ok || side < 1 || side > 2560)
    return fallback;
  struct mediaPreview *job = calloc(1, sizeof(struct mediaPreview));
  if (!job) return fallback;
  job->side = side;
  job->fd = dup(fd);
  if (job->fd < 0 || napi_create_promise(env, &job->promise, &promise) != napi_ok) {
    if (job->fd >= 0) close(job->fd);
    free(job);
    return fallback;
  }
  if (napi_create_string_utf8(env, "ArcMediaPreview", NAPI_AUTO_LENGTH, &label) != napi_ok ||
      napi_create_async_work(env, NULL, label, decodePreview, finishPreview, job, &job->work) != napi_ok ||
      napi_queue_async_work(env, job->work) != napi_ok)
    finishPreview(env, napi_generic_failure, job);
  return promise;
}

bool registerMedia(napi_env env, napi_value exports) {
  napi_property_descriptor props[] = {
    {"fileReferencePath", NULL, fileReferencePath, NULL, NULL, NULL, napi_default, NULL},
    {"isScreenshot", NULL, screenshot, NULL, NULL, NULL, napi_default, NULL},
    {"screenshotFolder", NULL, screenshotFolder, NULL, NULL, NULL, napi_default, NULL},
    {"imagePreview", NULL, imagePreview, NULL, NULL, NULL, napi_default, NULL},
    {"downloadKind", NULL, downloadKind, NULL, NULL, NULL, napi_default, NULL},
    {"copyFile", NULL, copyFile, NULL, NULL, NULL, napi_default, NULL}
  };
  return napi_define_properties(env, exports, sizeof(props)/sizeof(props[0]), props) == napi_ok;
}
