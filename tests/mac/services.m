#import <AppKit/AppKit.h>
#include <stdio.h>

// Compare Services registration in the same hosted session, without the
// browser, a menu template, or any access to the list of installed services.
static void measure(NSString *stage, NSMenu *appMenu, NSMenuItem *item, NSMenu *expected) {
  NSMenu *current = NSApp.servicesMenu;
  printf("AppKit Services (%s) present=%d attached=%d same=%d registered=%d\n",
         stage.UTF8String, current != nil, item.submenu.supermenu == appMenu,
         item.submenu == expected, current == expected);
}

static void install(NSString *stage) {
  NSMenu *bar = [[NSMenu alloc] initWithTitle:@"Main Menu"];
  NSMenuItem *application = [bar addItemWithTitle:@"Test" action:NULL keyEquivalent:@""];
  NSMenu *appMenu = [[NSMenu alloc] initWithTitle:@"Test"];
  application.submenu = appMenu;
  NSMenuItem *item = [appMenu addItemWithTitle:@"Services" action:NULL keyEquivalent:@""];
  NSApp.mainMenu = bar;
  NSMenu *services = [[NSMenu alloc] initWithTitle:@"Services"];
  item.submenu = services;
  NSApp.servicesMenu = services;
  measure(stage, appMenu, item, services);
  [NSApp registerServicesMenuSendTypes:@[NSPasteboardTypeString] returnTypes:@[NSPasteboardTypeString]];
  measure(@"registered text", appMenu, item, services);
  [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.2]];
  measure(@"after run loop", appMenu, item, services);
}

int main(void) {
  @autoreleasepool {
    [NSApplication sharedApplication];
    [NSApp setActivationPolicy:NSApplicationActivationPolicyRegular];
    [NSApp finishLaunching];
    install(@"initial menu");
    install(@"replacement menu");
  }
  return 0;
}
