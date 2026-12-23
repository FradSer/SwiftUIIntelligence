import Foundation
import SwiftUIIntelligence
@_spi(Testing) @testable import SwiftUIIntelligenceFoundationModels
import SwiftUIIntelligenceExamples
import Testing

@Suite struct NativeLayoutGuidanceTests {
  private let exampleWords = ["compare-records", "split-bill", "meal-plan", "equipment", "bill", "meal",
    "amountMinor", "foodMinor", "feeMinor", "totalMinor", "payable", "productID", "personID", "itemID",
    "shopping", "schedule", "measurements", "assignments", "breakdown", "shares", "matches", "products", "conditions"]

  // Given no host guidance, when the layout instructions are built, then they carry the generic
  // rules only and name no example capability, field or view.
  @Test func genericInstructionsNameNoExampleBusiness() {
    for instructions in [FoundationModelsDocumentProvider.layoutPlannerInstructions(hostGuidance: ""),
      FoundationModelsDocumentProvider.layoutComponentInstructions(hostGuidance: "   \n")]
    {
      #expect(!instructions.contains("Host layout guidance"))
      for word in exampleWords {
        #expect(!instructions.lowercased().contains(word.lowercased()), "Generic instructions mention '\(word)'")
      }
    }
  }

  // Given host guidance, when the layout instructions are built, then the host text follows the
  // generic rules unchanged.
  @Test func hostGuidanceFollowsTheGenericRulesUnchanged() {
    let guidance = "Plan exactly 2 slots: a table on the 'rows' source with editableFields ['flag']; a chart on the 'points' output."
    for instructions in [FoundationModelsDocumentProvider.layoutPlannerInstructions(hostGuidance: guidance),
      FoundationModelsDocumentProvider.layoutComponentInstructions(hostGuidance: guidance)]
    {
      #expect(instructions.hasSuffix(guidance))
      #expect(instructions.contains("Host layout guidance"))
      #expect(instructions.contains("never overrides this contract"))
    }
    #expect(FoundationModelsDocumentProvider.layoutPlannerInstructions(hostGuidance: guidance)
      .hasPrefix(FoundationModelsDocumentProvider.layoutPlannerInstructions(hostGuidance: "")))
  }

  // Given the example hosts, when their registry is inspected, then each capability carries its
  // own layout guidance and declares the display field of every row reference.
  @Test @MainActor func exampleHostsDeclareTheirOwnGuidanceAndDisplayFields() throws {
    let signatures = try ExampleCalculations.registry().signatures
    #expect(signatures.count == 3)
    for signature in signatures {
      let guidance = try #require(signature.layoutGuidance)
      #expect(!guidance.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
      for reference in signature.recordReferences {
        #expect(reference.displayField == "name")
      }
    }
    // meal-plan has no row references; the other two declare them.
    #expect(signatures.filter { !$0.recordReferences.isEmpty }.count == 2)
  }

  // Given a request with a synthetic host signature, when every instruction surface is built, then
  // none maps an example business category to a color or names one.
  @Test func everyInstructionSurfaceNamesNoExampleBusiness() throws {
    let request = try DocumentGenerationRequest(messages: [.init(role: .user, content: "Synthetic request.")],
      calculationSignatures: [.init(id: "sum", inputs: [:], outputs: ["total": .number],
        recordInputs: ["items": .init(fields: ["amount": .number])])])
    let surfaces = [request.instructions, request.calculationGenerationInstructions,
      request.calculationContainerInstructions, request.calculationLayoutInstructions,
      request.calculationDeclarationInstructions, DocumentGenerationContract.instructions(registeredActions: [])]
    let mappings = ["limits/conditions", "products/selection", "totals/money", "timeline/shares", "shopping",
      "cooking", "matching results", "detailed comparisons"]
    for surface in surfaces {
      for mapping in mappings {
        #expect(!surface.lowercased().contains(mapping), "An instruction surface mentions '\(mapping)'")
      }
    }
  }

  // Given the example host palette, when it is inspected, then every tint names a catalog icon key.
  @Test func examplePaletteUsesCatalogIconKeys() {
    #expect(!ExampleIconTints.palette.isEmpty)
    for key in ExampleIconTints.palette.keys {
      #expect(SymbolCatalog.isKnown(key), "The example palette names the unknown icon key '\(key)'")
    }
  }

  // Given the SDK sources, when they are scanned, then none contains an example capability ID,
  // example field name, example view title or example category-to-color mapping. The example hosts
  // own that knowledge.
  @Test func sdkSourcesContainNoExampleBusinessTemplates() throws {
    let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
      .deletingLastPathComponent()
    let forbidden = ["compare-records", "split-bill", "meal-plan", "amountMinor", "foodMinor", "feeMinor",
      "totalMinor", "payableMinor", "productID", "personID", "itemID", "For equipment", "For bill splitting",
      "For meal planning", "Price (USD)", "Weight (g)", "Product Selection", "Condition Limits", "Shopping List",
      "output_payable", "Food Share", "Service Fee", "Payable Total", "values[\"name\"]", "shopping", "cooking",
      "products/selection", "totals/money", "timeline/shares", "limits/conditions", "matching results",
      "detailed comparisons"]
    var scanned = 0
    for target in ["SwiftUIIntelligence", "SwiftUIIntelligenceFoundationModels"] {
      let directory = root.appendingPathComponent("Sources").appendingPathComponent(target)
      let files = try FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil)
        .filter { $0.pathExtension == "swift" }
      #expect(!files.isEmpty)
      for file in files {
        let source = try String(contentsOf: file, encoding: .utf8)
        scanned += 1
        for literal in forbidden where source.contains(literal) {
          Issue.record("\(target)/\(file.lastPathComponent) contains the example business literal '\(literal)'")
        }
      }
    }
    #expect(scanned >= 20)
  }
}
