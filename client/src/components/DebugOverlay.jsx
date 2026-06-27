import React, { useState, useEffect, useRef } from 'react';

function DebugOverlay() {
  const [isVisible, setIsVisible] = useState(() => {
    if (typeof window === 'undefined') return false;
    const mobileRegex = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i;
    return mobileRegex.test(navigator.userAgent) || window.innerWidth < 768;
  });
  
  // Local telemetry states
  const [metrics, setMetrics] = useState({
    fps: 0,
    frameTime: 0,
    renderTime: 0,
    updateTime: 0,
    
    sensorHz: 0,
    sensorAge: 0,
    orientationType: 'N/A',
    latestQuat: 'N/A',
    
    transport: 'N/A',
    webrtcChannelState: 'N/A',
    iceCandidateType: 'N/A',
    rtt: 0,
    jitter: 0,
    packetsSentSec: 0,
    packetsReceivedSec: 0,
    packetLoss: 0,
    
    sentHz: 0,
    receivedHz: 0,
    appliedHz: 0,
    motionDelay: 0,
    
    webrtcConnectionState: 'N/A',
    webrtcIceState: 'N/A',
    webrtcDataChannelState: 'N/A',
    webrtcBufferedAmount: 0,
    webrtcTransportMode: 'N/A',
    
    role: 'N/A',
    slot: 'N/A',
    roomCode: 'N/A',
    matchSeed: 'N/A',
    currentBall: 'N/A',
    gameMode: 'N/A',
    isReplica: false,
    
    batSpeed: 'N/A',
    ballSpeed: 'N/A',
    ping: 0,
    
    drawCalls: 0,
    triangles: 0,
    textures: 0,
    geometries: 0,
    
    usedHeap: 'N/A',
    totalHeap: 'N/A',
    
    bottleneck: 'System Healthy',
    bottleneckDesc: 'All subsystems operating normally.',
    bottleneckColor: '🟢'
  });

  // Rates tracking refs
  const lastTimeRef = useRef(performance.now());
  const lastReceivedCountRef = useRef(0);
  const lastAppliedCountRef = useRef(0);

  // Toggle Visibility with Ctrl + Shift + D
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        setIsVisible(prev => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Poll Metrics Loop
  useEffect(() => {
    console.log("[DEBUG OVERLAY] useEffect triggered. isVisible =", isVisible);
    if (!isVisible) return;

    console.log("[DEBUG OVERLAY] Polling loop interval starting.");
    const interval = setInterval(async () => {
      try {
        const now = performance.now();
        const dt = (now - lastTimeRef.current) / 1000;
        lastTimeRef.current = now;

        const activeGame = window.__activeGame;
        const roomInfo = window.__debugRoomInfo;
        const pc = window.__debugPeerConnection;
        const dc = window.__debugDataChannel;

        // 1. Performance Metrics
        let fps = 0;
        let frameTime = 0;
        let renderTime = 0;
        let updateTime = 0;

        if (activeGame) {
          fps = activeGame.totalFrameTime ? Math.round(1000 / activeGame.totalFrameTime) : 0;
          frameTime = activeGame.totalFrameTime || 0;
          renderTime = activeGame.lastRenderTime || 0;
          updateTime = activeGame.lastUpdateTime || 0;
        }

        // 2. Received & Applied Rates
        const isControllerSide = !activeGame;
        const receivedCount = window.__debugReceivedCount || 0;
        const receivedHz = isControllerSide ? 'N/A' : Math.round((receivedCount - lastReceivedCountRef.current) / dt);
        lastReceivedCountRef.current = receivedCount;

        const appliedCount = activeGame?.appliedCount || 0;
        const appliedHz = isControllerSide ? 'N/A' : Math.round((appliedCount - lastAppliedCountRef.current) / dt);
        lastAppliedCountRef.current = appliedCount;

        // 3. Sensor info
        const phoneSensorHz = window.__debugLatestPhoneSensorHz || 0;
        const phoneSentHz = window.__debugLatestPhoneSentHz || 0;
        const sensorAge = window.__debugLastReceivedPacketTime ? Date.now() - window.__debugLastReceivedPacketTime : 9999;
        
        const q = window.__debugLatestPhoneQuat;
        const latestQuat = (q && typeof q.x === 'number' && typeof q.y === 'number' && typeof q.z === 'number' && typeof q.w === 'number') 
          ? `${q.x.toFixed(2)},${q.y.toFixed(2)},${q.z.toFixed(2)},${q.w.toFixed(2)}` 
          : 'N/A';
        const orientationType = screen.orientation?.type || 'N/A';

        // 4. WebRTC Connection & Stats
        let webrtcConnectionState = pc ? pc.connectionState : 'N/A';
        let webrtcIceState = pc ? pc.iceConnectionState : 'N/A';
        let webrtcDataChannelState = dc ? dc.readyState : 'N/A';
        let webrtcChannelState = webrtcDataChannelState;
        let webrtcBufferedAmount = dc ? dc.bufferedAmount : 0;
        let webrtcTransportMode = window.__debugTransportMode || 'N/A';

        let iceCandidateType = 'N/A';
        let rtt = window.__debugLatestRTT || 0;
        let jitter = 0;

        if (pc) {
          try {
            const stats = await pc.getStats();
            stats.forEach(report => {
              if (report.type === 'local-candidate' && report.candidateType) {
                iceCandidateType = report.candidateType;
              }
              if (report.type === 'inbound-rtp' && report.jitter) {
                jitter = report.jitter * 1000;
              }
            });
          } catch (e) {
            console.warn("[DEBUG OVERLAY] Error fetching WebRTC stats:", e);
          }
        }

        // 5. Packet Loss & End-to-End Latency
        const packetLoss = isControllerSide ? 'N/A' : (phoneSentHz > 0 ? Math.max(0, Math.min(100, Math.round(((phoneSentHz - receivedHz) / phoneSentHz) * 100))) : 0);
        const motionDelay = window.__debugLatestPhoneTimestamp ? Date.now() - window.__debugLatestPhoneTimestamp : 0;

        // 6. Multiplayer info
        const role = roomInfo?.role || 'N/A';
        const slot = roomInfo?.localSlot ? `slot${roomInfo.localSlot}` : 'N/A';
        const roomCode = roomInfo?.roomCode || 'N/A';
        const matchSeed = roomInfo?.matchSeed || 'N/A';
        const currentBall = roomInfo?.currentBall !== undefined ? roomInfo.currentBall : 'N/A';
        const gameMode = roomInfo?.mode || 'N/A';
        const isReplica = activeGame?.isReplica || false;

        // 7. Gameplay metrics
        const batSpeed = activeGame?.swingSpeed ? (activeGame.swingSpeed * 3.6).toFixed(1) + ' km/h' : 'N/A';
        const ballSpeed = activeGame?.ballVelocity ? (activeGame.ballVelocity.length() * 3.6).toFixed(1) + ' km/h' : 'N/A';

        // 8. Three.js info
        let drawCalls = 0, triangles = 0, textures = 0, geometries = 0;
        if (activeGame?.renderer?.info) {
          drawCalls = activeGame.renderer.info.render.calls;
          triangles = activeGame.renderer.info.render.triangles;
          textures = activeGame.renderer.info.memory.textures;
          geometries = activeGame.renderer.info.memory.geometries;
        }

        // 9. Memory
        const usedHeap = window.performance?.memory ? Math.round(window.performance.memory.usedJSHeapSize / 1024 / 1024) + ' MB' : 'N/A';
        const totalHeap = window.performance?.memory ? Math.round(window.performance.memory.totalJSHeapSize / 1024 / 1024) + ' MB' : 'N/A';

        // 10. Automated Diagnostics Bottlenecks
        let bottleneck = 'System Healthy';
        let bottleneckDesc = 'All subsystems operating normally.';
        let bottleneckColor = '🟢';

        if (isControllerSide) {
          if (webrtcTransportMode !== 'webrtc' && gameMode === 'duel') {
            bottleneck = 'WebRTC Not Active';
            bottleneckDesc = 'Currently using Socket.IO fallback.';
            bottleneckColor = '🔴';
          } else if (phoneSensorHz > 0 && phoneSensorHz < 60) {
            bottleneck = 'Phone Sensor Bottleneck';
            bottleneckDesc = `Device only producing ${phoneSensorHz}Hz.`;
            bottleneckColor = '🔴';
          }
        } else {
          if (webrtcTransportMode !== 'webrtc' && gameMode === 'duel') {
            bottleneck = 'WebRTC Not Active';
            bottleneckDesc = 'Currently using Socket.IO fallback.';
            bottleneckColor = '🔴';
          } else if (phoneSensorHz > 0 && phoneSensorHz < 60) {
            bottleneck = 'Phone Sensor Bottleneck';
            bottleneckDesc = `Device only producing ${phoneSensorHz}Hz.`;
            bottleneckColor = '🔴';
          } else if (packetLoss > 3) {
            bottleneck = 'Packet Loss Detected';
            bottleneckDesc = 'Network dropping motion packets.';
            bottleneckColor = '🔴';
          } else if (receivedHz > 0 && (receivedHz - appliedHz) > receivedHz * 0.3) {
            bottleneck = 'Renderer Bottleneck';
            bottleneckDesc = 'Renderer cannot keep up with incoming updates.';
            bottleneckColor = '🔴';
          } else if (frameTime > 25) {
            bottleneck = 'PC Performance Limited';
            bottleneckDesc = 'Frame time exceeds target.';
            bottleneckColor = '🔴';
          } else if (receivedHz > 60 && (receivedHz - appliedHz) > receivedHz * 0.1) {
            bottleneck = 'Heavy Motion Filtering';
            bottleneckDesc = 'Incoming updates are healthy but application rate is low.';
            bottleneckColor = '🟡';
          }
        }

        setMetrics({
          fps,
          frameTime,
          renderTime,
          updateTime,
          sensorHz: phoneSensorHz,
          sensorAge,
          orientationType,
          latestQuat,
          transport: webrtcTransportMode === 'webrtc' ? 'WebRTC' : (webrtcTransportMode === 'socketio' ? 'Socket.IO' : 'N/A'),
          webrtcChannelState,
          iceCandidateType,
          rtt,
          jitter,
          packetsSentSec: phoneSentHz,
          packetsReceivedSec: receivedHz,
          packetLoss,
          sentHz: phoneSentHz,
          receivedHz,
          appliedHz,
          motionDelay,
          webrtcConnectionState,
          webrtcIceState,
          webrtcDataChannelState,
          webrtcBufferedAmount,
          webrtcTransportMode,
          role,
          slot,
          roomCode,
          matchSeed,
          currentBall,
          gameMode,
          isReplica,
          batSpeed,
          ballSpeed,
          ping: rtt,
          drawCalls,
          triangles,
          textures,
          geometries,
          usedHeap,
          totalHeap,
          bottleneck,
          bottleneckDesc,
          bottleneckColor
        });
      } catch (err) {
        console.error("[DEBUG OVERLAY] Error in polling loop:", err);
      }
    }, 250);

    return () => {
      console.log("[DEBUG OVERLAY] Polling loop interval cleared.");
      clearInterval(interval);
    };
  }, [isVisible]);

  if (!isVisible) return null;

  // Helper function to return Status Icon based on metrics thresholds
  const getStatusIcon = (type, val) => {
    switch (type) {
      case 'fps':
        return val >= 60 ? '🟢' : val >= 45 ? '🟡' : '🔴';
      case 'frameTime':
        return val < 17 ? '🟢' : val <= 25 ? '🟡' : '🔴';
      case 'sensorHz':
        return val >= 90 ? '🟢' : val >= 60 ? '🟡' : '🔴';
      case 'sensorAge':
        return val < 15 ? '🟢' : val <= 40 ? '🟡' : '🔴';
      case 'rtt':
        return val < 30 ? '🟢' : val <= 60 ? '🟡' : '🔴';
      case 'jitter':
        return val < 5 ? '🟢' : val <= 15 ? '🟡' : '🔴';
      case 'packetLoss':
        return val === 0 ? '🟢' : val <= 3 ? '🟡' : '🔴';
      case 'motionDelay':
        return val < 30 ? '🟢' : val <= 50 ? '🟡' : '🔴';
      case 'appliedRate':
        if (metrics.sensorHz === 0) return '⚪';
        const diff = Math.abs(metrics.appliedHz - metrics.sensorHz);
        const percentDiff = (diff / metrics.sensorHz) * 100;
        return percentDiff < 10 ? '🟢' : percentDiff <= 30 ? '🟡' : '🔴';
      default:
    }
  };

  const isMobileDevice = typeof window !== 'undefined' && (
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) ||
    window.innerWidth < 768
  );
  if (isMobileDevice) {
    return (
      <div style={{
        position: 'fixed',
        top: '10px',
        right: '10px',
        zIndex: 10000,
        backgroundColor: 'rgba(0, 0, 0, 0.85)',
        color: '#ffffff',
        fontFamily: 'monospace',
        fontSize: '11px',
        padding: '12px',
        width: '260px',
        border: '1px solid #444',
        borderRadius: '4px',
        boxShadow: '0 0 10px rgba(0,0,0,0.5)',
        lineHeight: '1.4'
      }}>
        <div style={{ fontWeight: 'bold', color: '#ffcc00', marginBottom: '8px', textAlign: 'center' }}>PHONE CONTROLLER TELEMETRY</div>
        <div style={{ borderBottom: '1px solid #444', paddingBottom: '4px', marginBottom: '4px' }}>
          DeviceOrientation events/sec: {metrics.sensorHz}
        </div>
        <div style={{ color: '#ffcc00', textAlign: 'center', margin: '2px 0' }}>↓</div>
        <div style={{ borderBottom: '1px solid #444', paddingBottom: '4px', marginBottom: '4px' }}>
          Packets sent/sec: {metrics.sentHz}
        </div>
        <div style={{ color: '#ffcc00', textAlign: 'center', margin: '2px 0' }}>↓</div>
        <div style={{ borderBottom: '1px solid #444', paddingBottom: '4px', marginBottom: '4px' }}>
          Packets received/sec: {metrics.receivedHz}
        </div>
        <div style={{ color: '#ffcc00', textAlign: 'center', margin: '2px 0' }}>↓</div>
        <div>
          Bat applied/sec: {metrics.appliedHz}
        </div>
      </div>
    );
  }

  return (
    <div style={{
      position: 'fixed',
      top: '10px',
      right: '10px',
      zIndex: 10000,
      display: 'flex',
      gap: '10px',
      alignItems: 'flex-start'
    }}>
      <div style={{
        backgroundColor: 'rgba(0, 0, 0, 0.85)',
        color: '#ffffff',
        fontFamily: 'monospace',
        fontSize: '11px',
        padding: '12px',
        width: '320px',
        maxHeight: '95vh',
        overflowY: 'auto',
        border: '1px solid #444',
        borderRadius: '4px',
        boxShadow: '0 0 10px rgba(0,0,0,0.5)',
        lineHeight: '1.4'
      }}>
        <div>==============================</div>
      <div style={{ fontWeight: 'bold', textAlign: 'center' }}>SWING SPORTS DEBUG</div>
      <div>==============================</div>

      <div style={{ marginTop: '6px', fontWeight: 'bold', color: '#ffcc00' }}>PERFORMANCE</div>
      <div>{getStatusIcon('fps', metrics.fps)} FPS             {metrics.fps}</div>
      <div>{getStatusIcon('frameTime', metrics.frameTime)} Frame Time      {metrics.frameTime.toFixed(1)}ms</div>
      <div>⚪ Render Time      {metrics.renderTime.toFixed(1)}ms</div>
      <div>⚪ Update Time      {metrics.updateTime.toFixed(1)}ms</div>

      <div style={{ marginTop: '6px', fontWeight: 'bold', color: '#ffcc00' }}>NETWORK</div>
      <div>⚪ Transport        {metrics.transport}</div>
      <div>⚪ ICE Candidate    {metrics.iceCandidateType}</div>
      <div>{getStatusIcon('rtt', metrics.rtt)} RTT             {metrics.rtt}ms</div>
      <div>{getStatusIcon('jitter', metrics.jitter)} Jitter          {metrics.jitter.toFixed(1)}ms</div>
      <div>⚪ Packets Sent/s   {metrics.packetsSentSec}</div>
      <div>⚪ Packets Recv/s   {metrics.packetsReceivedSec}</div>
      <div>{getStatusIcon('packetLoss', metrics.packetLoss)} Packet Loss     {metrics.packetLoss}%</div>

      <div style={{ marginTop: '6px', fontWeight: 'bold', color: '#ffcc00' }}>SENSORS</div>
      <div>{getStatusIcon('sensorHz', metrics.sensorHz)} Sensor Hz       {metrics.sensorHz}</div>
      <div>{getStatusIcon('sensorAge', metrics.sensorAge)} Packet Age       {metrics.sensorAge}ms</div>
      <div>⚪ Orientation      {metrics.orientationType.substring(0, 16)}</div>
      <div style={{ fontSize: '10px' }}>⚪ Quaternion       {metrics.latestQuat}</div>

      <div style={{ marginTop: '6px', fontWeight: 'bold', color: '#ffcc00' }}>MOTION PIPELINE</div>
      <div>⚪ Sensor Hz        {metrics.sensorHz}</div>
      <div>⚪ Sent Hz          {metrics.sentHz}</div>
      <div>⚪ Received Hz      {metrics.receivedHz}</div>
      <div>{getStatusIcon('appliedRate')} Applied Hz       {metrics.appliedHz}</div>
      <div>{getStatusIcon('motionDelay', metrics.motionDelay)} Motion Delay     {metrics.motionDelay}ms</div>

      <div style={{ marginTop: '6px', fontWeight: 'bold', color: '#ffcc00' }}>WEBRTC</div>
      <div>⚪ Connection       {metrics.webrtcConnectionState}</div>
      <div>⚪ ICE State        {metrics.webrtcIceState}</div>
      <div>⚪ DataChannel      {metrics.webrtcDataChannelState}</div>
      <div>⚪ BufferedAmount   {metrics.webrtcBufferedAmount} B</div>

      <div style={{ marginTop: '6px', fontWeight: 'bold', color: '#ffcc00' }}>MULTIPLAYER</div>
      <div>⚪ Role             {metrics.role}</div>
      <div>⚪ Slot             {metrics.slot}</div>
      <div>⚪ Room Code        {metrics.roomCode}</div>
      <div>⚪ Match Seed       {metrics.matchSeed}</div>
      <div>⚪ Current Ball     {metrics.currentBall}</div>
      <div>⚪ Game Mode        {metrics.gameMode}</div>
      <div>⚪ Replica          {metrics.isReplica ? 'YES' : 'NO'}</div>

      <div style={{ marginTop: '6px', fontWeight: 'bold', color: '#ffcc00' }}>GAME</div>
      <div>⚪ Bat Speed        {metrics.batSpeed}</div>
      <div>⚪ Ball Speed       {metrics.ballSpeed}</div>
      <div>{getStatusIcon('rtt', metrics.ping)} Current Ping     {metrics.ping}ms</div>

      <div style={{ marginTop: '6px', fontWeight: 'bold', color: '#ffcc00' }}>THREE.JS</div>
      <div>⚪ Draw Calls       {metrics.drawCalls}</div>
      <div>⚪ Triangles        {metrics.triangles}</div>
      <div>⚪ Textures         {metrics.textures}</div>
      <div>⚪ Geometries       {metrics.geometries}</div>

      <div style={{ marginTop: '6px', fontWeight: 'bold', color: '#ffcc00' }}>MEMORY</div>
      <div>⚪ Used JS Heap     {metrics.usedHeap}</div>
      <div>⚪ Total JS Heap    {metrics.totalHeap}</div>

      <div style={{ marginTop: '10px' }}>==============================</div>
      <div style={{ fontWeight: 'bold', color: '#ffcc00' }}>SYSTEM STATUS</div>
      <div>
        {metrics.bottleneckColor} {metrics.bottleneck}
      </div>
      <div style={{ fontSize: '10px', color: '#ccc', fontStyle: 'italic', marginTop: '2px' }}>
        {metrics.bottleneckDesc}
      </div>
      <div>==============================</div>
      </div>

      {/* Side-by-side minimalist phone controller telemetry panel */}
      <div style={{
        backgroundColor: 'rgba(0, 0, 0, 0.85)',
        color: '#ffffff',
        fontFamily: 'monospace',
        fontSize: '11px',
        padding: '12px',
        width: '260px',
        border: '1px solid #444',
        borderRadius: '4px',
        boxShadow: '0 0 10px rgba(0,0,0,0.5)',
        lineHeight: '1.4'
      }}>
        <div style={{ fontWeight: 'bold', color: '#ffcc00', marginBottom: '8px', textAlign: 'center' }}>PHONE CONTROLLER TELEMETRY</div>
        <div style={{ borderBottom: '1px solid #444', paddingBottom: '4px', marginBottom: '4px' }}>
          DeviceOrientation events/sec: {metrics.sensorHz}
        </div>
        <div style={{ color: '#ffcc00', textAlign: 'center', margin: '2px 0' }}>↓</div>
        <div style={{ borderBottom: '1px solid #444', paddingBottom: '4px', marginBottom: '4px' }}>
          Packets sent/sec: {metrics.sentHz}
        </div>
        <div style={{ color: '#ffcc00', textAlign: 'center', margin: '2px 0' }}>↓</div>
        <div style={{ borderBottom: '1px solid #444', paddingBottom: '4px', marginBottom: '4px' }}>
          Packets received/sec: {metrics.receivedHz}
        </div>
        <div style={{ color: '#ffcc00', textAlign: 'center', margin: '2px 0' }}>↓</div>
        <div>
          Bat applied/sec: {metrics.appliedHz}
        </div>
      </div>
    </div>
  );
}

export default DebugOverlay;
