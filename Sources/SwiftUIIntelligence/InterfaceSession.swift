import Foundation
import Observation

/// A live interface. It runs the program of a document and holds the parts that a view shows.
///
/// The program runs beside the main thread. A control shows what a person enters at once, and the answer of the program
/// follows. A session belongs to one message: it stays while the reply grows and while views come and go.
@MainActor @Observable
public final class InterfaceSession {
    public enum Phase: Sendable {
        case starting, running
        /// The program does not work, so the host shows the text of the reply.
        case failed
    }

    public private(set) var phase = Phase.starting
    public private(set) var document: InterfaceDocument
    /// Whether more of the reply is on its way.
    public private(set) var isGrowing: Bool
    /// The parts one under another. Every part is observed by itself.
    public private(set) var root: [InterfacePart] = []
    /// When the program wants to go on by itself. A view that shows the interface calls `wake()` then.
    public private(set) var due: ContinuousClock.Instant?
    /// How many versions of the program have come on the screen.
    @ObservationIgnored public private(set) var versions = 0
    /// The values that a person changed, as JSON. Give them to a new session to open the interface as it was left.
    @ObservationIgnored public private(set) var saved: String?
    /// Called after something changed on the screen, so a host can keep `saved` or update another display.
    @ObservationIgnored public var didChange: (() -> Void)?
    /// Plays the sounds of a program. A host replaces it to keep quiet.
    @ObservationIgnored public var play: @MainActor ([InterfaceTone]) -> Void = TonePlayer.play

    @ObservationIgnored private var parts: [InterfaceNode.ID: InterfacePart] = [:]
    @ObservationIgnored private var engine = Engine()
    @ObservationIgnored private var asked = 0
    @ObservationIgnored private var answered = 0
    @ObservationIgnored private var senders: [Int: (String) -> Void] = [:]
    @ObservationIgnored private var watch: Task<Void, Never>?
    @ObservationIgnored private var readingWaiters: [UUID: ReadingWaiter] = [:]

    @MainActor private final class ReadingWaiter {
        private var continuation: CheckedContinuation<(text: String, lines: [InterfaceLine])?, Never>?
        init(_ continuation: CheckedContinuation<(text: String, lines: [InterfaceLine])?, Never>) {
            self.continuation = continuation
        }
        func resume(_ value: (text: String, lines: [InterfaceLine])?) {
            let pending = continuation
            continuation = nil
            pending?.resume(returning: value)
        }
    }

    /// Most programs are there after a few milliseconds. `patience` waits that long for the first picture, so a list does
    /// not have to move for it.
    public init(_ document: InterfaceDocument, saved: String? = nil, isGrowing: Bool = false, patience milliseconds: Int = 40) {
        self.document = document
        self.isGrowing = isGrowing
        self.saved = saved
        open()
        if phase != .failed, milliseconds > 0 {
            engine.wait(milliseconds)
            collect()
        }
    }

    /// Take a longer version of the reply, or the pictures that were found meanwhile. What a person changed stays.
    public func show(_ document: InterfaceDocument, isGrowing: Bool = false) {
        if self.isGrowing != isGrowing { self.isGrowing = isGrowing }
        guard document != self.document else { return }
        let isNew = document.program != self.document.program
        self.document = document
        if isNew { open() }
    }

    private func open() {
        if let program = document.program { ask(.open(program: program, saved: saved)) } else { restart() }
    }

    public func parts(_ ids: [InterfaceNode.ID]) -> [InterfacePart] { ids.compactMap { parts[$0] } }

    /// Do something with a part. `send` gets a text that the program hands over for the person to edit.
    public func act(_ event: InterfaceEvent, on part: InterfacePart, send: ((String) -> Void)? = nil) {
        guard phase == .running else { return }
        ask(.act(id: part.id, event: event))
        senders[asked] = send
        if event.name == "change" {
            part.entered = event
            part.enteredAt = asked
        }
    }

    /// Let the program go on when `due` has come.
    public func wake() {
        guard phase == .running, due != nil else { return }
        due = nil
        ask(.wake)
    }

    /// The interface in words and as lines of a small display, or nil when the program does not work.
    public func readings() async -> (text: String, lines: [InterfaceLine])? {
        guard phase != .failed || answered < asked else { return nil }
        let currentEngine = engine
        let id = UUID()
        let readings = await withCheckedContinuation { continuation in
            let waiter = ReadingWaiter(continuation)
            readingWaiters[id] = waiter
            Task { @MainActor [weak self] in
                let result = await currentEngine.readings()
                self?.readingWaiters.removeValue(forKey: id)
                waiter.resume(self == nil ? nil : result)
            }
        }
        // The answers before this one tell whether the program works.
        collect()
        return phase == .failed ? nil : readings
    }

    /// Bounded plain-text snapshot of the current interface state for a host to pass into a follow-up turn.
    /// Does not submit anything on its own.
    public func contextSummary(maxCharacters: Int = 2_000) async -> String? {
        guard maxCharacters > 0, let reading = await readings() else { return nil }
        let trimmed = reading.text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        return trimmed.count <= maxCharacters ? trimmed : String(trimmed.prefix(maxCharacters - 1)) + "…"
    }

    /// Wait until the program has answered everything.
    public func settle() async { _ = await readings() }

    private func ask(_ work: Engine.Job.Work) {
        asked += 1
        engine.send(.init(number: asked, work: work)) { [weak self] in
            Task { @MainActor in self?.collect() }
        }
        guard watch == nil else { return }
        // Nothing can stop a program that hangs inside the engine. Its reply goes back to its text.
        watch = Task { [weak self] in
            var (last, turns) = (-1, 0)
            // Short turns, because a suspended app comes back with all the time gone at once.
            while turns < 16 {
                try? await Task.sleep(for: .milliseconds(250))
                guard !Task.isCancelled, let self, answered < asked else { break }
                turns = answered == last ? turns + 1 : 0
                last = answered
            }
            guard !Task.isCancelled else { return }
            self?.watch = nil
            if turns >= 16 { self?.restart() }
        }
    }

    private func collect() {
        for outcome in engine.collect() {
            answered = outcome.job.number
            let send = senders[answered]
            senders = senders.filter { $0.key > answered }
            guard let patches = outcome.patches, patches.allSatisfy(apply) else { return restart() }
            if case .open = outcome.job.work {
                // A version that does not work leaves the parts of the last one, which a later version changes.
                let hasFailed = patches.last?.failed == true
                if !hasFailed { versions += 1 }
                if phase != (hasFailed ? .failed : .running) { phase = hasFailed ? .failed : .running }
            }
            for part in parts.values where part.entered != nil && part.enteredAt <= answered { part.entered = nil }
            due = phase == .running ? patches.last?.wait.map { .now + .milliseconds(max(1, $0)) } : nil
            for patch in patches {
                if let draft = patch.draft { send?(draft) }
                if let sounds = patch.sounds { play(sounds) }
            }
            didChange?()
        }
    }

    /// Take over what changed, unless it is no tree that a view can show.
    private func apply(_ patch: Engine.Patch) -> Bool {
        for (id, node) in patch.nodes {
            if let part = parts[id] { part.show(node) } else { parts[id] = InterfacePart(id: id, node: node) }
        }
        for id in patch.gone ?? [] { parts[id] = nil }
        if let state = patch.state { saved = state }
        let ids = patch.root ?? root.map(\.id)
        var seen = Set<InterfaceNode.ID>()
        func isTree(_ ids: [InterfaceNode.ID], _ level: Int) -> Bool {
            level < 30 && ids.allSatisfy { id in
                guard let part = parts[id], seen.insert(id).inserted else { return false }
                return part.node.bodies.allSatisfy { isTree($0, level + 1) }
            }
        }
        guard isTree(ids, 0) else { return false }
        if patch.root != nil { root = parts(ids) }
        return true
    }

    /// The program cannot go on. The text of the reply stands in, until a longer version brings a new program.
    private func restart() {
        watch?.cancel()
        watch = nil
        engine = Engine()
        (asked, answered) = (0, 0)
        (root, parts, senders) = ([], [:], [:])
        due = nil
        if phase != .failed { phase = .failed }
        let waiters = Array(readingWaiters.values)
        readingWaiters.removeAll()
        for waiter in waiters { waiter.resume(nil) }
        didChange?()
    }
}

/// A part on the screen. Its identifier stays the same while its values change.
@MainActor @Observable
public final class InterfacePart: Identifiable {
    public nonisolated let id: InterfaceNode.ID
    public private(set) var node: InterfaceNode
    /// What a person entered and the program has not answered yet.
    public internal(set) var entered: InterfaceEvent?
    /// Whether the part changes faster than an animation, so that one would only lag behind.
    public private(set) var isRushed = false

    @ObservationIgnored fileprivate var enteredAt = 0
    @ObservationIgnored private var changed: ContinuousClock.Instant?

    fileprivate init(id: InterfaceNode.ID, node: InterfaceNode) {
        self.id = id
        self.node = node
    }

    fileprivate func show(_ next: InterfaceNode) {
        let now = ContinuousClock.now
        let isQuick = changed.map { now - $0 < .milliseconds(350) } ?? false
        if isRushed != isQuick { isRushed = isQuick }
        changed = now
        node = next
    }
}
