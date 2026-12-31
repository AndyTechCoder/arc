// Capture only a small test window owned by this process. Render actual
// Core Animation layers on the hosted Mac, including a circular control.
import AppKit
import QuartzCore

guard ProcessInfo.processInfo.environment["GITHUB_ACTIONS"] == "true",
      ProcessInfo.processInfo.environment["RUNNER_ENVIRONMENT"] == "github-hosted",
      let file = CommandLine.arguments.dropFirst().first else { exit(2) }
let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let bounds = NSRect(x: 0, y: 0, width: 663, height: 612)
let window = NSWindow(contentRect: bounds, styleMask: [.borderless], backing: .buffered, defer: false)
window.hasShadow = false
window.backgroundColor = .black
window.isReleasedWhenClosed = false
let canvas = NSView(frame: bounds)
canvas.wantsLayer = true
window.contentView = canvas
let samples: [(CGFloat, CGFloat, CGFloat)] = [(62, 36, 12), (47, 47, 12),
                                             (28, 28, 6), (36, 36, 12), (24, 24, 6)]
CATransaction.begin()
CATransaction.setDisableActions(true)
var offset: CGFloat = 0
for scale: CGFloat in [1, 2, 3] {
    for continuous in [true, false] {
        var left: CGFloat = 4
        for (width, height, radius) in samples {
            let layer = CALayer()
            layer.frame = CGRect(x: left * scale, y: bounds.height - offset - (height + 2) * scale,
                                 width: width * scale, height: height * scale)
            layer.cornerRadius = radius * scale
            layer.cornerCurve = continuous ? .continuous : .circular
            layer.backgroundColor = NSColor.white.cgColor
            canvas.layer!.addSublayer(layer)
            left += width + 4
        }
        if continuous && scale <= 2 {
            // Inside of a 2 pt selection rim on the 47 pt Favorite.
            let inside = CALayer()
            inside.frame = CGRect(x: (left + 2) * scale, y: bounds.height - offset - 47 * scale,
                                  width: 43 * scale, height: 43 * scale)
            inside.cornerRadius = 10 * scale
            inside.cornerCurve = .continuous
            inside.backgroundColor = NSColor.white.cgColor
            canvas.layer!.addSublayer(inside)
        }
        offset += 51 * scale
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
