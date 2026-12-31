// Capture only a small test window owned by this process. Render actual
// Core Animation layers on the hosted Mac, including a circular control.
import AppKit
import QuartzCore

guard ProcessInfo.processInfo.environment["GITHUB_ACTIONS"] == "true",
      ProcessInfo.processInfo.environment["RUNNER_ENVIRONMENT"] == "github-hosted",
      let file = CommandLine.arguments.dropFirst().first else { exit(2) }
let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let bounds = NSRect(x: 0, y: 0, width: 920, height: 738)
let window = NSWindow(contentRect: bounds, styleMask: [.borderless], backing: .buffered, defer: false)
window.hasShadow = false
window.backgroundColor = .black
window.isReleasedWhenClosed = false
let canvas = NSView(frame: bounds)
canvas.wantsLayer = true
window.contentView = canvas
CATransaction.begin()
CATransaction.setDisableActions(true)
var offset: CGFloat = 0
for scale: CGFloat in [1, 2] {
    for row in 0...4 {
        var left: CGFloat = 4
        let widths: [CGFloat] = row == 4 ? [47, 48, 49, 56, 70, 116] : Array(repeating: 47, count: 9)
        for (i,width) in widths.enumerated() {
            let layer = CALayer()
            layer.frame = CGRect(x: (left+2)*scale, y: bounds.height-offset-46*scale,
                                 width:(width-4)*scale, height:43*scale)
            layer.cornerRadius = scale * (row == 4 ? 10 : 9 + CGFloat(i+9*(row/2))/4)
            layer.cornerCurve = row % 2 == 0 ? .continuous : .circular
            layer.backgroundColor = NSColor.white.cgColor
            canvas.layer!.addSublayer(layer)
            left += width + 2
        }
        offset += 49 * scale
    }
}
CATransaction.commit()
window.center()
window.orderFrontRegardless()
window.display()
CATransaction.flush()
RunLoop.main.run(until: Date(timeIntervalSinceNow: 0.5))
guard window.isVisible && window.windowNumber > 0 else { exit(1) }
let capture = Process()
capture.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
capture.arguments = ["-x", "-o", "-l", String(window.windowNumber), file]
try capture.run()
capture.waitUntilExit()
window.orderOut(nil)
exit(capture.terminationStatus)
