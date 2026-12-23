import Foundation
import Testing
import SwiftUIIntelligence

@Test func signatureMetadataRejectsWrongDerivedProjectionBeforeCalculation() throws {
  let json = #"{"version":1,"calculations":[{"id":"plan","capability":"plan","inputs":{},"outputs":{},"recordOutputs":{"rows":"derived"}}],"root":{"id":"table","type":"table","columns":["Name"],"rows":[["Pending"]],"recordSource":"derived","recordFields":["missing"]}}"#
  let document = try UIDocument.decode(Data(json.utf8), registeredActions: [], registeredCalculations: ["plan"])
  let signatures: [CalculationRegistry.Signature] = [.init(id: "plan", inputs: [:], outputs: [:], recordOutputs: ["rows": .init(fields: ["name": .text])])]
  #expect(throws: UIError.self) { try document.validateRecordFields(signatures: signatures) }
}

// Given a row ID that matches a row in another collection, when no display field is declared,
// then the stored row ID is shown. A field named "name" is not special.
@Test func tableProjectionKeepsRowIDsWithoutADeclaredDisplayField() throws {
  let json = #"{"id":"table","type":"table","columns":["Person"],"rows":[["Pending"]],"recordSource":"assignments","recordFields":["personID"]}"#
  let node = try JSONDecoder().decode(UINode.self, from: Data(json.utf8))
  let records = [
    "people": [RecordRow(id: "p-ada", values: ["name": .text("Ada")])],
    "assignments": [RecordRow(id: "a-1", values: ["personID": .text("p-ada")])]
  ]
  #expect(try node.resolvedRows(in: records) == [["p-ada"]])
  #expect(try node.resolvedRows(in: records, referenceDisplay: { collection, field, id in
    collection == "assignments" && field == "personID" && id == "p-ada" ? "Ada" : nil
  }) == [["Ada"]])
}

// Given a host-declared display field, when a reference cell names an existing target row,
// then the cell displays that field. The stored value stays the row ID.
@Test @MainActor func declaredDisplayFieldShowsTargetTextWithoutChangingStoredIDs() throws {
  let registry = try CalculationRegistry([
    .init(id: "assign", inputs: [:], outputs: [:],
      recordInputs: ["people": .init(fields: ["name": .text]),
        "assignments": .init(fields: ["personID": .text, "note": .text])],
      recordOutputs: ["pairs": .init(fields: ["personID": .text])],
      recordReferences: [.init(input: "assignments", field: "personID", targetInput: "people", displayField: "name")]) { _, records in
      CalculationResult(values: [:], records: ["pairs": records["assignments"]!.map {
        RecordRow(id: $0.id, values: ["personID": $0.values["personID"]!])
      }])
    }
  ])
  let json = #"{"version":1,"records":[{"id":"people","schema":{"fields":{"name":"text"}},"rows":[{"id":"p-ada","values":{"name":"Ada"}}]},{"id":"assignments","schema":{"fields":{"personID":"text","note":"text"}},"rows":[{"id":"a-1","values":{"personID":"p-ada","note":"n"}}]}],"calculations":[{"id":"calc","capability":"assign","inputs":{},"outputs":{},"recordInputs":{"people":"people","assignments":"assignments"},"recordOutputs":{"pairs":"pairs"}}],"root":{"id":"table","type":"table","columns":["Person","Note"],"rows":[["",""]],"recordSource":"assignments","recordFields":["personID","note"]}}"#
  let document = try UIDocument.decode(Data(json.utf8), registeredActions: [], registeredCalculations: registry.names)
  let state = DocumentState()
  try state.load(document, calculations: registry)
  #expect(state.referenceDisplay(collection: "assignments", field: "personID", value: .text("p-ada")) == "Ada")
  #expect(state.records["assignments"]?.first?.values["personID"] == .text("p-ada"))
  #expect(state.referenceDisplay(collection: "assignments", field: "personID", value: .text("p-unknown")) == nil)
  #expect(state.referenceDisplay(collection: "assignments", field: "note", value: .text("p-ada")) == nil)
  #expect(try document.root.resolvedRows(in: state.records) == [["p-ada", "n"]])
  #expect(try document.root.resolvedRows(in: state.records, referenceDisplay: {
    state.referenceDisplay(collection: $0, field: $1, value: .text($2))
  }) == [["Ada", "n"]])
}

// Given a display field declaration, when it is checked, then it must name a text field of the
// target input. Any other name is rejected instead of falling back to a guessed field.
@Test @MainActor func referenceDisplayFieldMustNameATextFieldOfItsTarget() throws {
  func registry(_ displayField: String?) throws -> CalculationRegistry {
    try CalculationRegistry([
      .init(id: "assign", inputs: [:], outputs: ["total": .number],
        recordInputs: ["people": .init(fields: ["name": .text, "age": .number]),
          "assignments": .init(fields: ["personID": .text])],
        recordOutputs: [:],
        recordReferences: [.init(input: "assignments", field: "personID", targetInput: "people", displayField: displayField)]) { _, _ in
        CalculationResult(values: ["total": .number(0)])
      }
    ])
  }
  #expect(throws: Never.self) { try registry("name") }
  #expect(throws: Never.self) { try registry(nil) }
  #expect(throws: UIError.self) { try registry("age") }
  #expect(throws: UIError.self) { try registry("missing") }
  #expect(throws: UIError.self) { try registry("") }
}

@Test func tableProjectionPreservesFractionalNumericFacts() throws {
  let json = #"{"id":"table","type":"table","columns":["Amount"],"rows":[["Pending"]],"recordSource":"items","recordFields":["amount"]}"#
  let node = try JSONDecoder().decode(UINode.self, from: Data(json.utf8))
  let rows = try node.resolvedRows(in: ["items": [
    .init(id: "fraction", values: ["amount": .number(1.23456)]),
    .init(id: "small", values: ["amount": .number(0.0001)]),
    .init(id: "precise", values: ["amount": .number(1.2345678901234567)])
  ]])
  #expect(rows == [["1.23456"], ["0.0001"], ["1.2345678901234567"]])
}

@Test @MainActor func unknownProjectionFieldsRejectBeforeEmptyCollectionCalculation() throws {
  let json = #"{"version":1,"calculations":[{"id":"items","capability":"items","inputs":{},"outputs":{},"recordOutputs":{"rows":"items"}}],"root":{"id":"table","type":"table","columns":["Name"],"rows":[["Pending"]],"recordSource":"items","recordFields":["missing"]}}"#
  var calls = 0
  let registry = try CalculationRegistry([
    .init(id: "items", inputs: [:], outputs: [:], recordOutputs: ["rows": .init(fields: ["name": .text])]) { _ in
      calls += 1
      return CalculationResult(values: [:], records: ["rows": []])
    }
  ])
  let document = try UIDocument.decode(Data(json.utf8), registeredActions: [], registeredCalculations: registry.names)
  let state = DocumentState()
  #expect(throws: UIError.self) { try state.load(document, calculations: registry) }
  #expect(calls == 0)
  #expect(state.values.isEmpty && state.records.isEmpty)
}

@Test func duplicateRecordOwnersRejectDuringDocumentDecode() {
  let prefix = #"{"version":1,"calculations": ["#
  let suffix = #"],"root":{"id":"root","type":"text","text":"Plan"}}"#
  let first = #"{"id":"one","capability":"shopping","inputs":{},"outputs":{},"recordOutputs":{"items":"shared"}}"#
  let second = first.replacingOccurrences(of: "\"id\":\"one\"", with: "\"id\":\"two\"")
  let alias = first.replacingOccurrences(of: "\"items\":\"shared\"", with: "\"items\":\"shared\",\"other\":\"shared\"")
  for bindings in [first + "," + second, alias] {
    #expect(throws: UIError.self) {
      try UIDocument.decode(Data((prefix + bindings + suffix).utf8), registeredActions: [], registeredCalculations: ["shopping"])
    }
  }
}

@Test @MainActor func genericTableProjectsCalculatedRowsAndEmptyResults() throws {
  let json = #"{"version":1,"state":[{"id":"people","kind":"number","value":2}],"calculations":[{"id":"shopping","capability":"shopping","inputs":{"people":"people"},"outputs":{},"recordOutputs":{"items":"shopping"}}],"root":{"id":"table","type":"table","columns":["Ingredient","Amount"],"rows":[["Pending","Pending"]],"recordSource":"shopping","recordFields":["name","amount"]}}"#
  let registry = try CalculationRegistry([
    .init(id: "shopping", inputs: ["people": .number], outputs: [:],
      recordOutputs: ["items": .init(fields: ["name": .text, "amount": .number])]) { values in
      guard case .number(let people) = values["people"] else { throw UIError("Invalid people.") }
      return CalculationResult(values: [:], records: ["items": people == 0 ? [] : [
        .init(id: "ingredient", values: ["name": .text("Lentils"), "amount": .number(people * 125)])
      ]])
    }
  ])
  let document = try UIDocument.decode(Data(json.utf8), registeredActions: [], registeredCalculations: registry.names)
  let state = DocumentState()
  try state.load(document, calculations: registry)
  #expect(try document.root.resolvedRows(in: state.records) == [["Lentils", "250"]])
  try state.set("people", to: .number(3))
  #expect(try document.root.resolvedRows(in: state.records) == [["Lentils", "375"]])
  try state.set("people", to: .number(0))
  #expect(try document.root.resolvedRows(in: state.records).isEmpty)
}
