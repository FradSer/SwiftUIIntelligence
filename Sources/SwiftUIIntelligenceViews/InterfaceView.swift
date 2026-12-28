import SwiftUIIntelligence
import SwiftUI

/// Draws a live interface with the components of the system.
///
/// The host brings the view for Markdown and the pictures, and decides what becomes of a text that a program hands over
/// for the person to edit. `words` receives a Markdown text and the identifier of its part, so a host that reveals a
/// reply gradually can cut the last text short. `showing` are the parts that show so far, in place of all.
public struct InterfaceView<Words: View>: View {
    @State private var host = Host()
    private let session: InterfaceSession
    private let showing: [InterfacePart]?
    private let isActive: Bool
    private let send: ((String) -> Void)?
    private let picture: ((String) async throws -> InterfacePicture?)?
    private let words: (String, InterfaceNode.ID) -> Words

    /// - Parameters:
    ///   - isActive: Whether this view runs timers and opens sheets. Only one view of a session does so at a time.
    ///   - picture: The picture for a description, or nil while the host still looks for one.
    public init(_ session: InterfaceSession, showing: [InterfacePart]? = nil, isActive: Bool = true,
                send: ((String) -> Void)? = nil, picture: ((String) async throws -> InterfacePicture?)? = nil,
                @ViewBuilder words: @escaping (String, InterfaceNode.ID) -> Words) {
        self.session = session
        self.showing = showing
        self.isActive = isActive
        self.send = send
        self.picture = picture
        self.words = words
    }

    public var body: some View {
        // The host object stays the same, so new closures alone redraw nothing.
        let _ = host.take(session: session, send: send, picture: picture) { AnyView(words($0, $1)) }
        Arrival(showing ?? session.root) { parts in
            GlassEffectContainer(spacing: InterfaceMetrics.spacing) {
                VStack(alignment: .leading, spacing: InterfaceMetrics.spacing) {
                    ForEach(parts) { part in
                        Group {
                            if case let .text(text) = part.node { words(text, part.id) } else { PartView(part: part) }
                        }
                        .transition(.opacity)
                    }
                }
            }
        }
        .background { if isActive { Clock(session: session) } }
        .environment(\.host, host)
        .environment(\.isActiveInterface, isActive)
    }
}

/// What the parts need from the outside.
@MainActor final class Host {
    private(set) var session: InterfaceSession?
    private(set) var send: ((String) -> Void)?
    private(set) var picture: ((String) async throws -> InterfacePicture?)?
    private(set) var words: (String, InterfaceNode.ID) -> AnyView = { text, _ in AnyView(Text(verbatim: text)) }

    func take(session: InterfaceSession, send: ((String) -> Void)?, picture: ((String) async throws -> InterfacePicture?)?,
              words: @escaping (String, InterfaceNode.ID) -> AnyView) {
        self.session = session
        self.send = send
        self.picture = picture
        self.words = words
    }

    func act(_ event: InterfaceEvent, on part: InterfacePart) { session?.act(event, on: part, send: send) }

    func parts(_ ids: [InterfaceNode.ID]) -> [InterfacePart] { session?.parts(ids) ?? [] }
}

extension EnvironmentValues {
    private struct HostKey: EnvironmentKey { static let defaultValue: Host? = nil }
    private struct ActiveKey: EnvironmentKey { static let defaultValue = true }
    private struct PlaceKey: EnvironmentKey { static let defaultValue = Place.column }

    var host: Host? {
        get { self[HostKey.self] }
        set { self[HostKey.self] = newValue }
    }
    var isActiveInterface: Bool {
        get { self[ActiveKey.self] }
        set { self[ActiveKey.self] = newValue }
    }
    var place: Place {
        get { self[PlaceKey.self] }
        set { self[PlaceKey.self] = newValue }
    }
}

/// Lets the program go on when its next timer is due. It stops while nobody sees the interface.
private struct Clock: View {
    @Environment(\.scenePhase) private var phase
    let session: InterfaceSession

    var body: some View {
        let due = phase == .background ? nil : session.due
        Color.clear.accessibilityHidden(true).task(id: due) {
            guard let due, (try? await Task.sleep(until: due)) != nil else { return }
            session.wake()
        }
    }
}

/// Parts that come and go fade, unless a person prefers less motion. A sheet that the program opens itself has no place
/// among them.
struct Arrival<Content: View>: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let parts: [InterfacePart]
    @ViewBuilder let content: ([InterfacePart]) -> Content

    init(_ parts: [InterfacePart], @ViewBuilder content: @escaping ([InterfacePart]) -> Content) {
        self.parts = parts
        self.content = content
    }

    var body: some View {
        content(parts.filter { !$0.isAside })
            .animation(reduceMotion ? nil : .default, value: parts.map(\.id))
            .background { ForEach(parts.filter(\.isAside)) { PartView(part: $0) } }
    }
}

extension InterfacePart {
    @MainActor fileprivate var isAside: Bool { if case let .sheet(sheet) = node { sheet.opener.isEmpty } else { false } }
}

extension View {
    /// Move to a new value, unless it changes faster than that or a person prefers less motion.
    func following<Value: Equatable>(_ value: Value, _ part: InterfacePart) -> some View {
        modifier(Following(value: value, isRushed: part.isRushed))
    }
}

private struct Following<Value: Equatable>: ViewModifier {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let value: Value
    let isRushed: Bool

    func body(content: Content) -> some View {
        content.animation(reduceMotion || isRushed ? nil : .default, value: value)
    }
}

/// Parts one under another.
struct BodyView: View {
    @Environment(\.host) private var host
    let ids: [InterfaceNode.ID]
    var alignment = HorizontalAlignment.leading
    var gap = Gap.usual

    var body: some View {
        Arrival(host?.parts(ids) ?? []) { parts in
            VStack(alignment: alignment, spacing: gap) {
                ForEach(parts) { PartView(part: $0).transition(.opacity) }
            }
            .environment(\.place, .column)
        }
    }
}

struct PartView: View {
    let part: InterfacePart

    var body: some View {
        switch part.node {
        case .text, .words, .badge, .icon, .link, .stat, .progress, .divider: ValueView(part: part)
        case .stack, .list, .details, .tabs, .sheet: GroupView(part: part)
        case .button, .scale, .toggle, .picker, .input, .date, .menu: ControlView(part: part)
        case .chart, .table, .drawing, .image, .gallery, .map, .scene, .spacer: FigureView(part: part)
        }
    }
}

/// Parts that say something.
private struct ValueView: View {
    @Environment(\.host) private var host
    let part: InterfacePart

    var body: some View {
        switch part.node {
        case let .text(text): host?.words(text, part.id)
        case let .words(words): WordsView(words: words).following(words, part)
        case let .badge(badge): BadgeView(badge: badge).following(badge, part)
        case let .icon(icon): IconView(icon: icon)
        case let .link(text, url): Link(destination: url) { Text(verbatim: text).multilineTextAlignment(.leading) }
        case let .stat(stat): StatView(stat: stat).following(stat, part)
        case let .progress(progress): ProgressPartView(progress: progress).following(progress, part)
        default: Divider()
        }
    }
}

/// Parts that show something.
private struct FigureView: View {
    @Environment(\.host) private var host
    let part: InterfacePart

    var body: some View {
        switch part.node {
        case let .chart(chart): ChartView(chart: chart) { host?.act(.select($0), on: part) }.following(chart, part)
        case let .table(table): TableView(part: part, table: table).following(table.rows, part)
        case let .drawing(drawing): DrawingView(part: part, drawing: drawing)
        case let .image(image): ImageView(image: image)
        case let .gallery(ids): GalleryView(ids: ids)
        case let .map(map): MapView(part: part, map: map)
        case let .scene(scene): SceneView(part: part, scene: scene)
        default: Spacer(minLength: 0)
        }
    }
}
