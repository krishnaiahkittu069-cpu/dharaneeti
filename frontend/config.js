// config.js - shared by all 3 pages (loaded before the page's own .js file)

// ---- Backend URL ----
// Local testing (opened with Live Server on :5500)  -> backend on 127.0.0.1:8000
// Deployed (frontend served by the backend itself)  -> same address, so API = ""
const API = (location.hostname === "127.0.0.1" || location.hostname === "localhost") && location.port !== "8000"
    ? "http://127.0.0.1:8000"
    : "";

// ---- "My airline" ----
// Chosen from the dropdown in the header; remembered in the browser.
const FALLBACK_AIRLINES = ["AirAsia", "Air_India", "GO_FIRST", "Indigo", "SpiceJet", "Vistara"];
let myAirline = "Vistara";
try {
    myAirline = localStorage.getItem("my_airline") || "Vistara";
} catch (e) { /* storage blocked - keep default */ }

// Fills the airline dropdown in the header with ALL airlines from the backend
async function setupAirlineDropdown() {
    const select = document.getElementById("airlineSelect");
    if (!select) return;

    let airlines = FALLBACK_AIRLINES;
    try {
        const response = await fetch(API + "/airlines");
        if (response.ok) {
            const data = await response.json();
            if (data.airlines && data.airlines.length) airlines = data.airlines;
        }
    } catch (e) { /* backend not reachable - use fallback list */ }

    select.innerHTML = "";
    airlines.forEach(name => select.add(new Option(name.replaceAll("_", " "), name)));
    if (!airlines.includes(myAirline)) myAirline = airlines[0];
    select.value = myAirline;

    select.addEventListener("change", () => {
        try { localStorage.setItem("my_airline", select.value); } catch (e) {}
        location.reload();      // simplest way to refresh every card / chart for the new airline
    });
}
setupAirlineDropdown();
