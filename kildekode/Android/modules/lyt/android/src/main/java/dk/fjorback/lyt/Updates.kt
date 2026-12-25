package dk.fjorback.lyt

import android.content.Context
import android.util.AtomicFile
import android.util.Base64
import com.google.crypto.tink.subtle.Ed25519Verify
import java.io.File
import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject

internal class Updates(private val ctx:Context) {
  private val client=OkHttpClient.Builder().followRedirects(false).callTimeout(10,TimeUnit.SECONDS).build()
  private val endpoint="https://raw.githubusercontent.com/Ghitafjorback/Lyt-med-opdateringer/main/"
  private fun bytes(s:String)=Base64.decode(s,Base64.DEFAULT)
  private val verifier by lazy { Ed25519Verify(bytes("f/siUH9Lz6fmKLE99y0Y3ZP/XYCURXCqE6mqLePH7W4=")) }
  private val alphabet=Regex("[a-zæøåéü]")
  private fun verify(data:ByteArray,kind:String):JSONObject {
    require(data.size<=400000)
    val envelope=JSONObject(data.decodeToString())
    val payload=bytes(envelope.getString("payload"))
    verifier.verify(bytes(envelope.getString("signature")),payload)
    val r=JSONObject(payload.decodeToString())
    val field=if(kind=="words") "words" else "files"
    require(r.keys().asSequence().toSet()==setOf("kind","version","format",field))
    require(r.get("kind")==kind && r.get("format")==1 && (r.get("version") as Int)>0)
    val items=r.getJSONObject(field)
    if(kind=="words") {
      require(items.length()<=5000)
      for(word in items.keys()) {
        val sound=items.get(word) as String
        require(word.matches(Regex("[a-zæøåéü]{1,48}")) && sound.matches(Regex("[a-zæøåéü -]{1,72}")) && alphabet.containsMatchIn(sound))
      }
    } else {
      require(items.keys().asSequence().toSet()==setOf("server.py","camera.py","laesetest.py","kalibrering.py"))
      for(file in items.keys()) require(items.get(file) is String)
    }
    return r
  }
  private fun file(kind:String)=AtomicFile(File(ctx.noBackupFilesDir,"lyt-$kind.json"))
  private val seed by lazy { runCatching {verify(ctx.assets.open("words.json").use {it.readBytes()},"words")}.getOrNull() }
  private fun local(kind:String):JSONObject? {
    val cached=runCatching {verify(file(kind).readFully(),kind)}.getOrNull()
    if(kind=="words" && (seed?.getInt("version")?:0)>(cached?.getInt("version")?:0)) return seed
    return cached
  }
  private fun refresh(kind:String):Boolean = runCatching {
    val req=Request.Builder().url("$endpoint$kind.json").build()
    val data=client.newCall(req).execute().use {
      require(it.code==200 && it.request.url==req.url)
      it.peekBody(400001L).bytes()
    }
    if(verify(data,kind).getInt("version")>(local(kind)?.getInt("version")?:0)) {
      val dest=file(kind)
      val out=dest.startWrite()
      try {out.write(data);dest.finishWrite(out)} catch(e:Exception) {dest.failWrite(out);throw e}
    }
    true
  }.getOrDefault(false)
  @Synchronized fun check(online:Boolean):String {
    val w=online && refresh("words")
    val b=online && refresh("blik")
    val words=local("words")
    return JSONObject().put("version",local("blik")?.getInt("version")?:0)
      .put("dictionary",words?.getInt("version")?:0).put("words",words?.getJSONObject("words")?:JSONObject())
      .put("online",w && b).put("wordsOK",w).put("blikOK",b).toString()
  }
  @Synchronized fun packet(version:Int):String {
    val data=file("blik").readFully()
    require(verify(data,"blik").getInt("version")==version)
    return data.decodeToString()
  }
}
