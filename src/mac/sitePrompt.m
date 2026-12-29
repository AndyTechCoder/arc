#import <AppKit/AppKit.h>
#include <node_api.h>
#include <string.h>

// The document is waiting on a modal. Never block the browser's main
// run loop or hand a web process a window handle or completion callback.
@interface ArcSiteQuestion : NSObject
@property(nonatomic, strong) NSAlert *alert;
@property(nonatomic, strong) NSWindow *sheet;
@property(nonatomic, strong) NSButton *silence;
@end
static NSMutableDictionary<NSString *, ArcSiteQuestion *> *prompts;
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
static NSView *responseArea(NSString *message, NSTextField *field) {
  if (!message.length) return field;
  CGFloat bottom = field ? 34 : 0;
  NSView *group = [[NSView alloc] initWithFrame:NSMakeRect(0, 0, 280, bottom + 106)];
  NSScrollView *scroll = [[NSScrollView alloc] initWithFrame:NSMakeRect(0, bottom, 280, 106)];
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
  if (field) [group addSubview:field];
  return group;
}

static NSTextField *questionLabel(NSString *text, NSFont *font) {
  NSTextField *label = [NSTextField wrappingLabelWithString:text];
  label.font = font;
  label.alignment = NSTextAlignmentCenter;
  label.preferredMaxLayoutWidth = 272;
  label.lineBreakMode = NSLineBreakByCharWrapping;
  label.frame = NSMakeRect(16, 0, 280, ceil(label.fittingSize.height));
  return label;
}

@interface ArcSitePanel : NSPanel
@property(nonatomic) BOOL commitFieldsBeforeDismissal;
- (void)finish:(NSModalResponse)result;
@end
@implementation ArcSitePanel
- (void)finish:(NSModalResponse)result {
  // AutoFill observes the window of the active secure field. Ending
  // editing after the sheet disappears can tear down that observation
  // twice when Tab moves to the password on an immediate HTTP retry.
  if (self.commitFieldsBeforeDismissal) {
    if (![self makeFirstResponder:nil]) {
      if (result == NSAlertFirstButtonReturn) return;
      [self endEditingFor:nil];
    }
  }
  if (self.sheetParent) [self.sheetParent endSheet:self returnCode:result];
  else if (NSApp.modalWindow == self) [NSApp stopModalWithCode:result];
}
- (void)cancelOperation:(id)sender {
  [self finish:NSModalResponseCancel];
}
- (BOOL)performKeyEquivalent:(NSEvent *)event {
  if (event.keyCode == 53) {
    [self cancelOperation:self];
    return YES;
  }
  return [super performKeyEquivalent:event];
}
@end

@implementation ArcSiteQuestion
- (void)answer:(NSButton *)sender {
  NSWindow *sheet = self.sheet;
  if (sender.window == sheet && [sheet isKindOfClass:ArcSitePanel.class])
    [(ArcSitePanel *)sheet finish:sender.tag];
}

- (NSButton *)button:(NSString *)label confirm:(BOOL)confirm {
  NSButton *button = [NSButton buttonWithTitle:label target:self action:@selector(answer:)];
  button.tag = confirm ? NSAlertFirstButtonReturn : NSModalResponseCancel;
  button.keyEquivalent = confirm ? @"\r" : @"\e";
  button.controlSize = NSControlSizeLarge;
  return button;
}

// When IconServices stops responding, NSAlert can also stop the main
// thread loading the system nib. Construct the same controls directly
// for the duration of the outage.
- (void)preparePanel:(NSString *)title detail:(NSString *)detail area:(NSView *)area
               field:(NSTextField *)field suppression:(NSString *)suppression
              action:(NSString *)action cancel:(NSString *)cancelLabel
        preferCancel:(BOOL)preferCancel warning:(BOOL)warning {
  NSTextField *heading = questionLabel(title, [NSFont boldSystemFontOfSize:13]);
  NSTextField *body = detail.length ? questionLabel(detail, [NSFont systemFontOfSize:11]) : nil;
  NSButton *accept = [self button:action confirm:YES];
  NSButton *cancel = cancelLabel ? [self button:cancelLabel confirm:NO] : nil;
  if (preferCancel && cancel) {
    accept.keyEquivalent = @"";
    cancel.keyEquivalent = @"\r";
  }
  field.target = accept;
  if (suppression) {
    self.silence = [NSButton checkboxWithTitle:suppression target:nil action:nil];
    [self.silence sizeToFit];
    [self.silence setFrameOrigin:NSMakePoint(floor((312 - self.silence.frame.size.width) / 2), 14)];
  }
  if (suppression || !cancel || accept.fittingSize.width > 110 || cancel.fittingSize.width > 110) {
    CGFloat bottom = suppression ? 48 : 14;
    cancel.frame = NSMakeRect(36, bottom, 240, 32);
    accept.frame = NSMakeRect(36, bottom + (cancel ? 36 : 0), 240, 32);
  } else {
    cancel.frame = NSMakeRect(42, 14, 110, 32);
    accept.frame = NSMakeRect(160, 14, 110, 32);
  }
  CGFloat y = NSMaxY(accept.frame) + 14;
  if (area) {
    [area setFrameOrigin:NSMakePoint(16, y)];
    y = NSMaxY(area.frame) + 14;
  }
  if (body) {
    [body setFrameOrigin:NSMakePoint(16, y)];
    y = NSMaxY(body.frame) + 8;
  }
  [heading setFrameOrigin:NSMakePoint(16, y)];
  // Looking up the stock caution image can itself load the alert nib.
  NSImage *image = nil;
  if (warning) {
    NSImage *symbol = [NSImage imageWithSystemSymbolName:@"exclamationmark.triangle.fill"
                               accessibilityDescription:@"Warning"];
    NSImageSymbolConfiguration *colors = [NSImageSymbolConfiguration
      configurationWithPaletteColors:@[NSColor.blackColor, NSColor.systemYellowColor]];
    image = [symbol imageWithSymbolConfiguration:colors];
  }
  NSImageView *icon = [NSImageView imageViewWithImage:image ?: NSApp.applicationIconImage];
  icon.imageScaling = NSImageScaleProportionallyUpOrDown;
  icon.frame = NSMakeRect(124, NSMaxY(heading.frame) + 18, 64, 64);
  NSRect frame = NSMakeRect(0, 0, 312, NSMaxY(icon.frame) + 20);
  NSPanel *sheet = [[ArcSitePanel alloc] initWithContentRect:frame
      styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskFullSizeContentView
      backing:NSBackingStoreBuffered defer:NO];
  sheet.releasedWhenClosed = NO;
  sheet.identifier = @"ArcQuestionPanel";
  sheet.hidesOnDeactivate = NO;
  sheet.titlebarAppearsTransparent = YES;
  sheet.titleVisibility = NSWindowTitleHidden;
  sheet.title = title;
  sheet.movable = NO;
  [sheet.contentView addSubview:icon];
  [sheet.contentView addSubview:heading];
  if (body) [sheet.contentView addSubview:body];
  if (area) [sheet.contentView addSubview:area];
  if (cancel) [sheet.contentView addSubview:cancel];
  [sheet.contentView addSubview:accept];
  if (self.silence) [sheet.contentView addSubview:self.silence];
  self.sheet = sheet;
}

- (void)prepare:(NSString *)title message:(NSString *)message field:(NSTextField *)field
         repeat:(BOOL)repeat alertOnly:(BOOL)alertOnly usePanel:(BOOL)usePanel {
  BOOL brief = message.length <= 240 &&
    [message componentsSeparatedByCharactersInSet:NSCharacterSet.newlineCharacterSet].count <= 5;
  NSView *area = responseArea(brief ? nil : message, field);
  NSString *suppression = repeat ? @"Prevent this page from asking again" : nil;
  field.action = @selector(performClick:);
  if (usePanel) {
    [self preparePanel:title detail:brief ? message : nil area:area field:field
           suppression:suppression action:@"OK" cancel:alertOnly ? nil : @"Cancel"
          preferCancel:NO warning:NO];
    return;
  }
  NSAlert *alert = [[NSAlert alloc] init];
  alert.alertStyle = NSAlertStyleInformational;
  alert.messageText = title;
  if (brief) alert.informativeText = message;
  NSButton *accept = [alert addButtonWithTitle:@"OK"];
  field.target = accept;
  if (!alertOnly) {
    NSButton *cancel = [alert addButtonWithTitle:@"Cancel"];
    cancel.keyEquivalent = @"\e";
  }
  if (repeat) {
    alert.showsSuppressionButton = YES;
    alert.suppressionButton.title = suppression;
    self.silence = alert.suppressionButton;
  }
  if (area) alert.accessoryView = area;
  self.alert = alert;
  self.sheet = alert.window;
}
@end

static NSWindow *promptOwner(napi_env env, napi_value argument) {
  void *buffer = NULL, *handle = NULL;
  size_t size;
  if (napi_get_buffer_info(env, argument, &buffer, &size) != napi_ok ||
      size != sizeof(void *) || !buffer) return nil;
  memcpy(&handle, buffer, sizeof(handle));
  for (NSWindow *window in NSApp.windows) {
    if (handle && (__bridge void *)window.contentView == handle) return window;
  }
  return nil;
}

static napi_value sitePrompt(napi_env env, napi_callback_info info) {
  size_t count = 8;
  napi_value args[8], fallback, label, promise;
  napi_get_undefined(env, &fallback);
  bool repeat, usePanel;
  if (!NSThread.isMainThread ||
      napi_get_cb_info(env, info, &count, args, NULL, NULL) != napi_ok || count != 8 ||
      napi_get_value_bool(env, args[5], &repeat) != napi_ok ||
      napi_get_value_bool(env, args[7], &usePanel) != napi_ok) return fallback;
  NSWindow *owner = promptOwner(env, args[0]);
  NSString *token = readText(env, args[1], 128);
  NSString *origin = readText(env, args[2], 2048);
  NSString *message = readText(env, args[3], textLimit);
  NSString *initial = readText(env, args[4], textLimit);
  NSString *mode = readText(env, args[6], 12);
  BOOL alertOnly = [mode isEqualToString:@"alert"];
  BOOL input = [mode isEqualToString:@"prompt"];
  if ((!input && !alertOnly && ![mode isEqualToString:@"confirm"]) ||
      !owner.visible || owner.attachedSheet || !token.length || prompts[token] ||
      !origin.length || !message || !initial) return fallback;

  napi_deferred completion;
  napi_threadsafe_function reply;
  if (napi_create_string_utf8(env, "ArcSitePrompt", NAPI_AUTO_LENGTH, &label) != napi_ok ||
      napi_create_promise(env, &completion, &promise) != napi_ok ||
      napi_create_threadsafe_function(env, NULL, NULL, label, 1, 1, NULL, NULL,
                                      (void *)completion, finishPrompt, &reply) != napi_ok) return fallback;
  ArcSiteQuestion *question = [[ArcSiteQuestion alloc] init];
  NSTextField *field = nil;
  if (input) {
    field = [[NSTextField alloc] initWithFrame:NSMakeRect(0, 0, 280, 24)];
    field.identifier = @"ArcSiteResponse";
    [field setAccessibilityLabel:@"Your response"];
    [(NSTextFieldCell *)field.cell setUsesSingleLineMode:YES];
    field.lineBreakMode = NSLineBreakByClipping;
    field.stringValue = initial;
  }
  [question prepare:[origin stringByAppendingString:@" says"] message:message field:field
             repeat:repeat alertOnly:alertOnly usePanel:usePanel];
  if (field) question.sheet.initialFirstResponder = field;
  if (!prompts) prompts = [NSMutableDictionary dictionary];
  prompts[token] = question;
  void (^done)(NSModalResponse) = ^(NSModalResponse result) {
    ArcSiteQuestion *shown = prompts[token];
    [prompts removeObjectForKey:token];
    BOOL confirmed = shown && result == NSAlertFirstButtonReturn;
    BOOL silence = repeat && shown && shown.silence.state == NSControlStateValueOn;
    NSString *text = field ? (field.currentEditor.string ?: field.stringValue) : @"";
    NSArray *choice = @[confirmed ? (id)text : NSNull.null, @(silence)];
    void *payload = (void *)CFBridgingRetain(choice);
    if (napi_call_threadsafe_function(reply, payload, napi_tsfn_nonblocking) != napi_ok)
      CFRelease(payload);
    napi_release_threadsafe_function(reply, napi_tsfn_release);
  };
  if (question.alert) [question.alert beginSheetModalForWindow:owner completionHandler:done];
  else [owner beginSheet:question.sheet completionHandler:done];
  if (field) {
    [question.sheet makeFirstResponder:field];
    [field selectText:nil];
  }
  return promise;
}

// An HTTP challenge is answered by Chromium's main process. It never
// travels through the JavaScript prompt path or a renderer on macOS.
static void finishSignIn(napi_env env, napi_value unused, void *context, void *data) {
  NSArray<NSString *> *pair = data ? CFBridgingRelease(data) : nil;
  if (!env) return;
  napi_value result, fields, username, password;
  napi_get_null(env, &result);
  // Only the explicit account chooser action returns an empty array.
  // A cancelled or dismissed sheet passes nil.
  if (pair && pair.count == 0) napi_create_string_utf8(env, "saved", NAPI_AUTO_LENGTH, &result);
  if (pair.count == 2 &&
      napi_create_string_utf8(env, pair[0].UTF8String, [pair[0] lengthOfBytesUsingEncoding:NSUTF8StringEncoding], &username) == napi_ok &&
      napi_create_string_utf8(env, pair[1].UTF8String, [pair[1] lengthOfBytesUsingEncoding:NSUTF8StringEncoding], &password) == napi_ok &&
      napi_create_object(env, &fields) == napi_ok &&
      napi_set_named_property(env, fields, "username", username) == napi_ok &&
      napi_set_named_property(env, fields, "password", password) == napi_ok) result = fields;
  napi_resolve_deferred(env, (napi_deferred)context, result);
}

static napi_value httpAuth(napi_env env, napi_callback_info info) {
  size_t count = 5;
  napi_value args[5], fallback, label, promise;
  napi_get_undefined(env, &fallback);
  bool retry, saved;
  if (!NSThread.isMainThread ||
      napi_get_cb_info(env, info, &count, args, NULL, NULL) != napi_ok || count != 5 ||
      napi_get_value_bool(env, args[3], &retry) != napi_ok ||
      napi_get_value_bool(env, args[4], &saved) != napi_ok) return fallback;
  NSWindow *owner = promptOwner(env, args[0]);
  NSString *token = readText(env, args[1], 128);
  NSString *origin = readText(env, args[2], 512);
  if (!owner.isKeyWindow || !owner.visible || owner.attachedSheet ||
      !token.length || prompts[token] || !origin.length) return fallback;
  napi_deferred completion;
  napi_threadsafe_function reply;
  if (napi_create_string_utf8(env, "ArcHttpAuth", NAPI_AUTO_LENGTH, &label) != napi_ok ||
      napi_create_promise(env, &completion, &promise) != napi_ok ||
      napi_create_threadsafe_function(env, NULL, NULL, label, 1, 1, NULL, NULL,
                                      (void *)completion, finishSignIn, &reply) != napi_ok) return fallback;

  CGFloat footer = saved ? 34 : 0;
  NSView *area = [[NSView alloc] initWithFrame:NSMakeRect(0, 0, 280, 62 + footer)];
  NSTextField *name = [[NSTextField alloc] initWithFrame:NSMakeRect(8, 35 + footer, 264, 26)];
  NSSecureTextField *secret = [[NSSecureTextField alloc] initWithFrame:NSMakeRect(8, 1 + footer, 264, 26)];
  name.identifier = @"ArcHttpUsername";
  secret.identifier = @"ArcHttpPassword";
  for (NSTextField *field in @[name, secret]) {
    field.placeholderString = field == name ? @"Username" : @"Password";
    [field setAccessibilityLabel:field.placeholderString];
    [(NSTextFieldCell *)field.cell setUsesSingleLineMode:YES];
    field.lineBreakMode = NSLineBreakByClipping;
    field.bezelStyle = NSTextFieldRoundedBezel;
    [area addSubview:field];
  }
  [(NSSecureTextFieldCell *)secret.cell setEchosBullets:YES];
  ArcSiteQuestion *question = [[ArcSiteQuestion alloc] init];
  if (saved) {
    NSButton *choose = [NSButton buttonWithTitle:@"Use Saved Password…" target:question action:@selector(answer:)];
    choose.tag = NSAlertThirdButtonReturn;
    choose.frame = NSMakeRect(8, 1, 264, 28);
    choose.identifier = @"ArcChooseLogin";
    [area addSubview:choose];
    secret.nextKeyView = choose;
  }
  NSString *detail = retry ? [origin stringByAppendingString:@"\nCheck your username and password. Try again."] : origin;
  [question preparePanel:@"Sign In" detail:detail area:area field:secret suppression:nil
                  action:@"Sign In" cancel:@"Cancel" preferCancel:NO warning:NO];
  NSWindow *sheet = question.sheet;
  sheet.identifier = @"ArcHttpAuthPanel";
  ((ArcSitePanel *)sheet).commitFieldsBeforeDismissal = YES;
  sheet.initialFirstResponder = name;
  name.target = sheet;
  name.action = @selector(selectNextKeyView:);
  name.nextKeyView = secret;
  secret.action = @selector(performClick:);
  if (!prompts) prompts = [NSMutableDictionary dictionary];
  prompts[token] = question;
  [owner beginSheet:sheet completionHandler:^(NSModalResponse result) {
    BOOL confirmed = prompts[token] && result == NSAlertFirstButtonReturn;
    BOOL choose = saved && prompts[token] && result == NSAlertThirdButtonReturn;
    [prompts removeObjectForKey:token];
    void *payload = choose ? (void *)CFBridgingRetain(@[]) : NULL;
    if (confirmed && name.stringValue.length <= 2048 && secret.stringValue.length <= 4096) {
      payload = (void *)CFBridgingRetain(@[name.stringValue, secret.stringValue]);
    }
    name.stringValue = @"";
    secret.stringValue = @"";
    if (napi_call_threadsafe_function(reply, payload, napi_tsfn_nonblocking) != napi_ok && payload)
      CFRelease(payload);
    napi_release_threadsafe_function(reply, napi_tsfn_release);
  }];
  [sheet makeFirstResponder:name];
  return promise;
}

static napi_value dismissSitePrompt(napi_env env, napi_callback_info info) {
  size_t count = 1;
  napi_value arg, result;
  napi_get_undefined(env, &result);
  if (NSThread.isMainThread &&
      napi_get_cb_info(env, info, &count, &arg, NULL, NULL) == napi_ok && count == 1) {
    NSString *token = readText(env, arg, 128);
    NSWindow *sheet = token.length ? prompts[token].sheet : nil;
    if (sheet.sheetParent) {
      if ([sheet isKindOfClass:ArcSitePanel.class])
        [(ArcSitePanel *)sheet finish:NSModalResponseCancel];
      else
        [sheet.sheetParent endSheet:sheet returnCode:NSModalResponseCancel];
    }
  }
  return result;
}

// Application confirmations use the browser's own labels and indices.
// A failed presentation, a window closing or Escape is always cancellation.
static void finishBrowserMessage(napi_env env, napi_value unused, void *context, void *data) {
  NSArray *choice = data ? CFBridgingRelease(data) : nil;
  if (!env) return;
  napi_value result, fields, response, checked;
  napi_get_null(env, &result);
  if (choice.count == 2 &&
      napi_create_int32(env, [choice[0] intValue], &response) == napi_ok &&
      napi_get_boolean(env, [choice[1] boolValue], &checked) == napi_ok &&
      napi_create_object(env, &fields) == napi_ok &&
      napi_set_named_property(env, fields, "response", response) == napi_ok &&
      napi_set_named_property(env, fields, "checkboxChecked", checked) == napi_ok) result = fields;
  napi_resolve_deferred(env, (napi_deferred)context, result);
}

static napi_value browserMessage(napi_env env, napi_callback_info info) {
  size_t count = 3, size;
  napi_value args[3], fallback;
  napi_get_undefined(env, &fallback);
  bool sync;
  napi_valuetype type;
  if (!NSThread.isMainThread ||
      napi_get_cb_info(env, info, &count, args, NULL, NULL) != napi_ok || count != 3 ||
      napi_get_value_bool(env, args[2], &sync) != napi_ok ||
      napi_typeof(env, args[0], &type) != napi_ok) return fallback;
  NSWindow *owner = nil;
  if (type != napi_undefined) {
    void *buffer = NULL, *handle = NULL;
    if (napi_get_buffer_info(env, args[0], &buffer, &size) != napi_ok ||
        size != sizeof(handle) || !buffer) return fallback;
    memcpy(&handle, buffer, sizeof(handle));
    for (NSWindow *window in NSApp.windows) {
      if (handle && (__bridge void *)window.contentView == handle) {
        owner = window;
        break;
      }
    }
    if (!owner || owner.attachedSheet) return fallback;
    if (!owner.visible) owner = nil;
  }
  if ((!sync && !owner) || (sync && NSApp.modalWindow)) return fallback;

  NSString *json = readText(env, args[1], 4 * textLimit);
  if (!json.length) return fallback;
  NSDictionary *options = [NSJSONSerialization JSONObjectWithData:[json dataUsingEncoding:NSUTF8StringEncoding]
                                                          options:0 error:nil];
  if (![options isKindOfClass:NSDictionary.class]) return fallback;
  NSString *title = options[@"message"];
  NSString *detail = options[@"detail"] ?: @"";
  NSString *suppression = options[@"checkboxLabel"];
  NSArray *buttons = options[@"buttons"] ?: @[@"OK"];
  if (![title isKindOfClass:NSString.class] || !title.length ||
      ![detail isKindOfClass:NSString.class] ||
      (suppression && ![suppression isKindOfClass:NSString.class]) ||
      ![buttons isKindOfClass:NSArray.class] || !buttons.count || buttons.count > 2) return fallback;
  for (NSString *label in buttons)
    if (![label isKindOfClass:NSString.class] || !label.length) return fallback;
  int cancel = [options[@"cancelId"] intValue];
  int preferred = [options[@"defaultId"] intValue];
  if (cancel < 0 || preferred < 0 || cancel >= (int)buttons.count || preferred >= (int)buttons.count)
    return fallback;
  int accept = buttons.count == 2 ? 1 - cancel : 0;
  if (title.length > 150 || [title rangeOfCharacterFromSet:NSCharacterSet.newlineCharacterSet].location != NSNotFound) {
    detail = detail.length ? [NSString stringWithFormat:@"%@\n\n%@", title, detail] : title;
    title = @"Arc Rebuilt";
  }
  BOOL scroll = detail.length > 240 ||
    [detail componentsSeparatedByCharactersInSet:NSCharacterSet.newlineCharacterSet].count > 5;
  ArcSiteQuestion *question = [[ArcSiteQuestion alloc] init];
  [question preparePanel:title detail:scroll ? nil : detail area:scroll ? responseArea(detail, nil) : nil
                   field:nil suppression:suppression action:buttons[accept]
                  cancel:buttons.count == 2 ? buttons[cancel] : nil
            preferCancel:preferred == cancel warning:[options[@"type"] isEqual:@"warning"]];
  NSWindow *sheet = question.sheet;
  sheet.identifier = @"ArcBrowserMessage";
  if (sync) {
    // Match AppKit's attached-sheet run loop for synchronous callbacks.
    // The target of a button is weak, so retain it through the modal loop.
    __block NSModalResponse result = NSModalResponseCancel;
    if (owner) {
      [owner beginSheet:sheet completionHandler:^(NSModalResponse code) {
        result = code;
        [NSApp stopModal];
      }];
      [NSApp runModalForWindow:owner];
    } else {
      [sheet center];
      result = [NSApp runModalForWindow:sheet];
      [sheet orderOut:nil];
    }
    napi_value response;
    const int index = question.sheet == sheet && result == NSAlertFirstButtonReturn ? accept : cancel;
    if (napi_create_int32(env, index, &response) != napi_ok) return fallback;
    return response;
  }

  napi_deferred completion;
  napi_threadsafe_function reply;
  napi_value label, promise;
  if (napi_create_string_utf8(env, "ArcBrowserMessage", NAPI_AUTO_LENGTH, &label) != napi_ok ||
      napi_create_promise(env, &completion, &promise) != napi_ok ||
      napi_create_threadsafe_function(env, NULL, NULL, label, 1, 1, NULL, NULL,
                                      (void *)completion, finishBrowserMessage, &reply) != napi_ok) return fallback;
  [owner beginSheet:sheet completionHandler:^(NSModalResponse result) {
    int index = result == NSAlertFirstButtonReturn ? accept : cancel;
    BOOL checked = question.silence.state == NSControlStateValueOn;
    void *payload = (void *)CFBridgingRetain(@[@(index), @(checked)]);
    if (napi_call_threadsafe_function(reply, payload, napi_tsfn_nonblocking) != napi_ok)
      CFRelease(payload);
    napi_release_threadsafe_function(reply, napi_tsfn_release);
  }];
  return promise;
}

// Launch the system Mail composer only after the user chose that button.
// Asking for the default mailto application here could loop back to us.
static void finishAppleMail(napi_env env, napi_value unused, void *context, void *data) {
  if (!env) return;
  napi_value value;
  if (napi_get_boolean(env, data != NULL, &value) == napi_ok)
    napi_resolve_deferred(env, (napi_deferred)context, value);
}

static napi_value openAppleMail(napi_env env, napi_callback_info info) {
  napi_value fallback, arg, label, promise;
  napi_get_undefined(env, &fallback);
  size_t argc = 1;
  if (!NSThread.isMainThread ||
      napi_get_cb_info(env, info, &argc, &arg, NULL, NULL) != napi_ok || argc != 1) return fallback;
  NSString *text = readText(env, arg, 32768);
  if (![text hasPrefix:@"mailto:"] || [text hasPrefix:@"mailto:/"]) return fallback;
  NSURL *url = [NSURL URLWithString:text];
  if (!url || ![url.scheme isEqualToString:@"mailto"] || url.host.length) return fallback;
  NSURL *mail = [NSURL fileURLWithPath:@"/System/Applications/Mail.app" isDirectory:YES];
  napi_deferred completion;
  napi_threadsafe_function reply;
  if (napi_create_string_utf8(env, "ArcOpenAppleMail", NAPI_AUTO_LENGTH, &label) != napi_ok ||
      napi_create_promise(env, &completion, &promise) != napi_ok ||
      napi_create_threadsafe_function(env, NULL, NULL, label, 1, 1, NULL, NULL,
                                      (void *)completion, finishAppleMail, &reply) != napi_ok) return fallback;
  [NSWorkspace.sharedWorkspace openURLs:@[url] withApplicationAtURL:mail
                         configuration:NSWorkspaceOpenConfiguration.configuration
                     completionHandler:^(NSRunningApplication *application, NSError *error) {
    napi_call_threadsafe_function(reply, application && !error ? (void *)completion : NULL,
                                  napi_tsfn_nonblocking);
    napi_release_threadsafe_function(reply, napi_tsfn_release);
  }];
  return promise;
}

bool registerSitePrompt(napi_env env, napi_value exports) {
  napi_value show, dismiss, message, mail, signIn;
  return napi_create_function(env, "openAppleMail", NAPI_AUTO_LENGTH, openAppleMail, NULL, &mail) == napi_ok &&
    napi_set_named_property(env, exports, "openAppleMail", mail) == napi_ok &&
    napi_create_function(env, "browserMessage", NAPI_AUTO_LENGTH, browserMessage, NULL, &message) == napi_ok &&
    napi_set_named_property(env, exports, "browserMessage", message) == napi_ok &&
    napi_create_function(env, "httpAuth", NAPI_AUTO_LENGTH, httpAuth, NULL, &signIn) == napi_ok &&
    napi_set_named_property(env, exports, "httpAuth", signIn) == napi_ok &&
    napi_create_function(env, "sitePrompt", NAPI_AUTO_LENGTH, sitePrompt, NULL, &show) == napi_ok &&
    napi_set_named_property(env, exports, "sitePrompt", show) == napi_ok &&
    napi_create_function(env, "dismissSitePrompt", NAPI_AUTO_LENGTH, dismissSitePrompt, NULL, &dismiss) == napi_ok &&
    napi_set_named_property(env, exports, "dismissSitePrompt", dismiss) == napi_ok;
}
