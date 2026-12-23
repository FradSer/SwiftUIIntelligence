import SwiftUIIntelligence

/// The example host's icon palette. The SDK renders undeclared icons in the primary color and never
/// infers a tint from an icon name, so the host owns this vocabulary.
public enum ExampleIconTints {
  public static let palette: [String: CardColor] = [
    "food": .green, "meal": .green, "cart": .green, "money": .green, "receipt": .green,
    "sliders": .orange, "tune": .orange, "filter": .orange, "temperature": .orange,
    "checklist": .blue, "drop": .blue,
    "time": .purple, "timer": .purple, "calendar": .purple, "tag": .purple, "ruler": .purple, "scale": .purple,
  ]
}
