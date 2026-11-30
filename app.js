// app.js controls what the page DOES: reacting to clicks, saving trips, showing the list.
// Lines starting with // are comments: notes for humans that the computer ignores.

// ---- 1. Grab the parts of the page we need to work with ----
const form = document.getElementById("trip-form");
const cityInput = document.getElementById("city");
const startInput = document.getElementById("start");
const endInput = document.getElementById("end");
const noteInput = document.getElementById("note");
const errorText = document.getElementById("error");
const tripList = document.getElementById("trip-list");
const emptyMessage = document.getElementById("empty-message");

// ---- 2. Saving and loading ----
// "localStorage" is a small storage box inside your browser. Data put here
// stays even after you close the page, but only on THIS device and browser.
// (In a later step we'll move it to a real database so friends can see it.)
const STORAGE_KEY = "whereabouts-trips";

function loadTrips() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || [];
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

let trips = loadTrips();

// ---- 3. Helpers for dates ----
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

// ---- 4. Draw the list of trips on the page ----
function render() {
  tripList.innerHTML = ""; // clear the old list first
  const today = todayString();

  // Sort so the soonest trip is at the top
  const sorted = [...trips].sort((a, b) => a.start.localeCompare(b.start));

  for (const trip of sorted) {
    const isNow = trip.start <= today && today <= trip.end;
    const isPast = trip.end < today;

    const item = document.createElement("li");
    item.className = "trip" + (isPast ? " past" : "");

    // textContent (not innerHTML) safely displays whatever the user typed
    const info = document.createElement("div");
    info.className = "trip-info";

    const city = document.createElement("div");
    city.className = "trip-city";
    city.textContent = trip.city;
    if (isNow) {
      const badge = document.createElement("span");
      badge.className = "badge";
      badge.textContent = "Now";
      city.appendChild(badge);
    }

    const dates = document.createElement("div");
    dates.className = "trip-dates";
    dates.textContent = `${prettyDate(trip.start)} → ${prettyDate(trip.end)}`;

    info.append(city, dates);

    if (trip.note) {
      const note = document.createElement("div");
      note.className = "trip-note";
      note.textContent = trip.note;
      info.appendChild(note);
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
  emptyMessage.hidden = trips.length > 0;
}

// ---- 5. What happens when you press "Add trip" ----
form.addEventListener("submit", (event) => {
  event.preventDefault(); // stop the browser's default behaviour (reloading the page)

  // Check the dates make sense
  if (endInput.value < startInput.value) {
    errorText.textContent = "The 'To' date can't be before the 'From' date.";
    errorText.hidden = false;
    return; // stop here, don't save
  }
  errorText.hidden = true;

  trips.push({
    id: Date.now(), // a unique number so we can find this trip again to delete it
    city: cityInput.value.trim(),
    start: startInput.value,
    end: endInput.value,
    note: noteInput.value.trim(),
  });

  saveTrips(trips);
  render();
  form.reset(); // empty the form, ready for the next trip
});

// ---- 6. Draw the list once when the page first opens ----
render();
