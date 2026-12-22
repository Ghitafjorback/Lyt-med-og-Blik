import AppIntents
import Foundation

@available(iOS 17.0, *)
struct ReaderControl: LiveActivityIntent {
  static var title: LocalizedStringResource = "Styr Lyt med"
  static var isDiscoverable: Bool { false }
  @Parameter(title: "Handling") var command: String
  @Parameter(title: "Session") var session: String

  init() {}
  init(_ action: String, _ id: String) {
    command = action
    session = id
  }

  func perform() async throws -> some IntentResult {
    let info = ["session": session, "command": command]
    await MainActor.run {
      NotificationCenter.default.post(name: .init("LytReaderControl"), object: nil, userInfo: info)
    }
    return .result()
  }
}
