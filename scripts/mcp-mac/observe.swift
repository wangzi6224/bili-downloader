// Observe focus transitions as notifications, and sample on-screen windows owned
// by this exact executable. Other installed copies may have the same bundle ID.
import AppKit
import CoreGraphics

if CommandLine.arguments.count == 4 && CommandLine.arguments[1] == "--open-url" {
    guard let pid = Int32(CommandLine.arguments[2]) else { exit(2) }
    let event = NSAppleEventDescriptor(eventClass: AEEventClass(kInternetEventClass),
        eventID: AEEventID(kAEGetURL), targetDescriptor: NSAppleEventDescriptor(processIdentifier: pid),
        returnID: AEReturnID(kAutoGenerateReturnID), transactionID: AETransactionID(kAnyTransactionID))
    event.setParam(NSAppleEventDescriptor(string: CommandLine.arguments[3]), forKeyword: AEKeyword(keyDirectObject))
    try event.sendEvent(options: .noReply, timeout: 2)
    exit(0)
}

let exe = URL(fileURLWithPath: CommandLine.arguments[1]).resolvingSymlinksInPath().path
func matches(_ app: NSRunningApplication?) -> Bool {
    app?.executableURL?.resolvingSymlinksInPath().path == exe
}
func record(_ message: String) {
    print(message)
    fflush(stdout)
}
let workspace = NSWorkspace.shared
let subscription = workspace.notificationCenter.addObserver(
    forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main
) { event in
    if matches(event.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication) {
        record("focus")
    }
}
var seen = Set<Int>()
let timer = Timer.scheduledTimer(withTimeInterval: 0.025, repeats: true) { _ in
    let pids = Set(workspace.runningApplications.filter(matches).map { Int($0.processIdentifier) })
    if pids.isEmpty { seen.removeAll(); return }
    let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
    let visible = Set(windows.compactMap { w -> Int? in
        guard let pid = w[kCGWindowOwnerPID as String] as? Int, pids.contains(pid),
              w[kCGWindowLayer as String] as? Int == 0,
              let bounds = w[kCGWindowBounds as String] as? [String: CGFloat],
              (bounds["Width"] ?? 0) > 100, (bounds["Height"] ?? 0) > 100 else { return nil }
        return w[kCGWindowNumber as String] as? Int
    })
    for id in visible.subtracting(seen) { record("window \(id)") }
    seen = visible
}
record("ready")
RunLoop.main.run()
