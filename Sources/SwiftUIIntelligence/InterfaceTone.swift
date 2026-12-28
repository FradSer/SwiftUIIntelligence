import AVFoundation

/// A plain tone of a program. No interface plays a recording.
public struct InterfaceTone: Decodable, Equatable, Sendable {
    public enum Wave: String, Decodable, Sendable { case sine, square, saw, triangle, noise }
    /// Hertz, or 0 for a beat without a pitch.
    public let pitch: Double
    /// Seconds from now, and how long.
    public let from, length: Double
    /// From 0 to 1.
    public let volume: Double
    public let wave: Wave

    /// The tones as one stretch of sound.
    static func samples(_ tones: [InterfaceTone], rate: Double) -> [Float] {
        guard rate > 0, rate.isFinite else { return [] }
        let finiteTones = tones.filter {
            $0.from.isFinite && $0.length.isFinite && $0.pitch.isFinite && $0.volume.isFinite
                && $0.from < 70 && $0.length > 0 && $0.pitch >= 0 && $0.pitch <= 20_000
        }
        let seconds = min(70, finiteTones.map { max(0, $0.from) + $0.length }.max() ?? 0)
        guard seconds > 0, seconds.isFinite else { return [] }
        guard let total = Int(exactly: ((seconds + 0.05) * rate).rounded(.down)), total > 0 else { return [] }
        var samples = [Float](repeating: 0, count: total)
        for tone in finiteTones {
            let start = max(0, min(seconds, tone.from))
            guard let first = Int(exactly: (start * rate).rounded(.down)), first < samples.count else { continue }
            let length = max(0, min(seconds - start, tone.length))
            guard let rawCount = Int(exactly: (length * rate).rounded(.down)) else { continue }
            let count = min(samples.count - first, rawCount)
            guard count > 0 else { continue }
            // Without a soft start and end, every tone clicks.
            let ramp = min(tone.length / 2, 0.008)
            var seed: UInt32 = 22_222
            for index in 0..<count {
                let time = Double(index) / rate, phase = (tone.pitch * time).truncatingRemainder(dividingBy: 1)
                seed = seed &* 196_314_165 &+ 907_633_515
                let wave = switch tone.wave {
                case .sine: sin(2 * .pi * phase)
                case .square: phase < 0.5 ? 0.5 : -0.5
                case .saw: phase - 0.5
                case .triangle: 1 - 4 * abs(phase - 0.5)
                case .noise: Double(seed) / Double(UInt32.max) - 0.5
                }
                // A plucked note fades out by itself.
                let fade = exp(-3 * time / max(0.2, tone.length))
                let edge = min(1, time / ramp, (tone.length - time) / ramp)
                samples[first + index] += Float(wave * fade * max(0, edge) * min(1, max(0, tone.volume)) * 0.5)
            }
        }
        // Many tones at once stay within what a speaker can play.
        let peak = samples.reduce(Float(0)) { max($0, abs($1)) }
        return peak > 1 ? samples.map { $0 / peak } : samples
    }
}

/// Plays tones beside whatever the app plays. It leaves the app's audio session as it is.
@MainActor
public enum TonePlayer {
    private static var players: [AVAudioPlayer] = []

    public static func play(_ tones: [InterfaceTone]) {
        players.removeAll { !$0.isPlaying }
        guard players.count < 16, let player = try? AVAudioPlayer(data: sound(tones), fileTypeHint: AVFileType.wav.rawValue),
              player.play() else { return }
        players.append(player)
    }

    /// The tones as a sound file.
    package static func sound(_ tones: [InterfaceTone]) -> Data {
        let rate = 44_100
        let samples = InterfaceTone.samples(tones, rate: Double(rate)).map { Int16($0 * Float(Int16.max)) }
        var data = Data()
        // Write exactly two or four bytes per field. An existential also stores type metadata.
        func add<Integer: FixedWidthInteger>(_ values: Integer...) {
            for value in values { withUnsafeBytes(of: value.littleEndian) { data.append(contentsOf: $0) } }
        }
        data.append(contentsOf: "RIFF".utf8)
        add(UInt32(36 + 2 * samples.count))
        data.append(contentsOf: "WAVEfmt ".utf8)
        // One channel of 16 bits.
        add(UInt32(16))
        add(UInt16(1), 1)
        add(UInt32(rate), UInt32(2 * rate))
        add(UInt16(2), 16)
        data.append(contentsOf: "data".utf8)
        add(UInt32(2 * samples.count))
        samples.withUnsafeBytes { data.append(contentsOf: $0) }
        return data
    }
}
