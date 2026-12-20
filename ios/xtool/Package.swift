// swift-tools-version: 6.0
// Build metadata only. The entry point and all app logic come from Cargo.
import Foundation
import PackageDescription

let archive = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
    .appendingPathComponent("libsonexo_ios.a").path
let frameworks = ["UIKit", "Foundation", "AVFoundation", "AVFAudio", "MediaPlayer",
                  "CoreMedia", "AudioToolbox", "CoreGraphics", "CoreFoundation",
                  "QuartzCore", "WebKit", "Security", "SafariServices", "CryptoKit", "CoreVideo", "ImageIO", "UniformTypeIdentifiers", "AuthenticationServices", "CoreImage", "Network"]
let libraries = ["objc", "c++", "iconv", "z"]
let link: [LinkerSetting] = [
    .unsafeFlags(["-Xlinker", "-u", "-Xlinker", "_main", "-Xlinker", archive])
] + frameworks.map { .linkedFramework($0) } + libraries.map { .linkedLibrary($0) }

let package = Package(
    name: "iSonexo",
    platforms: [.iOS(.v16)],
    products: [.library(name: "iSonexo", targets: ["RustEntry"])],
    targets: [.target(name: "RustEntry", linkerSettings: link)]
)
