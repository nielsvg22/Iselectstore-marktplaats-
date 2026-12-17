import {vi,test,expect,afterEach} from "vitest";
import {NextRequest} from "next/server";
import {createHmac} from "node:crypto";
import {GET} from "@/app/api/tiktok/callback/route";
import {query} from "@/lib/db";
vi.mock("@/lib/db",()=>({query:vi.fn()}));
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();vi.clearAllMocks()});
const url="https://example.test/api/tiktok/callback";
async function start(seconds:number,inbox=false){
  const key="11".repeat(32);
  vi.stubEnv("TIKTOK_CLIENT_KEY","test");vi.stubEnv("TIKTOK_CLIENT_SECRET","test");
  vi.stubEnv("TIKTOK_CONNECT_KEY",key);vi.stubEnv("NEXT_PUBLIC_APP_URL","https://example.test");
  const expiry=Math.floor(Date.now()/1000)+seconds;
  const sig=createHmac("sha256",Buffer.from(key,"hex")).update((inbox?"inbox:":"connect:")+expiry).digest("hex");
  return GET(new NextRequest(url+(inbox?"?inbox=1&connect=":"?connect=")+expiry+"&sig="+sig));
}
test("expired link and missing cookie",async()=>{
  expect((await start(-2)).status).toBe(403);
  expect((await GET(new NextRequest(url+"?code=test"))).status).toBe(403);
});
test.each(["iselectstore.nl","wrong"])("bind only the store %s",async name=>{
  const r=await start(600);
  expect(r.status).toBe(303);
  const state=new URL(r.headers.get("location")!).searchParams.get("state");
  const api=vi.fn().mockResolvedValueOnce(Response.json({access_token:"private-test",refresh_token:"private-test",open_id:"id",scope:"video.publish"}))
    .mockResolvedValueOnce(Response.json({error:{code:"ok"},data:{creator_username:name,privacy_level_options:["SELF_ONLY"]}}));
  vi.stubGlobal("fetch",api);
  const result=await GET(new NextRequest(url+"?code=test&state="+state,{headers:{cookie:r.headers.get("set-cookie")!.split(";")[0]}}));
  expect(result.status).toBe(name==="wrong"?403:200);
  expect(query).toHaveBeenCalledTimes(name==="wrong"?0:2);
  expect(JSON.stringify(vi.mocked(query).mock.calls)).not.toContain("private-test");
  expect(await result.text()).not.toContain("private-test");
  expect(api.mock.calls.map(c=>new URL(c[0]).pathname)).toEqual(["/v2/oauth/token/","/v2/post/publish/creator_info/query/"]);
});

test.each([true,false])("inbox scope granted %s", async granted=>{
  const r=await start(600,true);
  const target=new URL(r.headers.get("location")!);
  expect(target.searchParams.get("scope")).toContain("video.upload");
  const api=vi.fn().mockResolvedValueOnce(Response.json({access_token:"test",refresh_token:"test",open_id:"id",scope:granted?"video.publish,video.upload":"video.publish"}))
    .mockResolvedValueOnce(Response.json({error:{code:"ok"},data:{creator_username:"iselectstore.nl",privacy_level_options:[]}}));
  vi.stubGlobal("fetch",api);
  const result=await GET(new NextRequest(url+"?code=test&state="+target.searchParams.get("state"),{headers:{cookie:r.headers.get("set-cookie")!.split(";")[0]}}));
  expect(result.status).toBe(granted?200:403);
  expect(query).toHaveBeenCalledTimes(granted?2:0);
  expect(api).toHaveBeenCalledTimes(granted?2:1);
});
