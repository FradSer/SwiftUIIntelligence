import SwiftUIIntelligence
import SwiftUI

/// A drawing in its own coordinates. Its numbers move from one state to the next, and its shapes can move by themselves.
struct DrawingView: View {
    @Environment(\.host) private var host
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.colorScheme) private var scheme
    @State private var start = Date.now
    let part: InterfacePart
    let drawing: InterfaceNode.Drawing

    var body: some View {
        let moves = !reduceMotion && drawing.shapes.contains { $0.motion != nil }
        let numbers = Numbers(values: drawing.shapes.flatMap(Sketch.numbers))
        TimelineView(.animation(paused: !moves)) { context in
            Sketch(numbers: numbers, drawing: drawing, seconds: moves ? context.date.timeIntervalSince(start) : nil)
                // Another set of shapes is another drawing. Only alike ones have something between them.
                .id(structure)
                .transition(.identity)
                .following(numbers, part)
        }
        .environment(\.colorScheme, ownScheme ?? scheme)
        .frame(height: drawing.height.map { CGFloat($0) })
        .aspectRatio(drawing.height == nil ? max(0.6, min(8, drawing.view[2] / drawing.view[3])) : nil, contentMode: .fit)
        .overlay { if isUsable { GeometryReader { touch($0.size) } } }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: drawing.label))
        .accessibilityAddTraits(.isImage)
        .accessibilityActions {
            ForEach(drawing.shapes.filter { $0.canTap == true && $0.text != nil }) { shape in
                Button { host?.act(.shape(shape.id), on: part) } label: { Text(verbatim: shape.text ?? "") }
            }
        }
    }

    /// A drawing with a background of its own keeps the words on it readable in light and in dark.
    private var ownScheme: ColorScheme? {
        let view = drawing.view
        guard let first = drawing.shapes.first, first.shape == .rect, first.matrix == nil, first.opacity ?? 1 > 0.5, let fill = first.fill,
              first.points[0] <= view[0], first.points[1] <= view[1], first.points[0] + first.points[2] >= view[0] + view[2] * 0.99,
              first.points[1] + first.points[3] >= view[1] + view[3] * 0.99 else { return nil }
        let names = switch fill {
        case let .color(name): [name]
        case let .gradient(gradient): gradient.stops.map(\.color)
        }
        let lights = names.compactMap(Color.light)
        guard lights.count == names.count, !lights.isEmpty else { return nil }
        return lights.reduce(0, +) / Double(lights.count) > 0.35 ? .light : .dark
    }

    private var structure: Int {
        var hasher = Hasher()
        for shape in drawing.shapes {
            hasher.combine(shape.id)
            hasher.combine(shape.shape)
            hasher.combine(shape.points.count)
            hasher.combine(shape.matrix == nil)
            if shape.shape == .path { hasher.combine(Sketch.codes(shape.points)) }
        }
        return hasher.finalize()
    }

    // MARK: Touch

    private var isUsable: Bool {
        drawing.canTap == true || drawing.canDrag == true || drawing.shapes.contains { $0.canTap == true }
    }

    @ViewBuilder private func touch(_ size: CGSize) -> some View {
        let surface = Color.clear.contentShape(.rect)
        if drawing.canDrag == true {
            surface.gesture(DragGesture(minimumDistance: 0).onChanged { value in
                let at = place(value.location, in: size)
                host?.act(.drag(x: at.x, y: at.y), on: part)
            }.onEnded { value in
                if hypot(value.translation.width, value.translation.height) < 4 { tap(value.location, in: size) }
            }).dragArea()
        } else {
            surface.onTapGesture { tap($0, in: size) }
        }
    }

    private func place(_ location: CGPoint, in size: CGSize) -> CGPoint { location.applying(Sketch.transform(drawing.view, size).inverted()) }

    private func tap(_ location: CGPoint, in size: CGSize) {
        let transform = Sketch.transform(drawing.view, size), at = place(location, in: size)
        let reach = 22 / max(transform.a, 0.001)
        // A finger needs more room than a small shape has, so the closest one counts when none is right below it.
        var closest: (id: String, distance: CGFloat)?
        for shape in drawing.shapes.reversed() where shape.canTap == true {
            let own = shape.matrix.map(Sketch.matrix)?.inverted()
            let point = own.map(at.applying) ?? at
            let path = Sketch.outline(shape, shape.points[...])
            let box = path.boundingRect
            if path.contains(point) || (shape.fill == nil && path.strokedPath(.init(lineWidth: max(shape.width ?? 1, reach))).contains(point)) {
                closest = (shape.id, 0)
                break
            }
            let distance = hypot(max(box.minX - point.x, 0, point.x - box.maxX), max(box.minY - point.y, 0, point.y - box.maxY))
            if distance < min(reach, closest?.distance ?? .infinity) { closest = (shape.id, distance) }
        }
        if let closest { host?.act(.shape(closest.id), on: part) }
        else if drawing.canTap == true { host?.act(.tap(x: at.x, y: at.y), on: part) }
    }
}

/// All numbers of a drawing, so that the system can work out those between two states.
struct Numbers: VectorArithmetic, Sendable {
    var values: [Double]

    static var zero: Numbers { Numbers(values: []) }
    var magnitudeSquared: Double { values.reduce(0) { $0 + $1 * $1 } }

    mutating func scale(by factor: Double) { for index in values.indices { values[index] *= factor } }

    private static func each(_ left: Numbers, _ right: Numbers, _ work: (Double, Double) -> Double) -> Numbers {
        Numbers(values: (0..<max(left.values.count, right.values.count)).map { index in
            work(index < left.values.count ? left.values[index] : 0, index < right.values.count ? right.values[index] : 0)
        })
    }
    static func + (left: Numbers, right: Numbers) -> Numbers { each(left, right, +) }
    static func - (left: Numbers, right: Numbers) -> Numbers { each(left, right, -) }
}

private struct Sketch: View, Animatable {
    var numbers: Numbers
    let drawing: InterfaceNode.Drawing
    /// The time since the drawing appeared, or nil when nothing moves by itself.
    let seconds: Double?

    nonisolated var animatableData: Numbers {
        get { numbers }
        set { numbers = newValue }
    }

    var body: some View {
        Canvas { context, size in
            let transform = Self.transform(drawing.view, size)
            context.concatenate(transform)
            context.clip(to: Path(CGRect(x: drawing.view[0], y: drawing.view[1], width: drawing.view[2], height: drawing.view[3])))
            var first = 0
            for shape in drawing.shapes {
                let count = Self.numbers(shape).count
                guard first + count <= numbers.values.count else { return }
                draw(shape, numbers.values[first..<(first + count)], in: context, scale: transform.a)
                first += count
            }
        }
    }

    // MARK: Numbers

    /// The numbers of a shape that can move: its points, its opacity, the width of its line and its matrix.
    static func numbers(_ shape: InterfaceNode.Shape) -> [Double] {
        shape.points + [shape.opacity ?? 1, shape.width ?? 1] + (shape.matrix ?? [])
    }

    static func codes(_ points: [Double]) -> [Int] {
        var codes: [Int] = [], at = 0
        while at < points.count {
            codes.append(Int(points[at].rounded()))
            at += 1 + Self.lengths[codes[codes.count - 1]]
        }
        return codes
    }

    private static let lengths = [2, 2, 4, 6, 0]

    /// The whole drawing in the middle of its place.
    static func transform(_ view: [Double], _ size: CGSize) -> CGAffineTransform {
        let scale = min(size.width / view[2], size.height / view[3])
        return CGAffineTransform(a: scale, b: 0, c: 0, d: scale,
                                 tx: size.width / 2 - scale * (view[0] + view[2] / 2),
                                 ty: size.height / 2 - scale * (view[1] + view[3] / 2))
    }

    static func matrix(_ values: [Double]) -> CGAffineTransform {
        CGAffineTransform(a: values[0], b: values[1], c: values[2], d: values[3], tx: values[4], ty: values[5])
    }

    static func outline(_ shape: InterfaceNode.Shape, _ points: ArraySlice<Double>) -> Path {
        outline(shape: shape.shape, points: points, text: shape.text, anchor: shape.anchor)
    }

    static func outline(shape: InterfaceNode.Shape.Kind, points: ArraySlice<Double>,
                        text: String? = nil, anchor: InterfaceNode.Shape.Anchor? = nil) -> Path {
        let at = points.startIndex
        func point(_ index: Int) -> CGPoint { CGPoint(x: points[index], y: points[index + 1]) }
        switch shape {
        case .rect:
            let size = CGSize(width: max(0, points[at + 2]), height: max(0, points[at + 3]))
            let radius = min(max(0, points[at + 4]), size.width / 2, size.height / 2)
            return Path(roundedRect: CGRect(origin: point(at), size: size), cornerSize: CGSize(width: radius, height: radius), style: .circular)
        case .oval:
            let (x, y) = (max(0, points[at + 2]), max(0, points[at + 3]))
            return Path(ellipseIn: CGRect(x: points[at] - x, y: points[at + 1] - y, width: 2 * x, height: 2 * y))
        case .text:
            // Wide glyphs (such as CJK) occupy roughly a full em; ASCII averages ~0.6 em.
            let size = points[at + 2]
            let units = (text ?? "").unicodeScalars.reduce(0.0) { $0 + ($1.isASCII ? 0.6 : 1.0) }
            let width = size * units
            let left = points[at] - (anchor == .middle ? width / 2 : anchor == .end ? width : 0)
            return Path(CGRect(x: left, y: points[at + 1] - size, width: width, height: size * 1.2))
        case .path:
            return Path { path in
                var index = at
                while index < points.endIndex {
                    let code = min(4, max(0, Int(points[index].rounded())))
                    index += 1
                    guard index + lengths[code] <= points.endIndex else { return }
                    if code != 0, path.currentPoint == nil { path.move(to: code < 4 ? point(index) : .zero) }
                    switch code {
                    case 0: path.move(to: point(index))
                    case 1: path.addLine(to: point(index))
                    case 2: path.addQuadCurve(to: point(index + 2), control: point(index))
                    case 3: path.addCurve(to: point(index + 4), control1: point(index), control2: point(index + 2))
                    default: path.closeSubpath()
                    }
                    index += lengths[code]
                }
            }
        }
    }

    // MARK: Drawing

    private func draw(_ shape: InterfaceNode.Shape, _ numbers: ArraySlice<Double>, in canvas: GraphicsContext, scale: CGFloat) {
        var context = canvas
        var points = numbers.prefix(shape.points.count)
        let rest = Array(numbers.dropFirst(shape.points.count))
        var opacity = rest[0]
        // Clip paths are recorded in root SVG user space so transformed children stay clipped to their container.
        if let clip = shape.clip {
            let clipKind: InterfaceNode.Shape.Kind = switch clip.shape {
            case .rect: .rect
            case .oval: .oval
            case .path: .path
            }
            var clipPath = Self.outline(shape: clipKind, points: clip.points[...])
            if let matrix = clip.matrix { clipPath = clipPath.applying(Self.matrix(matrix)) }
            context.clip(to: clipPath)
        }
        if shape.matrix != nil { context.concatenate(Self.matrix(Array(rest[2...]))) }
        if let shadow = shape.shadow {
            context.addFilter(.shadow(
                color: Color(interface: shadow.color),
                radius: max(0, shadow.blur),
                x: shadow.dx,
                y: shadow.dy
            ))
        }
        for motion in seconds == nil ? [] : shape.motion ?? [] {
            guard let values = Self.values(of: motion, at: seconds ?? 0) else { continue }
            func value(_ index: Int, or other: Double) -> Double { index < values.count ? values[index] : other }
            switch motion.of {
            case .points: points = values[...]
            case .opacity: opacity = value(0, or: 1)
            case .translate: context.translateBy(x: value(0, or: 0), y: value(1, or: 0))
            case .scale: context.scaleBy(x: value(0, or: 1), y: value(1, or: value(0, or: 1)))
            case .rotate:
                context.translateBy(x: value(1, or: 0), y: value(2, or: 0))
                context.rotate(by: .degrees(value(0, or: 0)))
                context.translateBy(x: -value(1, or: 0), y: -value(2, or: 0))
            }
        }
        context.opacity = min(1, max(0, opacity))
        let outline = Self.outline(shape, points)
        if shape.shape == .text {
            write(shape, points, outline, in: context, scale: scale)
            return
        }
        let box = outline.boundingRect
        if let fill = shape.fill { context.fill(outline, with: Self.shading(fill, box)) }
        guard let line = shape.line, rest[1] > 0 else { return }
        let round = shape.isRound == true
        context.stroke(outline, with: Self.shading(line, box),
                       style: StrokeStyle(lineWidth: rest[1], lineCap: round ? .round : .butt, lineJoin: round ? .round : .miter,
                                          dash: Self.dash(shape.dash ?? [], box)))
    }

    /// The baseline follows the drawing. The words stay readable when a large drawing becomes small.
    private func write(_ shape: InterfaceNode.Shape, _ points: ArraySlice<Double>, _ box: Path, in canvas: GraphicsContext, scale: CGFloat) {
        guard let words = shape.text, scale > 0 else { return }
        var context = canvas
        let at = points.startIndex
        context.translateBy(x: points[at], y: points[at + 1])
        context.scaleBy(x: 1 / scale, y: 1 / scale)
        let font = Font.system(size: max(9, points[at + 2] * scale), weight: shape.isBold == true ? .semibold : .regular)
        var text = context.resolve(Text(verbatim: words).font(font))
        let size = text.measure(in: CGSize(width: CGFloat.infinity, height: .infinity))
        let left = shape.anchor == .middle ? -size.width / 2 : shape.anchor == .end ? -size.width : 0
        let place = CGRect(x: left, y: -text.firstBaseline(in: size), width: size.width, height: size.height)
        text.shading = Self.shading(shape.fill ?? shape.line ?? .color("primary"), place)
        context.draw(text, in: place)
    }

    /// The values of a motion between two of its frames. It stays where it ends.
    private static func values(of motion: InterfaceNode.Motion, at seconds: Double) -> [Double]? {
        let turns = (seconds - motion.delay) / motion.seconds
        guard turns >= 0 else { return motion.of == .points || motion.of == .opacity ? nil : motion.frames.first }
        let isOver = motion.times > 0 && turns >= motion.times
        let place = (isOver ? 1 : turns.truncatingRemainder(dividingBy: 1)) * Double(motion.frames.count - 1)
        let index = min(motion.frames.count - 2, Int(place)), share = place - Double(index)
        let codes = motion.of == .points ? motion.frames[index] : []
        return zip(motion.frames[index], motion.frames[index + 1]).enumerated().map { offset, pair in
            // A code of a path is the same in both frames, so it stays.
            offset < codes.count && pair.0 == pair.1 ? pair.0 : pair.0 + (pair.1 - pair.0) * share
        }
    }

    private static func shading(_ paint: InterfaceNode.Paint, _ box: CGRect) -> GraphicsContext.Shading {
        switch paint {
        case let .color(name): return .color(Color(interface: name))
        case let .gradient(gradient):
            let stops = gradient.stops.sorted { $0.share < $1.share }.map { SwiftUI.Gradient.Stop(color: Color(interface: $0.color), location: $0.share) }
            func point(_ index: Int) -> CGPoint {
                let (x, y) = (gradient.at[index], gradient.at[index + 1])
                return gradient.isRelative ? CGPoint(x: box.minX + x * box.width, y: box.minY + y * box.height) : CGPoint(x: x, y: y)
            }
            switch gradient.gradient {
            case .linear: return .linearGradient(.init(stops: stops), startPoint: point(0), endPoint: point(2))
            case .radial:
                let radius = gradient.at[2] * (gradient.isRelative ? max(box.width, box.height) : 1)
                return .radialGradient(.init(stops: stops), center: point(0), startRadius: 0, endRadius: max(0.001, radius))
            }
        }
    }

    /// A tiny dash on a long line would turn a few numbers into millions of strokes.
    private static func dash(_ pattern: [Double], _ box: CGRect) -> [CGFloat] {
        let whole = pattern.reduce(0, +)
        guard whole > 0, (box.width + box.height) / whole < 2_000 else { return [] }
        return (pattern.count.isMultiple(of: 2) ? pattern : pattern + pattern).map { CGFloat($0) }
    }
}
