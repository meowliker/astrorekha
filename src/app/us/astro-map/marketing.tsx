"use client";
import Script from "next/script";
import { isAstroMapLegalPath } from "@/lib/astro-map/legal";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { astroMapGaId, astroMapPixelId, trackingProduction } from "@/lib/astro-map/tracking-config";

import { configureMapGa, syncMapGaIdentity } from "@/lib/astro-map/tracking-client";

export function AstroMapMarketing() {
  const [live, setLive] = useState(false);
  const pathname = usePathname();
  const privateOrder = pathname?.startsWith("/us/astro-map/payment") || isAstroMapLegalPath(pathname || "");
  useEffect(() => {
    if (privateOrder) { setLive(false); return; }
    setLive(trackingProduction(location.hostname)); configureMapGa();
  }, [privateOrder]);
  if (!live || privateOrder) return null;
  const pixel = astroMapPixelId(), ga = astroMapGaId();
  return <>
    {/^[0-9]+$/.test(pixel) && <Script id="astro-map-pixel" strategy="afterInteractive">{`
      !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
      fbq.disablePushState=true;fbq('set','autoConfig',false,'${pixel}');fbq('init','${pixel}');
    `}</Script>}
    {/^G-[A-Z0-9]+$/.test(ga) && <>
      <Script src={`https://www.googletagmanager.com/gtag/js?id=${ga}`} strategy="afterInteractive" onReady={() => { void syncMapGaIdentity(); }} />
    </>}
  </>;
}
