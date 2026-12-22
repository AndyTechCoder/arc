#import <AppKit/AppKit.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#include <node_api.h>
#include <string.h>

// The two HTML choices share a type. Ask the actual pop-up for the
// selection instead of inferring the format from a Finder extension.
@interface ArcSavePageFormat : NSView
@property(nonatomic, weak) NSSavePanel *panel;
@property(nonatomic, strong) NSPopUpButton *formats;
- (instancetype)initWithPanel:(NSSavePanel *)panel index:(NSInteger)index;
@end

@implementation ArcSavePageFormat

- (void)choose:(id)sender {
  NSSavePanel *panel = self.panel;
  NSString *name = panel.nameFieldStringValue;
  NSArray *extensions = @[@"html", @"htm", @"mhtml", @"mht"];
  if ([extensions containsObject:name.pathExtension.lowercaseString])
    name = name.stringByDeletingPathExtension;
  BOOL single = self.formats.indexOfSelectedItem == 1;
  NSString *suffix = single ? @"mhtml" : @"html";
  UTType *type = single ? [UTType typeWithFilenameExtension:suffix] : UTTypeHTML;
  if (type) panel.allowedContentTypes = @[type];
  panel.nameFieldStringValue = [name stringByAppendingPathExtension:suffix];
}

- (instancetype)initWithPanel:(NSSavePanel *)panel index:(NSInteger)index {
  self = [super initWithFrame:NSMakeRect(0, 0, 294, 42)];
  if (self) {
    self.panel = panel;
    NSTextField *label = [NSTextField labelWithString:@"Format:"];
    label.alignment = NSTextAlignmentRight;
    label.frame = NSMakeRect(0, 13, 69, 18);
    [self addSubview:label];
    self.formats = [[NSPopUpButton alloc] initWithFrame:NSMakeRect(76, 8, 217, 26) pullsDown:NO];
    [self.formats addItemsWithTitles:@[@"Webpage, Complete", @"Webpage, Single File", @"Webpage, HTML Only"]];
    [self.formats selectItemAtIndex:index];
    self.formats.target = self;
    self.formats.action = @selector(choose:);
    [self.formats setAccessibilityLabel:@"Format"];
    [self addSubview:self.formats];
    [self choose:self.formats];
  }
  return self;
}
@end

// Resolve on a Node callback turn. No N-API handles are retained from
// the call that presented the sheet.
static void finishPage(napi_env env, napi_value unused, void *context, void *data) {
  NSArray *choice = data ? CFBridgingRelease(data) : nil;
  if (!env) return;
  napi_value result, path, format, fields;
  napi_get_null(env, &result);
  if (choice.count == 2 &&
      napi_create_string_utf8(env, [choice[0] UTF8String], NAPI_AUTO_LENGTH, &path) == napi_ok &&
      napi_create_int32(env, [choice[1] intValue], &format) == napi_ok &&
      napi_create_object(env, &fields) == napi_ok &&
      napi_set_named_property(env, fields, "path", path) == napi_ok &&
      napi_set_named_property(env, fields, "index", format) == napi_ok) result = fields;
  napi_resolve_deferred(env, (napi_deferred)context, result);
}

static napi_value savePagePanel(napi_env env, napi_callback_info info) {
  size_t argc = 3, size = 0, bytes = 0;
  napi_value args[3], fallback, label, promise;
  napi_get_undefined(env, &fallback);
  void *buffer = NULL, *handle = NULL;
  int32_t format = 0;
  char path[8192];
  if (!NSThread.isMainThread ||
      napi_get_cb_info(env, info, &argc, args, NULL, NULL) != napi_ok || argc != 3 ||
      napi_get_buffer_info(env, args[0], &buffer, &size) != napi_ok || size != sizeof(void *) || !buffer ||
      napi_get_value_string_utf8(env, args[1], path, sizeof(path), &bytes) != napi_ok ||
      bytes == 0 || bytes >= sizeof(path) - 1 || strlen(path) != bytes ||
      napi_get_value_int32(env, args[2], &format) != napi_ok || format < 0 || format > 2) return fallback;
  memcpy(&handle, buffer, sizeof(handle));
  NSWindow *owner = nil;
  for (NSWindow *window in NSApp.windows) {
    if (handle && (__bridge void *)window.contentView == handle) {
      owner = window;
      break;
    }
  }
  NSString *file = [NSString stringWithUTF8String:path];
  if (!owner || !owner.visible || owner.attachedSheet || !file.isAbsolutePath) return fallback;
  napi_deferred completion;
  napi_threadsafe_function reply;
  if (napi_create_string_utf8(env, "ArcSavePage", NAPI_AUTO_LENGTH, &label) != napi_ok ||
      napi_create_promise(env, &completion, &promise) != napi_ok ||
      napi_create_threadsafe_function(env, NULL, NULL, label, 1, 1, NULL, NULL,
                                      (void *)completion, finishPage, &reply) != napi_ok) return fallback;
  // The system file chooser may run a nested event loop while connecting
  // to the Open and Save service. Leave Chromium's menu callback (and any
  // dispatch block it is running in) before creating the panel.
  __weak NSWindow *target = owner;
  [NSRunLoop.mainRunLoop performInModes:@[NSDefaultRunLoopMode] block:^{
    NSWindow *parent = target;
    void (^done)(NSArray *) = ^(NSArray *choice) {
      void *result = choice ? (void *)CFBridgingRetain(choice) : NULL;
      if (napi_call_threadsafe_function(reply, result, napi_tsfn_nonblocking) != napi_ok && result)
        CFRelease(result);
      napi_release_threadsafe_function(reply, napi_tsfn_release);
    };
    if (!parent.visible || parent.attachedSheet) return done(nil);
    NSSavePanel *panel = [NSSavePanel savePanel];
    if (!panel || !parent.visible || parent.attachedSheet) return done(nil);
    panel.canCreateDirectories = YES;
    panel.canSelectHiddenExtension = YES;
    panel.allowsOtherFileTypes = NO;
    panel.directoryURL = [NSURL fileURLWithPath:file.stringByDeletingLastPathComponent isDirectory:YES];
    panel.nameFieldStringValue = file.lastPathComponent;
    ArcSavePageFormat *view = [[ArcSavePageFormat alloc] initWithPanel:panel index:format];
    panel.accessoryView = view;
    [panel beginSheetModalForWindow:parent completionHandler:^(NSModalResponse response) {
      if (response == NSModalResponseOK && panel.URL.isFileURL && panel.URL.path.length)
        done(@[panel.URL.path, @(view.formats.indexOfSelectedItem)]);
      else
        done(nil);
    }];
  }];
  return promise;
}

bool registerSavePage(napi_env env, napi_value exports) {
  napi_value fn;
  return napi_create_function(env, "savePagePanel", NAPI_AUTO_LENGTH, savePagePanel, NULL, &fn) == napi_ok &&
    napi_set_named_property(env, exports, "savePagePanel", fn) == napi_ok;
}
