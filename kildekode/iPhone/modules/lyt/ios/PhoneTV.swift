import Foundation
import CoreGraphics

// Accessed only on the camera queue. Only a confirmed manual selection survives
// a camera session. The stored coordinates use the preview's top-left origin.
struct PhoneTV {
  private let defaults: UserDefaults
  private let key = "lyt.phone.manualTV.v1"
  private var candidate: CGRect?
  private var deadline = 0.0
  private(set) var locked: CGRect?
  private(set) var lost = false
  private(set) var isManual = false
  var searching: Bool { deadline > 0 }

  init(defaults: UserDefaults = .standard) {
    self.defaults = defaults
  }

  private static func bounds(_ rect: [Double]) -> CGRect? {
    guard rect.count == 4,
          rect.allSatisfy({ $0.isFinite && (0...1).contains($0) }),
          rect[2] >= 0.1, rect[3] >= 0.1,
          rect[0]+rect[2] <= 1.000001, rect[1]+rect[3] <= 1.000001
    else { return nil }
    // Vision uses the bottom-left origin.
    return CGRect(x: rect[0], y: max(0, 1-rect[1]-rect[3]), width: rect[2], height: rect[3])
  }

  mutating func stop() {
    locked = nil
    candidate = nil
    lost = false
    deadline = 0
    isManual = false
  }

  mutating func wake(at now: Double) {
    stop()
    if let rect = defaults.array(forKey: key) as? [Double], let bounds = Self.bounds(rect) {
      locked = bounds
      isManual = true
    } else {
      deadline = now + 10
    }
  }

  mutating func find(at now: Double) {
    defaults.removeObject(forKey: key)
    stop()
    deadline = now + 10
  }

  mutating func mark(_ rect: [Double]) -> Bool {
    guard let bounds = Self.bounds(rect) else { return false }
    defaults.set(rect, forKey: key)
    stop()
    locked = bounds
    isManual = true
    return true
  }

  mutating func expire(at now: Double) {
    if searching && now > deadline {
      deadline = 0
      lost = true
    }
  }

  mutating func observe(_ box: CGRect?) {
    guard searching else { return }
    if let b = box, let old = candidate {
      let overlap = old.intersection(b)
      if overlap.width * overlap.height > 0.83 * max(old.width * old.height, b.width * b.height) {
        locked = b
        deadline = 0
      }
    }
    candidate = box
  }
}
