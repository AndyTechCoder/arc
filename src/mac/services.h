#pragma once
#import <AppKit/AppKit.h>

// AppKit keeps the first Services menu alive across main menu swaps, even
// after assigning a new one on some macOS releases. Move that exact menu
// into the new tree. Keeping the old parent alive during the move is safe,
// but attaching an NSMenu to two items at once raises an exception.
static void attachApplicationServices(NSMenu *application) {
  if (!application) return;
  NSMenuItem *item = [application itemWithTitle:@"Services"];
  if (!item) {
    NSMenuItem *privacy = [application itemWithTitle:@"Privacy Policy"];
    NSInteger index = privacy ? [application indexOfItem:privacy] + 1 : application.numberOfItems;
    item = [application insertItemWithTitle:@"Services" action:NULL keyEquivalent:@"" atIndex:index];
  }
  NSMenu *menu = NSApp.servicesMenu;
  BOOL first = !menu;
  if (first) menu = [[NSMenu alloc] initWithTitle:@"Services"];
  if (item.submenu != menu) {
    NSMenu *owner = menu.supermenu;
    for (NSMenuItem *old in owner.itemArray) {
      if (old.submenu == menu) {
        old.submenu = nil;
        break;
      }
    }
    item.target = nil;
    item.action = NULL;
    item.submenu = menu;
    item.enabled = YES;
  }
  if (first) NSApp.servicesMenu = menu;
  [NSApp registerServicesMenuSendTypes:@[NSPasteboardTypeString] returnTypes:@[NSPasteboardTypeString]];
}
