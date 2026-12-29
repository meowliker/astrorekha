"use client";

import Script from "next/script";
import { GTM_READY_EVENT } from "@/lib/taboola-browser";

const GTM_ID = "GTM-TDGZTVTD";

/** Container only: GA4, Meta and purchase events remain owned by existing code. */
export function GoogleTagManager() {
  return (
    <>
      <noscript>
        <iframe
          src={`https://www.googletagmanager.com/ns.html?id=${GTM_ID}`}
          height="0"
          width="0"
          style={{ display: "none", visibility: "hidden" }}
          title="Google Tag Manager"
        />
      </noscript>
      <Script id="google-tag-manager" strategy="afterInteractive">
        {`(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;
j.addEventListener('load',function(){w.astrorekhaGtmPage=w.location.pathname;w.dispatchEvent(new Event('${GTM_READY_EVENT}'));},{once:true});j.src=
'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
})(window,document,'script','dataLayer','${GTM_ID}');`}
      </Script>
    </>
  );
}
