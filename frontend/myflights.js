const API = (location.hostname === "127.0.0.1" || location.hostname === "localhost")
    ? "http://127.0.0.1:8000"
    : "https://dharaneeti.onrender.com";
// "my airline" comes from config.js (no login)
document.getElementById("airlineBadge").textContent = myAirline.replaceAll("_", " ");

function niceName(text) { return text.replaceAll("_", " "); }
function money(value) { return "₹" + Math.round(value).toLocaleString("en-IN"); }
function number(id) { return Number(document.getElementById(id).value); }

async function callApi(url, method, body) {
    const options = {
        method: method || "GET",
        headers: {}
    };
    if (body) {
        options.headers["Content-Type"] = "application/json";
        options.body = JSON.stringify(body);
    }
    const response = await fetch(API + url, options);
    const result = await response.json();
    if (!response.ok) {
        throw new Error(typeof result.detail === "string"
            ? result.detail
            : "Please check the values you entered.");
    }
    return result;
}

function showMessage(text, isOk) {
    const box = document.getElementById("message");
    box.textContent = text;
    box.className = isOk ? "msg ok" : "msg";
}

// ---------- dropdowns ----------
const CITIES = ["Bangalore", "Chennai", "Delhi", "Hyderabad", "Kolkata", "Mumbai"];
const TIMES = ["Early_Morning", "Morning", "Afternoon", "Evening", "Night", "Late_Night"];
const STOPS = [["zero", "Non-stop"], ["one", "1 stop"], ["two_or_more", "2+ stops"]];

function fillSelect(id, options, selected) {
    const select = document.getElementById(id);
    options.forEach(item => {
        const value = Array.isArray(item) ? item[0] : item;
        const label = Array.isArray(item) ? item[1] : niceName(item);
        select.add(new Option(label, value));
    });
    select.value = selected;
}

fillSelect("source", CITIES, "Delhi");
fillSelect("destination", CITIES, "Mumbai");
fillSelect("travelClass", ["Economy", "Business"], "Economy");
fillSelect("departure", TIMES, "Morning");
fillSelect("stops", STOPS, "one");

// ---------- calculator ----------
function calculate() {
    const price = number("price");
    const tickets = number("tickets");
    const cost = number("cost");
    const modelFare = number("modelFare");

    const revenue = price * tickets;
    const profit = revenue - cost;
    const breakEvenTickets = price > 0 ? Math.ceil(cost / price) : 0;
    const breakEvenFare = tickets > 0 ? cost / tickets : 0;

    document.getElementById("rRevenue").textContent = money(revenue);

    const profitBox = document.getElementById("rProfit");
    profitBox.textContent = money(profit);
    profitBox.className = "value " + (profit >= 0 ? "good" : "bad");

    document.getElementById("rBreakEven").textContent = breakEvenTickets + " tickets";
    document.getElementById("rBreakEvenSub").textContent =
        "or a fare of " + money(breakEvenFare) + " if " + tickets + " tickets are sold";

    document.getElementById("rVsModel").textContent = modelFare > 0
        ? ((price - modelFare) / modelFare * 100 >= 0 ? "+" : "") +
          ((price - modelFare) / modelFare * 100).toFixed(0) + "%"
        : "-";
}

// ---------- keep numbers valid (no 0, days only 1-49) ----------
const LIMITS = {
    daysLeft: { min: 1, max: 49, name: "Days left" },
    price:    { min: 1, name: "Ticket price" },
    tickets:  { min: 1, name: "Tickets sold" },
    cost:     { min: 1, name: "Operating cost" }
};

const lastGood = {};
Object.keys(LIMITS).forEach(id => {
    lastGood[id] = document.getElementById(id).value;
});

function checkBox(id) {
    const box = document.getElementById(id);
    const limit = LIMITS[id];
    const value = Number(box.value);

    if (box.value === "" || isNaN(value) || value < limit.min) {
        showMessage(limit.name + " must be at least " + limit.min + ".");
        box.value = lastGood[id];
        return false;
    }
    if (limit.max && value > limit.max) {
        showMessage(limit.name + " must be between " + limit.min + " and " + limit.max + ".");
        box.value = lastGood[id];
        return false;
    }
    if (id === "daysLeft" || id === "tickets") {
        box.value = Math.round(value);
    }
    lastGood[id] = box.value;
    showMessage("");
    return true;
}

["price", "tickets", "cost"].forEach(id => {
    const box = document.getElementById(id);
    box.addEventListener("input", () => {
        if (Number(box.value) > 0) {
            lastGood[id] = box.value;
            calculate();
        }
    });
    box.addEventListener("change", () => {
        checkBox(id);
        calculate();
    });
});

// ---------- model fare (called when route details change) ----------
async function refreshModelFare() {
    const source = document.getElementById("source").value;
    const destination = document.getElementById("destination").value;
    if (source === destination) {
        showMessage("From and To cities cannot be the same.");
        return;
    }

    const saved = JSON.parse(localStorage.getItem("last_prediction") || "{}");

    const query = new URLSearchParams({
        airline: myAirline,
        source_city: source,
        destination_city: destination,
        travel_class: document.getElementById("travelClass").value,
        departure_time: document.getElementById("departure").value,
        stops: document.getElementById("stops").value,
        days_left: number("daysLeft"),
        arrival_time: saved.arrival_time || "Afternoon",
        duration: saved.duration || 2.5
    });

    try {
        const result = await callApi("/model-fare?" + query);
        const fare = Math.round(result.model_fare);
        document.getElementById("modelFare").value = fare;
        document.getElementById("price").value = fare;
        lastGood.price = fare;
        showMessage("");
        calculate();
    } catch (error) {
        showMessage(error.message);
    }
}

["source", "destination", "travelClass", "departure", "stops"].forEach(id => {
    document.getElementById(id).addEventListener("change", refreshModelFare);
});

document.getElementById("daysLeft").addEventListener("change", () => {
    if (checkBox("daysLeft")) {
        refreshModelFare();
    }
});

// ---------- load last prediction ----------
function loadLastPrediction() {
    const saved = localStorage.getItem("last_prediction");
    if (!saved) {
        document.getElementById("loadedNote").textContent =
            "No prediction yet. Using default values. Go to Predict Fare for the exact flight duration.";
        return;
    }

    const p = JSON.parse(saved);
    document.getElementById("source").value = p.source_city;
    document.getElementById("destination").value = p.destination_city;
    document.getElementById("travelClass").value = p.travel_class;
    document.getElementById("departure").value = p.departure_time;
    document.getElementById("stops").value = p.stops;
    document.getElementById("daysLeft").value = p.days_left;
    lastGood.daysLeft = p.days_left;

    document.getElementById("loadedNote").textContent =
        "Loaded from your last prediction: " + p.source_city + " → " + p.destination_city +
        " (" + p.travel_class + "). Change the route details and the model fare updates automatically.";
}

function loadLastPredictionAndRefresh() {
    loadLastPrediction();
    refreshModelFare();
}

// ---------- save scenario ----------
async function saveScenario() {
    const flight = {
        source_city: document.getElementById("source").value,
        destination_city: document.getElementById("destination").value,
        travel_class: document.getElementById("travelClass").value,
        departure_time: document.getElementById("departure").value,
        stops: document.getElementById("stops").value,
        days_left: number("daysLeft"),
        seats: Math.round(number("tickets")),
        operating_cost: number("cost"),
        my_fare: number("price"),
        model_fare: number("modelFare")
    };

    if (flight.source_city === flight.destination_city) {
        showMessage("From and To cities cannot be the same.");
        return;
    }
    if (!(flight.days_left >= 1 && flight.days_left <= 49)) {
        showMessage("Days left must be between 1 and 49.");
        return;
    }
    if (!(flight.seats > 0 && flight.operating_cost > 0 && flight.my_fare > 0)) {
        showMessage("Ticket price, tickets sold and operating cost must be above 0.");
        return;
    }
    if (!(flight.model_fare > 0)) {
        showMessage("Model fare is not ready yet. Change a route detail or wait a moment.");
        return;
    }

    try {
        await callApi("/my-flights", "POST", flight);
        showMessage("Scenario saved ✔", true);
        await loadSaved();
    } catch (error) {
        showMessage(error.message);
    }
}

// ---------- saved scenarios ----------
function toggleFlight(id) {
    document.getElementById("flight-" + id).classList.toggle("hidden");
}

async function loadSaved() {
    try {
        const data = await callApi("/revenue-analysis");

        document.getElementById("sCount").textContent = data.total_managed_flights;
        document.getElementById("sRevenue").textContent = money(data.total_potential_revenue);

        const profitBox = document.getElementById("sProfit");
        profitBox.textContent = money(data.total_estimated_profit);
        profitBox.className = "value " + (data.total_estimated_profit >= 0 ? "good" : "bad");

        const rows = data.revenue_analysis.map(f => {
            const profit = Number(f.estimated_profit);
            const stopsLabel = { zero: "Non-stop", one: "1 stop", two_or_more: "2+ stops" }[f.stops] || f.stops;

            // all the parameters entered for this scenario (shown when the row is clicked)
            const params =
                "<div class=\"detail-grid\">" +
                "<div><span>From</span><b>" + f.source_city + "</b></div>" +
                "<div><span>To</span><b>" + f.destination_city + "</b></div>" +
                "<div><span>Class</span><b>" + f.travel_class + "</b></div>" +
                "<div><span>Departure</span><b>" + niceName(f.departure_time) + "</b></div>" +
                "<div><span>Stops</span><b>" + stopsLabel + "</b></div>" +
                "<div><span>Days left</span><b>" + f.days_left + "</b></div>" +
                "<div><span>Tickets sold</span><b>" + f.seats + "</b></div>" +
                "<div><span>Operating cost</span><b>" + money(f.operating_cost) + "</b></div>" +
                "<div><span>My fare</span><b>" + money(f.my_fare) + "</b></div>" +
                "<div><span>Model fare</span><b>" + money(f.model_fare) + "</b></div>" +
                "<div><span>Revenue</span><b>" + money(f.potential_revenue) + "</b></div>" +
                "<div><span>Profit</span><b>" + money(profit) + "</b></div>" +
                "</div>";

            return "<tr class=\"click-row\" title=\"Click to see all parameters\" onclick=\"toggleFlight(" + f.id + ")\"><td>" +
                f.source_city + " → " + f.destination_city + "<br><small>" +
                f.travel_class + "</small></td><td>" +
                f.seats + "</td><td>" +
                money(f.my_fare) + "</td><td>" +
                money(f.model_fare) + "</td><td>" +
                money(f.potential_revenue) + "</td><td class=\"" + (profit >= 0 ? "good" : "bad") + "\">" +
                money(profit) + "</td><td>" +
                f.break_even_tickets + "</td><td>" +
                '<button class="del-btn" onclick="event.stopPropagation(); deleteFlight(' + f.id + ')">✕</button></td></tr>' +
                "<tr class=\"detail-row hidden\" id=\"flight-" + f.id + "\"><td colspan=\"8\">" + params + "</td></tr>";
        });

        document.getElementById("savedTable").innerHTML =
            "<tr><th>Route</th><th>Tickets</th><th>My fare</th><th>Model fare</th>" +
            "<th>Revenue</th><th>Profit</th><th>Break-even tickets</th><th></th></tr>" +
            (rows.join("") || '<tr><td colspan="8">No saved scenarios yet.</td></tr>');
    } catch (error) {
        console.error(error);
    }
}

async function deleteFlight(id) {
    if (!confirm("Delete this saved scenario?")) {
        return;
    }
    try {
        await callApi("/my-flights/" + id, "DELETE");
        await loadSaved();
    } catch (error) {
        showMessage(error.message);
    }
}

// ---------- start ----------
loadLastPrediction();
refreshModelFare();
calculate();
loadSaved();