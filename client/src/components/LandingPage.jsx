import React, { useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';

function LandingPage({ onPlayNow, roomCode, pairingUrl, controllerConnected }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    const textToCopy = pairingUrl || 'https://swing.gg';
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(textToCopy)
        .then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        })
        .catch((err) => {
          console.error('Failed to copy text: ', err);
          fallbackCopy(textToCopy);
        });
    } else {
      fallbackCopy(textToCopy);
    }
  };

  const fallbackCopy = (text) => {
    const textArea = document.createElement("textarea");
    textArea.value = text;
    // Avoid scrolling to bottom
    textArea.style.top = "0";
    textArea.style.left = "0";
    textArea.style.position = "fixed";
    textArea.style.opacity = "0";
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();
    try {
      const successful = document.execCommand('copy');
      if (successful) {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } else {
        console.error('Fallback copy was unsuccessful');
      }
    } catch (err) {
      console.error('Fallback: Oops, unable to copy', err);
    }
    document.body.removeChild(textArea);
  };

  return (
    <div className="pairing-container">
      
      {/* HEADER / NAVIGATION BAR */}
      <nav className="nav" id="top" aria-label="Main" style={{ position: 'fixed', top: '16px' }}>
        <a className="logo" href="/" aria-label="Swing Sports home">
          <span className="l1">S</span>
          <span className="l2">w</span>
          <span className="l3">i</span>
          <span className="l4">n</span>
          <span className="l5">g</span>
          <span className="l6">&nbsp;</span>
          <span className="l7">S</span>
          <span className="l1">p</span>
          <span className="l2">o</span>
          <span className="l3">r</span>
          <span className="l4">t</span>
          <span className="l5">s</span>
        </a>
        <a href="/" className="nav-link nl-cricket">Home</a>
        <a href="#faq" className="nav-link nl-cricket">FAQ</a>
        <a href="https://discord.gg" target="_blank" rel="noreferrer" className="nav-link nl-cricket">Discord</a>
      </nav>

      {/* MAIN HERO CONTENT */}
      <main className="menu-content-wrapper" style={{ maxWidth: '1140px', marginTop: '100px', alignItems: 'stretch' }}>
        
        {/* Left Column: Spacious Info Box */}
        <div className="menu-sidebar" style={{ flex: 1 }}>
          <div className="pairing-card-left p-8 flex flex-col gap-6" style={{ height: '100%', justifyContent: 'space-evenly' }}>
            <h2 style={{ fontSize: '2rem', color: 'var(--ink)', margin: 0 }}>
              Your phone is the bat. Open and swing!
            </h2>

            {/* Step 1 */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-4">
                <div className="pairing-step-num" style={{ backgroundColor: 'var(--purple)' }}>1</div>
                <h3 style={{ fontSize: '1.25rem', color: 'var(--ink)', margin: 0 }}>
                  CONNECT YOUR PHONE
                </h3>
              </div>
              <div style={{ paddingLeft: '3.75rem' }}>
                <p className="text-sm font-semibold leading-relaxed m-0" style={{ color: '#475569' }}>
                  Scan the QR code with your phone. (No app install needed, it runs completely in the browser)
                </p>
              </div>
            </div>

            {/* Step 2 */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-4">
                <div className="pairing-step-num" style={{ backgroundColor: 'var(--coral)' }}>2</div>
                <h3 style={{ fontSize: '1.25rem', color: 'var(--ink)', margin: 0 }}>
                  CALIBRATE & SWING
                </h3>
              </div>
              <div style={{ paddingLeft: '3.75rem' }}>
                <p className="text-sm font-semibold leading-relaxed m-0" style={{ color: '#475569' }}>
                  Once connected, hold your phone like a bat handle and swing at the deliveries!
                </p>
              </div>
            </div>


            <button
              id="play-now-btn"
              onClick={onPlayNow}
              style={{
                width: '100%',
                fontFamily: "'Baloo 2', sans-serif",
                fontWeight: '800',
                fontSize: '1.25rem',
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
                backgroundColor: 'var(--coral)',
                color: 'var(--ink)',
                border: '3px solid var(--ink)',
                borderRadius: '999px',
                padding: '14px 28px',
                boxShadow: '0 6px 0 var(--ink)',
                cursor: 'pointer',
                transition: 'transform 0.15s, box-shadow 0.15s',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.transform = 'translateY(-3px)';
                e.currentTarget.style.boxShadow = '0 9px 0 var(--ink)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = 'none';
                e.currentTarget.style.boxShadow = '0 6px 0 var(--ink)';
              }}
              onMouseDown={(e) => {
                e.currentTarget.style.transform = 'translateY(3px)';
                e.currentTarget.style.boxShadow = '0 2px 0 var(--ink)';
              }}
              onMouseUp={(e) => {
                e.currentTarget.style.transform = 'translateY(-3px)';
                e.currentTarget.style.boxShadow = '0 9px 0 var(--ink)';
              }}
            >
              Play Now
            </button>
          </div>
        </div>

        {/* Right Column: QR Scanner & Status */}
        <div className="menu-sidebar" style={{ flex: 1 }}>
          <div className="pairing-card-right p-8 flex flex-col items-center justify-end gap-6" style={{ height: '100%' }}>
            
            <div className="text-center w-full">
              <h2 style={{ color: 'var(--ink)', fontSize: '1.5rem', margin: 0 }}>
                SCAN TO PAIR
              </h2>
              <div className="font-mono font-bold mt-1 uppercase tracking-widest" style={{ color: 'var(--coral)', fontSize: '1.1rem' }}>
                SESSION ID: {roomCode || '77-BETA-PRIME'}
              </div>
            </div>

            {/* Glow Frame */}
            <div className="swing-qr-glow-frame flex items-center justify-center py-4 px-6 my-2" style={{ border: '3px solid var(--ink)', borderRadius: '16px', backgroundColor: '#ffffff' }}>
              <div className="bg-white p-2 rounded">
                <QRCodeCanvas 
                  value={pairingUrl || 'https://swing.gg'} 
                  size={160} 
                  bgColor="#ffffff" 
                  fgColor="#000000" 
                />
              </div>
            </div>

            {/* Copy Link Widget */}
            <div className="pairing-input-widget" style={{ gap: '12px', marginBottom: '8px' }}>
              <span className="font-mono select-all flex-1 text-xs break-all text-left leading-normal" style={{ color: 'var(--ink)', fontWeight: 'bold' }} title={pairingUrl}>
                {pairingUrl || 'https://swing.gg'}
              </span>
              <button 
                onClick={handleCopy}
                className="pairing-copy-btn"
                style={{
                  backgroundColor: 'var(--purple)',
                  color: '#ffffff',
                  border: '2.5px solid var(--ink)',
                  borderRadius: '999px',
                  padding: '6px 14px',
                  fontFamily: "'Baloo 2', sans-serif",
                  fontWeight: '800',
                  fontSize: '0.75rem',
                  textTransform: 'uppercase',
                  cursor: 'pointer',
                  boxShadow: '0 3px 0 var(--ink)',
                  transition: 'transform 0.1s, box-shadow 0.1s',
                  flexShrink: 0
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.transform = 'translateY(-1px)';
                  e.currentTarget.style.boxShadow = '0 4px 0 var(--ink)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.transform = 'none';
                  e.currentTarget.style.boxShadow = '0 3px 0 var(--ink)';
                }}
                onMouseDown={(e) => {
                  e.currentTarget.style.transform = 'translateY(2px)';
                  e.currentTarget.style.boxShadow = '0 1px 0 var(--ink)';
                }}
                onMouseUp={(e) => {
                  e.currentTarget.style.transform = 'translateY(-1px)';
                  e.currentTarget.style.boxShadow = '0 4px 0 var(--ink)';
                }}
              >
                {copied ? 'Copied!' : 'Copy'}
              </button>
            </div>

            <div className="text-center mt-2">
              <span className="text-xs italic font-semibold" style={{ color: '#64748b' }}>
                Hit a bug? Let me know on <a href="https://discord.gg" target="_blank" rel="noreferrer" className="underline font-bold" style={{ color: 'var(--ink)' }}>Discord</a>
              </span>
            </div>
          </div>
        </div>

      </main>

      {/* FAQ SECTION */}
      <section id="faq" className="w-full max-w-6xl mx-auto px-6 py-12 mb-16">
        <div className="pairing-card-left p-8 md:p-12">
          
          <h2 style={{ fontSize: '2.5rem', textAlign: 'center', marginBottom: '2.5rem', color: 'var(--ink)', textShadow: '0 3px 0 rgba(45,36,64,0.15)' }}>
            FAQ's
          </h2>
          
          <div className="grid md:grid-cols-2 gap-6 items-stretch">
            
            {/* FAQ 1 */}
            <div className="bg-white border-2 border-black p-5 rounded-xl shadow-[4px_4px_0px_#2d2440] flex flex-col justify-between">
              <div>
                <h3 style={{ fontSize: '1.15rem', color: 'var(--purple)', marginBottom: '0.5rem' }}>Do I need VR or a special controller?</h3>
                <p className="text-xs font-bold leading-relaxed" style={{ color: '#475569' }}>
                  No. Just the phone in your hand and the computer screen in front of you.
                </p>
              </div>
            </div>

            {/* FAQ 2 */}
            <div className="bg-white border-2 border-black p-5 rounded-xl shadow-[4px_4px_0px_#2d2440] flex flex-col justify-between">
              <div>
                <h3 style={{ fontSize: '1.15rem', color: 'var(--purple)', marginBottom: '0.5rem' }}>Do I need to install an app or make an account?</h3>
                <p className="text-xs font-bold leading-relaxed" style={{ color: '#475569' }}>
                  No. You don't have to download anything or sign up. It runs completely inside your phone and laptop web browsers.
                </p>
              </div>
            </div>

            {/* FAQ 3 */}
            <div className="bg-white border-2 border-black p-5 rounded-xl shadow-[4px_4px_0px_#2d2440] flex flex-col justify-between">
              <div>
                <h3 style={{ fontSize: '1.15rem', color: 'var(--purple)', marginBottom: '0.5rem' }}>How does it know I'm swinging?</h3>
                <p className="text-xs font-bold leading-relaxed" style={{ color: '#475569' }}>
                  Your phone has built-in motion sensors. When you scan the QR code, the laptop reads those angles in real-time.
                </p>
              </div>
            </div>

            {/* FAQ 4 */}
            <div className="bg-white border-2 border-black p-5 rounded-xl shadow-[4px_4px_0px_#2d2440] flex flex-col justify-between">
              <div>
                <h3 style={{ fontSize: '1.15rem', color: 'var(--purple)', marginBottom: '0.5rem' }}>Am I going to drop my phone?</h3>
                <p className="text-xs font-bold leading-relaxed" style={{ color: '#475569' }}>
                  Hopefully not! Hold onto your phone tight. Stand a few steps back from your screen so you have room to swing.
                </p>
              </div>
            </div>

          </div>
        </div>
      </section>

    </div>
  );
}

export default LandingPage;
