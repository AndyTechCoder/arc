// Capture only a small test window owned by this process. Render actual
// Core Animation layers on the hosted Mac, including a circular control.
import AppKit
import QuartzCore

guard ProcessInfo.processInfo.environment["GITHUB_ACTIONS"] == "true",
      ProcessInfo.processInfo.environment["RUNNER_ENVIRONMENT"] == "github-hosted",
      let file = CommandLine.arguments.dropFirst().first else { exit(2) }
let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let bounds = NSRect(x: 0, y: 0, width: 920, height: 630)
let window = NSWindow(contentRect: bounds, styleMask: [.borderless], backing: .buffered, defer: false)
window.hasShadow = false
window.backgroundColor = .black
window.isReleasedWhenClosed = false
let canvas = NSView(frame: bounds)
canvas.wantsLayer = true
window.contentView = canvas
let samples: [[(CGFloat, CGFloat, CGFloat, CGFloat)]] = [
   [(212,36,12,0),(219,36,12,0)],
   [(195,36,12,0),(235,36,12,0)],
   [(47,47,12,0),(48,47,12,0),(62,36,12,0),(36,36,12,0),(28,28,6,0),(24,24,6,0),(40,28,6,0),(28,26,6,0),(36,28,6,0)],
   [(47,47,12,2),(48,47,12,2),(49,47,12,2),(56,47,12,2),(96,47,12,2),(116,47,12,2)],
]
CATransaction.begin()
CATransaction.setDisableActions(true)
var offset: CGFloat = 0
for scale: CGFloat in [1, 2] {
    for row in samples {
        var left: CGFloat = 4
        for (width, height, radius, border) in row {
            let layer = CALayer()
            layer.frame = CGRect(x: left * scale, y: bounds.height - offset - (height + 2) * scale,
                                 width: width * scale, height: height * scale)
            layer.cornerRadius = radius * scale
            layer.cornerCurve = .continuous
            layer.backgroundColor = NSColor.white.cgColor
            if border > 0 {
                layer.borderWidth = border * scale
                layer.borderColor = NSColor.black.cgColor
            }
            canvas.layer!.addSublayer(layer)
            left += width + 4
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
