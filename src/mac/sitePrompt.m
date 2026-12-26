#import <AppKit/AppKit.h>
#include <node_api.h>
#include <string.h>

// The document is waiting in prompt(). Never block the browser's main
// run loop or hand a web process a window handle or completion callback.
static NSMutableDictionary<NSString *, NSAlert *> *prompts;
static const size_t textLimit = 65536;

static NSString *readText(napi_env env, napi_value value, size_t limit) {
  size_t size, copied;
  if (napi_get_value_string_utf16(env, value, NULL, 0, &size) != napi_ok || size > limit) return nil;
  NSMutableData *bytes = [NSMutableData dataWithLength:(size + 1) * sizeof(char16_t)];
  if (napi_get_value_string_utf16(env, value, bytes.mutableBytes, size + 1, &copied) != napi_ok ||
      copied != size) return nil;
  return [NSString stringWithCharacters:bytes.bytes length:size];
}

static void finishPrompt(napi_env env, napi_value unused, void *context, void *data) {
  NSArray *choice = data ? CFBridgingRelease(data) : nil;
  if (!env) return;
  napi_value result, response, silence, fields;
  napi_get_null(env, &result);
  napi_get_null(env, &response);
  if (choice.count == 2) {
    if ([choice[0] isKindOfClass:NSString.class]) {
      NSString *text = choice[0];
      if (text.length <= textLimit) {
        NSMutableData *bytes = [NSMutableData dataWithLength:(text.length + 1) * sizeof(char16_t)];
        [text getCharacters:bytes.mutableBytes range:NSMakeRange(0, text.length)];
        napi_create_string_utf16(env, bytes.bytes, text.length, &response);
      }
    }
    if (napi_get_boolean(env, [choice[1] boolValue], &silence) == napi_ok &&
        napi_create_object(env, &fields) == napi_ok &&
        napi_set_named_property(env, fields, "value", response) == napi_ok &&
        napi_set_named_property(env, fields, "silence", silence) == napi_ok) result = fields;
  }
  napi_resolve_deferred(env, (napi_deferred)context, result);
}

// Keep the origin, field and buttons visible for a long question. AppKit's
// standard informative text is ideal for a short paragraph, but dozens of
// line breaks could put the accessory below the bottom of the display.
static NSView *accessory(NSAlert *alert, NSString *message, NSTextField *field) {
  if (message.length <= 240 &&
      [message componentsSeparatedByCharactersInSet:NSCharacterSet.newlineCharacterSet].count <= 5) {
    alert.informativeText = message;
    return field;
  }
  NSView *group = [[NSView alloc] initWithFrame:NSMakeRect(0, 0, 280, 140)];
  NSScrollView *scroll = [[NSScrollView alloc] initWithFrame:NSMakeRect(0, 34, 280, 106)];
  scroll.hasVerticalScroller = YES;
  scroll.drawsBackground = NO;
  NSTextView *label = [[NSTextView alloc] initWithFrame:NSMakeRect(0, 0, scroll.contentSize.width, 106)];
  label.editable = NO;
  label.richText = NO;
  label.drawsBackground = NO;
  label.font = [NSFont systemFontOfSize:NSFont.smallSystemFontSize];
  label.textColor = NSColor.labelColor;
  label.autoresizingMask = NSViewWidthSizable;
  label.textContainer.widthTracksTextView = YES;
  label.verticallyResizable = YES;
  label.string = message;
  scroll.documentView = label;
  [group addSubview:scroll];
  [group addSubview:field];
  return group;
}

static napi_value sitePrompt(napi_env env, napi_callback_info info) {
  size_t count = 6, size;
  napi_value args[6], fallback, label, promise;
  napi_get_undefined(env, &fallback);
  void *buffer = NULL, *handle = NULL;
  bool repeat;
  if (!NSThread.isMainThread ||
      napi_get_cb_info(env, info, &count, args, NULL, NULL) != napi_ok || count != 6 ||
      napi_get_buffer_info(env, args[0], &buffer, &size) != napi_ok ||
      size != sizeof(void *) || !buffer ||
      napi_get_value_bool(env, args[5], &repeat) != napi_ok) return fallback;
  memcpy(&handle, buffer, sizeof(handle));
  NSWindow *owner = nil;
  for (NSWindow *window in NSApp.windows) {
    if (handle && (__bridge void *)window.contentView == handle) {
      owner = window;
      break;
    }
  }
  NSString *token = readText(env, args[1], 128);
  NSString *origin = readText(env, args[2], 2048);
  NSString *message = readText(env, args[3], textLimit);
  NSString *initial = readText(env, args[4], textLimit);
  if (!owner.visible || owner.attachedSheet || !token.length || prompts[token] ||
      !origin.length || !message || !initial) return fallback;

  napi_deferred completion;
  napi_threadsafe_function reply;
  if (napi_create_string_utf8(env, "ArcSitePrompt", NAPI_AUTO_LENGTH, &label) != napi_ok ||
      napi_create_promise(env, &completion, &promise) != napi_ok ||
      napi_create_threadsafe_function(env, NULL, NULL, label, 1, 1, NULL, NULL,
                                      (void *)completion, finishPrompt, &reply) != napi_ok) return fallback;
  NSAlert *alert = [[NSAlert alloc] init];
  alert.alertStyle = NSAlertStyleInformational;
  alert.messageText = [origin stringByAppendingString:@" says"];
  NSButton *accept = [alert addButtonWithTitle:@"OK"];
  NSButton *cancel = [alert addButtonWithTitle:@"Cancel"];
  cancel.keyEquivalent = @"\e";
  if (repeat) {
    alert.showsSuppressionButton = YES;
    alert.suppressionButton.title = @"Prevent this page from asking again";
  }
  NSTextField *field = [[NSTextField alloc] initWithFrame:NSMakeRect(0, 0, 280, 24)];
  field.identifier = @"ArcSiteResponse";
  [field setAccessibilityLabel:@"Your response"];
  [(NSTextFieldCell *)field.cell setUsesSingleLineMode:YES];
  field.lineBreakMode = NSLineBreakByClipping;
  field.stringValue = initial;
  field.target = accept;
  field.action = @selector(performClick:);
  alert.accessoryView = accessory(alert, message, field);
  alert.window.initialFirstResponder = field;
  if (!prompts) prompts = [NSMutableDictionary dictionary];
  prompts[token] = alert;
  [alert beginSheetModalForWindow:owner completionHandler:^(NSModalResponse result) {
    NSAlert *shown = prompts[token];
    [prompts removeObjectForKey:token];
    BOOL confirmed = shown && result == NSAlertFirstButtonReturn;
    BOOL silence = repeat && shown && shown.suppressionButton.state == NSControlStateValueOn;
    NSString *text = field.currentEditor.string ?: field.stringValue;
    NSArray *choice = @[confirmed ? (id)text : NSNull.null, @(silence)];
    void *payload = (void *)CFBridgingRetain(choice);
    if (napi_call_threadsafe_function(reply, payload, napi_tsfn_nonblocking) != napi_ok)
      CFRelease(payload);
    napi_release_threadsafe_function(reply, napi_tsfn_release);
  }];
  [alert.window makeFirstResponder:field];
  [field selectText:nil];
  return promise;
}

static napi_value dismissSitePrompt(napi_env env, napi_callback_info info) {
  size_t count = 1;
  napi_value arg, result;
  napi_get_undefined(env, &result);
  if (NSThread.isMainThread &&
      napi_get_cb_info(env, info, &count, &arg, NULL, NULL) == napi_ok && count == 1) {
    NSString *token = readText(env, arg, 128);
    NSAlert *alert = token.length ? prompts[token] : nil;
    NSWindow *sheet = alert.window;
    if (alert && sheet.sheetParent) [sheet.sheetParent endSheet:sheet returnCode:NSModalResponseCancel];
  }
  return result;
}

bool registerSitePrompt(napi_env env, napi_value exports) {
  napi_value show, dismiss;
  return napi_create_function(env, "sitePrompt", NAPI_AUTO_LENGTH, sitePrompt, NULL, &show) == napi_ok &&
    napi_set_named_property(env, exports, "sitePrompt", show) == napi_ok &&
    napi_create_function(env, "dismissSitePrompt", NAPI_AUTO_LENGTH, dismissSitePrompt, NULL, &dismiss) == napi_ok &&
    napi_set_named_property(env, exports, "dismissSitePrompt", dismiss) == napi_ok;
}
