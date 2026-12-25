package dk.fjorback.lyt

import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Rect
import android.os.SystemClock.elapsedRealtime
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import java.util.concurrent.TimeUnit
import kotlin.math.*

internal class Reader {
  private val detector=TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
  fun close() = detector.close()
  private fun grey(c:Int)=(Color.red(c)*77+Color.green(c)*150+Color.blue(c)*29) shr 8
  private fun evidence(b:Bitmap,rect:Rect):Pair<Int,Int> {
    val r=Rect(rect)
    r.inset(-r.height()/10,-r.height()/6)
    if(!r.intersect(0,0,b.width,b.height)) return 0 to 0
    val px=IntArray(r.width()*r.height())
    b.getPixels(px,0,r.width(),r.left,r.top,r.width(),r.height())
    val bins=IntArray(256)
    val step=max(1,px.size/9000)
    var n=0
    for(i in px.indices step step){ bins[grey(px[i])]++; n++ }
    fun percentile(p:Int):Int {
      var total=0
      for(i in bins.indices) { total+=bins[i]; if(total*100>=p*n) return i }
      return 255
    }
    return percentile(94) to percentile(40)
  }
  private fun recognize(source:Bitmap,original:Bitmap,full:Boolean):List<Map<String,Any>> {
    val text=Tasks.await(detector.process(InputImage.fromBitmap(source,0)),5,TimeUnit.SECONDS)
    val w=original.width.toDouble(); val h=original.height.toDouble()
    return text.textBlocks.flatMap { it.lines }.mapNotNull { line ->
      val r=line.boundingBox ?: return@mapNotNull null
      if (!r.intersect(0,0,w.toInt(),h.toInt()) || line.text.isBlank()) return@mapNotNull null
      if (full && r.height()/h !in .012.. .115) return@mapNotNull null
      if (!full && r.height()/h < .04) return@mapNotNull null
      val conf=(line.confidence*100).roundToInt()
      if (conf<35) return@mapNotNull null
      val (light,bg)=if(full) evidence(original,r) else 255 to 0
      mapOf("text" to line.text, "conf" to conf, "x" to r.left/w,"y" to r.top/h,
        "w" to r.width()/w, "h" to r.height()/h, "light" to light,"background" to bg)
    }
  }
  private fun usable(lines:List<Map<String,Any>>) = lines.any {
    it["conf"] as Int >=62 && it["light"] as Int >=85 &&
        (it["light"] as Int)-(it["background"] as Int)>=36
  }
  fun analyze(image:Bitmap?,rows:Int,retry:Boolean):MutableMap<String,Any> {
    if(image==null) return mutableMapOf("text" to "", "conf" to 0, "rows" to 0, "ocr" to 0,"empty" to true)
    val start=elapsedRealtime()
    val full=rows==0
    var lines=recognize(image,image,full)
    val first=elapsedRealtime()-start
    var cutoff=0
    if(retry && !usable(lines)) {
      val px=IntArray(image.width*image.height)
      image.getPixels(px,0,image.width,0,0,image.width,image.height)
      val hist=IntArray(256)
      for(i in px.indices step 13) hist[grey(px[i])]++
      var acc=0
      for(i in 255 downTo 0) {
        acc+=hist[i]
        if(acc*1300>=px.size){cutoff=(i-32).coerceIn(100,220);break}
      }
      for (i in px.indices) px[i]=if(grey(px[i])>=cutoff) Color.BLACK else Color.WHITE
      val alt=Bitmap.createBitmap(px,image.width,image.height,Bitmap.Config.ARGB_8888)
      val second=runCatching { recognize(alt,image,full) }.getOrNull()
      if(second!=null && usable(second)) lines=second
    }
    return mutableMapOf("observations" to lines,"full" to full,"expected" to rows,
      "threshold" to cutoff,"ocr" to first,"retryMs" to elapsedRealtime()-start-first)
  }
}
