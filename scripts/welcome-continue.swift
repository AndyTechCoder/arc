// Optional signed reference check for a fresh macOS CI login. The caller
// verifies the image checksum, code signature, exact title and button first.
// Touch only the initial arrow. Never interact with the following screen.
import AppKit
import CoreGraphics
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
for type: CGEventType in [.mouseMoved, .leftMouseDown, .leftMouseUp] {
    guard let event = CGEvent(mouseEventSource: nil, mouseType: type,
                              mouseCursorPosition: target, mouseButton: .left) else { exit(1) }
    event.setIntegerValueField(.mouseEventClickState, value: 1)
    event.postToPid(pid)
    Thread.sleep(forTimeInterval: 0.08)
}
print("Selected Continue on the initial welcome.")
