import AppIntents
import ActivityKit
import WidgetKit
import SwiftUI

private let lilac = Color(red: 0.81, green: 0.69, blue: 1)
private let listen = URL(string: "lytmed://listen")!
private typealias Context = ActivityViewContext<ReaderAttributes>

private struct ReaderMark: View {
  var body: some View {
    VStack(spacing: 0) {
      HStack(spacing: 2) {
        ForEach(0..<5, id: \.self) { i in
          Capsule().frame(width: 2, height: CGFloat([5, 10, 14, 10, 5][i]))
        }
      }
      Path { path in
        path.move(to: CGPoint(x: 1, y: 0))
        path.addQuadCurve(to: CGPoint(x: 17, y: 0), control: CGPoint(x: 9, y: 8))
      }.stroke(style: StrokeStyle(lineWidth: 1.8, lineCap: .round)).frame(width: 18, height: 5)
    }.foregroundStyle(lilac).accessibilityLabel("Lyt med")
  }
}

private struct ReaderStatus: View {
  let context: Context
  var compact = false

  var body: some View {
    let mode = context.isStale ? "open" : context.state.mode
    let icon = mode == "paused" ? "pause.fill" : mode == "speaking" ? "speaker.wave.2.fill" :
      mode == "ready" ? "waveform" : "arrow.up.forward.app"
    let text = mode == "paused" ? "På pause" : mode == "speaking" ? "Læser op" :
      mode == "ready" ? "Lytter" : mode == "lost" ? "Forbind igen" : "Åbn Lyt med"
    HStack(spacing: 6) {
      Image(systemName: icon).foregroundStyle(lilac)
      if !compact { Text(text).font(.headline).lineLimit(1).minimumScaleFactor(0.7) }
    }.accessibilityElement(children: .ignore).accessibilityLabel(Text(text))
  }
}

private struct ReaderButtons: View {
  let context: Context

  @available(iOS 17.0, *)
  private func control(_ command: String, _ symbol: String, _ label: String) -> some View {
    Button(intent: ReaderControl(command, context.attributes.session)) {
      Image(systemName: symbol).frame(width: 38, height: 38)
    }.buttonStyle(.bordered).buttonBorderShape(.circle).tint(lilac).accessibilityLabel(Text(label))
  }

  var body: some View {
    let paused = context.state.mode == "paused"
    let speed = context.state.speed
    HStack {
      if #available(iOS 17.0, *), !context.isStale, context.state.mode != "lost",
         !(paused && context.attributes.phone) {
        control("slower", "minus", "Langsommere").disabled(speed <= 7)
        Text("\(speed / 10),\(speed % 10)×").monospacedDigit()
        control("faster", "plus", "Hurtigere").disabled(speed >= 18)
        Spacer()
        control(paused ? "resume" : "pause", paused ? "play.fill" : "pause.fill",
                paused ? "Fortsæt" : "Pause")
      } else {
        Link(destination: listen) { Label("Åbn Lyt med", systemImage: "arrow.up.forward.app") }
          .foregroundStyle(lilac)
      }
    }
  }
}

@main
struct LytLive: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: ReaderAttributes.self) { context in
      VStack(spacing: 8) {
        HStack {
          ReaderStatus(context: context)
          Spacer()
          Text(context.attributes.phone ? "iPhone" : "Blik").foregroundStyle(lilac)
        }
        ReaderButtons(context: context)
      }.padding().foregroundStyle(.white).activityBackgroundTint(Color(red: 0.13, green: 0.08, blue: 0.21))
        .widgetURL(listen)
    } dynamicIsland: { context in
      DynamicIsland {
        DynamicIslandExpandedRegion(.leading) { ReaderStatus(context: context) }
        DynamicIslandExpandedRegion(.trailing) {
          Text(context.attributes.phone ? "iPhone" : "Blik").foregroundStyle(lilac)
        }
        DynamicIslandExpandedRegion(.bottom) { ReaderButtons(context: context) }
      } compactLeading: {
        ReaderMark()
      } compactTrailing: {
        ReaderStatus(context: context, compact: true)
      } minimal: {
        ReaderStatus(context: context, compact: true)
      }.widgetURL(listen).keylineTint(lilac)
    }
  }
}
