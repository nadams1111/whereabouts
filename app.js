// app.js controls what the page DOES: reacting to clicks, saving trips, showing the list.
// Lines starting with // are comments: notes for humans that the computer ignores.

// ---- 1. Grab the parts of the page we need to work with ----
const form = document.getElementById("trip-form");
const whoSelect = document.getElementById("who");
const newPersonInput = document.getElementById("new-person");
const cityInput = document.getElementById("city");
const startInput = document.getElementById("start");
const endInput = document.getElementById("end");
const noteInput = document.getElementById("note");
const errorText = document.getElementById("error");
const filtersBox = document.getElementById("filters");
const tripList = document.getElementById("trip-list");
const emptyMessage = document.getElementById("empty-message");
const peopleList = document.getElementById("people-list");
const noFriendsMessage = document.getElementById("no-friends");
const myHomeInput = document.getElementById("my-home");
const personForm = document.getElementById("person-form");
const personNameInput = document.getElementById("person-name");
const personHomeInput = document.getElementById("person-home");

const ME = "Me";                 // the name used for your own trips
const NEW_PERSON = "__new__";    // special value for the "+ Add a friend…" option
const EVERYONE = "__everyone__"; // special value for the "Everyone" filter

// ---- 2. Saving and loading ----
// "localStorage" is a small storage box inside your browser. Data put here
// stays even after you close the page, but only on THIS device and browser.
// (In a later step we'll move it to a real database so friends can see it.)
const STORAGE_KEY = "whereabouts-trips";

function loadTrips() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)) || [];
    // Trips saved before the "Who?" feature existed have no name: they're yours.
    return saved.map((trip) => ({ ...trip, who: trip.who || ME }));
  } catch {
    return []; // if storage is unavailable, just start with no trips
  }
}

function saveTrips(trips) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(trips));
  } catch {
    // storage unavailable (e.g. private browsing) - trips last until page closes
  }
}

// People and their home cities, saved separately from trips.
// Looks like: { "Me": "Boston", "Sam": "Chicago", "Priya": "" }
const PEOPLE_KEY = "whereabouts-people";

function loadPeople() {
  try {
    return JSON.parse(localStorage.getItem(PEOPLE_KEY)) || {};
  } catch {
    return {};
  }
}

function savePeople(people) {
  try {
    localStorage.setItem(PEOPLE_KEY, JSON.stringify(people));
  } catch {
    // storage unavailable - see saveTrips
  }
}

let trips = loadTrips();
let people = loadPeople();

// Plans to see friends. A plan in the future is "Plans"; once its date has
// passed, it counts as a time you saw them. Looks like:
// [{ id: 1712, who: "Sam", date: "2026-12-19", tripId: 1700 }]
const PLANS_KEY = "whereabouts-plans";

function loadPlans() {
  try {
    return JSON.parse(localStorage.getItem(PLANS_KEY)) || [];
  } catch {
    return [];
  }
}

function savePlans(plans) {
  try {
    localStorage.setItem(PLANS_KEY, JSON.stringify(plans));
  } catch {
    // storage unavailable - see saveTrips
  }
}

// Remove repeat plans for the same friend, trip and day:
// - "Dec 19" (no time) is dropped if there's also "Dec 19 · AM" or "· PM"
// - two plans with the same time on the same day become one
// "Dec 19 · AM" and "Dec 19 · PM" both stay: you might see someone twice.
function tidyPlans(list) {
  const kept = [];
  for (const plan of list) {
    const sameDay = (p) => p.who === plan.who && p.tripId === plan.tripId && p.date === plan.date;
    if (!plan.part && list.some((p) => sameDay(p) && p.part)) continue; // a timed plan exists
    if (kept.some((p) => sameDay(p) && (p.part || "") === (plan.part || ""))) continue; // exact repeat
    kept.push(plan);
  }
  return kept;
}

let plans = tidyPlans(loadPlans());
let currentFilter = EVERYONE; // which person's trips the list is showing

// ---- 3. Helpers ----
// Today's date written as "2026-11-30", the same format the date boxes use,
// so we can compare dates as simple text.
function todayString() {
  const d = new Date();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${month}-${day}`;
}

// Turn "2026-12-03" into something friendlier like "Thu, Dec 3"
function prettyDate(dateString) {
  const [y, m, d] = dateString.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    weekday: "short", month: "short", day: "numeric",
  });
}

// All friends (from the People list or from trips), A to Z, not including "Me"
function friendNames() {
  const names = new Set([...Object.keys(people), ...trips.map((t) => t.who)]);
  names.delete(ME);
  return [...names].sort((a, b) => a.localeCompare(b));
}

// Turn a typed name into the one we already know: "sam" -> "Sam", "me" -> "Me"
function matchName(typed) {
  const name = typed.trim();
  if (name.toLowerCase() === ME.toLowerCase()) return ME;
  return friendNames().find((n) => n.toLowerCase() === name.toLowerCase()) || name;
}

// Make city names comparable: "  new york city " and "New York City" match
function sameCity(a, b) {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

// Two date ranges overlap if each one starts before the other ends
function datesOverlap(a, b) {
  return a.start <= b.end && b.start <= a.end;
}

// Move a date forward or back: addDays("2026-12-31", 1) gives "2027-01-01"
function addDays(dateString, days) {
  const [y, m, d] = dateString.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

// A "range" below is a pair of dates: [first day, last day]

// Take a range and cut a piece out of it. Can leave 0, 1 or 2 pieces.
// e.g. Dec 16–Jan 5 minus Dec 19–27 leaves Dec 16–18 and Dec 28–Jan 5
function cutOut([start, end], [cutStart, cutEnd]) {
  const pieces = [];
  if (cutStart > start) pieces.push([start, cutStart < end ? addDays(cutStart, -1) : end]);
  if (cutEnd < end) pieces.push([cutEnd > start ? addDays(cutEnd, 1) : start, end]);
  return pieces.filter(([a, b]) => a <= b);
}

// Sort ranges and join any that touch or overlap: Dec 1–3 + Dec 4–6 = Dec 1–6
function mergeRanges(ranges) {
  const sorted = [...ranges].sort((a, b) => a[0].localeCompare(b[0]));
  const merged = [];
  for (const [start, end] of sorted) {
    const last = merged[merged.length - 1];
    if (last && start <= addDays(last[1], 1)) {
      if (end > last[1]) last[1] = end;
    } else {
      merged.push([start, end]);
    }
  }
  return merged;
}

// Exactly WHEN is this person in the trip's city, during the trip?
// Returns a list of date ranges (empty if they're never there).
function daysTogether(person, trip) {
  let ranges = [];
  const theirTrips = trips.filter((t) => t.who === person && datesOverlap(t, trip));

  // If they live there: the whole trip, minus any days they're travelling elsewhere
  const home = people[person];
  if (home && sameCity(home, trip.city)) {
    ranges = [[trip.start, trip.end]];
    for (const away of theirTrips.filter((t) => !sameCity(t.city, trip.city))) {
      ranges = ranges.flatMap((r) => cutOut(r, [away.start, away.end]));
    }
  }

  // Plus any days they're visiting the same city
  for (const visit of theirTrips.filter((t) => sameCity(t.city, trip.city))) {
    ranges.push([
      visit.start > trip.start ? visit.start : trip.start, // the later start
      visit.end < trip.end ? visit.end : trip.end,         // the earlier end
    ]);
  }
  return mergeRanges(ranges);
}

// Everyone else who's around during this trip, and exactly when
function whoIsAround(trip) {
  const everyone = [ME, ...friendNames()].filter((p) => p !== trip.who);
  return everyone
    .map((person) => ({ person, ranges: daysTogether(person, trip) }))
    .filter((entry) => entry.ranges.length > 0)
    .sort((a, b) => a.ranges[0][0].localeCompare(b.ranges[0][0]) || a.person.localeCompare(b.person));
}

// "Dec 16", without the weekday, for compact date ranges
function shortDate(dateString) {
  const [y, m, d] = dateString.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

// "Dec 19" this year, "Dec 19, 2025" for other years
function dateWithYear(dateString) {
  const [y, m, d] = dateString.split("-").map(Number);
  const options = { month: "short", day: "numeric" };
  if (y !== new Date().getFullYear()) options.year = "numeric";
  return new Date(y, m - 1, d).toLocaleDateString(undefined, options);
}

// A friend's next plan (today or later) and the last time you saw them (before today)
function planSummary(person) {
  const today = todayString();
  const dates = plans.filter((p) => p.who === person).map((p) => p.date).sort();
  return {
    next: dates.find((d) => d >= today),
    last: dates.filter((d) => d < today).pop(),
  };
}

// Describe someone's ranges in words: "whole trip" or "Dec 16 – Dec 18, Dec 28 – Jan 5"
function describeRanges(ranges, trip) {
  if (ranges.length === 1 && ranges[0][0] === trip.start && ranges[0][1] === trip.end) {
    return "whole trip";
  }
  return ranges
    .map(([a, b]) => (a === b ? shortDate(a) : `${shortDate(a)} – ${shortDate(b)}`))
    .join(", ");
}

// ---- 4. Fill in the "Who?" dropdown ----
function renderWhoOptions() {
  const previousChoice = whoSelect.value;
  whoSelect.innerHTML = "";

  const options = [ME, ...friendNames()];
  for (const name of options) {
    whoSelect.add(new Option(name, name));
  }
  whoSelect.add(new Option("+ Add a friend…", NEW_PERSON));

  // Keep whatever was selected before, if it still exists
  if ([...options, NEW_PERSON].includes(previousChoice)) {
    whoSelect.value = previousChoice;
  }
}

// Show the "Friend's name" box only when "+ Add a friend…" is picked
whoSelect.addEventListener("change", () => {
  const addingFriend = whoSelect.value === NEW_PERSON;
  newPersonInput.hidden = !addingFriend;
  newPersonInput.required = addingFriend;
  if (addingFriend) newPersonInput.focus();
});

// ---- 5. Draw the filter buttons (Everyone / Me / each friend) ----
function renderFilters() {
  filtersBox.innerHTML = "";
  const friends = friendNames();

  // Only worth showing filters once there's at least one friend
  filtersBox.hidden = friends.length === 0;

  // If the selected person no longer has any trips, go back to Everyone
  if (currentFilter !== EVERYONE && currentFilter !== ME && !friends.includes(currentFilter)) {
    currentFilter = EVERYONE;
  }

  const choices = [[EVERYONE, "Everyone"], [ME, ME], ...friends.map((n) => [n, n])];
  for (const [value, label] of choices) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "filter" + (value === currentFilter ? " active" : "");
    button.textContent = label;
    button.addEventListener("click", () => {
      currentFilter = value;
      render();
    });
    filtersBox.appendChild(button);
  }
}

// ---- 6. Draw the list of trips on the page ----
function renderTrips() {
  tripList.innerHTML = ""; // clear the old list first
  const today = todayString();

  // Only the trips for the chosen filter, soonest first
  const visible = trips
    .filter((t) => currentFilter === EVERYONE || t.who === currentFilter)
    .sort((a, b) => a.start.localeCompare(b.start));

  for (const trip of visible) {
    const isNow = trip.start <= today && today <= trip.end;
    const isPast = trip.end < today;

    const item = document.createElement("li");
    item.className = "trip" + (isPast ? " past" : "");

    // textContent (not innerHTML) safely displays whatever was typed
    const info = document.createElement("div");
    info.className = "trip-info";

    // Line 1: whose trip it is
    const who = document.createElement("div");
    who.className = "trip-who";
    who.textContent = trip.who;

    // Line 2 (big): the dates, plus a "Now" badge if it's happening today
    const dates = document.createElement("div");
    dates.className = "trip-dates";
    const range = document.createElement("span");
    range.className = "nowrap"; // never split the dates across two lines
    range.textContent = `${prettyDate(trip.start)} – ${prettyDate(trip.end)}`;
    dates.appendChild(range);
    if (isNow) {
      const badge = document.createElement("span");
      badge.className = "badge";
      badge.textContent = "Now";
      dates.appendChild(badge);
    }

    // Line 3 (small): where, and the note if there is one ("Chicago • Conference")
    const place = document.createElement("div");
    place.className = "trip-place";
    place.textContent = trip.note ? `${trip.city} • ${trip.note}` : trip.city;

    info.append(who, dates, place);

    // The overlap feature, on YOUR trips only: who else is there, and exactly when?
    const around = trip.who === ME ? whoIsAround(trip) : [];
    if (around.length > 0) {
      const box = document.createElement("div");
      box.className = "around";

      const title = document.createElement("div");
      title.className = "around-title";
      const hint = document.createElement("span");
      hint.className = "around-hint";
      hint.textContent = "tap a name to plan";
      title.append("Who's around", hint);
      box.appendChild(title);

      const list = document.createElement("ul");
      for (const { person, ranges } of around) {
        const key = `${trip.id}|${person}`;
        const isOpen = openPlanRow === key;
        const theirPlans = plans
          .filter((p) => p.who === person && p.tripId === trip.id)
          .sort((a, b) => a.date.localeCompare(b.date) || (a.part || "").localeCompare(b.part || ""));

        const row = document.createElement("li");

        // The whole name line is a button: click it to open or close the plan panel
        const header = document.createElement("button");
        header.type = "button";
        header.className = "around-row" + (isOpen ? " open" : "");
        header.setAttribute("aria-expanded", isOpen);
        const name = document.createElement("span");
        name.className = "around-name";
        name.textContent = person;
        const when = document.createElement("span");
        when.className = "around-dates";
        when.textContent = describeRanges(ranges, trip);
        header.append(name, when);
        header.addEventListener("click", () => {
          openPlanRow = isOpen ? null : key; // only one panel open at a time
          // If they already have plans, start by editing the next upcoming one
          // (or their most recent one); otherwise start a new plan
          const upcoming = theirPlans.find((p) => !planIsPast(p));
          const chosen = upcoming || theirPlans[theirPlans.length - 1];
          editingPlanId = chosen ? chosen.id : null;
          render();
        });
        row.appendChild(header);

        // Closed: a quiet line of plans. Open: the panel to add/remove plans.
        if (isOpen) {
          row.appendChild(renderPlanPanel(person, trip, ranges, theirPlans));
        } else if (theirPlans.length > 0) {
          row.appendChild(renderPlanLine(theirPlans));
        }
        list.appendChild(row);
      }
      box.appendChild(list);
      info.appendChild(box);
    }

    const deleteButton = document.createElement("button");
    deleteButton.className = "delete";
    deleteButton.textContent = "Delete";
    deleteButton.addEventListener("click", () => {
      trips = trips.filter((t) => t.id !== trip.id);
      saveTrips(trips);
      render();
    });

    item.append(info, deleteButton);
    tripList.appendChild(item);
  }

  // Show the "No trips yet" message only when the list is empty
  emptyMessage.hidden = visible.length > 0;
}

// Which friend's plan panel is open, e.g. "1700|Sam" (null = none open)
let openPlanRow = null;
// Which plan the open panel is editing (null = adding a new plan)
let editingPlanId = null;

// "Sat, Jan 2 · PM", or just "Sat, Jan 2" if no time of day was picked
function planLabel(plan) {
  return prettyDate(plan.date) + (plan.part ? " · " + plan.part.toUpperCase() : "");
}

// A plan is "seen" once its day has passed
function planIsPast(plan) {
  return plan.date < todayString();
}

// Closed view: one quiet line, e.g. "Plans Sat, Jan 2 · PM" (or "✓ Saw ..." once past)
function renderPlanLine(theirPlans) {
  const line = document.createElement("div");
  line.className = "plan-line";
  theirPlans.forEach((plan, i) => {
    if (i > 0) line.append("  ·  ");
    const item = document.createElement("span");
    item.className = planIsPast(plan) ? "seen" : "";
    item.textContent = (planIsPast(plan) ? "✓ Saw " : "Plans ") + planLabel(plan);
    line.appendChild(item);
  });
  return line;
}

// The best day to suggest for a new plan: the first day they're around that
// isn't already over. If the whole trip is in the past (logging a visit
// afterwards), just the first day they were around.
function firstUsefulDay(ranges) {
  const today = todayString();
  for (const [start, end] of ranges) {
    if (end >= today) return start > today ? start : today;
  }
  return ranges[0][0];
}

// Open view: their plans (click one to edit, × to remove), then a form to
// save the plan being edited or add a new one, with a Cancel button
function renderPlanPanel(person, trip, ranges, theirPlans) {
  const panel = document.createElement("div");
  panel.className = "plan-panel";
  const editing = theirPlans.find((p) => p.id === editingPlanId) || null;

  for (const plan of theirPlans) {
    const item = document.createElement("div");
    item.className = "plan-item" + (planIsPast(plan) ? " seen" : "") +
      (plan === editing ? " editing" : "");

    // Clicking a plan's text switches the form to editing that plan
    const label = document.createElement("button");
    label.type = "button";
    label.className = "plan-pick";
    label.textContent = (planIsPast(plan) ? "✓ Saw " : "Plans ") + planLabel(plan);
    label.setAttribute("aria-label", `Edit plan with ${person} on ${planLabel(plan)}`);
    label.addEventListener("click", () => {
      editingPlanId = plan.id;
      render();
    });

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "plan-remove";
    remove.textContent = "×";
    remove.setAttribute("aria-label", `Remove plan with ${person} on ${planLabel(plan)}`);
    remove.addEventListener("click", () => {
      plans = plans.filter((p) => p.id !== plan.id);
      if (editingPlanId === plan.id) editingPlanId = null;
      savePlans(plans);
      render();
    });
    item.append(label, remove);
    panel.appendChild(item);
  }

  // When editing, offer a way to switch to adding a separate plan instead
  if (editing) {
    const addNew = document.createElement("button");
    addNew.type = "button";
    addNew.className = "plan-new";
    addNew.textContent = "+ New plan";
    addNew.addEventListener("click", () => {
      editingPlanId = null;
      render();
    });
    panel.appendChild(addNew);
  }

  // The form: a date (only days they're around) + morning/afternoon
  const form = document.createElement("form");
  form.className = "plan-form";

  const date = document.createElement("input");
  date.type = "date";
  date.required = true;
  date.min = ranges[0][0];                 // first day they're around
  date.max = ranges[ranges.length - 1][1]; // last day they're around
  // Start on the plan being edited, or else the first useful day of the trip
  date.value = editing ? editing.date : firstUsefulDay(ranges);
  date.setAttribute("aria-label", `Date to see ${person}`);

  const part = document.createElement("select");
  part.setAttribute("aria-label", "Morning or afternoon");
  for (const [value, text] of [["", "Any time"], ["am", "AM"], ["pm", "PM"]]) {
    part.add(new Option(text, value));
  }
  part.value = editing ? editing.part || "" : "";

  const save = document.createElement("button");
  save.type = "submit";
  save.textContent = editing ? "Save" : "Add plan";

  // Cancel: close the panel and change nothing
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "secondary";
  cancel.textContent = "Cancel";
  cancel.addEventListener("click", () => {
    openPlanRow = null;
    editingPlanId = null;
    render();
  });

  form.append(date, part, save, cancel);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    // Take out the plan being edited (if any), and any plan this one replaces:
    // same day with no time, or the same time
    const isReplaced = (p) =>
      (editing && p.id === editing.id) ||
      (p.who === person && p.tripId === trip.id && p.date === date.value &&
        (!p.part || p.part === part.value));
    plans = plans.filter((p) => !isReplaced(p));
    plans.push({ id: Date.now(), who: person, date: date.value, part: part.value, tripId: trip.id });
    savePlans(plans);
    openPlanRow = null; // close the panel; the plan shows in the quiet line
    editingPlanId = null;
    render();
  });
  panel.appendChild(form);
  return panel;
}

// ---- 6b. Draw the People section: your home, then each friend and where they live ----
function renderPeople() {
  myHomeInput.value = people[ME] || "";
  peopleList.innerHTML = "";
  const friends = friendNames();
  noFriendsMessage.hidden = friends.length > 0;

  for (const name of friends) {
    const row = document.createElement("li");
    row.className = "person";

    // Name, with "Next: Dec 19 · Last seen: Oct 3" underneath if there are any plans
    const label = document.createElement("div");
    label.className = "person-name";
    label.textContent = name;
    const { next, last } = planSummary(name);
    const facts = [];
    if (next) facts.push("Next: " + dateWithYear(next));
    if (last) facts.push("Last seen: " + dateWithYear(last));
    for (const fact of facts) {   // one small line each
      const meta = document.createElement("div");
      meta.className = "person-meta";
      meta.textContent = fact;
      label.appendChild(meta);
    }

    // A box to type where they live. Saved as soon as you leave the box.
    const home = document.createElement("input");
    home.className = "person-home";
    home.type = "text";
    home.placeholder = "Lives in…";
    home.value = people[name] || "";
    home.setAttribute("aria-label", `Where ${name} lives`);
    home.addEventListener("change", () => {
      people[name] = home.value.trim();
      savePeople(people);
      renderTrips(); // matches may have changed
    });

    const remove = document.createElement("button");
    remove.className = "delete";
    remove.textContent = "Remove";
    remove.addEventListener("click", () => {
      if (!confirm(`Remove ${name} and all of their trips and plans?`)) return;
      delete people[name];
      trips = trips.filter((t) => t.who !== name);
      plans = plans.filter((p) => p.who !== name);
      savePeople(people);
      saveTrips(trips);
      savePlans(plans);
      render();
    });

    row.append(label, home, remove);
    peopleList.appendChild(row);
  }
}

// Your home city: saved as soon as you leave the box
myHomeInput.addEventListener("change", () => {
  people[ME] = myHomeInput.value.trim();
  savePeople(people);
  renderTrips(); // matches may have changed
});

// Redraw everything that depends on the trips and people
function render() {
  renderWhoOptions();
  renderFilters();
  renderTrips();
  renderPeople();
}

// What happens when you press "Add friend"
personForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const name = matchName(personNameInput.value);
  if (!name) return;
  const home = personHomeInput.value.trim();
  // Add them; if they already exist, only update their home if one was typed
  if (home || !(name in people)) people[name] = home;
  savePeople(people);
  personForm.reset();
  render();
});

// ---- 7. What happens when you press "Add trip" ----
form.addEventListener("submit", (event) => {
  event.preventDefault(); // stop the browser's default behaviour (reloading the page)

  // Work out whose trip this is
  let who = whoSelect.value;
  if (who === NEW_PERSON) {
    // Reuse an existing name if it only differs in capitals ("sam" vs "Sam")
    who = matchName(newPersonInput.value) || ME;
  }
  // Make sure everyone with a trip also appears in the People list
  if (!(who in people)) {
    people[who] = "";
    savePeople(people);
  }

  // Check the dates make sense
  if (endInput.value < startInput.value) {
    errorText.textContent = "The 'To' date can't be before the 'From' date.";
    errorText.hidden = false;
    return; // stop here, don't save
  }
  errorText.hidden = true;

  // If this city was typed before ("new york city" vs "New York City"), reuse that
  // spelling - from another trip or from someone's home city
  let city = cityInput.value.trim();
  const knownCities = [...trips.map((t) => t.city), ...Object.values(people)];
  const knownCity = knownCities.find((c) => c && sameCity(c, city));
  if (knownCity) city = knownCity;

  trips.push({
    id: Date.now(), // a unique number so we can find this trip again to delete it
    who,
    city,
    start: startInput.value,
    end: endInput.value,
    note: noteInput.value.trim(),
  });

  saveTrips(trips);
  form.reset(); // empty the form, ready for the next trip
  newPersonInput.hidden = true;
  newPersonInput.required = false;
  render();
  whoSelect.value = who; // keep the same person selected, handy for adding several trips
});

// ---- 8. Backup: download everything as a file, or restore from one ----
const exportButton = document.getElementById("export-button");
const importButton = document.getElementById("import-button");
const importFile = document.getElementById("import-file");
const backupStatus = document.getElementById("backup-status");
const LAST_BACKUP_KEY = "whereabouts-last-backup";

function showBackupStatus(message) {
  backupStatus.textContent = message;
}

function showLastBackup() {
  let last = null;
  try { last = localStorage.getItem(LAST_BACKUP_KEY); } catch { /* ignore */ }
  showBackupStatus(last ? `Last backup: ${dateWithYear(last)}` : "No backup downloaded yet.");
}

exportButton.addEventListener("click", () => {
  // Bundle everything into one object, then turn it into text (JSON)
  const backup = {
    app: "whereabouts",
    version: 1,
    exportedAt: new Date().toISOString(),
    trips,
    people,
    plans,
  };
  const text = JSON.stringify(backup, null, 2); // the 2 adds indents so it's readable

  // Make a temporary download link for that text, click it, then tidy up
  const file = new Blob([text], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = `whereabouts-backup-${todayString()}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);

  try { localStorage.setItem(LAST_BACKUP_KEY, todayString()); } catch { /* ignore */ }
  showBackupStatus(`Backup downloaded: ${link.download} (check your Downloads folder).`);
});

// The visible button opens the hidden file picker
importButton.addEventListener("click", () => importFile.click());

importFile.addEventListener("change", async () => {
  const chosen = importFile.files[0];
  importFile.value = ""; // so choosing the same file again still works
  if (!chosen) return;

  let backup;
  try {
    backup = JSON.parse(await chosen.text());
  } catch {
    showBackupStatus("That file couldn't be read. Is it a Whereabouts backup?");
    return;
  }

  // Check it really is one of our backups before touching anything
  const looksRight = backup && backup.app === "whereabouts" &&
    Array.isArray(backup.trips) && typeof backup.people === "object" &&
    backup.people !== null && Array.isArray(backup.plans || []);
  if (!looksRight) {
    showBackupStatus("That file isn't a Whereabouts backup, so nothing was changed.");
    return;
  }

  const when = backup.exportedAt ? dateWithYear(backup.exportedAt.slice(0, 10)) : "an unknown date";
  const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`; // "1 trip", "3 trips"
  const friendCount = Object.keys(backup.people).filter((n) => n !== ME).length;
  const ok = confirm(
    `Restore the backup from ${when}?\n\n` +
    `It has ${count(backup.trips.length, "trip")} and ${count(friendCount, "friend")}. ` +
    `This REPLACES everything currently in the app.`
  );
  if (!ok) return;

  trips = backup.trips.map((t) => ({ ...t, who: t.who || ME }));
  people = backup.people;
  plans = tidyPlans(backup.plans || []);
  saveTrips(trips);
  savePeople(people);
  savePlans(plans);
  render();
  showBackupStatus(`Restored the backup from ${when}.`);
});

showLastBackup();

// ---- 9. Draw everything once when the page first opens ----
render();
