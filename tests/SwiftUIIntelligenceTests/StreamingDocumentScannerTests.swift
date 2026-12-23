import Foundation
import Testing

@testable import SwiftUIIntelligence

private let streamDocument = #"{"version":1,"state":[{"id":"name","kind":"text","value":"Ada"}],"root":{"id":"root","type":"vstack","spacing":12,"children":[{"id":"intro","type":"text","text":"Hello \"world\" { } [ ] \\","style":"body"},{"id":"items","type":"list","items":["One","Two"]},{"id":"table","type":"table","columns":["A","B"],"rows":[["1","2"]]}]},"floatingActions":[]}"#

private let introElement = #"{"id":"intro","type":"text","text":"Hello \"world\" { } [ ] \\","style":"body"}"#

@Suite struct StreamingDocumentScannerTests {
  // Given a complete document, when scanned, then every root child and declaration is a
  // complete range, and each envelope decodes on its own with the same declarations.
  @Test func completeDocumentReportsEveryRootChildAndDeclaration() throws {
    let data = Data(streamDocument.utf8)
    let scan = StreamingDocumentScanner().scan(data)
    #expect(scan.isComplete)
    #expect(scan.elements.count == 3)
    #expect(scan.declarations.keys.sorted() == ["state"])

    var emitter = StreamingDocumentScanner.Emitter(declarationKeys: ["state"])
    let frames = emitter.consume(data)
    #expect(frames.count == 3)
    let documents = try frames.map { try UIDocument.decode($0, registeredActions: []) }
    #expect(documents.map(\.root.id) == ["intro", "items", "table"])
    #expect(documents.allSatisfy { $0.state.map(\.id) == ["name"] })
    #expect(documents[0].root.text == #"Hello "world" { } [ ] \"#)
    // A monotonic stream never repeats a component.
    #expect(emitter.consume(data).isEmpty)
  }

  // Given any prefix of a valid document, when scanned, then nothing throws, every reported
  // range is a complete JSON object inside that prefix, and earlier ranges never move.
  @Test func everyPrefixReportsOnlyCompleteStableValues() throws {
    let data = Data(streamDocument.utf8)
    var previous = StreamingDocumentScanner.Scan(elements: [], declarations: [:], isComplete: false)
    for length in 0...data.count {
      let prefix = Data(data.prefix(length))
      let scan = StreamingDocumentScanner().scan(prefix)
      #expect(scan.elements.count >= previous.elements.count)
      for (index, range) in scan.elements.enumerated() {
        #expect(range.upperBound <= length)
        if index < previous.elements.count { #expect(range == previous.elements[index]) }
        #expect(throws: Never.self) { try JSONSerialization.jsonObject(with: Data(prefix[range])) }
      }
      #expect(scan.isComplete == (length == data.count))
      previous = scan
    }
    #expect(previous.elements.count == 3)
  }

  // Given a stream cut inside braces, quotes and escapes, when scanned, then the component
  // appears at the byte after its own closing brace and not before.
  @Test func aComponentAppearsOnlyAfterItsClosingByte() throws {
    let data = Data(streamDocument.utf8)
    let end = try #require(data.range(of: Data(introElement.utf8))?.upperBound)
    #expect(StreamingDocumentScanner().scan(Data(data.prefix(end - 1))).elements.isEmpty)
    #expect(StreamingDocumentScanner().scan(Data(data.prefix(end))).elements.count == 1)
  }

  // Given a declaration that is still being written, when components are complete, then no
  // frame is emitted until the declaration closes or the document closes.
  @Test func framesWaitForIncompleteDeclarations() throws {
    let data = Data(streamDocument.utf8)
    let stateEnd = try #require(data.range(of: Data(#""value":"Ada"}]"#.utf8))?.upperBound)
    var gated = StreamingDocumentScanner.Emitter(declarationKeys: ["state"])
    #expect(gated.consume(Data(data.prefix(stateEnd - 1))).isEmpty)
    // The declaration is complete, but no component is.
    #expect(gated.consume(Data(data.prefix(stateEnd))).isEmpty)
    #expect(gated.consume(data).count == 3)

    let late = Data(#"{"version":1,"root":{"id":"root","type":"vstack","children":[{"id":"a","type":"text","text":"A"}]},"floatingActions":[],"state":[{"id":"name","kind":"text","value":"Ada"}]}"#.utf8)
    let rootEnd = try #require(late.range(of: Data(#"},"floatingActions""#.utf8))?.lowerBound)
    var waiting = StreamingDocumentScanner.Emitter(declarationKeys: ["state"])
    #expect(waiting.consume(Data(late.prefix(rootEnd))).isEmpty)
    let frames = waiting.consume(late)
    #expect(frames.count == 1)
    #expect(try UIDocument.decode(frames[0], registeredActions: []).state.map(\.id) == ["name"])
  }

  // Given a root that is itself a component, when closed, then it is the single element.
  @Test func aRootWithoutChildrenIsOneComponent() throws {
    let data = Data(#"{"version":1,"root":{"id":"only","type":"metric","label":"L","value":"1","detail":"","icon":"info"},"floatingActions":[]}"#.utf8)
    var emitter = StreamingDocumentScanner.Emitter(declarationKeys: [])
    let frames = emitter.consume(data)
    #expect(frames.count == 1)
    #expect(try UIDocument.decode(frames[0], registeredActions: []).root.id == "only")
  }

  // Given a guided-generation state object, when the emitter reshapes it, then the frame
  // carries the same declarations in the public array form.
  @Test func declarationsCanBeReshapedWithoutChangingContent() throws {
    let native = Data(#"{"version":1,"state":{"state_1":{"id":"state_1","kind":"text","value":"Ada"},"state_2":{"id":"state_2","kind":"number","value":2}},"root":{"id":"root","type":"vstack","children":[{"id":"a","type":"text","text":"A","binding":"state_1"}]},"floatingActions":[]}"#.utf8)
    var emitter = StreamingDocumentScanner.Emitter(declarationKeys: ["state"], adapting: { _, data in
      let object = try #require(JSONSerialization.jsonObject(with: data) as? [String: Any])
      return try JSONSerialization.data(withJSONObject: object.keys.sorted().map { object[$0]! })
    })
    let frames = emitter.consume(native)
    #expect(frames.count == 1)
    #expect(try UIDocument.decode(frames[0], registeredActions: []).state.map(\.id) == ["state_1", "state_2"])
  }

  // Given multi-byte text, when cut at every byte, then a component is still reported only
  // after its closing byte, and the reported bytes are valid JSON.
  @Test func multiByteTextIsCutSafelyAtEveryByte() throws {
    let data = Data(#"{"version":1,"root":{"id":"root","type":"vstack","children":[{"id":"a","type":"text","text":"上海天气 🌤️ {ok}","style":"body"},{"id":"b","type":"callout","text":"Résumé — 100%","tone":"note"}]},"floatingActions":[]}"#.utf8)
    for length in 0...data.count {
      let prefix = Data(data.prefix(length))
      let scan = StreamingDocumentScanner().scan(prefix)
      #expect(scan.elements.count <= 2)
      for range in scan.elements {
        #expect(throws: Never.self) { try JSONSerialization.jsonObject(with: Data(prefix[range])) }
      }
    }
    var emitter = StreamingDocumentScanner.Emitter(declarationKeys: [])
    #expect(emitter.consume(data).count == 2)
  }

  // Given a stream that shrinks, when the emitter sees it, then it treats it as a new stream
  // instead of slicing offsets that belong to the previous one.
  @Test func aShrinkingStreamStartsOver() throws {
    var emitter = StreamingDocumentScanner.Emitter(declarationKeys: [])
    #expect(emitter.consume(Data(streamDocument.utf8)).count == 3)
    let shorter = Data(#"{"version":1,"root":{"id":"root","type":"vstack","children":[{"id":"only","type":"text","text":"New"}]},"floatingActions":[]}"#.utf8)
    let frames = emitter.consume(shorter)
    #expect(frames.count == 1)
    #expect(try UIDocument.decode(frames[0], registeredActions: []).root.id == "only")
    #expect(emitter.consume(shorter).isEmpty)
  }

  // Given arbitrary bytes, when scanned, then nothing throws and no reported range is invalid.
  @Test func arbitraryBytesNeverReportAnInvalidValue() {
    var seed: UInt64 = 0x9E37_79B9_7F4A_7C15
    func next() -> UInt64 {
      seed ^= seed << 13
      seed ^= seed >> 7
      seed ^= seed << 17
      return seed
    }
    let alphabet = Array("{}[]\",: \n0123456789abcdefrootchildrenstate".utf8)
    let scanner = StreamingDocumentScanner()
    for _ in 0..<4_000 {
      let bytes = (0..<Int(next() % 160)).map { _ in alphabet[Int(next() % UInt64(alphabet.count))] }
      let data = Data(bytes)
      for range in scanner.scan(data).elements {
        #expect(throws: Never.self) { try JSONSerialization.jsonObject(with: Data(data[range])) }
      }
    }
  }
}
