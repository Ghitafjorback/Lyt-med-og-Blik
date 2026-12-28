package dk.fjorback.lyt

import android.content.Context
import android.net.*
import android.net.wifi.WifiNetworkSpecifier
import android.os.Build
import java.net.Proxy
import java.security.MessageDigest
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import java.util.concurrent.TimeUnit
import javax.net.ssl.*
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody

internal class Blik(ctx:Context) {
  private val cm=ctx.getSystemService(ConnectivityManager::class.java)
  @Volatile private var network:Network?=null
  @Volatile private var callback:ConnectivityManager.NetworkCallback?=null
  private var pending:((String)->Unit)?=null
  data class Result(val data:ByteArray,val rows:Int,val boxMs:Int?)
  private data class Link(val net:Network,val token:String,val host:String,val client:OkHttpClient)
  private var link:Link?=null
  private var token=""
  private var host=""
  private var pin=""
  private fun onWifi(net:Network):Boolean =
    cm.getNetworkCapabilities(net)?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)==true &&
      cm.getLinkProperties(net)?.linkAddresses?.any {it.address.hostAddress?.startsWith("10.42.8.")==true}==true
  @Suppress("DEPRECATION")
  private fun current()=network?.takeIf(::onWifi) ?: cm.allNetworks.firstOrNull(::onWifi)
  fun local()=runCatching {current()!=null}.getOrDefault(false)
  @Synchronized private fun reset() {
    link?.client?.connectionPool?.evictAll()
    link=null
  }
  @Synchronized fun clear() {
    reset()
    token="";pin="";host=""
    release()
  }
  @Synchronized fun release() {
    callback?.let {runCatching {cm.unregisterNetworkCallback(it)}}
    callback=null
    network=null
    pending?.invoke("join")
    pending=null
  }
  @Synchronized fun join(ssid:String,password:String,done:(String)->Unit) {
    if(Build.VERSION.SDK_INT<29) {done("join");return}
    require(ssid.matches(Regex("LytMed-[A-F0-9]{4}")) && password.matches(Regex("[a-f0-9]{24}")))
    release()
    val spec=WifiNetworkSpecifier.Builder().setSsid(ssid).setWpa2Passphrase(password).build()
    val request=NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
      .removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).setNetworkSpecifier(spec).build()
    val cb=object:ConnectivityManager.NetworkCallback(){
      override fun onAvailable(net:Network) {synchronized(this@Blik) {
        if(callback===this){network=net;pending?.invoke("ok");pending=null}
      }}
      override fun onLost(net:Network) {synchronized(this@Blik) {
        if(network==net){network=null;reset()}
      }}
      override fun onUnavailable() {synchronized(this@Blik) {if(callback===this) release()}}
    }
    callback=cb; pending=done
    try {cm.requestNetwork(request,cb,15000)} catch(_:Exception){release()}
  }
  @Synchronized fun configure(secret:String, fingerprint:String,bonjour:Boolean) {
    require(secret.matches(Regex("[a-f0-9]{64}")) && fingerprint.matches(Regex("[a-f0-9]{64}")))
    if(pin.isNotEmpty() && pin!=fingerprint) release()
    reset()
    host=if(bonjour)"tekstboks.local" else "10.42.8.1"
    token=secret;pin=fingerprint
  }
  // The QR fingerprint identifies this self-signed device. Never apply this trust
  // manager to a shared client, the Internet connection or a redirected URL.
  @Synchronized private fun connect():Link {
    check(pin.isNotEmpty()){"setup"}
    val net=current() ?: error("noAddress")
    link?.let {if(it.net==net) return it}
    val expected=pin.chunked(2).map {it.toInt(16).toByte()}.toByteArray()
    val target=host
    fun matches(c:X509Certificate)=MessageDigest.isEqual(expected,MessageDigest.getInstance("SHA-256").digest(c.encoded))
    val trust=object:X509TrustManager {
      override fun getAcceptedIssuers()=emptyArray<X509Certificate>()
      override fun checkClientTrusted(chain:Array<X509Certificate>,authType:String){throw CertificateException()}
      override fun checkServerTrusted(chain:Array<X509Certificate>,authType:String){
        if(chain.isEmpty() || !matches(chain[0])) throw CertificateException("pin")
      }
    }
    val tls=SSLContext.getInstance("TLS").apply {init(null,arrayOf(trust),null)}
    val client=OkHttpClient.Builder().proxy(Proxy.NO_PROXY).socketFactory(net.socketFactory)
      .sslSocketFactory(tls.socketFactory,trust).dns(object:Dns {
        override fun lookup(hostname:String)=net.getAllByName(hostname).toList()
      })
      .hostnameVerifier {name,session -> name==target && matches(session.peerCertificates[0] as X509Certificate)}
      .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false).build()
    return Link(net,token,target,client).also {link=it}
  }
  fun fetch(route:String,body:String?=null):Result {
    val l=connect()
    val req=Request.Builder().url("https://"+l.host+":8790/"+route).header("Authorization","Bearer "+l.token)
    if(body!=null) req.post(body.toRequestBody("application/json".toMediaType()))
    val call=l.client.newCall(req.build())
    val ms=when(route){"frame","strip"->2150L;"update"->20000L;else->5000L}
    call.timeout().timeout(ms,TimeUnit.MILLISECONDS)
    return call.execute().use {
      check(it.code==200 || it.code==204){"http:"+it.code}
      val data=it.peekBody(1000001).bytes()
      check(data.size<=1000000){"response"}
      Result(data,it.header("X-Rows")?.toIntOrNull()?:0,it.header("X-Blik-Ms")?.toIntOrNull())
    }
  }
  fun box(route:String,body:String):String {
    require(route in setOf("status","wake","sleep","find","full","wide","manual","focus","rotate","shutdown"))
    return try {fetch(route,if(route=="status") null else body).data.decodeToString()}
    catch(e:Exception) {when(e) {
      is SSLException->"!pin"
      is java.io.InterruptedIOException->"!timeout"
      is SecurityException->"!denied"
      is java.net.UnknownHostException->"!lookup"
      is IllegalStateException->if(e.message?.matches(Regex("http:[0-9]+|setup|noAddress|response"))==true)"!"+e.message else "!unreachable"
      else->"!unreachable"
    }}
  }
}
