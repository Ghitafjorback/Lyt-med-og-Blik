import Foundation
import CryptoKit

private struct Envelope: Decodable {
  let payload: Data
  let signature: Data
}
private enum Kind: String, Decodable {
  case words, blik
}
private struct Release: Decodable {
  let kind: Kind
  let format: Int
  let version: Int
  let words: [String:String]?
  let files: [String:String]?
}
private enum UpdateError: Error { case invalid }

actor Updates {
  private let root = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    .appendingPathComponent("LytReleases", isDirectory: true)
  private let feed = "https://raw.githubusercontent.com/Ghitafjorback/Lyt-med-opdateringer/main/"
  private let key = "f/siUH9Lz6fmKLE99y0Y3ZP/XYCURXCqE6mqLePH7W4="
  private let session: URLSession = {
    let c = URLSessionConfiguration.ephemeral
    c.timeoutIntervalForRequest = 8
    c.timeoutIntervalForResource = 15
    c.waitsForConnectivity = false
    c.httpShouldSetCookies = false
    return URLSession(configuration:c)
  }()

  private func verify(_ data: Data, _ kind: Kind) throws -> Release {
    guard data.count <= 400000, let bytes = Data(base64Encoded:key) else { throw UpdateError.invalid }
    let signed = try JSONDecoder().decode(Envelope.self, from:data)
    let verifier = try Curve25519.Signing.PublicKey(rawRepresentation:bytes)
    guard verifier.isValidSignature(signed.signature, for:signed.payload) else { throw UpdateError.invalid }
    let r = try JSONDecoder().decode(Release.self, from:signed.payload)
    guard r.kind == kind, r.format == 1, (1...2147483647).contains(r.version),
          let fields = try JSONSerialization.jsonObject(with:signed.payload) as? [String:Any],
          Set(fields.keys) == Set(["kind","version","format",kind == .words ? "words" : "files"])
    else { throw UpdateError.invalid }
    switch kind {
    case .words:
      let alphabet = CharacterSet(charactersIn:"abcdefghijklmnopqrstuvwxyzæøåéü")
      guard let pairs = r.words, pairs.count <= 5000, r.files == nil else { throw UpdateError.invalid }
      for (word,sound) in pairs {
        guard (1...48).contains(word.count), (1...72).contains(sound.count),
              word.unicodeScalars.allSatisfy({alphabet.contains($0)}),
              sound.unicodeScalars.contains(where:{alphabet.contains($0)}),
              sound.unicodeScalars.allSatisfy({alphabet.contains($0) || $0 == " " || $0 == "-"})
        else { throw UpdateError.invalid }
      }
    case .blik:
      // Transport only. Do not write individual scripts or pass them to JavaScript.
      guard let files = r.files, r.words == nil,
            Set(files.keys) == Set(["server.py","camera.py","laesetest.py","kalibrering.py"])
      else { throw UpdateError.invalid }
    }
    return r
  }

  private func file(_ kind: Kind) -> URL { root.appendingPathComponent(kind.rawValue+".json") }
  private func local(_ kind: Kind) -> Release? {
    let saved = try? verify(Data(contentsOf:file(kind)),kind)
    if kind == .words {
      let url = Bundle.main.bundleURL.appendingPathComponent("Lyt.bundle/words.json")
      if let seed = try? verify(Data(contentsOf:url),kind), seed.version > (saved?.version ?? 0) { return seed }
    }
    return saved
  }
  private func refresh(_ kind: Kind) async -> Bool {
    do {
      guard let url = URL(string:feed+kind.rawValue+".json") else { return false }
      let request = URLRequest(url:url,cachePolicy:.reloadIgnoringLocalCacheData)
      let (tmp,response) = try await session.download(for:request)
      guard let http = response as? HTTPURLResponse, http.statusCode == 200,
            http.url == url, (try tmp.resourceValues(forKeys:[.fileSizeKey]).fileSize ?? 400001) <= 400000
      else { return false }
      let data = try Data(contentsOf:tmp)
      let r = try verify(data,kind)
      if r.version > (local(kind)?.version ?? 0) {
        try FileManager.default.createDirectory(at:root,withIntermediateDirectories:true)
        try data.write(to:file(kind),options:.atomic)
      }
      return true
    } catch { return false }
  }
  func check(_ online: Bool) async throws -> String {
    var wordsOK = false, blikOK = false
    if online {
      async let words = refresh(.words)
      async let blik = refresh(.blik)
      let results = await (words,blik)
      wordsOK = results.0
      blikOK = results.1
    }
    let dictionary = local(.words)
    let info: [String:Any] = ["version":local(.blik)?.version ?? 0,
                              "dictionary":dictionary?.version ?? 0,
                              "words":dictionary?.words ?? [:], "online":wordsOK && blikOK,
                              "wordsOK":wordsOK, "blikOK":blikOK]
    return String(decoding:try JSONSerialization.data(withJSONObject:info),as:UTF8.self)
  }
  func packet(_ version: Int) throws -> String {
    let data = try Data(contentsOf:file(.blik))
    guard try verify(data,.blik).version == version else { throw UpdateError.invalid }
    return String(decoding:data,as:UTF8.self)
  }
}
