import SwiftUIIntelligence
import RealityKit
import SwiftUI

/// Solids that a person can look at from every side.
struct SceneView: View {
    @Environment(\.host) private var host
    @Environment(\.self) private var environment
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var stage = Stage()
    let part: InterfacePart
    let scene: InterfaceNode.Scene

    var body: some View {
        RealityView { content in
            content.camera = .virtual
            content.add(stage.root)
            stage.follow(content)
        } update: { content in
            stage.show(scene, isMoving: !reduceMotion, isRushed: part.isRushed) {
                SimpleMaterial.Color(Color(Color(interface: $0).resolve(in: environment)))
            }
            content.cameraTarget = stage.root
        }
        .realityViewCameraControls(.orbit)
        .gesture(SpatialTapGesture().targetedToAnyEntity().onEnded { value in
            if let id = stage.tapped(value.entity) { host?.act(.shape(id), on: part) }
        })
        .frame(height: scene.height.map { CGFloat($0) } ?? 260)
        .modifier(SceneSurface(background: scene.background))
        .clipShape(.rect(cornerRadius: InterfaceMetrics.surfaceRadius, style: .continuous))
        .dragArea()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: scene.label))
        .accessibilityAddTraits(.isImage)
    }
}

private struct SceneSurface: ViewModifier {
    let background: String?

    func body(content: Content) -> some View {
        let shape = RoundedRectangle(cornerRadius: InterfaceMetrics.surfaceRadius, style: .continuous)
        if let background {
            content.background(Color(interface: background), in: shape)
        } else {
            content.modifier(InterfaceGlassSurface(shape: shape))
        }
    }
}

/// The solids of a scene. One that stays the same keeps its place in the world while the program changes others.
@MainActor private final class Stage {
    typealias Solid = InterfaceNode.Scene.Solid
    let root = Entity()
    private var clock: EventSubscription?
    private let camera = PerspectiveCamera()
    private var bodies: [String: Body] = [:]
    private var isMoving = true

    @MainActor private struct Body {
        /// Where the program puts the solid, and in it what turns by itself.
        let place = Entity(), turning = Entity()
        var model: Entity?
        var solid: Solid
    }

    func show(_ scene: InterfaceNode.Scene, isMoving: Bool, isRushed: Bool, color: (String) -> SimpleMaterial.Color) {
        self.isMoving = isMoving
        let isFirst = bodies.isEmpty
        var seen: Set<String> = []
        func show(_ solids: [Solid], in parent: Entity) {
            for solid in solids {
                seen.insert(solid.id)
                let old = bodies[solid.id]
                var body = old ?? Body(solid: solid)
                body.solid = solid
                if old == nil { body.place.addChild(body.turning) }
                if body.place.parent !== parent { parent.addChild(body.place) }
                if old.map({ Self.looks($0.solid) != Self.looks(solid) }) ?? true {
                    body.model?.removeFromParent()
                    body.model = Self.model(solid, color: color)
                    if let model = body.model { body.turning.addChild(model) }
                }
                let turn = simd_quatf(angle: Float(solid.turn[0]), axis: [1, 0, 0]) * simd_quatf(angle: Float(solid.turn[1]), axis: [0, 1, 0])
                    * simd_quatf(angle: Float(solid.turn[2]), axis: [0, 0, 1])
                let transform = Transform(scale: Self.vector(solid.scale), rotation: turn, translation: Self.vector(solid.at))
                if old == nil || !isMoving || isRushed { body.place.transform = transform }
                else if body.place.transform != transform { body.place.move(to: transform, relativeTo: parent, duration: 0.35, timingFunction: .easeInOut) }
                bodies[solid.id] = body
                show(solid.inside ?? [], in: body.turning)
            }
        }
        show(scene.solids, in: root)
        for (id, body) in bodies where !seen.contains(id) {
            body.place.removeFromParent()
            bodies[id] = nil
        }
        if isFirst { look(from: scene.camera) }
    }

    /// The camera of the program, or one that sees everything.
    private func look(from point: [Double]?) {
        let bounds = root.visualBounds(relativeTo: root)
        let reach = max(0.5, bounds.boundingRadius)
        let from = point.map(Self.vector) ?? bounds.center + simd_normalize([0.5, 0.45, 1]) * reach * 2.6
        camera.camera.fieldOfViewInDegrees = 50
        root.addChild(camera)
        camera.look(at: bounds.center, from: from == bounds.center ? from + [0, 0, 5] : from, relativeTo: root)
    }

    func follow(_ content: RealityViewCameraContent) {
        clock = content.subscribe(to: SceneEvents.Update.self) { [weak self] in self?.turn($0.deltaTime) }
    }

    private func turn(_ seconds: Double) {
        guard isMoving else { return }
        for body in bodies.values {
            guard let spin = body.solid.spin else { continue }
            let angles = spin.map { Float($0 * seconds * 2 * .pi) }
            body.turning.transform.rotation *= simd_quatf(angle: angles[0], axis: [1, 0, 0]) * simd_quatf(angle: angles[1], axis: [0, 1, 0])
                * simd_quatf(angle: angles[2], axis: [0, 0, 1])
        }
    }

    /// The closest solid around a touched one that does something.
    func tapped(_ entity: Entity) -> String? {
        var next: Entity? = entity
        while let current = next {
            if let body = bodies.first(where: { $0.value.place === current }), body.value.solid.canTap == true { return body.key }
            next = current.parent
        }
        return nil
    }

    // MARK: Solids

    private static func vector(_ values: [Double]) -> SIMD3<Float> { [Float(values[0]), Float(values[1]), Float(values[2])] }

    /// Everything that needs another model when it changes.
    private static func looks(_ solid: Solid) -> [AnyHashable?] {
        [solid.solid, solid.size, solid.color, solid.text, solid.isShiny, solid.isGlowing, solid.opacity, solid.canTap]
    }

    private static func model(_ solid: Solid, color: (String) -> SimpleMaterial.Color) -> Entity? {
        // Nothing at all has no surface, and a size without end has no place.
        let size = solid.size.map { Float(min(1e5, max(1e-3, $0))) }
        let mesh: MeshResource
        switch solid.solid {
        case .group: return nil
        case .box: mesh = .generateBox(size: [size[0], size[1], size[2]], cornerRadius: min(size[0], size[1], size[2]) * 0.04)
        case .sphere: mesh = .generateSphere(radius: size[0])
        case .cylinder: mesh = .generateCylinder(height: size[1], radius: size[0])
        case .cone: mesh = .generateCone(height: size[1], radius: size[0])
        case .plane: mesh = .generatePlane(width: size[0], height: size[1])
        case .ring:
            guard let ring = ring(radius: size[0], thickness: size[1]) else { return nil }
            mesh = ring
        case .text:
            mesh = .generateText(solid.text ?? "", extrusionDepth: size[0] * 0.15, font: .systemFont(ofSize: CGFloat(size[0]), weight: .semibold))
        }
        let shade = color(solid.color ?? (solid.solid == .plane ? "gray" : "blue"))
        let material: any RealityKit.Material
        if solid.isGlowing == true {
            material = UnlitMaterial(color: shade)
        } else {
            var surface = PhysicallyBasedMaterial()
            surface.baseColor = .init(tint: shade)
            surface.roughness = .init(floatLiteral: solid.isShiny == true ? 0.15 : 0.6)
            surface.metallic = .init(floatLiteral: solid.isShiny == true ? 1 : 0)
            if solid.solid == .plane { surface.faceCulling = .none }
            material = surface
        }
        let model = ModelEntity(mesh: mesh, materials: [material])
        // Words begin at their left end. The place of a solid is its middle.
        if solid.solid == .text { model.position = -mesh.bounds.center }
        if let opacity = solid.opacity { model.components.set(OpacityComponent(opacity: Float(opacity))) }
        model.generateCollisionShapes(recursive: false)
        model.components.set(InputTargetComponent())
        return model
    }

    /// The system has no ring.
    private static func ring(radius: Float, thickness: Float) -> MeshResource? {
        let around = 64, across = 24
        var places: [SIMD3<Float>] = [], sides: [SIMD3<Float>] = [], corners: [UInt32] = []
        for step in 0...around {
            let turn = Float(step) / Float(around) * 2 * .pi
            let out = SIMD3<Float>(cos(turn), sin(turn), 0)
            for part in 0...across {
                let angle = Float(part) / Float(across) * 2 * .pi
                let side = out * cos(angle) + [0, 0, sin(angle)]
                places.append(out * radius + side * thickness)
                sides.append(side)
                guard step < around, part < across else { continue }
                let first = UInt32(step * (across + 1) + part), next = first + UInt32(across + 1)
                corners += [first, next, first + 1, first + 1, next, next + 1]
            }
        }
        var ring = MeshDescriptor()
        ring.positions = .init(places)
        ring.normals = .init(sides)
        ring.primitives = .triangles(corners)
        return try? .generate(from: [ring])
    }
}
