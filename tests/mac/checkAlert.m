#import <AppKit/AppKit.h>

static void listView(NSView *view, int depth) {
  NSString *content = @"";
  if ([view isKindOfClass:NSButton.class])
    content = [NSString stringWithFormat:@"button(%@|%@)", ((NSButton *)view).title,((NSButton *)view).attributedTitle.string];
  else if ([view isKindOfClass:NSTextField.class])
    content = [NSString stringWithFormat:@"field(%@)",((NSTextField *)view).stringValue];
  NSLog(@"%@View=%@:%@ hidden=%d bounds=%@ %@",
        [@"" stringByPaddingToLength:depth withString:@" " startingAtIndex:0],view.class,
        view.identifier,view.hidden,NSStringFromRect(view.bounds),content);
  if (depth < 30) for (NSView *child in view.subviews) listView(child,depth+1);
}

int main() {
  @autoreleasepool {
    [NSApplication sharedApplication];
    [NSApp setActivationPolicy:NSApplicationActivationPolicyRegular];
    NSWindow *owner = [[NSWindow alloc] initWithContentRect:NSMakeRect(0,0,800,550) styleMask:NSWindowStyleMaskTitled|NSWindowStyleMaskClosable|NSWindowStyleMaskResizable backing:NSBackingStoreBuffered defer:NO];
    [owner center];
    [owner makeKeyAndOrderFront:nil];
    [NSApp activateIgnoringOtherApps:YES];
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, NSEC_PER_SEC), dispatch_get_main_queue(),^{
      if (getenv("RUN_PANEL")) {
        NSLog(@"Opening NSPanel");
        NSPanel *panel=[[NSPanel alloc] initWithContentRect:NSMakeRect(0,0,320,215) styleMask:NSWindowStyleMaskTitled backing:NSBackingStoreBuffered defer:NO];
        panel.releasedWhenClosed=NO;
        NSLog(@"making button");
        NSButton *btn=[NSButton buttonWithTitle:@"OK" target:nil action:nil];
        btn.frame=NSMakeRect(95,18,130,32);
        btn.keyEquivalent=@"\r";
        [panel.contentView addSubview:btn];
        NSLog(@"making field");
        NSTextField *f=[[NSTextField alloc] initWithFrame:NSMakeRect(20,60,280,24)];
        [panel.contentView addSubview:f];
        NSLog(@"attaching panel");
        [owner beginSheet:panel completionHandler:^(NSModalResponse result) { NSLog(@"OK %ld",(long)result); exit(0); }];
        [panel makeFirstResponder:f];
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW,NSEC_PER_SEC),dispatch_get_main_queue(),^{
          NSLog(@"Panel visible=%d key=%d field=%d",panel.visible,panel.keyWindow,!!f.currentEditor);
          [owner endSheet:panel returnCode:NSModalResponseOK];
        });
        return;
      }
      NSLog(@"Opening NSAlert");
      NSAlert *alert = [[NSAlert alloc] init];
      NSLog(@"setting alert style");
      alert.alertStyle = NSAlertStyleInformational;
      alert.messageText = @"https://example.test says";
      NSLog(@"Adding buttons");
      NSButton *accept = [alert addButtonWithTitle:@"OK"];
      accept.identifier = @"AcceptAnswer";
      NSButton *cancel = [alert addButtonWithTitle:@"Cancel"];
      cancel.identifier = @"CancelAnswer";
      cancel.keyEquivalent = @"\e";
      NSLog(@"Adding checkbox");
      alert.showsSuppressionButton = YES;
      alert.suppressionButton.title = @"Prevent this page from asking again";
      NSLog(@"Adding input");
      NSTextField *field = [[NSTextField alloc] initWithFrame:NSMakeRect(0,0,280,24)];
      field.identifier = @"ArcSiteResponse";
      field.stringValue = @"Roma";
      field.target = accept;
      field.action = @selector(performClick:);
      alert.informativeText = @"Where to next?";
      NSLog(@"Adding accessory");
      alert.accessoryView = field;
      NSLog(@"Getting window");
      alert.window.initialFirstResponder = field;
      NSLog(@"Beginning sheet");
      [alert beginSheetModalForWindow:owner completionHandler:^(NSModalResponse result) {
        NSLog(@"response %ld",(long)result);
        exit(result == NSAlertFirstButtonReturn ? 0 : 1);
      }];
      [alert.window makeFirstResponder:field];
      [field selectText:nil];
      NSLog(@"Sheet requested");
      dispatch_after(dispatch_time(DISPATCH_TIME_NOW, NSEC_PER_SEC*2), dispatch_get_main_queue(), ^{
        NSWindow *sheet = owner.attachedSheet;
        NSLog(@"sheet %@ (alert.window=%@), parent %@, isKey=%d, visible=%d, delegate=%@, responder=%@, OK=%@ (%@), cancel=%@, quiet=%@",
          sheet.class, alert.window.class, sheet.sheetParent.class, sheet.keyWindow, sheet.visible, [sheet.delegate class], [sheet.firstResponder class],
          accept.class,accept.title,cancel.class,alert.suppressionButton.class);
        if (sheet.contentView) listView(sheet.contentView,0);
        NSLog(@"Perform OK");
        [accept performClick:nil];
      });
    });
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 12*NSEC_PER_SEC),dispatch_get_global_queue(DISPATCH_QUEUE_PRIORITY_HIGH,0),^{ NSLog(@"Timed out"); exit(2); });
    [NSApp run];
  }
  return 3;
}
