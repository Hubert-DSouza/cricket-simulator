![alt text](image.png)# Cricket Simulator Developer Log (Devlog)

This developer log documents the entire evolution of the **Cricket Simulator** project, tracking everything from the bootstrap phase to the most recent visual, audio, physics, and settings enhancements.

---

## 🛠️ Current Work-in-Progress (Uncommitted Enhancements)
These are the latest local modifications currently implemented in the working copy:

### 🔊 Sound & Audio System
*   **Master Volume Control**:
    *   Added `masterVolume` variable in [soundEffects.js](file:///c:/Users/Hubert/Documents/Hubi/College/Games/Cricket Simulator/client/src/utils/soundEffects.js) initialized from local storage (`cricket_master_volume` with a fallback to `1.0`).
    *   Scaled all sound effects (`ball`, `bat`, `click`, `wicket`) and ambient/boundary crowd gains by this master volume slider.
    *   Implemented `setMasterVolume(val)` to dynamically update playing volume levels and save preferences persistently.
*   **UI Settings Integration**:
    *   Added a **Volume Slider** in the settings modal in [GameScreen.jsx](file:///c:/Users/Hubert/Documents/Hubi/College/Games/Cricket Simulator/client/src/components/GameScreen.jsx), allowing players to adjust levels from `0%` to `100%`.

### 🏟️ Stadium Graphics & Crowd Aesthetics
*   **Volumetric Light Beams**:
    *   Added cylinder-based light beams in [CricketGame.js](file:///c:/Users/Hubert/Documents/Hubi/College/Games/Cricket Simulator/client/src/game/CricketGame.js) extending down from each stadium floodlight tower, adding high-fidelity night tournament atmosphere.
*   **Hanging Sponsor & Fan Banners**:
    *   Created 6 double-sided dynamic canvas banners hanging from the stadium roof torus.
    *   Banners utilize bright neon gradients with slogans like `★ GO SIX! ★`, `★ BOUNDARY! ★`, and `★ POWERPLAY ★`.
*   **Detailed Crowd Sprites**:
    *   Updated the crowd generation canvas routine in [CricketGame.js](file:///c:/Users/Hubert/Documents/Hubi/College/Games/Cricket Simulator/client/src/game/CricketGame.js) to draw hair/caps for individuals on the seats rather than basic uniform circles.

### 🏏 Physics Tuning & Game Balance
*   **Wider Sweet Spots & Hit Detection**:
    *   Enlarged the collision box bounds representing the bat blades to prevent missed detections.
    *   Widened the Sweet Spot zone (`distX` threshold increased to `0.20`, and `distY` zone expanded to `[-1.35, -0.55]`).
    *   Relaxed swing speed requirements: `isWellSwung` threshold lowered from `5.5` to `4.2`, and `isMediumSwing` from `[3.5, 5.5]` to `[2.4, 4.2]`.
*   **Monster Sixes**:
    *   Added a secret **Monster Six!** event triggered on extremely fast swings (`>= 5.2`) making clean sweet spot connections. The ball launches with maximum velocity (`z >= 38m/s` and high vertical launch) straight out of the park.
*   **Balanced Fielding AI**:
    *   Restricted catching bounds: Catching is now only allowed if the ball is above waist height (`y >= 0.9m`) to prevent instant caught outs on ground drives and low drives.
    *   Reduced the catch radius from `0.85m` to `0.65m` to reward placement.

---

## 📈 Complete Project Commit History

Below is the chronological log of all commits in the repository since the project's inception:

### Phase 1: Foundation & Bootstrapping
*   **Initial Commit** (`0206e5c`):
    *   Set up core project structure, including React front-end client (using Vite) and Express Back-end server.
    *   Configured configuration files (`.gitignore`, `eslint.config.js`, `vite.config.js`, etc.).
    *   Created early implementations of `CricketGame.js`, `GameScreen.jsx`, and `ControllerScreen.jsx`.
*   **Dependency Adjustments** (`0874fea`):
    *   Forced installation of `devDependencies` in production to fix dependencies during Vite compilation.

### Phase 2: MVP & Deployment Setup
*   **First MVP** (`c86a39e`):
    *   Established the basic 3D cricket field using Three.js with batting and bowling routines.
    *   Implemented `movement_backup.js` for initial telemetry and mobile movement.
*   **Deployment Configuration** (`4ca0522`):
    *   Added `render.yaml` for hosting the game client and server on Render.
*   **Pairing Convenience** (`c853ada`):
    *   Allowed the mobile controller pairing URL to utilize the dynamic host location (`window.location.origin`).

### Phase 3: WebRTC & Telemetry
*   **Telemetry Tracking** (`090db37`):
    *   Added basic telemetry logs to track pairing delays and latency.
*   **WebRTC Support** (`9bffa29` & `4bd7afe`):
    *   Integrated Peer-to-Peer WebRTC connections.
    *   Allows direct, ultra-low-latency communication between the phone controller (accelerometer/gyroscope) and the main desktop browser screen, reducing lag during batting.

### Phase 4: Main Menu, Landing Page, and Branding
*   **Branding & Landing Page** (`44671f4`):
    *   Designed a landing page with a hero element, re-styled the main page, and updated layout aesthetics.
    *   Introduced initial styling changes in `index.css`.
*   **UI Polish and Mobile Controller Updates** (`9800b52`):
    *   Polished the mobile controller interface, introduced visual cues, and fixed connection bugs.
    *   Saved physics updates in backup files (`movement_backup_v4.js`).

### Phase 5: Multiplayer & Server Extensions
*   **Multiplayer Capabilities** (`7f2becb` & `b58f07b`):
    *   Introduced Socket.io coordination to allow multiple players to hook up.
    *   Implemented split screens, dual controller states, and lobby matching in `server.js` and `GameScreen.jsx`.
*   **UI/UX Refinements** (`d227c3f`):
    *   Cleaned up overlay panels and game screen responsiveness.

### Phase 6: Core Gameplay Upgrades
*   **Bowling System Improvements** (`41ae791`):
    *   Upgraded the bowling mechanics to allow varied lines, lengths, speeds, and swing.
    *   Added challenge configurations in `challengesConfig.js`.
*   **Sound FX Integration** (`9af8c48`):
    *   Added sound files (`ball.mp3`, `bat.mp3`, `click.mp3`, `crowd.mp3`, `wicket.mp3`).
    *   Created the [soundEffects.js](file:///c:/Users/Hubert/Documents/Hubi/College/Games/Cricket Simulator/client/src/utils/soundEffects.js) audio engine.
*   **Fielders & Panning** (`ece1cd3`, `95bffb4`, `2baeb23`, `5b43d54`):
    *   Added 3D/2D fielders placed dynamically across the ground.
    *   Improved fielders' AI chase behaviour and catch zones.
    *   Integrated dynamic camera panning that follows the ball as it flies or rolls across the outfield.
    *   Enhanced visual aesthetics for the scoreboard / Jumbotron interface.
