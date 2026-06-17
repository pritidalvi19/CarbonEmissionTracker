# Carbon Emission Tracker

A Progressive Web Application (PWA) designed to track and reduce carbon emissions, featuring an AI-powered Carbon Coach, interactive maps with Leaflet, and a modern UI utilizing Tailwind CSS. It is also configured as a cross-platform mobile app using Capacitor.

## Features
- **AI Carbon Coach:** Get personalized advice and insights using the Groq API.
- **Interactive Mapping:** Powered by Leaflet.js.
- **PWA Support:** Installable on devices with offline capabilities (Service Worker & Manifest).
- **Cross-Platform:** Prepared for Android deployment via Capacitor.

## Prerequisites

- [Node.js](https://nodejs.org/) (for installing Capacitor dependencies)
- A local web server (e.g., `serve`, `http-server`, or Python's `http.server`)
- [Groq API Key](https://console.groq.com/keys) (required for the AI Carbon Coach)

## Setup & Running Locally (Web)

Since this project uses vanilla HTML, CSS (Tailwind via CDN), and JavaScript, it does not require a complex build step for the web version.

1. **Clone the repository:**
   ```bash
   git clone https://github.com/pritidalvi19/CarbonEmissionTracker.git
   cd CarbonEmissionTracker
   ```

2. **Configure the AI API Key:**
   Open `app.js` and locate the `AI_API_KEY` constant (around line 493). Replace `'YOUR_API_KEY_HERE'` with your actual Groq API key:
   ```javascript
   const AI_API_KEY = 'gsk_YOUR_ACTUAL_API_KEY';
   ```
   *Note: For production apps, avoid hardcoding secrets in frontend code. It is recommended to use a backend proxy.*

3. **Serve the project:**
   You can use any local web server to serve the directory. For example, using `npx`:
   ```bash
   npx serve .
   ```
   Or using Python:
   ```bash
   python -m http.server 8000
   ```

4. **Open in Browser:**
   Navigate to the URL provided by your local server (usually `http://localhost:3000` or `http://localhost:8000`).

## Running as an Android App (Capacitor)

This project is pre-configured with Capacitor for native mobile deployment.

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Sync the project with Android:**
   ```bash
   npx cap sync android
   ```

3. **Open in Android Studio:**
   ```bash
   npx cap open android
   ```
   *From Android Studio, you can build the APK or run the app on an emulator/device.*

## Technologies Used
- HTML5, CSS3, Vanilla JavaScript
- [Tailwind CSS](https://tailwindcss.com/) (via CDN)
- [Leaflet.js](https://leafletjs.com/)
- [Capacitor](https://capacitorjs.com/)
- [Groq API](https://groq.com/) (Llama 3)
