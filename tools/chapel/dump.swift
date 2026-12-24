// usdz -> plain arrays: positions, normals, uv, triangles
import Foundation
import ModelIO
import SceneKit.ModelIO
let a = CommandLine.arguments, asset = MDLAsset(url: URL(fileURLWithPath: a[1])); asset.loadTextures()
var P = [Float](), T = [Float](), I = [UInt32](), n = 0
for m in asset.childObjects(of: MDLMesh.self) as! [MDLMesh] {
  let d = MDLVertexDescriptor(); d.attributes[0] = MDLVertexAttribute(name: MDLVertexAttributePosition, format: .float3, offset: 0, bufferIndex: 0); d.attributes[1] = MDLVertexAttribute(name: MDLVertexAttributeTextureCoordinate, format: .float2, offset: 12, bufferIndex: 0); d.layouts[0] = MDLVertexBufferLayout(stride: 20); m.vertexDescriptor = d
  let t = MDLTransform.globalTransform(with: m, atTime: 0); let b = m.vertexBuffers[0].map().bytes.assumingMemoryBound(to: Float.self)
  for i in 0..<m.vertexCount { let p = t * SIMD4<Float>(b[i*5], b[i*5+1], b[i*5+2], 1); P += [p.x, p.y, p.z]; T += [b[i*5+3], b[i*5+4]] }
  for s in m.submeshes as! [MDLSubmesh] { let ib = s.indexBuffer(asIndexType: .uInt32).map().bytes.assumingMemoryBound(to: UInt32.self); print("submesh", s.geometryType.rawValue, s.indexCount, s.material?.property(with: .baseColor)?.stringValue ?? "-"); for i in 0..<s.indexCount { I.append(ib[i] + UInt32(n)) } }
  n += m.vertexCount
}
print("vertices", n, "triangles", I.count / 3, "bounds", asset.boundingBox)
try P.withUnsafeBytes { Data($0) }.write(to: URL(fileURLWithPath: a[2] + "/pos.f32")); try T.withUnsafeBytes { Data($0) }.write(to: URL(fileURLWithPath: a[2] + "/uv.f32")); try I.withUnsafeBytes { Data($0) }.write(to: URL(fileURLWithPath: a[2] + "/tri.u32"))
