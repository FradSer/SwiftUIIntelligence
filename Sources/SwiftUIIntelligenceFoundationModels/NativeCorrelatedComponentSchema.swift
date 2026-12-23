import Foundation
import SwiftUIIntelligence

/// Correlates projection references with declared schemas. The model still selects the collection and fields.
///
/// Candidate collections are ordered by ID. The slot's purpose is never read here: the model
/// chooses from the catalog it was shown, and the host's own layout guidance stays host text.
enum NativeCorrelatedComponentSchema {
  static func correlate(componentSchema: Data, declarationsData: Data,
    selectedSignatures: [CalculationRegistry.Signature], kind: UINode.Kind, projected: Bool) throws -> Data {
    guard projected else { return componentSchema }
    guard [.list, .table, .chart, .timeline].contains(kind) else {
      throw UIError("Record correlation requires a projected list, table, chart, or timeline.")
    }
    let declarations = try JSONDecoder().decode(Declarations.self, from: declarationsData)
    var inputRoles = [String: String]()
    for binding in declarations.calculations {
      for (parameter, id) in binding.recordInputs {
        inputRoles[id] = parameter
      }
    }
    var collections = declarations.records.map { Collection(id: $0.id, schema: $0.schema, editable: true, role: inputRoles[$0.id]) }
    for binding in declarations.calculations {
      guard let signature = selectedSignatures.first(where: { $0.id == binding.capability }) else {
        throw UIError("Record correlation requires the selected calculation signature.")
      }
      for (parameter, id) in binding.recordOutputs {
        guard let schema = signature.recordOutputs[parameter] else {
          throw UIError("Record correlation references an unknown output parameter.")
        }
        collections.append(Collection(id: id, schema: schema, editable: false, role: parameter))
      }
    }
    for collection in collections { try collection.schema.validate([]) }
    let eligible = collections.filter { collection in
      switch kind {
      case .list, .timeline: return collection.schema.fields.values.contains(.text)
      case .chart:
        let textCount = collection.schema.fields.values.filter { $0 == .text }.count
        let numberCount = collection.schema.fields.values.filter { $0 == .number }.count
        return textCount >= 1 && numberCount >= 1 && (textCount >= 2 || numberCount == 1)
      default: return true
      }
    }.sorted { $0.id < $1.id }
    guard !eligible.isEmpty else { throw UIError("No declared collection supports this record projection.") }
    guard var root = try JSONSerialization.jsonObject(with: componentSchema) as? [String: Any],
      root["$ref"] as? String == "#/$defs/\(kind.rawValue)",
      var definitions = root["$defs"] as? [String: [String: Any]],
      let definition = definitions[kind.rawValue] else {
      throw UIError("Record correlation requires an extracted component schema.")
    }
    let branches = try leaves(definition)
    definitions[kind.rawValue] = ["anyOf": try branches.flatMap { branch in
      try eligible.map { try correlate(branch, collection: $0, kind: kind, selectedSignatures: selectedSignatures) }
    }]
    root["$defs"] = definitions
    // Reuse extraction to retain the complete existing reference closure, including static fallback grammar.
    return try NativeComponentLayout.componentSchema(
      from: JSONSerialization.data(withJSONObject: root, options: [.sortedKeys]), kind: kind, projected: true)
  }

  private struct Declarations: Decodable {
    let records: [RecordCollection]
    let calculations: [CalculationBinding]

    private enum CodingKeys: String, CodingKey { case records, calculations }

    init(from decoder: any Decoder) throws {
      let container = try decoder.container(keyedBy: CodingKeys.self)
      records = try container.decodeIfPresent([RecordCollection].self, forKey: .records) ?? []
      calculations = try container.decode([CalculationBinding].self, forKey: .calculations)
    }
  }

  private struct Collection {
    let id: String
    let schema: RecordSchema
    let editable: Bool
    let role: String?
  }

  private static func leaves(_ definition: [String: Any]) throws -> [[String: Any]] {
    guard let branches = definition["anyOf"] as? [[String: Any]] else { return [definition] }
    guard !branches.isEmpty else { throw UIError("Record correlation requires component branches.") }
    return try branches.flatMap { try leaves($0) }
  }

  private static func correlate(_ branch: [String: Any], collection: Collection,
    kind: UINode.Kind, selectedSignatures: [CalculationRegistry.Signature] = []) throws -> [String: Any] {
    guard var fields = branch["properties"] as? [String: [String: Any]],
      fields["type"]?["enum"] as? [String] == [kind.rawValue],
      var source = fields["recordSource"], var projection = fields["recordFields"],
      var items = projection["items"] as? [String: Any] else {
      throw UIError("Record correlation requires the requested kind and projection properties.")
    }
    let textOnly = kind == .list || kind == .timeline
    // Field order is the model's choice. Names are listed in sorted order and the description
    // states the semantic position each field must take.
    let names = collection.schema.fields.filter { !textOnly || $0.value == .text }.keys.sorted()
    source["enum"] = [collection.id]
    if let role = collection.role {
      source["description"] = "Record collection ID for \(role). Select '\(collection.id)' for \(role)."
    }
    fields["recordSource"] = source
    // Charts keep the canonical three positions. The document validator checks text/number/text order.
    // The native schema converter does not support prefixItems, so its item enum contains all declared fields.
    items["enum"] = names
    projection["items"] = items
    if kind == .chart {
      let textNames = collection.schema.fields.filter { $0.value == .text }.keys.sorted()
      let numberNames = collection.schema.fields.filter { $0.value == .number }.keys.sorted()
      projection["description"] = "Exact three record fields in this order: first a text field used as the label (text fields: \(textNames.joined(separator: ", "))), second the numeric value field (number fields: \(numberNames.joined(separator: ", "))), third a text field used as the series."
    } else if kind == .timeline {
      projection["description"] = "Exact three record fields in this order: first the text field used as the time, second the text field used as the title, third the text field used as the detail or end time (text fields: \(names.joined(separator: ", ")))."
    } else if kind == .table {
      let maxCols = min(names.count, 6)
      if var columns = fields["columns"] {
        columns["minItems"] = maxCols
        columns["maxItems"] = maxCols
        columns["description"] = "Header title for each column. Must contain exactly one column title per field in recordFields."
        fields["columns"] = columns
      }
      if var rows = fields["rows"], var item = rows["items"] as? [String: Any] {
        rows["maxItems"] = 3
        item["minItems"] = maxCols
        item["maxItems"] = maxCols
        rows["items"] = item
        fields["rows"] = rows
      }
      projection["minItems"] = maxCols
      projection["maxItems"] = maxCols
      projection["description"] = "The record fields to display, exactly one field per column header in columns."
    }
    fields["recordFields"] = projection
    var required = Set(branch["required"] as? [String] ?? [])
    required.formUnion(["recordSource", "recordFields"])
    if kind == .table || kind == .chart || kind == .timeline {
      if fields["title"] == nil {
        fields["title"] = ["type": "string", "minLength": 1, "maxLength": 160]
      }
      var titleObj = fields["title"]!
      titleObj["description"] = kind == .chart
        ? "Descriptive chart title. Include the unit of every numeric series."
        : "Human-readable descriptive title for this card."
      fields["title"] = titleObj
      required.insert("title")
      if fields["icon"] == nil {
        fields["icon"] = ["type": "string", "minLength": 1, "maxLength": 80]
      }
      var iconObj = fields["icon"]!
      iconObj["description"] = "Semantic icon key from the catalog."
      fields["icon"] = iconObj
    }
    if var cardColor = fields["cardColor"] {
      cardColor["description"] = "Semantic card color for an explicit category or state; omit it when there is none."
      fields["cardColor"] = cardColor
    }
    var refFieldsForInput = Set<String>()
    if let role = collection.role {
      for sig in selectedSignatures {
        for ref in sig.recordReferences where ref.input == role {
          refFieldsForInput.insert(ref.field)
        }
      }
    }
    // Source collections can expose editable fields, except the fields that carry row references.
    if collection.editable, kind == .table, var editable = fields["editableFields"],
      var editableItems = editable["items"] as? [String: Any] {
      let allowedEditable = collection.schema.fields.keys.filter { !refFieldsForInput.contains($0) }.sorted()
      editableItems["enum"] = allowedEditable
      editable["items"] = editableItems
      fields["editableFields"] = editable
    } else {
      fields.removeValue(forKey: "editableFields")
      required.remove("editableFields")
    }
    var result = branch
    result["properties"] = fields
    result["required"] = required.sorted()
    return result
  }
}
