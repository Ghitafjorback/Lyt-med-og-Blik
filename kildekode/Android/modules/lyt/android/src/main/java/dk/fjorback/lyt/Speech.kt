package dk.fjorback.lyt

import android.content.Context
import android.media.*
import android.os.Bundle
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import com.k2fsa.sherpa.onnx.*
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.max

internal class Speech(private val ctx:Context,private val event:(String)->Unit) {
  private val manager=ctx.getSystemService(AudioManager::class.java)
  private val attrs=AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()
  private val listener=AudioManager.OnAudioFocusChangeListener { change ->
    if(change<0 && armed){stop();event("interrupted")}
  }
  private val output=Executors.newSingleThreadExecutor()
  private val epoch=AtomicInteger()
  private var model:OfflineTts?=null
  @Volatile private var armed=false
  @Volatile private var playing:AudioTrack?=null
  @Volatile var ready=false; private set
  @Volatile private var voices=emptyList<android.speech.tts.Voice>()
  private val engine=TextToSpeech(ctx){ status ->
    android.os.Handler(ctx.mainLooper).post { initVoices(status) }
  }
  private fun initVoices(status:Int) {
    if(status==TextToSpeech.SUCCESS) voices=runCatching {
      engine.voices.orEmpty().filter {it.locale.language=="da" && !it.isNetworkConnectionRequired &&
        "notInstalled" !in it.features.orEmpty()}.sortedBy { it.name }
    }.getOrDefault(emptyList())
    ready=true
    event("voicesReady")
  }
  fun list()=voices.mapIndexed {i,v->mapOf("identifier" to v.name,"language" to "da-DK","name" to "Dansk "+(i+1),"quality" to "")}
  private fun copy(path:String,dest:File) {
    val children=ctx.assets.list(path).orEmpty()
    if(children.isEmpty()) ctx.assets.open(path).use {src->dest.outputStream().use {src.copyTo(it)}}
    else {dest.mkdirs();for(child in children) copy("$path/$child",File(dest,child))}
  }
  @Synchronized fun warm():OfflineTts {
    model?.let {return it}
    val dir=File(ctx.noBackupFilesDir,"vits-da-1")
    val marker=File(dir,"ready")
    val dictionary=File(dir,"da_dict-110.ready")
    val filename="da_DK-talesyntese-medium.onnx"
    if(!marker.exists()){
      dir.mkdirs()
      for(name in listOf("espeak-ng-data","tokens.txt",filename)) copy("vits-da/$name",File(dir,name))
      check(File(dir,filename).length()>10000000)
      marker.writeText("1")
      dictionary.writeText("1")
    } else if(!dictionary.exists()) {
      // Existing 1.0 installations already have the model. Replace only the Danish dictionary.
      val temp=File(dir,"da_dict.new")
      copy("vits-da/espeak-ng-data/da_dict",temp)
      check(temp.renameTo(File(dir,"espeak-ng-data/da_dict")))
      dictionary.writeText("1")
    }
    val config=OfflineTtsConfig(model=OfflineTtsModelConfig(numThreads=2,provider="cpu",
      vits=OfflineTtsVitsModelConfig(model=File(dir,filename).path,tokens=File(dir,"tokens.txt").path,
        dataDir=File(dir,"espeak-ng-data").path)))
    return OfflineTts(null,config).also {model=it}
  }
  private data class Clip(val id:Int,val samples:FloatArray,val rate:Int,val epoch:Int)
  private var sequence=0
  @Volatile private var clip:Clip?=null
  private fun system(text:String,id:String,speed:Float,n:Int,generation:Int):Clip {
    val chosen=voices.first {it.name==id}
    check(engine.setVoice(chosen)==TextToSpeech.SUCCESS)
    engine.setSpeechRate(speed)
    val file=File.createTempFile("lyt",".wav",ctx.cacheDir)
    try {
      val latch=CountDownLatch(1)
      var ok=false
      engine.setOnUtteranceProgressListener(object:UtteranceProgressListener(){
        override fun onStart(u:String){}
        override fun onDone(u:String){if(u==n.toString()){ok=true;latch.countDown()}}
        @Deprecated("TTS callback")
        override fun onError(u:String){if(u==n.toString())latch.countDown()}
        override fun onStop(u:String,interrupted:Boolean){if(u==n.toString())latch.countDown()}
      })
      check(engine.synthesizeToFile(text,Bundle(),file,n.toString())==TextToSpeech.SUCCESS)
      check(latch.await(8,TimeUnit.SECONDS) && ok && file.length() in 45L..8000000L)
      val wave=ByteBuffer.wrap(file.readBytes()).order(ByteOrder.LITTLE_ENDIAN)
      check(wave.getInt(0)==0x46464952 && wave.getShort(20).toInt()==1 && wave.getShort(22).toInt()==1 && wave.getShort(34).toInt()==16)
      var i=12
      while(i+8<=wave.limit()) {
        val size=wave.getInt(i+4)
        require(size>=0 && size<=wave.limit()-i-8)
        if(wave.getInt(i)==0x61746164){
          return Clip(n,FloatArray(size/2){wave.getShort(i+8+it*2)/32768f},wave.getInt(24),generation)
        }
        i+=8+size+(size and 1)
      }
      error("wave")
    } finally {file.delete()}
  }
  fun synthesize(text:String,rate:Double,id:String):Map<String,Int> {
    require(text.isNotBlank() && text.length<=2000)
    val generation=epoch.get()
    val n=++sequence
    val speed=rate.toFloat().coerceIn(.5f,2.5f)
    val next=if(id=="piper") {
      val audio=warm().generate(text,0,speed)
      Clip(n,audio.samples,audio.sampleRate,generation)
    } else system(text,id,speed,n,generation)
    check(next.samples.isNotEmpty() && next.rate in 8000..96000 && generation==epoch.get())
    clip=next
    return mapOf("clip" to n,"frames" to next.samples.size,"sampleRate" to next.rate)
  }
  @Synchronized @Suppress("DEPRECATION")
  fun arm() {
    if(armed) return
    check(manager.requestAudioFocus(listener,AudioManager.STREAM_MUSIC,AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)==AudioManager.AUDIOFOCUS_REQUEST_GRANTED)
    armed=true
  }
  fun play(id:Int,started:()->Unit,failed:()->Unit) {
    val c=clip
    check(c!=null && c.id==id)
    clip=null
    output.execute {
      var track:AudioTrack?=null
      var running=false
      try {
        check(epoch.get()==c.epoch && armed)
        val format=AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_FLOAT)
          .setChannelMask(AudioFormat.CHANNEL_OUT_MONO).setSampleRate(c.rate).build()
        val buffer=max(c.rate/3,AudioTrack.getMinBufferSize(c.rate,AudioFormat.CHANNEL_OUT_MONO,AudioFormat.ENCODING_PCM_FLOAT))
        track=AudioTrack.Builder().setAudioAttributes(attrs).setAudioFormat(format)
          .setBufferSizeInBytes((buffer+3)/4*4).setTransferMode(AudioTrack.MODE_STREAM).build()
        synchronized(this) {
          check(epoch.get()==c.epoch && armed)
          playing=track
          track.play()
        }
        var written=0
        while(written<c.samples.size && epoch.get()==c.epoch) {
          val count=track.write(c.samples,written,minOf(1024,c.samples.size-written),AudioTrack.WRITE_BLOCKING)
          check(count>0)
          written+=count
          if(!running){running=true;started()}
        }
        val end=android.os.SystemClock.elapsedRealtime()+1000
        while(epoch.get()==c.epoch && track.playbackHeadPosition<written && android.os.SystemClock.elapsedRealtime()<end) Thread.sleep(6)
      } catch(_:Exception) {
        if(running && epoch.get()==c.epoch) event("interrupted")
      } finally {
        if(!running) failed()
        synchronized(this) {playing=null;track?.release()}
      }
    }
  }
  @Synchronized @Suppress("DEPRECATION")
  fun stop() {
    epoch.incrementAndGet()
    clip=null
    armed=false
    playing?.let {runCatching {it.pause();it.flush()}}
    runCatching {engine.stop();manager.abandonAudioFocus(listener)}
  }
  fun close() {stop();engine.shutdown();output.shutdown();model?.release();model=null}
}
