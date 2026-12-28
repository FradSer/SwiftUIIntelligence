import CoreGraphics
import Foundation

/// The interface of a model reply: the program that `compiler/` made from it, and the pictures that were found for it.
/// The text of the reply says the same in words, for everyone who cannot run the program.
public struct InterfaceDocument: Codable, Equatable, Sendable {
    /// The version that this library runs. A client names it when it asks for a reply.
    public static let version = 3

    /// What the server knows about a picture. The picture itself comes from the server too, so the site at `url`
    /// learns nothing about the reader.
    public struct Picture: Codable, Hashable, Sendable {
        public let url: String
        public let title: String

        public init(url: String, title: String) {
            self.url = url
            self.title = title
        }
    }

    /// One JavaScript function, or nil when this library cannot read the document.
    public let program: String?
    /// The pictures by the words that describe them.
    public var images: [String: Picture]

    public init(program: String?, images: [String: Picture] = [:]) {
        self.program = program
        self.images = images
    }

    private enum Key: String, CodingKey { case version, program, images }

    /// A document of another version costs the interface, never the message around it.
    public init(from decoder: any Decoder) throws {
        let fields = try? decoder.container(keyedBy: Key.self)
        let isKnown = (try? fields?.decode(Int.self, forKey: .version)) == Self.version
        program = isKnown ? try? fields?.decode(String.self, forKey: .program) : nil
        images = (try? fields?.decode([String: Picture].self, forKey: .images)) ?? [:]
    }

    public func encode(to encoder: any Encoder) throws {
        var fields = encoder.container(keyedBy: Key.self)
        try fields.encode(Self.version, forKey: .version)
        try fields.encodeIfPresent(program, forKey: .program)
        if !images.isEmpty { try fields.encode(images, forKey: .images) }
    }
}

/// A picture that a host loaded for an interface.
public struct InterfacePicture: Sendable {
    public let image: CGImage
    public let title: String
    /// The site that shows it.
    public let source: String

    public init(image: CGImage, title: String, source: String) {
        self.image = image
        self.title = title
        self.source = source
    }
}
