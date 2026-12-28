import Foundation
import JavaScriptCore
import Synchronization

/// Runs the program of one interface in the JavaScript engine of the system, on a queue of its own.
///
/// The bundled runtime closes the engine before a program starts, so a program reaches neither the network nor the app.
/// It leaves nothing but text, which this file reads into parts.
final class Engine: @unchecked Sendable {
    /// What the runtime reports after an event. `runtime/index.ts` writes it.
    struct Patch: Decodable, Sendable {
        let nodes: [InterfaceNode.ID: InterfaceNode]
        let gone: [InterfaceNode.ID]?
        let root: [InterfaceNode.ID]?
        /// The values that a person changed, as JSON.
        let state: String?
        /// A text for the person to edit and send.
        let draft: String?
        let sounds: [InterfaceTone]?
        /// Milliseconds until the next timer.
        let wait: Double?
        let failed: Bool?
    }

    struct Job: Sendable {
        enum Work: Sendable {
            /// Start a program, or a longer version of it, with the values that a person left.
            case open(program: String, saved: String?)
            case act(id: InterfaceNode.ID, event: InterfaceEvent)
            case wake
        }
        let number: Int
        let work: Work
    }

    struct Outcome: Sendable {
        let job: Job
        /// Nil when the engine cannot go on.
        let patches: [Patch]?
    }

    /// How often a program may change right after it was drawn.
    private static let mostLooks = 5
    private static let bundle: String? = {
        #if SWIFT_PACKAGE
        let bundle = Bundle.module
        #else
        let bundle = Bundle.main
        #endif
        return bundle.url(forResource: "runtime", withExtension: "json")
            .flatMap { try? Data(contentsOf: $0) }.flatMap { try? JSONDecoder().decode(String.self, from: $0) }
    }()

    private let queue = DispatchQueue(label: "swiftui-intelligence", qos: .userInitiated)
    private let jobs = Mutex<[Job]>([])
    private let outcomes = Mutex<[Outcome]>([])
    private let arrival = DispatchSemaphore(value: 0)
    // The queue alone uses these.
    private var context: JSContext?
    private var runtime: JSValue?

    deinit {
        // The engine may be busy, and whoever lets go of it must not wait for that.
        struct Rest: @unchecked Sendable { let context: JSContext?, runtime: JSValue? }
        let rest = Rest(context: context, runtime: runtime)
        queue.async { withExtendedLifetime(rest) {} }
    }

    /// Do something with the program, then tell that an outcome is there.
    func send(_ job: Job, then tell: @escaping @Sendable () -> Void) {
        let isMerged = jobs.withLock { jobs in
            let isMerged = jobs.last.map { Self.replaces($0.work, job.work) } ?? false
            if isMerged { jobs.removeLast() }
            jobs.append(job)
            return isMerged
        }
        if isMerged { return }
        queue.async { [self] in
            guard let job = jobs.withLock({ $0.isEmpty ? nil : $0.removeFirst() }) else { return }
            let patches = run(job.work)
            outcomes.withLock { $0.append(Outcome(job: job, patches: patches)) }
            arrival.signal()
            tell()
        }
    }

    /// The outcomes since the last call, in their order.
    func collect() -> [Outcome] { outcomes.withLock { defer { $0 = [] }; return $0 } }

    /// Wait a moment for the next outcome, for a program that is quick enough to be there at once.
    func wait(_ milliseconds: Int) { _ = arrival.wait(timeout: .now() + .milliseconds(milliseconds)) }

    /// A drag and a growing reply bring more than the engine can follow. Only the last of them counts.
    private static func replaces(_ last: Job.Work, _ next: Job.Work) -> Bool {
        switch (last, next) {
        case (.open, .open): true
        case let (.act(id, event), .act(other, newer)): id == other && event.isContinuous && newer.isContinuous
        default: false
        }
    }

    // MARK: On the queue

    private func run(_ work: Job.Work) -> [Patch]? {
        switch work {
        case let .open(program, saved):
            if runtime == nil, !start() { return nil }
            guard let function = attempt({ $0.evaluateScript("(\(program))") }),
                  call("open", saved.map { [function, $0] } ?? [function]) != nil else { return nil }
        case let .act(id, event):
            guard call("act", [id, event.name] + (event.json.map { [$0] } ?? [])) != nil else { return nil }
        case .wake:
            guard call("wake") != nil else { return nil }
        }
        var patches: [Patch] = []
        repeat {
            guard let patch: Patch = read("look") else { return nil }
            patches.append(patch)
        } while patches.count < Self.mostLooks && call("isBehind")?.toBool() == true
        return patches
    }

    private func start() -> Bool {
        guard let bundle = Self.bundle else { return false }
        context = JSContext(virtualMachine: JSVirtualMachine())
        runtime = attempt { $0.evaluateScript(bundle) }
        return runtime?.isObject == true
    }

    /// The result, or nil when the engine threw. What fails inside a program stays in the runtime.
    private func attempt(_ work: (JSContext) -> JSValue?) -> JSValue? {
        guard let context else { return nil }
        context.exception = nil
        let result = work(context)
        return context.exception == nil ? result : nil
    }

    private func call(_ name: String, _ given: [Any] = []) -> JSValue? {
        attempt { [runtime] _ in runtime?.invokeMethod(name, withArguments: given) }
    }

    private func read<Value: Decodable>(_ name: String) -> Value? {
        guard let text = call(name)?.toString() else { return nil }
        return try? JSONDecoder().decode(Value.self, from: Data(text.utf8))
    }

    /// The interface in words and as lines of a small display.
    func readings() async -> (text: String, lines: [InterfaceLine])? {
        await withCheckedContinuation { continuation in
            queue.async { [self] in
                let text = call("text")?.toString()
                let lines: [InterfaceLine]? = read("lines")
                continuation.resume(returning: text.flatMap { text in lines.map { (text, $0) } })
            }
        }
    }
}

/// Something that a person does with a part.
public enum InterfaceEvent: Equatable, Sendable {
    case click
    /// A tap at a place of a drawing, in its own coordinates.
    case tap(x: Double, y: Double)
    case drag(x: Double, y: Double)
    /// A shape, a solid or a place that has an action of its own.
    case shape(String)
    /// A row of a table or a point of a chart.
    case select(Int)
    case submit
    /// A new value of a control: a number, a text or a date, a yes or no, or one of its options.
    case number(Double), text(String), flag(Bool), choice(Int)

    var name: String {
        switch self {
        case .click, .tap: "click"
        case .drag: "drag"
        case .shape: "shape"
        case .select: "select"
        case .submit: "submit"
        case .number, .text, .flag, .choice: "change"
        }
    }

    /// Whether a newer one of these makes this one pointless.
    var isContinuous: Bool {
        switch self {
        case .number, .drag: true
        default: false
        }
    }

    var json: String? {
        func written(_ value: some Encodable) -> String? {
            (try? JSONEncoder().encode(value)).map { String(decoding: $0, as: UTF8.self) }
        }
        switch self {
        case .click, .submit: return nil
        case let .tap(x, y), let .drag(x, y): return written([x, y])
        case let .shape(text), let .text(text): return written(text)
        case let .select(index), let .choice(index): return written(index)
        case let .number(value): return written(value)
        case let .flag(isOn): return written(isOn)
        }
    }
}
