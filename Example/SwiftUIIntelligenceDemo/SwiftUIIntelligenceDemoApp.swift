import SwiftUI
import SwiftUIIntelligence
import SwiftUIIntelligenceViews

@main struct SwiftUIIntelligenceDemoApp: App {
  private let catalogue = DemoCatalogue.load()
  @State private var appearance: ColorScheme = LaunchOptions.appearance

  var body: some Scene {
    WindowGroup {
      RootView(catalogue: catalogue, appearance: $appearance)
        .preferredColorScheme(appearance)
    }
  }
}

/// Launch arguments used for demos and screenshots.
private enum LaunchOptions {
  static let arguments = ProcessInfo.processInfo.arguments

  static var requestedDemo: String? { value(after: "--demo") }
  static var isStream: Bool { arguments.contains("--stream") }
  static var isCatalogueOpen: Bool { arguments.contains("--catalogue") }
  static var scrollsToBottom: Bool { arguments.contains("--scroll-bottom") }

  static var appearance: ColorScheme {
    value(after: "--appearance") == "light" ? .light : .dark
  }

  private static func value(after flag: String) -> String? {
    guard let index = arguments.firstIndex(of: flag), arguments.indices.contains(index + 1) else { return nil }
    return arguments[index + 1]
  }
}

struct DemoCatalogue: Decodable, Sendable {
  let demos: [DemoReply]
  let stream: StreamReply

  static func load() -> DemoCatalogue {
    guard let url = Bundle.main.url(forResource: "demos", withExtension: "json"),
      let data = try? Data(contentsOf: url),
      let catalogue = try? JSONDecoder().decode(DemoCatalogue.self, from: data)
    else { fatalError("demos.json is missing from the app bundle. Run `npm run demos`.") }
    return catalogue
  }
}

struct DemoReply: Decodable, Identifiable, Sendable {
  let id, title, prompt, blurb, symbol, source, text, program: String
}

struct StreamFrame: Decodable, Sendable {
  let text, program: String
}

struct StreamReply: Decodable, Identifiable, Sendable {
  let id, title, prompt, blurb, symbol: String
  let frames: [StreamFrame]
}

private enum Selection: Hashable {
  case demo(String)
  case stream
}

private enum ChatPalette {
  static let background = Color(uiColor: .systemBackground)
  static let subtleSurface = Color(uiColor: UIColor { traits in
    traits.userInterfaceStyle == .dark
      ? UIColor(white: 1, alpha: 0.07)
      : UIColor(white: 0, alpha: 0.05)
  })
  static let hairline = Color.primary.opacity(0.08)
}

/// Soft, low-saturation color fields under the chat so Liquid Glass has light to refract.
private struct AmbientBackdrop: View {
  @Environment(\.colorScheme) private var colorScheme

  var body: some View {
    ZStack {
      ChatPalette.background
      if colorScheme == .dark {
        glow(.indigo, opacity: 0.20, x: 0.08, y: 0.04, radius: 440)
        glow(.cyan, opacity: 0.11, x: 1.02, y: 0.42, radius: 400)
        glow(.blue, opacity: 0.14, x: 0.35, y: 1.04, radius: 460)
      } else {
        glow(.blue, opacity: 0.18, x: 0.05, y: 0.04, radius: 440)
        glow(.cyan, opacity: 0.14, x: 1.02, y: 0.45, radius: 400)
        glow(.indigo, opacity: 0.11, x: 0.35, y: 1.04, radius: 460)
      }
    }
    .ignoresSafeArea()
  }

  private func glow(_ color: Color, opacity: Double, x: CGFloat, y: CGFloat, radius: CGFloat) -> some View {
    RadialGradient(
      colors: [color.opacity(opacity), color.opacity(0)],
      center: .init(x: x, y: y),
      startRadius: 0,
      endRadius: radius
    )
  }
}

private struct RootView: View {
  let catalogue: DemoCatalogue
  @Binding var appearance: ColorScheme
  @State private var selection: Selection
  @State private var isCatalogueOpen: Bool
  @State private var draft = ""
  @State private var showsSendNotice = false

  init(catalogue: DemoCatalogue, appearance: Binding<ColorScheme>) {
    self.catalogue = catalogue
    _appearance = appearance
    if let requested = LaunchOptions.requestedDemo, catalogue.demos.contains(where: { $0.id == requested }) {
      _selection = State(initialValue: .demo(requested))
    } else if LaunchOptions.isStream {
      _selection = State(initialValue: .stream)
    } else {
      _selection = State(initialValue: catalogue.demos.first.map { .demo($0.id) } ?? .stream)
    }
    _isCatalogueOpen = State(initialValue: LaunchOptions.isCatalogueOpen)
  }

  private var activeTitle: String {
    switch selection {
    case let .demo(id): catalogue.demos.first { $0.id == id }?.title ?? "SwiftUIIntelligence"
    case .stream: catalogue.stream.title
    }
  }

  var body: some View {
    GlassEffectContainer(spacing: 18) {
      ZStack {
        AmbientBackdrop()

        Group {
          switch selection {
          case let .demo(id):
            if let demo = catalogue.demos.first(where: { $0.id == id }) {
              DemoChatScreen(demo: demo, draft: $draft)
                .id(id)
            }
          case .stream:
            StreamChatScreen(reply: catalogue.stream, draft: $draft)
              .id("stream")
          }
        }
        .transition(.opacity)
      }
      .overlay(alignment: .top) {
        VStack(spacing: 0) {
          ChatHeader(title: activeTitle, appearance: $appearance) {
            isCatalogueOpen = true
          }
          .padding(.horizontal, 16)
          .padding(.bottom, 8)
          .background(ChatPalette.background.ignoresSafeArea(edges: .top))
          LinearGradient(
            colors: [ChatPalette.background, ChatPalette.background.opacity(0)],
            startPoint: .top, endPoint: .bottom
          )
          .frame(height: 28)
          .allowsHitTesting(false)
        }
      }
      .safeAreaInset(edge: .bottom, spacing: 0) {
        Composer(draft: $draft, onBrowse: { isCatalogueOpen = true }) {
          showsSendNotice = true
        }
        .padding(.horizontal, 16)
        .padding(.top, 20)
        .padding(.bottom, 8)
        .background {
          LinearGradient(
            stops: [
              .init(color: ChatPalette.background.opacity(0), location: 0),
              .init(color: ChatPalette.background.opacity(0.84), location: 0.3),
              .init(color: ChatPalette.background, location: 0.56),
            ],
            startPoint: .top, endPoint: .bottom
          )
          .ignoresSafeArea(edges: .bottom)
          .allowsHitTesting(false)
        }
      }
    }
    .sheet(isPresented: $isCatalogueOpen) {
      CatalogueSheet(catalogue: catalogue, selection: selection) { next in
        selection = next
        draft = ""
        isCatalogueOpen = false
      }
      .preferredColorScheme(appearance)
    }
    .alert("No model connected", isPresented: $showsSendNotice) {
      Button("OK", role: .cancel) {}
    } message: {
      Text(
        "This demo app replays compiled replies. Drafts from send(...) appear in the composer so you can edit them before a model host receives them."
      )
    }
  }
}

// MARK: - Chrome

private struct ChatHeader: View {
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  let title: String
  @Binding var appearance: ColorScheme
  let onBrowse: () -> Void

  var body: some View {
    HStack(spacing: 10) {
      GlassCircleButton(symbol: "line.3.horizontal", label: "Browse demos", action: onBrowse)
      Spacer(minLength: 8)
      Text(title)
        .font(.subheadline.weight(.semibold))
        .foregroundStyle(.primary.opacity(0.88))
        .lineLimit(1)
        .frame(maxWidth: 190)
      Spacer(minLength: 8)
      GlassCircleButton(
        symbol: appearance == .dark ? "sun.max" : "moon",
        label: appearance == .dark ? "Use light appearance" : "Use dark appearance"
      ) {
        if reduceMotion {
          appearance = appearance == .dark ? .light : .dark
        } else {
          withAnimation(.snappy(duration: 0.25)) {
            appearance = appearance == .dark ? .light : .dark
          }
        }
      }
    }
    .frame(height: 44)
  }
}

/// Native Liquid Glass wrapper with Reduce Transparency fallback for the demo shell.
private struct DemoGlass<S: Shape>: ViewModifier {
  @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
  let shape: S
  var isInteractive = false
  var tint: Color?

  func body(content: Content) -> some View {
    if reduceTransparency {
      content
        .background(tint?.opacity(0.22) ?? ChatPalette.subtleSurface, in: shape)
        .overlay { shape.stroke(ChatPalette.hairline, lineWidth: 0.5) }
    } else {
      let base: Glass = tint.map { .regular.tint($0) } ?? .regular
      content.glassEffect(isInteractive ? base.interactive() : base, in: shape)
    }
  }
}

private struct GlassCircleButton: View {
  let symbol: String
  let label: String
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      Image(systemName: symbol)
        .font(.system(size: 16, weight: .semibold))
        .frame(width: 40, height: 40)
        .contentShape(.circle)
    }
    .buttonStyle(.plain)
    .modifier(DemoGlass(shape: .circle, isInteractive: true))
    .accessibilityLabel(Text(label))
  }
}

private struct Composer: View {
  @Binding var draft: String
  let onBrowse: () -> Void
  let onSend: () -> Void
  @FocusState private var isFocused: Bool

  private var hasText: Bool {
    !draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
  }

  var body: some View {
    HStack(alignment: .bottom, spacing: 6) {
      Button(action: onBrowse) {
        Image(systemName: "plus")
          .font(.system(size: 18, weight: .medium))
          .frame(width: 36, height: 36)
          .contentShape(.circle)
      }
      .buttonStyle(.plain)
      .accessibilityLabel(Text("Browse demos"))

      TextField("Send a message", text: $draft, axis: .vertical)
        .textFieldStyle(.plain)
        .font(.body)
        .lineLimit(1...4)
        .focused($isFocused)
        .submitLabel(.send)
        .onSubmit { if hasText { onSend() } }
        .padding(.vertical, 7)

      sendButton
    }
    .padding(.leading, 8)
    .padding(.trailing, 9)
    .padding(.vertical, 7)
    .modifier(DemoGlass(shape: .rect(cornerRadius: 27)))
  }

  @ViewBuilder private var sendButton: some View {
    let button = Button(action: onSend) {
      Image(systemName: "arrow.up")
        .font(.system(size: 15, weight: .bold))
        .foregroundStyle(hasText ? Color.white : Color.secondary.opacity(0.55))
        .frame(width: 34, height: 34)
        .contentShape(.circle)
    }
    .buttonStyle(.plain)
    .disabled(!hasText)
    .accessibilityLabel(Text("Send draft"))
    if hasText {
      button.modifier(DemoGlass(shape: .circle, isInteractive: true, tint: .accentColor.opacity(0.88)))
    } else {
      button
    }
  }
}

private struct PromptBubble: View {
  let text: String

  var body: some View {
    HStack {
      Spacer(minLength: 44)
      Text(text)
        .font(.body)
        .foregroundStyle(.primary)
        .multilineTextAlignment(.leading)
        .fixedSize(horizontal: false, vertical: true)
        .padding(.horizontal, 16)
        .padding(.vertical, 11)
        .modifier(DemoGlass(shape: .rect(cornerRadius: 24, style: .continuous)))
    }
    .frame(maxWidth: .infinity, alignment: .trailing)
  }
}

// MARK: - Chat screens

private struct ChatScrollView<Content: View>: View {
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  let prompt: String
  let scrollKey: Int?
  @ViewBuilder let content: () -> Content

  var body: some View {
    ScrollViewReader { proxy in
      ScrollView {
        VStack(alignment: .leading, spacing: 22) {
          PromptBubble(text: prompt)
          content()
            .frame(maxWidth: .infinity, alignment: .leading)
          Color.clear.frame(height: 1).id("chat-bottom")
        }
        .frame(maxWidth: 680, alignment: .leading)
        .frame(maxWidth: .infinity, alignment: .center)
        .padding(.horizontal, 20)
        .padding(.top, 64)
        .padding(.bottom, 24)
      }
      .scrollDismissesKeyboard(.interactively)
      .onAppear { scroll(using: proxy) }
      .onChange(of: scrollKey) { scroll(using: proxy) }
    }
  }

  private func scroll(using proxy: ScrollViewProxy) {
    guard scrollKey != nil else { return }
    DispatchQueue.main.async {
      if reduceMotion {
        proxy.scrollTo("chat-bottom", anchor: .bottom)
      } else {
        withAnimation(.easeOut(duration: 0.2)) {
          proxy.scrollTo("chat-bottom", anchor: .bottom)
        }
      }
    }
  }
}

private struct DemoChatScreen: View {
  let demo: DemoReply
  @Binding var draft: String
  @State private var session: InterfaceSession

  init(demo: DemoReply, draft: Binding<String>) {
    self.demo = demo
    _draft = draft
    _session = State(initialValue: InterfaceSession(InterfaceDocument(program: demo.program), patience: 80))
  }

  var body: some View {
    let bottomKey = LaunchOptions.scrollsToBottom ? (session.phase == .running ? 1 : 0) : nil
    ChatScrollView(prompt: demo.prompt, scrollKey: bottomKey) {
      if session.phase == .failed {
        MarkdownText(markdown: demo.text)
      } else {
        InterfaceView(session, send: { draft = $0 }, picture: { _ in nil }) { markdown, _ in
          MarkdownText(markdown: markdown)
        }
      }
    }
  }
}

private struct StreamChatScreen: View {
  let reply: StreamReply
  @Binding var draft: String
  @State private var session: InterfaceSession
  @State private var frame = 1

  init(reply: StreamReply, draft: Binding<String>) {
    self.reply = reply
    _draft = draft
    let first = reply.frames.first?.program ?? "($)=>[]"
    _session = State(
      initialValue: InterfaceSession(InterfaceDocument(program: first), isGrowing: reply.frames.count > 1, patience: 0))
  }

  var body: some View {
    ChatScrollView(prompt: reply.prompt, scrollKey: frame) {
      VStack(alignment: .leading, spacing: 14) {
        StreamingStatus(frame: frame, total: reply.frames.count)
        if session.phase == .failed {
          MarkdownText(markdown: reply.frames[min(frame - 1, reply.frames.count - 1)].text)
        } else {
          InterfaceView(session, send: { draft = $0 }, picture: { _ in nil }) { markdown, _ in
            MarkdownText(markdown: markdown)
          }
        }
      }
    }
    .task(id: reply.id) {
      guard reply.frames.count > 1 else { return }
      for index in 1..<reply.frames.count {
        try? await Task.sleep(for: .milliseconds(260))
        guard !Task.isCancelled else { return }
        frame = index + 1
        session.show(
          InterfaceDocument(program: reply.frames[index].program),
          isGrowing: index < reply.frames.count - 1)
      }
    }
  }
}

private struct StreamingStatus: View {
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  let frame: Int
  let total: Int

  var body: some View {
    VStack(alignment: .leading, spacing: 7) {
      HStack(spacing: 8) {
        Text(frame < total ? "Streaming preview" : "Complete")
          .font(.caption.weight(.medium))
          .foregroundStyle(.secondary)
        Spacer(minLength: 8)
        Text("\(frame) / \(total)")
          .font(.caption.monospacedDigit())
          .foregroundStyle(.tertiary)
      }
      GeometryReader { geometry in
        ZStack(alignment: .leading) {
          Capsule().fill(ChatPalette.hairline)
          Capsule()
            .fill(Color.primary.opacity(0.32))
            .frame(width: geometry.size.width * CGFloat(frame) / CGFloat(max(1, total)))
        }
      }
      .frame(height: 2)
      .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: frame)
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(Text("Streaming preview"))
    .accessibilityValue(Text("\(frame) of \(total)"))
  }
}

// MARK: - Catalogue

private struct CatalogueSheet: View {
  let catalogue: DemoCatalogue
  let selection: Selection
  let onSelect: (Selection) -> Void
  @Environment(\.dismiss) private var dismiss

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 24) {
        HStack(alignment: .top, spacing: 12) {
          VStack(alignment: .leading, spacing: 5) {
            Text("Explore")
              .font(.largeTitle.bold())
              .tracking(-0.6)
            Text("Compiled Markdown + JSX replies, drawn with native SwiftUI.")
              .font(.subheadline)
              .foregroundStyle(.secondary)
              .fixedSize(horizontal: false, vertical: true)
          }
          Spacer(minLength: 8)
          Button { dismiss() } label: {
            Image(systemName: "xmark")
              .font(.system(size: 13, weight: .semibold))
              .frame(width: 36, height: 36)
              .contentShape(.circle)
          }
          .buttonStyle(.plain)
          .modifier(DemoGlass(shape: .circle, isInteractive: true))
          .accessibilityLabel(Text("Close"))
        }
        .padding(.top, 10)

        section("Interactive replies") {
          VStack(spacing: 0) {
            ForEach(Array(catalogue.demos.enumerated()), id: \.element.id) { index, demo in
              if index > 0 {
                Divider().overlay(ChatPalette.hairline).padding(.leading, 54)
              }
              CatalogueRow(
                symbol: demo.symbol,
                title: demo.title,
                subtitle: demo.prompt,
                isSelected: selection == .demo(demo.id)
              ) {
                onSelect(.demo(demo.id))
              }
            }
          }
        }

        section("Streaming") {
          CatalogueRow(
            symbol: catalogue.stream.symbol,
            title: catalogue.stream.title,
            subtitle: catalogue.stream.prompt,
            isSelected: selection == .stream
          ) {
            onSelect(.stream)
          }
        }
      }
      .padding(.horizontal, 20)
      .padding(.bottom, 36)
    }
    .background { AmbientBackdrop() }
    .presentationBackground(.clear)
    .presentationDragIndicator(.visible)
  }

  private func section<Content: View>(_ title: String, @ViewBuilder content: () -> Content) -> some View {
    VStack(alignment: .leading, spacing: 8) {
      Text(title.uppercased())
        .font(.caption.weight(.semibold))
        .tracking(0.6)
        .foregroundStyle(.secondary)
      content()
    }
  }
}

private struct CatalogueRow: View {
  let symbol: String
  let title: String
  let subtitle: String
  let isSelected: Bool
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      HStack(spacing: 14) {
        Image(systemName: symbol)
          .font(.system(size: 16, weight: .semibold))
          .foregroundStyle(isSelected ? Color.white : Color.primary)
          .frame(width: 40, height: 40)
          .modifier(DemoGlass(
            shape: .rect(cornerRadius: 13, style: .continuous),
            isInteractive: true,
            tint: isSelected ? .accentColor.opacity(0.88) : nil
          ))
        VStack(alignment: .leading, spacing: 2) {
          Text(title)
            .font(.body.weight(.semibold))
            .foregroundStyle(.primary)
          Text(subtitle)
            .font(.subheadline)
            .foregroundStyle(.secondary)
            .lineLimit(2)
            .multilineTextAlignment(.leading)
        }
        Spacer(minLength: 8)
        Image(systemName: "chevron.right")
          .font(.footnote.weight(.semibold))
          .foregroundStyle(.tertiary)
      }
      .padding(.vertical, 11)
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .accessibilityAddTraits(isSelected ? .isSelected : [])
  }
}

// MARK: - Host Markdown

/// Host Markdown renderer: headings, paragraphs, lists, quotes, code and tables, with inline Markdown.
private struct MarkdownText: View {
  let markdown: String

  var body: some View {
    let blocks = MarkdownBlock.parse(markdown)
    VStack(alignment: .leading, spacing: 0) {
      ForEach(Array(blocks.enumerated()), id: \.offset) { index, block in
        blockView(block)
          .padding(.top, topPadding(for: block, isFirst: index == 0))
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .multilineTextAlignment(.leading)
  }

  private func topPadding(for block: MarkdownBlock, isFirst: Bool) -> CGFloat {
    guard !isFirst else { return 0 }
    return switch block {
    case .heading: 26
    case .rule: 18
    default: 16
    }
  }

  @ViewBuilder private func blockView(_ block: MarkdownBlock) -> some View {
    switch block {
    case let .heading(level, text):
      Text(inline(text))
        .font(headingFont(level))
        .tracking(-0.2)
        .foregroundStyle(.primary)
        .accessibilityAddTraits(.isHeader)
    case let .paragraph(text):
      Text(inline(text))
        .font(.body)
        .lineSpacing(5)
        .foregroundStyle(.primary)
        .fixedSize(horizontal: false, vertical: true)
    case let .list(items):
      VStack(alignment: .leading, spacing: 8) {
        ForEach(Array(items.enumerated()), id: \.offset) { _, item in
          HStack(alignment: .firstTextBaseline, spacing: 10) {
            if let isChecked = item.checked {
              Image(systemName: isChecked ? "checkmark.square.fill" : "square")
                .font(.body)
                .foregroundStyle(isChecked ? Color.accentColor : .secondary)
                .frame(minWidth: 16, alignment: .leading)
            } else {
              Text(verbatim: item.marker)
                .font(item.ordered ? .body.monospacedDigit() : .body)
                .foregroundStyle(.secondary)
                .frame(minWidth: item.ordered ? 22 : 12, alignment: .leading)
            }
            Text(inline(item.text))
              .font(.body)
              .lineSpacing(4)
              .frame(maxWidth: .infinity, alignment: .leading)
              .fixedSize(horizontal: false, vertical: true)
          }
          .padding(.leading, CGFloat(min(item.level, 4)) * 18)
        }
      }
    case let .math(expression):
      ScrollView(.horizontal) {
        Text(verbatim: NativeMath.format(expression))
          .font(.system(.title3, design: .serif))
          .foregroundStyle(.primary)
          .frame(maxWidth: .infinity, alignment: .center)
          .padding(.vertical, 10)
          .padding(.horizontal, 14)
      }
      .scrollIndicators(.hidden)
      .frame(maxWidth: .infinity)
      .modifier(DemoGlass(shape: .rect(cornerRadius: 14, style: .continuous)))
      .accessibilityLabel(Text(verbatim: expression))
    case let .quote(text):
      HStack(alignment: .top, spacing: 12) {
        Capsule()
          .fill(Color.primary.opacity(0.22))
          .frame(width: 3)
        Text(inline(text))
          .font(.body)
          .italic()
          .foregroundStyle(.secondary)
          .lineSpacing(4)
      }
      .fixedSize(horizontal: false, vertical: true)
    case let .code(text, language):
      VStack(alignment: .leading, spacing: 6) {
        if let language, !language.isEmpty {
          Text(verbatim: language.uppercased())
            .font(.caption2.weight(.semibold))
            .tracking(0.4)
            .foregroundStyle(.secondary)
        }
        ScrollView(.horizontal) {
          Text(verbatim: text)
            .font(.system(.footnote, design: .monospaced))
            .foregroundStyle(.primary)
            .textSelection(.enabled)
        }
        .scrollIndicators(.hidden)
      }
      .padding(14)
      .frame(maxWidth: .infinity, alignment: .leading)
      .modifier(DemoGlass(shape: .rect(cornerRadius: 16, style: .continuous)))
    case .rule:
      Rectangle()
        .fill(ChatPalette.hairline)
        .frame(height: 1)
    case let .table(head, rows):
      MarkdownFallbackTable(head: head, rows: rows)
    }
  }

  private func headingFont(_ level: Int) -> Font {
    switch level {
    case 1: .title.bold()
    case 2: .title2.bold()
    case 3: .title3.weight(.semibold)
    default: .headline
    }
  }

  private func inline(_ text: String) -> AttributedString {
    let rendered = NativeMath.replaceInline(in: text)
    let options = AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace)
    var attributed = (try? AttributedString(markdown: rendered, options: options)) ?? AttributedString(rendered)
    for run in attributed.runs {
      if run.inlinePresentationIntent?.contains(.code) == true {
        attributed[run.range].font = .system(.body, design: .monospaced)
        attributed[run.range].backgroundColor = ChatPalette.subtleSurface
        attributed[run.range].foregroundColor = .primary
      } else if run.link != nil {
        attributed[run.range].foregroundColor = .accentColor
      }
    }
    return attributed
  }
}

/// Minimal table for Markdown shown without a compiled program, such as a failed-program fallback.
private struct MarkdownFallbackTable: View {
  let head: [String]
  let rows: [[String]]

  var body: some View {
    Grid(alignment: .topLeading, horizontalSpacing: 12, verticalSpacing: 0) {
      if head.contains(where: { !$0.isEmpty }) {
        GridRow {
          ForEach(head.indices, id: \.self) { column in
            Text(inlineMarkdown(head[column])).font(.subheadline.weight(.semibold)).frame(maxWidth: .infinity, alignment: .leading)
          }
        }
        .padding(.bottom, 10)
        Rectangle().fill(ChatPalette.hairline).frame(height: 1).gridCellUnsizedAxes(.horizontal)
      }
      ForEach(Array(rows.enumerated()), id: \.offset) { index, row in
        if index > 0 {
          Rectangle().fill(ChatPalette.hairline).frame(height: 1).gridCellUnsizedAxes(.horizontal)
        }
        GridRow {
          ForEach(Array(row.enumerated()), id: \.offset) { column, cell in
            Text(inlineMarkdown(cell))
              .font(.body)
              .frame(maxWidth: .infinity, alignment: column == 0 ? .leading : .trailing)
              .padding(.vertical, 11)
          }
        }
        .monospacedDigit()
      }
    }
  }

  private func inlineMarkdown(_ text: String) -> AttributedString {
    let options = AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace)
    return (try? AttributedString(markdown: text, options: options)) ?? AttributedString(text)
  }
}

private enum NativeMath {
  private static let symbols: [(String, String)] = [
    ("\\alpha", "α"), ("\\beta", "β"), ("\\gamma", "γ"), ("\\delta", "δ"),
    ("\\epsilon", "ε"), ("\\theta", "θ"), ("\\lambda", "λ"), ("\\mu", "μ"),
    ("\\pi", "π"), ("\\sigma", "σ"), ("\\phi", "φ"), ("\\omega", "ω"),
    ("\\Delta", "Δ"), ("\\Sigma", "Σ"), ("\\Omega", "Ω"),
    ("\\times", "×"), ("\\cdot", "·"), ("\\div", "÷"), ("\\pm", "±"),
    ("\\leq", "≤"), ("\\geq", "≥"), ("\\neq", "≠"), ("\\approx", "≈"),
    ("\\equiv", "≡"), ("\\infty", "∞"), ("\\sum", "∑"), ("\\prod", "∏"),
    ("\\int", "∫"), ("\\partial", "∂"), ("\\nabla", "∇"),
    ("\\rightarrow", "→"), ("\\to", "→"), ("\\leftarrow", "←"), ("\\Rightarrow", "⇒"),
    ("\\in", "∈"), ("\\notin", "∉"), ("\\subset", "⊂"), ("\\forall", "∀"), ("\\exists", "∃"),
    ("\\degree", "°"), ("\\circ", "°"),
  ]
  private static let superscripts: [Character: Character] = [
    "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹",
    "+": "⁺", "-": "⁻", "=": "⁼", "(": "⁽", ")": "⁾", "n": "ⁿ", "i": "ⁱ",
  ]
  private static let subscripts: [Character: Character] = [
    "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄", "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉",
    "+": "₊", "-": "₋", "=": "₌", "(": "₍", ")": "₎", "a": "ₐ", "e": "ₑ", "i": "ᵢ", "n": "ₙ", "x": "ₓ",
  ]

  static func replaceInline(in text: String) -> String {
    guard text.contains("$") else { return text }
    var output = ""
    var index = text.startIndex
    while index < text.endIndex {
      let ch = text[index]
      if ch == "`" {
        var runEnd = index
        while runEnd < text.endIndex, text[runEnd] == "`" { runEnd = text.index(after: runEnd) }
        let fence = text[index..<runEnd]
        var search = runEnd
        var closed: String.Index?
        while search < text.endIndex {
          if text[search] == "`" {
            var candEnd = search
            while candEnd < text.endIndex, text[candEnd] == "`" { candEnd = text.index(after: candEnd) }
            if text[search..<candEnd] == fence {
              closed = candEnd
              break
            }
            search = candEnd
            continue
          }
          search = text.index(after: search)
        }
        let end = closed ?? runEnd
        output.append(contentsOf: text[index..<end])
        index = end
        continue
      }
      if ch == "\\", text.index(after: index) < text.endIndex {
        let next = text.index(after: index)
        output.append(ch)
        output.append(text[next])
        index = text.index(after: next)
        continue
      }
      guard ch == "$" else {
        output.append(ch)
        index = text.index(after: index)
        continue
      }
      let start = text.index(after: index)
      guard start < text.endIndex, text[start] != "$" else {
        output.append(ch)
        index = start
        continue
      }
      var close = start
      var foundEnd: String.Index?
      while close < text.endIndex, text[close] != "\n" {
        if text[close] == "`" { break }
        if text[close] == "\\", text.index(after: close) < text.endIndex {
          close = text.index(close, offsetBy: 2)
          continue
        }
        if text[close] == "$" {
          foundEnd = close
          break
        }
        close = text.index(after: close)
      }
      if let foundEnd {
        let afterClose = text.index(after: foundEnd)
        let followedByDigit = afterClose < text.endIndex && text[afterClose].isNumber
        let inner = String(text[start..<foundEnd])
        let isCurrency =
          followedByDigit || inner.isEmpty || inner.first == " " || inner.last == " "
          || inner.allSatisfy { $0.isNumber || $0 == "," || $0 == "." }
        if !isCurrency {
          output.append(format(inner))
          index = afterClose
          continue
        }
      }
      output.append(ch)
      index = start
    }
    return output
  }

  static func format(_ latex: String) -> String {
    var result = latex.trimmingCharacters(in: .whitespacesAndNewlines)
    while let range = result.range(of: "\\frac{") {
      guard let first = balancedBraces(in: result, from: result.index(before: range.upperBound)),
        first.end < result.endIndex, result[first.end] == "{",
        let second = balancedBraces(in: result, from: first.end)
      else { break }
      let replacement = "(\(first.inner)) / (\(second.inner))"
      result.replaceSubrange(range.lowerBound..<second.end, with: replacement)
    }
    while let range = result.range(of: "\\sqrt{") {
      guard let body = balancedBraces(in: result, from: result.index(before: range.upperBound)) else { break }
      result.replaceSubrange(range.lowerBound..<body.end, with: "√(\(body.inner))")
    }
    for (command, glyph) in symbols {
      result = result.replacingOccurrences(of: command, with: glyph)
    }
    result = result.replacing(/\^\{([^}]+)\}|\^([0-9ni+-])/) { match in
      mapChars(String(match.1 ?? match.2 ?? ""), using: superscripts, fallbackPrefix: "^")
    }
    result = result.replacing(/_\{([^}]+)\}|_([0-9aeinx+-])/) { match in
      mapChars(String(match.1 ?? match.2 ?? ""), using: subscripts, fallbackPrefix: "_")
    }
    return result.replacingOccurrences(of: "\\{", with: "{").replacingOccurrences(of: "\\}", with: "}")
  }

  private static func mapChars(_ text: String, using table: [Character: Character], fallbackPrefix: String) -> String {
    let mapped = text.compactMap { table[$0] }
    return mapped.count == text.count ? String(mapped) : "\(fallbackPrefix)(\(text))"
  }

  private static func balancedBraces(in text: String, from open: String.Index) -> (inner: String, end: String.Index)? {
    var depth = 0
    var cursor = open
    let contentStart = text.index(after: open)
    while cursor < text.endIndex {
      if text[cursor] == "{" { depth += 1 }
      else if text[cursor] == "}" {
        depth -= 1
        if depth == 0 {
          return (String(text[contentStart..<cursor]), text.index(after: cursor))
        }
      }
      cursor = text.index(after: cursor)
    }
    return nil
  }
}

private enum MarkdownBlock {
  struct ListEntry {
    let text: String
    let marker: String
    let ordered: Bool
    let level: Int
    let checked: Bool?
  }
  case heading(Int, String)
  case paragraph(String)
  case list([ListEntry])
  case math(String)
  case quote(String)
  case code(String, String?)
  case rule
  case table([String], [[String]])

  static func parse(_ source: String) -> [MarkdownBlock] {
    var blocks: [MarkdownBlock] = []
    let lines = source
      .replacingOccurrences(of: "\r\n", with: "\n")
      .split(separator: "\n", omittingEmptySubsequences: false)
      .map(String.init)
    var index = 0
    while index < lines.count {
      let rawLine = lines[index]
      let line = rawLine.trimmingCharacters(in: .whitespaces)
      if line.isEmpty {
        index += 1
        continue
      }
      if line.hasPrefix("$$") {
        let rest = String(line.dropFirst(2))
        if let end = rest.range(of: "$$") {
          blocks.append(.math(String(rest[..<end.lowerBound])))
          index += 1
        } else {
          var mathLines = [rest]
          index += 1
          while index < lines.count {
            let next = lines[index].trimmingCharacters(in: .whitespaces)
            if let end = next.range(of: "$$") {
              mathLines.append(String(next[..<end.lowerBound]))
              index += 1
              break
            }
            mathLines.append(next)
            index += 1
          }
          blocks.append(.math(mathLines.joined(separator: " ")))
        }
        continue
      }
      if line.hasPrefix("```") || line.hasPrefix("~~~") {
        let fence = String(line.prefix(3))
        let language = String(line.dropFirst(3)).trimmingCharacters(in: .whitespaces)
        var codeLines: [String] = []
        index += 1
        while index < lines.count, !lines[index].trimmingCharacters(in: .whitespaces).hasPrefix(fence) {
          codeLines.append(lines[index])
          index += 1
        }
        if index < lines.count { index += 1 }
        blocks.append(.code(codeLines.joined(separator: "\n"), language.isEmpty ? nil : language))
        continue
      }
      if let heading = heading(line) {
        blocks.append(heading)
        index += 1
        continue
      }
      if line == "---" || line == "***" || line == "___" {
        blocks.append(.rule)
        index += 1
        continue
      }
      if isTableStart(lines, at: index) {
        let head = splitRow(line)
        var rows: [[String]] = []
        index += 2
        while index < lines.count {
          let next = lines[index].trimmingCharacters(in: .whitespaces)
          guard next.hasPrefix("|"), !next.isEmpty else { break }
          rows.append(splitRow(next))
          index += 1
        }
        blocks.append(.table(head, rows))
        continue
      }
      if let first = listItem(rawLine, fallbackIndex: 1) {
        var entries = [first]
        var counters: [Int: Int] = first.ordered ? [first.level: 1] : [:]
        index += 1
        while index < lines.count {
          let nextRaw = lines[index]
          let nextTrim = nextRaw.trimmingCharacters(in: .whitespaces)
          guard !nextTrim.isEmpty else { break }
          let probe = listItem(nextRaw, fallbackIndex: 1)
          guard let item = probe else { break }
          if item.ordered {
            let number = (counters[item.level] ?? 0) + 1
            counters[item.level] = number
            entries.append(.init(text: item.text, marker: "\(number).", ordered: true, level: item.level, checked: nil))
          } else {
            counters[item.level] = nil
            entries.append(item)
          }
          index += 1
        }
        blocks.append(.list(entries))
        continue
      }
      if line.hasPrefix(">") {
        var quoteLines: [String] = []
        while index < lines.count {
          let next = lines[index].trimmingCharacters(in: .whitespaces)
          guard next.hasPrefix(">") else { break }
          quoteLines.append(String(next.dropFirst()).trimmingCharacters(in: .whitespaces))
          index += 1
        }
        blocks.append(.quote(softJoin(quoteLines)))
        continue
      }
      var paragraph = [line]
      index += 1
      while index < lines.count {
        let nextRaw = lines[index]
        let next = nextRaw.trimmingCharacters(in: .whitespaces)
        if next.isEmpty || heading(next) != nil || next.hasPrefix("```") || next.hasPrefix("~~~")
          || next.hasPrefix("$$") || listItem(nextRaw, fallbackIndex: 1) != nil || next.hasPrefix(">")
          || next == "---" || next == "***" || next == "___" || isTableStart(lines, at: index)
        {
          break
        }
        paragraph.append(next)
        index += 1
      }
      blocks.append(.paragraph(softJoin(paragraph)))
    }
    return blocks
  }

  private static func heading(_ line: String) -> MarkdownBlock? {
    let hashes = line.prefix { $0 == "#" }.count
    guard (1...6).contains(hashes) else { return nil }
    let rest = line.dropFirst(hashes)
    guard rest.hasPrefix(" ") else { return nil }
    let text = rest.trimmingCharacters(in: .whitespaces)
    return text.isEmpty ? nil : .heading(hashes, text)
  }

  private static func listItem(_ rawLine: String, fallbackIndex: Int) -> ListEntry? {
    let indent = rawLine.prefix { $0 == " " || $0 == "\t" }.reduce(0) { $0 + ($1 == "\t" ? 2 : 1) }
    let level = indent / 2
    let line = rawLine.trimmingCharacters(in: .whitespaces)
    for marker in ["- ", "* ", "+ "] where line.hasPrefix(marker) {
      let body = String(line.dropFirst(marker.count)).trimmingCharacters(in: .whitespaces)
      if body.hasPrefix("[x] ") || body.hasPrefix("[X] ") {
        return .init(text: String(body.dropFirst(4)), marker: "•", ordered: false, level: level, checked: true)
      }
      if body.hasPrefix("[ ] ") {
        return .init(text: String(body.dropFirst(4)), marker: "•", ordered: false, level: level, checked: false)
      }
      return body.isEmpty ? nil : .init(text: body, marker: "•", ordered: false, level: level, checked: nil)
    }
    let digits = line.prefix { $0.isNumber }
    guard !digits.isEmpty else { return nil }
    let rest = line.dropFirst(digits.count)
    guard rest.hasPrefix(". ") || rest.hasPrefix(") ") else { return nil }
    let text = String(rest.dropFirst(2)).trimmingCharacters(in: .whitespaces)
    return text.isEmpty ? nil : .init(text: text, marker: "\(fallbackIndex).", ordered: true, level: level, checked: nil)
  }

  private static func isTableStart(_ lines: [String], at index: Int) -> Bool {
    let line = lines[index].trimmingCharacters(in: .whitespaces)
    guard line.hasPrefix("|"), lines.indices.contains(index + 1) else { return false }
    let separator = lines[index + 1].trimmingCharacters(in: .whitespaces)
    guard separator.hasPrefix("|") else { return false }
    let cells = splitRow(separator)
    return !cells.isEmpty && cells.allSatisfy { cell in
      let trimmed = cell.trimmingCharacters(in: .whitespaces)
      return !trimmed.isEmpty && trimmed.allSatisfy { $0 == "-" || $0 == ":" } && trimmed.contains("-")
    }
  }

  private static func splitRow(_ line: String) -> [String] {
    var cells = line.trimmingCharacters(in: .whitespaces)
    if cells.hasPrefix("|") { cells.removeFirst() }
    if cells.hasSuffix("|") { cells.removeLast() }
    return cells.split(separator: "|", omittingEmptySubsequences: false).map {
      $0.trimmingCharacters(in: .whitespaces)
    }
  }

  private static func softJoin(_ lines: [String]) -> String {
    var result = ""
    for line in lines where !line.isEmpty {
      if result.isEmpty {
        result = line
      } else if let last = result.last, let first = line.first, last.isASCII && first.isASCII {
        result += " " + line
      } else {
        result += line
      }
    }
    return result
  }
}
