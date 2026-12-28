import SwiftUIIntelligence
import SwiftUI

/// A sentence whose words have styles of their own.
struct WordsView: View {
    let words: InterfaceNode.Words

    var body: some View {
        words.spans.reduce(Text(verbatim: "")) { Text("\($0)\(piece($1))") }
            .font(font)
            .lineSpacing(3)
            .multilineTextAlignment(side.text)
            .frame(maxWidth: words.align == nil ? nil : .infinity, alignment: side.frame)
            .contentTransition(.numericText())
    }

    private var font: Font {
        switch words.size {
        case .small: .footnote
        case .large: .title3
        case .huge: .title
        default: .body
        }
    }

    private var side: (text: TextAlignment, frame: Alignment) {
        switch words.align {
        case .center: (.center, .center)
        case .end: (.trailing, .trailing)
        default: (.leading, .leading)
        }
    }

    private func piece(_ span: InterfaceNode.Span) -> Text {
        if let icon = span.icon {
            guard let name = Symbol.system(icon) else { return Text(verbatim: Symbol.isEmoji(icon) ? icon : "") }
            let image = Text(Image(systemName: name))
            return span.color.map { image.foregroundStyle(Color(interface: $0)) } ?? image
        }
        var piece = AttributedString(span.text)
        if let color = span.color { piece.foregroundColor = Color(interface: color) }
        if let fill = span.fill { piece.backgroundColor = .behind(fill) }
        if let link = span.link.flatMap(URL.init) { piece.link = link }
        if span.isStruck == true { piece.strikethroughStyle = .single }
        if span.isUnderlined == true { piece.underlineStyle = .single }
        var text = Text(piece)
        if span.isBold == true { text = text.bold() }
        if span.isItalic == true { text = text.italic() }
        if span.isCode == true { text = text.monospaced() }
        if span.isSmall == true, words.size != .small { text = text.font(.footnote) }
        return text
    }
}

struct BadgeView: View {
    let text: String
    let color: String?
    let icon: String?

    init(badge: InterfaceNode.Badge) {
        self.text = badge.text
        self.color = badge.color
        self.icon = badge.icon
    }

    init(text: String, color: String?, icon: String?) {
        self.text = text
        self.color = color
        self.icon = icon
    }

    private var tint: Color? { color.map { Color(interface: $0) } }

    var body: some View {
        Group {
            if icon != nil {
                HStack(spacing: 5) {
                    IconLabel(text: "", icon: icon)
                        .foregroundStyle(tint ?? .secondary)
                    if !text.isEmpty {
                        Text(verbatim: text).foregroundStyle(.primary.opacity(0.86))
                    }
                }
            } else {
                IconLabel(text: text, icon: icon)
                    .foregroundStyle(tint ?? .primary.opacity(0.84))
            }
        }
        .font(.caption.weight(.medium))
        .padding(.horizontal, 10)
        .padding(.vertical, 5)
        .modifier(InterfaceGlassChip(tint: icon == nil ? tint : nil))
    }
}

struct IconView: View {
    let name: String
    let color: String?
    let label: String?
    let size: InterfaceNode.Size?

    init(icon: InterfaceNode.Icon) {
        self.name = icon.name
        self.color = icon.color
        self.label = icon.label
        self.size = icon.size
    }

    init(name: String, color: String?, label: String?, size: InterfaceNode.Size? = nil) {
        self.name = name
        self.color = color
        self.label = label
        self.size = size
    }

    var body: some View {
        IconLabel(text: "", icon: name)
            .font(size == .huge ? .largeTitle : size == .large ? .title2 : size == .small ? .footnote : .body)
            .foregroundStyle(color.map { Color(interface: $0) } ?? .primary)
            .accessibilityLabel(Text(verbatim: label ?? ""))
            .accessibilityHidden(label == nil)
    }
}

struct StatView: View {
    @ScaledMetric(relativeTo: .title) private var valueSize: CGFloat = 30
    let stat: InterfaceNode.Stat

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            if !stat.label.isEmpty {
                IconLabel(text: stat.label, icon: stat.icon).font(.subheadline).foregroundStyle(.secondary)
            }
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Unbroken {
                    Text(verbatim: stat.value)
                        .font(.system(size: valueSize, weight: .bold))
                        .monospacedDigit()
                        .lineLimit(1)
                        .minimumScaleFactor(0.55)
                        .contentTransition(.numericText())
                }
                if let trend = stat.trend {
                    Image(systemName: trend == .up ? "arrow.up.right" : "arrow.down.right").font(.footnote.weight(.semibold))
                }
            }
            .foregroundStyle(stat.color.map { Color(interface: $0) } ?? .primary)
            if let note = stat.note {
                Text(verbatim: note).font(.footnote).foregroundStyle(.secondary).padding(.top, 1)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

struct ProgressPartView: View {
    let progress: InterfaceNode.Progress

    var body: some View {
        let tint = progress.color.map { Color(interface: $0) }
        if progress.isRing == true {
            VStack {
                Gauge(value: progress.share) { Text(verbatim: progress.label) } currentValueLabel: {
                    Text(verbatim: progress.value).contentTransition(.numericText())
                }
                .gaugeStyle(.accessoryCircularCapacity)
                if !progress.label.isEmpty {
                    Text(verbatim: progress.label).font(.footnote).foregroundStyle(.secondary).accessibilityHidden(true)
                }
            }
            .tint(tint)
        } else {
            let fill = tint ?? .accentColor
            VStack(alignment: .leading, spacing: 8) {
                if !progress.label.isEmpty || !progress.value.isEmpty {
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text(verbatim: progress.label).font(.subheadline).foregroundStyle(.secondary)
                        Spacer(minLength: 8)
                        Text(verbatim: progress.value)
                            .font(.subheadline.weight(.semibold))
                            .monospacedDigit()
                            .foregroundStyle(.primary)
                            .contentTransition(.numericText())
                    }
                }
                GeometryReader { geometry in
                    ZStack(alignment: .leading) {
                        Capsule(style: .continuous).fill(Color.primary.opacity(0.08))
                        Capsule(style: .continuous)
                            .fill(
                                LinearGradient(
                                    colors: [fill.opacity(0.7), fill], startPoint: .leading, endPoint: .trailing)
                            )
                            .frame(
                                width: progress.share > 0
                                    ? max(geometry.size.height, geometry.size.width * CGFloat(progress.share)) : 0)
                    }
                }
                .frame(height: 8)
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text(verbatim: progress.label))
            .accessibilityValue(Text(verbatim: progress.value))
        }
    }
}
