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

    // Line 1 (big): the dates, plus a "Now" badge if it's happening today
    const dates = document.createElement("div");
    dates.className = "trip-dates";
    const range = document.createElement("span");
    range.className = "nowrap"; // never split the dates across two lines
    range.textContent = `${prettyDate(trip.start)} → ${prettyDate(trip.end)}`;
    dates.appendChild(range);
    if (isNow) {
      const badge = document.createElement("span");
      badge.className = "badge";
      badge.textContent = "Now";
      dates.appendChild(badge);
    }

    // Line 2 (small): where, with the friend's name in front ("Sam · Chicago")
    const place = document.createElement("div");
    place.className = "trip-place";
    if (trip.who !== ME) {
      const who = document.createElement("span");
      who.className = "trip-who";
      who.textContent = trip.who;
      place.append(who, " · ");
    }
    place.append(trip.city);

    info.append(dates, place);

    // Line 3 (small): the note, if there is one
    if (trip.note) {
      const note = document.createElement("div");
      note.className = "trip-note";
      note.textContent = trip.note;
      info.appendChild(note);
    }

    // The overlap feature, on YOUR trips only: who else is there, and exactly when?
    const around = trip.who === ME ? whoIsAround(trip) : [];
    if (around.length > 0) {
      const box = document.createElement("div");
      box.className = "around";

      const title = document.createElement("div");
      title.className = "around-title";
      title.textContent = "Who's around";
      box.appendChild(title);

      const list = document.createElement("ul");
      for (const { person, ranges } of around) {
        const row = document.createElement("li");
        const name = document.createElement("span");
        name.className = "around-name";
        name.textContent = person;
        const when = document.createElement("span");
        when.className = "around-dates";
        when.textContent = describeRanges(ranges, trip);
        row.append(name, when);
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

// ---- 6b. Draw the People section: your home, then each friend and where they live ----
function renderPeople() {
  myHomeInput.value = people[ME] || "";
  peopleList.innerHTML = "";
  const friends = friendNames();
  noFriendsMessage.hidden = friends.length > 0;

  for (const name of friends) {
    const row = document.createElement("li");
    row.className = "person";

    const label = document.createElement("span");
    label.className = "person-name";
    label.textContent = name;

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
      if (!confirm(`Remove ${name} and all of their trips?`)) return;
      delete people[name];
      trips = trips.filter((t) => t.who !== name);
      savePeople(people);
      saveTrips(trips);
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

// ---- 8. Draw everything once when the page first opens ----
render();
