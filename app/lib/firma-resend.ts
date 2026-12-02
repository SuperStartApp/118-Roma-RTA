import { createHmac, timingSafeEqual } from "node:crypto";

export function firmaResendValida(raw: string, headers: Headers, secret: string, now = Date.now()) {
  const id = headers.get("svix-id");
  const timestamp = headers.get("svix-timestamp") ?? "";
  const firma = headers.get("svix-signature") ?? "";
  if (!id || !/^\d{10}$/.test(timestamp) || Math.abs(now / 1000 - Number(timestamp)) > 300 ||
      !/^whsec_[A-Za-z0-9+/]+=*$/.test(secret)) return false;
  const chiave = Buffer.from(secret.slice(6), "base64");
  if (chiave.length < 16) return false;
  const attesa = createHmac("sha256", chiave).update(`${id}.${timestamp}.${raw}`).digest();
  return firma.split(" ").some((valore) => {
    if (!/^v1,[A-Za-z0-9+/]{43}=$/.test(valore)) return false;
    return timingSafeEqual(attesa, Buffer.from(valore.slice(3), "base64"));
  });
}
