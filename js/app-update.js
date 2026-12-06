// Lumen phone app: make students update.
//
// The Android app shows the live site, so most changes reach it on their
// own. Some need the app itself to change (camera permissions, screen
// sharing). When the app on the phone is older than MIN_ANDROID_BUILD,
// this covers the whole page with one button, Update now, and nothing
// else can be used until the new app is installed.
//
// To force an update after building a new APK: bump versionCode in
// Lumen-app/android/app/build.gradle and the "build/N" in
// Lumen-app/capacitor.config.json (appendUserAgent), put the APK in
// download/lumen.apk, then raise MIN_ANDROID_BUILD here to that number.
(function () {
  const MIN_ANDROID_BUILD = 7;      // 1.6: live-class sound on the loudspeaker
  // The app keeps lumenlearn.site links inside itself and cannot save a
  // file, so the APK is fetched from GitHub, which opens in the phone's
  // browser and downloads there.
  const APK = 'https://github.com/zozzafarid577-wq/Lumen/raw/main/download/lumen.apk';

  function build() {
    const ua = navigator.userAgent || '';
    if (!/Android/i.test(ua)) return null;
    const m = /LumenApp\/[\d.]+(?:\s+build\/(\d+))?/.exec(ua);
    if (!m) return null;                         // the website, not the app
    if (m[1]) return Number(m[1]);
    // Apps up to 1.4 all say LumenApp/1.0. 1.4 is the first with the
    // screen-share plugin; anything without it is 1.3 or older.
    const C = window.Capacitor;
    if (!C || !C.isPluginAvailable) return null; // can't tell: don't lock anyone out
    return C.isPluginAvailable('ScreenShare') ? 5 : 4;
  }

  function show() {
    if (document.getElementById('lumen-update')) return;
    const st = document.createElement('style');
    st.textContent = `
      #lumen-update { position: fixed; inset: 0; z-index: 2147483647; background: #7B3FE4; color: #fff;
        display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 18px;
        padding: 32px 28px; text-align: center; font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; }
      #lumen-update img { width: 84px; height: 84px; border-radius: 20px; background: #fff; padding: 10px; }
      #lumen-update h1 { font-size: 1.5rem; margin: 0; font-weight: 700; }
      #lumen-update p { margin: 0; font-size: 1rem; line-height: 1.45; max-width: 330px; opacity: .95; }
      #lumen-update a.go { display: block; width: 100%; max-width: 330px; margin-top: 8px; padding: 16px;
        border-radius: 14px; background: #fff; color: #7B3FE4; font-size: 1.15rem; font-weight: 700;
        text-decoration: none; }
      #lumen-update small { font-size: .88rem; opacity: .85; max-width: 330px; line-height: 1.4; }`;
    document.head.appendChild(st);
    const d = document.createElement('div');
    d.id = 'lumen-update';
    d.innerHTML = `<img src="/assets/app/icon-512.png" alt="" onerror="this.remove()">
      <h1>Update Lumen</h1>
      <p>A new version of the Lumen app is ready. Update it to keep using Lumen.</p>
      <a class="go" href="${APK}" target="_blank" rel="noopener">Update now</a>
      <small>When the download finishes, tap the file and press Install. Your account and work stay as they are.</small>`;
    document.body.appendChild(d);
    document.documentElement.style.overflow = 'hidden';
  }

  function check() {
    const b = build();
    if (b !== null && b < MIN_ANDROID_BUILD) show();
  }
  if (document.body) check(); else document.addEventListener('DOMContentLoaded', check);
})();
