import AVFoundation
import ExpoModulesCore

// Render into the same mono PCM pipeline as Piper. All mutable state lives on main.
final class AppleSpeech: @unchecked Sendable {
  private var synthesizer: AVSpeechSynthesizer?
  private var pending: Promise?
  private var samples = [Float]()
  private var rate: Double = 0
  private var generation = 0

  static func voices() -> [[String: String]] {
    AVSpeechSynthesisVoice.speechVoices().map { voice in
      let quality: String
      switch voice.quality {
      case .premium: quality = "Premium"
      case .enhanced: quality = "Forbedret"
      default: quality = "Standard"
      }
      return ["identifier": voice.identifier, "language": voice.language,
              "name": voice.name, "quality": quality]
    }
  }

  func cancel() {
    generation += 1
    pending?.reject("ERR_SPEECH", "Oplæsningen blev afbrudt.")
    pending = nil
    synthesizer?.stopSpeaking(at: .immediate)
    synthesizer = nil
    samples = []
    rate = 0
  }

  func render(_ text: String, speed: Double, id: String, promise: Promise) {
    cancel()
    guard let voice = AVSpeechSynthesisVoice(identifier: id),
          voice.language.lowercased().split(whereSeparator: { $0 == "-" || $0 == "_" }).first == "da"
    else {
      promise.reject("ERR_VOICE", "Den danske stemme er ikke længere tilgængelig.")
      return
    }
    let request = generation
    let utterance = AVSpeechUtterance(string: text)
    utterance.voice = voice
    utterance.rate = min(AVSpeechUtteranceMaximumSpeechRate,
                         max(AVSpeechUtteranceMinimumSpeechRate, Float(speed) * AVSpeechUtteranceDefaultSpeechRate))
    let synth = AVSpeechSynthesizer()
    synthesizer = synth
    pending = promise
    synth.write(utterance) { [weak self] buffer in
      // Copy before leaving the callback. iOS may reuse the audio buffer.
      let pcm = buffer as? AVAudioPCMBuffer
      let hz = pcm?.format.sampleRate ?? 0
      let chunk = pcm.flatMap(Self.copyMono)
      DispatchQueue.main.async {
        guard let self, self.generation == request, let result = self.pending else { return }
        guard let chunk else { self.cancel(); return }
        if chunk.isEmpty {
          self.pending = nil
          if self.samples.isEmpty {
            result.reject("ERR_EMPTY", "Stemmen gav ingen lyd.")
          } else {
            result.resolve(["sampleRate": self.rate, "samples": self.samples] as [String: Any])
          }
          self.samples = []
          self.synthesizer = nil
        } else if hz > 0 && (self.rate == 0 || self.rate == hz) {
          self.rate = hz
          self.samples.append(contentsOf: chunk)
        } else {
          self.cancel()
        }
      }
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + 10) { [weak self] in
      if let self, self.generation == request, self.pending != nil { self.cancel() }
    }
  }

  private static func copyMono(_ pcm: AVAudioPCMBuffer) -> [Float]? {
    let count = Int(pcm.frameLength)
    if count <= 1 { return [] }
    let step = pcm.stride
    if let data = pcm.floatChannelData?[0] {
      return (0..<count).map { data[$0 * step] }
    }
    if let data = pcm.int16ChannelData?[0] {
      return (0..<count).map { Float(data[$0 * step]) / 32768 }
    }
    return nil
  }
}
