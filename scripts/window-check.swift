// CI smoke test for the native, packaged window. No accessibility or
// automation privileges are required to enumerate the runner's windows.
import AppKit
import CoreGraphics
import Foundation

guard let argument=CommandLine.arguments.dropFirst().first,
      let pid=Int(argument) else { exit(2) }

let motion=NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
fputs("Host Reduce Motion is \(motion).\n",stderr)
let until=Date().addingTimeInterval(45)
repeat {
    let list=CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements], kCGNullWindowID) as? [[String: Any]]
    for window in list ?? [] {
        guard let owner=window[kCGWindowOwnerPID as String] as? Int,
              let layer=window[kCGWindowLayer as String] as? Int,
              layer==0 && owner==pid,
              let number=window[kCGWindowNumber as String] as? Int,
              let box=window[kCGWindowBounds as String] as? [String: Any],
              let width=box["Width"] as? NSNumber,
              let height=box["Height"] as? NSNumber,
              width.intValue>=390 && height.intValue>=260
        else {continue}
        if let x=box["X"] as? NSNumber, let y=box["Y"] as? NSNumber {
            fputs("Window top left is (\(x), \(y)).\n", stderr)
        }
        print(number, width.intValue, height.intValue)
        exit(0)
    }
    Thread.sleep(forTimeInterval:0.2)
} while Date()<until
fputs("No visible native window for the requested process.\n",stderr)
exit(1)
