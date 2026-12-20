#import "../../src/mac/services.h"
#include <stdio.h>

// Keep the old bar alive across swaps so the OS cannot detach its item by
// deallocating it. Check only registration, without listing or invoking any
// of the user's Services.
static BOOL verify(NSString *stage, NSMenu *appMenu, NSMenu *expected) {
  NSMenu *current = NSApp.servicesMenu;
  NSMenuItem *item = [appMenu itemWithTitle:@"Services"];
  BOOL attached = item && item.submenu && item.submenu.supermenu == appMenu;
  BOOL same = !expected || item.submenu == expected;
  BOOL registered = item.submenu == current;
  printf("AppKit Services (%s) present=%d attached=%d same=%d registered=%d\n",
         stage.UTF8String, current != nil, attached, same, registered);
  return current && attached && same && registered;
}

static BOOL install(NSString *stage, BOOL placeholder) {
  NSMenu *oldBar = NSApp.mainMenu;
  NSMenu *old = oldBar.itemArray.firstObject.submenu;
  NSMenu *expected = NSApp.servicesMenu;
  NSMenu *bar = [[NSMenu alloc] initWithTitle:@"Main Menu"];
  NSMenuItem *application = [bar addItemWithTitle:@"Test" action:NULL keyEquivalent:@""];
  NSMenu *appMenu = [[NSMenu alloc] initWithTitle:@"Test"];
  application.submenu = appMenu;
  if (placeholder) {
    NSMenuItem *item = [appMenu addItemWithTitle:@"Services" action:NULL keyEquivalent:@""];
    item.submenu = [[NSMenu alloc] initWithTitle:@"Services"];
  }
  NSApp.mainMenu = bar;
  attachApplicationServices(appMenu);
  if (!verify(stage, appMenu, expected)) return NO;
  if (expected && [old itemWithTitle:@"Services"].submenu == expected) return NO;
  expected = NSApp.servicesMenu;
  attachApplicationServices(appMenu);
  [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.2]];
  return verify(@"after run loop", appMenu, expected);
}

int main(void) {
  @autoreleasepool {
    [NSApplication sharedApplication];
    [NSApp setActivationPolicy:NSApplicationActivationPolicyRegular];
    [NSApp finishLaunching];
    if (!install(@"initial menu", YES) ||
        !install(@"replacement menu", YES) ||
        !install(@"without placeholder", NO)) return 1;
  }
  return 0;
}
