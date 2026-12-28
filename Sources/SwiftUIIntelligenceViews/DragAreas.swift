import SwiftUI

#if canImport(UIKit)
import UIKit

/// The places where a person drags something inside an interface, such as a solid to turn. A host that has drags of its
/// own, such as a swipe on a message, leaves the touches that begin here alone.
@MainActor public enum InterfaceDragAreas {
    private static let areas = NSHashTable<UIView>.weakObjects()

    public static func contain(_ touch: UITouch) -> Bool {
        areas.allObjects.contains { $0.window != nil && $0.window === touch.window && $0.bounds.contains(touch.location(in: $0)) }
    }

    struct Area: UIViewRepresentable {
        func makeUIView(context: Context) -> UIView {
            let view = UIView()
            view.isUserInteractionEnabled = false
            areas.add(view)
            return view
        }

        func updateUIView(_ view: UIView, context: Context) {}
    }
}
#endif

extension View {
    /// Keep drags on this view from the host.
    func dragArea() -> some View {
        #if canImport(UIKit)
        background { InterfaceDragAreas.Area() }
        #else
        self
        #endif
    }
}
