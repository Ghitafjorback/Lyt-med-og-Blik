import ActivityKit

struct ReaderAttributes: ActivityAttributes {
  let session: String
  let phone: Bool
  struct ContentState: Codable, Hashable {
    let mode: String
    let speed: Int
  }
}
