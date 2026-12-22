import ActivityKit
import UIKit

@MainActor
final class ReaderActivity {
  static let shared = ReaderActivity()
  private var current: Activity<ReaderAttributes>?
  private var observer: NSObjectProtocol?
  private var pending: Task<Void, Never>?

  func reset(_ emit: ((String) -> Void)? = nil) {
    if let observer { NotificationCenter.default.removeObserver(observer) }
    observer = nil
    current = nil
    let old = Activity<ReaderAttributes>.activities
    Task { for item in old { await item.end(nil, dismissalPolicy: .immediate) } }
    guard let emit else { return }
    observer = NotificationCenter.default.addObserver(forName: .init("LytReaderControl"),
      object: nil, queue: .main) { [weak self] note in
      guard let session = note.userInfo?["session"] as? String,
            let action = note.userInfo?["command"] as? String else { return }
      Task { @MainActor in
        guard let activity = self?.current, activity.attributes.session == session,
              activity.activityState == .active else { return }
        emit(action)
      }
    }
  }

  func show(_ mode: String, phone: Bool, speed: Int, start: Bool) {
    if mode == "end" || current?.attributes.phone != phone {
      if let old = current { Task { await old.end(nil, dismissalPolicy: .immediate) } }
      current = nil
      if mode == "end" { return }
    }
    let content = ActivityContent(state: ReaderAttributes.ContentState(mode: mode, speed: speed),
      staleDate: Date().addingTimeInterval(60))
    if let item = current, item.activityState == .active || item.activityState == .stale {
      let previous = pending
      pending = Task {
        await previous?.value
        if current?.id == item.id { await item.update(content) }
      }
    } else if start && UIApplication.shared.applicationState == .active &&
                ActivityAuthorizationInfo().areActivitiesEnabled {
      current = try? Activity.request(attributes: ReaderAttributes(session: UUID().uuidString, phone: phone),
        content: content, pushType: nil)
    }
  }
}
