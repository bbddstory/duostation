import AppKit
import Darwin

struct Settings: Decodable {
    let host: String
    let shares: Set<String>
}
let settingsURL = FileManager.default.homeDirectoryForCurrentUser
    .appendingPathComponent("Library/Application Support/DuoStation/media.json")
func loadSettings() -> Settings {
    guard FileManager.default.fileExists(atPath: settingsURL.path) else {
        return Settings(host: "192.168.1.100", shares: ["Dune", "usbshare2"])
    }
    guard let data = try? Data(contentsOf: settingsURL),
          let settings = try? JSONDecoder().decode(Settings.self, from: data),
          !settings.host.isEmpty, !settings.shares.isEmpty else {
        showMessage("Invalid DuoStation media settings. Check " + settingsURL.path)
        exit(1)
    }
    return settings
}
let settings = loadSettings()
let allowedShares = settings.shares
let mediaExtensions: Set<String> = ["mp4","m4v","mov","mkv","avi","webm","mpg","mpeg","ts","m2ts","wmv","mp3","m4a","aac","flac","wav","aiff","aif","ogg","opus"]
let allowedHosts: Set<String> = [settings.host.lowercased()]

func requestParts(_ url: URL, shares: Set<String> = allowedShares) -> (String, [String])? {
    guard let components = URLComponents(url: url, resolvingAgainstBaseURL: false),
          components.scheme == "duostation-open", components.host == "open",
          components.path.isEmpty, components.fragment == nil, components.user == nil,
          components.password == nil, components.port == nil,
          let items = components.queryItems, items.count == 2,
          let share = items.first(where: { $0.name == "share" })?.value,
          let path = items.first(where: { $0.name == "path" })?.value,
          shares.contains(share) else { return nil }
    let parts = path.components(separatedBy: "/")
    guard !parts.isEmpty, parts.allSatisfy({ !$0.isEmpty && $0 != "." && $0 != ".." && !$0.contains("\0") }),
          mediaExtensions.contains((parts.last! as NSString).pathExtension.lowercased()) else { return nil }
    return (share, parts)
}

func isMediaFile(_ file: URL) -> Bool {
    guard mediaExtensions.contains(file.pathExtension.lowercased()),
          let info = try? file.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey]) else { return false }
    return info.isRegularFile == true && info.isSymbolicLink != true
}

func mountedShare(_ share: String) -> URL? {
    guard let volumes = FileManager.default.mountedVolumeURLs(includingResourceValuesForKeys: nil) else { return nil }
    for volume in volumes {
        var info = statfs()
        guard statfs(volume.path, &info) == 0,
              withUnsafePointer(to: &info.f_fstypename, { $0.withMemoryRebound(to: CChar.self, capacity: Int(MFSNAMELEN)) { String(cString: $0) } }) == "smbfs" else { continue }
        let source = withUnsafePointer(to: &info.f_mntfromname) {
            $0.withMemoryRebound(to: CChar.self, capacity: Int(MNAMELEN)) { String(cString: $0) }
        }
        guard let smb = URLComponents(string: "smb:" + source),
              let host = smb.host?.lowercased(), allowedHosts.contains(host),
              smb.percentEncodedPath.trimmingCharacters(in: CharacterSet(charactersIn: "/")).removingPercentEncoding == share else { continue }
        return volume
    }
    return nil
}

func showMessage(_ message: String) {
    let alert = NSAlert()
    alert.messageText = "DuoStation Media Opener"
    alert.informativeText = message
    alert.addButton(withTitle: "OK")
    alert.runModal()
}

final class AppDelegate: NSObject, NSApplicationDelegate {
    var handled = false
    func application(_ application: NSApplication, open urls: [URL]) {
        handled = true
        guard urls.count == 1, let (share, parts) = requestParts(urls[0]) else {
            showMessage("This media request is invalid or unsupported.")
            application.terminate(nil); return
        }
        guard let volume = mountedShare(share) else {
            showMessage("Connect to smb://\(settings.host)/\(share) in Finder, then try again.")
            application.terminate(nil); return
        }
        let base = volume.resolvingSymlinksInPath().standardizedFileURL
        let file = parts.reduce(base) { $0.appendingPathComponent($1) }.resolvingSymlinksInPath().standardizedFileURL
        let baseParts = base.pathComponents

        guard file.pathComponents.starts(with: baseParts), file.pathComponents.count > baseParts.count,
              isMediaFile(file) else {
            showMessage("The media file is unavailable or resolves outside the mounted share.")
            application.terminate(nil); return
        }
        guard let player = NSWorkspace.shared.urlForApplication(toOpen: file) else {
            showMessage("No default application is registered for this file type.")
            application.terminate(nil); return
        }
        NSWorkspace.shared.open([file], withApplicationAt: player, configuration: NSWorkspace.OpenConfiguration()) { _, error in
            DispatchQueue.main.async {
                if let error = error { showMessage("Could not open the file. \(error.localizedDescription)") }
                NSApplication.shared.terminate(nil)
            }
        }
    }
    func applicationDidFinishLaunching(_ notification: Notification) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
            if !self.handled {
                showMessage("Ready. Open a media file in DuoStation after mounting a configured SMB share in Finder.")
                NSApplication.shared.terminate(nil)
            }
        }
    }
}

if CommandLine.arguments.contains("--mount-check") {
    for share in allowedShares.sorted() { print("\(share): \(mountedShare(share) == nil ? "not mounted" : "mounted")") }
} else if CommandLine.arguments.contains("--self-test") {
    assert(requestParts(URL(string: "duostation-open://open?share=Dune&path=Movies%2Fa%20b.mkv")!, shares: ["Dune","usbshare2"])?.1 == ["Movies","a b.mkv"])
    assert(requestParts(URL(string: "duostation-open://open?share=Dune&path=Movies%2Fa%2Bb.mkv")!, shares: ["Dune","usbshare2"])?.1 == ["Movies","a+b.mkv"])
    assert(requestParts(URL(string: "duostation-open://open?share=usbshare2&path=%E9%9B%BB%E5%BD%B1.mp4")!, shares: ["Dune","usbshare2"])?.1 == ["電影.mp4"])
    assert(requestParts(URL(string: "duostation-open://open?share=Dune&path=..%2Fbad.mp4")!, shares: ["Dune","usbshare2"]) == nil)
    assert(requestParts(URL(string: "duostation-open://open?share=other&path=bad.mp4")!, shares: ["Dune","usbshare2"]) == nil)
    assert(requestParts(URL(string: "duostation-open://open?share=Dune&path=bad.txt")!, shares: ["Dune","usbshare2"]) == nil)
    let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: false)
    defer { try? FileManager.default.removeItem(at: dir) }
    let media = dir.appendingPathComponent("test.mp4")
    try Data().write(to: media)
    assert(isMediaFile(media))
    let link = dir.appendingPathComponent("link.mp4")
    try FileManager.default.createSymbolicLink(at: link, withDestinationURL: dir.appendingPathComponent("test.txt"))
    try Data().write(to: dir.appendingPathComponent("test.txt"))
    assert(!isMediaFile(link.resolvingSymlinksInPath()))
    print("Media request validation passed")
} else {
    let app = NSApplication.shared
    let delegate = AppDelegate()
    app.delegate = delegate
    app.setActivationPolicy(.accessory)
    app.run()
}
