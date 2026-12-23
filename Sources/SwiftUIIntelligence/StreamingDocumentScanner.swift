import Foundation

/// Extracts complete JSON values from a cumulative, possibly truncated document stream.
///
/// This is the JSON counterpart of closing a tag: a value is reported only after its closing
/// byte has arrived. The scanner never throws, never repairs, and never reports a range whose
/// bytes are not a complete JSON value. It does not establish document validity; every range
/// still passes `UIDocument.decode` before any view sees it.
public struct StreamingDocumentScanner: Sendable {
  public struct Scan: Sendable, Equatable {
    /// Byte ranges of the complete direct children of the root's `children` array, in stream order.
    /// A root without a `children` array contributes itself as the single element.
    public let elements: [Range<Int>]
    /// Byte ranges of complete top-level values whose key is in `declarationKeys`.
    public let declarations: [String: Range<Int>]
    /// True when the top-level object closed in the scanned bytes.
    public let isComplete: Bool
  }

  /// Top-level keys a component may depend on. A component is emitted only after each expected
  /// key is complete in the stream, or after the whole document has closed.
  public let declarationKeys: Set<String>

  public init(declarationKeys: Set<String> = ["state", "records", "calculations"]) {
    self.declarationKeys = declarationKeys
  }

  /// Scans one cumulative prefix. Keys are compared literally; a key written with escapes is
  /// treated as an ordinary member.
  public func scan(_ data: Data) -> Scan {
    var cursor = Cursor(data)
    var elements: [Range<Int>] = []
    var declarations: [String: Range<Int>] = [:]
    var sawRoot = false
    func result(_ complete: Bool) -> Scan {
      Scan(elements: elements, declarations: declarations, isComplete: complete)
    }

    cursor.skipWhitespace()
    guard cursor.peek == .openBrace else { return result(false) }
    cursor.advance()
    topLevel: while true {
      cursor.skipWhitespace()
      guard let byte = cursor.peek else { return result(false) }
      if byte == .closeBrace { return result(true) }
      guard byte == .quote, let key = cursor.string(), cursor.colon() else { return result(false) }
      if key == "root", !sawRoot {
        sawRoot = true
        cursor.skipWhitespace()
        guard cursor.peek == .openBrace else { return result(false) }
        let rootStart = cursor.index
        cursor.advance()
        var hasChildren = false
        rootMembers: while true {
          cursor.skipWhitespace()
          guard let member = cursor.peek else { return result(false) }
          if member == .closeBrace { cursor.advance(); break }
          guard member == .quote, let rootKey = cursor.string(), cursor.colon() else { return result(false) }
          cursor.skipWhitespace()
          if rootKey == "children", !hasChildren, cursor.peek == .openBracket {
            hasChildren = true
            cursor.advance()
            items: while true {
              cursor.skipWhitespace()
              guard let item = cursor.peek else { return result(false) }
              if item == .closeBracket { cursor.advance(); break }
              let start = cursor.index
              guard cursor.skipValue() else { return result(false) }
              elements.append(start..<cursor.index)
              switch cursor.after(.closeBracket) {
              case .comma: continue
              case .closing: break items
              case .invalid: return result(false)
              }
            }
          } else {
            guard cursor.skipValue() else { return result(false) }
          }
          switch cursor.after(.closeBrace) {
          case .comma: continue
          case .closing: break rootMembers
          case .invalid: return result(false)
          }
        }
        if !hasChildren { elements.append(rootStart..<cursor.index) }
      } else if declarationKeys.contains(key), declarations[key] == nil {
        cursor.skipWhitespace()
        let start = cursor.index
        guard cursor.skipValue() else { return result(false) }
        declarations[key] = start..<cursor.index
      } else {
        guard cursor.skipValue() else { return result(false) }
      }
      switch cursor.after(.closeBrace) {
      case .comma: continue topLevel
      case .closing: return result(true)
      case .invalid: return result(false)
      }
    }
  }

  /// One complete component in a complete document envelope, ready for `UIDocument.decode`.
  public static func envelope(element: Data, declarations: [String: Data] = [:]) -> Data {
    var data = Data(#"{"version":1"#.utf8)
    for key in declarations.keys.sorted() {
      data.append(Data(#","#.utf8))
      data.append(Data(#"""#.utf8))
      data.append(Data(key.utf8))
      data.append(Data(#"":"#.utf8))
      data.append(declarations[key]!)
    }
    data.append(Data(#","root":"#.utf8))
    data.append(element)
    data.append(Data(#","floatingActions":[]}"#.utf8))
    return data
  }

  /// Tracks one monotonic stream and returns only the newly completed component envelopes.
  public struct Emitter: Sendable {
    private let scanner: StreamingDocumentScanner
    private let adapting: @Sendable (String, Data) throws -> Data
    private var emitted = 0

    /// `adapting` reshapes one complete declaration value without changing its content, for
    /// example from a guided-generation object map into the public array form.
    public init(
      declarationKeys: Set<String> = ["state", "records", "calculations"],
      adapting: @escaping @Sendable (String, Data) throws -> Data = { _, data in data }
    ) {
      scanner = StreamingDocumentScanner(declarationKeys: declarationKeys)
      self.adapting = adapting
    }

    /// New envelopes in stream order. Each contains a complete component and the complete
    /// declarations scanned so far. Nothing is returned while an expected declaration is still
    /// incomplete, unless the document has closed.
    public mutating func consume(_ data: Data) -> [Data] {
      let scan = scanner.scan(data)
      guard scan.isComplete || scan.declarations.count == scanner.declarationKeys.count else { return [] }
      // A stream that shrank is a different stream; start over instead of slicing foreign offsets.
      if scan.elements.count < emitted { emitted = 0 }
      guard scan.elements.count > emitted else { return [] }
      var declarations: [String: Data] = [:]
      do {
        for (key, range) in scan.declarations {
          declarations[key] = try adapting(key, Data(data[range]))
        }
      } catch {
        return []
      }
      var frames: [Data] = []
      for range in scan.elements[emitted...] {
        frames.append(StreamingDocumentScanner.envelope(element: Data(data[range]), declarations: declarations))
      }
      emitted = scan.elements.count
      return frames
    }
  }
}

private extension UInt8 {
  static let openBrace: UInt8 = 0x7B
  static let closeBrace: UInt8 = 0x7D
  static let openBracket: UInt8 = 0x5B
  static let closeBracket: UInt8 = 0x5D
  static let quote: UInt8 = 0x22
  static let backslash: UInt8 = 0x5C
  static let colon: UInt8 = 0x3A
  static let comma: UInt8 = 0x2C

  var isJSONWhitespace: Bool { self == 0x20 || self == 0x0A || self == 0x0D || self == 0x09 }
  var isJSONDelimiter: Bool {
    self == .comma || self == .closeBrace || self == .closeBracket || isJSONWhitespace
  }
}

private struct Cursor {
  let bytes: [UInt8]
  var index = 0

  init(_ data: Data) { bytes = [UInt8](data) }

  var peek: UInt8? { index < bytes.count ? bytes[index] : nil }

  mutating func advance() { index += 1 }

  mutating func skipWhitespace() {
    while index < bytes.count, bytes[index].isJSONWhitespace { index += 1 }
  }

  /// Consumes a colon between a key and its value.
  mutating func colon() -> Bool {
    skipWhitespace()
    guard peek == .colon else { return false }
    advance()
    return true
  }

  /// What follows a member or an array item.
  enum After { case comma, closing, invalid }

  /// Consumes the comma or the closing byte that follows a member or an item.
  mutating func after(_ closing: UInt8) -> After {
    skipWhitespace()
    guard let byte = peek else { return .invalid }
    if byte == .comma { advance(); return .comma }
    if byte == closing { advance(); return .closing }
    return .invalid
  }

  /// Consumes one complete string, including both quotes. Escapes are skipped, not decoded.
  mutating func string() -> String? {
    guard peek == .quote else { return nil }
    var cursor = index + 1
    while cursor < bytes.count {
      let byte = bytes[cursor]
      if byte == .backslash { cursor += 2; continue }
      if byte == .quote {
        let value = String(decoding: bytes[(index + 1)..<cursor], as: UTF8.self)
        index = cursor + 1
        return value
      }
      cursor += 1
    }
    return nil
  }

  /// Consumes one complete value. Returns false, leaving the cursor unchanged, when the value
  /// is truncated. A number or literal counts as complete only once a delimiter follows it.
  mutating func skipValue() -> Bool {
    skipWhitespace()
    guard let byte = peek else { return false }
    switch byte {
    case .openBrace, .openBracket:
      var depth = 0
      var cursor = index
      while cursor < bytes.count {
        let current = bytes[cursor]
        if current == .quote {
          cursor += 1
          var closed = false
          while cursor < bytes.count {
            if bytes[cursor] == .backslash { cursor += 2; continue }
            if bytes[cursor] == .quote { closed = true; break }
            cursor += 1
          }
          guard closed else { return false }
          cursor += 1
          continue
        }
        if current == .openBrace || current == .openBracket { depth += 1 }
        else if current == .closeBrace || current == .closeBracket {
          depth -= 1
          if depth == 0 {
            index = cursor + 1
            return true
          }
        }
        cursor += 1
      }
      return false
    case .quote:
      return string() != nil
    default:
      var cursor = index
      while cursor < bytes.count, !bytes[cursor].isJSONDelimiter { cursor += 1 }
      guard cursor < bytes.count else { return false }
      index = cursor
      return true
    }
  }
}
