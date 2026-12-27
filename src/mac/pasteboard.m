#import <AppKit/AppKit.h>
#include <node_api.h>

// The browser needs to know whether to offer Paste and Go, never what
// the clipboard contains. Respect ephemeral and concealed pasteboards.
static BOOL eligible(NSPasteboard *board) {
  NSArray *types = board.types;
  return [types containsObject:NSPasteboardTypeString] &&
    ![types containsObject:NSPasteboardTypeFileURL] &&
    ![types containsObject:@"org.nspasteboard.ConcealedType"] &&
    ![types containsObject:@"org.nspasteboard.TransientType"];
}

static void finishHint(napi_env env, napi_value unused, void *context, void *data) {
  NSNumber *change = data ? CFBridgingRelease(data) : nil;
  if (!env) return;
  napi_value result;
  napi_get_null(env, &result);
  if (change) napi_create_int64(env, change.longLongValue, &result);
  napi_resolve_deferred(env, (napi_deferred)context, result);
}

static napi_value pasteURLHint(napi_env env, napi_callback_info info) {
  napi_value none;
  napi_get_null(env, &none);
  if (!NSThread.isMainThread) return none;
  NSPasteboard *board = NSPasteboard.generalPasteboard;
  NSInteger change = board.changeCount;
  if (!eligible(board)) return none;
  // A declared URL needs no detection and works on older Macs too.
  if ([board.types containsObject:NSPasteboardTypeURL]) {
    napi_value number;
    napi_create_int64(env, change, &number);
    return number;
  }
#if __MAC_OS_X_VERSION_MAX_ALLOWED >= 150400
  if (@available(macOS 15.4, *)) {
    napi_deferred completion;
    napi_threadsafe_function reply;
    napi_value label, promise;
    if (napi_create_string_utf8(env, "ArcPasteURLHint", NAPI_AUTO_LENGTH, &label) != napi_ok ||
        napi_create_promise(env, &completion, &promise) != napi_ok ||
        napi_create_threadsafe_function(env, NULL, NULL, label, 1, 1, NULL, NULL,
                                        (void *)completion, finishHint, &reply) != napi_ok) return none;
    napi_unref_threadsafe_function(env, reply);
    NSString *url = NSPasteboardDetectionPatternProbableWebURL;
    [board detectPatternsForPatterns:[NSSet setWithObject:url]
                   completionHandler:^(NSSet<NSString *> *found, NSError *error) {
      void *payload = !error && [found containsObject:url] ? (void *)CFBridgingRetain(@(change)) : NULL;
      if (napi_call_threadsafe_function(reply, payload, napi_tsfn_nonblocking) != napi_ok && payload)
        CFRelease(payload);
      napi_release_threadsafe_function(reply, napi_tsfn_release);
    }];
    return promise;
  }
#endif
  return none;
}

static napi_value pasteURLCurrent(napi_env env, napi_callback_info info) {
  size_t count = 1;
  napi_value argument, result;
  int64_t change;
  BOOL same = NO;
  if (NSThread.isMainThread &&
      napi_get_cb_info(env, info, &count, &argument, NULL, NULL) == napi_ok && count == 1 &&
      napi_get_value_int64(env, argument, &change) == napi_ok) {
    NSPasteboard *board = NSPasteboard.generalPasteboard;
    same = eligible(board) && board.changeCount == change;
  }
  napi_get_boolean(env, same, &result);
  return result;
}

bool registerPasteboard(napi_env env, napi_value exports) {
  napi_value hint, current;
  return napi_create_function(env, "pasteURLHint", NAPI_AUTO_LENGTH, pasteURLHint, NULL, &hint) == napi_ok &&
    napi_set_named_property(env, exports, "pasteURLHint", hint) == napi_ok &&
    napi_create_function(env, "pasteURLCurrent", NAPI_AUTO_LENGTH, pasteURLCurrent, NULL, &current) == napi_ok &&
    napi_set_named_property(env, exports, "pasteURLCurrent", current) == napi_ok;
}
