import AVFoundation
import Foundation
import SwiftUIIntelligence

/// What a session does around its program: growing replies, failing versions, quick changes, timers and documents.
@MainActor func checkSession() async throws {
    let count = "($)=>{let [n,setN]=$.s(()=>useState(1,\"n\"));return[$.h(\"slider\",{label:\"n\",max:9,value:n,onChange:setN}),$.h(\"text\",0,\"Now \",n)]}"

    // A reply that grows keeps its parts and what a person changed.
    let session = InterfaceSession(.init(program: count), isGrowing: true, patience: 2_000)
    let slider = session.root[0]
    session.act(.number(4), on: slider)
    check(slider.entered == .number(4), "a control shows what a person enters at once")
    await session.settle()
    check(slider.entered == nil, "the program answered")
    session.show(.init(program: count.replacing("n)]}", with: "n),$.h(\"title\",0,\"More\")]}")))
    await session.settle()
    check(session.root.count == 3 && !session.isGrowing, "the longer reply is there")
    check(session.parts([slider.id]).first === slider, "a part stays the same while the reply grows")
    let shown = await session.readings()?.text
    check(shown == "- n: 4\n\nNow 4\n\n### More", shown ?? "nothing")

    // Quick changes of one control leave out the ones between, and the last one counts.
    for step in 1...200 { session.act(.number(Double(step % 9)), on: slider) }
    await session.settle()
    let last = await session.readings()?.text
    check(last == "- n: 2\n\nNow 2\n\n### More", "the last value counts, not \(last ?? "nothing")")
    check(session.saved == "{\"n\":\"2\"}", session.saved ?? "nothing saved")

    // A version that does not work shows the text of the reply, and the next one that works goes on.
    for broken in ["($)=>{while(true)$.t()}", "($)=>{", "3", "($)=>{throw 1}"] {
        session.show(.init(program: broken))
        await session.settle()
        check(session.phase == .failed, "\(broken) fails")
        session.show(.init(program: count))
        await session.settle()
        check(session.phase == .running, "a working version goes on after \(broken)")
        let text = await session.readings()?.text
        check(text == "- n: 2\n\nNow 2", "\(broken): \(text ?? "nothing")")
    }

    // An event that takes more than its share leaves nothing behind, and the program goes on.
    let greedy = InterfaceSession(.init(program: "($)=>{let [all,setAll]=useState([1],\"all\");return[$.h(\"slider\",{label:\"a\",max:9,value:1,onChange:n=>{all.push(n);setAll([...all,n]);while(true)$.t()}}),$.h(\"slider\",{label:\"b\",max:9,value:2,onChange:n=>{setAll([...all,n])}}),$.h(\"text\",0,all.join())]}"), patience: 2_000)
    for (index, words) in [(0, "1"), (1, "1,4"), (0, "1,4"), (1, "1,4,4")] {
        greedy.act(.number(4), on: greedy.root[index])
        await greedy.settle()
        let text = await greedy.readings()?.text
        check(greedy.phase == .running && text?.hasSuffix(words) == true, "\(words) shows, not \(text ?? "nothing")")
    }

    // Timers wait for a view that shows the interface.
    let timer = InterfaceSession(.init(program: "($)=>{let [n,setN]=useState(0,\"n\");useEffect(()=>{const id=setInterval(()=>setN(n=>n+1),20);return()=>clearInterval(id)},[],\"e\");return[$.h(\"stat\",{label:\"n\",value:n})]}"), patience: 2_000)
    check(timer.due != nil, "the timer waits")
    try await Task.sleep(for: .milliseconds(60))
    await timer.settle()
    check(await timer.readings()?.text == "- n: 0", "nothing runs unseen")
    timer.wake()
    await timer.settle()
    check(await timer.readings()?.text == "- n: 1" && timer.due != nil, "a timer runs once when it is due")

    // Sounds start with a person, and the host decides who plays them.
    let drum = InterfaceSession(.init(program: "($)=>{play(\"C4\");return[$.h(\"button\",{onClick:()=>play([\"A4:2\",[\"C5\",\"E5\"]],{tempo:120})},\"Play\")]}"), patience: 2_000)
    var tones: [InterfaceTone] = []
    drum.play = { tones = $0 }
    drum.act(.click, on: drum.root[0])
    await drum.settle()
    check(tones.map(\.from) == [0, 1, 1] && tones[0].pitch == 440, "\(tones)")
    let sound = TonePlayer.sound(tones)
    let player = try AVAudioPlayer(data: sound, fileTypeHint: AVFileType.wav.rawValue)
    check(player.numberOfChannels == 1 && abs(player.duration - 1.55) < 0.001, "the full sequence decodes as mono audio")

    // A document of another version, or none at all, costs only the interface.
    for json in ["{\"version\":2,\"body\":[]}", "{\"version\":4,\"program\":\"($)=>[]\"}", "{}", "[]", "3", "{\"version\":3,\"program\":7}"] {
        let document = try JSONDecoder().decode(InterfaceDocument.self, from: Data(json.utf8))
        check(document.program == nil && InterfaceSession(document).phase == .failed, json)
    }
    let document = InterfaceDocument(program: count, images: ["a pier": .init(url: "https://example.com/a.jpg", title: "Pier")])
    check(try JSONDecoder().decode(InterfaceDocument.self, from: JSONEncoder().encode(document)) == document, "a document survives JSON")

    // Letting go of a session does not wait for its program.
    let clock = ContinuousClock()
    let time = clock.measure {
        for _ in 0..<20 { _ = InterfaceSession(.init(program: "($)=>{while(true)$.t()}"), patience: 0) }
    }
    check(time < .milliseconds(500), "letting go took \(time)")
}
