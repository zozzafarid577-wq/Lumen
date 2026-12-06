// ─────────────────────────────────────────────────────────────────
// Lumen — front-end configuration
//
// These come from Supabase Dashboard → Project Settings → API.
//
// The anon key is meant to be public — it is served inside every page
// the browser loads, so it is public whatever this repository's
// visibility. What keeps one teacher's students out of another
// teacher's data is row-level security (supabase-setup.sql), not the
// secrecy of this key. If those policies are ever dropped, this key
// reads everything.
//
// The service-role key must NEVER appear in this file. It bypasses
// row-level security entirely, which would expose every tenant at once.
// It belongs only in the deployment's environment variables, where the
// handlers in api/ read it.
// ─────────────────────────────────────────────────────────────────
window.LUMEN_CONFIG = {
  // The address Lumen is handed out under. Links a teacher sends — an
  // invite link, a student's sign-in details — are built from this
  // rather than from whatever URL the teacher happens to be browsing,
  // so working from the deployment's own long hostname does not send
  // students a link twice the length with a project name in it.
  //
  // Origin only, no trailing slash, no path. Remove it and links fall
  // back to the current origin, which is what used to happen always.
  //
  // The server half of this is the PUBLIC_URL environment variable,
  // read by siteUrlFor() in api/_lib/email.js for the links inside
  // emails. The two should name the same site.
  SITE_URL: 'https://lumenlearn.site',

  // The Android app, as a file students download and install themselves,
  // without Google Play. The Install button on an Android phone offers
  // this instead of adding the site to the home screen. Leave it empty
  // and Android gets the home-screen install like an iPhone.
  ANDROID_APK_URL: '/download/lumen.apk',

  // Sign in and sign up with Google. The OAuth client ID (public) from
  // Google Cloud → APIs & Services → Credentials, a "Web application"
  // client with https://lumenlearn.site as an authorised JavaScript
  // origin. The same ID goes in api/_lib/google.js and in Supabase →
  // Authentication → Sign In / Providers → Google. Empty hides the
  // Google buttons. Never shown inside the phone app: Google does not
  // allow its sign-in in an app's built-in browser.
  GOOGLE_CLIENT_ID: '457028266976-24jc14d81loim44doge50f1saempd4r1.apps.googleusercontent.com',
  SUPABASE_URL: 'https://ivguwplraowoelewroxw.supabase.co',
  SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Iml2Z3V3cGxyYW93b2VsZXdyb3h3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTAxMDAzOTAsImV4cCI6MjEwNTY3NjM5MH0.gk2qncKT0qU20gpnFvyzvLPrXQetOecyjHDXEDSM15w',
};
