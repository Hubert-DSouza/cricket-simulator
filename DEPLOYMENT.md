# Deployment Guide

This guide explains how to deploy the Cricket Simulator backend as a **portable Node.js application** to Railway (or any other container/VPS provider like Render, Fly.io, DigitalOcean, etc.), configure domains, map environment variables, and verify the health of the deployment.

---

## 1. Portable Architecture Design
The backend is built as a standard, self-contained Express and Socket.IO server. It has zero hardcoded cloud-provider logic, making it fully portable. 

To run this backend on any platform:
- Install dependencies (`npm install` in the `server` directory).
- Configure the environment variables (listed below).
- Start the server using the standard npm script: `npm start` (which executes `node server.js`).

---

## 2. Environment Variables

Configure the following environment variables on your deployment platform (e.g., Railway Service Settings):

| Variable Name | Description | Example / Recommended Value |
| :--- | :--- | :--- |
| `PORT` | Port the server listens on (Railway automatically injects this). | `3001` |
| `NODE_ENV` | Environment mode. | `production` |
| `CLIENT_URL` | Comma-separated list of allowed client origins. | `https://swingsports.online,https://www.swingsports.online` |
| `SUPABASE_URL` | Frontend database URL (if building/serving frontend from backend). | `https://your-project-id.supabase.co` |
| `SUPABASE_ANON_KEY` | Frontend database anonymous key. | `your-anon-public-key` |

---

## 3. Domain & DNS Setup

To run the application under a custom domain structure:

### Frontend
- **Domain**: `https://swingsports.online`
- **Setup**: Point your CDN/Hosting (Vercel, Netlify, or custom CDN) to your frontend deployment.
- **Environment Variables**: Make sure the build environment has `VITE_BACKEND_URL` configured.
  - `VITE_BACKEND_URL=https://api.swingsports.online`

### Backend
- **Domain**: `https://api.swingsports.online`
- **Setup**: On Railway, go to the backend service -> **Settings** -> **Domains** -> **Generate Domain** or **Add Custom Domain** and enter `api.swingsports.online`.
- **DNS Configuration**: Add a `CNAME` record in your DNS provider (e.g., Cloudflare, GoDaddy) mapping the subdomain `api` to the domain target provided by Railway.

---

## 4. Deploying to Railway

### Option A: Monorepo Root Deployment (Recommended)
If deploying directly from the root of this GitHub repository:
1. Create a new project on Railway and connect your GitHub repository.
2. Select the repository and add a service.
3. In **Settings** for the service:
   - **Root Directory**: Leave empty (`/`) or set to `/`.
   - **Build Command**: `npm run build` (Builds dependencies and client build folder).
   - **Start Command**: `npm start` (Runs `npm start --prefix server` to boot the backend).
4. In the **Variables** tab, add `NODE_ENV=production` and `CLIENT_URL=https://swingsports.online,https://www.swingsports.online`.

### Option B: Backend-Only Service Deployment
If deploying only the server folder:
1. Create a new service on Railway connected to the repository.
2. In **Settings** for the service:
   - **Root Directory**: `server`
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
3. Add the required environment variables under the service **Variables** tab.

---

## 5. Deployment Verification

After deployment, perform these checks in order to verify everything is working correctly.

### Step 1: Startup & Live Verification
Visit the backend health endpoint in a web browser or run:
```bash
curl https://api.swingsports.online/health
```
**Expected Response:**
```json
{
  "status": "ok"
}
```
*If this check fails, verify service logs on Railway to check for startup or port-binding exceptions.*

### Step 2: Transport & WebSocket Verification
Ensure Socket.IO can establish websocket connections without issues:
1. Open the developer tool console (F12) in your browser on `https://swingsports.online`.
2. Inspect the Network tab -> Filter by `WS` (WebSockets).
3. Verify that Socket.IO connection is established and upgrades to `websocket` protocol.
4. Verify that you don't see any CORS block errors in the console logs.

---

## 6. Future Migration to Other Providers

Moving the backend to **Render**, **Fly.io**, **DigitalOcean App Platform**, or a **VPS** is straightforward:

1. **Render**:
   - Create a Web Service.
   - Point to the repository.
   - Set Build Command: `npm install --prefix server` (or root-level build script).
   - Set Start Command: `npm start --prefix server` (or `node server.js` from within `server` directory).
   - Add env vars: `PORT`, `NODE_ENV=production`, `CLIENT_URL`.
2. **Fly.io**:
   - Run `fly launch` in the server folder (or repository root with a Dockerfile).
   - Expose port `8080` (mapped to internal port, set `PORT=8080`).
   - Run `fly secrets set CLIENT_URL=https://swingsports.online,https://www.swingsports.online`.
3. **VPS (Ubuntu / Docker)**:
   - Install Node.js & Git, clone the repo.
   - Run `npm install` in `server/`.
   - Run with PM2 or as a systemd service: `PORT=3001 NODE_ENV=production CLIENT_URL=https://swingsports.online pm2 start server.js`.
   - Configure Nginx as a reverse proxy on your VPS to handle SSL certificates (Let's Encrypt) and forward requests to `http://localhost:3001`.
