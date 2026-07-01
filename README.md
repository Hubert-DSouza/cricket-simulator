# 🏏 Swing Cricket — Browser Cricket Game

Swing Cricket (built by Swing Sports) is an immersive, high-fidelity browser-based 3D cricket simulator that turns your smartphone into a virtual cricket bat using real-time motion control, paired with your computer screen as the main stadium. No app downloads required!

![Swing Sports Cricket Simulator](image.png)

---

## 🌟 Key Features

### 🎮 Gameplay Modes
*   **Practice Mode**: Calibrate your bat, practice your timing, and swing at unlimited randomized or configured deliveries.
*   **Survival Mode**: Face challenging consecutive overs. Play clean shots to build runs, avoid getting out, and climb the **Monthly Leaderboard**.
*   **Duel Mode (Real-Time Multiplayer)**: 
    *   Host or join a custom game lobby using a 4-letter alphabetic room code.
    *   Enjoy a **split-screen multiplayer stadium** where both players bat and bowl simultaneously.
    *   Compare strike rates, boundary logs, and runs progression graphs on a detailed post-game scorecard.

### 📱 Motion-Controlled Batting (WebRTC & WebSockets)
*   **Zero-Install Calibration**: Scan a dynamic QR code on the desktop screen to turn your phone's browser into a bat.
*   **Real-time Sensor Fusion**: Reads the phone's accelerometer and gyroscope angles to map your physical swings to the virtual 3D bat in real-time.
*   **WebRTC P2P Streaming**: Establishes a direct peer-to-peer data channel between phone and PC, delivering sub-15ms input response times.
*   **Haptic Feedback**: Feels the impact of the ball hitting the bat or hitting the stumps via phone vibration.

### 🏟️ Stadium Graphics & Audiovisual Polish
*   **Night Tournament Aesthetics**: Volumetric light beams shining from floodlights, dynamic sponsor banners, and detailed animated crowd sprites.
*   **Ball-Tracking Cameras**: Smooth camera panning that follows the ball's trajectory as it flies into the stands or rolls through the outfield.
*   **3D Fielding AI**: Fielders are positioned across the ground and intelligently chase, field, and catch the ball based on speed and height boundaries.
*   **Sound Engine**: Rich spatial audio for crowd cheers, bat-ball connection snaps, ball bounces, and stumps shattering, controlled by a Master Volume setting.

---

## ⚙️ Architecture & Technical Stack

```mermaid
graph TD
    subgraph Mobile Controller (Client)
        Phone[Phone Browser] -->|DeviceOrientation API| SensorData[Gyro & Accelerometer Data]
    end

    subgraph Desktop Stadium (Client)
        PC[PC Browser] -->|Three.js Renderer| GameLoop[3D Field & Physics Engine]
    end

    subgraph Signaling & State Server (Node.js)
        Server[Express & Socket.io Server]
    end

    SensorData -->|1. WebSockets Signaling| Server
    PC -->|1. WebSockets Signaling| Server
    SensorData -.->|2. P2P WebRTC Data Channel| GameLoop
```

### Frontend (Client)
*   **Framework**: React.js powered by Vite.
*   **3D Rendering & Physics**: Custom-tuned lightweight 3D engine built on **Three.js** to handle stadium renders, fielding AI pathing, and ball flight physics.
*   **State & Styling**: Vanilla CSS + custom design variables supporting Dark/Light modes.

### Backend (Server)
*   **Web Server**: Node.js & Express.
*   **Real-Time Communications**: **Socket.io** (WebSockets) for room pairing, multiplayer state synchronization, and WebRTC signal negotiation.
*   **Database Integration**: Supabase (PostgreSQL) for saving and retrieving monthly leaderboard rankings.
*   **Analytics**: Integrated PostHog telemetry to track crash diagnostics and player metrics anonymously.

---

## 🚀 Getting Started

### Prerequisites
*   Node.js (v18 or higher)
*   npm

### Installation

1. Clone the repository:
   ```bash
   git clone https://github.com/Hubert-DSouza/cricket-simulator.git
   cd cricket-simulator
   ```

2. Install dependencies for both client and server:
   ```bash
   # Install root and server dependencies
   npm install
   
   # Install client dependencies
   cd client
   npm install
   cd ..
   ```

### Running Locally

To start both the client and server concurrently in development mode, run:

```bash
npm run dev
```

*   **PC Screen (Game)**: Open `https://localhost:3000` (or the local network IP shown in the terminal) in your desktop browser.
*   **Phone Screen (Bat)**: Scan the QR code displayed on the desktop screen (ensure both devices are on the same Wi-Fi network).

---

## 📈 Devlog: Recent Improvements & Fixes

*   **Stable Socket Dependencies**: Replaced volatile states in the main game loop's useEffect dependency array to prevent listeners from resetting mid-match, eliminating connection drops.
*   **Multiplayer Scorecard Layering Fix**: Set explicit inline styles (`zIndex: 10050`, `display: flex`, and centering rules) on the desktop scorecard overlay, ensuring it renders on top of the 3D canvas instead of behind it.
*   **Mobile Results Overlay**: Enabled mobile controllers to receive `duel-match-finished` signals, showing local win/loss stats and buttons to **PLAY AGAIN** or **EXIT** back to the lobby.
*   **Exit / Lobby Sync**: Extended `duel-exit` to cleanly process phone socket exits and relay `exit-to-menu` back to all paired mobile devices.
*   **Pairing Security**: Added server-side slot guards to prevent a third phone from hijacking an active player's slot.
