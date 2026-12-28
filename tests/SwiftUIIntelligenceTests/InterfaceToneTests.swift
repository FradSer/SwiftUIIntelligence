import Foundation
import Testing
@testable import SwiftUIIntelligence

@Suite struct InterfaceToneTests {
  @Test func decodesTones() throws {
    let json = #"[{"pitch":440,"from":0,"length":0.2,"volume":0.5,"wave":"sine"}]"#
    let tones = try JSONDecoder().decode([InterfaceTone].self, from: Data(json.utf8))
    #expect(tones == [.init(pitch: 440, from: 0, length: 0.2, volume: 0.5, wave: .sine)])
  }

  @Test @MainActor func producesAWaveFileForPlayback() {
    let tone = InterfaceTone(pitch: 440, from: 0, length: 0.1, volume: 0.5, wave: .sine)
    let sound = TonePlayer.sound([tone])
    #expect(sound.count > 44)
    #expect(String(decoding: sound.prefix(4), as: UTF8.self) == "RIFF")
    #expect(String(decoding: sound.dropFirst(8).prefix(4), as: UTF8.self) == "WAVE")
    #expect(String(decoding: sound.dropFirst(12).prefix(4), as: UTF8.self) == "fmt ")
  }

  @Test func severalTonesMixWithoutClipping() {
    let tones = [
      InterfaceTone(pitch: 440, from: 0, length: 0.1, volume: 1, wave: .square),
      InterfaceTone(pitch: 660, from: 0, length: 0.1, volume: 1, wave: .square),
    ]
    let samples = InterfaceTone.samples(tones, rate: 8_000)
    #expect(samples.contains { abs($0) > 0.1 })
    #expect(samples.allSatisfy { abs($0) <= 1 })
  }
}
