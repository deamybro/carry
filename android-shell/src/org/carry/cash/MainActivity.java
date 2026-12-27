package org.carry.cash;
import android.app.Activity;import android.os.Bundle;import android.os.Build;import android.webkit.*;import android.net.Uri;import android.view.Window;import android.content.pm.PackageManager;import android.Manifest;import java.io.*;import java.util.*;import org.json.*;
import android.security.keystore.KeyGenParameterSpec;import android.security.keystore.KeyProperties;import java.security.*;import java.security.interfaces.ECPublicKey;import java.security.spec.ECGenParameterSpec;import java.math.BigInteger;import java.util.concurrent.*;import android.content.SharedPreferences;import android.provider.Settings;
public class MainActivity extends Activity {
 WebView w;PermissionRequest pending;final String processRun=UUID.randomUUID().toString();
 @Override public void onCreate(Bundle b){super.onCreate(b);w=new WebView(this);setContentView(w);w.getSettings().setJavaScriptEnabled(true);w.getSettings().setDomStorageEnabled(true);w.getSettings().setAllowFileAccess(false);w.getSettings().setAllowContentAccess(false);w.addJavascriptInterface(new Bridge(),"CarryAndroid");
 w.setWebViewClient(new WebViewClient(){
  @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){return !trusted(r.getUrl());}
  @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){
   Uri u=r.getUrl();if(!r.isForMainFrame() && stellarRpc(u))return null;if(!trusted(u))return new WebResourceResponse("text/plain","UTF-8",403,"Blocked",Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));
   String p=u.getPath();if(p==null||p.equals("/"))p="/index.html";if(p.contains(".."))return null;
   try{String mime=p.endsWith(".js")?"application/javascript":p.endsWith(".css")?"text/css":p.endsWith(".svg")?"image/svg+xml":p.endsWith(".webmanifest")?"application/manifest+json":p.endsWith(".wasm")?"application/wasm":"text/html";return new WebResourceResponse(mime,"UTF-8",getAssets().open("public"+p));}catch(IOException e){return new WebResourceResponse("text/plain","UTF-8",404,"Not found",Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));}
  }});
 w.setWebChromeClient(new WebChromeClient(){@Override public void onPermissionRequest(PermissionRequest r){runOnUiThread(new Runnable(){public void run(){if(!trusted(r.getOrigin())){r.deny();return;}if(checkSelfPermission(Manifest.permission.CAMERA)==PackageManager.PERMISSION_GRANTED)r.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});else{pending=r;requestPermissions(new String[]{Manifest.permission.CAMERA},7);}}});}});
 w.loadUrl("https://carry.local/");
 }
 private boolean stellarRpc(Uri u){return "https".equals(u.getScheme())&&u.getPort()==-1&&("soroban-testnet.stellar.org".equals(u.getHost())||"friendbot.stellar.org".equals(u.getHost()));}
 private boolean trusted(Uri u){return "https".equals(u.getScheme())&&"carry.local".equals(u.getHost())&&u.getPort()==-1;}
 @Override public void onRequestPermissionsResult(int r,String[] p,int[] g){super.onRequestPermissionsResult(r,p,g);if(r==7&&pending!=null){if(g.length>0&&g[0]==PackageManager.PERMISSION_GRANTED)pending.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});else pending.deny();pending=null;}}
 static String hex(byte[] b){StringBuilder s=new StringBuilder();for(byte x:b)s.append(String.format("%02x",x&255));return s.toString();}
 static byte[] unhex(String s){if(s==null||s.length()%2!=0||!s.matches("[0-9a-f]+"))throw new IllegalArgumentException("Invalid hex");byte[] b=new byte[s.length()/2];for(int i=0;i<b.length;i++)b[i]=(byte)Integer.parseInt(s.substring(2*i,2*i+2),16);return b;}
 static void scalar(byte[] out,int pos,BigInteger v){byte[] b=v.toByteArray();int off=Math.max(0,b.length-32),n=b.length-off;System.arraycopy(b,off,out,pos+32-n,n);}
 static byte[] rawSignature(byte[] d){if(d.length<8||d[0]!=48||d[1]!=(byte)(d.length-2)||d[2]!=2)throw new IllegalArgumentException("Bad DER");int r=d[3]&255,p=4+r;if(r<1||r>33||p+2>d.length||d[p]!=2)throw new IllegalArgumentException("Bad DER");int s=d[p+1]&255;if(s<1||s>33||p+2+s!=d.length)throw new IllegalArgumentException("Bad DER");byte[] out=new byte[64];scalar(out,0,new BigInteger(1,Arrays.copyOfRange(d,4,p)));scalar(out,32,new BigInteger(1,Arrays.copyOfRange(d,p+2,d.length)));return out;}
 class Bridge {
  JSONObject error(Exception e){JSONObject o=new JSONObject();try{o.put("error",e.toString());}catch(Exception ignored){}return o;}
  // Diagnostic-only DER reader. The server must independently validate the certificate chain.
  class Der {
   int cls,tag,pos,end; byte[] b;
   Der(byte[] b,int at,int limit)throws Exception{this.b=b;int p=at;if(p>=limit)throw new IOException("DER EOF");int t=b[p++]&255;cls=t&192;tag=t&31;if(tag==31){tag=0;int x;do{if(p>=limit||tag>1000000)throw new IOException("DER tag");x=b[p++]&255;tag=tag*128+(x&127);}while((x&128)!=0);}
    if(p>=limit)throw new IOException("DER length");int len=b[p++]&255;if(len>=128){int k=len&127;if(k==0||k>4||p+k>limit)throw new IOException("DER length");len=0;while(k-->0){len=len*256+(b[p++]&255);}}if(len<0||len>limit-p)throw new IOException("DER bounds");pos=p;end=p+len;
   }
   List<Der> children()throws Exception{List<Der> xs=new ArrayList<>();int p=pos;while(p<end){Der x=new Der(b,p,end);xs.add(x);p=x.end;}return xs;}
   byte[] value(){return Arrays.copyOfRange(b,pos,end);}
   int integer()throws Exception{if(cls!=0||(tag!=2&&tag!=10)||end-pos<1||end-pos>4)throw new IOException("DER integer");return new BigInteger(value()).intValueExact();}
   int usageLimit()throws Exception{int found=-1;for(Der x:children())if(x.cls==128&&x.tag==405){if(found!=-1)throw new IOException("Duplicate usage count");List<Der> t=x.children();if(t.size()!=1)throw new IOException("Invalid usage count");found=t.get(0).integer();}return found;}
  }
  JSONObject attestation(java.security.cert.Certificate[] chain,byte[] challenge)throws Exception{
   if(chain==null||chain.length==0)throw new IOException("No attestation chain");
   byte[] ext=((java.security.cert.X509Certificate)chain[0]).getExtensionValue("1.3.6.1.4.1.11129.2.1.17");if(ext==null)throw new IOException("No Android attestation extension");
   Der outer=new Der(ext,0,ext.length);byte[] v=outer.value();Der sequence=new Der(v,0,v.length);List<Der> x=sequence.children();if(x.size()!=8||!Arrays.equals(x.get(4).value(),challenge))throw new IOException("Attestation challenge mismatch");
   return new JSONObject().put("attestationSecurityLevel",x.get(1).integer()).put("keySecurityLevel",x.get(3).integer()).put("softwareUsageCountLimit",x.get(6).usageLimit()).put("hardwareUsageCountLimit",x.get(7).usageLimit());
  }
  JSONObject generate(String alias,byte[] challenge,boolean strong)throws Exception{
   KeyPairGenerator gen=KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC,"AndroidKeyStore");
   KeyGenParameterSpec spec=new KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_SIGN).setAlgorithmParameterSpec(new ECGenParameterSpec("secp256r1")).setDigests(KeyProperties.DIGEST_SHA256).setMaxUsageCount(1).setAttestationChallenge(challenge).setIsStrongBoxBacked(strong).build();
   gen.initialize(spec);ECPublicKey pub=(ECPublicKey)gen.generateKeyPair().getPublic();byte[] key=new byte[65];key[0]=4;scalar(key,1,pub.getW().getAffineX());scalar(key,33,pub.getW().getAffineY());
   KeyStore store=KeyStore.getInstance("AndroidKeyStore");store.load(null);java.security.cert.Certificate[] chain=store.getCertificateChain(alias);JSONArray certs=new JSONArray();if(chain!=null)for(java.security.cert.Certificate cert:chain)certs.put(Base64.getEncoder().encodeToString(cert.getEncoded()));
   JSONObject out=new JSONObject().put("nativeAlias",alias).put("publicKey",hex(key)).put("attestationChallenge",hex(challenge)).put("certificates",certs).put("requestedStrongBox",strong).put("classification","UNVERIFIED_NATIVE");
   try{out.put("localAttestation",attestation(chain,challenge));}catch(Exception e){out.put("attestationParseError",e.toString());}return out;
  }
  JSONObject fresh(String prefix)throws Exception{if(Build.VERSION.SDK_INT<31)throw new IllegalStateException("Android 12 required");byte[] challenge=new byte[32];new SecureRandom().nextBytes(challenge);
   if(getPackageManager().hasSystemFeature(PackageManager.FEATURE_STRONGBOX_KEYSTORE)){try{return generate(prefix+UUID.randomUUID(),challenge,true);}catch(Exception e){JSONObject o=generate(prefix+UUID.randomUUID(),challenge,false);return o.put("strongBoxError",e.toString());}}return generate(prefix+UUID.randomUUID(),challenge,false);}
  @JavascriptInterface public String createNoteKey(){try{return fresh("carry-note-").toString();}catch(Exception e){return error(e).toString();}}
  String rawSign(String alias,String input)throws Exception{byte[] m=unhex(input);if(m.length<9||m.length>1024)throw new IllegalArgumentException("Invalid message");KeyStore store=KeyStore.getInstance("AndroidKeyStore");store.load(null);PrivateKey key=(PrivateKey)store.getKey(alias,null);if(key==null)throw new IllegalStateException("Missing or exhausted key");Signature s=Signature.getInstance("SHA256withECDSA");s.initSign(key);s.update(m);return hex(rawSignature(s.sign()));}
  @JavascriptInterface public synchronized String signNote(String alias,String input){try{
    if(alias==null||!alias.startsWith("carry-note-"))throw new IllegalArgumentException("Invalid alias");
    SharedPreferences j=getSharedPreferences("carry-sign-journal",MODE_PRIVATE);String prior=j.getString(alias,null);if(prior!=null){JSONObject p=new JSONObject(prior);if(!input.equals(p.getString("message")))throw new IllegalStateException("Key locked to different intent");if(p.has("signature"))return new JSONObject().put("signature",p.getString("signature")).put("retransmission",true).toString();throw new IllegalStateException("Interrupted signature; recovery requires adjudication");}
    JSONObject intent=new JSONObject().put("message",input);if(!j.edit().putString(alias,intent.toString()).commit())throw new IOException("Cannot persist signing intent");
    String sig=rawSign(alias,input);intent.put("signature",sig);if(!j.edit().putString(alias,intent.toString()).commit())throw new IOException("Cannot persist signed transfer");return new JSONObject().put("signature",sig).toString();
  }catch(Exception e){return error(e).toString();}}
  JSONObject attempt(String alias,String input){try{return new JSONObject().put("succeeded",true).put("signature",rawSign(alias,input));}catch(Exception e){try{return new JSONObject().put("succeeded",false).put("error",e.toString());}catch(Exception ignored){return new JSONObject();}}}
  @JavascriptInterface public String diagnostic(){try{
   JSONObject r=new JSONObject().put("model",Build.MANUFACTURER+" "+Build.MODEL).put("android",Build.VERSION.RELEASE).put("securityPatch",Build.VERSION.SECURITY_PATCH).put("sdk",Build.VERSION.SDK_INT).put("hardwareFeature",getPackageManager().hasSystemFeature("android.hardware.keystore.single_use_key")).put("limitedUseFeature",getPackageManager().hasSystemFeature("android.hardware.keystore.limited_use_key")).put("classification","UNVERIFIED_DIAGNOSTIC_ONLY").put("realOfflineSpendingEnabled",false);
   JSONObject k=fresh("carry-diagnostic-");String alias=k.getString("nativeAlias"),m=hex(new byte[32]);JSONObject first=attempt(alias,m),second=attempt(alias,m);r.put("keyEvidence",k).put("firstSignatureSucceeded",first.optBoolean("succeeded")).put("secondSigningSucceeded",second.optBoolean("succeeded")).put("secondError",second.optString("error"));
   JSONObject race=fresh("carry-diagnostic-");String ra=race.getString("nativeAlias");ExecutorService pool=Executors.newFixedThreadPool(2);CountDownLatch latch=new CountDownLatch(1);
   try{Future<JSONObject> f1=pool.submit(()->{latch.await();return attempt(ra,m);});Future<JSONObject> f2=pool.submit(()->{latch.await();return attempt(ra,hex(new byte[]{1,2,3,4,5,6,7,8,9,10}));});latch.countDown();JSONObject a=f1.get(15,TimeUnit.SECONDS),b=f2.get(15,TimeUnit.SECONDS);r.put("raceKeyEvidence",race).put("concurrentSuccessfulSignatures",(a.optBoolean("succeeded")?1:0)+(b.optBoolean("succeeded")?1:0));}finally{pool.shutdownNow();}
   SharedPreferences prefs=getSharedPreferences("carry-diagnostic",MODE_PRIVATE);String prior=prefs.getString("restartAlias",null);int boot=Settings.Global.getInt(getContentResolver(),Settings.Global.BOOT_COUNT,-1),oldBoot=prefs.getInt("boot",-1);r.put("bootCount",boot);
   if(prior!=null){String kind=boot>=0&&oldBoot>=0&&boot!=oldBoot?"PHONE_REBOOT":!processRun.equals(prefs.getString("process",""))?"APP_PROCESS_RESTART":"SAME_PROCESS";r.put("previousRunKind",kind).put("previousRunSecondAttempt",attempt(prior,m));}else r.put("previousRunSecondAttempt","NOT_TESTED");
   prefs.edit().putString("restartAlias",alias).putInt("boot",boot).putString("process",processRun).commit();
   JSONObject local=k.optJSONObject("localAttestation"),raceLocal=race.optJSONObject("localAttestation");boolean candidate=local!=null&&raceLocal!=null&&local.optInt("hardwareUsageCountLimit",-1)==1&&raceLocal.optInt("hardwareUsageCountLimit",-1)==1&&local.optInt("keySecurityLevel",0)>0&&raceLocal.optInt("keySecurityLevel",0)>0&&first.optBoolean("succeeded")&&!second.optBoolean("succeeded")&&r.optInt("concurrentSuccessfulSignatures")==1;
   return r.put("result",candidate?"CANDIDATE_ONLY: independent verification and reboot required":"FAIL: hardware usage limit or local tests not established").toString();
  }catch(Exception e){return error(e).toString();}}

 }
}
