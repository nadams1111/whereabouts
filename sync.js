// sync.js: keeps your data the same on every device, via an online database (Supabase).
//
// How it works, in short:
// - You sign in once per device. Supabase remembers the sign-in on that device.
// - All your data (trips, friends, plans) is stored online as ONE private record.
// - When you change something, it's uploaded a moment later.
// - When you open the app, or come back to it, the latest online version is downloaded.
// - The browser keeps its own copy too, so the app opens fast and works offline;
//   anything changed offline is uploaded once you're back online.
//
// This file uses the variables and functions from app.js (trips, people, plans,
// render, ...), because both files are loaded into the same page.

(function () {
  const config = window.WHEREABOUTS_CONFIG || {};
  if (!config.supabaseUrl || !config.supabaseKey || !window.supabase) return; // syncing not set up

  const TABLE = "whereabouts_data";
  const SYNCED_AT_KEY = "whereabouts-synced-at"; // when this device last matched the online copy
  const DIRTY_KEY = "whereabouts-unsynced";      // "yes" if there are changes not uploaded yet

  const client = window.supabase.createClient(config.supabaseUrl, config.supabaseKey);

  // ---- Page parts ----
  const statusEl = document.getElementById("sync-status");
  const signinCard = document.getElementById("signin-card");
  const signinForm = document.getElementById("signin-form");
  const signinEmail = document.getElementById("signin-email");
  const signinPassword = document.getElementById("signin-password");
  const signinError = document.getElementById("signin-error");
  const syncSettings = document.getElementById("sync-settings");
  const syncAccount = document.getElementById("sync-account");
  const signoutButton = document.getElementById("signout-button");

  let user = null;          // the signed-in account, or null
  let applying = false;     // true while we're loading online data (so it isn't re-uploaded)
  let pushTimer = null;
  let busy = false;         // true while talking to the database

  // ---- Small helpers for the little "saved on this device" notes ----
  function getLocal(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  }
  function setLocal(key, value) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch { /* ignore */ }
  }
  const isDirty = () => getLocal(DIRTY_KEY) === "yes";
  const setDirty = (yes) => setLocal(DIRTY_KEY, yes ? "yes" : null);

  // The status line under the title: "Synced", "Saving…", "Offline", ...
  function showStatus(text, kind) {
    statusEl.hidden = !text;
    statusEl.textContent = text || "";
    statusEl.className = "sync-status" + (kind ? " " + kind : "");
  }

  // When syncing fails: say so under the title, and show the database's own
  // explanation in Settings -> Sync, so the cause can be found and fixed
  const errorEl = document.getElementById("sync-error");
  function reportProblem(step, err) {
    console.warn(`Whereabouts sync (${step}) failed:`, err);
    if (!navigator.onLine) {
      showStatus("Offline: changes saved on this device", "warn");
      return;
    }
    showStatus("Couldn't sync (details in Settings)", "warn");
    const detail = (err && (err.message || err.error_description || err.msg)) || String(err);
    const code = err && err.code ? ` [${err.code}]` : "";
    errorEl.textContent = `Last problem (${step}): ${detail}${code}`;
    errorEl.hidden = false;
  }
  function clearProblem() {
    errorEl.hidden = true;
    errorEl.textContent = "";
  }

  // Everything the app knows, as one bundle (the same shape as a backup file)
  function bundle() {
    return { app: "whereabouts", version: 1, trips, people, plans };
  }

  // ---- Encryption: your data is scrambled BEFORE it leaves this device ----
  // The key is made from your password (it's never stored as the password itself).
  // Supabase only ever receives scrambled text, so even someone with access to the
  // database can't read your trips or friends' names. Uses the browser's built-in
  // Web Crypto toolkit: PBKDF2 to turn the password into a key, then AES-GCM.
  const KEY_STORE = "whereabouts-key"; // the key, kept on this device after sign-in
  let cryptoKey = null;

  async function makeKey(password, userId) {
    const base = await crypto.subtle.importKey(
      "raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", salt: new TextEncoder().encode("whereabouts:" + userId), iterations: 310000, hash: "SHA-256" },
      base, { name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  }
  async function rememberKey(key) {
    const raw = await crypto.subtle.exportKey("raw", key);
    setLocal(KEY_STORE, btoa(String.fromCharCode(...new Uint8Array(raw))));
  }
  async function loadKey() {
    const stored = getLocal(KEY_STORE);
    if (!stored) return null;
    const raw = Uint8Array.from(atob(stored), (c) => c.charCodeAt(0));
    return crypto.subtle.importKey("raw", raw, "AES-GCM", true, ["encrypt", "decrypt"]);
  }
  const toB64 = (bytes) => btoa(String.fromCharCode(...bytes));
  const fromB64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

  async function encrypt(obj) {
    const iv = crypto.getRandomValues(new Uint8Array(12)); // fresh randomness every time
    const plain = new TextEncoder().encode(JSON.stringify(obj));
    const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, cryptoKey, plain));
    // Built up in chunks, so a big bundle doesn't overwhelm btoa
    let bin = "";
    for (let i = 0; i < sealed.length; i += 0x8000) bin += String.fromCharCode(...sealed.subarray(i, i + 0x8000));
    return { encrypted: true, iv: toB64(iv), data: btoa(bin) };
  }
  async function decrypt(stored) {
    if (!stored || !stored.encrypted) return stored; // (not scrambled: shouldn't happen, but handle it)
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromB64(stored.iv) }, cryptoKey, fromB64(stored.data));
    return JSON.parse(new TextDecoder().decode(plain));
  }
  function hasLocalData() {
    return trips.length > 0 || friendNames().length > 0 || Boolean(people[ME]);
  }
  function sameAsLocal(data) {
    return JSON.stringify({ trips: data.trips || [], people: data.people || {}, plans: data.plans || [] }) ===
      JSON.stringify({ trips, people, plans });
  }

  // Replace what's on this device with a bundle from online
  function applyBundle(data) {
    applying = true;
    trips = (data.trips || []).map((t) => ({ ...t, who: t.who || ME }));
    people = data.people || {};
    plans = tidyPlans(data.plans || []);
    saveTrips(trips);
    savePeople(people);
    savePlans(plans);
    applying = false;
    // Close any half-open panels: they may point at things that changed
    openPlanRow = null;
    editingPlanId = null;
    openFriend = null;
    editingFriendTrip = null;
    editingMyTrip = null;
    render();
  }

  // ---- Download: get the online copy and decide what to do with it ----
  async function pull({ firstTime = false } = {}) {
    if (!user || busy) return;
    busy = true;
    try {
      const { data: row, error } = await client.from(TABLE).select("data, updated_at").maybeSingle();
      if (error) throw error;

      if (!row) {
        // Nothing online yet: upload what this device has (if anything)
        busy = false;
        if (hasLocalData()) await push();
        else showStatus("Synced", "ok"); clearProblem();
        return;
      }

      // Unscramble it. If that fails, the key doesn't match (e.g. the password was
      // reset in Supabase), so the online copy can't be read on this device.
      let online;
      try {
        online = await decrypt(row.data);
      } catch {
        busy = false;
        const replace = hasLocalData() && confirm(
          "The online copy can't be unlocked with this password (was it changed?).\n\n" +
          "OK: replace the online copy with what's on this device.\n" +
          "Cancel: leave it for now."
        );
        if (replace) await push({ force: true });
        else showStatus("Couldn't unlock online data", "warn");
        return;
      }

      const lastSynced = getLocal(SYNCED_AT_KEY);
      if (row.updated_at === lastSynced && !firstTime) {
        // Online copy hasn't changed since we last matched it
        busy = false;
        if (isDirty()) await push();
        else showStatus("Synced", "ok"); clearProblem();
        return;
      }

      // The online copy is different from what we last saw
      let useOnline = true;
      if (sameAsLocal(online)) {
        useOnline = true; // identical anyway
      } else if (firstTime && hasLocalData()) {
        // First sign-in on a device that already has data: ask which to keep
        useOnline = confirm(
          "You have trips saved online and on this device.\n\n" +
          "OK: use the online version (recommended if your other device is up to date).\n" +
          "Cancel: replace the online version with what's on this device."
        );
      } else if (isDirty()) {
        // Changed here AND on another device since the last sync
        useOnline = confirm(
          "Whereabouts was changed on another device while this one had unsaved changes.\n\n" +
          "OK: use the other device's version (your latest change here is discarded).\n" +
          "Cancel: keep this device's version (the other device's change is discarded)."
        );
      }

      if (useOnline) {
        applyBundle(online);
        setLocal(SYNCED_AT_KEY, row.updated_at);
        setDirty(false);
        showStatus("Synced", "ok"); clearProblem();
        busy = false;
      } else {
        busy = false;
        await push({ force: true });
      }
    } catch (err) {
      busy = false;
      reportProblem("download", err);
    }
  }

  // ---- Upload: save this device's data as the online copy ----
  async function push({ force = false } = {}) {
    if (!user || busy) return;
    busy = true;
    showStatus("Saving…");
    try {
      // Safety check: if another device changed the online copy since we last
      // matched it, download first instead of overwriting their change
      if (!force) {
        const { data: current, error } = await client.from(TABLE).select("updated_at").maybeSingle();
        if (error) throw error;
        const lastSynced = getLocal(SYNCED_AT_KEY);
        if (current && current.updated_at !== lastSynced) {
          busy = false;
          await pull();
          return;
        }
      }
      const { data: saved, error } = await client
        .from(TABLE)
        .upsert({ user_id: user.id, data: await encrypt(bundle()), updated_at: new Date().toISOString() })
        .select("updated_at")
        .single();
      if (error) throw error;
      setLocal(SYNCED_AT_KEY, saved.updated_at);
      setDirty(false);
      showStatus("Synced", "ok"); clearProblem();
    } catch (err) {
      reportProblem("upload", err);
    } finally {
      busy = false;
    }
  }

  // app.js calls this after every save: mark as unsynced, upload shortly after
  window.onWhereaboutsChange = function () {
    if (applying) return;          // it's online data being loaded, not a new change
    setDirty(true);
    if (!user) return;             // not signed in: it stays on this device for now
    showStatus("Saving…");
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => push(), 800); // wait a moment, so quick edits go up together
  };

  // ---- Signing in and out ----
  function showSignedIn() {
    signinCard.hidden = true;
    syncSettings.hidden = false;
    syncAccount.textContent = `Signed in as ${user.email}`;
  }
  function showSignedOut() {
    signinCard.hidden = false;
    syncSettings.hidden = true;
    showStatus("Not syncing: sign in", "warn");
  }

  signinForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    signinError.hidden = true;
    const button = signinForm.querySelector("button[type=submit]");
    button.disabled = true;
    button.textContent = "Signing in…";
    const { data, error } = await client.auth.signInWithPassword({
      email: signinEmail.value.trim(),
      password: signinPassword.value,
    });
    button.disabled = false;
    button.textContent = "Sign in";
    if (error || !data.session) {
      signinError.textContent = navigator.onLine
        ? "That email and password didn't work. Check them and try again."
        : "You're offline. Connect to the internet to sign in.";
      signinError.hidden = false;
      return;
    }
    user = data.session.user;
    cryptoKey = await makeKey(signinPassword.value, user.id);
    await rememberKey(cryptoKey);
    signinForm.reset();
    showSignedIn();
    await pull({ firstTime: true });
  });

  signoutButton.addEventListener("click", async () => {
    const ok = confirm(
      "Sign out on this device?\n\n" +
      "Your data stays safe online. This device's copy is removed, so it's private " +
      "here until you sign in again."
    );
    if (!ok) return;
    await client.auth.signOut();
    user = null;
    cryptoKey = null;
    setLocal(KEY_STORE, null);
    setLocal(SYNCED_AT_KEY, null);
    setDirty(false);
    applyBundle({ trips: [], people: {}, plans: [] }); // clear this device's copy
    setDirty(false);
    showSignedOut();
  });

  // ---- Keep up to date: when the app is reopened or the connection returns ----
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") pull();
  });
  window.addEventListener("online", () => pull());
  window.addEventListener("offline", () => showStatus("Offline: changes saved on this device", "warn"));

  // ---- Start up ----
  (async function start() {
    const { data } = await client.auth.getSession();
    cryptoKey = await loadKey().catch(() => null);
    if (data && data.session && cryptoKey) {
      user = data.session.user;
      showSignedIn();
      await pull();
    } else {
      if (data && data.session) await client.auth.signOut(); // signed in but no key: start over
      showSignedOut();
    }
  })();
})();
