import Foundation
import RealityKit
let a = CommandLine.arguments
var c = PhotogrammetrySession.Configuration()
c.isObjectMaskingEnabled = false; c.sampleOrdering = .sequential; c.featureSensitivity = .normal
c.checkpointDirectory = URL(fileURLWithPath: a[3], isDirectory: true)
let s = try PhotogrammetrySession(input: URL(fileURLWithPath: a[1], isDirectory: true), configuration: c)
let t0 = Date()
let detail: [String: PhotogrammetrySession.Request.Detail] = ["preview": .preview, "reduced": .reduced, "medium": .medium, "full": .full]
let task = Task {
  do { var last = -1
    for try await o in s.outputs {
      switch o {
      case .requestProgress(_, let f): let p = Int(f * 20); if p != last { last = p; print("\(p * 5)% after \(Int(Date().timeIntervalSince(t0))) s"); fflush(stdout) }
      case .requestComplete(let r, let x): print("done", r, x); fflush(stdout)
      case .requestError(let r, let e): print("ERROR", r, e)
      case .invalidSample(let i, let why): print("invalid", i, why)
      case .processingComplete: print("complete after \(Int(Date().timeIntervalSince(t0))) s"); exit(0)
      default: break
      } } } catch { print("FAILED", error); exit(1) } }
try s.process(requests: a[4...].map { n in PhotogrammetrySession.Request.modelFile(url: URL(fileURLWithPath: a[2] + "/" + n + ".usdz"), detail: detail[n]!) } + [.poses, .bounds])
RunLoop.main.run()
