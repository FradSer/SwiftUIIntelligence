import Testing
@testable import SwiftUIIntelligence

@Suite struct InterfaceGuideTests {
  @Test func guideIsBundledWithTheRuntime() {
    #expect(!InterfaceGuide.text.isEmpty)
    #expect(InterfaceGuide.text.contains("Markdown"))
    #expect(InterfaceGuide.text.contains("useState"))
    #expect(!InterfaceGuide.text.hasPrefix("\n"))
    #expect(!InterfaceGuide.text.hasSuffix("\n"))
  }
}
