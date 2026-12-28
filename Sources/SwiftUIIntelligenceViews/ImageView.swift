import CoreGraphics
import ImageIO
import SwiftUIIntelligence
import QuickLook
import SwiftUI
import UniformTypeIdentifiers

/// A picture that the server found for a description. Pressing it opens the viewer of the system.
struct ImageView: View {
    @Environment(\.host) private var host
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let image: InterfaceNode.Image
    /// The picture that was found last, with the words that it was found for.
    @State private var last: (query: String, picture: InterfacePicture)?
    @State private var isMissing = false
    @State private var opened: URL?

    private var picture: InterfacePicture? { last.flatMap { $0.query == image.query ? $0.picture : nil } }

    /// Everything that can bring a picture. A change starts another try.
    private struct Wanted: Equatable {
        let query: String
        let found: InterfaceDocument.Picture?
        let isGrowing: Bool?
    }

    var body: some View {
        let session = host?.session
        VStack(alignment: .leading, spacing: 4) {
            frame
            if image.caption != nil || picture != nil {
                // The place that a picture comes from belongs to it.
                Text(verbatim: [image.caption, picture?.source].compactMap(\.self).joined(separator: " · "))
                    .font(.caption).foregroundStyle(.secondary).lineLimit(2)
            }
        }
        .task(id: Wanted(query: image.query, found: session?.document.images[image.query], isGrowing: session?.isGrowing)) {
            isMissing = false
            let found = try? await host?.picture?(image.query)
            guard !Task.isCancelled else { return }
            if let found { last = (image.query, found) }
            isMissing = picture == nil && session?.isGrowing != true
        }
        .quickLookPreview($opened)
    }

    private var shape: AnyShape {
        image.isRound == true ? AnyShape(.circle) : AnyShape(.rect(cornerRadius: InterfaceMetrics.surfaceRadius))
    }

    private var frame: some View {
        Color.clear
            .aspectRatio(image.isRound == true ? 1 : image.ratio ?? 4 / 3, contentMode: .fit)
            .modifier(InterfaceGlassSurface(shape: shape))
            .overlay {
                if let picture {
                    Image(decorative: picture.image, scale: 1).resizable().scaledToFill()
                        .transition(reduceMotion ? .identity : .opacity)
                } else if isMissing {
                    // The words stand in for a picture that nobody found.
                    VStack(spacing: 6) {
                        Image(systemName: "photo").imageScale(.large)
                        Text(verbatim: image.label).font(.footnote).multilineTextAlignment(.center)
                    }
                    .foregroundStyle(.secondary).padding(8)
                } else {
                    ProgressView()
                }
            }
            .clipShape(shape)
            .contentShape(.rect)
            .animation(reduceMotion ? nil : .default, value: picture == nil)
            .frame(width: image.width.map { CGFloat($0) })
            .onTapGesture { if let picture { opened = Self.file(picture) } }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text(verbatim: image.label))
            .accessibilityAddTraits(picture == nil ? .isImage : [.isImage, .isButton])
    }

    /// The viewer opens files. The system clears this folder by itself.
    private static func file(_ picture: InterfacePicture) -> URL? {
        let name = picture.title.replacing(/[\/:\p{Cc}]+/, with: " ").trimmingCharacters(in: .whitespaces).prefix(80)
        let folder = FileManager.default.temporaryDirectory.appending(path: "intelligent-ui", directoryHint: .isDirectory)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let url = folder.appending(path: (name.isEmpty ? "Image" : String(name)) + ".jpg")
        guard let file = CGImageDestinationCreateWithURL(url as CFURL, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(file, picture.image, nil)
        return CGImageDestinationFinalize(file) ? url : nil
    }
}

/// Pictures side by side that a person moves through.
struct GalleryView: View {
    @Environment(\.host) private var host
    @ScaledMetric private var scale: CGFloat = 1
    let ids: [InterfaceNode.ID]

    var body: some View {
        ScrollView(.horizontal) {
            HStack(alignment: .top, spacing: 8) {
                ForEach(host?.parts(ids) ?? []) { PartView(part: $0).frame(width: min(280, 190 * scale)) }
            }
            .scrollTargetLayout()
        }
        .scrollTargetBehavior(.viewAligned)
        .scrollIndicators(.never)
    }
}
