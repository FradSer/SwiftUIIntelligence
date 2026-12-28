import SwiftUIIntelligence
import SwiftUI

struct TableView: View {
    @Environment(\.host) private var host
    @ScaledMetric private var scale: CGFloat = 1
    let part: InterfacePart
    let table: InterfaceNode.Table
    @State private var query = ""
    @State private var sortColumn: Int?
    @State private var sortAscending = true

    /// Visible row indices in their original table order after optional search and sort.
    private var visibleIndices: [Int] {
        let needle = query.trimmingCharacters(in: .whitespacesAndNewlines)
        var indices = Array(table.rows.indices)
        if table.searchable == true, !needle.isEmpty {
            indices = indices.filter { rowIndex in
                table.rows[rowIndex].contains { $0.localizedCaseInsensitiveContains(needle) }
            }
        }
        if table.sortable == true, let column = sortColumn, table.head.indices.contains(column) {
            indices.sort { lhs, rhs in
                let a = table.rows[lhs].indices.contains(column) ? table.rows[lhs][column] : ""
                let b = table.rows[rhs].indices.contains(column) ? table.rows[rhs][column] : ""
                let leftValue = table.sortValues.flatMap { values in
                    values.indices.contains(lhs) && values[lhs].indices.contains(column) ? values[lhs][column] : nil
                }
                let rightValue = table.sortValues.flatMap { values in
                    values.indices.contains(rhs) && values[rhs].indices.contains(column) ? values[rhs][column] : nil
                }
                let order = Self.compare(a, b, leftValue: leftValue, rightValue: rightValue)
                return order == .orderedSame ? lhs < rhs : (sortAscending ? order == .orderedAscending : order == .orderedDescending)
            }
        }
        return indices
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if table.searchable == true {
                HStack(spacing: 8) {
                    Image(systemName: "magnifyingglass").font(.footnote).foregroundStyle(.secondary)
                    TextField("Filter rows", text: $query)
                        .textFieldStyle(.plain)
                        .font(.subheadline)
                    if !query.isEmpty {
                        Button { query = "" } label: {
                            Image(systemName: "xmark.circle.fill").font(.footnote).foregroundStyle(.secondary)
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(Text("Clear filter"))
                    }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
                .modifier(InterfaceGlassSurface(shape: .capsule))
            }
            // Cells first wrap to stay in view. A table that is still too wide scrolls. There the system has no width to
            // wrap at and would keep a long text on one line, so every cell has a limit.
            ViewThatFits(in: .horizontal) {
                grid(widest: 240)
                grid(widest: 140)
                // The indicator needs a line of its own below the last row. It shows at first, because a column can end
                // exactly at the edge and hide the others.
                ScrollView(.horizontal) { grid(widest: 200).padding(.bottom, 10) }.scrollIndicatorsFlash(onAppear: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private func grid(widest: CGFloat) -> some View {
        let rows = visibleIndices
        return Grid(alignment: .topLeading, horizontalSpacing: table.marks == nil ? 14 : 10, verticalSpacing: 0) {
            if table.head.contains(where: { !$0.isEmpty }) {
                header(widest: widest)
                Divider().gridCellUnsizedAxes(.horizontal).overlay(Color.primary.opacity(0.10))
            }
            if rows.isEmpty, table.searchable == true, !query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                GridRow {
                    Text("No matching rows")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .padding(.vertical, 12)
                        .gridCellColumns(max(1, table.head.count))
                }
            }
            ForEach(Array(rows.enumerated()), id: \.element) { position, originalIndex in
                if position > 0 {
                    Divider().gridCellUnsizedAxes(.horizontal)
                }
                let isSelected = table.selected == originalIndex
                if table.canSelect == true {
                    line(rowIndex: originalIndex, cells: table.rows[originalIndex], widest: widest)
                        .contentShape(.rect)
                        .onTapGesture { host?.act(.select(originalIndex), on: part) }
                        .foregroundStyle(isSelected ? AnyShapeStyle(.tint) : AnyShapeStyle(.primary))
                        .accessibilityAddTraits(isSelected ? [.isButton, .isSelected] : .isButton)
                } else {
                    line(rowIndex: originalIndex, cells: table.rows[originalIndex], widest: widest)
                        .fontWeight(isSelected ? .semibold : nil)
                }
            }
        }
    }

    private func header(widest: CGFloat) -> some View {
        GridRow {
            ForEach(table.head.indices, id: \.self) { column in
                let side = table.sides.indices.contains(column) ? table.sides[column] : .start
                Group {
                    if table.sortable == true, !table.head[column].isEmpty {
                        Button {
                            if sortColumn == column { sortAscending.toggle() }
                            else { sortColumn = column; sortAscending = true }
                        } label: {
                            HStack(spacing: 4) {
                                Text(verbatim: table.head[column]).lineLimit(1)
                                if sortColumn == column {
                                    Image(systemName: sortAscending ? "chevron.up" : "chevron.down")
                                        .font(.caption2.weight(.semibold))
                                        .foregroundStyle(.secondary)
                                }
                            }
                            .fixedSize(horizontal: true, vertical: false)
                            .contentShape(.rect)
                        }
                        .buttonStyle(.plain)
                        .accessibilityHint(Text("Sort by \(table.head[column])"))
                    } else {
                        Wrapped(width: widest * scale) { host?.words(table.head[column], "\(part.id).h.\(column)") }
                    }
                }
                .frame(maxWidth: table.marks == nil ? .infinity : nil, alignment: frame(side))
                .gridColumnAlignment(alignment(side))
                .padding(.top, 2)
                .padding(.bottom, 12)
            }
        }
        .fontWeight(.semibold)
        .monospacedDigit()
    }

    private func line(rowIndex: Int, cells: [String], widest: CGFloat) -> some View {
        GridRow {
            ForEach(cells.indices, id: \.self) { column in
                let side = table.sides.indices.contains(column) ? table.sides[column] : .start
                cell(rowIndex: rowIndex, text: cells[column], column: column, widest: widest)
                    .gridColumnAlignment(alignment(side))
                    .padding(.top, 12)
                    .padding(.bottom, 12)
            }
        }
        .monospacedDigit()
    }

    @ViewBuilder private func cell(rowIndex: Int, text: String, column: Int, widest: CGFloat) -> some View {
        let side = table.sides.indices.contains(column) ? table.sides[column] : .start
        let mark: InterfaceNode.Table.CellMark? = table.marks.flatMap { marks in
            guard marks.indices.contains(rowIndex), marks[rowIndex].indices.contains(column) else { return nil }
            return marks[rowIndex][column]
        }
        switch mark {
        case let .badge(badgeText, color, icon):
            BadgeView(text: badgeText, color: color, icon: icon)
                .fixedSize(horizontal: true, vertical: false)
        case let .progress(value, share, color):
            HStack(spacing: 5) {
                ProgressView(value: share)
                    .progressViewStyle(.linear)
                    .tint(color.map { Color(interface: $0) } ?? .accentColor)
                    .frame(width: 36)
                Text(verbatim: value)
                    .font(.caption.weight(.medium))
                    .monospacedDigit()
                    .foregroundStyle(.secondary)
            }
            .fixedSize(horizontal: true, vertical: false)
            .accessibilityElement(children: .ignore)
            .accessibilityValue(Text(verbatim: value))
        case let .icon(name, color, label):
            IconView(name: name, color: color, label: label)
                .fixedSize(horizontal: true, vertical: false)
        case nil:
            Wrapped(width: widest * scale) { host?.words(text, "\(part.id).\(column)") }
                .frame(maxWidth: .infinity, alignment: frame(side))
        }
    }

    private func alignment(_ side: InterfaceNode.Side) -> HorizontalAlignment {
        side == .end ? .trailing : side == .center ? .center : .leading
    }

    private func frame(_ side: InterfaceNode.Side) -> Alignment {
        side == .end ? .trailing : side == .center ? .center : .leading
    }

    private static func compare(_ lhs: String, _ rhs: String, leftValue: Double?, rightValue: Double?) -> ComparisonResult {
        // Fallback only for unambiguous numeric strings; never strip a lone comma that may be a decimal separator.
        func numericValue(_ text: String) -> Double? {
            let cleaned = text
                .trimmingCharacters(in: .whitespacesAndNewlines)
                .replacing(/^\s*([-\u{2212}+]?)\s*[$€£¥]\s*/) { $0.1 == "\u{2212}" ? "-" : String($0.1) }
                .replacing(/\s*%$/, with: "")
                .replacing("\u{2212}", with: "-")
            if cleaned.wholeMatch(of: /^[+-]?(?:\d+|\d{1,3}(?:[\u{00a0}\u{202f}]\d{3})*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/) != nil {
                return Double(cleaned.replacing(/[\u{00a0}\u{202f}]/, with: ""))
            }
            if cleaned.wholeMatch(of: /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/) != nil {
                return Double(cleaned.replacing(",", with: ""))
            }
            return nil
        }
        let leftNumber = leftValue.flatMap { $0.isFinite ? $0 : nil } ?? numericValue(lhs).flatMap { $0.isFinite ? $0 : nil }
        let rightNumber = rightValue.flatMap { $0.isFinite ? $0 : nil } ?? numericValue(rhs).flatMap { $0.isFinite ? $0 : nil }
        switch (leftNumber, rightNumber) {
        case let (a?, b?):
            return a < b ? .orderedAscending : a > b ? .orderedDescending : .orderedSame
        case (.some, nil):
            return .orderedAscending
        case (nil, .some):
            return .orderedDescending
        case (nil, nil):
            return lhs.localizedStandardCompare(rhs)
        }
    }
}
