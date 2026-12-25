import AVFoundation
import CoreImage
import Vision
import UIKit

final class PhoneCamera:NSObject, AVCaptureVideoDataOutputSampleBufferDelegate, @unchecked Sendable {
  let queue=DispatchQueue(label:"Lyt.camera",qos:.userInitiated)
  private let session=AVCaptureSession()
  private var camera:AVCaptureDevice?
  private var image:CGImage?
  private let context=CIContext(options:[.cacheIntermediates:false])
  private var last=0.0
  private var lastSearch=0.0
  private var deadline=0.0
  private var candidate:CGRect?
  private var locked:CGRect?
  private var lost=false
  private var manual=false
  func start() throws {
    guard AVCaptureDevice.authorizationStatus(for:.video) == .authorized else {throw issue("Tillad kameraet.")}
    if camera==nil {
      guard let d=AVCaptureDevice.default(.builtInWideAngleCamera,for:.video,position:.back) else {throw issue("Intet bagkamera.")}
      let i=try AVCaptureDeviceInput(device:d)
      let o=AVCaptureVideoDataOutput()
      o.alwaysDiscardsLateVideoFrames=true
      o.videoSettings=[kCVPixelBufferPixelFormatTypeKey as String:kCVPixelFormatType_32BGRA]
      o.setSampleBufferDelegate(self,queue:queue)
      session.beginConfiguration()
      session.sessionPreset = .hd1920x1080
      guard session.canAddInput(i) else {session.commitConfiguration();throw issue("Kameraet er optaget.")}
      session.addInput(i)
      guard session.canAddOutput(o) else {session.removeInput(i);session.commitConfiguration();throw issue("Kan ikke se billedet.")}
      session.addOutput(o)
      o.connection(with:.video)?.videoOrientation = .portrait
      session.commitConfiguration()
      camera=d
    }
    if !session.isRunning {session.startRunning();find()}
  }
  func stop(){if session.isRunning{session.stopRunning()};image=nil;fullFrame()}
  func focus(_ auto:Bool,_ value:Double) throws {
    guard let d=camera else {throw issue("Start kameraet.")}
    try d.lockForConfiguration()
    defer{d.unlockForConfiguration()}
    if auto && d.isFocusModeSupported(.continuousAutoFocus) {
      if d.isFocusPointOfInterestSupported {d.focusPointOfInterest=CGPoint(x:0.5,y:0.5)}
      d.focusMode = .continuousAutoFocus
    } else if !auto && d.isLockingFocusWithCustomLensPositionSupported {
      d.setFocusModeLocked(lensPosition:Float(min(1,max(0,value))),completionHandler:nil)
    } else {throw issue("Fokus er låst.")}
    manual = !auto
  }
  func find(){
    try? focus(true,0)
    locked=nil;candidate=nil;lost=false;deadline=ProcessInfo.processInfo.systemUptime+10
  }
  func fullFrame(){
    locked=nil;candidate=nil;lost=false;deadline=0
  }
  func captureOutput(_ output:AVCaptureOutput,didOutput sampleBuffer:CMSampleBuffer,from connection:AVCaptureConnection) {
    let now=ProcessInfo.processInfo.systemUptime
    guard now-last>0.105,let p=CMSampleBufferGetImageBuffer(sampleBuffer) else{return}
    last=now
    let source=CIImage(cvPixelBuffer:p)
    let w=source.extent.width
    let height=floor(w*0.68)
    let crop=CGRect(x:0,y:floor((source.extent.height-height)/2),width:w,height:height)
    guard let cg=context.createCGImage(source,from:crop) else{return}
    image=cg
    if deadline==0 || now-lastSearch<0.45{return}
    if now>deadline {deadline=0;lost=true;return}
    lastSearch=now
    let r=VNDetectRectanglesRequest()
    r.minimumAspectRatio=0.38;r.maximumAspectRatio=0.78;r.minimumSize=0.24
    r.maximumObservations=6;r.minimumConfidence=0.55;r.quadratureTolerance=20
    try? VNImageRequestHandler(cgImage:cg,options:[:]).perform([r])
    let valid=(r.results ?? []).map{$0.boundingBox}.filter{$0.width>0.34 && $0.width/$0.height>0.88}
    if let b=valid.max(by:{$0.width<$1.width}){
      if let old=candidate,old.intersection(b).width*old.intersection(b).height > 0.83*max(old.width*old.height,b.width*b.height) {
        locked=b;deadline=0
      }
      candidate=b
    } else {candidate=nil}
  }
  func state()->[String:Any]{
    let b=locked ?? CGRect(x:0,y:0,width:1,height:1)
    return ["ready":image != nil,"awake":session.isRunning,"auto":!manual,"canFocus":camera?.isLockingFocusWithCustomLensPositionSupported ?? false,"lens":Double(camera?.lensPosition ?? 0),"af":camera?.isAdjustingFocus==true ? 1:2,"searching":deadline>0,"problem":lost ? "lost":"","rect":[b.minX,1-b.maxY,b.width,b.height]]
  }
  func snapshot(_ preview:Bool)->Data{
    guard let image=image,ProcessInfo.processInfo.systemUptime-last<1.6 else{return Data()}
    if preview{return UIImage(cgImage:image).jpegData(compressionQuality:0.59) ?? Data()}
    let b=locked ?? CGRect(x:0,y:0,width:1,height:1)
    let w=CGFloat(image.width),h=CGFloat(image.height)
    let rect=CGRect(x:b.minX*w,y:(1-b.maxY)*h,width:b.width*w,height:b.height*h).integral
    guard let band=image.cropping(to:rect) else{return Data()}
    return UIImage(cgImage:band).jpegData(compressionQuality:0.92) ?? Data()
  }
  func frame(_ preview:Bool) async -> Data {
    await withCheckedContinuation { c in queue.async{ c.resume(returning:self.snapshot(preview)) } }
  }
}
