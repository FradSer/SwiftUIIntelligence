import Foundation
import SwiftUI

#if canImport(AppKit)
import AppKit
#endif
#if canImport(UIKit)
import UIKit
#endif

/// Hostnames the host app approves for generated image URLs.
///
/// A generated URL is model output and may come from a prompt injection, so nothing is fetched
/// unless its host is listed here. Matching is exact and case-insensitive: a listed host does
/// not approve its subdomains, and a URL with userinfo, another scheme or no host is refused.
public struct ImageHostAllowlist: Sendable, Equatable, ExpressibleByArrayLiteral {
  private let hosts: Set<String>

  public init(_ hosts: Set<String> = []) {
    self.hosts = Set(hosts.map { $0.lowercased() })
  }

  public init(arrayLiteral elements: String...) {
    self.init(Set(elements))
  }

  public func allows(_ url: URL?) -> Bool {
    guard let url, let scheme = url.scheme?.lowercased(), scheme == "https" || scheme == "http",
      let host = url.host?.lowercased(), !host.isEmpty
    else { return false }
    return hosts.contains(host)
  }
}

/// Fetches one image from an approved host.
///
/// A redirect that leaves the allowlist is refused, so an approved host cannot forward the
/// request to a host the app never listed. The session is ephemeral: no cookie, credential or
/// response is written to shared storage.
struct ImageLoader: Sendable {
  static let maximumBytes = 10 * 1024 * 1024
  static let session = URLSession(configuration: .ephemeral)

  let allowlist: ImageHostAllowlist
  var maximumBytes = ImageLoader.maximumBytes
  var timeout: TimeInterval = 30

  /// Returns the response body. The caller decodes it; the loader does not read image content.
  func load(_ url: URL, session: URLSession = ImageLoader.session) async throws -> Data {
    guard allowlist.allows(url) else { throw UIError("Image host is not approved by the host app.") }
    let request = URLRequest(url: url, timeoutInterval: timeout)
    let (bytes, response) = try await session.bytes(for: request, delegate: RedirectPolicy(allowlist))
    guard let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode) else {
      throw UIError("Image request did not succeed.")
    }
    var data = Data()
    for try await byte in bytes {
      guard data.count < maximumBytes else { throw UIError("Image exceeds the size limit.") }
      data.append(byte)
    }
    return data
  }
}

private final class RedirectPolicy: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
  let allowlist: ImageHostAllowlist

  init(_ allowlist: ImageHostAllowlist) {
    self.allowlist = allowlist
  }

  func urlSession(
    _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void
  ) {
    completionHandler(allowlist.allows(request.url) ? request : nil)
  }
}

/// One generated image. Only a URL on an approved host is fetched; anything else shows the
/// placeholder without touching the network.
struct AllowlistedImageView: View {
  let node: UINode
  let allowlist: ImageHostAllowlist
  @State private var phase: Phase = .idle

  /// Reloads when the URL or the host's allowlist changes.
  private struct LoadKey: Equatable {
    let url: String
    let allowlist: ImageHostAllowlist
  }

  private enum Phase {
    case idle, loading, failed
    case loaded(Image)
  }

  var body: some View {
    let ratio = CGFloat(node.aspectRatio ?? 1.4)
    GeometryReader { geometry in
      Group {
        switch phase {
        case .loaded(let image):
          image
            .resizable()
            .aspectRatio(contentMode: .fill)
            .frame(width: geometry.size.width, height: geometry.size.height)
            .clipped()
        case .idle, .loading, .failed:
          ZStack {
            placeholder
            if case .loading = phase { ProgressView() }
          }
        }
      }
      .frame(width: geometry.size.width, height: geometry.size.height)
    }
    .aspectRatio(ratio, contentMode: .fit)
    .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(node.alt.isEmpty ? (node.title.isEmpty ? "Image" : node.title) : node.alt)
    .accessibilityIdentifier(node.id)
    .task(id: LoadKey(url: node.url, allowlist: allowlist)) { await load() }
  }

  private var placeholder: some View {
    ZStack {
      LinearGradient(
        colors: [Color.secondary.opacity(0.12), Color.secondary.opacity(0.06)],
        startPoint: .topLeading,
        endPoint: .bottomTrailing
      )
      VStack(spacing: 6) {
        Image(systemName: SymbolCatalog.systemName(for: node.icon ?? "photo"))
          .font(.title2)
          .foregroundStyle(.secondary)
        if !node.title.isEmpty {
          Text(node.title)
            .font(.caption)
            .foregroundStyle(.secondary)
        }
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
  }

  @MainActor private func load() async {
    guard let url = URL(string: node.url), allowlist.allows(url) else {
      phase = .failed
      return
    }
    if let cached = ImageCache.image(for: url) {
      phase = .loaded(Self.swiftUIImage(cached))
      return
    }
    phase = .loading
    do {
      let data = try await ImageLoader(allowlist: allowlist).load(url)
      guard let image = Self.platformImage(data) else { throw UIError("Image data could not be decoded.") }
      ImageCache.insert(image, for: url)
      phase = .loaded(Self.swiftUIImage(image))
    } catch {
      guard !Task.isCancelled else { return }
      phase = .failed
    }
  }

  private static func platformImage(_ data: Data) -> PlatformImage? { PlatformImage(data: data) }

  private static func swiftUIImage(_ image: PlatformImage) -> Image {
    #if canImport(UIKit)
    Image(uiImage: image)
    #elseif canImport(AppKit)
    Image(nsImage: image)
    #endif
  }
}

#if canImport(UIKit)
typealias PlatformImage = UIImage
#elseif canImport(AppKit)
typealias PlatformImage = NSImage
#endif

/// Decoded images for the current process only, so a rebuilt view does not fetch again.
@MainActor private enum ImageCache {
  private static let storage: NSCache<NSURL, PlatformImage> = {
    let cache = NSCache<NSURL, PlatformImage>()
    cache.countLimit = 64
    return cache
  }()

  static func image(for url: URL) -> PlatformImage? { storage.object(forKey: url as NSURL) }

  static func insert(_ image: PlatformImage, for url: URL) { storage.setObject(image, forKey: url as NSURL) }
}

private struct ImageHostAllowlistKey: EnvironmentKey {
  static let defaultValue = ImageHostAllowlist()
}

extension EnvironmentValues {
  var imageHostAllowlist: ImageHostAllowlist {
    get { self[ImageHostAllowlistKey.self] }
    set { self[ImageHostAllowlistKey.self] = newValue }
  }
}
