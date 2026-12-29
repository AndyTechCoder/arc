#import <AppKit/AppKit.h>
#include <node_api.h>
#import "services.h"

// Let AppKit validate these submenus against the actual first responder.
// In particular, Chromium can transform selected text in its own view
// without copying it through the clipboard, JavaScript or Node.
static void editAction(NSMenu *menu, NSString *title, NSString *action) {
  NSMenuItem *item = [menu itemWithTitle:title];
  item.target = nil;
  item.action = NSSelectorFromString([action stringByAppendingString:@":"]);
}

static void fontTrait(NSMenu *menu, NSString *title, NSFontTraitMask mask) {
  NSMenuItem *old = [menu itemWithTitle:title];
  if (!old || old.action == @selector(addFontTrait:)) return;
  // Electron uses the tag for its row index. Cocoa needs that same tag
  // for a font mask, so install independent native font items here.
  NSInteger index = [menu indexOfItem:old];
  NSMenuItem *item = [[NSMenuItem alloc] initWithTitle:title
      action:@selector(addFontTrait:) keyEquivalent:old.keyEquivalent];
  item.keyEquivalentModifierMask = old.keyEquivalentModifierMask;
  item.target = NSFontManager.sharedFontManager;
  item.tag = mask;
  [menu removeItemAtIndex:index];
  [menu insertItem:item atIndex:index];
}

@interface ArcEditMenu : NSObject
+ (void)install:(id)sender;
@end
@implementation ArcEditMenu
+ (void)install:(id)sender {
  NSMenu *application = NSApp.mainMenu.itemArray.firstObject.submenu;
  attachApplicationServices(application);
  // The original app menu shows a decorative Command-heart in the key
  // equivalent column. Never replace a user-assigned shortcut.
  NSMenuItem *makeDefault = [application itemWithTitle:@"Set as Default Browser"];
  if (makeDefault && !makeDefault.keyEquivalent.length) {
    makeDefault.keyEquivalent = @"♡";
    makeDefault.keyEquivalentModifierMask = NSEventModifierFlagCommand;
  }
  NSMenu *edit = [NSApp.mainMenu itemWithTitle:@"Edit"].submenu;
  if (!edit) return;
  NSMenu *spelling = [edit itemWithTitle:@"Spelling and Grammar"].submenu;
  NSMenu *substitutions = [edit itemWithTitle:@"Substitutions"].submenu;
  NSMenu *transformations = [edit itemWithTitle:@"Transformations"].submenu;
  NSMenu *speech = [edit itemWithTitle:@"Speech"].submenu;
  NSMenu *font = [[edit itemWithTitle:@"Format"].submenu itemWithTitle:@"Font"].submenu;
  // Only these leaf menus should be validated by Cocoa. Browser commands
  // in the parent and Find menus still follow the focused tab's state.
  spelling.autoenablesItems = YES;
  substitutions.autoenablesItems = YES;
  transformations.autoenablesItems = YES;
  speech.autoenablesItems = YES;
  font.autoenablesItems = YES;

  editAction(spelling, @"Show Spelling and Grammar", @"showGuessPanel");
  NSMenuItem *show = [spelling itemWithTitle:@"Show Spelling and Grammar"];
  show.keyEquivalent = @":";
  show.keyEquivalentModifierMask = NSEventModifierFlagCommand;
  editAction(spelling, @"Check Document Now", @"checkSpelling");
  // Check Spelling While Typing is owned by the browser's profile sessions.
  editAction(spelling, @"Check Grammar With Spelling", @"toggleGrammarChecking");
  editAction(spelling, @"Correct Spelling Automatically", @"toggleAutomaticSpellingCorrection");
  editAction(substitutions, @"Smart Copy/Paste", @"toggleSmartInsertDelete");
  editAction(substitutions, @"Smart Links", @"toggleAutomaticLinkDetection");
  editAction(substitutions, @"Data Detectors", @"toggleAutomaticDataDetection");
  editAction(transformations, @"Make Upper Case", @"uppercaseWord");
  editAction(transformations, @"Make Lower Case", @"lowercaseWord");
  editAction(transformations, @"Capitalize", @"capitalizeWord");
  fontTrait(font, @"Bold", NSBoldFontMask);
  fontTrait(font, @"Italic", NSItalicFontMask);
  editAction(font, @"Underline", @"underline");
}
@end

napi_value editMenu(napi_env env, napi_callback_info info) {
  // Electron 45 schedules the menu swap at order zero in the default
  // mode. Follow it in that run-loop turn, outside menu tracking.
  if (NSThread.isMainThread) {
    [NSRunLoop.currentRunLoop performSelector:@selector(install:)
      target:ArcEditMenu.class argument:nil order:1 modes:@[NSDefaultRunLoopMode]];
  }
  napi_value result;
  if (napi_get_undefined(env, &result) != napi_ok) return NULL;
  return result;
}

// Checking only the responder is insufficient. NSResponder already has
// showWritingTools: on Intel Macs where Writing Tools aren't available.
static BOOL canShowWritingTools(void) {
#if __MAC_OS_X_VERSION_MAX_ALLOWED >= 150200
  if (@available(macOS 15.2, *)) {
    if (!NSThread.isMainThread || !NSApp.keyWindow || !NSWritingToolsCoordinator.isWritingToolsAvailable)
      return NO;
    SEL action = @selector(showWritingTools:);
    NSMenuItem *item = [[NSMenuItem alloc] initWithTitle:@"Writing Tools…" action:action keyEquivalent:@""];
    id target = [NSApp targetForAction:action to:nil from:item];
    if (!target) return NO;
    if ([target respondsToSelector:@selector(validateMenuItem:)])
      return [(id<NSMenuItemValidation>)target validateMenuItem:item];
    if ([target respondsToSelector:@selector(validateUserInterfaceItem:)])
      return [(id<NSUserInterfaceValidations>)target validateUserInterfaceItem:item];
    return YES;
  }
#endif
  return NO;
}

napi_value writingToolsAvailable(napi_env env, napi_callback_info info) {
  napi_value result;
  if (napi_get_boolean(env, canShowWritingTools(), &result) != napi_ok) return NULL;
  return result;
}
