// The env vars api/_lib/supabase.js reads when it is first imported.
// They are never used to reach a real project: every test replaces the
// module with tests/helpers/supabase-mock.js.
process.env.SUPABASE_URL = 'https://test.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';
// The Telegram bot is a real Cloudflare worker: tests never call it.
process.env.LUMEN_NO_TELEGRAM = '1';
process.env.SUPABASE_ANON_KEY = 'test-anon-key';

// No headless browser in the tests: emails go without their PDF copy.
// tests/api/pdf.test.js turns it back on for the one test that makes one.
process.env.LUMEN_PDF = 'off';
