import SwiftUIIntelligence
import SwiftUI

/// Parts that hold other parts.
struct GroupView: View {
    @Environment(\.host) private var host
    let part: InterfacePart

    var body: some View {
        switch part.node {
        case let .stack(stack): StackView(part: part, stack: stack)
        case let .list(ids, isNumbered): ListView(ids: ids, isNumbered: isNumbered)
        case let .details(details):
            DisclosureGroup(isExpanded: flag(details.isOpen)) {
                BodyView(ids: details.body).frame(maxWidth: .infinity, alignment: .leading)
            } label: {
                Text(verbatim: details.title.isEmpty ? "…" : details.title)
                    .font(.subheadline.weight(.semibold))
                    .multilineTextAlignment(.leading)
            }
            .disclosureGroupStyle(InterfaceDisclosureStyle())
        case let .tabs(tabs): TabsView(part: part, tabs: tabs)
        case let .sheet(sheet): SheetView(isOpen: flag(sheet.isOpen), sheet: sheet)
        default: EmptyView()
        }
    }

    private func flag(_ value: Bool) -> Binding<Bool> { part.flag(value, host) }
}

extension InterfacePart {
    /// A yes or no that shows what a person chose until the program has answered.
    func flag(_ value: Bool, _ host: Host?) -> Binding<Bool> {
        Binding {
            if case let .flag(isOn) = self.entered { isOn } else { value }
        } set: { host?.act(.flag($0), on: self) }
    }
}

private struct StackView: View {
    @Environment(\.host) private var host
    @Environment(\.place) private var place
    let part: InterfacePart
    let stack: InterfaceNode.Stack

    var body: some View {
        if let share = stack.width, share <= 1, place != .line {
            Share(share: share) { surface }.following(share, part)
        } else {
            surface
        }
    }

    /// Without parts a box is a sign itself, such as a swatch or a bar.
    private var isSign: Bool { stack.body.isEmpty && stack.kind == .box }
    private var isFramed: Bool { stack.kind == .card || stack.fill != nil || stack.isBordered == true }
    /// Framed parts of one line end at the same height.
    private var tallest: CGFloat? { isFramed && place == .grid ? .infinity : nil }

    private var surface: some View {
        let isWide = (stack.kind != .row || stack.justify != nil) && (stack.align != nil || isFramed)
        let width = stack.width.flatMap { $0 > 1 ? CGFloat($0) : nil }, height = stack.height.map { CGFloat($0) }
        let base = content
            .padding(stack.isPadded == true && !isSign ? 12 : 0)
            .frame(maxWidth: isWide ? .infinity : nil, maxHeight: tallest, alignment: side)
            .frame(width: width, height: height, alignment: side)
        return Group {
            if stack.kind != .card, isSign, let fill = stack.fill {
                base.background(shape.fill(Color(interface: fill)))
            } else if stack.kind != .card, isFramed {
                base.modifier(InterfaceGlassSurface(
                    shape: shape,
                    isInteractive: stack.canTap == true,
                    tint: stack.fill.flatMap { $0 == "surface" ? nil : Color(interface: $0) }
                ))
            } else {
                base
            }
        }
        .following(height, part)
        .modifier(Tap(part: part, isOn: stack.canTap == true, label: stack.label))
    }

    private var shape: RoundedRectangle { .rect(cornerRadius: InterfaceMetrics.surfaceRadius, style: .continuous) }

    private var side: Alignment {
        let isTop = tallest != nil || stack.height != nil
        return switch stack.align {
        case .center: isTop ? .top : .center
        case .end: isTop ? .topTrailing : .trailing
        default: isTop ? .topLeading : .leading
        }
    }

    @ViewBuilder private var content: some View {
        let gap = Gap.points(stack.gap)
        switch stack.kind {
        case .box: BodyView(ids: stack.body, alignment: side.horizontal, gap: gap)
        case .row:
            // Figures side by side line up in columns. Anything else keeps its own width.
            Arrival(host?.parts(stack.body) ?? []) { parts in
                let rooms = parts.map { part in
                    let room = part.room(host)
                    return stack.wraps == true && !room.isFilling && !room.isGap ? Room(narrowest: nil, share: room.share) : room
                }
                if stack.justify == nil, parts.count > 1, rooms.allSatisfy(\.isFilling) {
                    Columns(narrowest: rooms.compactMap(\.narrowest).max() ?? 0, spacing: gap) {
                        ForEach(parts) { PartView(part: $0).transition(.opacity) }
                    }
                    .environment(\.place, .grid)
                } else {
                    Flow(spacing: gap, align: stack.align ?? (rooms.contains(where: \.isFilling) ? .start : .center),
                         justify: stack.justify ?? .start) {
                        ForEach(Array(zip(parts, rooms)), id: \.0.id) { part, room in
                            PartView(part: part).transition(.opacity).layoutValue(key: Room.self, value: room)
                        }
                    }
                    .environment(\.place, .line)
                }
            }
        case .grid:
            Arrival(host?.parts(stack.body) ?? []) { parts in
                Columns(narrowest: 110, count: stack.columns, spacing: gap) {
                    ForEach(parts) { PartView(part: $0).transition(.opacity) }
                }
                .environment(\.place, .grid)
            }
        case .card:
            VStack(alignment: .leading, spacing: 10) {
                if let title = stack.title, !title.isEmpty {
                    Text(verbatim: title).font(.headline).multilineTextAlignment(.leading)
                }
                VStack(alignment: side.horizontal, spacing: gap) {
                    BodyView(ids: stack.body, alignment: side.horizontal, gap: gap)
                    if let note = stack.note { Text(verbatim: note).font(.footnote).foregroundStyle(.secondary) }
                }
                .frame(maxWidth: .infinity, maxHeight: tallest, alignment: side)
            }
            .modifier(InterfaceCardSurface(tint: stack.fill))
        }
    }
}

/// A whole group that a person can press. The controls inside it keep working.
struct Tap: ViewModifier {
    @Environment(\.host) private var host
    let part: InterfacePart
    let isOn: Bool
    let label: String?

    func body(content: Content) -> some View {
        if isOn {
            content.contentShape(.rect).onTapGesture { host?.act(.click, on: part) }
                .accessibilityElement(children: label == nil ? .combine : .ignore)
                .accessibilityLabel(label.map { Text(verbatim: $0) } ?? Text(verbatim: ""), isEnabled: label != nil)
                .accessibilityAddTraits(.isButton)
                .accessibilityAction { host?.act(.click, on: part) }
        } else {
            content
        }
    }
}

extension InterfacePart {
    /// How much room this part wants in a row.
    @MainActor func room(_ host: Host?) -> Room {
        switch node {
        case let .stack(stack):
            if let width = stack.width { return width > 1 ? .its(narrowest: nil) : Room(narrowest: nil, share: width) }
            let rooms = (host?.parts(stack.body) ?? []).map { $0.room(host) }
            let narrowest = rooms.compactMap(\.narrowest).max() ?? 60
            if stack.kind == .card || stack.kind == .grid || rooms.contains(where: \.isFilling) { return .filling(max(110, narrowest)) }
            return stack.isFilling == true ? .filling(narrowest) : .its(narrowest: narrowest)
        case .stat, .progress(_): return .filling(110)
        case .chart, .table, .drawing, .map, .scene, .scale, .input, .gallery, .list, .tabs, .details: return .filling(220)
        case let .image(image): return image.width == nil ? .filling(110) : .its(narrowest: nil)
        // A switch stands at the end of its row, and a checkbox next to its words.
        case let .toggle(toggle): return toggle.isCheckbox == true ? .its(narrowest: 90) : .filling(110)
        case .text, .words, .picker, .date: return .its(narrowest: 90)
        case .spacer: return Room(narrowest: nil, isGap: true)
        case .badge, .icon, .link, .button, .menu, .divider, .sheet: return .its(narrowest: nil)
        }
    }
}

private struct ListView: View {
    @Environment(\.host) private var host
    let ids: [InterfaceNode.ID]
    let isNumbered: Bool

    var body: some View {
        Arrival(host?.parts(ids) ?? []) { parts in
            VStack(alignment: .leading, spacing: 8) {
                ForEach(Array(parts.enumerated()), id: \.element.id) { index, part in
                    if index > 0 { Divider() }
                    if isNumbered {
                        HStack(alignment: .firstTextBaseline) {
                            Text(index + 1, format: .number).monospacedDigit().foregroundStyle(.secondary)
                            PartView(part: part)
                        }
                    } else {
                        PartView(part: part).frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
            }
            .environment(\.place, .column)
        }
    }
}

private struct TabsView: View {
    @Environment(\.host) private var host
    let part: InterfacePart
    let tabs: InterfaceNode.Tabs

    var body: some View {
        let selected = if case let .choice(index) = part.entered { index } else { tabs.selected }
        VStack(alignment: .leading, spacing: Gap.usual) {
            ChoiceView(label: tabs.label, options: tabs.options, selected: selected, look: .segments) { host?.act(.choice($0), on: part) }
            BodyView(ids: tabs.pages.indices.contains(selected) ? tabs.pages[selected] : [])
        }
    }
}

private struct SheetView: View {
    @Environment(\.host) private var host
    @Environment(\.isActiveInterface) private var isActive
    @Binding var isOpen: Bool
    let sheet: InterfaceNode.Sheet

    var body: some View {
        let shown = Binding { isOpen && isActive } set: { if $0 != isOpen { isOpen = $0 } }
        let opener = BodyView(ids: sheet.opener)
        if sheet.isPopover == true {
            opener.popover(isPresented: shown) {
                VStack(alignment: .leading) {
                    if !sheet.title.isEmpty { Text(verbatim: sheet.title).font(.headline) }
                    BodyView(ids: sheet.body)
                }
                .padding()
                .frame(minWidth: 200, idealWidth: 300, maxWidth: 360, alignment: .leading)
                .presentationCompactAdaptation(.popover)
            }
        } else {
            opener.sheet(isPresented: shown) {
                NavigationStack {
                    ScrollView { BodyView(ids: sheet.body).frame(maxWidth: .infinity, alignment: .leading).padding() }
                        .navigationTitle(Text(verbatim: sheet.title))
                        #if os(iOS)
                        .navigationBarTitleDisplayMode(.inline)
                        #endif
                        .toolbar {
                            ToolbarItem(placement: .cancellationAction) {
                                // The system reads the symbol aloud in the person's language.
                                Button { isOpen = false } label: { Image(systemName: "xmark") }
                            }
                        }
                }
                .presentationDetents([.medium, .large])
                #if os(macOS)
                .frame(minWidth: 360, minHeight: 320)
                #endif
            }
        }
    }
}
