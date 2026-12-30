import AppKit

let outputDirectory = CommandLine.arguments[1]
for size in [64, 256] {
    let image = NSImage(size: NSSize(width: size, height: size))
    image.lockFocus()
    let scale = CGFloat(size) / 256
    let transform = NSAffineTransform()
    transform.scale(by: scale)
    transform.concat()
    NSColor.clear.setFill()
    NSRect(x: 0, y: 0, width: 256, height: 256).fill()
    NSColor(calibratedRed: 0.07, green: 0.12, blue: 0.21, alpha: 1).setFill()
    NSBezierPath(roundedRect: NSRect(x: 4, y: 4, width: 248, height: 248), xRadius: 54, yRadius: 54).fill()
    NSColor(calibratedRed: 0.36, green: 0.65, blue: 0.98, alpha: 1).setFill()
    let folder = NSBezierPath()
    folder.move(to: NSPoint(x: 30, y: 70))
    folder.line(to: NSPoint(x: 30, y: 171))
    folder.curve(to: NSPoint(x: 43, y: 184), controlPoint1: NSPoint(x: 30, y: 178), controlPoint2: NSPoint(x: 36, y: 184))
    folder.line(to: NSPoint(x: 92, y: 184))
    folder.line(to: NSPoint(x: 107, y: 169))
    folder.line(to: NSPoint(x: 212, y: 169))
    folder.curve(to: NSPoint(x: 226, y: 155), controlPoint1: NSPoint(x: 220, y: 169), controlPoint2: NSPoint(x: 226, y: 163))
    folder.line(to: NSPoint(x: 226, y: 70))
    folder.curve(to: NSPoint(x: 211, y: 55), controlPoint1: NSPoint(x: 226, y: 62), controlPoint2: NSPoint(x: 219, y: 55))
    folder.line(to: NSPoint(x: 45, y: 55))
    folder.curve(to: NSPoint(x: 30, y: 70), controlPoint1: NSPoint(x: 37, y: 55), controlPoint2: NSPoint(x: 30, y: 62))
    folder.close(); folder.fill()
    NSColor(calibratedRed: 0.15, green: 0.36, blue: 0.80, alpha: 1).setFill()
    NSBezierPath(roundedRect: NSRect(x: 36, y: 61, width: 184, height: 96), xRadius: 12, yRadius: 12).fill()
    NSColor(calibratedRed: 0.89, green: 0.95, blue: 1, alpha: 1).setFill()
    NSBezierPath(roundedRect: NSRect(x: 122, y: 76, width: 12, height: 66), xRadius: 6, yRadius: 6).fill()
    for x in [CGFloat(52), CGFloat(145)] {
        for y in [CGFloat(125), CGFloat(106), CGFloat(87)] {
            NSBezierPath(roundedRect: NSRect(x: x, y: y, width: 58, height: 6), xRadius: 3, yRadius: 3).fill()
        }
    }
    image.unlockFocus()
    guard let tiff = image.tiffRepresentation, let bitmap = NSBitmapImageRep(data: tiff), let png = bitmap.representation(using: .png, properties: [:]) else { fatalError("Cannot render icon") }
    let name = size == 64 ? "PACKAGE_ICON.PNG" : "PACKAGE_ICON_256.PNG"
    try png.write(to: URL(fileURLWithPath: outputDirectory).appendingPathComponent(name))
}
