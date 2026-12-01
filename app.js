// app.js controls what the page DOES: reacting to clicks, saving trips, showing the list.
// Lines starting with // are comments: notes for humans that the computer ignores.

// ---- 1. Grab the parts of the page we need to work with ----
const addTripButton = document.getElementById("add-trip-button");
const newTripSlot = document.getElementById("new-trip-slot");
const tripList = document.getElementById("trip-list");
const emptyMessage = document.getElementById("empty-message");
const pastSection = document.getElementById("past-trips");
const pastSummary = document.getElementById("past-summary");
const pastList = document.getElementById("past-list");
const peopleList = document.getElementById("people-list");
const noFriendsMessage = document.getElementById("no-friends");
const myHomeInput = document.getElementById("my-home");
const addFriendButton = document.getElementById("add-friend-button");
const newFriendSlot = document.getElementById("new-friend-slot");

const ME = "Me";                 // the name used for your own trips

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
  notifyChange();
}

// Tell the sync code (sync.js) that something changed, so it can upload it.
// If syncing isn't set up, nothing is listening and this does nothing.
function notifyChange() {
  if (typeof window.onWhereaboutsChange === "function") window.onWhereaboutsChange();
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
  notifyChange();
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
  notifyChange();
}

// Remove repeat plans for the same friend, trip and day:
// - "Dec 19" (no time) is dropped if there's also "Dec 19 · AM" or "· PM"
// - two plans with the same time on the same day become one
// "Dec 19 · AM" and "Dec 19 · PM" both stay: you might see someone twice.
// Also drops "orphan" plans whose trip has been deleted.
function tidyPlans(list) {
  const kept = [];
  for (const plan of list) {
    if (!trips.some((t) => t.id === plan.tripId)) continue; // its trip is gone
    const sameDay = (p) => p.who === plan.who && p.tripId === plan.tripId && p.date === plan.date;
    if (!plan.part && list.some((p) => sameDay(p) && p.part)) continue; // a timed plan exists
    if (kept.some((p) => sameDay(p) && (p.part || "") === (plan.part || ""))) continue; // exact repeat
    kept.push(plan);
  }
  return kept;
}

let plans = tidyPlans(loadPlans());
savePlans(plans); // store the tidied list, so leftovers are gone for good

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

// "Dec 19" this year, "Dec 19, 2025" for other years
function dateWithYear(dateString) {
  const [y, m, d] = dateString.split("-").map(Number);
  const options = { month: "short", day: "numeric" };
  if (y !== new Date().getFullYear()) options.year = "numeric";
  return new Date(y, m - 1, d).toLocaleDateString(undefined, options);
}

// "2026-12-20" -> "12/20"
function numDate(dateString) {
  const [, m, d] = dateString.split("-").map(Number);
  return `${m}/${d}`;
}

// "10/3", or "8/12/25" when the date is more than ~6 months from today
// (so a plan on 1/2 next month doesn't need "/27", but last summer does)
function shortDateWithYear(dateString) {
  const daysAway = Math.abs(new Date(dateString) - new Date(todayString())) / 86400000;
  return daysAway <= 183 ? numDate(dateString) : `${numDate(dateString)}/${dateString.slice(2, 4)}`;
}

// One range, as short as possible: "12/20", "12/16–20" (same month), "12/25–1/5"
function shortRange([a, b]) {
  if (a === b) return numDate(a);
  if (a.slice(0, 7) === b.slice(0, 7)) return `${numDate(a)}–${Number(b.slice(8))}`;
  return `${numDate(a)}–${numDate(b)}`;
}

// Someone's ranges: ["whole trip"] or ["12/16–20", "12/28–1/5"] (shown with commas)
function rangeParts(ranges, trip) {
  if (ranges.length === 1 && ranges[0][0] === trip.start && ranges[0][1] === trip.end) {
    return ["whole trip"];
  }
  return ranges.map(shortRange);
}

// ---- 6. Draw the list of trips on the page ----
function renderTrips() {
  const today = todayString();
  tripList.innerHTML = ""; // clear the old lists first
  pastList.innerHTML = "";

  // Adding a trip? Show the form at the top, and hide the "+ Add trip" link
  newTripSlot.innerHTML = "";
  const adding = editingMyTrip === "new";
  if (adding) newTripSlot.appendChild(renderFriendTripForm(ME, null));
  addTripButton.hidden = adding;

  // Only YOUR trips here; friends' trips live on their contact cards
  const visible = trips.filter((t) => t.who === ME);

  // Upcoming: still going or yet to start, soonest first
  const upcoming = visible
    .filter((t) => t.end >= today)
    .sort((a, b) => a.start.localeCompare(b.start));
  // Past: already ended, most recent first
  const past = visible
    .filter((t) => t.end < today)
    .sort((a, b) => b.end.localeCompare(a.end));

  for (const trip of upcoming) tripList.appendChild(renderTrip(trip));
  for (const trip of past) pastList.appendChild(renderTrip(trip));

  emptyMessage.hidden = upcoming.length > 0;
  pastSection.hidden = past.length === 0;
  pastSummary.textContent = `Past (${past.length})`;
}

// One trip card: dates, place • note, then "Who's around"
function renderTrip(trip) {
  const today = todayString();
  const isNow = trip.start <= today && today <= trip.end;

  const item = document.createElement("li");
  item.className = "trip";

  // Editing this trip? Show the form (where, dates, note) instead of the details
  if (editingMyTrip === trip.id) {
    item.appendChild(renderFriendTripForm(ME, trip));
    const around = whoIsAround(trip);
    if (around.length > 0) item.appendChild(renderAround(trip, around));
    return item;
  }

  // The details are a button: click the dates or place to edit the trip.
  // textContent (not innerHTML) safely displays whatever was typed.
  const info = document.createElement("button");
  info.type = "button";
  info.className = "trip-info";
  info.setAttribute("aria-label", `Edit trip to ${trip.city}`);
  info.addEventListener("click", () => {
    editingMyTrip = trip.id;
    render();
  });

  // Line 1: the dates, plus a "Now" badge if it's happening today
  // (spans, not divs: a button can only hold inline pieces)
  const dates = document.createElement("span");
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

  // Line 2 (small): where, and the note if there is one ("Chicago • Conference")
  const place = document.createElement("span");
  place.className = "trip-place";
  place.textContent = trip.note ? `${trip.city} • ${trip.note}` : trip.city;

  info.append(dates, place);

  // On YOUR trips: who else is there, when, and your plans with them
  const around = trip.who === ME ? whoIsAround(trip) : [];

  item.append(info);
  // The table goes underneath, using the card's full width
  if (around.length > 0) item.appendChild(renderAround(trip, around));
  return item;
}

// The "Who's around" table: three columns, NAME | WHEN | PLANS
function renderAround(trip, around) {
  const box = document.createElement("div");
  box.className = "around";

  // Column headings (these replace the old title line)
  const head = document.createElement("div");
  head.className = "around-grid around-head";
  for (const text of ["Who's around", "When", "Plans"]) {
    const cell = document.createElement("span");
    cell.textContent = text;
    head.appendChild(cell);
  }
  box.appendChild(head);

  const list = document.createElement("ul");
  for (const { person, ranges } of around) {
    const key = `${trip.id}|${person}`;
    const isOpen = openPlanRow === key;
    const isAdding = isOpen && editingPlanId === null;
    const theirPlans = plans
      .filter((p) => p.who === person && p.tripId === trip.id)
      .sort((a, b) => a.date.localeCompare(b.date) || (a.part || "").localeCompare(b.part || ""));

    const row = document.createElement("li");
    row.className = "around-grid";

    // Column 1: the name. Clicking it opens the panel to add a plan (or closes it).
    const name = document.createElement("button");
    name.type = "button";
    name.className = "around-name" + (isAdding ? " open" : "");
    name.textContent = person;
    name.setAttribute("aria-expanded", isAdding);
    name.addEventListener("click", () => {
      openPlanRow = isAdding ? null : key; // only one panel open at a time
      editingPlanId = null;
      render();
    });

    // Column 2: when they're around, e.g. "12/16–20, 1/1–5". Each range stays in
    // one piece; if the column is too narrow, it wraps after a comma.
    const when = document.createElement("div");
    when.className = "around-dates";
    rangeParts(ranges, trip).forEach((text, i) => {
      if (i > 0) when.append(", ");
      const part = document.createElement("span");
      part.className = "nowrap";
      part.textContent = text;
      when.appendChild(part);
    });

    // Column 3: plans, one per line. Clicking one opens it for editing.
    const planCol = renderPlanColumn(theirPlans, key, isOpen);

    row.append(name, when, planCol);

    // The add/edit panel spans all three columns, under the row
    if (isOpen) row.appendChild(renderPlanPanel(person, trip, ranges, theirPlans));
    list.appendChild(row);
  }
  box.appendChild(list);
  return box;
}

// Which friend's plan panel is open, e.g. "1700|Sam" (null = none open)
let openPlanRow = null;
// Which plan the open panel is editing (null = adding a new plan)
let editingPlanId = null;

// "Sat, Jan 2 PM", or just "Sat, Jan 2" if no time of day was picked
function planLabel(plan) {
  return prettyDate(plan.date) + (plan.part ? " " + plan.part.toUpperCase() : "");
}

// A plan is "seen" once its day has passed
function planIsPast(plan) {
  return plan.date < todayString();
}

// The plans column: one plan per line, e.g. "12/19 PM", or "✓ 11/27 AM" once past.
// Each plan is a button: click it to edit that plan (click again to close).
function renderPlanColumn(theirPlans, key, isOpen) {
  const col = document.createElement("div");
  col.className = "around-plans";
  for (const plan of theirPlans) {
    const isEditing = isOpen && editingPlanId === plan.id;
    const item = document.createElement("button");
    item.type = "button";
    item.className = "plan-pick" + (planIsPast(plan) ? " seen" : "") + (isEditing ? " editing" : "");
    item.textContent = (planIsPast(plan) ? "✓ " : "") + numDate(plan.date) +
      (plan.part ? " " + plan.part.toUpperCase() : "");
    item.setAttribute("aria-label", `Change plan: ${planLabel(plan)}`);
    item.addEventListener("click", () => {
      openPlanRow = isEditing ? null : key;
      editingPlanId = isEditing ? null : plan.id;
      render();
    });
    col.appendChild(item);
  }
  return col;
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

// The panel. Editing a plan: date, AM/PM, Save, Delete, Cancel.
// Adding a plan: date, AM/PM, Add plan, Cancel.
function renderPlanPanel(person, trip, ranges, theirPlans) {
  const editing = theirPlans.find((p) => p.id === editingPlanId) || null;

  const form = document.createElement("form");
  form.className = "plan-panel plan-form";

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

  const close = () => {
    openPlanRow = null;
    editingPlanId = null;
    render();
  };

  // Cancel: close the panel and change nothing
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "secondary";
  cancel.textContent = "Cancel";
  cancel.addEventListener("click", close);

  // Two rows: [date] [AM/PM] on top, then the buttons together underneath
  const buttons = document.createElement("div");
  buttons.className = "plan-buttons";
  form.append(date, part, buttons);
  buttons.appendChild(save);

  // Delete: only when editing an existing plan
  if (editing) {
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "secondary danger";
    remove.textContent = "Delete";
    remove.addEventListener("click", () => {
      plans = plans.filter((p) => p.id !== editing.id);
      savePlans(plans);
      close();
    });
    buttons.appendChild(remove);
  }
  buttons.appendChild(cancel);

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
    close(); // the plan shows in the quiet line
  });
  return form;
}

// ---- 6b. Friends: compact rows that open into a contact card ----
let openFriend = null;          // whose card is open (null = none)
let editingFriendTrip = null;   // trip being edited on that card: an id, "new", or null
let editingMyTrip = null;       // which of MY trips is being edited: an id, "new", or null
let showAllPlansFor = null;     // whose card shows their full plans history

// If this city was typed before ("new york city" vs "New York City"), reuse that
// spelling - from any trip or anyone's home city
function tidyCity(typed) {
  const city = typed.trim();
  const known = [...trips.map((t) => t.city), ...Object.values(people)];
  return known.find((c) => c && sameCity(c, city)) || city;
}

// Rename a friend everywhere: their card, their trips and your plans with them
function renameFriend(oldName, typed) {
  const newName = typed.trim();
  if (!newName || newName === oldName) return true;
  const clash = newName.toLowerCase() === ME.toLowerCase() ||
    friendNames().some((n) => n !== oldName && n.toLowerCase() === newName.toLowerCase());
  if (clash) {
    alert(`There's already someone called "${newName}".`);
    return false;
  }
  people[newName] = people[oldName] || "";
  delete people[oldName];
  trips = trips.map((t) => (t.who === oldName ? { ...t, who: newName } : t));
  plans = plans.map((p) => (p.who === oldName ? { ...p, who: newName } : p));
  savePeople(people);
  saveTrips(trips);
  savePlans(plans);
  if (openFriend === oldName) openFriend = newName;
  openPlanRow = null; // plan panels are keyed by name, so close any that are open
  return true;
}

function renderPeople() {
  myHomeInput.value = people[ME] || "";

  // Adding a friend? Show the form at the top, and hide the "+ Add friend" link
  newFriendSlot.innerHTML = "";
  if (addingFriend) newFriendSlot.appendChild(renderAddFriendForm());
  addFriendButton.hidden = addingFriend;

  peopleList.innerHTML = "";
  const friends = friendNames();
  noFriendsMessage.hidden = friends.length > 0;

  // Column headings: NAME | LIVES IN | LAST PLANS
  if (friends.length > 0) {
    const head = document.createElement("li");
    head.className = "friend-grid friend-head";
    for (const text of ["Name", "Lives in", "Last plans"]) {
      const cell = document.createElement("span");
      cell.textContent = text;
      head.appendChild(cell);
    }
    peopleList.appendChild(head);
  }

  for (const name of friends) {
    const isOpen = openFriend === name;
    const item = document.createElement("li");
    item.className = "friend" + (isOpen ? " open" : "");

    // The row: "Kate | Chicago | 1/2", in columns. Click to open the card.
    const row = document.createElement("button");
    row.type = "button";
    row.className = "friend-row friend-grid";
    row.setAttribute("aria-expanded", isOpen);
    const nameEl = document.createElement("span");
    nameEl.className = "friend-name";
    nameEl.textContent = name;
    const homeEl = document.createElement("span");
    homeEl.className = "friend-home";
    homeEl.textContent = people[name] || "";
    const seenEl = document.createElement("span");
    seenEl.className = "friend-seen";
    // Last plans: the most recent plan date with them that has already passed
    const latest = plans.filter((p) => p.who === name && planIsPast(p)).map((p) => p.date).sort().pop();
    seenEl.textContent = latest ? shortDateWithYear(latest) : "";
    row.append(nameEl, homeEl, seenEl);
    row.addEventListener("click", () => {
      openFriend = isOpen ? null : name;
      editingFriendTrip = null;
      render();
    });
    item.appendChild(row);

    if (isOpen) item.appendChild(renderFriendCard(name));
    peopleList.appendChild(item);
  }
}

// The contact card: editable name and home, their trips, add a trip, remove
function renderFriendCard(name) {
  const card = document.createElement("div");
  card.className = "friend-card";

  // Name and home, saved as soon as you leave each box
  const fields = document.createElement("div");
  fields.className = "friend-fields";
  const nameLabel = document.createElement("label");
  nameLabel.textContent = "Name";
  const nameInput = document.createElement("input");
  nameInput.type = "text";
  nameInput.value = name;
  nameInput.addEventListener("change", () => {
    if (!renameFriend(name, nameInput.value)) nameInput.value = name;
    render();
  });
  nameLabel.appendChild(nameInput);

  const homeLabel = document.createElement("label");
  homeLabel.textContent = "Lives in";
  const homeInput = document.createElement("input");
  homeInput.type = "text";
  homeInput.placeholder = "e.g. Chicago";
  homeInput.value = people[name] || "";
  homeInput.addEventListener("change", () => {
    people[name] = homeInput.value.trim() ? tidyCity(homeInput.value) : "";
    savePeople(people);
    render(); // matches may have changed
  });
  homeLabel.appendChild(homeInput);
  fields.append(nameLabel, homeLabel);
  card.appendChild(fields);

  // Their trips: upcoming (soonest first), then past (most recent first, greyed)
  const today = todayString();
  const theirTrips = trips.filter((t) => t.who === name);
  const upcoming = theirTrips.filter((t) => t.end >= today).sort((a, b) => a.start.localeCompare(b.start));
  const past = theirTrips.filter((t) => t.end < today).sort((a, b) => b.end.localeCompare(a.end));

  const heading = document.createElement("div");
  heading.className = "list-heading";
  heading.textContent = "Trips";
  card.appendChild(heading);

  const list = document.createElement("ul");
  list.className = "friend-trips";
  for (const trip of [...upcoming, ...past]) {
    const li = document.createElement("li");
    if (editingFriendTrip === trip.id) {
      li.appendChild(renderFriendTripForm(name, trip));
    } else {
      // Click a trip to edit it
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "friend-trip" + (trip.end < today ? " past" : "");
      const when = document.createElement("span");
      when.className = "friend-trip-dates";
      when.textContent = `${prettyDate(trip.start)} – ${prettyDate(trip.end)}`;
      const where = document.createElement("span");
      where.className = "friend-trip-city";
      where.textContent = trip.city;
      btn.append(when, where);
      btn.addEventListener("click", () => {
        editingFriendTrip = trip.id;
        render();
      });
      li.appendChild(btn);
    }
    list.appendChild(li);
  }
  if (theirTrips.length === 0 && editingFriendTrip !== "new") {
    const none = document.createElement("li");
    none.className = "muted friend-none";
    none.textContent = "No trips yet.";
    list.appendChild(none);
  }
  if (editingFriendTrip === "new") {
    const li = document.createElement("li");
    li.appendChild(renderFriendTripForm(name, null));
    list.appendChild(li);
  }
  card.appendChild(list);

  // Plans with them, across all your trips: upcoming first (soonest first),
  // then past ones (most recent first). Long histories show the latest 5.
  const theirPlans = plans.filter((p) => p.who === name);
  if (theirPlans.length > 0) {
    const planHeading = document.createElement("div");
    planHeading.className = "list-heading";
    planHeading.textContent = "Plans";
    card.appendChild(planHeading);

    const coming = theirPlans.filter((p) => !planIsPast(p)).sort((a, b) => a.date.localeCompare(b.date));
    const done = theirPlans.filter(planIsPast).sort((a, b) => b.date.localeCompare(a.date));
    const LIMIT = 5;
    const showAll = showAllPlansFor === name;
    const shownDone = showAll ? done : done.slice(0, LIMIT);

    const planList = document.createElement("ul");
    planList.className = "friend-plans";
    for (const plan of [...coming, ...shownDone]) {
      const li = document.createElement("li");
      li.className = planIsPast(plan) ? "seen" : "";
      const trip = trips.find((t) => t.id === plan.tripId);
      li.textContent = (planIsPast(plan) ? "✓ " : "") + planLabel(plan) + (trip ? ` · ${trip.city}` : "");
      planList.appendChild(li);
    }
    card.appendChild(planList);

    if (done.length > LIMIT) {
      const more = document.createElement("button");
      more.type = "button";
      more.className = "link-button";
      more.textContent = showAll ? "Show fewer" : `Show all (${done.length})`;
      more.addEventListener("click", () => {
        showAllPlansFor = showAll ? null : name;
        render();
      });
      card.appendChild(more);
    }
  }

  // Footer: + Add trip on the left, Remove friend on the right
  const footer = document.createElement("div");
  footer.className = "friend-footer";
  if (editingFriendTrip !== "new") {
    const add = document.createElement("button");
    add.type = "button";
    add.className = "link-button";
    add.textContent = "+ Add trip";
    add.addEventListener("click", () => {
      editingFriendTrip = "new";
      render();
    });
    footer.appendChild(add);
  }
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "link-button danger";
  remove.textContent = "Remove friend";
  remove.addEventListener("click", () => {
    if (!confirm(`Remove ${name} and all of their trips and plans?`)) return;
    delete people[name];
    trips = trips.filter((t) => t.who !== name);
    plans = plans.filter((p) => p.who !== name);
    savePeople(people);
    saveTrips(trips);
    savePlans(plans);
    openFriend = null;
    render();
  });
  footer.appendChild(remove);
  card.appendChild(footer);
  return card;
}

// Add or edit a trip: where, from, to (plus a note on your own trips),
// then Save/Delete/Cancel. Used on friends' cards and on My trips.
function renderFriendTripForm(name, trip) {
  const form = document.createElement("form");
  form.className = "plan-panel plan-form friend-trip-form";

  const city = document.createElement("input");
  city.type = "text";
  city.required = true;
  city.placeholder = "Where?";
  city.value = trip ? trip.city : "";
  city.setAttribute("aria-label", "Where");

  const start = document.createElement("input");
  start.type = "date";
  start.required = true;
  start.value = trip ? trip.start : "";
  start.setAttribute("aria-label", "From");

  const end = document.createElement("input");
  end.type = "date";
  end.required = true;
  end.value = trip ? trip.end : "";
  end.setAttribute("aria-label", "To");
  // When the start date is picked, open the end-date calendar on that month
  start.addEventListener("change", () => {
    end.min = start.value;
    if (!end.value || end.value < start.value) end.value = start.value;
  });

  // A note, on your own trips only ("Conference", "Holidays with family")
  const note = document.createElement("input");
  note.type = "text";
  note.className = "trip-note-input";
  note.placeholder = "Note (optional)";
  note.value = trip ? trip.note || "" : "";
  note.setAttribute("aria-label", "Note");

  const error = document.createElement("p");
  error.className = "error";
  error.hidden = true;

  const buttons = document.createElement("div");
  buttons.className = "plan-buttons";
  const save = document.createElement("button");
  save.type = "submit";
  save.textContent = trip ? "Save" : "Add trip";
  buttons.appendChild(save);

  const close = () => {
    editingFriendTrip = null;
    editingMyTrip = null;
    render();
  };
  if (trip) {
    const del = document.createElement("button");
    del.type = "button";
    del.className = "secondary danger";
    del.textContent = "Delete";
    del.addEventListener("click", () => {
      // Your own trips: ask first, and say how many plans go with it
      if (name === ME) {
        const tripPlans = plans.filter((p) => p.tripId === trip.id).length;
        const extra = tripPlans === 0 ? "" :
          `\n\nThis also removes ${tripPlans} plan${tripPlans === 1 ? "" : "s"} on this trip.`;
        const ok = confirm(`Delete your ${trip.city} trip (${prettyDate(trip.start)} – ${prettyDate(trip.end)})?${extra}`);
        if (!ok) return;
        plans = plans.filter((p) => p.tripId !== trip.id);
        savePlans(plans);
      }
      trips = trips.filter((t) => t.id !== trip.id);
      saveTrips(trips);
      close();
    });
    buttons.appendChild(del);
  }
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "secondary";
  cancel.textContent = "Cancel";
  cancel.addEventListener("click", close);
  buttons.appendChild(cancel);

  form.append(city, start, end);
  if (name === ME) form.appendChild(note);
  form.append(error, buttons);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (end.value < start.value) {
      error.textContent = "The end date can't be before the start date.";
      error.hidden = false;
      return;
    }
    const keptNote = name === ME ? note.value.trim() : (trip ? trip.note || "" : "");
    const updated = { id: trip ? trip.id : Date.now(), who: name, city: tidyCity(city.value),
      start: start.value, end: end.value, note: keptNote };
    trips = trip ? trips.map((t) => (t.id === trip.id ? updated : t)) : [...trips, updated];
    saveTrips(trips);
    close();
  });
  return form;
}

// Your home city: saved as soon as you leave the box
myHomeInput.addEventListener("change", () => {
  people[ME] = myHomeInput.value.trim();
  savePeople(people);
  renderTrips(); // matches may have changed
});

// Redraw everything that depends on the trips and people
function render() {
  renderTrips();
  renderPeople();
}

// "+ Add friend" opens a small form at the top of Friends
let addingFriend = false;

addFriendButton.addEventListener("click", () => {
  addingFriend = true;
  render();
});

function renderAddFriendForm() {
  const form = document.createElement("form");
  form.className = "plan-panel plan-form";

  const name = document.createElement("input");
  name.type = "text";
  name.required = true;
  name.placeholder = "Name";
  name.setAttribute("aria-label", "Name");

  const home = document.createElement("input");
  home.type = "text";
  home.placeholder = "Lives in (e.g. Chicago)";
  home.setAttribute("aria-label", "Lives in");

  const buttons = document.createElement("div");
  buttons.className = "plan-buttons";
  const save = document.createElement("button");
  save.type = "submit";
  save.textContent = "Add friend";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "secondary";
  cancel.textContent = "Cancel";
  cancel.addEventListener("click", () => {
    addingFriend = false;
    render();
  });
  buttons.append(save, cancel);

  form.append(name, home, buttons);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const who = matchName(name.value); // "kate" -> "Kate" if she already exists
    if (!who || who === ME) return;
    const city = home.value.trim() ? tidyCity(home.value) : "";
    // Add them; if they already exist, only update their home if one was typed
    if (city || !(who in people)) people[who] = city;
    savePeople(people);
    addingFriend = false;
    openFriend = who;          // open their card, ready to add their trips
    editingFriendTrip = null;
    render();
  });
  // Put the cursor in the Name box straight away
  setTimeout(() => name.focus(), 0);
  return form;
}

// ---- 7. "+ Add trip" opens the add form at the top of My trips ----
addTripButton.addEventListener("click", () => {
  editingMyTrip = "new";
  render();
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
