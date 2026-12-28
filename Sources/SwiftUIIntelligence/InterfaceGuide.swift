import Foundation

/// The whole language of an interface reply in the words that the model reads: Markdown, JSX between
/// its paragraphs, and JavaScript in `<script>` blocks that share one scope.
///
/// Add `InterfaceGuide.text` to a model's instructions only for a turn whose reader can draw an
/// interface. It is generated from `compiler/guide.ts` by `npm run bundle`, so the guide and the
/// compiler cannot drift apart.
public enum InterfaceGuide {
    public static let text: String = {
        #if SWIFT_PACKAGE
        let bundle = Bundle.module
        #else
        let bundle = Bundle.main
        #endif
        return bundle.url(forResource: "guide", withExtension: "txt")
            .flatMap { try? String(contentsOf: $0, encoding: .utf8) }?
            .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    }()
}
