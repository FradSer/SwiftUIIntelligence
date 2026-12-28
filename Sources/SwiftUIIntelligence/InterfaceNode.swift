import Foundation

/// One part of an interface: a native component with plain values. `runtime/nodes.ts` writes the same shapes.
///
/// A part names the parts inside it, so a change reaches only the views that show it. Reading checks everything that a
/// native control insists on.
public enum InterfaceNode: Equatable, Sendable {
    public typealias ID = String

    /// Markdown, which the host draws like any other answer.
    case text(String)
    case words(Words)
    case stack(Stack)
    case list([ID], isNumbered: Bool)
    case gallery([ID])
    case divider
    case spacer
    case badge(Badge)
    case icon(Icon)
    case link(text: String, url: URL)
    case stat(Stat)
    case progress(Progress)
    case chart(Chart)
    case table(Table)
    case drawing(Drawing)
    case image(Image)
    case map(Map)
    case scene(Scene)
    case button(Button)
    case scale(Scale)
    case toggle(Toggle)
    case picker(Picker)
    case input(Input)
    case date(Moment)
    case tabs(Tabs)
    case details(Details)
    case sheet(Sheet)
    case menu(Menu)
}

extension InterfaceNode {
    public enum Size: String, Decodable, Sendable { case none, small, large, huge }
    public enum Side: String, Decodable, Sendable { case start, center, end, stretch, between }

    /// A stretch of a sentence with one style. An icon stands in it without words.
    public struct Span: Decodable, Equatable, Sendable {
        public let text: String
        public let isBold, isItalic, isStruck, isUnderlined, isCode, isSmall: Bool?
        public let color, fill, link, icon: String?
    }

    public struct Words: Decodable, Equatable, Sendable {
        public let spans: [Span]
        public let size: Size?
        public let align: Side?
    }

    /// Parts that belong together, with the few things that differ from the default.
    public struct Stack: Decodable, Equatable, Sendable {
        public enum Kind: String, Decodable, Sendable { case box, row, grid, card }
        public let kind: Kind
        public let body: [ID]
        public let gap: Size?
        public let align, justify: Side?
        public let fill: String?
        public let isBordered, isPadded, canTap: Bool?
        /// Whether it takes the room that is left in its row.
        public let isFilling: Bool?
        /// Whether a part of the row begins a new line before it gets narrower than its words.
        public let wraps: Bool?
        /// Points, or a share of the space when it is at most 1.
        public let width: Double?
        public let height: Double?
        /// What a screen reader says about something to tap.
        public let label: String?
        /// The columns of a grid.
        public let columns: Int?
        public let title, note: String?
    }

    public struct Badge: Decodable, Equatable, Sendable {
        public let text: String
        public let color, icon: String?
    }

    public struct Icon: Decodable, Equatable, Sendable {
        public let name: String
        public let color, label: String?
        public let size: Size?
    }

    public struct Stat: Decodable, Equatable, Sendable {
        public enum Trend: String, Decodable, Sendable { case up, down }
        public let label, value: String
        public let note: String?
        public let trend: Trend?
        public let color, icon: String?
    }

    public struct Progress: Decodable, Equatable, Sendable {
        public let label, value: String
        /// From 0 to 1.
        public let share: Double
        public let isRing: Bool?
        public let color: String?
    }

    public struct Chart: Decodable, Equatable, Sendable {
        public enum Kind: String, Decodable, Sendable { case bar, line, area, pie, point }
        public struct Series: Decodable, Equatable, Sendable {
            public let name: String
            public let values: [Double?]
            /// The same values as a person reads them.
            public let texts: [String]
            public let color: String?
            public let type: Kind?
        }
        public struct Tick: Decodable, Equatable, Sendable {
            public let value: Double
            public let text: String
        }
        public struct Guide: Decodable, Equatable, Sendable {
            public enum Axis: String, Decodable, Sendable { case x, y }
            public let axis: Axis
            public let value: Double
            public let to: Double?
            public let label: String?
            public let color: String?
        }
        public let title: String
        public let type: Kind
        public let labels: [String]
        /// Where the points stand, when that is a number itself.
        public let at: [Double]?
        public let series: [Series]
        public let range: [Double]
        public let ticks: [Tick]
        public let guides: [Guide]?
        public let isStacked, isHorizontal, canSelect: Bool?
        public let selected: Int?
    }

    public struct Table: Decodable, Equatable, Sendable {
        public enum CellMark: Equatable, Sendable {
            case badge(text: String, color: String?, icon: String?)
            case progress(value: String, share: Double, color: String?)
            case icon(name: String, color: String?, label: String?)
        }
        public let head: [String]
        /// Cells of Markdown.
        public let rows: [[String]]
        public let sides: [Side]
        public let marks: [[CellMark?]]?
        public let sortValues: [[Double?]]?
        public let sortable, searchable: Bool?
        public let selected: Int?
        public let canSelect: Bool?
    }

    public struct Image: Decodable, Equatable, Sendable {
        /// The words that a picture is looked for with.
        public let query: String
        public let label: String
        public let caption: String?
        /// Width by height.
        public let ratio: Double?
        public let width: Double?
        public let isRound: Bool?
    }

    public struct Map: Decodable, Equatable, Sendable {
        public struct Place: Decodable, Equatable, Sendable {
            /// Degrees of latitude and longitude.
            public let at: [Double]
            public let title: String
            public let note, color, icon: String?
            public let canTap: Bool?
        }
        public let label: String
        public let places: [Place]
        public let path: [[Double]]?
        public let center: [Double]?
        /// Kilometers from the top to the bottom.
        public let reach: Double?
    }

    public struct Scene: Decodable, Equatable, Sendable {
        public struct Solid: Decodable, Equatable, Sendable, Identifiable {
            public enum Kind: String, Decodable, Sendable { case box, sphere, cylinder, cone, plane, ring, text, group }
            public let id: String
            public let solid: Kind
            /// Its sides, or its radius with its height or thickness.
            public let size: [Double]
            public let at: [Double]
            /// Turns around the three axes, in radians.
            public let turn: [Double]
            public let scale: [Double]
            public let color, text: String?
            public let isShiny, isGlowing, canTap: Bool?
            public let opacity: Double?
            /// Full turns around the three axes in one second.
            public let spin: [Double]?
            /// What moves along with it.
            public let inside: [Solid]?
        }
        public let label: String
        public let solids: [Solid]
        public let camera: [Double]?
        public let background: String?
        public let height: Double?
    }

    public struct Button: Decodable, Equatable, Sendable {
        public enum Look: String, Decodable, Sendable { case prominent, plain }
        public let label: String
        public let icon: String?
        public let look: Look?
        public let isDestructive, isDisabled: Bool?
        public let width, height: Double?
        /// What an empty button is for.
        public let about: String?
    }

    /// A number that a person sets with a slider or a stepper.
    public struct Scale: Decodable, Equatable, Sendable {
        public enum Kind: String, Decodable, Sendable { case slider, stepper }
        public let kind: Kind
        public let label, text: String
        public let value, low, high, step: Double
        public let isDisabled: Bool?
    }

    public struct Toggle: Decodable, Equatable, Sendable {
        public let label: String
        public let isOn: Bool
        public let isCheckbox, isDisabled: Bool?
    }

    public struct Option: Decodable, Equatable, Sendable {
        public let label: String
        public let icon: String?
        public let isDisabled, isDestructive: Bool?
    }

    public struct Picker: Decodable, Equatable, Sendable {
        public enum Look: String, Decodable, Sendable { case menu, segments, list }
        public let label, text: String
        public let options: [Option]
        public let selected: [Int]
        public let isMultiple, isDisabled: Bool?
        public let look: Look?
    }

    public struct Input: Decodable, Equatable, Sendable {
        public let label, text, placeholder: String
        public let isLong, isNumber, canSubmit, isDisabled: Bool?
    }

    /// A date such as 2027-01-31, a time such as 09:30, or both with a T between them.
    public struct Moment: Decodable, Equatable, Sendable {
        public enum Parts: String, Decodable, Sendable { case date, time, both }
        public let label, text, value: String
        public let has: Parts
        public let low, high: String?
        public let isDisabled: Bool?
    }

    public struct Tabs: Decodable, Equatable, Sendable {
        public let label: String
        public let options: [Option]
        public let selected: Int
        public let pages: [[ID]]
    }

    public struct Details: Decodable, Equatable, Sendable {
        public let title: String
        public let isOpen: Bool
        public let body: [ID]
    }

    public struct Sheet: Decodable, Equatable, Sendable {
        public let title: String
        public let isOpen: Bool
        /// What opens it.
        public let opener: [ID]
        public let body: [ID]
        public let isPopover: Bool?
    }

    public struct Menu: Decodable, Equatable, Sendable {
        public let label: String
        public let icon: String?
        public let items: [Option]
    }

    /// A drawing in its own coordinates.
    public struct Drawing: Decodable, Equatable, Sendable {
        public let label: String
        /// The left and upper edge, the width and the height.
        public let view: [Double]
        public let shapes: [Shape]
        public let canTap, canDrag: Bool?
        public let height: Double?
    }

    public struct Clip: Decodable, Equatable, Sendable {
        public enum Kind: String, Decodable, Sendable { case path, rect, oval }
        public let shape: Kind
        public let points: [Double]
        public let matrix: [Double]?
    }

    public struct Shadow: Decodable, Equatable, Sendable {
        public let dx, dy, blur: Double
        public let color: String
    }

    public struct Shape: Decodable, Equatable, Sendable, Identifiable {
        public enum Kind: String, Decodable, Sendable { case path, rect, oval, text }
        public enum Anchor: String, Decodable, Sendable { case middle, end }
        public let id: String
        public let shape: Kind
        /// path: codes with their coordinates, 0 for a move, 1 a line, 2 a quadratic curve, 3 a cubic curve and 4 the
        /// end; rect: x, y, width, height, radius; oval: center and two radii; text: x, y of its baseline, and its size.
        public let points: [Double]
        public let text: String?
        public let anchor: Anchor?
        public let isBold, isRound, canTap: Bool?
        public let fill, line: Paint?
        public let width, opacity: Double?
        public let dash, matrix: [Double]?
        public let clip: Clip?
        public let shadow: Shadow?
        public let motion: [Motion]?
    }

    public enum Paint: Equatable, Sendable {
        case color(String)
        case gradient(Gradient)
    }

    public struct Gradient: Decodable, Equatable, Sendable {
        public enum Kind: String, Decodable, Sendable { case linear, radial }
        public struct Stop: Equatable, Sendable {
            public let share: Double
            public let color: String
        }
        public let gradient: Kind
        /// The two ends of a line, or the center and the radius of a circle.
        public let at: [Double]
        /// Whether these are shares of the shape's own bounds.
        public let isRelative: Bool
        public let stops: [Stop]
    }

    public struct Motion: Decodable, Equatable, Sendable {
        public enum Target: String, Decodable, Sendable { case points, opacity, rotate, translate, scale }
        public let of: Target
        public let frames: [[Double]]
        public let seconds, delay: Double
        /// 0 goes on for ever.
        public let times: Double
    }

    /// The parts inside this one.
    public var bodies: [[ID]] {
        switch self {
        case let .stack(stack): [stack.body]
        case let .list(body, _), let .gallery(body): [body]
        case let .tabs(tabs): tabs.pages
        case let .details(details): [details.body]
        case let .sheet(sheet): [sheet.opener, sheet.body]
        default: []
        }
    }
}

// MARK: Reading

/// What a native view would crash on or draw wrongly.
private protocol Checked: Decodable { var isSound: Bool { get } }

extension InterfaceNode: Decodable {
    private enum Key: String, CodingKey { case kind, text, body, isNumbered, url }

    public init(from decoder: any Decoder) throws {
        func read<Value: Checked>(_: Value.Type) throws -> Value {
            let value = try Value(from: decoder)
            guard value.isSound else {
                throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "These values do not fit together."))
            }
            return value
        }
        let fields = try decoder.container(keyedBy: Key.self)
        let kind = try fields.decode(String.self, forKey: .kind)
        switch kind {
        case "text": self = .text(try fields.decode(String.self, forKey: .text))
        case "words": self = .words(try Words(from: decoder))
        case "box", "row", "grid", "card": self = .stack(try read(Stack.self))
        case "list":
            self = .list(try fields.decode([ID].self, forKey: .body),
                         isNumbered: try fields.decodeIfPresent(Bool.self, forKey: .isNumbered) == true)
        case "gallery": self = .gallery(try fields.decode([ID].self, forKey: .body))
        case "divider": self = .divider
        case "spacer": self = .spacer
        case "badge": self = .badge(try Badge(from: decoder))
        case "icon": self = .icon(try Icon(from: decoder))
        case "link": self = .link(text: try fields.decode(String.self, forKey: .text), url: try fields.decode(URL.self, forKey: .url))
        case "stat": self = .stat(try Stat(from: decoder))
        case "progress": self = .progress(try read(Progress.self))
        case "chart": self = .chart(try read(Chart.self))
        case "table": self = .table(try read(Table.self))
        case "drawing": self = .drawing(try read(Drawing.self))
        case "image": self = .image(try read(Image.self))
        case "map": self = .map(try read(Map.self))
        case "scene": self = .scene(try read(Scene.self))
        case "button": self = .button(try Button(from: decoder))
        case "slider", "stepper": self = .scale(try read(Scale.self))
        case "toggle": self = .toggle(try Toggle(from: decoder))
        case "picker": self = .picker(try read(Picker.self))
        case "input": self = .input(try Input(from: decoder))
        case "date": self = .date(try Moment(from: decoder))
        case "tabs": self = .tabs(try read(Tabs.self))
        case "details": self = .details(try Details(from: decoder))
        case "sheet": self = .sheet(try Sheet(from: decoder))
        case "menu": self = .menu(try Menu(from: decoder))
        default:
            throw DecodingError.dataCorruptedError(forKey: .kind, in: fields, debugDescription: "Nothing draws a \(kind).")
        }
    }
}

extension InterfaceNode.Stack: Checked {
    var isSound: Bool { columns.map { (1...12).contains($0) } ?? true && (width ?? 1) > 0 && (height ?? 1) > 0 }
}

extension InterfaceNode.Progress: Checked {
    var isSound: Bool { (0...1).contains(share) }
}

extension InterfaceNode.Chart: Checked {
    var isSound: Bool {
        range.count == 2 && range[0] < range[1] && (selected.map(labels.indices.contains) ?? true)
            && (at?.count ?? labels.count) == labels.count
            && series.allSatisfy { $0.values.count == labels.count && $0.texts.count == labels.count }
            && (guides ?? []).allSatisfy { guide in
                guard guide.value.isFinite, guide.to?.isFinite ?? true else { return false }
                guard guide.axis == .x, at == nil else { return true }
                guard let start = Int(exactly: guide.value.rounded()), labels.indices.contains(start) else { return false }
                if let end = guide.to {
                    guard let endIdx = Int(exactly: end.rounded()), labels.indices.contains(endIdx) else { return false }
                }
                return true
            }
    }
}

extension InterfaceNode.Table: Checked {
    var isSound: Bool {
        !head.isEmpty && sides.count == head.count && rows.allSatisfy { $0.count == head.count }
            && (marks.map { $0.count == rows.count && $0.allSatisfy { $0.count == head.count } } ?? true)
            && (sortValues.map {
                $0.count == rows.count && $0.allSatisfy { $0.count == head.count && $0.allSatisfy { $0?.isFinite ?? true } }
            } ?? true)
            && (selected.map(rows.indices.contains) ?? true)
    }
}

extension InterfaceNode.Table.CellMark: Decodable {
    private enum Key: String, CodingKey { case kind, text, color, icon, value, share, name, label }
    public init(from decoder: any Decoder) throws {
        let fields = try decoder.container(keyedBy: Key.self)
        switch try fields.decode(String.self, forKey: .kind) {
        case "badge":
            self = .badge(
                text: try fields.decode(String.self, forKey: .text),
                color: try fields.decodeIfPresent(String.self, forKey: .color),
                icon: try fields.decodeIfPresent(String.self, forKey: .icon)
            )
        case "progress":
            let share = try fields.decode(Double.self, forKey: .share)
            guard (0...1).contains(share) else {
                throw DecodingError.dataCorruptedError(forKey: .share, in: fields, debugDescription: "Progress share must be between 0 and 1.")
            }
            self = .progress(
                value: try fields.decode(String.self, forKey: .value),
                share: share,
                color: try fields.decodeIfPresent(String.self, forKey: .color)
            )
        case "icon":
            self = .icon(
                name: try fields.decode(String.self, forKey: .name),
                color: try fields.decodeIfPresent(String.self, forKey: .color),
                label: try fields.decodeIfPresent(String.self, forKey: .label)
            )
        case let other:
            throw DecodingError.dataCorruptedError(forKey: .kind, in: fields, debugDescription: "Unknown cell mark \(other).")
        }
    }
}

extension InterfaceNode.Image: Checked {
    var isSound: Bool { (ratio ?? 1) > 0 && (width ?? 1) > 0 }
}

extension InterfaceNode.Map: Checked {
    private func isPlace(_ point: [Double]) -> Bool { point.count == 2 && abs(point[0]) <= 90 && abs(point[1]) <= 180 }
    var isSound: Bool {
        places.map(\.at).allSatisfy(isPlace) && (path ?? []).allSatisfy(isPlace) && (center.map(isPlace) ?? true)
    }
}

extension InterfaceNode.Scene: Checked {
    var isSound: Bool { solids.allSatisfy(\.isSound) && (camera ?? [0, 0, 0]).count == 3 }
}

extension InterfaceNode.Scene.Solid {
    fileprivate var isSound: Bool {
        let measures = switch solid {
        case .box: 3
        case .cylinder, .cone, .plane, .ring: 2
        case .sphere, .text: 1
        case .group: 0
        }
        return size.count == measures && [at, turn, scale, spin ?? at].allSatisfy { $0.count == 3 }
            && (inside ?? []).allSatisfy(\.isSound)
    }
}

extension InterfaceNode.Scale: Checked {
    var isSound: Bool { low < high && step > 0 && step <= high - low }
}

extension InterfaceNode.Picker: Checked {
    var isSound: Bool { !options.isEmpty && selected.allSatisfy(options.indices.contains) }
}

extension InterfaceNode.Tabs: Checked {
    var isSound: Bool { pages.count == options.count && pages.indices.contains(selected) }
}

extension InterfaceNode.Drawing: Checked {
    var isSound: Bool { view.count == 4 && view[2] > 0 && view[3] > 0 && shapes.allSatisfy(\.isSound) }
}

extension InterfaceNode.Clip: Checked {
    var isSound: Bool {
        guard (matrix ?? [1, 0, 0, 1, 0, 0]).count == 6 else { return false }
        switch shape {
        case .rect: return points.count == 5
        case .oval: return points.count == 4
        case .path:
            var at = 0
            while at < points.count {
                guard let code = Int(exactly: points[at]), (0...4).contains(code) else { return false }
                at += 1 + [2, 2, 4, 6, 0][code]
            }
            return at == points.count
        }
    }
}

extension InterfaceNode.Shape {
    fileprivate var isSound: Bool {
        let frames = (motion ?? []).allSatisfy { motion in
            motion.seconds > 0 && motion.frames.count > 1
                && (motion.of != .points || motion.frames.allSatisfy { $0.count == points.count })
        }
        let shadowSound = shadow.map { $0.dx.isFinite && $0.dy.isFinite && $0.blur >= 0 && $0.blur.isFinite } ?? true
        guard frames, shadowSound, clip?.isSound ?? true, (matrix ?? [1, 0, 0, 1, 0, 0]).count == 6 else { return false }
        switch shape {
        case .rect: return points.count == 5
        case .oval: return points.count == 4
        case .text: return points.count == 3 && text != nil
        case .path:
            // Every code has its coordinates.
            var at = 0
            while at < points.count {
                guard let code = Int(exactly: points[at]), (0...4).contains(code) else { return false }
                at += 1 + [2, 2, 4, 6, 0][code]
            }
            return at == points.count
        }
    }
}

extension InterfaceNode.Paint: Decodable {
    public init(from decoder: any Decoder) throws {
        if let name = try? decoder.singleValueContainer().decode(String.self) { self = .color(name); return }
        let gradient = try InterfaceNode.Gradient(from: decoder)
        guard gradient.at.count == (gradient.gradient == .linear ? 4 : 3) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "A gradient needs its ends."))
        }
        self = .gradient(gradient)
    }
}

extension InterfaceNode.Gradient.Stop: Decodable {
    public init(from decoder: any Decoder) throws {
        var pair = try decoder.unkeyedContainer()
        share = try pair.decode(Double.self)
        color = try pair.decode(String.self)
    }
}
