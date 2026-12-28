package dk.fjorback.lyt

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Matrix
import android.graphics.Rect
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CaptureRequest
import android.os.SystemClock.elapsedRealtime
import android.util.Size
import android.view.Surface
import androidx.annotation.OptIn
import androidx.camera.camera2.interop.*
import androidx.camera.core.*
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.lifecycle.LifecycleOwner
import java.util.concurrent.Executors
import kotlin.math.*

@OptIn(ExperimentalCamera2Interop::class)
internal class PhoneCamera(ctx:Context) {
  private val prefs=ctx.getSharedPreferences("lyt.camera",Context.MODE_PRIVATE)
  private val key="manualTV.v1"
  private var selection:List<Double>?=null

  private fun valid(r:List<Double>) = r.size==4 && r.all {it in 0.0..1.0} &&
    r[2]>=0.1 && r[3]>=0.1 && r[0]+r[2]<=1.000001 && r[1]+r[3]<=1.000001

  // Matches the upright preview and works even when CameraX changes resolution.
  private fun pixels(r:List<Double>,frame:Bitmap):Rect = Rect(
    floor(r[0]*frame.width).toInt(),floor(r[1]*frame.height).toInt(),
    min(frame.width,ceil((r[0]+r[2])*frame.width).toInt()),
    min(frame.height,ceil((r[1]+r[3])*frame.height).toInt()))

  @Synchronized fun mark(rect:List<Double>) {
    require(camera!=null && latest!=null && valid(rect))
    val r=rect.toList()
    prefs.edit().putString(key,r.joinToString(",")).apply()
    full()
    selection=r
  }
  private val frames = Executors.newSingleThreadExecutor()
  private var provider: ProcessCameraProvider? = null
  private var analysis: ImageAnalysis? = null
  private var camera: Camera? = null
  private var near = 0f
  private var manual = false
  private var lens = 0.5
  @Volatile private var generation = 0
  @Volatile private var latest: Bitmap? = null
  @Volatile private var stamp = 0L
  @Volatile private var area: Rect? = null
  @Volatile private var deadline = 0L
  private var candidate: Rect? = null
  private var checked = 0L

  @Suppress("DEPRECATION")
  @Synchronized fun start(p: ProcessCameraProvider, owner: LifecycleOwner) {
    if (camera != null) return
    val token = ++generation
    val use = ImageAnalysis.Builder()
      .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
      .setTargetResolution(Size(1080,1920))
      .setTargetRotation(Surface.ROTATION_0)
      .build()
    provider = p
    analysis = use
    use.setAnalyzer(frames) { proxy ->
      try {
        val now = elapsedRealtime()
        if (generation == token && now-stamp >= 90) {
          val frame = center(proxy)
          synchronized(this) {
            if (generation == token) {
              latest = frame
              stamp = now
              if (deadline > now && now-checked >= 350) {
                checked = now
                val found = screen(frame)
                val previous = candidate
                if (found != null && previous != null &&
                    abs(found.left-previous.left)+abs(found.right-previous.right)+
                    abs(found.top-previous.top)+abs(found.bottom-previous.bottom) < frame.width/12) {
                  area = found
                  deadline = 0
                }
                candidate = found
              }
            }
          }
        }
      } finally { proxy.close() }
    }
    try {
      val cam = p.bindToLifecycle(owner, CameraSelector.DEFAULT_BACK_CAMERA, use)
      camera = cam
      val info = Camera2CameraInfo.from(cam.cameraInfo)
      near = info.getCameraCharacteristic(CameraCharacteristics.LENS_INFO_MINIMUM_FOCUS_DISTANCE) ?: 0f
      if (info.getCameraCharacteristic(CameraCharacteristics.REQUEST_AVAILABLE_CAPABILITIES)
            ?.contains(CameraCharacteristics.REQUEST_AVAILABLE_CAPABILITIES_MANUAL_SENSOR) != true) near = 0f
      val stored=prefs.getString(key,null)?.split(",")?.map {it.toDoubleOrNull() ?: Double.NaN}
      if(stored!=null && valid(stored)) selection=stored else beginSearch()
    } catch (e: Exception) { stop(); throw e }
  }

  @Synchronized fun stop() {
    generation++
    analysis?.let { it.clearAnalyzer(); provider?.unbind(it) }
    analysis=null; camera=null; latest=null; near=0f; stamp=0L
    full()
  }
  fun close() { stop(); frames.shutdown() }
  @Synchronized fun full() { selection=null; candidate=null; area=null; deadline=0 }
  @Synchronized fun find() {
    prefs.edit().remove(key).apply()
    beginSearch()
  }
  private fun beginSearch() {
    if (manual) focus(true,0.5)
    full()
    deadline=elapsedRealtime()+5500
  }
  fun focus(auto:Boolean,value:Double) {
    val controls=Camera2CameraControl.from(checkNotNull(camera).cameraControl)
    if (auto) controls.clearCaptureRequestOptions() else {
      require(near>0f)
      lens=value.coerceIn(0.0,1.0)
      controls.setCaptureRequestOptions(CaptureRequestOptions.Builder()
        .setCaptureRequestOption(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_OFF)
        .setCaptureRequestOption(CaptureRequest.LENS_FOCUS_DISTANCE, (1f-lens.toFloat())*near)
        .build())
    }
    manual=!auto
  }
  @Synchronized fun state():Map<String,Any> {
    val frame=latest
    val r=area
    val rect = selection ?: if(frame==null || r==null) listOf(0.0,0.0,1.0,1.0) else
      listOf(r.left.toDouble()/frame.width,r.top.toDouble()/frame.height,
        r.width().toDouble()/frame.width,r.height().toDouble()/frame.height)
    val now=elapsedRealtime()
    return mapOf("awake" to (camera!=null), "ready" to (frame!=null && now-stamp<1600),
      "manualTV" to (selection!=null),"auto" to !manual,"canFocus" to (near>0f),"lens" to lens,"af" to 2,
      "searching" to (now<deadline),"problem" to if (deadline>0 && now>=deadline) "lost" else "",
      "rect" to rect)
  }
  private var lastRead = 0L
  fun image(preview:Boolean): Bitmap? {
    // A repeat observation must come from another physical exposure.
    if (!preview) for(i in 0..14) {
      if (lastRead != stamp) break
      Thread.sleep(12)
    }
    val frame:Bitmap
    val box:Rect?
    synchronized(this) {
      if (elapsedRealtime()-stamp>1600 || (!preview && lastRead==stamp)) return null
      frame=latest ?: return null
      box=selection?.let {pixels(it,frame)} ?: area
      if (!preview) lastRead=stamp
    }
    if (preview || box==null || box.right>frame.width || box.bottom>frame.height) return frame
    return Bitmap.createBitmap(frame,box.left,box.top,box.width(),box.height())
  }

  private fun center(proxy: ImageProxy): Bitmap {
    val rotation=proxy.imageInfo.rotationDegrees
    val sideways=rotation%180!=0
    val image=proxy.toBitmap()
    val width=if(sideways) min(image.width,(image.height*.68).toInt()) else image.width
    val height=if(sideways) image.height else min(image.height,(width*.68).toInt())
    val result=Bitmap.createBitmap(image,(image.width-width)/2,(image.height-height)/2,width,height,
      Matrix().apply { postRotate(rotation.toFloat()) },true)
    if (result !== image) image.recycle()
    return result
  }

  // Seek four sustained edges around the centre. Only lock the crop when
  // a second image independently produces the same rectangle.
  private fun screen(image: Bitmap): Rect? {
    val w=160; val h=108
    val small=Bitmap.createScaledBitmap(image,w,h,true)
    val px=IntArray(w*h)
    small.getPixels(px,0,w,0,0,w,h)
    val g=px.map { ((it ushr 8) and 255) }
    fun best(range:IntRange, vertical:Boolean):Int? {
      var index:Int?=null
      var peak=0
      val span=if(vertical) 33..75 else 44..116
      for(i in range) {
        var score=0
        for(j in span) {
          val p=if(vertical) j*w+i else i*w+j
          val step=if(vertical) 1 else w
          val d=abs(g[p-step]-g[p+step])
          if(d>14) score+=min(d,60)
        }
        if(score>peak && score>span.count()*12) { peak=score; index=i }
      }
      return index
    }
    val left=best(2..50,true) ?: return null
    val right=best(110..157,true) ?: return null
    val top=best(2..43,false) ?: return null
    val bottom=best(65..105,false) ?: return null
    if ((right-left).toDouble()/(bottom-top) !in 1.28..2.65) return null
    return Rect((left-2)*image.width/w,(top-2)*image.height/h,
      (right+2)*image.width/w,(bottom+2)*image.height/h)
  }
}
