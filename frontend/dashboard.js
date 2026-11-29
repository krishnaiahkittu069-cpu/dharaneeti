// dashboard.js - draws the Dashboard tab
// 1. Check login  2. Ask backend for numbers  3. Show cards, insights, charts

const API = (location.hostname === "127.0.0.1" || location.hostname === "localhost")
    ? "http://127.0.0.1:8000"
    : "https://YOUR-BACKEND.onrender.com";
// ---------- STEP 1: login check ----------
const token = localStorage.getItem("access_token");
const myAirline = localStorage.getItem("airline");   // "my flight"

if (!token || !myAirline) {
    window.location.href = "index.html";
}

document.getElementById("managerName").textContent =
    localStorage.getItem("user_name") || "Revenue Manager";


// ---------- Small helper functions ----------

// "Air_India" -> "Air India"
function niceName(text) {
    return text.replaceAll("_", " ");
}

// 5324 -> "₹5,324"
function money(value) {
    return "₹" + Math.round(value).toLocaleString("en-IN");
}

function average(numbers) {
    const total = numbers.reduce((sum, n) => sum + n, 0);
    return total / numbers.length;
}

async function getData(url) {
    const response = await fetch(API + url, {
        headers: { "Authorization": "Bearer " + token }
    });
    if (!response.ok) {
        throw new Error("Could not load " + url);
    }
    return await response.json();
}

const COLORS = ["#2563eb", "#f59e0b", "#10b981", "#ef4444", "#8b5cf6", "#06b6d4"];
const GREY = "#cbd5e1";

const charts = {};

function drawChart(canvasId, config) {
    if (charts[canvasId]) {
        charts[canvasId].destroy();
    }
    config.options = { maintainAspectRatio: false, ...config.options };
    charts[canvasId] = new Chart(document.getElementById(canvasId), config);
}

// Shortcut for simple bar charts
function barChart(canvasId, labels, values, colors, horizontal) {
    drawChart(canvasId, {
        type: "bar",
        data: {
            labels: labels,
            datasets: [{ data: values, backgroundColor: colors, borderRadius: 6 }]
        },
        options: {
            indexAxis: horizontal ? "y" : "x",
            plugins: { legend: { display: false } }
        }
    });
}


// ---------- STEP 3a: the 4 summary cards ----------
function showCards(data, economyFare, businessFare) {
    const topRoute = data.busiest_routes[0];
    const topDestination = data.destinations[0];

    document.getElementById("kpiAirline").textContent = niceName(myAirline);
    document.getElementById("airlineBadge").textContent = niceName(myAirline);
    document.getElementById("kpiRoute").textContent =
        topRoute.source_city + " → " + topRoute.destination_city;
    document.getElementById("kpiDestination").textContent =
        topDestination.destination_city;
    document.getElementById("kpiRatio").textContent =
        (businessFare / economyFare).toFixed(1) + "×";
}


// ---------- STEP 3b: key insights ----------
function showInsights(data, economyDays, economyFare, businessFare, timeFares) {
    const insights = [];

    // 1. My airline vs competitors
    const airlines = data.airline_economy;          // sorted cheapest first
    const mine = airlines.find(a => a.airline === myAirline);
    if (mine) {
        const rivals = airlines.filter(a => a.airline !== myAirline);
        const rivalAverage = average(rivals.map(a => Number(a.average_fare)));
        const difference = (Number(mine.average_fare) - rivalAverage) / rivalAverage * 100;
        const rank = airlines.indexOf(mine) + 1;
        insights.push(
            "Your Economy fare (" + money(mine.average_fare) + ") is " +
            Math.abs(difference).toFixed(0) + "% " +
            (difference >= 0 ? "above" : "below") +
            " the competitor average (" + money(rivalAverage) + "). " +
            "You are number " + rank + " of " + airlines.length + " from the cheapest."
        );
    }

    // 2. Last-minute premium (first 3 days vs 30+ days)
    const lastMinute = average(economyDays.slice(0, 3));
    const early = average(economyDays.slice(30));
    const premium = (lastMinute / early - 1) * 100;
    insights.push(
        "Economy tickets bought within 3 days of departure cost about " +
        premium.toFixed(0) + "% more than tickets bought 30+ days ahead."
    );

    // 3. Cheapest and costliest airline
    const cheapest = airlines[0];
    const costliest = airlines[airlines.length - 1];
    insights.push(
        "Cheapest Economy airline: " + niceName(cheapest.airline) +
        " (" + money(cheapest.average_fare) + "). Costliest: " +
        niceName(costliest.airline) + " (" + money(costliest.average_fare) + ")."
    );

    // 4. Business vs Economy
    insights.push(
        "Business fares are about " + (businessFare / economyFare).toFixed(1) +
        "× Economy, so always compare airlines within the same class."
    );

    // 5. Cheapest and costliest departure time
    const sorted = [...timeFares].sort((a, b) => a.fare - b.fare);
    insights.push(
        "Cheapest Economy departure time: " + niceName(sorted[0].time) +
        ". Costliest: " + niceName(sorted[sorted.length - 1].time) + "."
    );

    document.getElementById("insights").innerHTML =
        insights.map(text => "<li>" + text + "</li>").join("");
}


// ---------- STEP 3c: the charts ----------
function showCharts(data, economyDays, businessDays, timeFares) {

    // Class-wise average fare
    barChart(
        "classChart",
        data.class_fare.map(r => r.travel_class),
        data.class_fare.map(r => Number(r.average_fare)),
        [COLORS[0], COLORS[1]]
    );

    // Popular destinations (doughnut)
    drawChart("destChart", {
        type: "doughnut",
        data: {
            labels: data.destinations.map(r => r.destination_city),
            datasets: [{
                data: data.destinations.map(r => Number(r.total_flights)),
                backgroundColor: COLORS
            }]
        },
        options: { plugins: { legend: { position: "right" } } }
    });

    // Busiest routes
    barChart(
        "routeChart",
        data.busiest_routes.map(r => r.source_city + " → " + r.destination_city),
        data.busiest_routes.map(r => Number(r.total_flights)),
        COLORS[2],
        true
    );

    // Fare index by days left (100 = class average)
    const economyAvg = average(economyDays);
    const businessAvg = average(businessDays);
    const dayNumbers = economyDays.map((_, i) => i + 1);

    drawChart("indexChart", {
        type: "line",
        data: {
            labels: dayNumbers,
            datasets: [
                {
                    label: "Economy",
                    data: economyDays.map(f => Math.round(f / economyAvg * 100)),
                    borderColor: COLORS[0], pointRadius: 0, tension: 0.3
                },
                {
                    label: "Business",
                    data: businessDays.map(f => Math.round(f / businessAvg * 100)),
                    borderColor: COLORS[1], pointRadius: 0, tension: 0.3
                }
            ]
        },
        options: {
            scales: {
                x: { title: { display: true, text: "Days before departure" } },
                y: { title: { display: true, text: "Fare index (100 = class average)" } }
            }
        }
    });

    // Competitor position: my airline blue, others grey
    barChart(
        "competitorChart",
        data.airline_economy.map(r => niceName(r.airline)),
        data.airline_economy.map(r => Number(r.average_fare)),
        data.airline_economy.map(r => r.airline === myAirline ? COLORS[0] : GREY)
    );

    // Revenue by route for my airline (₹ crore)
    barChart(
        "revenueChart",
        data.revenue_by_route.map(r => r.source_city + " → " + r.destination_city),
        data.revenue_by_route.map(r => Number(r.revenue) / 10000000),
        COLORS[3],
        true
    );

    // Economy fare by departure time
    barChart(
        "timeChart",
        timeFares.map(t => niceName(t.time)),
        timeFares.map(t => t.fare),
        COLORS[4]
    );
}


// ---------- STEP 2: load data, then show everything ----------
async function loadDashboard() {
    try {
        const data = await getData("/dashboard/market");

        let economyFare = 0;
        let businessFare = 0;
        data.class_fare.forEach(r => {
            if (r.travel_class === "Economy") economyFare = Number(r.average_fare);
            if (r.travel_class === "Business") businessFare = Number(r.average_fare);
        });

        const economyDays = [];
        const businessDays = [];
        data.days_left_fare.forEach(r => {
            if (r.travel_class === "Economy") economyDays.push(Number(r.average_fare));
            if (r.travel_class === "Business") businessDays.push(Number(r.average_fare));
        });

        // Departure times in a sensible order
        const timeOrder = ["Early_Morning", "Morning", "Afternoon", "Evening", "Night", "Late_Night"];
        const timeFares = timeOrder
            .map(time => {
                const row = data.departure_economy.find(r => r.departure_time === time);
                return { time: time, fare: row ? Number(row.average_fare) : 0 };
            })
            .filter(t => t.fare > 0);

        showCards(data, economyFare, businessFare);
        showInsights(data, economyDays, economyFare, businessFare, timeFares);
        showCharts(data, economyDays, businessDays, timeFares);

    } catch (error) {
        console.error(error);
        alert("Dashboard data could not be loaded. Check that the backend is running and you are logged in.");
    }
}

function logout() {
    localStorage.clear();
    window.location.href = "index.html";
}

loadDashboard();
