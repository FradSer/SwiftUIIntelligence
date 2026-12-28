import Foundation
import SwiftUIIntelligence

// Runs the replies that tests/cases.ts recorded in the JavaScript engine of the system. Everything that a person sees
// must be what the recording says, after the start and after every event.
// Usage: SwiftUIIntelligenceChecks CASES.json

struct Recording: Decodable {
    struct Event: Decodable {
        enum Value: Decodable {
            case number(Double), text(String), flag(Bool), point([Double])
            init(from decoder: any Decoder) throws {
                let value = try decoder.singleValueContainer()
                if let flag = try? value.decode(Bool.self) { self = .flag(flag) }
                else if let number = try? value.decode(Double.self) { self = .number(number) }
                else if let text = try? value.decode(String.self) { self = .text(text) }
                else { self = .point(try value.decode([Double].self)) }
            }
        }
        let id, kind: String
        let value: Value?

        var event: InterfaceEvent {
            switch (kind, value) {
            case ("click", _): .click
            case ("submit", _): .submit
            case let ("tap", .point(at)): .tap(x: at[0], y: at[1])
            case let ("drag", .point(at)): .drag(x: at[0], y: at[1])
            case let ("shape", .text(id)): .shape(id)
            case let ("select", .number(index)): .select(Int(index))
            case let ("number", .number(value)): .number(value)
            case let ("text", .text(text)): .text(text)
            case let ("flag", .flag(isOn)): .flag(isOn)
            case let ("choice", .number(index)): .choice(Int(index))
            default: fatalError("Unknown event \(kind)")
            }
        }
    }
    struct Seen: Decodable {
        let text: String
        let lines: [InterfaceLine]
        let root: [InterfaceNode.ID]
        let nodes: [InterfaceNode.ID: InterfaceNode]
        let state, draft: String?
    }
    struct Step: Decodable {
        let event: Event
        let after: Seen
    }
    struct Case: Decodable {
        let name, program: String
        let start: Seen
        let steps: [Step]
    }
    struct Endless: Decodable { let name, program: String }
    let cases: [Case]
    let endless: [Endless]
}

func check(_ holds: Bool, _ message: @autoclosure () -> String) {
    guard !holds else { return }
    FileHandle.standardError.write(Data("FAILED \(message())\n".utf8))
    exit(1)
}

/// Whether two values read the same. Engines disagree about the last digits of a power or a sine.
func alike<Value: Equatable>(_ left: Value?, _ right: Value) -> Bool {
    guard let left else { return false }
    if left == right { return true }
    let number = /-?[0-9]+(?:\.[0-9]+)?(?:e[-+]?[0-9]+)?/
    let (here, there) = ("\(left)", "\(right)")
    return here.replacing(number, with: "#") == there.replacing(number, with: "#")
        && zip(here.matches(of: number), there.matches(of: number)).allSatisfy { first, second in
            guard let first = Double(first.output), let second = Double(second.output) else { return false }
            return abs(first - second) <= 1e-9 * max(1, abs(first))
        }
}

@MainActor func compare(_ session: InterfaceSession, with seen: Recording.Seen, _ name: String) async {
    check(session.phase == .running, "\(name): the program does not run")
    let shown = await session.readings()
    check(shown?.text == seen.text, "\(name)\nrecorded: \(seen.text)\nhere:     \(shown?.text ?? "nothing")")
    check(alike(shown?.lines, seen.lines), "\(name)\nrecorded: \(seen.lines)\nhere:     \(shown?.lines ?? [])")
    check(session.root.map(\.id) == seen.root, "\(name): the root is another one")
    for (id, node) in seen.nodes {
        let part = session.parts([id]).first
        check(alike(part?.node, node), "\(name) \(id)\nrecorded: \(node)\nhere:     \(part.map { "\($0.node)" } ?? "nothing")")
        check(part?.entered == nil, "\(name) \(id): an answered value still waits")
    }
}

let recording = try JSONDecoder().decode(Recording.self, from: Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1])))
let clock = ContinuousClock()
// The parts do not depend on each other. Programs without an end take their whole share, so they run side by side.
async let cases: Void = checkCases(recording.cases)
async let endless: Void = checkEndless(recording.endless)
async let session: Void = checkSession()
_ = try await (cases, endless, session)
print("All checks passed.")

@MainActor func checkCases(_ cases: [Recording.Case]) async {
    var count = 0
    let time = await clock.measure {
        for item in cases {
            let document = InterfaceDocument(program: item.program)
            let session = InterfaceSession(document, patience: 0)
            await session.settle()
            await compare(session, with: item.start, item.name)
            for (index, step) in item.steps.enumerated() {
                let name = "\(item.name), step \(index + 1) \(step.event.kind) \(step.event.id)"
                guard let part = session.parts([step.event.id]).first else { fatalError("\(name): no such part") }
                var draft: String?
                session.act(step.event.event, on: part) { draft = $0 }
                await session.settle()
                await compare(session, with: step.after, name)
                check(draft == step.after.draft, "\(name): draft \(draft ?? "none")")
                count += 1
            }
            // What a person left comes back in a new session.
            guard let last = item.steps.last?.after, let saved = session.saved else { continue }
            // A host keeps them as JSON, whose names have no order.
            let kept = try! JSONEncoder().encode(JSONDecoder().decode([String: String].self, from: Data(saved.utf8)))
            let again = InterfaceSession(document, saved: String(decoding: kept, as: UTF8.self), patience: 0)
            await again.settle()
            await compare(again, with: last, "\(item.name), opened again")
        }
    }
    print("\(cases.count) replies and \(count) events in \(time.formatted(.units(allowed: [.milliseconds])))")
}

@MainActor func checkEndless(_ programs: [Recording.Endless]) async {
    await withTaskGroup { group in
        for item in programs { group.addTask { await checkEnd(of: item) } }
    }
    print("\(programs.count) programs without an end")
}

@MainActor func checkEnd(of item: Recording.Endless) async {
    let time = await clock.measure {
        let session = InterfaceSession(.init(program: item.program), patience: 0)
        await session.settle()
        guard session.phase == .running, let text = await session.readings()?.text else { return }
        check(text.hasPrefix("The answer is 42."), "\(item.name): \(text)")
        if let button = session.root.last, case .button = button.node {
            session.act(.click, on: button)
            await session.settle()
            check(session.phase == .running, "\(item.name): the program does not go on")
        }
    }
    if CommandLine.arguments.contains("--times") { print(item.name, time.formatted(.units(allowed: [.milliseconds]))) }
}
