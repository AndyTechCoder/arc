// Optional signed reference check for a fresh macOS CI login. The caller
// verifies the image checksum, code signature, exact title and button first.
// Touch only the initial arrow. Never interact with the following screen.
import AppKit
import CoreGraphics
import ApplicationServices
import Foundation

let args = CommandLine.arguments
guard ProcessInfo.processInfo.environment["GITHUB_ACTIONS"] == "true",
      args.count == 6, let pid = Int32(args[1]), let windowID = UInt32(args[2]),
      let width = Int(args[3]), let height = Int(args[4]),
      width >= 590 && height >= 360,
      let app = NSRunningApplication(processIdentifier: pid),
      app.executableURL?.resolvingSymlinksInPath().path == URL(fileURLWithPath: args[5]).resolvingSymlinksInPath().path,
      let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements],
                                                kCGNullWindowID) as? [[String: Any]],
      let front = windows.first(where:{ ($0[kCGWindowLayer as String] as? Int) == 0 && ($0[kCGWindowOwnerPID as String] as? Int32) == pid }),
      (front[kCGWindowNumber as String] as? UInt32) == windowID,
      let rect = front[kCGWindowBounds as String] as? [String: NSNumber],
      rect["Width"]?.intValue == width, rect["Height"]?.intValue == height,
      let x = rect["X"]?.doubleValue, let y = rect["Y"]?.doubleValue
else {
    print("Welcome window changed. Skipping the additional reference.")
    exit(0)
}
guard CGPreflightPostEventAccess() else {
    print("This CI session cannot send UI events. Keeping the initial welcome only.")
    exit(0)
}
app.activate(options: [])
Thread.sleep(forTimeInterval: 0.4)
guard app.isActive else { exit(0) }
let target = CGPoint(x: x + Double(width) / 2, y: y + Double(height) / 2 + 45)
// Prefer the button's native Accessibility action. A raw event delivered
// directly to a PID can miss SwiftUI's hit testing entirely. If the button
// is not exposed, ask the window server only if this exact Arc window is
// frontmost at the point. No keyboard input or second click.
if AXIsProcessTrusted() {
    let appUI = AXUIElementCreateApplication(pid)
    var hit: AXUIElement?
    if AXUIElementCopyElementAtPosition(appUI, Float(target.x), Float(target.y), &hit) == .success,
       let button = hit {
        var role: CFTypeRef?
        if AXUIElementCopyAttributeValue(button, kAXRoleAttribute as CFString, &role) == .success,
           role as? String == (kAXButtonRole as String),
           AXUIElementPerformAction(button, kAXPressAction as CFString) == .success {
            print("Pressed the initial arrow with Accessibility.")
            exit(0)
        }
    }
}
func insideInitialWindow() -> Bool {
    guard app.isActive,
          let visible = CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements],
                                                    kCGNullWindowID) as? [[String: Any]] else { return false }
    for item in visible {
        guard let layer = item[kCGWindowLayer as String] as? Int, layer >= 0,
              let box = item[kCGWindowBounds as String] as? [String: NSNumber],
              let left = box["X"]?.doubleValue, let top = box["Y"]?.doubleValue,
              let w = box["Width"]?.doubleValue, let h = box["Height"]?.doubleValue,
              CGRect(x: left,y: top,width: w,height: h).contains(target) else { continue }
        return (item[kCGWindowOwnerPID as String] as? Int32) == pid &&
               (item[kCGWindowNumber as String] as? UInt32) == windowID &&
               x == left && y == top && Double(width) == w && Double(height) == h
    }
    return false
}
for type: CGEventType in [.mouseMoved, .leftMouseDown, .leftMouseUp] {
    if type != .leftMouseUp && !insideInitialWindow() {
        print("Frontmost window changed. Skipping the reference click.")
        exit(0)
    }
    guard let event = CGEvent(mouseEventSource: nil, mouseType: type,
                              mouseCursorPosition: target, mouseButton: .left) else { exit(1) }
    event.setIntegerValueField(.mouseEventClickState, value: 1)
    event.post(tap: .cghidEventTap)
    Thread.sleep(forTimeInterval: 0.08)
}
print("Sent one click to Continue on the initial welcome.")
