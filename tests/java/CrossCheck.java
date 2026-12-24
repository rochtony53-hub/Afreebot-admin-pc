package mg.afreebot;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.security.KeyFactory;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.spec.PKCS8EncodedKeySpec;
import java.security.spec.X509EncodedKeySpec;
import java.util.Base64;

/** Pont de test : le vrai LicenseCodec.java (celui d'AfreeBot) verifie / signe pour les tests Node. */
public class CrossCheck {
    static byte[] unhex(String h) {
        byte[] b = new byte[h.length() / 2];
        for (int i = 0; i < b.length; i++) b[i] = (byte) Integer.parseInt(h.substring(2 * i, 2 * i + 2), 16);
        return b;
    }
    public static void main(String[] a) throws Exception {
        String mode = a[0];
        KeyFactory kf = KeyFactory.getInstance("EC");
        BufferedReader in = new BufferedReader(new InputStreamReader(System.in, "UTF-8"));
        String line;
        if (mode.equals("verify")) {
            PublicKey pub = kf.generatePublic(new X509EncodedKeySpec(Base64.getDecoder().decode(a[1])));
            while ((line = in.readLine()) != null) {
                LicenseCodec.Result r = LicenseCodec.verify(pub, line.trim());
                if (r.code != LicenseCodec.OK) { System.out.println("ERR|" + r.code); continue; }
                LicenseCodec.Token t = r.token;
                System.out.println("OK|" + t.untilEpochDay + "|" + t.untilUnits + "|" + (t.isDeviceBound() ? 1 : 0) + "|" + (t.legacy ? 1 : 0)
                        + "|" + (t.absolute ? 1 : 0) + "|" + LicenseCodec.hex(t.device));
            }
        } else {
            PrivateKey priv = kf.generatePrivate(new PKCS8EncodedKeySpec(Base64.getDecoder().decode(a[1])));
            while ((line = in.readLine()) != null) {
                String[] p = line.trim().split("\\|");           // idHex|untilDay|units|deviceHex
                byte[] id = unhex(p[0]);
                long day = Long.parseLong(p[1]);
                int units = Integer.parseInt(p[2]);
                byte[] dev = unhex(p[3]);
                System.out.println(units >= LicenseCodec.UNITS_PER_DAY ? LicenseCodec.createUntil(priv, id, day, dev)
                        : LicenseCodec.createUntilAt(priv, id, day, units, dev));
            }
        }
    }
}
