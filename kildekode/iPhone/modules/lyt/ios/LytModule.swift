import ExpoModulesCore
import Vision
import NaturalLanguage
import AVFoundation
import UIKit
import NetworkExtension

public class LytModule: Module, @unchecked Sendable {
  private let updates = Updates()
  private let link=BoxLink()
  private let camera=PhoneCamera()
  private let player=AVAudioPlayerNode()
  private let engine=AVAudioEngine()
  private let speech = AppleSpeech()
  private var lastRate:Double=0
  private var audioObservers: [NSObjectProtocol] = []
  private var audioBlocked = false

  private func pauseForAudioChange(_ reason: String) {
    // All playback and notification callbacks run on the main queue.
    audioBlocked = true
    player.stop()
    engine.stop()
    speech.cancel()
    sendEvent("onReaderControl", ["command": reason])
  }

  private func watchAudio() {
    let center = NotificationCenter.default
    let session = AVAudioSession.sharedInstance()
    audioObservers.append(center.addObserver(forName: AVAudioSession.routeChangeNotification,
      object: session, queue: .main) { [weak self] notification in
        guard let value = notification.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt,
              AVAudioSession.RouteChangeReason(rawValue: value) == .oldDeviceUnavailable,
              let previous = notification.userInfo?[AVAudioSessionRouteChangePreviousRouteKey] as? AVAudioSessionRouteDescription,
              previous.outputs.contains(where: {
                [.headphones, .bluetoothA2DP, .bluetoothHFP, .bluetoothLE, .usbAudio, .airPlay].contains($0.portType)
              }) else { return }
        self?.pauseForAudioChange("headphonesLost")
    })
    audioObservers.append(center.addObserver(forName: AVAudioSession.interruptionNotification,
      object: session, queue: .main) { [weak self] notification in
        guard let value = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
              AVAudioSession.InterruptionType(rawValue: value) == .began else { return }
        self?.pauseForAudioChange("interrupted")
    })
  }

  // Evaluate Vision observations against the original pixels, including a narrow
  // margin for the shadow or translucent box. Vision's origin is bottom left.
  private func evidence(_ image: CGImage, _ rect: CGRect) -> (Int, Int) {
    let width = CGFloat(image.width), height = CGFloat(image.height)
    let area = CGRect(x: rect.minX * width, y: (1 - rect.maxY) * height,
                      width: rect.width * width, height: rect.height * height)
    let crop = area.insetBy(dx: -area.height * 0.1, dy: -area.height * 0.15)
      .intersection(CGRect(x: 0, y: 0, width: width, height: height))
    guard let part = image.cropping(to: crop.integral) else { return (0, 0) }
    let w = min(320, part.width), h = min(48, part.height)
    guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8,
                              bytesPerRow: w, space: CGColorSpaceCreateDeviceGray(),
                              bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return (0, 0) }
    ctx.draw(part, in: CGRect(x: 0, y: 0, width: CGFloat(w), height: CGFloat(h)))
    guard let data = ctx.data else { return (0, 0) }
    let pixels = data.assumingMemoryBound(to: UInt8.self)
    var bins = [Int](repeating: 0, count: 256)
    for i in 0..<(w*h) { bins[Int(pixels[i])] += 1 }
    func percentile(_ p: Int) -> Int {
      var count = 0
      for i in bins.indices {
        count += bins[i]
        if count * 100 >= p * w * h { return i }
      }
      return 255
    }
    return (percentile(94), percentile(40))
  }

  // One optional second pass on the same frame. Use a high percentile of
  // sampled brightness so the cutoff follows the scene, not the camera model.
  private func thresholdImage(_ image: CGImage) -> (CGImage, Int)? {
    let w = image.width, h = image.height
    guard w > 0, h > 0,
          let context = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8,
              bytesPerRow: w, space: CGColorSpaceCreateDeviceGray(),
              bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return nil }
    context.draw(image, in: CGRect(x: 0, y: 0, width: CGFloat(w), height: CGFloat(h)))
    guard let data = context.data else { return nil }
    let pixels = data.assumingMemoryBound(to: UInt8.self)
    var histogram = [Int](repeating: 0, count: 256)
    var samples = 0
    for i in stride(from: 0, to: w*h, by: 13) {
      histogram[Int(pixels[i])] += 1
      samples += 1
    }
    var bright = 255, total = 0
    while bright > 0 {
      total += histogram[bright]
      if total * 100 >= samples { break }
      bright -= 1
    }
    let cutoff = min(220, max(100, bright - 32))
    for i in 0..<(w*h) { pixels[i] = Int(pixels[i]) >= cutoff ? 0 : 255 }
    guard let result = context.makeImage() else { return nil }
    return (result, cutoff)
  }

  private func recognize(_ input: CGImage, original image: CGImage, full: Bool) throws -> [[String:Any]] {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    if let da = try request.supportedRecognitionLanguages().first(where: { $0.hasPrefix("da") }) {
      request.recognitionLanguages = [da]
    } else { request.usesLanguageCorrection = false }
    request.minimumTextHeight = full ? 0.012 : 0.04
    try VNImageRequestHandler(cgImage: input, options: [:]).perform([request])
    var observations = [[String:Any]]()
    for o in request.results ?? [] {
      guard let t = o.topCandidates(1).first, t.confidence >= 0.35 else { continue }
      let b = o.boundingBox
      if full && (b.height < 0.012 || b.height > 0.115) { continue }
      let (light, background) = full ? evidence(image, b) : (255, 0)
      observations.append(["text":t.string, "conf":Int(t.confidence*100),
        "x":Double(b.minX), "y":Double(1-b.maxY), "w":Double(b.width), "h":Double(b.height),
        "light": light, "background": background])
    }
    return observations
  }

  private func analyze(_ data: Data, _ rows: Int, _ retry: Bool) throws -> [String:Any] {
    guard !data.isEmpty, let image = UIImage(data: data)?.cgImage else {
      return ["text":"","conf":0,"rows":0,"ocr":0,"empty":true]
    }
    let clock = ProcessInfo.processInfo.systemUptime
    let full = rows == 0
    var observations = try recognize(image, original: image, full: full)
    var cutoff = 0
    var retryMs = 0
    let firstMs = Int(1000*(ProcessInfo.processInfo.systemUptime-clock))
    func usable(_ observation: [String:Any]) -> Bool {
      let light = observation["light"] as? Int ?? 0
      let background = observation["background"] as? Int ?? 0
      return (observation["conf"] as? Int ?? 0) >= 62 &&
        (!full || (light >= 85 && light - background >= 36))
    }
    if retry && !observations.contains(where: usable),
       let (alternate, threshold) = thresholdImage(image) {
      cutoff = threshold
      // Keep coordinates and contrast relative to the original. This is
      // still only one observation for the two-frame confirmation rule.
      if let second = try? recognize(alternate, original: image, full: full),
         second.contains(where: usable) { observations = second }
      retryMs = Int(1000*(ProcessInfo.processInfo.systemUptime-clock)) - firstMs
    }
    return ["observations":observations, "full":full, "expected":max(0,rows),
            "threshold":cutoff, "ocr":firstMs, "retryMs":retryMs]
  }

  public func definition() -> ModuleDefinition {
    Name("Lyt")
    Events("onReaderControl")
    OnCreate { self.watchAudio() }
    AsyncFunction("armAudio") { () -> Void in
      self.audioBlocked = false
    }.runOnQueue(.main)
    AsyncFunction("liveStatus") { (mode: String, phone: Bool, speed: Int, start: Bool) async -> Void in
      await MainActor.run {
        if mode == "reset" {
          ReaderActivity.shared.reset { [weak self] command in
            self?.sendEvent("onReaderControl", ["command": command])
          }
        } else {
          ReaderActivity.shared.show(mode, phone: phone, speed: speed, start: start)
        }
      }
    }
    AsyncFunction("checkUpdates") { (online: Bool) async throws -> String in
      try await self.updates.check(online)
    }
    AsyncFunction("installBlik") { (version: Int) async throws -> String in
      let packet = try await self.updates.packet(version)
      let data = try await self.link.fetch("update",body:packet).data
      return String(decoding:data,as:UTF8.self)
    }
    Function("foreignLanguage") { (text: String) -> Bool in
      let recognizer = NLLanguageRecognizer()
      recognizer.processString(text)
      guard let language = recognizer.dominantLanguage,
            !["da", "sv", "no", "nb", "nn", "und"].contains(language.rawValue)
      else { return false }
      return (recognizer.languageHypotheses(withMaximum: 3)[language] ?? 0) >= 0.95
    }
    Function("appleVoices") { AppleSpeech.voices() }
    AsyncFunction("appleSpeech") { (text: String, speed: Double, id: String, promise: Promise) in
      self.speech.render(text, speed: speed, id: id, promise: promise)
    }.runOnQueue(.main)
    Function("model") { () -> String in
      Bundle.main.bundleURL.appendingPathComponent("Lyt.bundle/vits-da").path
    }
    AsyncFunction("configure") { (id:String, token:String, pin:String) async in
      await self.link.setup(token,pin)
    }
    AsyncFunction("configureBonjour") { (token:String, pin:String) async in
      await self.link.setup(token, pin, bonjour: true)
    }
    AsyncFunction("clear") { () async in await self.link.clear() }
    AsyncFunction("remove") { (ssid:String) in
      if ssid.hasPrefix("LytMed-") {NEHotspotConfigurationManager.shared.removeConfiguration(forSSID:ssid)}
    }.runOnQueue(.main)
    Function("onBoxNetwork") { onBoxNetwork() }
    AsyncFunction("join") { (ssid:String, password:String) async -> String in
      do {
        try await joinNetwork(ssid,password)
        return "ok"
      } catch {
        return "wifi:" + String((error as NSError).code)
      }
    }
    AsyncFunction("box") { (route:String, body:String) async throws -> String in
      guard ["status","wake","sleep","find","full","focus","wide","manual","rotate","shutdown"].contains(route) else{throw issue("Ukendt valg.")}
      // Send only stable diagnostic codes across the Expo bridge.
      do {
        let d = try await self.link.fetch(route,body:route=="status" ? nil : body).data
        return String(decoding:d,as:UTF8.self)
      } catch let failure as BlikFailure {
        return "!" + failure.code
      } catch {
        return "!setup"
      }
    }
    AsyncFunction("phone") { (route:String, auto:Bool, value:Double) throws -> [String:Any] in
      switch route {
        case "wake":try self.camera.start()
        case "sleep":self.camera.stop()
        case "find":self.camera.find()
        case "full":self.camera.fullFrame()
        case "focus":try self.camera.focus(auto,value)
        default:break
      }
      return self.camera.state()
    }.runOnQueue(camera.queue)
    AsyncFunction("markPhone") { (rect: [Double]) throws -> [String:Any] in
      try self.camera.mark(rect)
      return self.camera.state()
    }.runOnQueue(camera.queue)
    AsyncFunction("preview") { (phone:Bool) async throws -> String in
      if phone {return await self.camera.frame(true).base64EncodedString()}
      let data = try await self.link.fetch("preview").data
      return data.base64EncodedString()
    }
    AsyncFunction("copyLog") { (text: String) in
      UIPasteboard.general.setItems([["public.utf8-plain-text": text]],
        options: [.localOnly: true, .expirationDate: Date().addingTimeInterval(300)])
    }.runOnQueue(.main)
    AsyncFunction("read") { (phone:Bool, retry:Bool) async throws -> [String:Any] in
      let start = ProcessInfo.processInfo.systemUptime
      let data: Data
      let rows: Int
      var queueMs = 0
      var boxMs: Int?
      if phone {
        data = await self.camera.frame(false)
        rows = 0
      } else {
        do {
          (data, rows, queueMs, boxMs) = try await self.link.fetch("frame")
        } catch let failure as BlikFailure where failure.code == "http:404" {
          (data, rows, queueMs, boxMs) = try await self.link.fetch("strip")
        }
      }
      let fetched = ProcessInfo.processInfo.systemUptime
      var result = try self.analyze(data, rows, retry)
      result["fetchMs"] = Int(1000*(fetched-start))
      result["kb"] = data.count/1024
      if !phone {
        result["queueMs"] = queueMs
        if let boxMs { result["boxMs"] = boxMs }
      }
      return result
    }
    AsyncFunction("play") { (samples:[Double], rate:Double) throws -> Void in
      guard !self.audioBlocked else { throw issue("Lyd sat på pause.") }
      let session=AVAudioSession.sharedInstance()
      try session.setCategory(.playback,mode:.spokenAudio,options:[.mixWithOthers])
      try session.setActive(true)
      guard !samples.isEmpty,let format=AVAudioFormat(standardFormatWithSampleRate:rate,channels:1),
            let buffer=AVAudioPCMBuffer(pcmFormat:format,frameCapacity:AVAudioFrameCount(samples.count)),
            let channel=buffer.floatChannelData?[0] else {throw issue("Ingen lyd fra stemmen.")}
      buffer.frameLength=buffer.frameCapacity
      for i in samples.indices {channel[i]=Float(samples[i])}
      if self.player.engine==nil {self.engine.attach(self.player)}
      if self.lastRate != rate {
        self.engine.stop()
        self.engine.connect(self.player,to:self.engine.mainMixerNode,format:format)
        self.lastRate=rate
      }
      if !self.engine.isRunning {try self.engine.start()}
      self.player.scheduleBuffer(buffer,completionHandler:nil)
      if !self.player.isPlaying {self.player.play()}
    }.runOnQueue(.main)
    AsyncFunction("stop") {
      self.speech.cancel()
      self.player.stop()
      self.engine.stop()
      try? AVAudioSession.sharedInstance().setActive(false,options:.notifyOthersOnDeactivation)
    }.runOnQueue(.main)
    OnDestroy {
      for observer in self.audioObservers { NotificationCenter.default.removeObserver(observer) }
      self.audioObservers.removeAll()
      Task { @MainActor in ReaderActivity.shared.reset() }
      let speech = self.speech
      DispatchQueue.main.async { speech.cancel() }
      let camera=self.camera
      camera.queue.async{camera.stop()}
      self.player.stop()
      self.engine.stop()
    }
  }
}

