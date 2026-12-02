# LANCast — Real-Time LAN Screen Sharing Web Application

LANCast is a real-time local Wi-Fi screen broadcasting platform built with **Node.js**, **Express.js**, **Socket.IO**, and **WebRTC**. One host computer shares its desktop, an application window, or a browser tab, and anyone on the same Wi-Fi network can watch live in read-only mode on a phone, tablet, or laptop without logging in or needing internet access after setup.

## Features

### Host Dashboard (`/host`)
- **Start & Stop Screen Sharing** controls with live status indicators.
- **Capture Source Preference**: Entire Screen (Desktop), Application Window, or Browser Tab.
- **Stream Quality Presets** (`1080p @ 60 FPS`, `1080p @ 30 FPS`, `720p @ 30 FPS`) and optional system/tab audio toggle.
- **Live Screen Preview** directly in the dashboard.
- **Automatic QR Code & LAN URL** generation for instant mobile joining.
- **Live Viewer & Peer Counters** updated automatically as viewers join and leave.
- **Host-Only Enforcement**: Remote devices on the LAN cannot access `/host` or emit host broadcasting controls.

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
│   ├── network.js         # LAN IPv4 discovery & host address validation
│   └── server.js          # Express HTTP server, QR API, Socket.IO WebRTC signaling
├── frontend/
│   ├── css/
│   │   └── styles.css     # Modern responsive dark UI
│   ├── js/
│   │   ├── host.js        # Host getDisplayMedia & multi-peer WebRTC broadcaster
│   │   └── viewer.js      # Viewer WebRTC receiver & player controls
│   ├── host.html          # Host Dashboard
│   └── index.html         # Viewer Dashboard
├── package.json
└── README.md
```

## Installation

1. Ensure **Node.js** (v18 or higher recommended) is installed.
2. Open a terminal in the project directory (`c:\Users\a.raqeeb.dev\Desktop\stream`) and install dependencies:

```bash
npm install
```

*(Note: On Windows PowerShell if `npm.ps1` is blocked by execution policy, run `npm.cmd install`.)*

## Running the Project

Start the server:

```bash
npm start
```

*(Or `node backend/server.js` / `npm.cmd start`.)*

When started, the terminal prints both URLs, for example:

```text
Host Dashboard : http://localhost:3000/host
Viewer URL     : http://192.168.1.42:3000
```

You can also change the port with `PORT=8080 node backend/server.js` (or `$env:PORT=8080; node backend/server.js` in PowerShell).

## Accessing from Other Devices on the Same Wi-Fi

1. **On the Host Computer**:
   - Open `http://localhost:3000/host` in Chrome, Edge, or Firefox. *(Using `localhost` provides the secure browser context required for screen capture permissions.)*
   - Select your capture preference and click **Start Screen Sharing**, then grant screen-sharing permission in the browser dialog.
2. **On Phones, Tablets, or Other Laptops**:
   - Ensure the device is connected to the **same Wi-Fi network** as the host computer.
   - Either **scan the QR code** shown on the Host Dashboard with your phone camera, or open the **Viewer URL** (e.g., `http://192.168.1.42:3000`) in any browser.
3. **Firewall Tip (Windows)**:
   - If other devices cannot reach the Viewer URL, allow Node.js through **Windows Defender Firewall** on Private Networks (or allow inbound TCP port `3000`).
