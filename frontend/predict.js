// predict.js - Predict Fare tab
//
// What happens when the manager clicks "Predict fare":
//   1. POST /predict    -> model predicts the fare of all 6 airlines (backend also saves them)
//   2. GET  /benchmark  -> historical average fares on the same route and class
//   3. We compare the two, show cards, a chart, a recommendation and a table
//   4. GET  /history    -> show the last 10 saved predictions (click one to see all 6 airlines)

const API = (location.hostname === "127.0.0.1" || location.hostname === "localhost")
    ? "http://127.0.0.1:8000"
    : "https://dharaneeti.onrender.com";
// "my airline" comes from config.js (no login)
document.getElementById("airlineBadge").textContent = myAirline.replaceAll("_", " ");


// ---------- helper functions ----------
function niceName(text) {
    return text.replaceAll("_", " ");          // "Air_India" -> "Air India"
}

function money(value) {
    return "₹" + Math.round(value).toLocaleString("en-IN");
}

// One function for every API call (GET by default, POST when we pass a body)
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

function showMessage(text) {
    document.getElementById("message").textContent = text;
}


// ---------- fill the dropdowns ----------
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
fillSelect("arrival", TIMES, "Afternoon");
fillSelect("stops", STOPS, "one");


// ---------- chart ----------
let airlineChart;

function drawAirlineChart(predictions) {
    if (airlineChart) {
        airlineChart.destroy();
    }
    airlineChart = new Chart(document.getElementById("airlineChart"), {
        type: "bar",
        data: {
            labels: predictions.map(p => niceName(p.airline)),
            datasets: [{
                data: predictions.map(p => p.predicted_price),
                // my airline is blue, the others are grey
                backgroundColor: predictions.map(p =>
                    p.airline === myAirline ? "#2563eb" : "#cbd5e1"),
                borderRadius: 6
            }]
        },
        options: {
            maintainAspectRatio: false,
            plugins: { legend: { display: false } }
        }
    });
}


// ---------- pricing recommendation (simple IF rules) ----------
function buildRecommendation(flight, mine, cheapest, routeAvg, diff) {
    const reasons = [];
    let action = "Keep the current price";
    let badge = '<span class="badge b-fair">In line with market</span>';

    if (routeAvg === null) {
        return "<p>No historical data for this route, so no recommendation.</p>";
    }

    // Reason 1: where we stand against the route average
    reasons.push(
        Math.abs(diff).toFixed(0) + "% " + (diff >= 0 ? "above" : "below") +
        " the " + flight.source_city + " → " + flight.destination_city + " " +
        flight.class + " average (" + money(routeAvg) + ") · " +
        flight.days_left + " days left"
    );

    // Rules: first match decides the action
    if (diff < -10) {
        action = "Raise the fare by 5-10%";
        badge = '<span class="badge b-good">Below market</span>';
        reasons.push("Your fare is well below the market average, so there is room to earn more.");
    } else if (diff > 10 && flight.days_left <= 7) {
        action = "Hold the price";
        badge = '<span class="badge b-bad">Above market</span>';
        reasons.push("Last-week demand is strong, and late bookers usually accept higher fares.");
    } else if (diff > 10 && flight.days_left > 30) {
        action = "Offer an early-booking discount";
        badge = '<span class="badge b-bad">Above market</span>';
        reasons.push("Departure is far away and your fare is high, so seats may stay empty.");
    } else if (diff > 10) {
        action = "Consider a small discount";
        badge = '<span class="badge b-bad">Above market</span>';
        reasons.push("Your fare is higher than the market, so passengers may choose cheaper airlines.");
    } else {
        reasons.push("Your fare is close to the market average, so there is no need to change it.");
    }

    // Reason 2: the cheapest flight
    if (cheapest.airline === myAirline) {
        reasons.push("You are the cheapest airline on this search.");
    } else {
        reasons.push(
            niceName(cheapest.airline) + " is cheapest at " + money(cheapest.predicted_price) +
            ". You are " + money(mine.predicted_price - cheapest.predicted_price) + " higher."
        );
    }

    return badge +
        '<p class="action-line">Recommended action: ' + action + "</p>" +
        '<ul class="reasons">' + reasons.map(r => "<li>" + r + "</li>").join("") + "</ul>";
}


// ---------- show everything after a prediction ----------
function showResults(flight, predictions, benchmark) {
    document.getElementById("results").classList.remove("hidden");

    // Sort airlines from cheapest to costliest
    const sorted = [...predictions].sort((a, b) => a.predicted_price - b.predicted_price);
    const cheapest = sorted[0];
    const mine = predictions.find(p => p.airline === myAirline);
    const rank = sorted.indexOf(mine) + 1;

    // Route average from historical data (each airline counts by its number of records)
    let totalMoney = 0;
    let totalRecords = 0;
    benchmark.forEach(row => {
        totalMoney += Number(row.average_fare) * Number(row.total_records);
        totalRecords += Number(row.total_records);
    });
    const routeAvg = totalRecords > 0 ? totalMoney / totalRecords : null;
    const diff = routeAvg ? (mine.predicted_price - routeAvg) / routeAvg * 100 : 0;

    // 4 cards
    document.getElementById("kpiMine").textContent = money(mine.predicted_price);
    document.getElementById("kpiMineSub").textContent =
        niceName(myAirline) + " · rank " + rank + " of " + predictions.length + " (1 = cheapest)";
    document.getElementById("kpiCheapest").textContent = money(cheapest.predicted_price);
    document.getElementById("kpiCheapestSub").textContent = niceName(cheapest.airline);
    document.getElementById("kpiAverage").textContent = routeAvg ? money(routeAvg) : "No data";
    document.getElementById("kpiAverageSub").textContent =
        flight.source_city + " → " + flight.destination_city + " · " + flight.class + " · historical";
    document.getElementById("kpiGap").textContent =
        routeAvg ? (diff >= 0 ? "+" : "") + diff.toFixed(0) + "%" : "-";

    // Recommendation + chart
    document.getElementById("recommendation").innerHTML =
        buildRecommendation(flight, mine, cheapest, routeAvg, diff);
    drawAirlineChart(predictions);

    // Route analysis table: predicted fare vs historical average of each airline
    const rows = sorted.map(p => {
        const history = benchmark.find(b => b.airline === p.airline);
        let historical = "-";
        let difference = "-";
        if (history) {
            const avg = Number(history.average_fare);
            const change = (p.predicted_price - avg) / avg * 100;
            historical = money(avg);
            difference = (change >= 0 ? "+" : "") + change.toFixed(0) + "%";
        }
        const rowClass = p.airline === myAirline ? ' class="mine-row"' : "";
        return "<tr" + rowClass + "><td>" + niceName(p.airline) + "</td><td>" +
            money(p.predicted_price) + "</td><td>" + historical + "</td><td>" + difference + "</td></tr>";
    });
    document.getElementById("routeTable").innerHTML =
        "<tr><th>Airline</th><th>Predicted fare</th><th>Historical average</th><th>Difference</th></tr>" +
        rows.join("");

    document.getElementById("routeNote").textContent = flight.class === "Business"
        ? "Our historical data has Business fares for only Air India and Vistara, so other airlines show '-'."
        : "Historical average = average of all past " + flight.class + " fares on this route.";

    // Remember this prediction so the My Flights tab can use it
    localStorage.setItem("last_prediction", JSON.stringify({
    source_city: flight.source_city,
    destination_city: flight.destination_city,
    travel_class: flight.class,
    departure_time: flight.departure_time,
    arrival_time: flight.arrival_time,
    duration: flight.duration,
    stops: flight.stops,
    days_left: flight.days_left,
    model_fare: mine.predicted_price
}));
}


// ---------- recent predictions (from the database) ----------
function toggleBatch(id) {
    document.getElementById("batch-" + id).classList.toggle("hidden");
}

async function loadHistory() {
    try {
        const data = await callApi("/history");

        // Each prediction click saved 6 rows with the same batch id -> group them
        const batches = {};
        const order = [];
        data.prediction_history.forEach(row => {
            const id = row.prediction_batch_id;
            if (!batches[id]) {
                batches[id] = [];
                order.push(id);
            }
            batches[id].push(row);
        });

        const rows = order.slice(0, 10).map(id => {
            const list = batches[id];
            const first = list[0];
            const mine = list.find(r => r.airline === myAirline);
            const cheapest = list.reduce((a, b) =>
                Number(a.predicted_price) <= Number(b.predicted_price) ? a : b);

            // all 6 airlines of this prediction (same batch id), cheapest first
            const sortedList = [...list].sort((a, b) => a.predicted_price - b.predicted_price);
            const airlineRows = sortedList.map(r =>
                "<tr" + (r.airline === myAirline ? ' class="mine-row"' : "") + "><td>" +
                niceName(r.airline) + "</td><td>" + money(r.predicted_price) + "</td></tr>"
            ).join("");

            const params =
                "<div class=\"detail-grid\">" +
                "<div><span>From</span><b>" + first.source_city + "</b></div>" +
                "<div><span>To</span><b>" + first.destination_city + "</b></div>" +
                "<div><span>Class</span><b>" + first.travel_class + "</b></div>" +
                "<div><span>Departure</span><b>" + niceName(first.departure_time) + "</b></div>" +
                "<div><span>Arrival</span><b>" + niceName(first.arrival_time) + "</b></div>" +
                "<div><span>Stops</span><b>" + niceName(first.stops) + "</b></div>" +
                "<div><span>Duration</span><b>" + first.duration + " h</b></div>" +
                "<div><span>Days left</span><b>" + first.days_left + "</b></div>" +
                "</div>";

            return "<tr class=\"click-row\" title=\"Click to see all 6 airlines\" onclick=\"toggleBatch('" + id + "')\"><td>" +
                String(first.created_at).replace("T", " ").slice(0, 16) + "</td><td>" +
                first.source_city + " → " + first.destination_city + "</td><td>" +
                first.travel_class + "</td><td>" + first.days_left + "</td><td>" +
                (mine ? money(mine.predicted_price) : "-") + "</td><td>" +
                niceName(cheapest.airline) + " " + money(cheapest.predicted_price) + "</td></tr>" +
                "<tr class=\"detail-row hidden\" id=\"batch-" + id + "\"><td colspan=\"6\">" + params +
                "<table class=\"mini\"><tr><th>Airline</th><th>Predicted fare</th></tr>" + airlineRows + "</table>" +
                "</td></tr>";
        });

        document.getElementById("historyTable").innerHTML =
            "<tr><th>Time</th><th>Route</th><th>Class</th><th>Days left</th><th>My fare</th><th>Cheapest</th></tr>" +
            (rows.join("") || '<tr><td colspan="6">No predictions yet.</td></tr>');
    } catch (error) {
        console.error(error);
    }
}


// ---------- the button ----------
async function predictFare() {
    // 1. read the form
    const flight = {
        source_city: document.getElementById("source").value,
        destination_city: document.getElementById("destination").value,
        departure_time: document.getElementById("departure").value,
        arrival_time: document.getElementById("arrival").value,
        stops: document.getElementById("stops").value,
        class: document.getElementById("travelClass").value,
        duration: Number(document.getElementById("duration").value),
        days_left: Number(document.getElementById("daysLeft").value)
    };

    // 2. check the form
    if (flight.source_city === flight.destination_city) {
        showMessage("From and To cities cannot be the same.");
        return;
    }
    if (!(flight.duration > 0)) {
        showMessage("Duration must be more than 0 hours.");
        return;
    }
    if (!(flight.days_left >= 1 && flight.days_left <= 49)) {
        showMessage("Days left must be between 1 and 49.");
        return;
    }

    // 3. call the backend
    const button = document.getElementById("predictBtn");
    button.disabled = true;
    showMessage("Predicting...");

    try {
        const prediction = await callApi("/predict", "POST", flight);

        const query = new URLSearchParams({
            source_city: flight.source_city,
            destination_city: flight.destination_city,
            travel_class: flight.class
        });
        const benchmark = await callApi("/benchmark?" + query);

        showResults(flight, prediction.predictions, benchmark.competitor_comparison);
        showMessage("");
        await loadHistory();

    } catch (error) {
        showMessage(error.message);
    } finally {
        button.disabled = false;
    }
}

loadHistory();