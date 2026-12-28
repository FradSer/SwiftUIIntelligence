import SwiftUI

/// Shared measurements for native parts so every reply keeps one rhythm.
enum InterfaceMetrics {
    static let spacing: CGFloat = 16
    static let cardInset: CGFloat = 16
    static let surfaceRadius: CGFloat = 16
    static let hairline = Color.primary.opacity(0.08)
}

/// A native Liquid Glass card with concentric corners. Reduce Transparency falls back to an opaque
/// system background with a subdued tint, so text and controls keep their contrast.
struct InterfaceCardSurface: ViewModifier {
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
    let tint: String?

    private let shape = ConcentricRectangle(corners: .concentric(minimum: .fixed(20)))

    func body(content: Content) -> some View {
        let isSurface = tint == "surface"
        let color: Color? = tint.flatMap { $0 == "surface" ? nil : Color(interface: $0) }
        Group {
            if reduceTransparency {
                content
                    .padding(InterfaceMetrics.cardInset)
                    .background {
                        shape.fill(.background).overlay {
                            if isSurface {
                                shape.fill(Color.quietSurface)
                            } else if let color {
                                shape.fill(color.opacity(0.08))
                            }
                        }
                    }
                    .overlay { shape.stroke(Color.primary.opacity(0.08), lineWidth: 0.5) }
            } else {
                let glass: Glass = color.map { .regular.tint($0.opacity(0.14)) } ?? .regular
                content
                    .padding(InterfaceMetrics.cardInset)
                    .glassEffect(glass, in: shape)
            }
        }
    }
}

/// A quiet Liquid Glass capsule for small surfaces, such as badges and source labels.
struct InterfaceGlassChip: ViewModifier {
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
    var tint: Color?

    func body(content: Content) -> some View {
        if reduceTransparency {
            content.background(tint?.opacity(0.16) ?? Color.quietSurface, in: .capsule)
        } else {
            let glass: Glass = tint.map { .regular.tint($0.opacity(0.22)) } ?? .regular
            content.glassEffect(glass, in: .capsule)
        }
    }
}

/// A regular Liquid Glass container with an opaque fallback when Reduce Transparency is enabled.
struct InterfaceGlassSurface<S: Shape>: ViewModifier {
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
    let shape: S
    var isInteractive = false
    var tint: Color?
    var fallback: Color = .quietSurface

    func body(content: Content) -> some View {
        if reduceTransparency {
            content
                .background(tint?.opacity(0.14) ?? fallback, in: shape)
                .overlay { shape.stroke(InterfaceMetrics.hairline, lineWidth: 0.5) }
        } else {
            let base: Glass = tint.map { .regular.tint($0.opacity(0.16)) } ?? .regular
            content.glassEffect(isInteractive ? base.interactive() : base, in: shape)
        }
    }
}

/// A row that opens more content: a glass capsule with a turning chevron.
struct InterfaceDisclosureStyle: DisclosureGroupStyle {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func makeBody(configuration: Configuration) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Button {
                if reduceMotion {
                    configuration.isExpanded.toggle()
                } else {
                    withAnimation(.snappy(duration: 0.25)) { configuration.isExpanded.toggle() }
                }
            } label: {
                HStack(spacing: 10) {
                    configuration.label
                    Spacer(minLength: 8)
                    Image(systemName: "chevron.down")
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(.secondary)
                        .rotationEffect(.degrees(configuration.isExpanded ? 180 : 0))
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 11)
                .contentShape(.capsule)
            }
            .buttonStyle(.plain)
            .modifier(InterfaceGlassSurface(shape: .capsule, isInteractive: true))
            .accessibilityValue(Text(configuration.isExpanded ? "Expanded" : "Collapsed"))
            if configuration.isExpanded {
                configuration.content
                    .transition(reduceMotion ? .identity : .opacity.combined(with: .move(edge: .top)))
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
