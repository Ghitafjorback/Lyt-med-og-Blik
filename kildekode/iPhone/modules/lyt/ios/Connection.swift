import Foundation
import Darwin
import Network
import CryptoKit
import NetworkExtension
import Security

func issue(_ message:String) -> NSError {
  NSError(domain:"Lyt",code:1,userInfo:[NSLocalizedDescriptionKey:message])
}

struct BlikFailure: Error {
  let code: String
  init(_ code: String) { self.code = code }
}

// An address on the box's DHCP subnet is only a hint to avoid rejoining.
// Identity always comes from the QR certificate pin and authenticated status.
func onBoxNetwork() -> Bool {
  var head: UnsafeMutablePointer<ifaddrs>?
  guard getifaddrs(&head) == 0, let first = head else { return false }
  defer { freeifaddrs(first) }
  var item: UnsafeMutablePointer<ifaddrs>? = first
  while let entry = item {
    let interface = entry.pointee
    item = interface.ifa_next
    guard String(cString: interface.ifa_name).hasPrefix("en"),
          let addr = interface.ifa_addr, addr.pointee.sa_family == UInt8(AF_INET) else { continue }
    let ip = addr.withMemoryRebound(to: sockaddr_in.self, capacity: 1) {
      UInt32(bigEndian: $0.pointee.sin_addr.s_addr)
    }
    if ip >> 8 == 0x0a2a08 { return true } // 10.42.8.0/24
  }
  return false
}

// One serial HTTPS connection per paired box. Blik always returns Content-Length.
// Reuse TLS for camera frames, never follow redirects or replay control commands.
final class BoxConnection: @unchecked Sendable {
  typealias Reply = (data: Data, rows: Int, queueMs: Int, boxMs: Int?)
  private struct Job {
    let enqueued = ProcessInfo.processInfo.systemUptime
    let request: Data
    let close: Bool
    let status: Bool
    let update: Bool
    let liveFrame: Bool
    let continuation: CheckedContinuation<Reply, Error>
  }
  private let queue = DispatchQueue(label: "Lyt.Blik.WiFi", qos: .userInitiated)
  private let token: String
  private let pin: String
  private var jobs = [Job]()
  private var socket: NWConnection?
  private var serial = 0
  private var received = Data()
  private var queuedMs = 0
  private var boxMs: Int?
  private var header: (end: Int, length: Int, rows: Int)?
  private var invalid = false
  private var trustFailure: String?
  private var verified = false
  private var lastReply: TimeInterval = 0

  private let host: String
  private var waitingReason: String?

  init(_ token: String, _ pin: String, bonjour: Bool) {
    host = bonjour ? "tekstboks.local" : "10.42.8.1"
    self.token = token
    self.pin = pin
  }

  func invalidate() {
    queue.async {
      self.invalid = true
      self.disconnect()
      let pending = self.jobs
      self.jobs.removeAll()
      for job in pending { job.continuation.resume(throwing: BlikFailure("setup")) }
    }
  }

  func get(_ route: String, body: String? = nil) async throws -> Reply {
    guard token.count == 64, token.allSatisfy({ $0.isHexDigit }),
          route.allSatisfy({ $0.isASCII && $0.isLetter }) else { throw BlikFailure("setup") }
    let method = body == nil ? "GET" : "POST"
    var message = "\(method) /\(route) HTTP/1.1\r\nHost: \(host):8790\r\nAuthorization: Bearer \(token)\r\n"
    if let body {
      message += "Connection: close\r\nContent-Type: application/json\r\nContent-Length: \(body.utf8.count)\r\n\r\n" + body
    } else {
      message += "Connection: keep-alive\r\n\r\n"
    }
    let request = Data(message.utf8)
    return try await withCheckedThrowingContinuation { continuation in
      queue.async {
        guard !self.invalid else { continuation.resume(throwing: BlikFailure("setup")); return }
        let job = Job(request: request, close: body != nil, status: route == "status",
                             update: route == "update", liveFrame: body == nil && (route == "frame" || route == "strip"), continuation: continuation)
        // Never reorder control operations or displace an in-flight request.
        if job.liveFrame, let i = self.jobs.indices.dropFirst().first(where: {
          !self.jobs[$0].close && !self.jobs[$0].liveFrame
        }), !self.jobs[i...].contains(where: { $0.close }) {
          self.jobs.insert(job, at: i)
        } else { self.jobs.append(job) }
        if self.jobs.count == 1 { self.start() }
      }
    }
  }

  private func disconnect() {
    socket?.cancel()
    socket = nil
    verified = false
  }

  private func finish(_ result: Result<Reply, Error>, close: Bool = false) {
    guard !jobs.isEmpty else { return }
    serial += 1
    let job = jobs.removeFirst()
    if close || job.close { disconnect() }
    else { lastReply = ProcessInfo.processInfo.systemUptime }
    received = Data()
    header = nil
    job.continuation.resume(with: result)
    if !jobs.isEmpty { start() }
  }

  private func fail(_ code: String) {
    finish(.failure(BlikFailure(code)), close: true)
  }

  private func start() {
    guard let first = jobs.first else { return }
    queuedMs = max(0,Int((ProcessInfo.processInfo.systemUptime - first.enqueued)*1000))
    boxMs = nil
    if let reason = trustFailure { fail(reason); return }
    let ticket = serial
    waitingReason = nil
    // Allow time for Wi-Fi routing and TLS during pairing, not for stale video.
    // The reader discards frames older than 2150 ms. Request a fresh one then.
    let seconds: Double = jobs.first?.status == true ? (onBoxNetwork() ? 7 : 2)
      : (jobs.first?.liveFrame == true ? 2.15 : (jobs.first?.update == true ? 20 : 4))
    queue.asyncAfter(deadline: .now() + seconds) { [weak self] in
      guard let self, self.serial == ticket, !self.jobs.isEmpty else { return }
      let fallback = self.verified ? "timeout" : (onBoxNetwork() ? "connectTimeout" : "noAddress")
      self.fail(self.trustFailure ?? self.waitingReason ?? fallback)
    }
    // The Pi closes idle clients after eight seconds.
    if let link = socket, verified, case .ready = link.state,
       ProcessInfo.processInfo.systemUptime - lastReply < 6 {
      send(link, ticket)
      return
    }
    disconnect()
    let tls = NWProtocolTLS.Options()
    let options = tls.securityProtocolOptions
    sec_protocol_options_set_min_tls_protocol_version(options, .TLSv12)
    sec_protocol_options_set_verify_block(options, { [weak self] _, trust, done in
      guard let self, self.serial == ticket, !self.invalid else { done(false); return }
      let peer = sec_trust_copy_ref(trust).takeRetainedValue() as SecTrust
      guard let chain = SecTrustCopyCertificateChain(peer) as? [SecCertificate],
            let leaf = chain.first else {
        self.trustFailure = "trust"
        done(false)
        return
      }
      let hash = SHA256.hash(data: SecCertificateCopyData(leaf) as Data)
        .map { String(format: "%02x", $0) }.joined()
      self.verified = hash == self.pin
      if !self.verified { self.trustFailure = "pin" }
      done(self.verified)
    }, queue)
    let parameters = NWParameters(tls: tls, tcp: NWProtocolTCP.Options())
    parameters.requiredInterfaceType = .wifi
    let link = NWConnection(host: NWEndpoint.Host(host), port: 8790, using: parameters)
    socket = link
    link.stateUpdateHandler = { [weak self, weak link] state in
      guard let self, let link, self.socket === link else { return }
      switch state {
      case .ready:
        self.waitingReason = nil
        guard self.verified else { self.fail("trust"); return }
        self.send(link, ticket)
      case .waiting(let error):
        // Network.framework retries this same connection as the path changes.
        // Never replay an already submitted request.
        if self.jobs.isEmpty { self.disconnect(); return }
        let reason = self.reason(error, link)
        if self.trustFailure != nil || reason.hasPrefix("tls:") {
          self.fail(reason)
        } else {
          self.waitingReason = reason
        }
      case .preparing:
        self.waitingReason = nil
      case .failed(let error):
        if self.jobs.isEmpty { self.disconnect(); return }
        self.fail(self.reason(error, link))
      case .cancelled: self.fail("closed")
      default: break
      }
    }
    link.start(queue: queue)
  }

  private func reason(_ error: NWError, _ link: NWConnection) -> String {
    if let failure = trustFailure { return failure }
    if link.currentPath?.unsatisfiedReason == .localNetworkDenied { return "denied" }
    switch error {
    case .tls(let status): return "tls:" + String(status)
    case .dns(_): return "lookup"
    case .posix(let code):
      switch code {
      case .ECONNREFUSED: return "refused"
      case .ENETUNREACH, .EHOSTUNREACH, .ENETDOWN, .EHOSTDOWN: return "unreachable"
      case .ETIMEDOUT: return "connectTimeout"
      case .ECONNRESET, .EPIPE: return "closed"
      default: return "posix:" + String(code.rawValue)
      }
    @unknown default: return "wifiPath"
    }
  }

  private func send(_ link: NWConnection, _ ticket: Int) {
    guard ticket == serial, let job = jobs.first, verified else { return }
    link.send(content: job.request, completion: .contentProcessed { [weak self, weak link] error in
      guard let self, let link, self.socket === link, self.serial == ticket else { return }
      if let error { self.fail(self.reason(error, link)); return }
      self.read(link, ticket)
    })
  }

  private func read(_ link: NWConnection, _ ticket: Int) {
    link.receive(minimumIncompleteLength: 1, maximumLength: 65536) {
      [weak self, weak link] chunk, _, complete, error in
      guard let self, let link, self.socket === link, self.serial == ticket else { return }
      if let chunk { self.received.append(chunk) }
      if self.header == nil {
        if let boundary = self.received.range(of: Data([13,10,13,10])) {
          guard boundary.lowerBound < 8192,
                let text = String(data: self.received.prefix(boundary.lowerBound), encoding: .ascii)
          else { self.fail("response"); return }
          let lines = text.components(separatedBy: "\r\n")
          let status = lines[0].split(separator: " ")
          guard status.count >= 2, status[0] == "HTTP/1.1", let code = Int(status[1])
          else { self.fail("response"); return }
          guard code == 200 || code == 204 else { self.fail("http:" + String(code)); return }
          var length: Int?
          var rows = 0
          for line in lines.dropFirst() {
            let pair = line.split(separator: ":", maxSplits: 1)
            guard pair.count == 2 else { self.fail("response"); return }
            let value = pair[1].trimmingCharacters(in: .whitespaces)
            switch pair[0].lowercased() {
            case "content-length":
              guard length == nil, let n = Int(value), (0..<1000000).contains(n)
              else { self.fail("response"); return }
              length = n
            case "x-blik-ms":
              if let ms = Int(value), (0...30000).contains(ms) { self.boxMs = ms }
            case "x-rows": rows = Int(value) ?? 0
            case "transfer-encoding": self.fail("response"); return
            default: break
            }
          }
          guard let length, code != 204 || length == 0 else { self.fail("response"); return }
          self.header = (boundary.upperBound, length, rows)
        } else if self.received.count > 8192 { self.fail("response"); return }
      }
      if let h = self.header, self.received.count >= h.end + h.length {
        guard self.received.count == h.end + h.length else { self.fail("response"); return }
        self.finish(.success((Data(self.received.dropFirst(h.end)), h.rows, self.queuedMs, self.boxMs)), close: complete || error != nil)
      } else if let error {
        self.fail(self.reason(error, link))
      } else if complete {
        self.fail("closed")
      } else {
        self.read(link, ticket)
      }
    }
  }
}

actor BoxLink {
  var current:BoxConnection?
  func setup(_ token: String, _ pin: String, bonjour: Bool = false) {
    current?.invalidate()
    current = BoxConnection(token, pin, bonjour: bonjour)
  }
  func clear(){current?.invalidate(); current=nil}
  func fetch(_ route:String,body:String?=nil) async throws -> BoxConnection.Reply {
    guard let box=current else {throw issue("Scan koden på Blik.")}
    return try await box.get(route,body:body)
  }
}

@MainActor func joinNetwork(_ ssid:String,_ password:String) async throws {
  let config=NEHotspotConfiguration(ssid:ssid,passphrase:password,isWEP:false)
  config.joinOnce=false
  try await withCheckedThrowingContinuation { (c:CheckedContinuation<Void,Error>) in
    NEHotspotConfigurationManager.shared.apply(config) { error in
      if let error=error,(error as NSError).code != NEHotspotConfigurationError.alreadyAssociated.rawValue {
        c.resume(throwing:error)
      } else { c.resume() }
    }
  }
}

