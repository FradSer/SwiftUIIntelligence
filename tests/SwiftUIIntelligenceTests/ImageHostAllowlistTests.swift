import Foundation
import SwiftUI
import Synchronization
import Testing

@testable import SwiftUIIntelligence

private let imageBytes = Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00])

/// Answers one canned response per host and records every host that was contacted.
private final class ImageStubProtocol: URLProtocol, @unchecked Sendable {
  struct Stub: Sendable {
    let status: Int
    let headers: [String: String]
    let body: Data
    static func image(status: Int = 200) -> Stub {
      Stub(status: status, headers: ["Content-Type": "image/png"], body: imageBytes)
    }
    static func redirect(to location: String) -> Stub {
      Stub(status: 302, headers: ["Location": location], body: Data())
    }
  }

  private static let stubs = Mutex<[String: Stub]>([:])
  private static let contacted = Mutex<[String]>([])

  static func install(_ stubs: [String: Stub]) {
    self.stubs.withLock { $0 = stubs }
    contacted.withLock { $0 = [] }
  }

  static func hostsContacted() -> [String] { contacted.withLock { $0 } }

  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

  override func startLoading() {
    let host = request.url?.host ?? ""
    Self.contacted.withLock { $0.append(host) }
    guard let stub = Self.stubs.withLock({ $0[host] }), let url = request.url else {
      client?.urlProtocol(self, didFailWithError: URLError(.unsupportedURL))
      return
    }
    let response = HTTPURLResponse(url: url, statusCode: stub.status, httpVersion: "HTTP/1.1", headerFields: stub.headers)!
    // A custom protocol has to report the redirect itself; otherwise the session treats the
    // 3xx as the final response and never consults the task delegate.
    if (300...399).contains(stub.status), let location = stub.headers["Location"], let target = URL(string: location) {
      client?.urlProtocol(self, wasRedirectedTo: URLRequest(url: target), redirectResponse: response)
    }
    client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
    client?.urlProtocol(self, didLoad: stub.body)
    client?.urlProtocolDidFinishLoading(self)
  }

  override func stopLoading() {}
}

private func stubSession() -> URLSession {
  let configuration = URLSessionConfiguration.ephemeral
  configuration.protocolClasses = [ImageStubProtocol.self]
  return URLSession(configuration: configuration)
}

private func url(_ string: String) throws -> URL {
  try #require(URL(string: string))
}

@Suite(.serialized) struct ImageHostAllowlistTests {
  // Given a model-written URL, when the allowlist is checked, then only an exact, approved
  // host over http or https passes. Nothing else reaches the network.
  @Test(arguments: [
    ("https://images.example.com/a.png", true),
    ("http://images.example.com/a.png", true),
    ("HTTPS://Images.Example.COM/a.png", true),
    ("https://images.example.com:8443/a.png", true),
    ("https://images.example.com/a.png?next=https://evil.example", true),
    ("https://evil.example/a.png", false),
    ("https://cdn.images.example.com/a.png", false),
    ("https://images.example.com.evil.example/a.png", false),
    ("https://images.example.com@evil.example/a.png", false),
    ("file:///etc/passwd", false),
    ("data:image/png;base64,AAAA", false),
    ("javascript:alert(1)", false),
    ("/relative/path.png", false),
    ("https:///a.png", false),
    ("", false),
  ]) func allowlistMatchesTheExactHost(url: String, expected: Bool) {
    let allowlist: ImageHostAllowlist = ["Images.Example.com"]
    #expect(allowlist.allows(URL(string: url)) == expected)
  }

  @Test func anEmptyAllowlistApprovesNothing() {
    #expect(!ImageHostAllowlist().allows(URL(string: "https://images.example.com/a.png")))
    #expect(!ImageHostAllowlist([]).allows(URL(string: "https://images.example.com/a.png")))
    #expect(!ImageHostAllowlist([""]).allows(URL(string: "https://images.example.com/a.png")))
    #expect(ImageHostAllowlist(["a.example", "b.example"]) == ImageHostAllowlist(["b.example", "a.example"]))
  }

  // Given an approved host, when the loader runs, then it returns the response body.
  @Test func approvedHostReturnsTheBody() async throws {
    ImageStubProtocol.install(["images.example.com": .image()])
    let data = try await ImageLoader(allowlist: ["images.example.com"]).load(try url("https://images.example.com/a.png"), session: stubSession())
    #expect(data == imageBytes)
    #expect(ImageStubProtocol.hostsContacted() == ["images.example.com"])
  }

  // Given a host that is not approved, when the loader runs, then no request is made.
  @Test func unapprovedHostIsNeverContacted() async throws {
    ImageStubProtocol.install(["evil.example": .image()])
    await #expect(throws: UIError.self) {
      try await ImageLoader(allowlist: ["images.example.com"]).load(try url("https://evil.example/a.png"), session: stubSession())
    }
    await #expect(throws: UIError.self) {
      try await ImageLoader(allowlist: []).load(try url("https://images.example.com/a.png"), session: stubSession())
    }
    #expect(ImageStubProtocol.hostsContacted().isEmpty)
  }

  // Given an approved host that redirects to a host outside the allowlist, when the loader
  // runs, then the redirect is refused and the second host is never contacted.
  @Test func redirectToAnUnapprovedHostIsRefused() async throws {
    ImageStubProtocol.install([
      "images.example.com": .redirect(to: "https://evil.example/a.png"),
      "evil.example": .image(),
    ])
    await #expect(throws: UIError.self) {
      try await ImageLoader(allowlist: ["images.example.com"]).load(try url("https://images.example.com/a.png"), session: stubSession())
    }
    #expect(ImageStubProtocol.hostsContacted() == ["images.example.com"])
  }

  // Given an approved host that redirects to another approved host, when the loader runs,
  // then the redirect is followed.
  @Test func redirectToAnApprovedHostIsFollowed() async throws {
    ImageStubProtocol.install([
      "images.example.com": .redirect(to: "https://cdn.example.com/a.png"),
      "cdn.example.com": .image(),
    ])
    let data = try await ImageLoader(allowlist: ["images.example.com", "cdn.example.com"])
      .load(try url("https://images.example.com/a.png"), session: stubSession())
    #expect(data == imageBytes)
    #expect(ImageStubProtocol.hostsContacted() == ["images.example.com", "cdn.example.com"])
  }

  // Given a failed or oversized response, when the loader runs, then it returns no body.
  @Test func failedAndOversizedResponsesAreRejected() async throws {
    ImageStubProtocol.install(["images.example.com": .image(status: 404)])
    await #expect(throws: UIError.self) {
      try await ImageLoader(allowlist: ["images.example.com"]).load(try url("https://images.example.com/a.png"), session: stubSession())
    }
    ImageStubProtocol.install(["images.example.com": .image()])
    await #expect(throws: UIError.self) {
      try await ImageLoader(allowlist: ["images.example.com"], maximumBytes: imageBytes.count - 1)
        .load(try url("https://images.example.com/a.png"), session: stubSession())
    }
    let data = try await ImageLoader(allowlist: ["images.example.com"], maximumBytes: imageBytes.count)
      .load(try url("https://images.example.com/a.png"), session: stubSession())
    #expect(data == imageBytes)
  }

  // Given the public views, when a host supplies an allowlist, then both renderer entry points
  // accept it. This test does not establish rendering or network behavior of the view.
  @Test @MainActor func publicViewsAcceptAnAllowlist() throws {
    let document = try UIDocument.decode(
      Data(#"{"version":1,"root":{"id":"img","type":"image","url":"https://images.example.com/a.png","alt":"Facade"}}"#.utf8),
      registeredActions: [])
    func requireView<V: View>(_ view: V) {}
    requireView(SwiftUIIntelligenceView(document: document, actions: ActionRegistry([:])))
    requireView(SwiftUIIntelligenceView(document: document, actions: ActionRegistry([:]), allowedImageHosts: ["images.example.com"]))
    requireView(SwiftUIIntelligenceView(data: Data(#"{"version":1,"root":{"id":"img","type":"image"}}"#.utf8), actions: ActionRegistry([:]), allowedImageHosts: []))
    requireView(GeneratedDocumentView(provider: ChatResponseProvider { _ in "" }, allowedImageHosts: ["images.example.com"]))
  }
}
