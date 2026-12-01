// config.js: where the app's online database lives (Supabase).
//
// Both values come from your Supabase project: Project Settings -> API Keys.
// They are PUBLIC by design (they are meant to sit inside a web page). Your
// data stays private because of the database's security rules, which only let
// a signed-in account read or change its own record.
//
// NEVER put the "secret" / "service_role" key or the database password here.
//
// Leave both empty to use the app without syncing (data stays on this device).
window.WHEREABOUTS_CONFIG = {
  supabaseUrl: "https://hddqljtabklppoekentj.supabase.co",
  supabaseKey: "sb_publishable_hN-5OcVNjXlPgHuzQA6pwQ_T-Whie6S",
};
