#import <AppKit/AppKit.h>
#include <node_api.h>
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

static napi_value copyFile(napi_env env, napi_callback_info info) {
  napi_value result;
  BOOL copied = NO;
  @autoreleasepool {
    NSString *path = fileArgument(env, info);
    if (path && NSThread.isMainThread) {
      NSPasteboard *board = NSPasteboard.generalPasteboard;
      [board clearContents];
      copied = [board writeObjects:@[[NSURL fileURLWithPath:path isDirectory:NO]]];
    }
  }
  if (napi_get_boolean(env, copied, &result) != napi_ok) return NULL;
  return result;
}

bool registerMedia(napi_env env, napi_value exports) {
  napi_property_descriptor props[] = {
    {"isScreenshot", NULL, screenshot, NULL, NULL, NULL, napi_default, NULL},
    {"screenshotFolder", NULL, screenshotFolder, NULL, NULL, NULL, napi_default, NULL},
    {"copyFile", NULL, copyFile, NULL, NULL, NULL, napi_default, NULL}
  };
  return napi_define_properties(env, exports, sizeof(props)/sizeof(props[0]), props) == napi_ok;
}
