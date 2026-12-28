/**
 * iSelectPay TEST — CORS-helper voor de twee endpoints die rechtstreeks
 * vanuit de Shopify checkout-extensie worden aangeroepen (een ander domein
 * dan onze backend, dus de browser blokkeert dit standaard zonder
 * expliciete CORS-headers). Alleen deze twee routes hebben dit nodig — de
 * rest van iSelectPay wordt server-side of vanaf onze eigen /iselectpay/*
 * pagina's aangeroepen (same-origin, geen CORS nodig).
 */
import { NextResponse } from "next/server";

export function withCors(res: NextResponse): NextResponse {
  res.headers.set("Access-Control-Allow-Origin", "*");
  res.headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.headers.set("Access-Control-Allow-Headers", "Content-Type");
  return res;
}

export function corsPreflight(): NextResponse {
  return withCors(new NextResponse(null, { status: 204 }));
}
