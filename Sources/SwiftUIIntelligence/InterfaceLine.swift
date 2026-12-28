import Foundation

/// One line of an interface on a small display that shows text and bars alone, such as glasses. It says what the parts
/// say at the moment, and a person changes them on another screen.
public enum InterfaceLine: Equatable, Sendable {
    /// Markdown, which can take several lines of the display.
    case text(String)
    case heading(String)
    /// Plain cells in columns: a row of a table, or a label with its value.
    case cells([String], isHeading: Bool)
    /// Following values no longer belong to the columns of the table.
    case end
    /// A share from 0 to 1 of a whole, such as progress, a control on its scale or a bar of a chart.
    case meter(label: String, value: String, share: Double)
    case mark(label: String, isOn: Bool)
}

extension InterfaceLine: Decodable {
    private enum Key: String, CodingKey { case line, text, cells, isHeading, label, value, share, isOn }

    public init(from decoder: any Decoder) throws {
        let fields = try decoder.container(keyedBy: Key.self)
        let kind = try fields.decode(String.self, forKey: .line)
        switch kind {
        case "text": self = .text(try fields.decode(String.self, forKey: .text))
        case "heading": self = .heading(try fields.decode(String.self, forKey: .text))
        case "cells":
            self = .cells(try fields.decode([String].self, forKey: .cells),
                          isHeading: try fields.decodeIfPresent(Bool.self, forKey: .isHeading) == true)
        case "end": self = .end
        case "meter":
            self = .meter(label: try fields.decode(String.self, forKey: .label), value: try fields.decode(String.self, forKey: .value),
                          share: min(1, max(0, try fields.decode(Double.self, forKey: .share))))
        case "mark":
            self = .mark(label: try fields.decode(String.self, forKey: .label), isOn: try fields.decode(Bool.self, forKey: .isOn))
        default: throw DecodingError.dataCorruptedError(forKey: .line, in: fields, debugDescription: "Nothing shows a \(kind).")
        }
    }
}
