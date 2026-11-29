if (localStorage.getItem("access_token") && localStorage.getItem("airline")) {
    window.location.href = "dashboard.html";
}
const API = (location.hostname === "127.0.0.1" || location.hostname === "localhost")
    ? "http://127.0.0.1:8000"
    : "https://YOUR-BACKEND.onrender.com";
function showRegister() {
    document.getElementById("login").classList.add("hidden");
    document.getElementById("register").classList.remove("hidden");
    document.getElementById("message").textContent = "";
}

function showLogin() {
    document.getElementById("register").classList.add("hidden");
    document.getElementById("login").classList.remove("hidden");
    document.getElementById("message").textContent = "";
}

document.getElementById("registerForm").addEventListener("submit", async function(e) {
    e.preventDefault();

    const data = {
        name: document.getElementById("name").value,
        email: document.getElementById("email").value,
        password: document.getElementById("password").value,
        airline: document.getElementById("airline").value   // NEW
    };

    const response = await fetch(API + "/register", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify(data)
    });

    const result = await response.json();
    const message = document.getElementById("message");

    if (response.ok) {
        showLogin();
        message.textContent = "Registration successful! Please login.";
        document.getElementById("registerForm").reset();
    } else {
        message.textContent = result.detail || "Registration failed.";
    }
});

document.getElementById("loginForm").addEventListener("submit", async function(e) {
    e.preventDefault();

    const data = {
        email: document.getElementById("loginEmail").value,
        password: document.getElementById("loginPassword").value
    };

    const response = await fetch(API + "/login", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify(data)
    });

    const result = await response.json();
    const message = document.getElementById("message");

    if (response.ok) {
        localStorage.setItem("access_token", result.access_token);
        localStorage.setItem("user_name", result.name);
        localStorage.setItem("airline", result.airline);   // NEW: remember "my flight"
        window.location.href = "dashboard.html";
    } else {
        message.textContent = result.detail || "Invalid login details.";
    }
});