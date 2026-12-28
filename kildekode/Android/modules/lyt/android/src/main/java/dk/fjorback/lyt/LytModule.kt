package dk.fjorback.lyt

import android.content.*
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.AudioManager
import android.os.Build
import android.os.PersistableBundle
import android.os.SystemClock.elapsedRealtime
import android.util.Base64
import android.util.Log
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleOwner
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream
import java.util.concurrent.Executor
import java.util.concurrent.Executors

class LytModule:Module() {
  private val reading=Executors.newSingleThreadExecutor()
  private val speech=Executors.newSingleThreadExecutor()
  private val control=Executors.newSingleThreadExecutor()
  private val sync=Executors.newSingleThreadExecutor()
  private val camera by lazy { PhoneCamera(ctx) }
  private lateinit var ctx:Context
  private lateinit var voice:Speech
  private lateinit var reader:Reader
  private lateinit var link:Blik
  private lateinit var updates:Updates
  private var activation=0
  @Volatile private var closed=false
  private val noisy=object:BroadcastReceiver() {
    override fun onReceive(c:Context,i:Intent) {
      if(i.action==AudioManager.ACTION_AUDIO_BECOMING_NOISY){voice.stop();notifyControl("headphonesLost")}
    }
  }
  private fun notifyControl(command:String) {
    if(!closed) sendEvent("onReaderControl",mapOf("command" to command))
  }
  private fun fail(p:Promise,t:Throwable) {
    Log.w("Lyt","Native operation failed: "+t.javaClass.simpleName)
    p.reject("ERR_LYT","Handlingen kunne ikke udføres",null)
  }
  private fun work(executor:Executor,p:Promise,fn:()->Any?) {
    executor.execute {try {p.resolve(fn())} catch(e:Exception){fail(p,e)} catch(e:LinkageError){fail(p,e)}}
  }
  private fun phone(route:String,auto:Boolean,lens:Double,p:Promise) {
    val main=ContextCompat.getMainExecutor(ctx)
    main.execute {
      try {
        if(route=="wake") {
          val token=++activation
          val future=ProcessCameraProvider.getInstance(ctx)
          future.addListener({
            try {
              check(token==activation && !closed)
              val owner=appContext.currentActivity as? LifecycleOwner ?: error("activity")
              camera.start(future.get(),owner)
              p.resolve(camera.state())
            } catch(e:Exception){fail(p,e)}
          },main)
        } else {
          when(route) {
            "sleep"->{activation++;camera.stop()}
            "find"->camera.find()
            "full"->camera.full()
            "focus"->camera.focus(auto,lens)
          }
          p.resolve(camera.state())
        }
      } catch(e:Exception){fail(p,e)}
    }
  }
  private fun readFrame(phone:Boolean,retry:Boolean):Map<String,Any> {
    val start=elapsedRealtime()
    val frame=if(phone)null else try {link.fetch("frame")} catch(e:IllegalStateException) {
      if(e.message!="http:404") throw e
      link.fetch("strip")
    }
    val image=if(frame==null) camera.image(false)
      else BitmapFactory.decodeByteArray(frame.data,0,frame.data.size)
    val fetched=elapsedRealtime()
    val result=reader.analyze(image,frame?.rows?:0,retry)
    result["fetchMs"]=fetched-start
    result["kb"]=(frame?.data?.size?:0)/1024
    result["queueMs"]=0
    frame?.boxMs?.let {result["boxMs"]=it}
    return result
  }
  override fun definition()=ModuleDefinition {
    Name("Lyt")
    Events("onReaderControl")
    OnCreate {
      ctx=requireNotNull(appContext.reactContext).applicationContext
      link=Blik(ctx)
      updates=Updates(ctx)
      reader=Reader()
      voice=Speech(ctx,::notifyControl)
      ContextCompat.registerReceiver(ctx,noisy,IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY),ContextCompat.RECEIVER_NOT_EXPORTED)
      speech.execute {runCatching {voice.warm()}.onFailure {Log.e("Lyt","Could not load Danish voice",it)}}
    }
    OnDestroy {
      closed=true
      runCatching {ctx.unregisterReceiver(noisy)}
      link.clear()
      ContextCompat.getMainExecutor(ctx).execute {camera.close()}
      reading.execute {reader.close()}
      voice.stop()
      speech.execute {voice.close()}
      for(pool in listOf(reading,speech,control,sync)) pool.shutdown()
    }
    Function("appleVoices"){voice.list()}
    Function("voicesReady"){voice.ready}
    AsyncFunction("armAudio"){voice.arm()}
    AsyncFunction("stop"){voice.stop()}
    AsyncFunction("synthesize"){text:String,speed:Double,id:String,p:Promise->
      work(speech,p){voice.synthesize(text,speed,id)}
    }
    AsyncFunction("playClip"){id:Int,p:Promise->
      try {voice.play(id,{p.resolve(null)},{p.reject("ERR_AUDIO","Lydfejl",null)})}
      catch(e:Exception){fail(p,e)}
    }
    Function("needsLocalPermission"){ctx.applicationInfo.targetSdkVersion>=37}
    Function("onBoxNetwork"){link.local()}
    AsyncFunction("configure"){id:String,token:String,pin:String->
      require(id.matches(Regex("[a-f0-9]{12}")))
      link.configure(token,pin,false)
    }
    AsyncFunction("configureBonjour"){token:String,pin:String->link.configure(token,pin,true)}
    AsyncFunction("clear"){link.clear()}
    AsyncFunction("remove"){_:String->link.release()}
    AsyncFunction("join"){ssid:String,password:String,p:Promise->
      try {link.join(ssid,password){p.resolve(it)}} catch(e:Exception){fail(p,e)}
    }
    AsyncFunction("box"){route:String,body:String,p:Promise->work(control,p){link.box(route,body)}}
    AsyncFunction("phone"){route:String,auto:Boolean,lens:Double,p:Promise->phone(route,auto,lens,p)}
    AsyncFunction("read"){phone:Boolean,retry:Boolean,p:Promise->work(reading,p){readFrame(phone,retry)}}
    AsyncFunction("markPhone"){rect:List<Double>,p:Promise->
      ContextCompat.getMainExecutor(ctx).execute {
        try {camera.mark(rect);p.resolve(camera.state())} catch(e:Exception){fail(p,e)}
      }
    }
    AsyncFunction("preview"){phone:Boolean,p:Promise->
      work(control,p) {
        val data=if(phone) ByteArrayOutputStream().use {
          camera.image(true)?.compress(Bitmap.CompressFormat.JPEG,68,it)
          it.toByteArray()
        } else link.fetch("preview").data
        Base64.encodeToString(data,Base64.NO_WRAP)
      }
    }
    AsyncFunction("copyLog"){text:String->
      val clip=ClipData.newPlainText("Lyt med",text)
      if(Build.VERSION.SDK_INT>=24) clip.description.extras=PersistableBundle().apply {putBoolean("android.content.extra.IS_SENSITIVE",true)}
      ctx.getSystemService(ClipboardManager::class.java).setPrimaryClip(clip)
    }
    AsyncFunction("checkUpdates"){online:Boolean,p:Promise->work(sync,p){updates.check(online)}}
    AsyncFunction("installBlik"){version:Int,p:Promise->
      work(sync,p){link.fetch("update",updates.packet(version)).data.decodeToString()}
    }
  }
}
