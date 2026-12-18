# Palm validation

The India and US onboarding routes share one hand check. Step 11 starts warming a classic worker. Steps 12 and 13 reuse it or start it on direct entry. Each attempt has a 5.5 second UI deadline. A pending model download may continue for up to 30 seconds to support Retry. Inference is cancelled on retake. A negative detection asks for a new photo. A technical error allows retrying the same photo. Neither result unlocks Proceed.

The 640 px detection image is transient. Only a validated full-frame JPEG that passes the checkout size limit and reads back from the correct browser storage key enables Proceed. The existing checkout saves that image to the private order input table before gateway handoff. The paid report route performs its own image analysis. The animation and paywall crop use detected landmarks only.

## Runtime files

The official [MediaPipe hand landmarker float16 model, version 1](https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task) is served from public/palm-v1/hand.task. Its SHA-256 is fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1. Next.js copies the matching JS and WASM from the lockfile version of @mediapipe/tasks-vision at build and dev start. Bump the public directory version, client path and cache rule together if changing the runtime contract.

## Verification

Run the browser smoke with Playwright available in the module path, a non-customer hand JPEG and a local production build on port 3329. The script intercepts every app API call and blocks off-site requests. It checks image equality at checkout without initiating a payment.

```sh
QA_HAND_FIXTURE=/path/to/test-hand.jpg node scripts/test-palm-scan-browser.cjs
QA_HAND_FIXTURE=/path/to/test-hand.jpg QA_BROWSER=webkit QA_MODES=upload,invalid node scripts/test-palm-scan-browser.cjs
node --test scripts/test-{palm-report-recovery,paid-report-access,discover-report-generation,us-main-checkout}.cjs
```

The report tests isolate the provider, recovery store and account data. They verify the saved image bytes, US chart selection, access controls and cached reads. Never use customer photos as fixtures.
