import SwiftUI

struct RecordTableView: View {
  @Environment(DocumentState.self) private var state
  let node: UINode

  var body: some View {
    if let source = node.recordSource, let rows = state.records[source] {
      VStack(alignment: .leading, spacing: 16) {
        if rows.isEmpty { Text("No matching items.") }
        ForEach(rows) { row in
          rowView(source: source, row: row)
          if row.id != rows.last?.id { Divider() }
        }
        if let error = state.errorMessage { Text(error).font(.callout).accessibilityIdentifier(node.id + "-edit-error") }
      }
    }
  }

  @ViewBuilder private func rowView(source: String, row: RecordRow) -> some View {
    // Two displayed fields with exactly one editable field read like a settings row: the fixed
    // value on the left, its editor on the right. The choice is structural; no field name is special.
    let displayed = node.recordFields.enumerated().filter { row.values[$0.element] != nil }
    let editable = displayed.filter { node.editableFields.contains($0.element) }
    if displayed.count == 2, editable.count == 1,
      let fixed = displayed.first(where: { $0.element != editable[0].element }),
      let fixedValue = row.values[fixed.element], let editedValue = row.values[editable[0].element] {
      HStack(alignment: .center, spacing: 12) {
        Text(display(source: source, field: fixed.element, value: fixedValue))
          .font(.body.weight(.medium))
          .foregroundStyle(.primary)
          .accessibilityIdentifier(identifier(row.id, fixed.element, fixed.offset))
        Spacer(minLength: 16)
        cellControl(source: source, row: row.id, field: editable[0].element, column: editable[0].offset,
          label: node.columns[editable[0].offset], value: editedValue)
      }
    } else {
      VStack(alignment: .leading, spacing: 10) {
        ForEach(Array(node.recordFields.enumerated()), id: \.offset) { index, field in
          if let value = row.values[field] {
            cell(source: source, row: row.id, field: field, column: index, label: node.columns[index], value: value)
          }
        }
      }
    }
  }

  @ViewBuilder private func cellControl(source: String, row: String, field: String, column: Int, label: String, value: StateValue) -> some View {
    if isEditable(source: source, field: field, value: value) {
      switch value {
      case .text(let text):
        TextField(label, text: Binding(get: {
          if case .text(let current) = current(source, row, field) { return current }
          return text
        }, set: { update(source, row, field, .text($0)) }))
          .multilineTextAlignment(.trailing)
          .accessibilityLabel(label).accessibilityIdentifier(identifier(row, field, column))
      case .number(let number):
        TextField(label, value: Binding(get: {
          if case .number(let current) = current(source, row, field) { return current }
          return number
        }, set: { update(source, row, field, .number($0)) }), format: .number)
          .multilineTextAlignment(.trailing)
          .frame(minWidth: 80, maxWidth: 120)
          .textFieldStyle(.roundedBorder)
          .accessibilityLabel(label).accessibilityIdentifier(identifier(row, field, column))
      case .boolean(let enabled):
        Toggle(label, isOn: Binding(get: {
          if case .boolean(let current) = current(source, row, field) { return current }
          return enabled
        }, set: { update(source, row, field, .boolean($0)) }))
          .labelsHidden()
          .accessibilityIdentifier(identifier(row, field, column))
      }
    } else {
      Text(display(source: source, field: field, value: value))
        .font(.body.monospacedDigit())
        .foregroundStyle(.secondary)
        .accessibilityIdentifier(identifier(row, field, column))
    }
  }

  @ViewBuilder private func cell(source: String, row: String, field: String, column: Int, label: String, value: StateValue) -> some View {
    if isEditable(source: source, field: field, value: value) {
      switch value {
      case .text(let text):
        TextField(label, text: Binding(get: {
          if case .text(let current) = current(source, row, field) { return current }
          return text
        }, set: { update(source, row, field, .text($0)) }))
          .accessibilityLabel(label).accessibilityIdentifier(identifier(row, field, column))
      case .number(let number):
        LabeledContent(label) {
          TextField(label, value: Binding(get: {
            if case .number(let current) = current(source, row, field) { return current }
            return number
          }, set: { update(source, row, field, .number($0)) }), format: .number)
            .multilineTextAlignment(.trailing).accessibilityIdentifier(identifier(row, field, column))
        }
      case .boolean(let enabled):
        Toggle(label, isOn: Binding(get: {
          if case .boolean(let current) = current(source, row, field) { return current }
          return enabled
        }, set: { update(source, row, field, .boolean($0)) }))
          .accessibilityIdentifier(identifier(row, field, column))
      }
    } else {
      LabeledContent(label) {
        Text(display(source: source, field: field, value: value)).accessibilityIdentifier(identifier(row, field, column))
      }
    }
  }

  /// A cell that shows a referenced row's display field keeps its stored row ID, so it is read-only.
  private func isEditable(source: String, field: String, value: StateValue) -> Bool {
    node.editableFields.contains(field) && state.referenceDisplay(collection: source, field: field, value: value) == nil
  }

  private func identifier(_ row: String, _ field: String, _ column: Int) -> String {
    "\(node.id):\(row):\(field):\(column)"
  }
  private func current(_ source: String, _ row: String, _ field: String) -> StateValue? {
    state.records[source]?.first(where: { $0.id == row })?.values[field]
  }
  private func update(_ source: String, _ row: String, _ field: String, _ value: StateValue) {
    state.editRecord(source, row: row, field: field, to: value)
  }
  private func display(source: String, field: String, value: StateValue) -> String {
    if let name = state.referenceDisplay(collection: source, field: field, value: value) { return name }
    switch value {
    case .text(let text):
      return text
    case .number(let number):
      if number.rounded() == number && abs(number) < 1e15 {
        return String(Int64(number))
      }
      return String(number)
    case .boolean(let enabled): return enabled ? "True" : "False"
    }
  }
}
