import Foundation
import Testing
@testable import SwiftUIIntelligence

@Suite struct InterfaceDocumentTests {
  @Test func decodesVersionThreeProgramAndImages() throws {
    let json = """
      {"version":3,"program":"($)=>[]","images":{"a pier":{"url":"https://example.com/a.jpg","title":"Pier"}}}
      """
    let document = try JSONDecoder().decode(InterfaceDocument.self, from: Data(json.utf8))
    #expect(document.program == "($)=>[]")
    #expect(document.images["a pier"] == .init(url: "https://example.com/a.jpg", title: "Pier"))
  }

  @Test func otherVersionsLoseOnlyTheProgram() throws {
    let examples = [
      #"{"version":2,"program":"($)=>[]"}"#,
      #"{"version":4,"program":"($)=>[]"}"#,
      "{}",
      "[]",
      "3",
      #"{"version":3,"program":7}"#,
      #"{"version":"3","program":"($)=>[]"}"#,
    ]
    for json in examples {
      let document = try JSONDecoder().decode(InterfaceDocument.self, from: Data(json.utf8))
      #expect(document.program == nil, "\(json)")
    }
  }

  @Test func imagesSurviveANonMatchingVersionWithoutAProgram() throws {
    let json = #"{"version":2,"images":{"a pier":{"url":"https://example.com/a.jpg","title":"Pier"}}}"#
    let document = try JSONDecoder().decode(InterfaceDocument.self, from: Data(json.utf8))
    #expect(document.program == nil)
    #expect(document.images["a pier"]?.title == "Pier")
  }

  @Test func roundTripsThroughJSON() throws {
    let document = InterfaceDocument(
      program: "($)=>[]",
      images: ["a pier": .init(url: "https://example.com/a.jpg", title: "Pier")])
    let encoded = try JSONEncoder().encode(document)
    #expect(try JSONDecoder().decode(InterfaceDocument.self, from: encoded) == document)
    let object = try #require(JSONSerialization.jsonObject(with: encoded) as? [String: Any])
    #expect(object["version"] as? Int == 3)
  }

  @Test func emptyImagesAreOmittedWhenEncoded() throws {
    let encoded = try JSONEncoder().encode(InterfaceDocument(program: "($)=>[]"))
    let object = try #require(JSONSerialization.jsonObject(with: encoded) as? [String: Any])
    #expect(object["images"] == nil)
    #expect(object["program"] as? String == "($)=>[]")
  }

  @Test func versionMatchesProgramExpectation() {
    #expect(InterfaceDocument.version == 3)
  }
}
