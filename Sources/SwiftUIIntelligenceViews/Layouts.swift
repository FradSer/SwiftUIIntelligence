import SwiftUIIntelligence
import SwiftUI

enum Gap {
    static let usual: CGFloat = 12

    static func points(_ size: InterfaceNode.Size?) -> CGFloat {
        switch size {
        case nil: usual
        case .none?: 0
        case .small: 6
        case .large, .huge: 20
        }
    }
}

/// What a part stands in. A line gives out shares of its width, and a grid makes the parts of a line equally high.
enum Place { case column, line, grid }

/// How much room a part wants beside others.
struct Room: LayoutValueKey, Equatable {
    static let defaultValue = Room.its(narrowest: nil)
    /// The narrowest width that the part can live with, or nil when it keeps its own.
    let narrowest: CGFloat?
    /// Whether it takes all the room that is left.
    var isFilling = false
    /// A share of the whole line.
    var share: CGFloat?
    var isGap = false

    static func its(narrowest: CGFloat?) -> Room { Room(narrowest: narrowest) }
    static func filling(_ narrowest: CGFloat) -> Room { Room(narrowest: narrowest, isFilling: true) }
}

/// Equal columns that fill the width, as many as it holds without breaking a value.
struct Columns: Layout {
    let narrowest: CGFloat
    /// The number that the program asks for.
    var count: Int?
    var spacing = Gap.usual

    private struct Grid {
        let column: CGFloat
        let rows: [(height: CGFloat, items: Range<Int>)]
    }

    private func grid(_ width: CGFloat, _ subviews: Subviews) -> Grid {
        let least = subviews.map { $0.sizeThatFits(.zero).width }.max() ?? 0
        let needed = count == nil ? max(narrowest, least) : least
        let fitting = max(1, Int((width + spacing) / (needed + spacing)))
        // A board or a calendar loses its meaning in fewer columns, so it gets narrow instead.
        let columns = count.map { $0 > 4 ? $0 : min($0, fitting) } ?? min(subviews.count, fitting)
        let column = max(0, (width - spacing * CGFloat(columns - 1)) / CGFloat(columns))
        let rows = stride(from: 0, to: subviews.count, by: columns).map { start in
            let items = start..<min(subviews.count, start + columns)
            let height = items.map { subviews[$0].sizeThatFits(.init(width: column, height: nil)).height }.max() ?? 0
            return (height, items)
        }
        return Grid(column: column, rows: rows)
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let columns = CGFloat(count ?? subviews.count)
        let ideal = { max(narrowest, subviews.map { $0.sizeThatFits(.unspecified).width }.max() ?? 0) }
        let width = proposal.width ?? ideal() * columns + spacing * max(0, columns - 1)
        guard width.isFinite else { return CGSize(width: width, height: 0) }
        let rows = grid(width, subviews).rows
        return CGSize(width: width, height: rows.map(\.height).reduce(0, +) + spacing * CGFloat(max(0, rows.count - 1)))
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let grid = grid(bounds.width, subviews)
        var top = bounds.minY
        for row in grid.rows {
            for (index, item) in row.items.enumerated() {
                subviews[item].place(at: CGPoint(x: bounds.minX + CGFloat(index) * (grid.column + spacing), y: top),
                                     proposal: .init(width: grid.column, height: row.height))
            }
            top += row.height + spacing
        }
    }
}

/// Parts side by side at their own widths. Some of them take the room that is left, and what does not fit begins a new
/// line.
struct Flow: Layout {
    var spacing = Gap.usual
    var align = InterfaceNode.Side.center
    var justify = InterfaceNode.Side.start

    private struct Line {
        var items: [(index: Int, width: CGFloat)] = []
        var height: CGFloat = 0
        var used: CGFloat { items.reduce(0) { $0 + $1.width } }
    }

    private func lines(_ width: CGFloat, _ subviews: Subviews) -> [Line] {
        let rooms = subviews.map { $0[Room.self] }
        let ideals = zip(subviews, rooms).map { view, room in
            room.isGap || room.isFilling || room.share != nil ? 0 : min(width, view.sizeThatFits(.unspecified).width.rounded(.up))
        }
        /// The least that a part takes in a line.
        func least(_ index: Int) -> CGFloat {
            if let share = rooms[index].share { return max(0, share * (width + spacing) - spacing) }
            guard let narrowest = rooms[index].narrowest else { return ideals[index] }
            return min(width, rooms[index].isFilling ? narrowest : min(narrowest, ideals[index]))
        }
        var lines: [[Int]] = [[]], used: CGFloat = 0
        for index in subviews.indices {
            let next = least(index)
            // Shares that make up a whole line may miss it by the last digit.
            if let last = lines.last, !last.isEmpty, used + spacing + next > width + 0.5 {
                lines.append([])
                used = 0
            }
            used += (lines[lines.count - 1].isEmpty ? 0 : spacing) + next
            lines[lines.count - 1].append(index)
        }
        return lines.map { indices in
            var widths = Dictionary(uniqueKeysWithValues: indices.map { ($0, least($0)) })
            var left = max(0, width - spacing * CGFloat(max(0, indices.count - 1)) - indices.reduce(0) { $0 + (widths[$1] ?? 0) })
            // Words get their own width first, and whatever fills the line gets the rest.
            var waiting = indices.filter { !rooms[$0].isFilling && !rooms[$0].isGap && rooms[$0].share == nil && ideals[$0] > (widths[$0] ?? 0) }
                .sorted { ideals[$0] - (widths[$0] ?? 0) < ideals[$1] - (widths[$1] ?? 0) }
            while let index = waiting.first {
                let more = min(ideals[index] - (widths[index] ?? 0), left / CGFloat(waiting.count))
                widths[index, default: 0] += more
                left -= more
                waiting.removeFirst()
            }
            let filling = indices.filter { rooms[$0].isFilling }
            let gaps = indices.filter { rooms[$0].isGap }
            // Parts that fill a line together are equally wide, however much each of them needs.
            if !filling.isEmpty {
                let all = left + filling.reduce(0) { $0 + (widths[$1] ?? 0) }
                let even = all / CGFloat(filling.count)
                let isEven = filling.allSatisfy { (widths[$0] ?? 0) <= even }
                for index in filling { widths[index] = isEven ? even : (widths[index] ?? 0) + left / CGFloat(filling.count) }
            } else {
                for index in gaps { widths[index] = left / CGFloat(gaps.count) }
            }
            var line = Line()
            line.items = indices.map { ($0, widths[$0] ?? 0) }
            line.height = line.items.map { subviews[$0.index].sizeThatFits(.init(width: $0.width, height: nil)).height }.max() ?? 0
            return line
        }
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard let width = proposal.width, width.isFinite else {
            // The width without a limit is that of a single line.
            let sizes = subviews.map { view in
                let room = view[Room.self], size = view.sizeThatFits(.unspecified)
                return CGSize(width: room.isGap ? 0 : max(size.width, room.narrowest.map { room.isFilling ? $0 : 0 } ?? 0), height: size.height)
            }
            return CGSize(width: sizes.reduce(0) { $0 + $1.width } + spacing * CGFloat(max(0, sizes.count - 1)),
                          height: sizes.map(\.height).max() ?? 0)
        }
        if width == 0 { return CGSize(width: subviews.map { $0.sizeThatFits(.zero).width }.max() ?? 0, height: 0) }
        let lines = lines(width, subviews)
        let fills = justify != .start || subviews.contains { $0[Room.self].isFilling || $0[Room.self].isGap || $0[Room.self].share != nil }
        let widest = lines.map { $0.used + spacing * CGFloat(max(0, $0.items.count - 1)) }.max() ?? 0
        return CGSize(width: fills ? width : min(width, widest),
                      height: lines.map(\.height).reduce(0, +) + min(spacing, 8) * CGFloat(max(0, lines.count - 1)))
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var top = bounds.minY
        for line in lines(bounds.width, subviews) {
            let left = max(0, bounds.width - line.used - spacing * CGFloat(max(0, line.items.count - 1)))
            var x = bounds.minX + (justify == .end ? left : justify == .center ? left / 2 : 0)
            let between = justify == .between && line.items.count > 1 ? left / CGFloat(line.items.count - 1) : 0
            for (index, width) in line.items {
                let proposal = ProposedViewSize(width: width, height: align == .stretch ? line.height : nil)
                let height = align == .stretch ? line.height : subviews[index].sizeThatFits(proposal).height
                let y = switch align {
                case .start, .stretch, .between: top
                case .center: top + (line.height - height) / 2
                case .end: top + line.height - height
                }
                subviews[index].place(at: CGPoint(x: x, y: y), proposal: proposal)
                x += width + spacing + between
            }
            top += line.height + min(spacing, 8)
        }
    }
}

/// A part that takes a share of the width that its place has.
struct Share: Layout {
    var share: CGFloat

    var animatableData: CGFloat {
        get { share }
        set { share = newValue }
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        subviews.first?.sizeThatFits(.init(width: proposal.width.map { $0 * share }, height: proposal.height)) ?? .zero
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        subviews.first?.place(at: bounds.origin, proposal: .init(bounds.size))
    }
}

/// A value whose smallest size is one line. A place that is narrower still wraps it.
struct Unbroken: Layout {
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        subviews.first?.sizeThatFits(proposal.width == 0 ? .unspecified : proposal) ?? .zero
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        subviews.first?.place(at: bounds.origin, proposal: .init(bounds.size))
    }
}

/// Text that wraps at a reading width instead of stretching its column.
struct Wrapped: Layout {
    let width: CGFloat

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let limit = min(proposal.width ?? width, width)
        let ideal = subviews.first?.sizeThatFits(.unspecified) ?? .zero
        return ideal.width <= limit ? ideal : subviews.first?.sizeThatFits(.init(width: limit, height: nil)) ?? .zero
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        subviews.first?.place(at: bounds.origin, proposal: .init(bounds.size))
    }
}
