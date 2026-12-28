import Foundation
import Testing
@testable import SwiftUIIntelligence

@Suite struct InterfaceSessionTests {
  private let counterProgram =
    "($)=>{let [n,setN]=$.s(()=>useState(1,\"n\"));return[$.h(\"slider\",{label:\"n\",max:9,value:n,onChange:setN}),$.h(\"text\",0,\"Now \",n)]}"

  @Test @MainActor func runsAProgramAndReportsReadings() async {
    let session = InterfaceSession(.init(program: counterProgram), patience: 0)
    await session.settle()
    #expect(session.phase == .running)
    #expect(session.root.count == 2)
    let readings = await session.readings()
    #expect(readings?.text == "- n: 1\n\nNow 1")
    #expect(readings?.lines.first == .meter(label: "n", value: "1", share: 1.0 / 9.0))
  }

  @Test @MainActor func controlChangesPersistAndRestore() async {
    let session = InterfaceSession(.init(program: counterProgram), patience: 0)
    await session.settle()
    let slider = session.root[0]
    session.act(.number(4), on: slider)
    #expect(slider.entered == .number(4))
    await session.settle()
    #expect(slider.entered == nil)
    #expect(await session.readings()?.text == "- n: 4\n\nNow 4")
    let saved = session.saved
    #expect(saved == #"{"n":"4"}"#)

    let restored = InterfaceSession(.init(program: counterProgram), saved: saved, patience: 0)
    await restored.settle()
    #expect(await restored.readings()?.text == "- n: 4\n\nNow 4")
  }

  @Test @MainActor func growingReplyKeepsPartIdentityAndState() async {
    let session = InterfaceSession(.init(program: counterProgram), isGrowing: true, patience: 0)
    await session.settle()
    let slider = session.root[0]
    session.act(.number(4), on: slider)
    await session.settle()
    let longer = counterProgram.replacingOccurrences(
      of: "n)]}", with: "n),$.h(\"title\",0,\"More\")]}")
    session.show(.init(program: longer))
    await session.settle()
    #expect(session.root.count == 3)
    #expect(!session.isGrowing)
    #expect(session.parts([slider.id]).first === slider)
    #expect(await session.readings()?.text == "- n: 4\n\nNow 4\n\n### More")
  }

  @Test @MainActor func failedProgramFallsBackToTextAndLaterVersionRecovers() async {
    let session = InterfaceSession(.init(program: counterProgram), patience: 0)
    await session.settle()
    // A throwing script keeps the previous picture until the failure is known.
    session.show(.init(program: "($)=>{while(true)$.t()}"))
    await session.settle()
    #expect(session.phase == .failed)
    #expect(await session.readings() == nil)

    session.show(.init(program: counterProgram))
    await session.settle()
    #expect(session.phase == .running)
  }

  @Test @MainActor func documentWithoutAProgramFailsImmediately() {
    let session = InterfaceSession(.init(program: nil), patience: 0)
    #expect(session.phase == .failed)
    #expect(session.root.isEmpty)
  }

  @Test @MainActor func sendHandsDraftTextToTheHost() async {
    let program = "($)=>[$.h(\"button\",{onClick:()=>send(\"Split 80 between 4 people.\")},\"Use\")]"
    let session = InterfaceSession(.init(program: program), patience: 0)
    await session.settle()
    var draft: String?
    session.act(.click, on: session.root[0]) { draft = $0 }
    await session.settle()
    #expect(draft == "Split 80 between 4 people.")
  }

  @Test @MainActor func timersWaitForAnActiveViewToWake() async throws {
    let program =
      "($)=>{let [n,setN]=useState(0,\"n\");useEffect(()=>{const id=setInterval(()=>setN(n=>n+1),20);return()=>clearInterval(id)},[],\"e\");return[$.h(\"stat\",{label:\"n\",value:n})]}"
    let session = InterfaceSession(.init(program: program), patience: 0)
    await session.settle()
    #expect(session.due != nil)
    try await Task.sleep(for: .milliseconds(60))
    await session.settle()
    #expect(await session.readings()?.text == "- n: 0")
    session.wake()
    await session.settle()
    #expect(await session.readings()?.text == "- n: 1")
  }

  @Test @MainActor func openingAnEmptyProgramDoesNotWait() {
    // A program that does not exist must fail rather than hang the initialiser.
    let session = InterfaceSession(.init(program: nil), patience: 2_000)
    #expect(session.phase == .failed)
  }

  @Test @MainActor func readingsReturnNilWhenEngineHangsAndWatchdogRestarts() async {
    let session = InterfaceSession(.init(program: "($)=>{while(true){}}"), patience: 0)
    let result = await session.readings()
    #expect(result == nil)
    #expect(session.phase == .failed)
    #expect(await session.contextSummary() == nil)
  }
}
