import Foundation

/// One rejected document output and the validation message that rejected it.
public struct DocumentRepairRequest: Sendable {
  public let request: DocumentGenerationRequest
  /// The exact bytes the session rejected.
  public let rejectedOutput: Data
  /// The localized message of the check that rejected the output.
  public let validationError: String
  /// 1 for the first repair of one generation, then increasing.
  public let round: Int

  public init(request: DocumentGenerationRequest, rejectedOutput: Data, validationError: String, round: Int) {
    self.request = request
    self.rejectedOutput = rejectedOutput
    self.validationError = validationError
    self.round = round
  }

  /// The follow-up user message. It names the rejection and asks for the whole document again,
  /// because a partial document is never accepted.
  public var message: String {
    """
    The document you returned was rejected by validation: \(validationError)
    Return the complete corrected document as JSON matching the schema. Keep everything else as it was: the same content, layout, facts and IDs. Reply with JSON only, with no explanation and no code fence.
    """
  }
}

/// A provider that can continue the same request after a rejected output.
///
/// The session calls `repair` only after its own validation has rejected a complete output.
/// A repair call is best effort: its result passes the same validation as the first output, and
/// a failed repair call leaves the original rejection standing.
public protocol DocumentRepairProvider: DocumentGenerationProvider {
  func repair(_ repair: DocumentRepairRequest) async throws -> Data
}
