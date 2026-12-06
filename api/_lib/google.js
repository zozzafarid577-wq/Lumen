import { HttpError } from './auth.js';
import { cleanEmail } from './util.js';

// "Sign up with Google" on the registration page.
//
// The page gets an ID token from Google (Google Identity Services) and
// sends it with the rest of the form. Here it is checked with Google
// itself, and the email on the account is the one Google vouches for,
// never one typed into the request. Afterwards the page signs in with the
// same token through Supabase (signInWithIdToken), which attaches the
// Google login to the account made here.
//
// The OAuth client's ID — public, it is in every page that shows the
// button. It must match GOOGLE_CLIENT_ID in js/config.js and be listed
// under Supabase → Authentication → Sign In / Providers → Google.
// Empty means Google sign-up is off.
export const GOOGLE_CLIENT_ID = '457028266976-24jc14d81loim44doge50f1saempd4r1.apps.googleusercontent.com';

export async function verifyGoogleToken(credential) {
  const fail = () => new HttpError(400, 'Google sign-in did not go through. Press the Google button again.');
  if (!GOOGLE_CLIENT_ID) throw new HttpError(400, 'Google sign-up is not switched on yet. Register with your email instead.');
  if (typeof credential !== 'string' || credential.length > 4096) throw fail();
  let t;
  try {
    const r = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(credential));
    t = await r.json();
    if (!r.ok) throw fail();
  } catch (_) { throw fail(); }
  const issuerOk = t.iss === 'accounts.google.com' || t.iss === 'https://accounts.google.com';
  if (!issuerOk || t.aud !== GOOGLE_CLIENT_ID || String(t.email_verified) !== 'true'
      || !(Number(t.exp) * 1000 > Date.now()) || !t.email) throw fail();
  return { email: cleanEmail(t.email), name: String(t.name || '').trim() };
}
