import Foundation
import Testing

@testable import SwiftUIIntelligence

private func textDocument(_ text: String) -> Data {
  Data("{\"version\":1,\"root\":{\"id\":\"answer\",\"type\":\"text\",\"text\":\"\(text)\"},\"floatingActions\":[]}".utf8)
}
private let unknownComponent = Data(#"{"version":1,"root":{"id":"r","type":"swift","code":"print(1)"},"floatingActions":[]}"#.utf8)
private let emptyList = Data(#"{"version":1,"root":{"id":"r","type":"list","items":[]},"floatingActions":[]}"#.utf8)

private actor RepairingProvider: DocumentRepairProvider {
  enum Output: Sendable { case json(Data), failure(String) }
  private var outputs: [Output]
  private var repairs: [DocumentRepairRequest] = []

  init(_ outputs: [Output]) { self.outputs = outputs }

  func generate(_ request: DocumentGenerationRequest) async throws -> Data { try next() }

  func repair(_ repair: DocumentRepairRequest) async throws -> Data {
    repairs.append(repair)
    return try next()
  }

  private func next() throws -> Data {
    guard !outputs.isEmpty else { throw UIError("Fixture exhausted") }
    switch outputs.removeFirst() {
    case .json(let data): return data
    case .failure(let message): throw UIError(message)
    }
  }

  func recordedRepairs() -> [DocumentRepairRequest] { repairs }
}

/// Holds the repair call open until the test releases it.
private actor GatedRepairProvider: DocumentRepairProvider {
  private var entered: CheckedContinuation<Void, Never>?
  private var held: CheckedContinuation<Data, any Error>?
  private var isHeld = false

  func generate(_ request: DocumentGenerationRequest) async throws -> Data { unknownComponent }

  func repair(_ repair: DocumentRepairRequest) async throws -> Data {
    isHeld = true
    entered?.resume()
    entered = nil
    return try await withCheckedThrowingContinuation { held = $0 }
  }

  func waitUntilRepairIsHeld() async {
    if isHeld { return }
    await withCheckedContinuation { entered = $0 }
  }

  func release(_ data: Data) {
    held?.resume(returning: data)
    held = nil
  }
}

private actor PlainProvider: DocumentGenerationProvider {
  private var calls = 0
  func generate(_ request: DocumentGenerationRequest) async throws -> Data {
    calls += 1
    return unknownComponent
  }
  func callCount() -> Int { calls }
}

@Suite struct DocumentRepairTests {
  // Given a rejected output and a repair-capable provider, when the provider corrects it, then
  // the corrected document commits and the rejected bytes never enter the conversation history.
  @Test @MainActor func repairCorrectsARejectedDocumentWithoutEnteringHistory() async throws {
    let provider = RepairingProvider([.json(unknownComponent), .json(textDocument("Corrected"))])
    let session = DocumentChatSession(provider: provider, timeout: nil)
    await session.send("Plan")
    #expect(session.phase == .ready && session.revision == 1)
    #expect(session.document?.root.text == "Corrected")
    #expect(session.messages.map(\.role) == [.user, .assistant])
    #expect(session.messages.last?.content.contains("Corrected") == true)
    #expect(!session.messages.contains { $0.content.contains("swift") })
    let repairs = await provider.recordedRepairs()
    #expect(repairs.count == 1)
    #expect(repairs[0].rejectedOutput == unknownComponent)
    #expect(repairs[0].validationError.contains("Unknown component"))
    #expect(repairs[0].round == 1)
    #expect(repairs[0].request.messages.map(\.role) == [.user])
  }

  // Given a provider that keeps returning rejected output, when the round limit is reached,
  // then the request fails with the latest rejection and a manual retry still works.
  @Test @MainActor func repairStopsAtTheConfiguredRoundLimit() async throws {
    let provider = RepairingProvider([
      .json(unknownComponent), .json(emptyList), .json(unknownComponent), .json(textDocument("Allowed")),
    ])
    let session = DocumentChatSession(provider: provider, timeout: nil, repairRounds: 2)
    await session.send("Plan")
    #expect(session.phase == .failed && session.failureKind == .invalidDocument && session.canRetry)
    #expect(session.document == nil && session.revision == 0)
    #expect(session.errorMessage?.contains("Unknown component") == true)
    let repairs = await provider.recordedRepairs()
    #expect(repairs.map(\.round) == [1, 2])
    #expect(repairs[0].rejectedOutput == unknownComponent)
    #expect(repairs[1].rejectedOutput == emptyList)
    #expect(repairs[1].validationError.contains("List"))
    await session.retry()
    #expect(session.phase == .ready && session.document?.root.text == "Allowed" && session.revision == 1)
    #expect(session.messages.map(\.role) == [.user, .assistant])
  }

  // Given a repair call that cannot run, when it fails, then the original rejection stands.
  @Test @MainActor func failedRepairCallKeepsTheOriginalRejection() async {
    let provider = RepairingProvider([.json(unknownComponent), .failure("Endpoint unavailable")])
    let session = DocumentChatSession(provider: provider, timeout: nil)
    await session.send("Plan")
    #expect(session.phase == .failed && session.failureKind == .invalidDocument && session.canRetry)
    let message = session.errorMessage ?? ""
    #expect(message.contains("Unknown component"))
    #expect(message.contains("Automatic repair could not run"))
    #expect(message.contains("Endpoint unavailable"))
  }

  // Given zero rounds, when an output is rejected, then no repair call is made.
  @Test @MainActor func zeroRepairRoundsDisableRepair() async {
    let provider = RepairingProvider([.json(unknownComponent), .json(textDocument("Corrected"))])
    let session = DocumentChatSession(provider: provider, timeout: nil, repairRounds: 0)
    await session.send("Plan")
    #expect(session.phase == .failed && session.failureKind == .invalidDocument)
    #expect(await provider.recordedRepairs().isEmpty)
  }

  // Given a host final gate that rejects the first output, when repair runs, then the gate
  // checks the repaired document too.
  @Test @MainActor func finalGateRejectionIsRepairable() async {
    let provider = RepairingProvider([.json(textDocument("Rejected")), .json(textDocument("Allowed"))])
    let session = DocumentChatSession(provider: provider, timeout: nil)
    let policy = DocumentValidationPolicy(finalValidation: { document in
      guard document.root.text == "Allowed" else { throw UIError("Final gate rejected") }
    })
    await session.send("Plan", validation: policy)
    #expect(session.phase == .ready && session.document?.root.text == "Allowed")
    #expect(await provider.recordedRepairs().first?.validationError == "Final gate rejected")
  }

  // Given a session cancelled during repair, when the repair later returns a valid document,
  // then nothing commits.
  @Test @MainActor func cancelledRepairCannotCommit() async {
    let provider = GatedRepairProvider()
    let session = DocumentChatSession(provider: provider, timeout: nil)
    let work = Task { await session.send("Plan") }
    await provider.waitUntilRepairIsHeld()
    session.cancel()
    await provider.release(textDocument("Late"))
    await work.value
    #expect(session.document == nil && session.documentJSON == nil && session.revision == 0)
    #expect(session.messages.map(\.role) == [.user])
    #expect(session.phase == .idle)
  }

  // Given a session that times out during repair, when a provider that ignores cancellation
  // later returns a valid document, then the timeout stands and nothing commits.
  @Test @MainActor func timedOutRepairCannotCommit() async {
    let provider = GatedRepairProvider()
    let session = DocumentChatSession(provider: provider, timeout: .milliseconds(50))
    let work = Task { await session.send("Plan") }
    await provider.waitUntilRepairIsHeld()
    try? await Task.sleep(for: .milliseconds(200))
    #expect(session.phase == .failed && session.failureKind == .provider)
    await provider.release(textDocument("Late"))
    await work.value
    #expect(session.document == nil && session.documentJSON == nil && session.revision == 0)
    #expect(session.messages.map(\.role) == [.user])
    #expect(session.errorMessage?.contains("timed out") == true)
  }

  // Given a provider without repair support, when its output is rejected, then it is called once.
  @Test @MainActor func providersWithoutRepairSupportKeepOneAttempt() async {
    let provider = PlainProvider()
    let session = DocumentChatSession(provider: provider, timeout: nil)
    await session.send("Plan")
    #expect(session.phase == .failed && session.failureKind == .invalidDocument)
    #expect(await provider.callCount() == 1)
  }
}
