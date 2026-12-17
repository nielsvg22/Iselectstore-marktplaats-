import { NextRequest, NextResponse } from "next/server";
import { createCipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";
const path = "/api/tiktok/callback";
const cookie = "__Host-tt-login";
const headers = { "Cache-Control":"no-store", "Referrer-Policy":"no-referrer",
  "Content-Security-Policy":"default-src 'none'; frame-ancestors 'none'", "Content-Type":"text/plain; charset=utf-8" };
const reply = (s:string, status=400) => new NextResponse(s,{status,headers});
const account = "iselectstore.nl";

export async function GET(req:NextRequest) {
  const { TIKTOK_CLIENT_KEY:client_key, TIKTOK_CLIENT_SECRET:client_secret,
    TIKTOK_CONNECT_KEY:key, NEXT_PUBLIC_APP_URL:base } = process.env;
  if (!client_key || !client_secret || !key || !/^[a-f0-9]{64}$/.test(key) || !base?.startsWith("https://"))
    return reply("TikTok-koppeling nog niet beschikbaar.",503);
  const redirect_uri = new URL(path,base).href;
  const p = req.nextUrl.searchParams;
  const sign = (msg:string) => createHmac("sha256",Buffer.from(key,"hex")).update(msg).digest();
  const valid = (msg:string,s:string) => /^[a-f0-9]{64}$/.test(s) && timingSafeEqual(Buffer.from(s,"hex"),sign(msg));
  const now = Math.floor(Date.now()/1000);
  const expiry = p.get("connect");
  if (expiry) {
    const inbox = p.get("inbox")==="1";
    if (!/^\d{10}$/.test(expiry) || +expiry <= now || +expiry > now+86400 || !valid((inbox?"inbox:":"connect:")+expiry,p.get("sig")||""))
      return reply("Deze link is verlopen of ongeldig. Vraag een nieuwe link aan.",403);
    const state = (inbox?"upload-":"")+randomBytes(32).toString("hex");
    const until = now+600;
    const url = new URL("https://www.tiktok.com/v2/auth/authorize/");
    url.search = new URLSearchParams({client_key,redirect_uri,response_type:"code",scope:inbox?"user.info.basic,video.publish,video.upload":"user.info.basic,video.publish",state}).toString();
    const res = NextResponse.redirect(url,{status:303,headers});
    res.cookies.set(cookie,until+"."+sign("state:"+state+":"+until).toString("hex"),
      {secure:true,httpOnly:true,sameSite:"lax",path:"/",maxAge:600});
    return res;
  }
  const [until,sig] = (req.cookies.get(cookie)?.value||"").split(".");
  const state = p.get("state")||"";
  if (!/^\d{10}$/.test(until) || +until<=now || !/^(upload-)?[a-f0-9]{64}$/.test(state) || !valid("state:"+state+":"+until,sig||""))
    return reply("Ongeldige of verlopen sessie. Open de koppellink opnieuw.",403);
  const code=p.get("code");
  if (!code || p.has("error")) return reply("Geen toestemming ontvangen. Er is niets gekoppeld.");
  try {
    const post = async (endpoint:string, body:string, token?:string) => {
      const r=await fetch("https://open.tiktokapis.com/v2/"+endpoint,{method:"POST",body,redirect:"error",cache:"no-store",
        signal:AbortSignal.timeout(12000),headers:token?{"Content-Type":"application/json",Authorization:"Bearer "+token}:{"Content-Type":"application/x-www-form-urlencoded"}});
      if(!r.ok) throw Error();
      return r.json();
    };
    const t=await post("oauth/token/",new URLSearchParams({client_key,client_secret,code,redirect_uri,grant_type:"authorization_code"}).toString());
    if(!t.access_token || !t.refresh_token || !t.open_id || !t.scope?.split(",").includes("video.publish"))
      return reply("Geen geldige publicatierechten ontvangen. Er is niets gekoppeld.",403);
    const inbox=state.startsWith("upload-");
    if(inbox && !t.scope.split(",").includes("video.upload"))
      return reply("TikTok heeft geen toestemming gegeven voor uploaden naar de inbox. Er is niets verstuurd.",403);
    const c=await post("post/publish/creator_info/query/","{}",t.access_token);
    if(c.error?.code!=="ok" || !c.data?.creator_username) throw Error();
    if(c.data.creator_username.toLowerCase()!==account)
      return reply("Verkeerd account. Wissel naar @iselectstore.nl en open de koppellink opnieuw.",403);
    const options=c.data.privacy_level_options;
    if(!Array.isArray(options)) throw Error();
    const iv=randomBytes(12);
    const aes=createCipheriv("aes-256-gcm",sign("credentials:v1"),iv);
    const encrypted=Buffer.concat([iv,aes.update(JSON.stringify({...t,received_at:now})),aes.final(),aes.getAuthTag()]).toString("base64");
    await query("CREATE TABLE IF NOT EXISTS tiktok_oauth_v1 (account text PRIMARY KEY, encrypted text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())");
    await query("INSERT INTO tiktok_oauth_v1(account,encrypted) VALUES ($1,$2) ON CONFLICT(account) DO UPDATE SET encrypted=EXCLUDED.encrypted,updated_at=now()",[account,encrypted]);
    const result=reply(inbox ? "@iselectstore.nl heeft toestemming gegeven voor inboxuploads. Er is nog geen concept verstuurd of bericht geplaatst." : "@iselectstore.nl is gekoppeld. Er is niets geplaatst.\nOpenbare zichtbaarheid in de accountopties: "+(options.includes("PUBLIC_TO_EVERYONE")?"ja":"nee")+". Dit bevestigt geen app-audit.",200);
    result.cookies.set(cookie,"",{maxAge:0,path:"/",secure:true,httpOnly:true});
    return result;
  } catch { return reply("Koppeling niet bevestigd. Open de link opnieuw of meld deze fout.",502); }
}
