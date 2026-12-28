import Foundation
import Testing
@testable import SwiftUIIntelligence

@Suite struct InterfaceLineTests {
  private func decode(_ json: String) throws -> InterfaceLine {
    try JSONDecoder().decode(InterfaceLine.self, from: Data(json.utf8))
  }

  @Test func decodesEachLineKind() throws {
    #expect(try decode(#"{"line":"text","text":"Hello"}"#) == .text("Hello"))
    #expect(try decode(#"{"line":"heading","text":"Title"}"#) == .heading("Title"))
    #expect(try decode(#"{"line":"cells","cells":["a","b"]}"#) == .cells(["a", "b"], isHeading: false))
    #expect(try decode(#"{"line":"cells","cells":["a","b"],"isHeading":true}"#) == .cells(["a", "b"], isHeading: true))
    #expect(try decode(#"{"line":"end"}"#) == .end)
    #expect(
      try decode(#"{"line":"meter","label":"Progress","value":"3/4","share":0.75}"#)
        == .meter(label: "Progress", value: "3/4", share: 0.75))
    #expect(try decode(#"{"line":"mark","label":"Done","isOn":true}"#) == .mark(label: "Done", isOn: true))
  }

  @Test func meterSharesAreClamped() throws {
    #expect(
      try decode(#"{"line":"meter","label":"x","value":"1","share":4}"#)
        == .meter(label: "x", value: "1", share: 1))
    #expect(
      try decode(#"{"line":"meter","label":"x","value":"1","share":-2}"#)
        == .meter(label: "x", value: "1", share: 0))
  }

  @Test func unknownLineKindsAreRejected() {
    #expect(throws: DecodingError.self) {
      try decode(#"{"line":"video","text":"x"}"#)
    }
  }
}
