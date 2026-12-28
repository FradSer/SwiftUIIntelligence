import SwiftUI

/// An icon by the name of a system symbol or of one that other icon sets use, or as an emoji.
@MainActor enum Symbol {
    private static var known: [String: String?] = [:]

    /// The system symbol for a name, or nil when the system has none like it.
    static func system(_ name: String) -> String? {
        if let found = known[name] { return found }
        let plain = name.lowercased().replacing(/[_\s-]+/, with: ".")
        let found = [name, plain, common[plain.replacing(".", with: "")], plain + ".fill"].lazy.compactMap(\.self).first(where: exists)
        known[name] = .some(found)
        return found
    }

    static func isEmoji(_ name: String) -> Bool {
        name.count <= 3 && name.unicodeScalars.contains { $0.properties.isEmojiPresentation || ($0.properties.isEmoji && $0.value > 0xff) }
    }

    private static func exists(_ name: String) -> Bool {
        #if canImport(UIKit)
        UIImage(systemName: name) != nil
        #else
        NSImage(systemSymbolName: name, accessibilityDescription: nil) != nil
        #endif
    }

    /// Names that the icon sets of the web use for things that the system calls differently.
    private static let common = [
        "activity": "waveform.path.ecg", "alert": "exclamationmark.triangle", "alertcircle": "exclamationmark.circle",
        "alerttriangle": "exclamationmark.triangle", "award": "rosette", "bank": "building.columns", "barchart": "chart.bar",
        "battery": "battery.100", "bike": "bicycle", "building": "building.2", "cake": "birthday.cake", "check": "checkmark",
        "checkcircle": "checkmark.circle", "clipboard": "list.clipboard", "close": "xmark", "coffee": "cup.and.saucer",
        "copy": "doc.on.doc", "creditcard": "creditcard", "dashboard": "gauge", "delete": "trash", "dollar": "dollarsign",
        "dollarsign": "dollarsign", "download": "arrow.down.circle", "droplet": "drop", "edit": "pencil", "email": "envelope",
        "error": "xmark.circle", "externallink": "arrow.up.right.square", "eyeoff": "eye.slash", "favorite": "heart",
        "filter": "line.3.horizontal.decrease", "fire": "flame", "food": "fork.knife", "graduationcap": "graduationcap",
        "help": "questionmark.circle", "helpcircle": "questionmark.circle", "home": "house", "hospital": "cross.case",
        "hotel": "bed.double", "image": "photo", "info": "info.circle", "key": "key", "laptop": "laptopcomputer",
        "linechart": "chart.xyaxis.line", "location": "location", "logout": "rectangle.portrait.and.arrow.right",
        "luggage": "suitcase", "mail": "envelope", "mappin": "mappin", "medal": "medal", "menu": "line.3.horizontal",
        "money": "banknote", "morehorizontal": "ellipsis", "morevertical": "ellipsis", "mountain": "mountain.2",
        "music": "music.note", "navigation": "location.north", "package": "shippingbox", "phone": "phone", "piechart": "chart.pie",
        "pin": "mappin", "plane": "airplane", "question": "questionmark.circle", "rain": "cloud.rain",
        "redo": "arrow.uturn.forward", "refresh": "arrow.clockwise", "refreshcw": "arrow.clockwise",
        "reset": "arrow.counterclockwise", "restaurant": "fork.knife", "rocket": "paperplane",
        "rotateccw": "arrow.counterclockwise", "rotatecw": "arrow.clockwise", "running": "figure.run",
        "save": "square.and.arrow.down", "schedule": "calendar", "school": "graduationcap", "search": "magnifyingglass",
        "send": "paperplane", "settings": "gearshape", "share": "square.and.arrow.up", "shield": "shield", "shoppingbag": "bag",
        "shoppingcart": "cart", "skipback": "backward.end", "skipforward": "forward.end", "snow": "snowflake",
        "sparkles": "sparkles", "success": "checkmark.circle", "sun": "sun.max", "sunny": "sun.max", "target": "target",
        "temperature": "thermometer.medium", "thermometer": "thermometer.medium", "thumbsdown": "hand.thumbsdown",
        "thumbsup": "hand.thumbsup", "ticket": "ticket", "time": "clock", "timer": "timer", "train": "tram",
        "trendingdown": "chart.line.downtrend.xyaxis", "trendingup": "chart.line.uptrend.xyaxis", "trophy": "trophy",
        "umbrella": "umbrella", "undo": "arrow.uturn.backward", "unlock": "lock.open", "upload": "arrow.up.circle",
        "user": "person", "users": "person.2", "utensils": "fork.knife", "video": "video", "volume": "speaker.wave.2",
        "volumeoff": "speaker.slash", "volumex": "speaker.slash", "walk": "figure.walk", "walking": "figure.walk",
        "wallet": "wallet.bifold", "warning": "exclamationmark.triangle", "water": "drop", "wifi": "wifi", "work": "briefcase",
        "x": "xmark", "xcircle": "xmark.circle", "zap": "bolt",
    ]
}

/// Words with the icon that belongs to them. An icon that the system does not know leaves the words alone.
struct IconLabel: View {
    let text: String
    let icon: String?

    var body: some View {
        if let name = icon.flatMap(Symbol.system) {
            if text.isEmpty { Image(systemName: name) } else { Label { Text(verbatim: text) } icon: { Image(systemName: name) } }
        } else if let icon, Symbol.isEmoji(icon) {
            Text(verbatim: text.isEmpty ? icon : "\(icon) \(text)")
        } else {
            Text(verbatim: text.isEmpty ? icon ?? "" : text)
        }
    }
}

extension Color {
    /// The red, green, blue and opacity of an exact color.
    private static func parts(_ name: String) -> [Double]? {
        guard name.hasPrefix("#"), let value = UInt32(name.dropFirst(), radix: 16) else { return nil }
        let digits = name.count == 9 ? value : value << 8 | 0xff
        return [24, 16, 8, 0].map { Double(digits >> $0 & 0xff) / 255 }
    }

    /// How light a color looks from 0 to 1, or nil when that depends on the appearance.
    static func light(_ name: String) -> Double? {
        if name == "white" { return 1 }
        if name == "black" { return 0 }
        guard let parts = parts(name), parts[3] > 0.5 else { return nil }
        return 0.2126 * pow(parts[0], 2.2) + 0.7152 * pow(parts[1], 2.2) + 0.0722 * pow(parts[2], 2.2)
    }

    /// A color by its name in the system, or exactly as `#rrggbb` or `#rrggbbaa`.
    init(interface name: String) {
        if let parts = Self.parts(name) {
            self.init(red: parts[0], green: parts[1], blue: parts[2], opacity: parts[3])
            return
        }
        self = switch name {
        case "secondary": .secondary
        case "tertiary": .tertiaryWords
        case "accent": .accentColor
        case "red": .red
        case "orange": .orange
        case "yellow": .yellow
        case "green": .green
        case "mint": .mint
        case "teal": .teal
        case "cyan": .cyan
        case "blue": .blue
        case "indigo": .indigo
        case "purple": .purple
        case "pink": .pink
        case "brown": .brown
        case "gray": .gray
        case "white": .white
        case "black": .black
        case "clear": .clear
        case "surface": .quietSurface
        default: .primary
        }
    }

    #if canImport(UIKit)
    private static var tertiaryWords: Color { Color(uiColor: .tertiaryLabel) }
    static var quietSurface: Color { Color(uiColor: .secondarySystemFill) }
    #else
    private static var tertiaryWords: Color { Color(nsColor: .tertiaryLabelColor) }
    static var quietSurface: Color { Color(nsColor: .quaternarySystemFill) }
    #endif

    /// The same color behind words. A quiet surface is already faint.
    static func behind(_ name: String) -> Color { name == "surface" ? .quietSurface : Color(interface: name).opacity(0.15) }
}
