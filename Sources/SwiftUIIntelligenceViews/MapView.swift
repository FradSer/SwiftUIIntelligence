import SwiftUIIntelligence
import MapKit
import SwiftUI

struct MapView: View {
    @Environment(\.host) private var host
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let part: InterfacePart
    let map: InterfaceNode.Map
    @State private var position = MapCameraPosition.automatic
    @State private var selected: Int?

    var body: some View {
        VStack(alignment: .leading) {
            if !map.label.isEmpty { Text(verbatim: map.label).font(.headline) }
            // One finger scrolls the conversation, and two move the map.
            Map(position: $position, interactionModes: [.zoom, .rotate], selection: $selected) {
                ForEach(map.places.indices, id: \.self) { index in
                    let place = map.places[index]
                    marker(place).tint(place.color.map { Color(interface: $0) } ?? .red).tag(index)
                }
                if let path = map.path {
                    MapPolyline(coordinates: path.map(coordinate)).stroke(.tint, style: .init(lineWidth: 4, lineCap: .round, lineJoin: .round))
                }
            }
            .frame(height: 220)
            .clipShape(.rect(cornerRadius: InterfaceMetrics.surfaceRadius, style: .continuous))
            .modifier(InterfaceGlassSurface(shape: .rect(cornerRadius: InterfaceMetrics.surfaceRadius, style: .continuous)))
            .accessibilityLabel(Text(verbatim: map.label))
            if let selected, map.places.indices.contains(selected), let note = map.places[selected].note {
                Text(verbatim: "\(map.places[selected].title): \(note)")
                    .font(.footnote)
                    .foregroundStyle(.primary)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 7)
                    .modifier(InterfaceGlassSurface(shape: .capsule))
            }
        }
        .onChange(of: map, initial: true) { old, new in
            // The selection is a number, which can now belong to another place.
            if let selected, old.places.dropFirst(selected).first?.at != new.places.dropFirst(selected).first?.at { self.selected = nil }
            guard old == new || old.places.map(\.at) != new.places.map(\.at) || old.center != new.center || old.reach != new.reach else { return }
            if reduceMotion { position = camera } else { withAnimation { position = camera } }
        }
        .onChange(of: selected) {
            if let selected, map.places.indices.contains(selected), map.places[selected].canTap == true {
                host?.act(.shape(String(selected)), on: part)
            }
        }
    }

    private func marker(_ place: InterfaceNode.Map.Place) -> some MapContent {
        let title = Text(verbatim: place.title)
        return if let symbol = place.icon.flatMap(Symbol.system) {
            Marker(coordinate: coordinate(place.at)) { Label { title } icon: { Image(systemName: symbol) } }
        } else {
            Marker(coordinate: coordinate(place.at)) { Label { title } icon: { Image(systemName: "mappin") } }
        }
    }

    private func coordinate(_ point: [Double]) -> CLLocationCoordinate2D { .init(latitude: point[0], longitude: point[1]) }

    /// Everything in view, unless the program says where to look. A single place needs some surroundings.
    private var camera: MapCameraPosition {
        let single = map.places.count == 1 && map.path == nil ? map.places[0].at : nil
        guard let center = map.center ?? single else { return .automatic }
        let meters = min(20_000, map.reach ?? (map.places.count > 1 ? 10 : 2)) * 1_000
        return .region(.init(center: coordinate(center), latitudinalMeters: meters, longitudinalMeters: meters))
    }
}
