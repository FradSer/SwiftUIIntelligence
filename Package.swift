// swift-tools-version: 6.2
import PackageDescription

let package = Package(
  name: "SwiftUIIntelligence",
  platforms: [.iOS(.v26), .macOS(.v26)],
  products: [
    .library(name: "SwiftUIIntelligence", targets: ["SwiftUIIntelligence"]),
    .library(name: "SwiftUIIntelligenceViews", targets: ["SwiftUIIntelligenceViews"]),
    .executable(name: "SwiftUIIntelligenceChecks", targets: ["SwiftUIIntelligenceChecks"]),
  ],
  targets: [
    .target(
      name: "SwiftUIIntelligence",
      resources: [.process("Resources")]
    ),
    .target(
      name: "SwiftUIIntelligenceViews",
      dependencies: ["SwiftUIIntelligence"]
    ),
    .executableTarget(
      name: "SwiftUIIntelligenceChecks",
      dependencies: ["SwiftUIIntelligence"]
    ),
    .testTarget(
      name: "SwiftUIIntelligenceTests",
      dependencies: ["SwiftUIIntelligence", "SwiftUIIntelligenceViews"],
      path: "tests/SwiftUIIntelligenceTests"
    ),
  ]
)
