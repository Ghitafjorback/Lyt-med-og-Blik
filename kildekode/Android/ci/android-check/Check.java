package dk.fjorback.lytmed.check;
import android.app.*;
import android.content.*;
import android.graphics.*;
import android.os.*;
import java.util.*;
import java.util.concurrent.*;
import java.lang.reflect.Proxy;
import org.json.JSONObject;

// Installs separately, only on the dedicated test emulator. No app test hooks.
public final class Check extends Instrumentation {
  public void onCreate(Bundle b) {super.onCreate(b);start();}
  private Class<?> type(String s) throws Exception {return getTargetContext().getClassLoader().loadClass(s);}
  private void check(boolean ok,String message) {if(!ok) throw new AssertionError(message);}
  String labels(android.view.View node) {
    if(node==null) return "";
    String s=(node instanceof android.widget.TextView?((android.widget.TextView)node).getText()+" ":"")+
      (node.getContentDescription()==null?"":node.getContentDescription()+" ");
    if(node instanceof android.view.ViewGroup) {
      android.view.ViewGroup group=(android.view.ViewGroup)node;
      for(int i=0;i<group.getChildCount();i++) s+=labels(group.getChildAt(i));
    }
    return s;
  }
  String screen(Activity a){
    String[] text={""};
    runOnMainSync(()->text[0]=labels(a.getWindow().getDecorView()));
    return text[0];
  }
  android.view.View find(android.view.View node,String target){
    if(node.getContentDescription()!=null && node.getContentDescription().toString().startsWith(target) && node.isShown()) return node;
    if(node instanceof android.view.ViewGroup) {
      android.view.ViewGroup group=(android.view.ViewGroup)node;
      for(int i=0;i<group.getChildCount();i++){
        android.view.View child=find(group.getChildAt(i),target);
        if(child!=null) return child;
      }
    }
    return null;
  }
  void tap(Activity a,String target) {
    boolean[] found={false};
    runOnMainSync(()->{
      android.view.View v=find(a.getWindow().getDecorView(),target);
      if(v==null) return;
      android.graphics.Rect rect=new android.graphics.Rect();
      if(!v.getGlobalVisibleRect(rect))return;
      found[0]=true;
      long t=SystemClock.uptimeMillis();
      for(int action:new int[]{0,1}) {
        android.view.MotionEvent e=android.view.MotionEvent.obtain(t,t+action*50,action,rect.centerX(),rect.centerY(),0);
        a.dispatchTouchEvent(e);
        e.recycle();
      }
    });
    check(found[0],target+" missing in "+screen(a));
    SystemClock.sleep(350);
  }
  void expect(Activity a,String value,int seconds){
    for(int i=0;i<seconds*5;i++){
      if(screen(a).contains(value))return;
      SystemClock.sleep(200);
    }
    throw new AssertionError("Expected "+value+", saw "+screen(a));
  }
  public void onStart(){
    Bundle r=new Bundle();
    try {
      Context ctx=getTargetContext();
      Intent launch=ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
      Activity activity=startActivitySync(launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
      for(int i=0;i<80 && !activity.hasWindowFocus();i++) SystemClock.sleep(150);
      check(activity.hasWindowFocus(),"No foreground activity");
      SystemClock.sleep(2000);
      Class<?> updates=type("dk.fjorback.lyt.Updates");
      Object u=updates.getConstructor(Context.class).newInstance(ctx);
      String data=(String)updates.getMethod("check",boolean.class).invoke(u,false);
      int version=new JSONObject(data).getInt("dictionary");
      r.putInt("dictionary",version);
      check(version>0,"Invalid signed dictionary");
      Class<?> reader=type("dk.fjorback.lyt.Reader");
      Object ocr=reader.getConstructor().newInstance();
      Bitmap image=Bitmap.createBitmap(1280,720,Bitmap.Config.ARGB_8888);
      Canvas c=new Canvas(image);
      Paint p=new Paint(Paint.ANTI_ALIAS_FLAG);
      p.setColor(Color.WHITE);
      p.setTextAlign(Paint.Align.CENTER);
      p.setTypeface(Typeface.DEFAULT_BOLD);
      p.setTextSize(46);
      c.drawColor(Color.BLACK);
      String line="Jeg læser højt på dansk.";
      c.drawText(line,640,618,p);
      Map result=(Map)reader.getMethod("analyze",Bitmap.class,int.class,boolean.class).invoke(ocr,image,0,true);
      reader.getMethod("close").invoke(ocr);
      r.putString("reading",result.toString());
      check(result.toString().contains(line),"OCR mismatch");
      Class<?> speech=type("dk.fjorback.lyt.Speech");
      Class<?> f1=type("kotlin.jvm.functions.Function1");
      Class<?> f0=type("kotlin.jvm.functions.Function0");
      Object unit=type("kotlin.Unit").getField("INSTANCE").get(null);
      Object handler=Proxy.newProxyInstance(f1.getClassLoader(),new Class[]{f1},(proxy,m,a)->unit);
      Object voice=speech.getConstructor(Context.class,f1).newInstance(ctx,handler);
      speech.getMethod("warm").invoke(voice);
      check(new java.io.File(ctx.getNoBackupFilesDir(),"vits-da-1/espeak-ng-data/da_dict").length()==3012686L,"Dictionary not upgraded");
      long t=SystemClock.elapsedRealtime();
      Map clip=(Map)speech.getMethod("synthesize",String.class,double.class,String.class).invoke(voice,line,1.3,"piper");
      r.putLong("speechMs",SystemClock.elapsedRealtime()-t);
      r.putString("clip",clip.toString());
      check((Integer)clip.get("frames")>5000,"Empty voice");
      speech.getMethod("arm").invoke(voice);
      CountDownLatch latch=new CountDownLatch(1);
      Object success=Proxy.newProxyInstance(f0.getClassLoader(),new Class[]{f0},(proxy,m,a)->{latch.countDown();return unit;});
      Object fail=Proxy.newProxyInstance(f0.getClassLoader(),new Class[]{f0},(proxy,m,a)->unit);
      speech.getMethod("play",int.class,f0,f0).invoke(voice,clip.get("clip"),success,fail);
      check(latch.await(5,TimeUnit.SECONDS),"No playback");
      SystemClock.sleep(300);
      speech.getMethod("close").invoke(voice);
      r.putString("playback","started");
      runOnMainSync(()->r.putString("home",labels(activity.getWindow().getDecorView())));
      check(r.getString("home").contains("Lyt") && r.getString("home").contains("Indstillinger"),"No home screen");
      Class<?> camera=type("dk.fjorback.lyt.PhoneCamera");
      Class<?> provider=type("androidx.camera.lifecycle.ProcessCameraProvider");
      Object cam=camera.getConstructor(Context.class).newInstance(ctx);
      Object proc=((Future<?>)provider.getMethod("getInstance",Context.class).invoke(null,ctx)).get(20,TimeUnit.SECONDS);
      java.lang.reflect.Method start=camera.getMethod("start",provider,type("androidx.lifecycle.LifecycleOwner"));
      runOnMainSync(()->{try {start.invoke(cam,proc,activity);} catch(Exception e){r.putString("cameraError",e.toString());}});
      Bitmap frame=null;
      for(int i=0;i<40 && frame==null;i++) {
        SystemClock.sleep(250);
        frame=(Bitmap)camera.getMethod("image",boolean.class).invoke(cam,true);
      }
      check(frame!=null,"Missing preview");
      List<Double> bounds=Arrays.asList(0.25,0.25,0.5,0.5);
      camera.getMethod("mark",List.class).invoke(cam,bounds);
      Bitmap crop=(Bitmap)camera.getMethod("image",boolean.class).invoke(cam,false);
      check(crop!=null && Math.abs(2*crop.getWidth()-frame.getWidth())<=4 &&
        Math.abs(2*crop.getHeight()-frame.getHeight())<=4,"Unexpected TV crop");
      try {
        camera.getMethod("mark",List.class).invoke(cam,Arrays.asList(0.7,0.7,0.5,0.5));
        throw new AssertionError("Invalid selection accepted");
      } catch(java.lang.reflect.InvocationTargetException e){check(e.getCause() instanceof IllegalArgumentException,"Wrong rejection");}
      runOnMainSync(()->{try {
        camera.getMethod("stop").invoke(cam);
        start.invoke(cam,proc,activity);
      }catch(Exception e){r.putString("cameraError",e.toString());}});
      Map restored=(Map)camera.getMethod("state").invoke(cam);
      check(Boolean.TRUE.equals(restored.get("manualTV")) && Boolean.FALSE.equals(restored.get("searching"))
        && bounds.equals(restored.get("rect")),"Lost manual TV");
      camera.getMethod("find").invoke(cam);
      Map auto=(Map)camera.getMethod("state").invoke(cam);
      check(Boolean.FALSE.equals(auto.get("manualTV")) && Boolean.TRUE.equals(auto.get("searching")),"Auto search");
      check(!ctx.getSharedPreferences("lyt.camera",Context.MODE_PRIVATE).contains("manualTV.v1"),"Selection still persisted");
      r.putString("manualTV","crop, validation, restore, auto OK");
      runOnMainSync(()->{try {camera.getMethod("close").invoke(cam);}catch(Exception e){r.putString("cameraError",e.toString());}});
      check(frame!=null,"Camera did not provide an image");
      r.putString("camera",frame.getWidth()+"x"+frame.getHeight());
      tap(activity,"Indstillinger");
      expect(activity,"Oplæsning",3);
      tap(activity,"Oplæsning");
      expect(activity,"Prøv stemmen",3);
      tap(activity,"Prøv stemmen");
      expect(activity,"Stop prøve",2);
      expect(activity,"Prøv stemmen",15);
      check(!screen(activity).contains("kunne ikke"),screen(activity));
      r.putString("demo","ok");
      tap(activity,"Lyt");
      expect(activity,"Start",4);
      tap(activity,"Start");
      for(int i=0;i<80;i++){
        String current=screen(activity);
        if(current.contains("Pause"))break;
        if(current.contains("Brug hele billedet")){tap(activity,"Brug hele billedet");break;}
        SystemClock.sleep(200);
      }
      expect(activity,"Pause",10);
      SystemClock.sleep(2000);
      expect(activity,"Pause",2);
      tap(activity,"Pause");
      expect(activity,"Start",4);
      r.putString("startPause","ok");
      finish(Activity.RESULT_OK,r);
    } catch(Throwable e) {r.putString("failure",android.util.Log.getStackTraceString(e));finish(Activity.RESULT_CANCELED,r);}
  }
}
