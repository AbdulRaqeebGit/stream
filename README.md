# LANCast — Real-Time Screen Sharing Web Application

LANCast is a real-time screen broadcasting platform built with **Node.js**, **Express.js**, **Socket.IO**, and **WebRTC**. It works both **offline on a local Wi-Fi LAN** and **online when deployed to Render or Railway**.

## Features

### Host Dashboard (`/host`)
- **Start & Stop Screen Sharing** controls with live status indicators.
- **Capture Source Preference**: Entire Screen (Desktop), Application Window, or Browser Tab.
- **Stream Quality Presets** (`1080p @ 60 FPS`, `1080p @ 30 FPS`, `720p @ 30 FPS`) and optional system/tab audio toggle.
- **Live Screen Preview** directly in the dashboard.
- **Automatic QR Code & URL** generation for instant mobile joining (LAN IP locally, or HTTPS URL when deployed online).
- **Live Viewer & Peer Counters** updated automatically as viewers join and leave.
- **Host-Only Protection**:
  - In **LAN mode**, only the host computer (`localhost`) can open `/host` or broadcast.
  - In **Cloud mode**, `/host` is protected by a `HOST_PIN`.

### Viewer Dashboard (`/` or `/viewer`)
- **Zero-Login Real-Time Viewing** over low-latency WebRTC.
- **Responsive Dark Player** tailored for mobile, tablet, and desktop screens.
- **Fullscreen Mode** and optional audio unmute toggle.
- **Live Host Status & Viewer Count** indicators.
- **Read-Only Access**: Viewers cannot control the host's computer.

## Project Structure

```text
stream/
├── backend/
│   ├── network.js         # LAN IPv4 discovery & local host verification
│   └── server.js          # Express server, QR API, Host PIN auth & Socket.IO signaling
├── frontend/
│   ├── css/
│   │   └── styles.css     # Modern responsive dark UI
│   ├── js/
│   │   ├── host.js        # Host getDisplayMedia & multi-peer WebRTC broadcaster
│   │   └── viewer.js      # Viewer WebRTC receiver & player controls
│   ├── host.html          # Host Dashboard
│   └── index.html         # Viewer Dashboard
├── package.json
├── render.yaml            # Render deployment blueprint
└── README.md
```

## Installation & Running Locally (Wi-Fi LAN)

1. Ensure **Node.js** (v18+) is installed.
2. Install dependencies:

```bash
npm install
```

*(In Windows PowerShell if `npm.ps1` is blocked by execution policy, use `npm.cmd install`.)*

3. Start the server:

```bash
npm start
```

4. **Host Computer**: Open `http://localhost:3000/host` and click **Start Screen Sharing**.
5. **Viewers (Same Wi-Fi)**: Scan the QR code on the Host Dashboard or open the printed LAN URL (e.g. `http://192.168.1.42:3000`).

---

## Deploying Online (Render / Railway)

> **Why not Vercel?** Vercel runs Node.js as stateless serverless functions and does not support a persistent Socket.IO WebSocket server or in-memory room state. Use **Render**, **Railway**, or **Fly.io** instead.

### Deploy on Render
1. Push this repository to **GitHub**.
2. Go to [Render](https://render.com) → **New +** → **Web Service** (or **Blueprint** using `render.yaml`).
3. Connect your GitHub repository:
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
   - **Health Check Path**: `/health`
4. Add Environment Variables:
   - `HOST_PIN`: Choose a secret PIN (e.g. `482910`) used to unlock `/host` on the live site.
   - *(Optional)* `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL` if viewers are behind strict mobile carrier NATs/firewalls.
5. Once deployed:
   - Open `https://<your-app>.onrender.com/host`, enter your `HOST_PIN`, and start sharing.
   - Share `https://<your-app>.onrender.com` (or its QR code) with viewers.

### Push to GitHub

```bash
git remote add origin https://github.com/<your-username>/<your-repo>.git
git branch -M main
git push -u origin main
```
