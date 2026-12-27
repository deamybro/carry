package org.carry.cash;

import android.os.Build;
import android.content.pm.PackageManager;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.Signature;
import java.security.SecureRandom;
import java.security.spec.ECGenParameterSpec;
import java.util.UUID;
import java.security.interfaces.ECPublicKey;
import java.util.Base64;
import java.math.BigInteger;

@CapacitorPlugin(name="CarryNative")
public class CarryNative extends Plugin {

    private static String hex(byte[] b) { StringBuilder s=new StringBuilder();for(byte x:b)s.append(String.format("%02x",x&255));return s.toString(); }
    private static byte[] unhex(String s) { if(s==null||s.length()%2!=0||!s.matches("[0-9a-f]+"))throw new IllegalArgumentException("Invalid hex");byte[] b=new byte[s.length()/2];for(int i=0;i<b.length;i++)b[i]=(byte)Integer.parseInt(s.substring(2*i,2*i+2),16);return b; }
    private static void scalar(byte[] out,int pos,BigInteger v){byte[] b=v.toByteArray();int off=b.length>32?b.length-32:0;int len=b.length-off;System.arraycopy(b,off,out,pos+32-len,len);}
    private static byte[] derToRaw(byte[] d){if(d.length<8||d[0]!=0x30||d[1]!=(byte)(d.length-2)||d[2]!=2)throw new IllegalArgumentException("Invalid DER");int rlen=d[3]&255,p=4+rlen;if(rlen<1||rlen>33||p+2>d.length||d[p]!=2)throw new IllegalArgumentException("Invalid DER");int slen=d[p+1]&255;if(slen<1||slen>33||p+2+slen!=d.length)throw new IllegalArgumentException("Invalid DER");byte[] raw=new byte[64];scalar(raw,0,new BigInteger(1,java.util.Arrays.copyOfRange(d,4,p)));scalar(raw,32,new BigInteger(1,java.util.Arrays.copyOfRange(d,p+2,d.length)));return raw;}
    @PluginMethod
    public void createNoteKey(PluginCall call){
        if(Build.VERSION.SDK_INT<31){call.reject("Android 12 or later required");return;}
        try {
            String alias="carry-note-"+UUID.randomUUID();
            byte[] challenge=new byte[32];new SecureRandom().nextBytes(challenge);
            KeyPairGenerator gen=KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC,"AndroidKeyStore");
            gen.initialize(new KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_SIGN).setAlgorithmParameterSpec(new ECGenParameterSpec("secp256r1")).setDigests(KeyProperties.DIGEST_SHA256).setMaxUsageCount(1).setAttestationChallenge(challenge).build());
            ECPublicKey pub=(ECPublicKey)gen.generateKeyPair().getPublic();byte[] raw=new byte[65];raw[0]=4;scalar(raw,1,pub.getW().getAffineX());scalar(raw,33,pub.getW().getAffineY());
            KeyStore store=KeyStore.getInstance("AndroidKeyStore");store.load(null);java.security.cert.Certificate[] chain=store.getCertificateChain(alias);
            com.getcapacitor.JSArray certs=new com.getcapacitor.JSArray();if(chain!=null)for(java.security.cert.Certificate cert:chain)certs.put(Base64.getEncoder().encodeToString(cert.getEncoded()));
            JSObject r=new JSObject();r.put("nativeAlias",alias);r.put("publicKey",hex(raw));r.put("attestationChallenge",hex(challenge));r.put("certificates",certs);r.put("classification","UNVERIFIED_NATIVE");call.resolve(r);
        }catch(Exception e){call.reject("Key generation failed",e);}
    }
    @PluginMethod
    public synchronized void signNote(PluginCall call){
        try {
            String alias=call.getString("alias");if(alias==null||!alias.startsWith("carry-note-"))throw new IllegalArgumentException("Invalid note key");
            byte[] message=unhex(call.getString("message"));if(message.length<9||message.length>1024)throw new IllegalArgumentException("Invalid message length");
            KeyStore store=KeyStore.getInstance("AndroidKeyStore");store.load(null);java.security.PrivateKey key=(java.security.PrivateKey)store.getKey(alias,null);if(key==null)throw new IllegalStateException("Key exhausted or missing");
            Signature signer=Signature.getInstance("SHA256withECDSA");signer.initSign(key);signer.update(message);byte[] signed=derToRaw(signer.sign());
            JSObject r=new JSObject();r.put("signature",hex(signed));call.resolve(r);
        }catch(Exception e){call.reject("Signing failed or key exhausted",e);}
    }
    @PluginMethod
    public void diagnostic(PluginCall call) {
        JSObject result = new JSObject();
        result.put("sdk", Build.VERSION.SDK_INT);
        result.put("hardwareFeature", getContext().getPackageManager().hasSystemFeature("android.hardware.keystore.single_use_key"));
        result.put("limitedUseFeature", getContext().getPackageManager().hasSystemFeature("android.hardware.keystore.limited_use_key"));
        result.put("classification", "UNVERIFIED_DIAGNOSTIC_ONLY");
        if (Build.VERSION.SDK_INT < 31) { result.put("error","Android 12 required"); call.resolve(result); return; }
        String alias="carry-diagnostic-"+UUID.randomUUID();
        try {
            byte[] challenge=new byte[32]; new SecureRandom().nextBytes(challenge);
            KeyPairGenerator gen=KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC,"AndroidKeyStore");
            gen.initialize(new KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_SIGN)
                .setAlgorithmParameterSpec(new ECGenParameterSpec("secp256r1"))
                .setDigests(KeyProperties.DIGEST_SHA256)
                .setMaxUsageCount(1)
                .setAttestationChallenge(challenge).build());
            KeyPair kp=gen.generateKeyPair();
            KeyStore store=KeyStore.getInstance("AndroidKeyStore");store.load(null);
            java.security.cert.Certificate[] chain=store.getCertificateChain(alias);
            result.put("attestationChainLength",chain==null?0:chain.length);
            Signature s=Signature.getInstance("SHA256withECDSA");
            s.initSign(kp.getPrivate());s.update(challenge);byte[] sig=s.sign();result.put("firstSignatureBytes",sig.length);
            boolean second=false;
            try { Signature s2=Signature.getInstance("SHA256withECDSA");s2.initSign(kp.getPrivate());s2.update(challenge);s2.sign();second=true; } catch(Exception expected){ result.put("secondError",expected.getClass().getSimpleName()); }
            result.put("secondSigningSucceeded",second);
            result.put("warning","Feature flags and local signing do not independently verify attestation or hardware enforcement.");
            store.deleteEntry(alias);
            call.resolve(result);
        } catch(Exception ex){result.put("error",ex.toString());call.resolve(result);}
    }
}
