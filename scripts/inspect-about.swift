// Optional visual reference on an empty CI desktop. Only use the About
// command of the exact signed application verified by mac-smoke.sh.
import AppKit
import ApplicationServices
import CoreGraphics
import Foundation

let args = CommandLine.arguments
guard ProcessInfo.processInfo.environment["GITHUB_ACTIONS"] == "true",
      args.count == 4, let pid = Int32(args[1]), let initial = UInt32(args[2]),
      let app = NSRunningApplication(processIdentifier: pid),
      app.bundleIdentifier == "company.thebrowser.Browser",
      app.executableURL?.resolvingSymlinksInPath().path ==
        URL(fileURLWithPath: args[3]).resolvingSymlinksInPath().path else { exit(2) }

func note(_ text: String) {
    fputs(text + "\n",stderr)
}
func finish(_ text: String) -> Never {
    note(text)
    exit(0)
}

guard AXIsProcessTrusted() else { finish("Accessibility is unavailable on this runner.") }
func attribute(_ node: AXUIElement, _ key: String) -> CFTypeRef? {
    var value: CFTypeRef?
    guard AXUIElementCopyAttributeValue(node,key as CFString,&value) == .success else { return nil }
    return value
}
func element(_ node: AXUIElement, _ key: String) -> AXUIElement? {
    guard let item = attribute(node,key), CFGetTypeID(item) == AXUIElementGetTypeID() else { return nil }
    return (item as! AXUIElement)
}
func children(_ node: AXUIElement) -> [AXUIElement] {
    return attribute(node,kAXChildrenAttribute) as? [AXUIElement] ?? []
}
func title(_ node: AXUIElement) -> String {
    return (attribute(node,kAXTitleAttribute) as? String ?? "").trimmingCharacters(in:.whitespacesAndNewlines)
}
func geometry(_ node: AXUIElement) -> CGRect? {
    guard let place = attribute(node,kAXPositionAttribute),
          let size = attribute(node,kAXSizeAttribute),
          CFGetTypeID(place) == AXValueGetTypeID(), CFGetTypeID(size) == AXValueGetTypeID() else { return nil }
    var box = CGRect.zero
    guard AXValueGetValue(place as! AXValue,.cgPoint,&box.origin),
          AXValueGetValue(size as! AXValue,.cgSize,&box.size) else { return nil }
    return box
}
func windows() -> [UInt32:CGRect] {
    var result = [UInt32:CGRect]()
    let visible = CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements],
                                              kCGNullWindowID) as? [[String:Any]]
    for item in visible ?? [] {
        guard (item[kCGWindowOwnerPID as String] as? Int32) == pid,
              let id = item[kCGWindowNumber as String] as? UInt32,
              let box = item[kCGWindowBounds as String] as? [String:NSNumber],
              let x = box["X"], let y = box["Y"], let w = box["Width"], let h = box["Height"]
              else { continue }
        result[id] = CGRect(x:x.doubleValue,y:y.doubleValue,width:w.doubleValue,height:h.doubleValue)
    }
    return result
}
let original = windows()
guard original[initial] != nil else { finish("No initial Arc window.") }
app.activate(options: [])
Thread.sleep(forTimeInterval: 0.4)
let ui = AXUIElementCreateApplication(pid)
guard app.isActive, let bar = element(ui,kAXMenuBarAttribute),
      let arc = children(bar).first(where:{ title($0) == "Arc" }) else {
    finish("No Arc application menu in setup.")
}
guard AXUIElementPerformAction(arc,kAXPressAction as CFString) == .success else {
    finish("Could not display the Arc application menu.")
}
Thread.sleep(forTimeInterval: 0.25)
guard let item = children(arc).flatMap({ children($0) }).first(where: {
    title($0) == "About Arc" && attribute($0,kAXRoleAttribute) as? String == kAXMenuItemRole
}), app.isActive, attribute(item,kAXEnabledAttribute) as? Bool == true,
    AXUIElementPerformAction(item,kAXPressAction as CFString) == .success else {
    finish("About Arc is unavailable during setup.")
}
Thread.sleep(forTimeInterval: 3)
guard app.isActive else { finish("Arc left the foreground.") }
let visible = windows()
let panels = attribute(ui,kAXWindowsAttribute) as? [AXUIElement] ?? []
for (id, box) in visible where box.width > 145 && box.height > 100 {
    note("Arc frame \(box) new=\(original[id] == nil) matchesAX=\(panels.contains { geometry($0) == box })")
}
func isAbout(_ node: AXUIElement, _ depth: Int = 0) -> Bool {
    if depth > 7 { return false }
    let label = (attribute(node,kAXValueAttribute) as? String) ?? ""
    if title(node) == "About Arc" || label.contains("Chromium") || label.contains("open source") {
        return true
    }
    return children(node).prefix(24).contains { isAbout($0,depth+1) }
}
let candidates = visible.filter { id, box in
    original[id] == nil && (170...720).contains(box.width) && (100...720).contains(box.height)
}
let confirmed = panels.filter { isAbout($0) }.compactMap { geometry($0) }
let confirmedWindows = candidates.filter { confirmed.contains($0.value) }
let matches = confirmedWindows.isEmpty ? candidates : confirmedWindows
guard matches.count == 1, let (id, frame) = matches.first else {
    note("Candidates \(candidates.count), with About content \(confirmedWindows.count).")
    finish("No distinct About window.")
}
func describe(_ node: AXUIElement, _ depth: Int) {
    if depth > 7 { return }
    if let role = attribute(node,kAXRoleAttribute) as? String, let box = geometry(node) {
        note("\(role) \(box.offsetBy(dx:-frame.origin.x,dy:-frame.origin.y))")
    }
    for child in children(node).prefix(24) { describe(child,depth + 1) }
}
note("About window \(frame)")
if let about = (attribute(ui,kAXWindowsAttribute) as? [AXUIElement])?.first(where: { geometry($0) == frame }) {
    describe(about,0)
}
if windows()[id] == frame { print(id) }
