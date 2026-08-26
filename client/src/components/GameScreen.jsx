import React, { useState, useEffect, useRef } from 'react';
import ReactDOM from 'react-dom';
import { io } from 'socket.io-client';
import { QRCodeCanvas } from 'qrcode.react';
import { CricketGame } from '../game/CricketGame';
import * as THREE from 'three';
import { supabase } from '../lib/supabaseClient';
import { soundManager } from '../utils/soundEffects';
import { trackEvent } from '../utils/analytics';
import { log, setSocketForLogging, updateDebugState } from '../utils/logger';
import filter from 'leo-profanity';
import html2canvas from 'html2canvas';
import MonthlyLeaderboard from './MonthlyLeaderboard';
import { isCrazyGames, getCrazyGamesFallbackUrl } from '../config';

// Seeded PRNG generator using a basic hashing function and LCG-like calculation
function seededRandom(seedStr) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h = Math.imul(h ^ seedStr.charCodeAt(i), 16777619);
  }
  h += 5122026;
  return function() {
    let t = h += 0x6D2B79F5;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const downloadScorecard = async (id, filename) => {
  const element = document.getElementById(id);
  if (!element) return;
  try {
    // Hide all buttons before capture
    const buttons = element.querySelectorAll('button');
    buttons.forEach(btn => { btn.dataset.prevDisplay = btn.style.display; btn.style.display = 'none'; });

    const canvas = await html2canvas(element, {
      useCORS: true,
      backgroundColor: '#f7f5f0',
      scale: 2
    });

    // Restore buttons
    buttons.forEach(btn => { btn.style.display = btn.dataset.prevDisplay || ''; delete btn.dataset.prevDisplay; });

    const link = document.createElement('a');
    link.download = filename || 'scorecard.png';
    link.href = canvas.toDataURL('image/png');
    link.click();
  } catch (e) {
    console.error("Failed to capture scorecard:", e);
  }
};

const BOWLERS = {
  FAST: {
    nameType: "FAST BOWLER",
    names: ["M. SPARK", "P. CUMMONS", "J. BOOMRAH", "S. BRODER", "J. ARCHON", "M. WOODS", "K. RABADO", "M. SHAMIR"],
    deliveries: {
      STOCK: {
        speedMin: 115,
        speedMax: 130,
        lengths: ['good'],
        lines: ['outside-off'],
        movements: ['none', 'seam-off']
      },
      VARIATION: {
        speedMin: 120,
        speedMax: 140,
        lengths: ['full'],
        lines: ['off'],
        movements: ['inswing', 'outswing']
      },
      SURPRISE: {
        speedMin: 130,
        speedMax: 145,
        lengths: ['bouncer', 'yorker'],
        lines: ['middle'],
        movements: ['none']
      }
    }
  },
  MEDIUM_FAST: {
    nameType: "MEDIUM-FAST",
    names: ["H. PANDER", "C. WOAKS", "M. MARSHALL", "J. HOLDERN", "T. SOUTHIE", "B. STOKER", "S. CURRON", "K. JAMESTON"],
    deliveries: {
      STOCK: {
        speedMin: 90,
        speedMax: 105,
        lengths: ['good'],
        lines: ['off'],
        movements: ['seam-off']
      },
      VARIATION: {
        speedMin: 100,
        speedMax: 110,
        lengths: ['full'],
        lines: ['middle'],
        movements: ['inswing', 'outswing']
      },
      SURPRISE: {
        speedMin: 105,
        speedMax: 115,
        lengths: ['short'],
        lines: ['leg'],
        movements: ['none']
      }
    }
  },
  SPINNER: {
    nameType: "SPINNER",
    names: ["R. ASHWINN", "R. KHANN", "N. LYONS", "A. ZAMBER", "Y. CHAHAR", "M. ALIQ", "K. YADOV"],
    deliveries: {
      STOCK: {
        speedMin: 70,
        speedMax: 80,
        lengths: ['good'],
        lines: ['off'],
        movements: ['main']
      },
      VARIATION: {
        speedMin: 80,
        speedMax: 85,
        lengths: ['full'],
        lines: ['middle'],
        movements: ['main']
      },
      SURPRISE: {
        speedMin: 85,
        speedMax: 100,
        lengths: ['good'],
        lines: ['middle'],
        movements: ['none']
      }
    }
  },
  INDIVIDUALS: {
    "M. SPARK": {
      classKey: "FAST",
      traits: { discipline: 0.80, aggression: 0.95, deception: 0.60, variation: 0.40 },
      signatureDeliveries: [
        { name: "Fast Yorker", when: ["after_boundary", "last_ball_over"], weight: 0.50, line: 'middle', length: 'yorker', movement: 'none' }
      ],
      skill: { accuracy: 0.88, paceMin: 130, paceMax: 142 }
    },
    "P. CUMMONS": {
      classKey: "FAST",
      traits: { discipline: 0.98, aggression: 0.82, deception: 0.70, variation: 0.50 },
      signatureDeliveries: [
        { name: "Late Seam Cutter", when: ["sets_up_batters"], weight: 0.45, line: 'outside-off', length: 'good', movement: 'seam-off' }
      ],
      skill: { accuracy: 0.95, paceMin: 125, paceMax: 136 }
    },
    "J. BOOMRAH": {
      classKey: "FAST",
      traits: { discipline: 0.95, aggression: 0.90, deception: 0.88, variation: 0.65 },
      signatureDeliveries: [
        { name: "Inswinging Yorker", when: ["after_boundary", "last_ball_over"], weight: 0.45, line: 'middle', length: 'yorker', movement: 'inswing' },
        { name: "Slower Ball", when: ["death", "changes_pace"], weight: 0.35, line: 'off', length: 'good', movement: 'none', speedFactor: 0.80 },
        { name: "Bouncer", when: ["after_boundary"], weight: 0.30, line: 'middle', length: 'bouncer', movement: 'none' }
      ],
      skill: { accuracy: 0.93, paceMin: 128, paceMax: 138 }
    },
    "S. BRODER": {
      classKey: "FAST",
      traits: { discipline: 0.94, aggression: 0.85, deception: 0.75, variation: 0.45 },
      signatureDeliveries: [
        { name: "Outswing Corridor", when: ["sets_up_batters"], weight: 0.45, line: 'outside-off', length: 'good', movement: 'outswing' }
      ],
      skill: { accuracy: 0.92, paceMin: 123, paceMax: 134 }
    },
    "J. ARCHON": {
      classKey: "FAST",
      traits: { discipline: 0.85, aggression: 0.93, deception: 0.70, variation: 0.55 },
      signatureDeliveries: [
        { name: "Express Bouncer", when: ["after_boundary"], weight: 0.40, line: 'middle', length: 'bouncer', movement: 'none' },
        { name: "Inswinging Yorker", when: ["last_ball_over"], weight: 0.35, line: 'middle', length: 'yorker', movement: 'inswing' }
      ],
      skill: { accuracy: 0.90, paceMin: 128, paceMax: 140 }
    },
    "M. WOODS": {
      classKey: "FAST",
      traits: { discipline: 0.75, aggression: 0.96, deception: 0.60, variation: 0.35 },
      signatureDeliveries: [
        { name: "Raw Pace Yorker", when: ["after_boundary"], weight: 0.50, line: 'middle', length: 'yorker', movement: 'none' },
        { name: "Express Bouncer", when: ["last_ball_over"], weight: 0.40, line: 'middle', length: 'bouncer', movement: 'none' }
      ],
      skill: { accuracy: 0.85, paceMin: 132, paceMax: 144 }
    },
    "K. RABADO": {
      classKey: "FAST",
      traits: { discipline: 0.88, aggression: 0.92, deception: 0.78, variation: 0.50 },
      signatureDeliveries: [
        { name: "Stump Attacker", when: ["after_boundary", "sets_up_batters"], weight: 0.45, line: 'off', length: 'good', movement: 'seam-off' }
      ],
      skill: { accuracy: 0.90, paceMin: 128, paceMax: 140 }
    },
    "M. SHAMIR": {
      classKey: "FAST",
      traits: { discipline: 0.95, aggression: 0.88, deception: 0.82, variation: 0.48 },
      signatureDeliveries: [
        { name: "Upright Seam Cutter", when: ["sets_up_batters"], weight: 0.50, line: 'off', length: 'good', movement: 'seam-off' }
      ],
      skill: { accuracy: 0.94, paceMin: 124, paceMax: 135 }
    },
    "H. PANDER": {
      classKey: "MEDIUM_FAST",
      traits: { discipline: 0.80, aggression: 0.85, deception: 0.82, variation: 0.70 },
      signatureDeliveries: [
        { name: "Off-Cutter", when: ["changes_pace"], weight: 0.45, line: 'outside-off', length: 'good', movement: 'seam-off', speedFactor: 0.85 },
        { name: "Slower Yorker", when: ["death", "last_ball_over"], weight: 0.35, line: 'middle', length: 'yorker', movement: 'none', speedFactor: 0.80 }
      ],
      skill: { accuracy: 0.87, paceMin: 108, paceMax: 122 }
    },
    "C. WOAKS": {
      classKey: "MEDIUM_FAST",
      traits: { discipline: 0.98, aggression: 0.70, deception: 0.75, variation: 0.50 },
      signatureDeliveries: [
        { name: "Relentless Outswing", when: ["sets_up_batters"], weight: 0.50, line: 'outside-off', length: 'good', movement: 'outswing' }
      ],
      skill: { accuracy: 0.96, paceMin: 110, paceMax: 124 }
    },
    "M. MARSHALL": {
      classKey: "MEDIUM_FAST",
      traits: { discipline: 0.85, aggression: 0.88, deception: 0.70, variation: 0.55 },
      signatureDeliveries: [
        { name: "Back of Length Deck Hit", when: ["after_boundary"], weight: 0.45, line: 'off', length: 'short', movement: 'none' }
      ],
      skill: { accuracy: 0.88, paceMin: 112, paceMax: 126 }
    },
    "J. HOLDERN": {
      classKey: "MEDIUM_FAST",
      traits: { discipline: 0.92, aggression: 0.75, deception: 0.78, variation: 0.60 },
      signatureDeliveries: [
        { name: "Tall Bounce Good Length", when: ["sets_up_batters"], weight: 0.45, line: 'off', length: 'good', movement: 'none', bounceBoost: 1.15 }
      ],
      skill: { accuracy: 0.91, paceMin: 106, paceMax: 120 }
    },
    "T. SOUTHIE": {
      classKey: "MEDIUM_FAST",
      traits: { discipline: 0.90, aggression: 0.80, deception: 0.85, variation: 0.65 },
      signatureDeliveries: [
        { name: "Outswing Slasher", when: ["sets_up_batters"], weight: 0.45, line: 'outside-off', length: 'good', movement: 'outswing' },
        { name: "Seaming Yorker", when: ["last_ball_over"], weight: 0.35, line: 'middle', length: 'yorker', movement: 'seam-off' }
      ],
      skill: { accuracy: 0.92, paceMin: 108, paceMax: 122 }
    },
    "B. STOKER": {
      classKey: "MEDIUM_FAST",
      traits: { discipline: 0.80, aggression: 0.94, deception: 0.70, variation: 0.60 },
      signatureDeliveries: [
        { name: "Body Bouncer", when: ["after_boundary"], weight: 0.50, line: 'leg', length: 'bouncer', movement: 'none' }
      ],
      skill: { accuracy: 0.86, paceMin: 114, paceMax: 128 }
    },
    "S. CURRON": {
      classKey: "MEDIUM_FAST",
      traits: { discipline: 0.88, aggression: 0.82, deception: 0.85, variation: 0.72 },
      signatureDeliveries: [
        { name: "Left-Arm Cutter", when: ["changes_pace"], weight: 0.40, line: 'outside-off', length: 'good', movement: 'seam-off' },
        { name: "Inswing Full", when: ["sets_up_batters"], weight: 0.35, line: 'middle', length: 'full', movement: 'inswing' }
      ],
      skill: { accuracy: 0.89, paceMin: 105, paceMax: 118 }
    },
    "K. JAMESTON": {
      classKey: "MEDIUM_FAST",
      traits: { discipline: 0.92, aggression: 0.78, deception: 0.75, variation: 0.50 },
      signatureDeliveries: [
        { name: "Tall Steep Bouncer", when: ["after_boundary"], weight: 0.45, line: 'middle', length: 'bouncer', movement: 'none', bounceBoost: 1.15 }
      ],
      skill: { accuracy: 0.91, paceMin: 110, paceMax: 124 }
    },
    "R. ASHWINN": {
      classKey: "SPINNER",
      traits: { discipline: 0.98, aggression: 0.45, deception: 0.95, variation: 0.85 },
      signatureDeliveries: [
        { name: "Arm Ball", when: ["sets_up_batters"], weight: 0.50, line: 'off', length: 'good', movement: 'none' },
        { name: "Carrom Ball", when: ["surprise_spin"], weight: 0.30, line: 'middle', length: 'good', movement: 'leg-spin' }
      ],
      skill: { accuracy: 0.95, paceMin: 74, paceMax: 86 }
    },
    "R. KHANN": {
      classKey: "SPINNER",
      traits: { discipline: 0.85, aggression: 0.95, deception: 0.92, variation: 0.80 },
      signatureDeliveries: [
        { name: "Attacking Googly", when: ["after_boundary"], weight: 0.45, line: 'middle', length: 'good', movement: 'off-spin' },
        { name: "Fast Leg-Spin", when: ["sets_up_batters"], weight: 0.40, line: 'off', length: 'good', movement: 'leg-spin', speedFactor: 1.10 }
      ],
      skill: { accuracy: 0.90, paceMin: 80, paceMax: 95 }
    },
    "N. LYONS": {
      classKey: "SPINNER",
      traits: { discipline: 0.99, aggression: 0.60, deception: 0.80, variation: 0.50 },
      signatureDeliveries: [
        { name: "Over-Spin Good Length", when: ["sets_up_batters"], weight: 0.50, line: 'off', length: 'good', movement: 'off-spin' }
      ],
      skill: { accuracy: 0.97, paceMin: 76, paceMax: 88 }
    },
    "A. ZAMBER": {
      classKey: "SPINNER",
      traits: { discipline: 0.90, aggression: 0.75, deception: 0.85, variation: 0.70 },
      signatureDeliveries: [
        { name: "Flat Slider", when: ["changes_pace"], weight: 0.45, line: 'off', length: 'good', movement: 'none', speedFactor: 1.08 }
      ],
      skill: { accuracy: 0.92, paceMin: 82, paceMax: 96 }
    },
    "Y. CHAHAR": {
      classKey: "SPINNER",
      traits: { discipline: 0.88, aggression: 0.70, deception: 0.90, variation: 0.75 },
      signatureDeliveries: [
        { name: "Flighted Off-Spin", when: ["sets_up_batters"], weight: 0.45, line: 'outside-off', length: 'full', movement: 'off-spin', speedFactor: 0.90 }
      ],
      skill: { accuracy: 0.91, paceMin: 70, paceMax: 82 }
    },
    "M. ALIQ": {
      classKey: "SPINNER",
      traits: { discipline: 0.82, aggression: 0.80, deception: 0.85, variation: 0.78 },
      signatureDeliveries: [
        { name: "Slower Off-Spinner", when: ["changes_pace"], weight: 0.40, line: 'off', length: 'good', movement: 'off-spin', speedFactor: 0.85 }
      ],
      skill: { accuracy: 0.86, paceMin: 75, paceMax: 88 }
    },
    "K. YADOV": {
      classKey: "SPINNER",
      traits: { discipline: 0.88, aggression: 0.82, deception: 0.93, variation: 0.82 },
      signatureDeliveries: [
        { name: "Chinaman Googly", when: ["surprise_spin"], weight: 0.45, line: 'middle', length: 'good', movement: 'off-spin' },
        { name: "Looping Spin", when: ["sets_up_batters"], weight: 0.35, line: 'off', length: 'full', movement: 'leg-spin', speedFactor: 0.90 }
      ],
      skill: { accuracy: 0.91, paceMin: 72, paceMax: 84 }
    }
  }
};

const RISK_COSTS = {
  good: 10,
  full: 15,
  slower_ball: 20,
  bouncer: 20,
  yorker: 25,
  wide_yorker: 30
};

const OVER_PLANS = {
  ATTACK_OFF_STUMP: { bias: { lines: { 'outside-off': 0.20, off: 0.10 } } },
  SHORT_BALL_PRESSURE: { bias: { lengths: { bouncer: 0.25, short: 0.15 } } },
  SPIN_TRAP: { bias: { lines: { middle: 0.15, off: 0.10 } } },
  DEFENSIVE_CONTAINMENT: { bias: { lengths: { good: 0.20 }, lines: { 'outside-off': 0.15 } } }
};

const getBowlerForOver = (overIndex, seed, prevBowlerClass = null) => {
  const rng = seededRandom(seed + "_over_" + overIndex);
  let classes = ['FAST', 'MEDIUM_FAST', 'SPINNER'];
  if (overIndex === 0) {
    classes = ['MEDIUM_FAST'];
  }
  // No-repeat rule: exclude previous over's bowler class for more variety
  const availableClasses = prevBowlerClass ? classes.filter(c => c !== prevBowlerClass) : classes;
  const bowlerClass = availableClasses[Math.floor(rng() * availableClasses.length)] || 'MEDIUM_FAST';
  const classData = BOWLERS[bowlerClass];
  
  const nameIndex = Math.floor(rng() * classData.names.length);
  const name = classData.names[nameIndex];
  
  const bowler = {
    name,
    type: classData.nameType,
    classKey: bowlerClass
  };

  if (bowlerClass === 'SPINNER') {
    bowler.mainSpinType = nameIndex % 2 === 0 ? 'off-spin' : 'leg-spin';
  }

  return bowler;
};

const selectDeliverySpec = (overIndex, subIndex, seed, bowlerName, bowlerProfile, overPlanKey, rng, recentLinesLengths, overCounts, riskBudget, memory = null) => {
  if (overIndex === 0) {
    return {
      speed: Math.round((bowlerProfile.skill.paceMin + bowlerProfile.skill.paceMax) / 2),
      length: (subIndex % 2 === 0) ? 'good' : 'full',
      line: 'middle',
      movement: 'none'
    };
  }

  const overPlan = OVER_PLANS[overPlanKey];
  const classKey = bowlerProfile.classKey;

  // Enumerate standard combinations
  const lines = ['outside-off', 'off', 'middle', 'leg'];
  const lengths = ['good', 'full', 'yorker', 'bouncer'];
  let movements = ['none'];
  if (classKey === 'FAST' || classKey === 'MEDIUM_FAST') {
    movements = ['none', 'inswing', 'outswing', 'seam-off', 'seam-leg'];
  } else {
    const mainSpin = (bowlerName.charCodeAt(0) % 2 === 0) ? 'off-spin' : 'leg-spin';
    movements = ['none', mainSpin];
  }

  const candidates = [];
  
  // 1. Build signature delivery candidates if applicable
  const signatureMatches = [];
  if (bowlerProfile.signatureDeliveries) {
    bowlerProfile.signatureDeliveries.forEach(sig => {
      let match = false;
      if (sig.when.includes("changes_pace")) match = true;
      if (subIndex === 5 && sig.when.includes("last_ball_over")) match = true;
      if (match) {
        signatureMatches.push(sig);
      }
    });
  }

  // Enumerate all line-length-movement options
  lines.forEach(line => {
    lengths.forEach(length => {
      movements.forEach(movement => {
        // Spinners don't bowl bouncers
        if (classKey === 'SPINNER' && length === 'bouncer') return;

        let linePref = bowlerProfile.lines && bowlerProfile.lines[line];
        if (typeof linePref === 'undefined') {
          if (classKey === 'FAST') {
            const defaults = { 'outside-off': 35, off: 35, middle: 20, leg: 10 };
            linePref = defaults[line] || 25;
          } else if (classKey === 'MEDIUM_FAST') {
            const defaults = { 'outside-off': 20, off: 40, middle: 30, leg: 10 };
            linePref = defaults[line] || 25;
          } else {
            const defaults = { 'outside-off': 15, off: 35, middle: 40, leg: 10 };
            linePref = defaults[line] || 25;
          }
        }

        let lengthPref = bowlerProfile.lengths && bowlerProfile.lengths[length];
        if (typeof lengthPref === 'undefined') {
          if (classKey === 'FAST') {
            const defaults = { good: 45, short: 20, yorker: 15, full: 20 };
            lengthPref = defaults[length] || 25;
          } else if (classKey === 'MEDIUM_FAST') {
            const defaults = { good: 50, short: 15, yorker: 15, full: 20 };
            lengthPref = defaults[length] || 25;
          } else {
            const defaults = { good: 65, short: 10, yorker: 5, full: 20 };
            lengthPref = defaults[length] || 25;
          }
        }

        let weight = (linePref * 0.5) + (lengthPref * 0.5);

        // Boundary hit stumps bias: increase chance of stumps (middle/off lines)
        if (memory && memory.boundaryHitStreak) {
          if (line === 'middle' || line === 'off') {
            weight += 35;
          }
        }

        // Over Plan bias (+20% probability boost)
        if (overPlan && overPlan.bias) {
          if (overPlan.bias.lines && overPlan.bias.lines[line]) {
            weight += overPlan.bias.lines[line] * 100;
          }
          if (overPlan.bias.lengths && overPlan.bias.lengths[length]) {
            weight += overPlan.bias.lengths[length] * 100;
          }
        }

        // 10% frequency boost to target directly on the stumps
        if (line === 'middle' || line === 'off') {
          weight *= 1.10;
        }

        // Soft Cooldown (80% penalty if exact line+length used in last 2 balls)
        const recentlyUsed = recentLinesLengths.slice(-2).some(p => p.line === line && p.length === length);
        if (recentlyUsed) {
          weight *= 0.20;
        }

        // Same-line repeat penalty: if this line appeared 2+ times in last 3 balls, penalise
        // This prevents the bowler from bowling down the same corridor all over
        const recentLineRepeat = recentLinesLengths.slice(-3).filter(p => p.line === line).length >= 2;
        if (recentLineRepeat) {
          weight *= 0.40;
        }

        // Over Balance Penalties
        if (length === 'bouncer' && overCounts.bouncer >= 2) {
          weight *= 0.10;
        }
        if (length === 'yorker' && overCounts.yorker >= 2) {
          weight *= 0.10;
        }
        if (movement !== 'none' && overCounts.slower_ball >= 3) {
          weight *= 0.10;
        }

        // Risk Budget Constraints
        const cost = RISK_COSTS[length] || 10;
        if (cost > riskBudget) {
          weight *= 0.05; // heavily penalize if above budget
        }

        candidates.push({
          line,
          length,
          movement,
          weight: Math.max(0.1, weight)
        });
      });
    });
  });

  // Add matching signatures to candidates list
  signatureMatches.forEach(sig => {
    candidates.push({
      line: sig.line,
      length: sig.length,
      movement: sig.movement,
      weight: sig.weight * 100, // high priority
      isSignature: true,
      speedFactor: sig.speedFactor || 1.0
    });
  });

  // Softmax-style selection with temperature T = 1.5
  // Higher temperature = wider, more varied distribution across delivery types
  let maxWeight = 0;
  candidates.forEach(c => { if (c.weight > maxWeight) maxWeight = c.weight; });
  
  let expSum = 0;
  const expWeights = candidates.map(c => {
    const wNorm = c.weight / maxWeight; // normalize between 0 and 1
    const val = Math.exp(wNorm / 1.5); // T = 1.5 (was 0.5 — caused winner-take-all clustering)
    expSum += val;
    return val;
  });

  // Weighted random select
  let roll = rng() * expSum;
  let selected = candidates[0];
  for (let i = 0; i < candidates.length; i++) {
    roll -= expWeights[i];
    if (roll <= 0) {
      selected = candidates[i];
      break;
    }
  }

  // Calculate speed based on bowler speed range
  let speed = bowlerProfile.skill.paceMin + rng() * (bowlerProfile.skill.paceMax - bowlerProfile.skill.paceMin);
  if (selected.speedFactor) {
    speed *= selected.speedFactor;
  }
  // Exclude FAST class from +10km/h boost
  if (classKey !== 'FAST') {
    speed += 10.0;
  }

  return {
    line: selected.line,
    length: selected.length,
    movement: selected.movement,
    speed
  };
};

const getBallParams = (overIndex, ballIndex, seed, bowlerName, gameInstance = null, memory = null) => {
  const bowlerProfile = BOWLERS.INDIVIDUALS[bowlerName];
  if (!bowlerProfile) {
    return {
      speed: 130, length: 'good', line: 'off', movement: 'none', // Reset fallback to 130 (fast bowler type fallback)
      speedOffset: 0, lineOffset: 0, lengthOffset: 0,
      rngVal1: 0.5, rngVal2: 0.5, rngVal3: 0.5
    };
  }

  const subIndex = ballIndex % 6;
  const rng = seededRandom(seed + "_over_" + overIndex + "_ball_" + subIndex);

  // Reconstruct over plan & plan key deterministically
  const planRng = seededRandom(seed + "_over_" + overIndex + "_plan");
  const planKeys = Object.keys(OVER_PLANS);
  const currentOverPlan = planKeys[Math.floor(planRng() * planKeys.length)];

  // Reconstruct memory for previous balls in the same over
  let riskBudget = 100;
  const overCounts = { yorker: 0, bouncer: 0, slower_ball: 0, stock: 0 };
  const recentLinesLengths = [];

  for (let i = 0; i < subIndex; i++) {
    const prevRng = seededRandom(seed + "_over_" + overIndex + "_ball_" + i);
    // Pass null for memory here — the reconstruction must be deterministic (seed-only).
    // Passing live bowlerMemoryRef would make it non-deterministic and cause desync
    // between two clients with different game histories.
    const prevSelection = selectDeliverySpec(overIndex, i, seed, bowlerName, bowlerProfile, currentOverPlan, prevRng, recentLinesLengths, overCounts, riskBudget, null);
    
    const cost = RISK_COSTS[prevSelection.length] || 10;
    riskBudget -= cost;
    if (prevSelection.length === 'yorker') overCounts.yorker++;
    else if (prevSelection.length === 'bouncer') overCounts.bouncer++;
    else if (prevSelection.movement !== 'none') overCounts.slower_ball++;
    else overCounts.stock++;

    recentLinesLengths.push({ line: prevSelection.line, length: prevSelection.length });
    if (recentLinesLengths.length > 3) recentLinesLengths.shift();
  }

  // Choose the delivery for the current ball
  const selection = selectDeliverySpec(overIndex, subIndex, seed, bowlerName, bowlerProfile, currentOverPlan, rng, recentLinesLengths, overCounts, riskBudget, memory);

  if (overIndex === 0 && gameInstance?.gameMode !== 'tutorial') {
    selection.line = 'middle';
  }

  // Execution (Apply Bowler Skill Accuracy offset with up to 25 candidate validation attempts)
  let attempts = 0;
  let isValid = false;
  let finalSpeed = selection.speed;
  let speedOffset = 0;
  let lineOffset = 0;
  let lengthOffset = 0;

  const accuracyScale = 1.0 - bowlerProfile.skill.accuracy; // e.g. 0.08

  while (!isValid && attempts < 200) {
    const attemptRng = seededRandom(seed + "_over_" + overIndex + "_ball_" + subIndex + "_attempt_" + attempts);
    
    // If we struggle to find a valid delivery, auto-heal to values that naturally pass through the box:
    if (attempts > 10) {
      if (selection.length !== 'good' && selection.length !== 'full') {
        selection.length = attemptRng() > 0.5 ? 'good' : 'full';
      }
      if (selection.line !== 'middle' && selection.line !== 'off' && selection.line !== 'outside-off') {
        selection.line = attemptRng() > 0.5 ? 'off' : 'middle';
      }
    }

    speedOffset = -1.5 + attemptRng() * 3.0;
    lineOffset = (-0.10 + attemptRng() * 0.20) * accuracyScale * 5.0; // max 1.0m deviation
    lengthOffset = (-0.10 + attemptRng() * 0.20) * accuracyScale * 5.0;

    if (!gameInstance) {
      isValid = true;
    } else {
      const calculated = calculateDeliveryParams(
        selection.speed + speedOffset,
        selection.length,
        selection.line,
        selection.movement,
        {
          rngX: attemptRng(),
          rngY: attemptRng(),
          rngSpin: attemptRng(),
          lineOffset,
          lengthOffset
        }
      );
      
      isValid = gameInstance.validateCorridor(
        calculated.speed,
        calculated.targetY,
        calculated.targetX,
        calculated.spinType,
        calculated.spinVal,
        calculated.lengthParam
      );
    }
    attempts++;
  }

  return {
    speed: finalSpeed,
    length: selection.length,
    line: selection.line,
    movement: selection.movement,
    speedOffset,
    lineOffset,
    lengthOffset,
    rngVal1: rng(),
    rngVal2: rng(),
    rngVal3: rng()
  };
};

const calculateDeliveryParams = (speedKmH, lengthParam, lineParam, movementParam, rng, isMouseMode = false) => {
  const { rngX, rngY, rngSpin, lineOffset, lengthOffset } = rng;
  const speed = speedKmH / 3.6;

  let targetX = 0;
  if (isMouseMode) {
      if (lineParam === 'outside-off') targetX = 0.25 + rngX * 0.11;
      else if (lineParam === 'off') targetX = 0.11 + rngX * 0.11;
      else if (lineParam === 'middle') targetX = -0.06 + rngX * 0.12;
      else if (lineParam === 'leg') targetX = -0.15 - rngX * 0.15;
      else if (lineParam === 'outside-leg') targetX = -0.35 - rngX * 0.15;
  } else {
    // Standard Phone Batting
    if (lineParam === 'outside-off') targetX = 0.25 + rngX * 0.11;
    else if (lineParam === 'off') targetX = 0.11 + rngX * 0.11;
    else if (lineParam === 'middle') targetX = -0.08 + rngX * 0.16;
    else if (lineParam === 'leg') targetX = -0.15 - rngX * 0.15;
    else if (lineParam === 'outside-leg') targetX = -0.35 - rngX * 0.15;
  }
  targetX += lineOffset;

  let targetY = 0.65;
  if (lengthParam === 'yorker') targetY = 0.15 + rngY * 0.1;
  else if (lengthParam === 'full') targetY = 0.4 + rngY * 0.15;
  else if (lengthParam === 'good') targetY = 0.75 + rngY * 0.15;
  else if (lengthParam === 'short') targetY = 1.25 + rngY * 0.15;
  else if (lengthParam === 'bouncer') targetY = 1.65 + rngY * 0.25;
  targetY += lengthOffset;

  let spinType = 'none';
  let spinVal = 0;
  if (movementParam === 'inswing') {
    spinType = 'swing';
    spinVal = -0.7 - rngSpin * 0.6;
  } else if (movementParam === 'outswing') {
    spinType = 'swing';
    spinVal = 0.7 + rngSpin * 0.6;
  } else if (movementParam === 'seam-off') {
    spinType = 'seam-off';
    spinVal = -0.35 - rngSpin * 0.25;
  } else if (movementParam === 'seam-leg') {
    spinType = 'seam-leg';
    spinVal = 0.35 + rngSpin * 0.25;
  } else if (movementParam === 'off-spin') {
    spinType = 'off-spin';
    spinVal = -0.65 - rngSpin * 0.45;
  } else if (movementParam === 'leg-spin') {
    spinType = 'leg-spin';
    spinVal = 0.65 + rngSpin * 0.45;
  }

  return {
    speed,
    targetX,
    targetY,
    spinType,
    spinVal,
    lengthParam
  };
};

const getDeliveryForBall = (seed, ballIndex, gameInstance = null, memory = null) => {
  const overIndex = Math.floor(ballIndex / 6);
  const subIndex = ballIndex % 6;
  // Pass previous over's bowler class to enforce no-repeat rule between overs
  const prevBowler = overIndex > 0 ? getBowlerForOver(overIndex - 1, seed) : null;
  const bowler = getBowlerForOver(overIndex, seed, prevBowler?.classKey || null);
  const ballParams = getBallParams(overIndex, subIndex, seed, bowler?.name || 'M. SPARK', gameInstance, memory);

  const speedKmH = ballParams.speed;
  const speedOffset = ballParams.speedOffset;
  const lengthParam = ballParams.movement === 'none' ? (ballParams.length === 'bouncer' ? 'good' : ballParams.length) : ballParams.length;
  const lineParam = (overIndex === 0 && gameInstance?.gameMode !== 'tutorial') ? 'middle' : ballParams.line;
  const movementParam = ballParams.movement;

  const rng = {
    rngX: ballParams.rngVal1,
    rngY: ballParams.rngVal2,
    rngSpin: ballParams.rngVal3,
    lineOffset: ballParams.lineOffset,
    lengthOffset: ballParams.lengthOffset,
    speedOffset: ballParams.speedOffset
  };

  const isMouseMode = gameInstance?.controlMode === 'mouse';
  const calculated = calculateDeliveryParams(speedKmH + speedOffset, lengthParam, lineParam, movementParam, rng, isMouseMode);

  if (gameInstance) {
    gameInstance.currentBowlerName = bowler?.name || 'SPEEDY';
    if (typeof gameInstance.updateJumbotron === 'function') {
      gameInstance.updateJumbotron();
    }
  }

  return {
    ...calculated,
    speedKmH: speedKmH + speedOffset,
    lineParam,
    movementParam,
    bowlerName: bowler?.name || 'SPEEDY',
    ...rng
  };
};

function GameScreen({ socket, initialRoomCode, initialLocalIp, initialPairingUrl, initialControllerConnected, gameModeConfig, gameSessionId = 0, onBackToMenu, playerName, onOpenFeedback, isDarkMode, setIsDarkMode, localSlot = 1 }) {
  // Muted component mount and props logging to prevent console spam
  // console.log("[DESKTOP_GAMESCREEN] Mounting. initialRoomCode:", initialRoomCode, "initialPairingUrl:", initialPairingUrl, "localSlot:", localSlot);
  // console.count("[GAMESCREEN MOUNT COUNT]");
  // console.log("[GAMESCREEN PROPS]", { roomCode: initialRoomCode, localSlot, pairingUrl: initialPairingUrl });
  const getPlayerNameFontSize = (name) => {
    if (!name) return '2.2rem';
    if (name.length <= 8) return '2.2rem';
    // Slowly scale down the text size as length increases
    return `${Math.max(1.1, 2.2 * (8 / name.length))}rem`;
  };

  const [roomState, setRoomState] = useState({
    matchState: 'lobby',
    matchLength: 6,
    slot1: { desktopConnected: false, phoneConnected: false, ready: false, score: 0, wickets: 0, balls: 0 },
    slot2: { desktopConnected: false, phoneConnected: false, ready: false, score: 0, wickets: 0, balls: 0 }
  });
  const roomStateRef = useRef(roomState);
  useEffect(() => {
    roomStateRef.current = roomState;
  }, [roomState]);

  const [sdkInviteUrl, setSdkInviteUrl] = useState('');



  // Telemetry sliding windows and metrics calculation
  const phoneTelemetryRef = useRef({
    sensorHz: 0,
    packetHz: 0,
    avgDeltaTime: 0,
    jitter: 0,
    prediction: 0,
    packetTimestamps: [],
    packetDeltas: [],
    lastDataTimestamp: 0,
    lastArrival: 0,
    history: []
  });


  const updatePhoneTelemetry = (data) => {
    if (!data) return;

    // Auto-recover connection: if we receive live sensor data, the phone is unequivocally connected
    if (!controllerConnectedRef.current) {
      setControllerConnected(true);
      // Prevent auto‑switch to phone after the game has officially launched
      if (!launchedRef.current && controlModeRef.current !== 'mouse') {
        log('[GameScreen] Telemetry forced phone mode (pre‑launch)');
        setControlMode('phone');
      }
      setStatus('playing');
    }

    const now = Date.now();
    const tel = phoneTelemetryRef.current;
    tel.lastArrival = now;

    // Update Sensor Hz
    tel.sensorHz = data.phoneSensorHz || 0;

    // Packets Hz (sliding window of arrival times)
    tel.packetTimestamps.push(now);
    if (tel.packetTimestamps.length > 30) {
      tel.packetTimestamps.shift();
    }

    if (tel.packetTimestamps.length > 1) {
      const duration = (tel.packetTimestamps[tel.packetTimestamps.length - 1] - tel.packetTimestamps[0]) / 1000;
      tel.packetHz = duration > 0 ? Math.round((tel.packetTimestamps.length - 1) / duration) : 0;
    } else {
      tel.packetHz = 0;
    }

    // Delta time (Δt) and Jitter from data.timestamp
    if (data.timestamp) {
      if (tel.lastDataTimestamp > 0) {
        const dt = data.timestamp - tel.lastDataTimestamp;
        if (dt > 0 && dt < 1000) {
          tel.packetDeltas.push(dt);
          if (tel.packetDeltas.length > 30) {
            tel.packetDeltas.shift();
          }

          // Avg Δt
          const sum = tel.packetDeltas.reduce((a, b) => a + b, 0);
          tel.avgDeltaTime = Math.round(sum / tel.packetDeltas.length);

          // Jitter
          const avg = sum / tel.packetDeltas.length;
          const absDevs = tel.packetDeltas.map(d => Math.abs(d - avg));
          const avgDev = absDevs.reduce((a, b) => a + b, 0) / absDevs.length;
          tel.jitter = Math.round(avgDev);
        }
      }
      tel.lastDataTimestamp = data.timestamp;
    }

    // Pass everything directly to the active CricketGame instance
    const activeGame = mode === 'duel' ? gameLeftRef.current : gameRef.current;
    if (activeGame) {
      activeGame.sensorFrequency = tel.sensorHz;
      activeGame.packetFrequency = tel.packetHz;
      activeGame.avgPacketDelta = tel.avgDeltaTime;
      activeGame.packetJitter = tel.jitter;
    }

    // Prediction lookahead (dynamically estimated in game)
    tel.prediction = activeGame ? activeGame.predictionHorizon : Math.round(tel.avgDeltaTime * 0.5);
  };

  const [phoneStats, setPhoneStats] = useState({
    sensorHz: 0,
    packetHz: 0,
    avgDeltaTime: 0,
    jitter: 0,
    prediction: 0,
    angularSpeed: '0.0',
    predictionError: '0.0',
    confidence: 100,
    qualityLabel: 'Poor',
    qualityColor: '🔴',
    connected: false
  });

  useEffect(() => {
    const interval = setInterval(() => {
      const tel = phoneTelemetryRef.current;
      const now = Date.now();
      const connected = tel.lastArrival > 0 && (now - tel.lastArrival < 2000);
      const activeGame = mode === 'duel' ? gameLeftRef.current : gameRef.current;

      if (!connected) {
        setPhoneStats({
          sensorHz: 0,
          packetHz: 0,
          avgDeltaTime: 0,
          jitter: 0,
          prediction: 0,
          angularSpeed: '0.0',
          predictionError: '0.0',
          confidence: 100,
          qualityLabel: 'Poor',
          qualityColor: '🔴',
          connected: false
        });
      } else {
        let label = 'Excellent';
        let color = '🟢';

        if (tel.avgDeltaTime > 120 || tel.jitter > 60) {
          label = 'Poor';
          color = '🔴';
        } else if (tel.avgDeltaTime > 60 || tel.jitter > 30) {
          label = 'Fair';
          color = '🟠';
        } else if (tel.avgDeltaTime > 30 || tel.jitter > 15) {
          label = 'Good';
          color = '🟡';
        }

        const currentAngularSpeed = activeGame ? activeGame.smoothedAngularVelocity.length() : 0;
        const currentPredError = activeGame ? activeGame.rollingError : 0;
        const currentConf = activeGame ? Math.round(activeGame.predictionConfidence * 100) : 100;

        setPhoneStats({
          sensorHz: tel.sensorHz,
          packetHz: tel.packetHz,
          avgDeltaTime: tel.avgDeltaTime,
          jitter: tel.jitter,
          prediction: tel.prediction,
          angularSpeed: currentAngularSpeed.toFixed(1),
          predictionError: currentPredError.toFixed(1),
          confidence: currentConf,
          qualityLabel: label,
          qualityColor: color,
          connected: true
        });

        // Record history snapshot for averages export
        if (!tel.history) tel.history = [];
        tel.history.push({
          sensorHz: tel.sensorHz,
          packetHz: tel.packetHz,
          avgDeltaTime: tel.avgDeltaTime,
          jitter: tel.jitter,
          prediction: tel.prediction,
          angularSpeed: currentAngularSpeed,
          predictionError: currentPredError,
          confidence: currentConf
        });
        if (tel.history.length > 20) {
          tel.history.shift();
        }
      }
    }, 250);

    return () => clearInterval(interval);
  }, []);

  const handleExportTelemetry = () => {
    const tel = phoneTelemetryRef.current;
    if (!tel.history || tel.history.length === 0) {
      alert("No telemetry data recorded yet!");
      return;
    }
    const count = tel.history.length;
    const sums = tel.history.reduce((acc, curr) => {
      acc.sensorHz += curr.sensorHz;
      acc.packetHz += curr.packetHz;
      acc.avgDeltaTime += curr.avgDeltaTime;
      acc.jitter += curr.jitter;
      acc.prediction += curr.prediction;
      acc.angularSpeed += curr.angularSpeed || 0;
      acc.predictionError += curr.predictionError || 0;
      acc.confidence += curr.confidence || 0;
      return acc;
    }, { sensorHz: 0, packetHz: 0, avgDeltaTime: 0, jitter: 0, prediction: 0, angularSpeed: 0, predictionError: 0, confidence: 0 });

    const avgSensor = (sums.sensorHz / count).toFixed(1);
    const avgPacket = (sums.packetHz / count).toFixed(1);
    const avgDt = (sums.avgDeltaTime / count).toFixed(1);
    const avgJitter = (sums.jitter / count).toFixed(1);
    const avgPrediction = (sums.prediction / count).toFixed(1);
    const avgSpeed = (sums.angularSpeed / count).toFixed(1);
    const avgError = (sums.predictionError / count).toFixed(1);
    const avgConf = (sums.confidence / count).toFixed(0);

    const textToCopy = `Cricket Simulator Telemetry (Average of last ${count} readings):
Sensor: ${avgSensor} Hz
Packet: ${avgPacket} Hz
Prediction: ${avgPrediction} ms
Angular Speed: ${avgSpeed} rad/s
Prediction Error: ${avgError}°
Confidence: ${avgConf}%`;

    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(textToCopy)
        .then(() => {
          alert("Telemetry copied to clipboard!");
        })
        .catch(err => {
          console.error("Failed to copy telemetry: ", err);
        });
    } else {
      const textArea = document.createElement("textarea");
      textArea.value = textToCopy;
      document.body.appendChild(textArea);
      textArea.select();
      try {
        document.execCommand('copy');
        alert("Telemetry copied to clipboard!");
      } catch (err) {
        console.error("Fallback copy failed", err);
      }
      document.body.removeChild(textArea);
    }
  };

  const [copied, setCopied] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [showFaq, setShowFaq] = useState(false);
  const [localPlayerName, setLocalPlayerName] = useState(playerName || 'GUEST');

  const handleNameChange = (e) => {
    if (isCrazyGames()) return;
    const val = e.target.value.toUpperCase();
    setLocalPlayerName(val);
    localStorage.setItem('cricket_leaderboard_player_name', val);
    socketRef.current?.emit('update-name', { roomCode, slot: localSlot, playerName: val });
  };
  const handleOversChange = (newOvers) => {
    if (role !== 'host') return;
    setOversLimit(newOvers);
    socketRef.current?.emit('duel-init', { roomCode, matchLength: parseInt(newOvers) * 6 });
  };
  const handleCopy = () => {
    const textToCopy = phonePairingUrl || 'https://swing.gg';
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(textToCopy)
        .then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        })
        .catch((err) => {
          console.error('Failed to copy text: ', err);
        });
    }
  };
  const [matchSeed, setMatchSeed] = useState(() => Math.random().toString(36).substr(2, 9).toUpperCase());
  const [roomCode, setRoomCode] = useState(initialRoomCode || '');
  useEffect(() => {
    if (initialRoomCode) {
      setRoomCode(initialRoomCode);
    }
  }, [initialRoomCode]);
  useEffect(() => {
    if (initialRoomCode) {
      console.log("[DESKTOP_GAMESCREEN] Syncing roomCode from prop:", initialRoomCode);
      setRoomCode(initialRoomCode);
    }
  }, [initialRoomCode]);
  const [localIp, setLocalIp] = useState(initialLocalIp || '');
  const [status, setStatus] = useState('playing'); // directly starts in playing mode
  const [controlMode, setControlMode] = useState(
    gameModeConfig && gameModeConfig.controlMode ? gameModeConfig.controlMode : (initialControllerConnected ? 'phone' : 'mouse')
  );
  useEffect(() => {
    if (gameModeConfig && gameModeConfig.controlMode) {
      setControlMode(gameModeConfig.controlMode);
    }
  }, [gameModeConfig, gameSessionId]);
  const [controllerConnected, setControllerConnected] = useState(initialControllerConnected);
  const controllerConnectedRef = useRef(initialControllerConnected);
  useEffect(() => {
    controllerConnectedRef.current = controllerConnected;
  }, [controllerConnected]);

  useEffect(() => {
    if (playerName) {
      setLocalPlayerName(playerName.toUpperCase());
    }
  }, [playerName]);

  useEffect(() => {
    if (socketRef.current && socketRef.current.connected && localPlayerName) {
      socketRef.current.emit('update-name', { roomCode, slot: localSlot, playerName: localPlayerName });
    }
  }, [localPlayerName, roomCode, localSlot]);
  
  const mode = gameModeConfig?.mode || 'practice';

  // Ambient crowd noise background control
  useEffect(() => {
    if (mode !== 'practice' && mode !== 'calibration') {
      soundManager.playCrowd();
    }
    return () => {
      soundManager.stopCrowd();
    };
  }, [mode]);



  const role = localSlot === 1 ? 'host' : 'guest'; // 'host' or 'guest', derived from localSlot
  const [calibratedSuccess, setCalibratedSuccess] = useState(false);
  const initialOversLimit = (mode === 'chase' || mode === 'duel') ? (gameModeConfig?.overs || '1') : 'unlimited';
  const [oversLimit, setOversLimit] = useState(initialOversLimit);
  
  // Game HUD state
  const [score, setScore] = useState(0);
  const [balls, setBalls] = useState(0);
  const [statusMsg, setStatusMsg] = useState('Pitch a ball to start!');
  const [hitSpeed, setHitSpeed] = useState('');
  const [runsLog, setRunsLog] = useState([]);
  const [assistEnabled, setAssistEnabled] = useState(true);
  const [shotTiming, setShotTiming] = useState(null);

  const toggleAssist = () => {
    setAssistEnabled(prev => {
      const next = !prev;
      if (gameRef.current && gameRef.current.batFeelConfig) {
        gameRef.current.batFeelConfig.assistEnabled = next;
      }
      if (gameLeftRef.current && gameLeftRef.current.batFeelConfig) {
        gameLeftRef.current.batFeelConfig.assistEnabled = next;
      }
      return next;
    });
  };

  const [pipelineConfig, setPipelineConfig] = useState({
    targetBuffer: false,
    stanceTranslation: true,
    positionSmoothing: true,
    followThrough: true
  });



  // Leaderboard States
  const [leaderboardStatus, setLeaderboardStatus] = useState('idle'); // 'idle', 'submitting', 'submitted', 'error'
  const [leaderboardError, setLeaderboardError] = useState('');
  const [hasSubmittedScore, setHasSubmittedScore] = useState(false);
  const [wicketDetails, setWicketDetails] = useState(null); // { type: 'caught' | 'bowled', fielder: string }
  const [currentScoreRank, setCurrentScoreRank] = useState(null);
  const [isNewHighScore, setIsNewHighScore] = useState(false);
  const [showScorecard, setShowScorecard] = useState(false);

  const [autoBowlEnabled, setAutoBowlEnabled] = useState(false);
  const autoBowlEnabledRef = useRef(false);
  useEffect(() => {
    autoBowlEnabledRef.current = autoBowlEnabled;
  }, [autoBowlEnabled]);

  // Share Score States
  const [shareSuccess, setShareSuccess] = useState(false);

  const getScoreIdentity = (s) => {
    if (s < 10) return 'CRASHED OUT';
    if (s < 30) return 'NICE TRY';
    if (s < 60) return 'SOLID INNINGS';
    if (s < 100) return 'WORLD CLASS';
    return 'LEGENDARY';
  };



  useEffect(() => {
    const interval = setInterval(() => {
      const activeGame = mode === 'duel' ? gameLeftRef.current : gameRef.current;
      if (activeGame) {
        setKinematicsStats({
          swingSpeed: activeGame.swingSpeed || 0.0,
          faceSensitivity: activeGame.currentFaceSensitivity ?? 1.0,
          stabilizationPercent: activeGame.currentStabilizationPercent ?? 0.0,
          rawRotY: activeGame.debugRawRotY ?? 0.0,
          stabRotY: activeGame.debugStabRotY ?? 0.0
        });
      }
    }, 100);
    return () => clearInterval(interval);
  }, [mode]);

  const handleShareScore = async () => {
    const fours = runsLog.filter(x => x === 4).length;
    const sixes = runsLog.filter(x => x === 6).length;
    
    const shareText = isCrazyGames()
      ? `I scored ${score} in Swing Cricket on CrazyGames\n${fours} fours | ${sixes} sixes \nCan you beat me?`
      : `I scored ${score} in Swing Sports\n${fours} fours | ${sixes} sixes \nCan you beat me?\n🏏 https://swingsports.online`;

    // Track clicked share button event with score data
    trackEvent('share_to_group_chat_clicked', {
      score,
      fours,
      sixes,
      mode
    });

    const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
    
    if (isMobile && navigator.share) {
      try {
        await navigator.share({
          title: isCrazyGames() ? 'Cricket on CrazyGames' : 'Cricket by Swing Sports',
          text: shareText,
          url: isCrazyGames() ? undefined : 'https://swingsports.online'
        });
      } catch (err) {
        console.log('Error sharing via Web Share API:', err);
        copyShareToClipboard(shareText);
      }
    } else {
      copyShareToClipboard(shareText);
    }
  };

  const copyShareToClipboard = (text) => {
    navigator.clipboard.writeText(text)
      .then(() => {
        setShareSuccess(true);
        setTimeout(() => setShareSuccess(false), 2500);
      })
      .catch((err) => {
        console.error('Failed to copy text: ', err);
      });
  };

  const handleDownloadPolaroid = () => {
    const localGame = mode === 'duel' ? gameLeftRef.current : gameRef.current;
    if (!localGame || !localGame.renderer) return;

    // Render one frame to ensure buffer is fresh
    localGame.renderer.render(localGame.scene, localGame.camera);
    const webglCanvas = localGame.renderer.domElement;

    const canvas = document.createElement('canvas');
    canvas.width = 748;
    canvas.height = 448; // reduced bottom margin by 30px
    const ctx = canvas.getContext('2d');

    // 1. Fill cardboard background
    ctx.fillStyle = '#f7f5f0';
    ctx.fillRect(0, 0, 748, 448);

    // 2. Title "CRASHED OUT" or similar
    ctx.fillStyle = '#b91c1c';
    ctx.font = "bold 24px 'Bungee', sans-serif";
    ctx.textAlign = 'center';
    ctx.fillText(getScoreIdentity(score), 164, 52);

    // 3. Score & Balls count
    ctx.fillStyle = '#2d2440';
    ctx.font = "bold 56px 'Space Grotesk', sans-serif";
    ctx.fillText(score, 140, 110);
    ctx.font = "bold 16px 'Space Grotesk', sans-serif";
    ctx.fillStyle = '#64748b';
    ctx.fillText('(' + balls + ')', 195, 92);

    // 4. Subtitle
    ctx.fillStyle = '#64748b';
    ctx.font = "900 10px 'Space Grotesk', sans-serif";
    ctx.fillText('CAN YOUR FRIENDS BEAT IT?', 164, 140);

    // 5. Cricket Scorebook stats
    ctx.strokeStyle = '#2d2440';
    ctx.lineWidth = 1.5;

    const cols = [
      { label: '4S', val: runsLog.filter(x => x === 4).length, color: '#2d2440' },
      { label: '6S', val: runsLog.filter(x => x === 6).length, color: '#2d2440' },
      { label: 'RUN RATE', val: balls > 0 ? ((score / balls) * 6).toFixed(2) : '0.00', color: '#2d2440' }
    ];
    if (mode !== 'survival') {
      cols.push({ label: 'WKTS', val: wickets, color: '#2d2440' });
    }

    const colWidth = 260 / cols.length;
    cols.forEach((col, i) => {
      const colCenter = 34 + i * colWidth + colWidth / 2;
      if (i < cols.length - 1) {
        ctx.beginPath();
        ctx.moveTo(34 + (i + 1) * colWidth, 160);
        ctx.lineTo(34 + (i + 1) * colWidth, 222);
        ctx.stroke();
      }
      ctx.font = "bold 20px 'Space Grotesk', sans-serif";
      ctx.fillStyle = col.color;
      ctx.fillText(col.val, colCenter, 192);
      ctx.font = "bold 9px 'Space Grotesk', sans-serif";
      ctx.fillStyle = '#2d2440';
      ctx.fillText(col.label, colCenter, 210);
    });

    // 6. Leaderboard Rank
    if (mode === 'survival' && currentScoreRank !== null) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(34, 240, 260, 42);
      ctx.strokeStyle = '#2d2440';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(34, 240, 260, 42);
      
      ctx.font = "900 12px 'Space Grotesk', sans-serif";
      ctx.fillStyle = '#2d2440';
      ctx.fillText('LEADERBOARD RANK:', 164, 258);
      ctx.fillStyle = '#7c5cf0';
      ctx.fillText('#' + currentScoreRank, 164, 274);
    }

    // 7. Load and Draw WebGL Image
    const img = new Image();
    img.onload = () => {
      ctx.save();
      // Translate to photo window center
      ctx.translate(524, 204);
      ctx.rotate(0.8 * Math.PI / 180);
      ctx.translate(-210, -190);

      // Crop and draw
      const cw = webglCanvas.width;
      const ch = webglCanvas.height;
      let sw, sh, sx, sy;
      if (cw / ch > 1.105) {
        sh = ch;
        sw = ch * 1.105;
        sx = (cw - sw) / 2;
        sy = 0;
      } else {
        sw = cw;
        sh = cw / 1.105;
        sx = 0;
        sy = (ch - sh) / 2;
      }
      ctx.drawImage(webglCanvas, sx, sy, sw, sh, 0, 0, 420, 380);

      // Inner border
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.2)';
      ctx.lineWidth = 2;
      ctx.strokeRect(0, 0, 420, 380);
      ctx.restore();

      // Outer margins overlay (covers rotated image overlap)
      ctx.fillStyle = '#f7f5f0';
      ctx.fillRect(0, 0, 14, 448); // Left
      ctx.fillRect(734, 0, 14, 448); // Right
      ctx.fillRect(0, 0, 748, 14); // Top
      ctx.fillRect(0, 394, 748, 54); // Bottom

      // Caption
      const captionText = wicketDetails ? (wicketDetails.type === 'caught' ? `CAUGHT (${wicketDetails.fielder || 'FIELD'})` : 'BOWLED!') : '';
      ctx.fillStyle = '#475569';
      ctx.font = "bold 15px 'Space Grotesk', sans-serif";
      ctx.textAlign = 'center';
      ctx.fillText(captionText, 524, 427);

      // Watermark
      ctx.fillStyle = '#94a3b8';
      ctx.font = "800 11px 'Baloo 2', sans-serif";
      ctx.textAlign = 'right';
      ctx.fillText('SWING SPORTS', 734, 427);

      // Trigger download
      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.download = `swing_sports_cricket_${score}_runs.png`;
      link.href = dataUrl;
      link.click();
    };
    img.src = webglCanvas.toDataURL('image/png');
  };


  const submitScore = async () => {
    if (!supabase) {
      setLeaderboardError('Leaderboard database is not configured yet.');
      setLeaderboardStatus('error');
      return;
    }

    // 1. Client-Side Score Validation
    if (score <= 0) {
      setLeaderboardStatus('idle');
      return;
    }

    // 2. Dual-Layer Rate Limiting
    // A. 1 Submission per match session
    if (hasSubmittedScore) {
      setLeaderboardError('Score already submitted for this match.');
      setLeaderboardStatus('error');
      return;
    }

    // B. Time-based throttle (minimum 1s cooldown for chase/test, 5s for survival)
    const now = Date.now();
    const minCooldownMs = mode === 'survival' ? 5000 : 1000;
    if (now - lastSubmittedTimeRef.current < minCooldownMs) {
      const waitSec = Math.ceil((minCooldownMs - (now - lastSubmittedTimeRef.current)) / 1000);
      setLeaderboardError(`Please wait ${waitSec}s before submitting again.`);
      setLeaderboardStatus('error');
      return;
    }

    setLeaderboardStatus('submitting');
    setLeaderboardError('');
    try {
      let resolvedName = (localStorage.getItem('cricket_leaderboard_player_name') || localPlayerName || playerName || '').toUpperCase();

      if ((!resolvedName || resolvedName === 'GUEST') && typeof window !== 'undefined' && window.CrazyGames?.SDK?.user?.getUser) {
        try {
          const cgUser = await window.CrazyGames.SDK.user.getUser();
          if (cgUser && cgUser.username) {
            resolvedName = cgUser.username.toUpperCase();
            localStorage.setItem('cricket_leaderboard_player_name', resolvedName);
            setLocalPlayerName(resolvedName);
          }
        } catch (e) {
          console.warn("[CrazyGames SDK] submitScore getUser error:", e);
        }
      }

      if (!resolvedName) resolvedName = 'GUEST';
      const cleanName = filter.clean(resolvedName).toUpperCase();
      
      let playerId = localStorage.getItem('cricket_leaderboard_player_id');
      if (!playerId) {
        playerId = 'pl_' + Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
        localStorage.setItem('cricket_leaderboard_player_id', playerId);
      }

      // Determine full descriptive dismissal text
      let descriptiveDismissal = null;
      if (wicketDetails) {
        if (wicketDetails.type === 'caught') {
          descriptiveDismissal = `CAUGHT (${wicketDetails.fielder || 'FIELD'})`.toUpperCase();
        } else if (wicketDetails.type === 'bowled') {
          descriptiveDismissal = 'BOWLED';
        } else {
          descriptiveDismissal = wicketDetails.type.toUpperCase();
        }
      }

      // Call the secure Edge Function (submit-score)
      const targetRunsVal = gameModeConfig?.target || 0;
      const maxOversVal = gameModeConfig?.overs ? (gameModeConfig.overs === 'unlimited' ? 1 : parseInt(gameModeConfig.overs, 10)) : 1;
      const isWonVal = mode === 'chase' ? (score >= targetRunsVal) : false;

      const scorePayload = {
        player_id: playerId,
        playerId: playerId,
        player_name: cleanName,
        playerName: cleanName,
        runs: score,
        score: score,
        balls_faced: balls,
        balls: balls,
        sixes: runsLog.filter(x => x === 6).length,
        fours: runsLog.filter(x => x === 4).length,
        threes: runsLog.filter(x => x === 3).length,
        ones: runsLog.filter(x => x === 1).length,
        twos: runsLog.filter(x => x === 2).length,
        dots: runsLog.filter(x => x === 0).length,
        dismissal_type: descriptiveDismissal,
        control_mode: controlMode,
        controlMode: controlMode,
        game_mode: mode,
        gameMode: mode,
        target_runs: targetRunsVal,
        targetRuns: targetRunsVal,
        wickets: wickets || 0,
        max_overs: maxOversVal,
        is_won: isWonVal
      };

      console.log("Submitting score payload:", scorePayload);
      const { data, error } = await supabase.functions.invoke('submit-score', {
        body: scorePayload
      });
      if (error) {
        console.error('Edge function invocation error:', error);
        if (error.context) {
          try {
            const bodyText = await error.context.text();
            console.error('Edge function response body:', bodyText);
          } catch (e) {
            console.error('Could not read error context response body:', e);
          }
        }
        throw error;
      }
      if (data && data.error) throw new Error(data.error);

      // Keep local storage perfectly updated based on status response
      if (data && (data.status === 'updated_score' || data.status === 'updated_all_time')) {
        const monthKey = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
        localStorage.setItem(`cricket_best_survival_runs_${monthKey}`, score.toString());
        localStorage.setItem(`cricket_best_survival_balls_${monthKey}`, balls.toString());
        localStorage.setItem('cricket_leaderboard_player_name', cleanName);
      } else if (data && data.status === 'updated_name') {
        localStorage.setItem('cricket_leaderboard_player_name', cleanName);
      } else {
        console.log("No changes detected by server or skipped write.");
      }
      
      setLeaderboardStatus('submitted');
      setHasSubmittedScore(true);
      lastSubmittedTimeRef.current = Date.now();
    } catch (err) {
      console.error('Error submitting score:', err);
      setLeaderboardError('Failed to submit score.');
      setLeaderboardStatus('error');
    }
  };

  // Batting Duel States
  const [duelState, setDuelState] = useState(mode === 'duel' ? 'lobby' : 'playing'); // 'lobby', 'playing', 'finished'
  const [forfeitWinner, setForfeitWinner] = useState(null);
  const [duelWinner, setDuelWinner] = useState(null);
  const [playAgainRequested, setPlayAgainRequested] = useState(false);
  const [opponentConnected, setOpponentConnected] = useState(mode === 'duel' && role === 'guest');
  // roomState.slot1.ready and roomState.slot2.ready are used as the single source of truth
  const [duelBowlReady, setDuelBowlReady] = useState({ host: false, guest: false }); // per-ball bowl readiness
  const [waitingForBowl, setWaitingForBowl] = useState(false); // true after ball stops, waiting for both to press bowl
  const [duelScores, setDuelScores] = useState({ host: 0, guest: 0 });
  const [duelWickets, setDuelWickets] = useState({ host: 0, guest: 0 });
  const [duelBallsProgress, setDuelBallsProgress] = useState({ host: 0, guest: 0 });
  const [currentBallIndex, setCurrentBallIndex] = useState(0);
  const [hostFeedback, setHostFeedback] = useState('');
  const [guestFeedback, setGuestFeedback] = useState('');
  const [sharedFlash, setSharedFlash] = useState(null);
  const [duelLeftFlash, setDuelLeftFlash] = useState(null);
  const [duelRightFlash, setDuelRightFlash] = useState(null);
  const [countdown, setCountdown] = useState(0);

  const socketRef = useRef(null);
  const soundProcessedBallIndexRef = useRef({ slot1: -1, slot2: -1 });

  const isGameplayActiveRef = useRef(false);

  const triggerGameplayStart = () => {
    if (isGameplayActiveRef.current) return;
    isGameplayActiveRef.current = true;
    if (typeof window !== 'undefined' && isCrazyGames() && window.isCrazyGamesSdkInitialized && window.CrazyGames && window.CrazyGames.SDK && window.CrazyGames.SDK.game) {
      try {
        if (typeof window.CrazyGames.SDK.game.gameplayStart === 'function') {
          window.CrazyGames.SDK.game.gameplayStart();
          const isCgPreview = (
            window.location.search.includes('sdk_debug') || 
            window.location.search.includes('qaTool') ||
            window.location.search.includes('sim_crazygames') ||
            window.location.hostname === 'localhost' ||
            window.location.hostname.includes('192.168.')
          );
          if (isCgPreview) console.log("[CG] gameplayStart called");
        }
      } catch (e) {
        console.warn("[CrazyGames SDK] gameplayStart error:", e);
      }
    }
  };

  const triggerGameplayStop = () => {
    if (!isGameplayActiveRef.current) return;
    isGameplayActiveRef.current = false;
    if (typeof window !== 'undefined' && isCrazyGames() && window.CrazyGames && window.CrazyGames.SDK && window.CrazyGames.SDK.game) {
      try {
        if (typeof window.CrazyGames.SDK.game.gameplayStop === 'function') {
          window.CrazyGames.SDK.game.gameplayStop();
          const isCgPreview = (
            window.location.search.includes('sdk_debug') || 
            window.location.search.includes('qaTool') ||
            window.location.search.includes('sim_crazygames') ||
            window.location.hostname === 'localhost' ||
            window.location.hostname.includes('192.168.')
          );
          if (isCgPreview) console.log("[CG] gameplayStop called");
        }
      } catch (e) {
        console.warn("[CrazyGames SDK] gameplayStop error:", e);
      }
    }
  };

  const lastAdTimeRef = useRef(0);

  const requestCrazyGamesMidgameAd = (onComplete) => {
    const now = Date.now();
    const minAdIntervalMs = 180000; // 3 minutes (180s) minimum cooldown

    // Skip advertisement if player scored less than 25 runs
    const currentMatchScore = gameRef.current?.score || score || 0;
    if (currentMatchScore < 25) {
      if (onComplete) onComplete();
      return;
    }

    if (now - lastAdTimeRef.current < minAdIntervalMs) {
      // Cooldown active - skip ad call and proceed instantly
      if (onComplete) onComplete();
      return;
    }

    if (typeof window !== 'undefined' && isCrazyGames()) {
      try {
        let hasCompleted = false;
        const safeComplete = () => {
          if (!hasCompleted) {
            hasCompleted = true;
            if (onComplete) onComplete();
          }
        };

        // Local visual simulation mode for testing (?sim_crazygames=true or ?test_ad=true or dev mode without SDK)
        if (!window.CrazyGames?.SDK?.ad?.requestAd || isSimulatedCrazyGames() || window.location.search.includes('test_ad')) {
          console.log("[CG TEST AD] Displaying 3-second simulated test ad overlay...");
          lastAdTimeRef.current = Date.now();
          soundManager.muteAll();

          const adOverlay = document.createElement('div');
          adOverlay.style.cssText = 'position:fixed;top:0;left:0;width:100vw;height:100vh;background:rgba(15,23,42,0.96);z-index:99999;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#fff;font-family:sans-serif;text-align:center;box-sizing:border-box;padding:24px;';
          adOverlay.innerHTML = `
            <div style="background:#1e293b;border:2px solid #38bdf8;border-radius:12px;padding:32px 48px;box-shadow:0 20px 25px -5px rgba(0,0,0,0.5);">
              <h2 style="color:#38bdf8;margin:0 0 12px 0;font-size:1.6rem;font-weight:900;">🎬 CRAZYGAMES MIDGAME AD SIMULATION</h2>
              <p style="font-size:1.1rem;margin:0 0 8px 0;color:#e2e8f0;">Ad callback <b>adStarted</b> fired — Audio is Muted</p>
              <p style="font-size:0.95rem;color:#94a3b8;margin:0;">Resuming match cleanly in 3 seconds...</p>
            </div>
          `;
          document.body.appendChild(adOverlay);

          setTimeout(() => {
            if (adOverlay.parentNode) adOverlay.parentNode.removeChild(adOverlay);
            console.log("[CG TEST AD] Test ad finished — Audio Restored.");
            soundManager.unmuteAll();
            safeComplete();
          }, 3000);
          return;
        }

        // 10s failsafe timeout to prevent game hanging if adblocker or SDK desync occurs
        const failsafeTimer = setTimeout(() => {
          soundManager.unmuteAll();
          safeComplete();
        }, 10000);

        window.CrazyGames.SDK.ad.requestAd('midgame', {
          adStarted: () => {
            console.log("[CrazyGames SDK] Midgame ad started");
            lastAdTimeRef.current = Date.now();
            soundManager.muteAll();
          },
          adFinished: () => {
            console.log("[CrazyGames SDK] Midgame ad finished");
            soundManager.unmuteAll();
            clearTimeout(failsafeTimer);
            safeComplete();
          },
          adError: (err) => {
            console.warn("[CrazyGames SDK] Midgame ad error / skipped:", err);
            soundManager.unmuteAll();
            clearTimeout(failsafeTimer);
            safeComplete();
          }
        });
      } catch (e) {
        console.warn("[CrazyGames SDK] requestAd exception:", e);
        if (onComplete) onComplete();
      }
    } else {
      if (onComplete) onComplete();
    }
  };

  // Request pairing invite link from CrazyGames SDK
  useEffect(() => {
    if (mode !== 'duel') {
      setSdkInviteUrl('');
      return;
    }
    if (!roomCode) {
      setSdkInviteUrl('');
      return;
    }
    if (typeof window !== 'undefined' && isCrazyGames() && window.CrazyGames && window.CrazyGames.SDK) {
      const getLink = () => {
        try {
          if (window.isCrazyGamesSdkInitialized && window.CrazyGames.SDK.game) {
            const activeRoomCode = roomState?.duelCode || roomCode;
            window.CrazyGames.SDK.game.inviteLink({ room: activeRoomCode, role: 'guest' }, (error, link) => {
              if (!error && link) {
                setSdkInviteUrl(link);
              } else {
                console.warn("[CrazyGames SDK] GameScreen inviteLink failed via callback:", error);
              }
            });
          }
        } catch (e) {
          console.warn("[CrazyGames SDK] GameScreen failed to access game/inviteLink:", e);
        }
      };

      if (window.isCrazyGamesSdkInitialized) {
        getLink();
      } else {
        const interval = setInterval(() => {
          if (window.isCrazyGamesSdkInitialized) {
            getLink();
            clearInterval(interval);
          }
        }, 100);
        return () => clearInterval(interval);
      }
    }
  }, [roomCode, roomState?.duelCode, gameModeConfig?.role]);

  // Notify CrazyGames of room status updates in Duel Mode (Lobby vs Match Start)
  useEffect(() => {
    if (mode === 'duel' && role === 'host' && roomCode) {
      if (typeof window !== 'undefined' && isCrazyGames() && window.isCrazyGamesSdkInitialized && window.CrazyGames && window.CrazyGames.SDK) {
        try {
          if (window.CrazyGames.SDK.game && window.CrazyGames.SDK.game.updateRoom) {
            const isJoinable = roomState.matchState === 'lobby' && duelState === 'lobby';
            window.CrazyGames.SDK.game.updateRoom({
              roomId: roomCode,
              isJoinable: isJoinable,
              inviteParams: {
                room: roomCode
              }
            });
            const isCgPreview = (
              window.location.search.includes('sdk_debug') || 
              window.location.search.includes('qaTool') ||
              window.location.search.includes('sim_crazygames') ||
              window.location.hostname === 'localhost' ||
              window.location.hostname.includes('192.168.')
            );
            if (isCgPreview) {
              console.log(`[CG] updateRoom roomId=${roomCode} joinable=${isJoinable}`, { room: roomCode });
            }
          }
        } catch (e) {
          console.warn("[CrazyGames SDK] updateRoom error:", e);
        }
      }
    }
  }, [roomCode, role, mode, roomState.matchState, duelState]);
  


  // Stop gameplay on unmount
  useEffect(() => {
    return () => {
      triggerGameplayStop();
    };
  }, []);
  
  // ThreeJS Refs
  const gameContainerRef = useRef(null);
  const gameLeftContainerRef = useRef(null);
  const gameRightContainerRef = useRef(null);
  const lobbyCanvasRef = useRef(null);
  
  const gameRef = useRef(null);
  const hasTrackedGameStartRef = useRef(false);
  const gameLeftRef = useRef(null);
  const gameRightRef = useRef(null);
  
  const radarCanvasRef = useRef(null);

  // Duel-only: 30hz bat-state transmission timer
  const batStateIntervalRef = useRef(null);

  // Ref to track whether the game has been launched; set true immediately to avoid telemetry auto‑switch
  const launchedRef = useRef(true);
  
  // Determine if we must force mouse mode for chase
  const isMouseForced = gameModeConfig && gameModeConfig.mode === 'chase' && gameModeConfig.controlMode === 'mouse';

  const controlModeRef = useRef(
    gameModeConfig && gameModeConfig.controlMode ? gameModeConfig.controlMode : (initialControllerConnected ? 'phone' : 'mouse')
  );
  useEffect(() => {
    controlModeRef.current = controlMode;
  }, [controlMode]);

  const [ping, setPing] = useState(0);
  const oversLimitRef = useRef(initialOversLimit);
  useEffect(() => {
    oversLimitRef.current = oversLimit;
  }, [oversLimit]);

  const [isRandomized, setIsRandomized] = useState(mode === 'chase' || mode === 'survival');
  const isRandomizedRef = useRef(false);
  useEffect(() => {
    isRandomizedRef.current = isRandomized;
  }, [isRandomized]);

  const [fps, setFps] = useState(60);
  const [sensorHz, setSensorHz] = useState(0);
  const [packetHz, setPacketHz] = useState(0);
  const [netLatency, setNetLatency] = useState(0);
  const [serverLatency, setServerLatency] = useState(0);
  const [totalLatency, setTotalLatency] = useState(0);

  const [showDuelDebug, setShowDuelDebug] = useState(false);
  const [replicaNetFps, setReplicaNetFps] = useState(0);
  const [replicaLastPktAge, setReplicaLastPktAge] = useState(0);
  const [replicaBufferLength, setReplicaBufferLength] = useState(0);

  const packetCountRef = useRef(0);
  const lastStatsTimeRef = useRef(performance.now());

  useEffect(() => {
    const oneWay = ping / 2;
    const frameDelay = 1000 / (fps || 60);
    const estTotal = Math.round(oneWay + frameDelay + 25);
    setTotalLatency(estTotal);
  }, [ping, fps]);

  const [transportMode, setTransportMode] = useState('webrtc');
  const transportModeRef = useRef('webrtc');
  useEffect(() => {
    transportModeRef.current = transportMode;
  }, [transportMode]);

  const [webrtcState, setWebrtcState] = useState('Signaling Connected');
  const [webrtcPing, setWebrtcPing] = useState(0);
  const [diagnosticsLog, setDiagnosticsLog] = useState('Idle');
  const [showTutorial, setShowTutorial] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [fov, setFov] = useState(70);
  const [volume, setVolume] = useState(() => parseFloat(localStorage.getItem('cricket_master_volume') ?? '1.0'));
  const [cameraX, setCameraX] = useState(0.10);
  const [cameraY, setCameraY] = useState(1.45);
  const [cameraZ, setCameraZ] = useState(12.2);
  const [cameraPanelExpanded, setCameraPanelExpanded] = useState(true);
  const [kinematicsStats, setKinematicsStats] = useState({
    swingSpeed: 0.0,
    faceSensitivity: 1.0,
    stabilizationPercent: 0.0,
    rawRotY: 0.0,
    stabRotY: 0.0
  });

  // Tutorial states
  const [tutorialScene, setTutorialScene] = useState(1);
  const tutorialSceneRef = useRef(1);
  const [tutorialHits, setTutorialHits] = useState(0);
  const lastProcessedBallEventRef = useRef(-1);
  const [tutorialComplete, setTutorialComplete] = useState(false);
  const [ballFrozenOnScreen, setBallFrozenOnScreen] = useState(false);
  const [tutorialAdvanceReady, setTutorialAdvanceReady] = useState(false);
  const [hideTutorialDialog, setHideTutorialDialog] = useState(false);
  const tutorialAdvanceReadyRef = useRef(false);
  useEffect(() => {
    tutorialAdvanceReadyRef.current = tutorialAdvanceReady;
  }, [tutorialAdvanceReady]);

  useEffect(() => {
    tutorialSceneRef.current = tutorialScene;
    if (gameRef.current) {
      gameRef.current.tutorialScene = tutorialScene;
    }
  }, [tutorialScene]);


  // Instantly attempt pointer lock when tutorial mode mounts in mouse mode
  useEffect(() => {
    if (mode === 'tutorial' && controlMode === 'mouse') {
      const lockPointer = () => {
        if (gameRef.current?.renderer?.domElement) {
          try { gameRef.current.renderer.domElement.requestPointerLock(); } catch (err) {}
        } else if (typeof document !== 'undefined' && document.body) {
          try { document.body.requestPointerLock?.(); } catch (err) {}
        }
      };
      lockPointer();
      const timer = setTimeout(lockPointer, 500);
      return () => clearTimeout(timer);
    }
  }, [mode, controlMode]);

  const handleTutorialCalibrate = () => {
    if (gameRef.current) {
      gameRef.current.offsetAlpha = null;
      setCalibratedSuccess(true);
      setStatusMsg('Bat calibrated! Stance recentered.');
      setTimeout(() => {
        setCalibratedSuccess(false);
        setTutorialAdvanceReady(true);
      }, 1500);
    }
  };

  const handleMouseTutorialReady = () => {
    if (typeof document !== 'undefined') {
      document.body.requestPointerLock?.();
    }
    setTutorialAdvanceReady(true);
  };

  const handleCalibrateSuccess = (data) => {
    const localGame = mode === 'duel' ? gameLeftRef.current : gameRef.current;
    if (!localGame) return;

    if (data && data.qx !== undefined) {
      const phoneQ = new THREE.Quaternion(data.qx, data.qy, data.qz, data.qw);
      localGame.calibrateWithQ(phoneQ);
    } else if (data && data.alpha !== undefined) {
      localGame.calibrate(data.alpha, data.beta, data.gamma);
    } else {
      localGame.offsetAlpha = null;
    }

    setStatusMsg('Bat calibrated! Stance recentered.');
    
    if (mode === 'calibration') {
      setCalibratedSuccess(true);
      setTimeout(() => setCalibratedSuccess(false), 2000);
    }
    
    if (mode === 'tutorial' && tutorialSceneRef.current === 1) {
      setCalibratedSuccess(true);
      setTimeout(() => {
        setCalibratedSuccess(false);
        setTutorialAdvanceReady(true);
      }, 1500);
    }
  };

  const advanceTutorialScene = () => {
    const nextSceneMap = {
      1: 2,
      2: 3,
      3: 5,
    };
    const nextScene = nextSceneMap[tutorialSceneRef.current];
    if (nextScene) {
      setTutorialScene(nextScene);
      setTutorialAdvanceReady(false);
      setHideTutorialDialog(false);
      setScore(0);
      setBalls(0);
      setRunsLog([]);
      setHitSpeed('');
      if (gameRef.current) {
        gameRef.current.score = 0;
        gameRef.current.balls = 0;
        gameRef.current.runsLog = [];
        gameRef.current.updateJumbotron();
      }
      setTimeout(() => {
        if (prepareNextBallRef.current) {
          prepareNextBallRef.current(0);
        }
      }, 100);
    } else if (tutorialSceneRef.current === 5) {
      setTutorialComplete(true);
    }
  };
  
  useEffect(() => {
    if (gameRef.current && gameRef.current.camera) {
      gameRef.current.camera.fov = fov;
      gameRef.current.camera.updateProjectionMatrix();
    }
    if (gameLeftRef.current && gameLeftRef.current.camera) {
      gameLeftRef.current.camera.fov = fov;
      gameLeftRef.current.camera.updateProjectionMatrix();
    }
    if (gameRightRef.current && gameRightRef.current.camera) {
      gameRightRef.current.camera.fov = fov;
      gameRightRef.current.camera.updateProjectionMatrix();
    }
  }, [fov]);

  useEffect(() => {
    soundManager.setMasterVolume(volume);
  }, [volume]);

  // Sync React sliders with active game instance camera parameters on startup
  useEffect(() => {
    const localGame = mode === 'duel' ? gameLeftRef.current : gameRef.current;
    if (localGame && localGame.cameraBasePos) {
      setCameraX(localGame.cameraBasePos.x);
      setCameraY(localGame.cameraBasePos.y);
      setCameraZ(localGame.cameraBasePos.z);
    }
  }, [gameRef.current, gameLeftRef.current, mode]);

  // Apply React camera position slider adjustments directly to Three.js game instances
  useEffect(() => {
    const updateGameCam = (game) => {
      if (game && game.cameraBasePos) {
        game.cameraBasePos.set(cameraX, cameraY, cameraZ);
      }
    };
    updateGameCam(gameRef.current);
    updateGameCam(gameLeftRef.current);
    updateGameCam(gameRightRef.current);
  }, [cameraX, cameraY, cameraZ]);

  useEffect(() => {
    document.body.classList.remove('fine-cursor');
    return () => {
      if (window.matchMedia('(pointer: fine)').matches) {
        document.body.classList.add('fine-cursor');
      }
    };
  }, []);

  useEffect(() => {
    if (gameModeConfig?.submode === 'controls') {
      setShowTutorial(true);
    }
  }, [gameModeConfig]);

  const [showPreviewPath, setShowPreviewPath] = useState(true);
  const [showHitPath, setShowHitPath] = useState(true);
  const [showPairingQr, setShowPairingQr] = useState(false);
  const [battingAssistEnabled, setBattingAssistEnabled] = useState(true);
  const [battingAssistStrength, setBattingAssistStrength] = useState(0.50);
  const [directSensorStreaming, setDirectSensorStreaming] = useState(false);
  const [mobileRates, setMobileRates] = useState({ sensorRate: 0, packetRate: 0 });
  const [graphicsQuality, setGraphicsQuality] = useState('high');
  const [showDuelIntro, setShowDuelIntro] = useState(false);
  const [myDuelRunsLog, setMyDuelRunsLog] = useState([]);
  const [oppDuelRunsLog, setOppDuelRunsLog] = useState([]);
  const [duelIntroText, setDuelIntroText] = useState('');
  const [duelIntroStage, setDuelIntroStage] = useState('names'); // 'names' or 'countdown'
  const [showWicketPenaltyFlash, setShowWicketPenaltyFlash] = useState(false);
  const duelStateRef = useRef(duelState);
  duelStateRef.current = duelState;

  useEffect(() => {
    if (mode === 'duel' && wicketDetails) {
      setShowWicketPenaltyFlash(false);
      const timer = setTimeout(() => {
        setShowWicketPenaltyFlash(true);
      }, 1200);
      return () => clearTimeout(timer);
    } else {
      setShowWicketPenaltyFlash(false);
    }
  }, [wicketDetails, mode]);

  useEffect(() => {
    const applyToGames = (g) => {
      if (g) {
        g.showPreviewPath = showPreviewPath;
        g.showHitPath = showHitPath;
        g.battingAssistEnabled = battingAssistEnabled;
        g.battingAssistStrength = battingAssistStrength;
        g.graphicsQuality = graphicsQuality;
      }
    };
    applyToGames(gameRef.current);
    applyToGames(gameLeftRef.current);
    applyToGames(gameRightRef.current);
  }, [showPreviewPath, showHitPath, battingAssistEnabled, battingAssistStrength, graphicsQuality]);

  useEffect(() => {
    if (socketRef.current && socketRef.current.connected) {
      socketRef.current.emit('change-direct-streaming', directSensorStreaming);
    }
  }, [directSensorStreaming]);

  const directStreamingRef = useRef(false);
  useEffect(() => {
    directStreamingRef.current = directSensorStreaming;
  }, [directSensorStreaming]);

  const peerConnectionRef = useRef(null);
  const dataChannelRef = useRef(null);
  
  const [desktopTransport, setDesktopTransport] = useState('Relay');
  const desktopPeerConnectionRef = useRef(null);
  const desktopDataChannelRef = useRef(null);
  const desktopIceQueueRef = useRef([]);
  
  const webrtcPingIntervalRef = useRef(null);
  const iceCandidatesQueueRef = useRef([]);

  useEffect(() => {
    if (mode !== 'duel' || duelState !== 'lobby' || !lobbyCanvasRef.current) return;

    // 1. Scene, Camera, Renderer
    const scene = new THREE.Scene();
    const bgColor = '#bae6fd';
    scene.background = new THREE.Color(bgColor);
    scene.fog = new THREE.FogExp2(bgColor, 0.008);

    const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.1, 150);

    const renderer = new THREE.WebGLRenderer({
      canvas: lobbyCanvasRef.current,
      antialias: true,
      alpha: true
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;

    // 2. Lighting
    const hemiLight = new THREE.HemisphereLight('#a5f3fc', '#1e3a1e', 0.65);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight('#ffedd5', 2.4);
    sunLight.position.set(26, 14, 10);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 0.5;
    sunLight.shadow.camera.far = 100;
    const d = 25;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0003;
    scene.add(sunLight);

    // 3. Ground Plane (Grass Circle)
    const grassCanvas = document.createElement('canvas');
    grassCanvas.width = 1024;
    grassCanvas.height = 1024;
    const gCtx = grassCanvas.getContext('2d');
    gCtx.fillStyle = '#22543d';
    gCtx.fillRect(0, 0, 1024, 1024);
    gCtx.fillStyle = '#2f7a4d';
    const stripeWidth = 64;
    for (let i = 0; i < 1024; i += stripeWidth * 2) {
      gCtx.fillRect(i, 0, stripeWidth, 1024);
    }
    gCtx.fillStyle = 'rgba(255, 255, 255, 0.04)';
    const horizontalWidth = 128;
    for (let j = 0; j < 1024; j += horizontalWidth) {
      gCtx.fillRect(0, j, 1024, 6);
    }
    for (let k = 0; k < 60000; k++) {
      const x = Math.random() * 1024;
      const y = Math.random() * 1024;
      gCtx.fillStyle = Math.random() > 0.5 ? '#1c3d27' : '#316e45';
      gCtx.fillRect(x, y, 1, 2 + Math.random() * 3);
    }

    const grassTex = new THREE.CanvasTexture(grassCanvas);
    grassTex.wrapS = THREE.RepeatWrapping;
    grassTex.wrapT = THREE.RepeatWrapping;
    grassTex.repeat.set(8, 8);

    const grassGeo = new THREE.CircleGeometry(60, 64);
    const grassMat = new THREE.MeshStandardMaterial({
      map: grassTex,
      roughness: 0.95,
      metalness: 0.02
    });
    const grass = new THREE.Mesh(grassGeo, grassMat);
    grass.rotation.x = -Math.PI / 2;
    grass.position.set(0, 0, 4.0);
    grass.receiveShadow = true;
    scene.add(grass);

    // 4. Pitch
    const pitchCanvas = document.createElement('canvas');
    pitchCanvas.width = 256;
    pitchCanvas.height = 1024;
    const pCtx = pitchCanvas.getContext('2d');
    pCtx.fillStyle = '#c5b083';
    pCtx.fillRect(0, 0, 256, 1024);
    const grad1 = pCtx.createRadialGradient(128, 950, 10, 128, 950, 150);
    grad1.addColorStop(0, '#9c8153');
    grad1.addColorStop(1, '#c5b083');
    pCtx.fillStyle = grad1;
    pCtx.fillRect(0, 800, 256, 224);
    const grad2 = pCtx.createRadialGradient(128, 70, 10, 128, 70, 150);
    grad2.addColorStop(0, '#9c8153');
    grad2.addColorStop(1, '#c5b083');
    pCtx.fillStyle = grad2;
    pCtx.fillRect(0, 0, 256, 200);
    pCtx.strokeStyle = '#ffffff';
    pCtx.lineWidth = 6;
    pCtx.beginPath();
    pCtx.moveTo(0, 890);
    pCtx.lineTo(256, 890);
    pCtx.stroke();
    pCtx.beginPath();
    pCtx.moveTo(0, 134);
    pCtx.lineTo(256, 134);
    pCtx.stroke();
    pCtx.lineWidth = 4;
    pCtx.beginPath();
    pCtx.moveTo(48, 890);
    pCtx.lineTo(48, 950);
    pCtx.moveTo(208, 890);
    pCtx.lineTo(208, 950);
    pCtx.moveTo(48, 134);
    pCtx.lineTo(48, 70);
    pCtx.moveTo(208, 134);
    pCtx.lineTo(208, 70);
    pCtx.stroke();

    const pitchTex = new THREE.CanvasTexture(pitchCanvas);
    const pitchGeo = new THREE.PlaneGeometry(3.05, 22.56);
    const pitchMat = new THREE.MeshStandardMaterial({
      map: pitchTex,
      roughness: 0.82,
      metalness: 0.02
    });
    const pitch = new THREE.Mesh(pitchGeo, pitchMat);
    pitch.rotation.x = -Math.PI / 2;
    pitch.position.set(0, 0.003, 0);
    pitch.receiveShadow = true;
    scene.add(pitch);

    // 5. Wickets
    const wickets = new THREE.Group();
    const stumpHeight = 0.71;
    const stumpRadius = 0.012;
    const stumpGeo = new THREE.CylinderGeometry(stumpRadius, stumpRadius, stumpHeight, 8);
    const woodenMat = new THREE.MeshStandardMaterial({ color: '#d97706', roughness: 0.6 });
    const positionsX = [-0.1, 0, 0.1];
    positionsX.forEach((xPos) => {
      const stump = new THREE.Mesh(stumpGeo, woodenMat);
      stump.position.set(xPos, stumpHeight / 2, 11.01);
      stump.castShadow = true;
      stump.receiveShadow = true;
      wickets.add(stump);
    });
    const bailLength = 0.11;
    const bailRadius = 0.008;
    const bailGeo = new THREE.CylinderGeometry(bailRadius, bailRadius, bailLength, 8);
    const bail1 = new THREE.Mesh(bailGeo, woodenMat);
    bail1.rotation.z = Math.PI / 2;
    bail1.position.set(-0.05, stumpHeight + bailRadius, 11.01);
    bail1.castShadow = true;
    wickets.add(bail1);
    const bail2 = new THREE.Mesh(bailGeo, woodenMat);
    bail2.rotation.z = Math.PI / 2;
    bail2.position.set(0.05, stumpHeight + bailRadius, 11.01);
    bail2.castShadow = true;
    wickets.add(bail2);
    positionsX.forEach((xPos) => {
      const stump = new THREE.Mesh(stumpGeo, woodenMat);
      stump.position.set(xPos, stumpHeight / 2, -11.01);
      stump.castShadow = true;
      stump.receiveShadow = true;
      wickets.add(stump);
    });
    const bowlerBail1 = new THREE.Mesh(bailGeo, woodenMat);
    bowlerBail1.rotation.z = Math.PI / 2;
    bowlerBail1.position.set(-0.05, stumpHeight + bailRadius, -11.01);
    bowlerBail1.castShadow = true;
    wickets.add(bowlerBail1);
    const bowlerBail2 = new THREE.Mesh(bailGeo, woodenMat);
    bowlerBail2.rotation.z = Math.PI / 2;
    bowlerBail2.position.set(0.05, stumpHeight + bailRadius, -11.01);
    bowlerBail2.castShadow = true;
    wickets.add(bowlerBail2);
    scene.add(wickets);

    // 6. Stands
    const standCanvas = document.createElement('canvas');
    standCanvas.width = 1024;
    standCanvas.height = 256;
    const sCtx = standCanvas.getContext('2d');
    const standGrad = sCtx.createLinearGradient(0, 0, 0, standCanvas.height);
    standGrad.addColorStop(0, '#0f172a');
    standGrad.addColorStop(0.3, '#1e293b');
    standGrad.addColorStop(0.7, '#334155');
    standGrad.addColorStop(1, '#475569');
    sCtx.fillStyle = standGrad;
    sCtx.fillRect(0, 0, standCanvas.width, standCanvas.height);
    const rows = 12;
    const cols = 128;
    const colors = ['#3b82f6', '#ef4444', '#10b981', '#f59e0b', '#ec4899', '#f8fafc', '#64748b', '#8b5cf6', '#06b6d4'];
    for (let r = 0; r < rows; r++) {
      const y = 30 + r * 18;
      sCtx.fillStyle = '#0f172a';
      sCtx.fillRect(0, y, standCanvas.width, 3);
      for (let c = 0; c < cols; c++) {
        if (Math.random() > 0.90) continue;
        const x = c * (standCanvas.width / cols) + (Math.random() - 0.5) * 3;
        sCtx.fillStyle = colors[Math.floor(Math.random() * colors.length)];
        sCtx.fillRect(x - 3, y - 6, 6, 6);
        sCtx.fillStyle = Math.random() > 0.5 ? '#fbcfe8' : '#fed7aa';
        sCtx.beginPath();
        sCtx.arc(x, y - 9, 2, 0, Math.PI * 2);
        sCtx.fill();
        sCtx.fillStyle = Math.random() > 0.4 ? '#1e293b' : '#b45309';
        sCtx.beginPath();
        sCtx.arc(x, y - 10, 1.8, Math.PI, 0);
        sCtx.fill();
      }
    }
    const standsTex = new THREE.CanvasTexture(standCanvas);
    standsTex.wrapS = THREE.RepeatWrapping;
    standsTex.repeat.set(6, 1);
    const standsGeo = new THREE.CylinderGeometry(45, 45, 12, 64, 1, true);
    const standsMat = new THREE.MeshStandardMaterial({
      map: standsTex,
      side: THREE.DoubleSide,
      roughness: 0.8,
      metalness: 0.1
    });
    const stands = new THREE.Mesh(standsGeo, standsMat);
    stands.position.set(0, 6.0, 4.0);
    scene.add(stands);

    // 7. Roof
    const roofGeo = new THREE.TorusGeometry(45, 1.0, 8, 64);
    const roofMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.6 });
    const roof = new THREE.Mesh(roofGeo, roofMat);
    roof.rotation.x = Math.PI / 2;
    roof.position.set(0, 12.0, 4.0);
    scene.add(roof);

    // 8. Banners
    const slogans = ['★ GO SIX! ★', '★ BOUNDARY! ★', '★ POWERPLAY ★', '★ CRICKET SIM ★', '★ MULTIPLAYER ★', '★ SURVIVAL ★'];
    const bannersGroup = new THREE.Group();
    for (let i = 0; i < slogans.length; i++) {
      const bAngle = (i / slogans.length) * Math.PI * 2;
      const br = 44.8;
      const bx = br * Math.sin(bAngle);
      const bz = 4.0 + br * Math.cos(bAngle);
      const bannerGeo = new THREE.PlaneGeometry(6, 2.5);
      const bCanvas = document.createElement('canvas');
      bCanvas.width = 256;
      bCanvas.height = 128;
      const bCtx = bCanvas.getContext('2d');
      const bGrad = bCtx.createLinearGradient(0, 0, 256, 128);
      if (i % 3 === 0) {
        bGrad.addColorStop(0, '#f59e0b');
        bGrad.addColorStop(1, '#ef4444');
      } else if (i % 3 === 1) {
        bGrad.addColorStop(0, '#3b82f6');
        bGrad.addColorStop(1, '#8b5cf6');
      } else {
        bGrad.addColorStop(0, '#10b981');
        bGrad.addColorStop(1, '#06b6d4');
      }
      bCtx.fillStyle = bGrad;
      bCtx.fillRect(0, 0, 256, 128);
      bCtx.strokeStyle = '#ffffff';
      bCtx.lineWidth = 6;
      bCtx.strokeRect(4, 4, 248, 120);
      bCtx.fillStyle = '#ffffff';
      bCtx.font = 'bold 26px sans-serif';
      bCtx.textAlign = 'center';
      bCtx.textBaseline = 'middle';
      bCtx.shadowColor = 'rgba(0,0,0,0.5)';
      bCtx.shadowBlur = 4;
      bCtx.fillText(slogans[i], 128, 64);
      const bTex = new THREE.CanvasTexture(bCanvas);
      const bMat = new THREE.MeshStandardMaterial({
        map: bTex,
        side: THREE.DoubleSide,
        roughness: 0.5
      });
      const banner = new THREE.Mesh(bannerGeo, bMat);
      banner.position.set(bx, 10.5, bz);
      banner.lookAt(0, 10.5, 4.0);
      bannersGroup.add(banner);
    }
    scene.add(bannersGroup);

    // 9. Boundary Advertisements
    const boardCanvas = document.createElement('canvas');
    boardCanvas.width = 512;
    boardCanvas.height = 64;
    const boardCtx = boardCanvas.getContext('2d');
    boardCtx.fillStyle = '#0f172a';
    boardCtx.fillRect(0, 0, 512, 64);
    boardCtx.strokeStyle = '#f59e0b';
    boardCtx.lineWidth = 4;
    boardCtx.strokeRect(0, 0, 512, 64);
    boardCtx.fillStyle = '#ffffff';
    boardCtx.font = 'bold 22px sans-serif';
    boardCtx.textAlign = 'center';
    boardCtx.fillText('★ CRICKET SIMULATOR ★', 256, 38);
    const boardTex = new THREE.CanvasTexture(boardCanvas);
    boardTex.wrapS = THREE.RepeatWrapping;
    boardTex.repeat.set(16, 1);
    const boardGeo = new THREE.CylinderGeometry(34.9, 34.9, 0.4, 64, 1, true);
    const boardMat = new THREE.MeshStandardMaterial({ map: boardTex, side: THREE.DoubleSide, roughness: 0.7 });
    const boardMesh = new THREE.Mesh(boardGeo, boardMat);
    boardMesh.position.set(0, 0.2, 4.0);
    scene.add(boardMesh);

    // 10. Floodlights
    const towerGroup = new THREE.Group();
    const towerAngles = [Math.PI / 4, 3 * Math.PI / 4, -Math.PI / 4, -3 * Math.PI / 4];
    towerAngles.forEach((angle) => {
      const r = 46.5;
      const lx = r * Math.sin(angle);
      const lz = 4.0 + r * Math.cos(angle);
      const poleGeo = new THREE.CylinderGeometry(0.18, 0.4, 22, 8);
      const poleMat = new THREE.MeshStandardMaterial({ color: '#475569', metalness: 0.6, roughness: 0.3 });
      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.set(lx, 11, lz);
      towerGroup.add(pole);
      const headGeo = new THREE.BoxGeometry(2.8, 1.8, 0.4);
      const headMat = new THREE.MeshStandardMaterial({ color: '#1e293b' });
      const head = new THREE.Mesh(headGeo, headMat);
      head.position.set(lx, 22, lz);
      head.lookAt(0, 1.5, 4.0);
      const bulbGeo = new THREE.SphereGeometry(0.15, 8, 8);
      const bulbMat = new THREE.MeshBasicMaterial({ color: '#fffbeb' });
      for (let xOff = -1.0; xOff <= 1.0; xOff += 0.5) {
        for (let yOff = -0.6; yOff <= 0.6; yOff += 0.4) {
          const bulb = new THREE.Mesh(bulbGeo, bulbMat);
          bulb.position.set(xOff, yOff, 0.22);
          head.add(bulb);
        }
      }
      towerGroup.add(head);
      const beamGeo = new THREE.CylinderGeometry(0.5, 12, 28, 16, 1, true);
      const beamMat = new THREE.MeshBasicMaterial({
        color: '#ffedd5',
        transparent: true,
        opacity: 0.08,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false
      });
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.position.set(lx, 21.5, lz);
      beam.lookAt(0, 0.2, 4.0);
      beam.rotateX(Math.PI / 2);
      towerGroup.add(beam);
    });
    scene.add(towerGroup);

    // 11. Sun & Clouds
    const sunGeo = new THREE.BoxGeometry(5.0, 5.0, 5.0);
    const sunMat = new THREE.MeshBasicMaterial({ color: '#fef08a' });
    const sunMesh = new THREE.Mesh(sunGeo, sunMat);
    sunMesh.position.set(41.6, 22.4, 16.0);
    scene.add(sunMesh);

    const clouds = [];
    const cloudMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.95,
      metalness: 0.05,
      transparent: true,
      opacity: 0.85
    });
    const cloudConfigs = [
      { x: -35, z: -35, y: 22, scaleX: 14, scaleZ: 7 },
      { x: 28, z: -20, y: 26, scaleX: 12, scaleZ: 9 },
      { x: -22, z: 25, y: 20, scaleX: 9, scaleZ: 9 },
      { x: 32, z: 30, y: 25, scaleX: 16, scaleZ: 7 }
    ];
    cloudConfigs.forEach((cfg) => {
      const cloudGroup = new THREE.Group();
      const baseGeo = new THREE.BoxGeometry(cfg.scaleX, 1.6, cfg.scaleZ);
      const base = new THREE.Mesh(baseGeo, cloudMat);
      base.castShadow = true;
      base.receiveShadow = true;
      cloudGroup.add(base);
      const topGeo = new THREE.BoxGeometry(cfg.scaleX * 0.65, 1.2, cfg.scaleZ * 0.7);
      const topMesh = new THREE.Mesh(topGeo, cloudMat);
      topMesh.position.set(cfg.scaleX * 0.1, 1.3, -cfg.scaleZ * 0.05);
      topMesh.castShadow = true;
      topMesh.receiveShadow = true;
      cloudGroup.add(topMesh);
      const sideGeo = new THREE.BoxGeometry(cfg.scaleX * 0.5, 1.0, cfg.scaleZ * 0.5);
      const sideMesh = new THREE.Mesh(sideGeo, cloudMat);
      sideMesh.position.set(-cfg.scaleX * 0.2, -0.7, cfg.scaleZ * 0.1);
      sideMesh.castShadow = true;
      sideMesh.receiveShadow = true;
      cloudGroup.add(sideMesh);
      cloudGroup.position.set(cfg.x, cfg.y, cfg.z);
      scene.add(cloudGroup);
      clouds.push({
        mesh: cloudGroup,
        speed: 0.2 + Math.random() * 0.3,
        initialX: cfg.x
      });
    });

    let time = 0;
    let reqId;
    const clock = new THREE.Clock();
    const animate = () => {
      reqId = requestAnimationFrame(animate);
      const dt = clock.getDelta();
      time += dt * 0.035;
      camera.position.x = 30 * Math.sin(time);
      camera.position.z = 4.0 + 30 * Math.cos(time);
      camera.position.y = 8.0 + 3.0 * Math.sin(time * 0.5);
      camera.lookAt(0, 2.0, 4.0);
      clouds.forEach(c => {
        c.mesh.position.x += c.speed * dt;
        if (c.mesh.position.x > 65) {
          c.mesh.position.x = -65;
        }
      });
      renderer.render(scene, camera);
    };
    animate();

    const handleResize = () => {
      if (!lobbyCanvasRef.current) return;
      const w = window.innerWidth;
      const h = window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };
    window.addEventListener('resize', handleResize);

    return () => {
      cancelAnimationFrame(reqId);
      window.removeEventListener('resize', handleResize);
      renderer.dispose();
    };
  }, [mode, duelState]);

  const ballsRef = useRef(0);
  useEffect(() => {
    ballsRef.current = balls;
  }, [balls]);

  const currentBallIndexRef = useRef(0);
  const lastProcessedBallIndexRef = useRef({ slot1: -1, slot2: -1 });
  useEffect(() => {
    currentBallIndexRef.current = currentBallIndex;
  }, [currentBallIndex]);

  const matchSeedRef = useRef(matchSeed);
  useEffect(() => {
    matchSeedRef.current = matchSeed;
  }, [matchSeed]);

  const sendToOpponent = (type, payload) => {
    const msg = { type, ...payload };
    if (desktopDataChannelRef.current && desktopDataChannelRef.current.readyState === 'open') {
      desktopDataChannelRef.current.send(JSON.stringify(msg));
    } else if (socketRef.current && socketRef.current.connected) {
      socketRef.current.emit('desktop-relay', msg);
    }
  };

  const preparedBallRef = useRef({ rngX: 0.5, rngY: 0.5, rngSpin: 0.5, lineOffset: 0, lengthOffset: 0, speedOffset: 0 });
  const bowlerMemoryRef = useRef({
    currentOverPlan: null,
    riskBudgetRemaining: 100,
    overCounts: { yorker: 0, bouncer: 0, slower_ball: 0, stock: 0 },
    recentDeliveries: [], // [{ line, length, movement, speed }]
    batterOffsideEMA: 0.50, // EMA of offside scoring vs legside (init 50%)
    scoringShotsCount: 0,
    ballsFacedCount: 0,
    lastBoundaryBall: -1
  });
  const prepareNextBallRef = useRef(null);
  const lastSubmittedTimeRef = useRef(0);

  const [sliderSpeed, setSliderSpeed] = useState(75);
  const [deliveryLength, setDeliveryLength] = useState('good');
  const [deliveryLine, setDeliveryLine] = useState('middle');
  const [deliveryMovement, setDeliveryMovement] = useState('none');

  const slidersRef = useRef({ speed: 75, length: 'good', line: 'middle', movement: 'none' });
  useEffect(() => {
    slidersRef.current = { speed: sliderSpeed, length: deliveryLength, line: deliveryLine, movement: deliveryMovement };
  }, [sliderSpeed, deliveryLength, deliveryLine, deliveryMovement]);
  // Bind socket connection from prop
  useEffect(() => {
    if (!socket) return;
    socketRef.current = socket;
    window.__debugSocket = socket;
    window.__debugRoomInfo = { role, localSlot, roomCode, mode };
    setSocketForLogging(socket);
    updateDebugState('socket', 'Connected ✅');

    if (mode === 'duel') {
      socket.emit('duel-get-status', roomCode);
      socket.emit('update-name', { roomCode, slot: localSlot, playerName: localPlayerName });
      socket.emit('change-control-mode', { roomCode, slot: localSlot, controlMode: controlModeRef.current });
      if (role === 'host') {
        // Use the current selected overs limit ref instead of the initial prop to prevent overwriting user selection
        const oversVal = parseInt(oversLimitRef.current) || 1;
        socket.emit('duel-init', { roomCode, matchLength: oversVal * 6 });
      }
    }

    const setupDataChannel = (dc) => {
      dc.onopen = () => {
        setWebrtcState('WebRTC Connected');
        setDiagnosticsLog('DC Opened');
        log('webrtc_connected', { role: 'desktop' });
        updateDebugState('webrtc', 'Connected ✅');
        
        if (webrtcPingIntervalRef.current) clearInterval(webrtcPingIntervalRef.current);
        webrtcPingIntervalRef.current = setInterval(() => {
          if (dc.readyState === 'open') {
            dc.send(JSON.stringify({ type: 'webrtc-ping', timestamp: Date.now() }));
          }
        }, 2000);
      };
      dc.onclose = () => {
        setDiagnosticsLog('DC Closed');
        updateDebugState('webrtc', 'Disconnected ❌');
        if (webrtcPingIntervalRef.current) {
          clearInterval(webrtcPingIntervalRef.current);
          webrtcPingIntervalRef.current = null;
        }
      };
      dc.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type === 'webrtc-pong') {
            const rtt = Date.now() - data.timestamp;
            setWebrtcPing(rtt);
            window.__debugLatestRTT = rtt;
          } else if (data.qx !== undefined) {
            packetCountRef.current++;
            window.__debugReceivedCount = (window.__debugReceivedCount || 0) + 1;
            window.__debugLatestPhoneSensorHz = data.phoneSensorHz;
            window.__debugLatestPhoneSentHz = data.phoneSentHz;
            window.__debugLatestPhoneQuat = { x: data.qx, y: data.qy, z: data.qz, w: data.qw };
            window.__debugLatestPhoneTimestamp = data.timestamp;
            window.__debugLastReceivedPacketTime = Date.now();
            window.__debugTransportMode = 'webrtc';
            updatePhoneTelemetry(data);

            if (packetCountRef.current % 100 === 0) {
              // Muted WebRTC Quat log
            }
            if (data.calibrate) {
              handleCalibrateSuccess(data);
            }
            if (transportModeRef.current === 'webrtc') {
              const localGame = mode === 'duel' ? gameLeftRef.current : gameRef.current;
              if (localGame) {
                const phoneQ = new THREE.Quaternion(data.qx, data.qy, data.qz, data.qw);
                // Muted bat controlMode log
                localGame.updateOrientationQ(phoneQ, data.timestamp);
              } else {
                console.warn('[ORIENTATION][WebRTC-qx] localGame is NULL. mode=' + mode);
              }
            }
          } else if (data.alpha !== undefined) {
            packetCountRef.current++;
            updatePhoneTelemetry(data);
            if (data.calibrate) {
              handleCalibrateSuccess(data);
            }
            if (transportModeRef.current === 'webrtc') {
              // In duel mode the WebRTC channel is always paired to the LOCAL (left) game
              const localGame = mode === 'duel' ? gameLeftRef.current : gameRef.current;
              if (localGame) {
                console.log('[ORIENTATION][WebRTC-alpha] game.controlMode=' + localGame.controlMode, { alpha: data.alpha, beta: data.beta, gamma: data.gamma });
                localGame.updateOrientation(data.alpha, data.beta, data.gamma);
              } else {
                console.warn('[ORIENTATION][WebRTC-alpha] localGame is NULL. mode=' + mode);
              }
            }
          }
        } catch (err) {
          console.error('Error parsing WebRTC data channel packet:', err);
        }
      };
    };

    const initiateWebRTC = async () => {
      setWebrtcState('WebRTC Connecting');
      setDiagnosticsLog('PC Init');

      if (peerConnectionRef.current) {
        peerConnectionRef.current.close();
      }
      iceCandidatesQueueRef.current = [];

      const pc = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
      });
      peerConnectionRef.current = pc;
      window.__debugPeerConnection = pc;

      const dc = pc.createDataChannel('controller-input', {
        ordered: false,
        maxRetransmits: 0
      });
      dataChannelRef.current = dc;
      window.__debugDataChannel = dc;
      setupDataChannel(dc);

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          socket.emit('webrtc-signal', { candidate: event.candidate });
        }
      };

      pc.onconnectionstatechange = () => {
        setDiagnosticsLog(`State: ${pc.connectionState}`);
        if (pc.connectionState === 'connected') {
          setWebrtcState('WebRTC Connected');
          updateDebugState('webrtc', 'Connected ✅');
        } else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          setWebrtcState('WebRTC Failed');
          log('webrtc_failed', { state: pc.connectionState });
          updateDebugState('webrtc', 'Failed ❌');
        }
      };

      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socket.emit('webrtc-signal', { sdp: pc.localDescription });
        setDiagnosticsLog('Offer Sent');
        log('webrtc_offer_sent');
      } catch (err) {
        console.error('Failed to create WebRTC offer:', err);
        setWebrtcState('WebRTC Failed');
        setDiagnosticsLog('Offer Err');
      }
    };

    const handleOpponentMessage = (data) => {
      if (data.type === 'bat-state-update') {
        // Stale packet protection
        if (data.ballIndex !== undefined && data.ballIndex < currentBallIndexRef.current) return;
        if (gameRightRef.current) {
          gameRightRef.current.pushReplicaState(data);
        }
      } else if (data.type === 'shot-result') {
        // Stale packet protection
        if (data.ballIndex !== undefined && data.ballIndex !== currentBallIndexRef.current) return;
        if (gameRightRef.current) {
          gameRightRef.current.applyOpponentShot(data);
        }
      }
    };

    const initiateDesktopWebRTC = async (isInitiator = true, remoteOffer = null) => {
      console.log("Desktop WebRTC: Initializing. Initiator =", isInitiator);
      if (desktopPeerConnectionRef.current) {
        try {
          desktopPeerConnectionRef.current.close();
        } catch (e) {}
      }
      desktopIceQueueRef.current = [];

      const pc = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
      });
      desktopPeerConnectionRef.current = pc;
      window.__debugDesktopPeerConnection = pc;

      const setupDesktopDataChannel = (dc) => {
        dc.onopen = () => {
          console.log("Desktop P2P: WebRTC Data Channel opened!");
          console.log(
            "[TRANSPORT MODE]",
            {
              connectionState: pc.connectionState,
              dataChannelState: dc.readyState
            }
          );
          setDesktopTransport('Direct P2P');
        };
        dc.onclose = () => {
          console.log("Desktop P2P: WebRTC Data Channel closed.");
          console.log(
            "[TRANSPORT MODE]",
            {
              connectionState: pc.connectionState,
              dataChannelState: dc.readyState
            }
          );
          setDesktopTransport('Relay');
        };
        dc.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data);
            handleOpponentMessage(data);
          } catch (err) {
            console.error("Desktop P2P: Fail to parse packet:", err);
          }
        };
      };

      if (isInitiator) {
        const dc = pc.createDataChannel('desktop-sync', {
          ordered: false,
          maxRetransmits: 0
        });
        desktopDataChannelRef.current = dc;
        window.__debugDesktopDataChannel = dc;
        setupDesktopDataChannel(dc);
      } else {
        pc.ondatachannel = (event) => {
          const dc = event.channel;
          desktopDataChannelRef.current = dc;
          window.__debugDesktopDataChannel = dc;
          setupDesktopDataChannel(dc);
        };
      }

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          socket.emit('desktop-webrtc-signal', { candidate: event.candidate });
        }
      };

      pc.onconnectionstatechange = () => {
        console.log(`Desktop PC State: ${pc.connectionState}`);
        console.log(
          "[TRANSPORT MODE]",
          {
            connectionState: pc.connectionState,
            dataChannelState: desktopDataChannelRef.current?.readyState || 'none'
          }
        );
        if (pc.connectionState === 'connected') {
          setDesktopTransport('Direct P2P');
        } else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          setDesktopTransport('Relay');
        }
      };

      try {
        if (isInitiator) {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          socket.emit('desktop-webrtc-signal', { sdp: pc.localDescription });
        } else if (remoteOffer) {
          await pc.setRemoteDescription(new RTCSessionDescription(remoteOffer));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          socket.emit('desktop-webrtc-signal', { sdp: pc.localDescription });

          // Process queued candidates
          while (desktopIceQueueRef.current.length > 0) {
            const cand = desktopIceQueueRef.current.shift();
            try {
              await pc.addIceCandidate(new RTCIceCandidate(cand));
            } catch (e) {
              console.error("Desktop: Fail to add candidate:", e);
            }
          }
        }
      } catch (err) {
        console.error("Desktop: WebRTC setup error:", err);
        setDesktopTransport('Relay');
      }
    };

    socket.on('sync-autobowl', (enabled) => {
      setAutoBowlEnabled(enabled);
    });

     const onControllerConnected = ({ role: controllerRole }) => {
       console.log(`[DESKTOP_SOCKET] controller-connected received! controllerRole=${controllerRole}. Local role=${role}`);
       // Normalize server-sent 'playerA'/'playerB' to 'host'/'guest' for comparison
       let normalizedControllerRole = controllerRole;
       if (controllerRole === 'playerA') normalizedControllerRole = 'host';
       if (controllerRole === 'playerB') normalizedControllerRole = 'guest';
       // In duel mode only accept our own controller, not the opponent's
       if (mode === 'duel' && normalizedControllerRole !== role) {
         console.log(`[DESKTOP_SOCKET] Ignoring opponent's controller-connected event (role mismatch).`);
         return;
       }

       setControllerConnected(true);
       setStatus('playing');
       // Only auto‑switch to phone if the game hasn't launched yet (launchedRef is false)
       if (!launchedRef.current && controlModeRef.current !== 'mouse') {
         setControlMode('phone');
       }
       setStatusMsg('Controller connected! Calibrate and swing!');
       setDiagnosticsLog('Ctrl Connected');
       trackEvent('controller_connected', { role: controllerRole });
       
       socket.emit('change-transport', transportModeRef.current);
       socket.emit('change-direct-streaming', directStreamingRef.current);
       socket.emit('sync-autobowl', autoBowlEnabledRef.current);
       initiateWebRTC();
      };
      socket.on('controller-connected', onControllerConnected);
 
     if (initialControllerConnected) {
       socket.emit('change-transport', transportModeRef.current);
       socket.emit('change-direct-streaming', directStreamingRef.current);
       socket.emit('sync-autobowl', autoBowlEnabledRef.current);
       initiateWebRTC();
     }
 
     const onControllerDisconnected = ({ role: controllerRole } = {}) => {
        console.log(`[DESKTOP_SOCKET] controller-disconnected received! controllerRole=${controllerRole}. Local role=${role}`);
        // In duel mode, ignore disconnect events from the opponent's controller
        if (mode === 'duel' && controllerRole) {
          let normalizedControllerRole = controllerRole;
          if (controllerRole === 'playerA') normalizedControllerRole = 'host';
          if (controllerRole === 'playerB') normalizedControllerRole = 'guest';
          if (normalizedControllerRole !== role) return;
        }
        setControllerConnected(false);
        if (controlModeRef.current === 'phone') {
          setStatus('controller-disconnected');
          setStatusMsg('Controller disconnected. Waiting to reconnect...');
        }
        setDiagnosticsLog('Ctrl Disconnected');
        updateDebugState('webrtc', 'Disconnected ❌');
        if (peerConnectionRef.current) {
          peerConnectionRef.current.close();
          peerConnectionRef.current = null;
        }
        if (webrtcPingIntervalRef.current) {
          clearInterval(webrtcPingIntervalRef.current);
          webrtcPingIntervalRef.current = null;
        }
        setWebrtcState('Signaling Connected');
      };
      socket.on('controller-disconnected', onControllerDisconnected);

    // Receive WebRTC signaling updates
    socket.on('webrtc-signal', async (data) => {
      const pc = peerConnectionRef.current;
      
      try {
        if (data.sdp) {
          if (data.sdp.type === 'answer') {
            setDiagnosticsLog('Ans Recv');
            if (pc) {
              await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
              while (iceCandidatesQueueRef.current.length > 0) {
                const cand = iceCandidatesQueueRef.current.shift();
                try {
                  await pc.addIceCandidate(new RTCIceCandidate(cand));
                } catch (candErr) {
                  console.error('Failed to add queued candidate:', candErr);
                }
              }
            }
          }
        } else if (data.candidate) {
          setDiagnosticsLog('Cand Recv');
          if (pc && pc.remoteDescription) {
            await pc.addIceCandidate(new RTCIceCandidate(data.candidate));
          } else {
            iceCandidatesQueueRef.current.push(data.candidate);
          }
        }
      } catch (err) {
        console.error('Error handling remote WebRTC signal:', err);
        setDiagnosticsLog('Sig Err');
      }
    });

    // Batting Duel Listeners
    socket.on('room-state', (newRoomState) => {
      console.log(
        "[ROOM STATE RECEIVED]",
        JSON.stringify(newRoomState, null, 2)
      );
      setRoomState(newRoomState);
      if (newRoomState) {
        if (newRoomState.matchLength) {
          setOversLimit((newRoomState.matchLength / 6).toString());
        }
        window.__debugRoomInfo = {
          role,
          localSlot,
          roomCode,
          matchSeed: newRoomState.matchSeed,
          currentBall: newRoomState.currentBall,
          mode
        };
        const localSlotInfo = localSlot === 1 ? newRoomState.slot1 : newRoomState.slot2;
        const opponentSlotInfo = localSlot === 1 ? newRoomState.slot2 : newRoomState.slot1;
        setOpponentConnected(!!opponentSlotInfo.desktopConnected);
        setControllerConnected(!!localSlotInfo.phoneConnected);
      }
    });

    socket.on('guest-desktop-connected', () => {
      console.log("Desktop WebRTC: Guest desktop joined the room.");
      setOpponentConnected(true);
    });

    socket.on('opponent-disconnected', () => {
      console.warn("Desktop WebRTC: Opponent disconnected. Triggering forfeit.");
      const winner = role === 'host' ? 'host' : 'guest';
      setForfeitWinner(winner);
      setDuelState('finished');
      trackEvent('duel_forfeit_triggered', {
        room_code: roomCode,
        winner_by_forfeit: winner,
        your_role: role,
      });
    });

    socket.on('desktop-relay', (data) => {
      handleOpponentMessage(data);
    });

    socket.on('desktop-webrtc-signal', async (data) => {
      console.log("Desktop WebRTC: Received signaling data:", data);
      const pc = desktopPeerConnectionRef.current;
      try {
        if (data.sdp) {
          if (data.sdp.type === 'offer') {
            console.log("Desktop WebRTC: Received remote offer, answering...");
            await initiateDesktopWebRTC(false, data.sdp);
          } else if (data.sdp.type === 'answer') {
            console.log("Desktop WebRTC: Received remote answer...");
            if (pc) {
              await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
              while (desktopIceQueueRef.current.length > 0) {
                const cand = desktopIceQueueRef.current.shift();
                try {
                  await pc.addIceCandidate(new RTCIceCandidate(cand));
                } catch (e) {
                  console.error("Desktop WebRTC: failed to add ICE candidate:", e);
                }
              }
            }
          }
        } else if (data.candidate) {
          if (pc && pc.remoteDescription) {
            await pc.addIceCandidate(new RTCIceCandidate(data.candidate));
          } else {
            desktopIceQueueRef.current.push(data.candidate);
          }
        }
      } catch (err) {
        console.error("Desktop WebRTC: Error handling signaling message:", err);
      }
    });

    socket.on('duel-start', (data) => {
      const seed = data?.deliverySeed || matchSeedRef.current;
      setMatchSeed(seed);
      console.log(
        "[DUEL STATE]",
        {
          currentBallIndex: 0,
          matchSeed: seed,
          waitingForBowl: false,
          countdownActive: true
        }
      );
      
      // Load current lobby player names
      const p1 = roomStateRef.current?.slot1?.playerName || 'HOST';
      const p2 = roomStateRef.current?.slot2?.playerName || 'CHALLENGER';
      
      setDuelIntroStage('names');
      setDuelIntroText(`${p1} VS ${p2}`);
      setShowDuelIntro(true);

      setMyDuelRunsLog([]);
      setOppDuelRunsLog([]);

      setDuelState('playing');
      setWaitingForBowl(false);
      setDuelBowlReady({ host: false, guest: false });

      trackEvent('duel_match_started', {
        room_code: roomCode,
        role,
        player_host: p1,
        player_guest: p2,
        overs: oversLimit,
        seed,
      });

      // Host establishes WebRTC connection
      if (role === 'host') {
        initiateDesktopWebRTC(true);
      }

      // Step-by-step intro timer sequence:
      // Show ABC VS XYZ for 2 seconds
      setTimeout(() => {
        setDuelIntroStage('countdown');
        setDuelIntroText('3');
        // Countdown sequence
        setTimeout(() => {
          setDuelIntroText('2');
          setTimeout(() => {
            setDuelIntroText('1');
            setTimeout(() => {
              setDuelIntroText('PLAY!');
              setTimeout(() => {
                setShowDuelIntro(false);
                // Start the actual first ball countdown ONLY after the intro ends!
                startCountdown();
              }, 800);
            }, 1000);
          }, 1000);
        }, 1000);
      }, 2000);
    });

    socket.on('duel-initialized', ({ matchLength }) => {
      console.log(`[CLIENT] duel-initialized matching length=${matchLength}`);
      setOversLimit((matchLength / 6).toString());
    });

    socket.on('duel-bowl-ready-status', (status) => {
      setDuelBowlReady({ host: status.host || false, guest: status.guest || false });
    });

    socket.on('duel-score-update', ({ scores, wickets: wicks, balls: bProgress, lastOutcome, lastBallOutcomes }) => {
      setDuelScores(scores);
      setDuelWickets(wicks);
      setDuelBallsProgress(bProgress);

      // Log server scores
      console.log(
        "[SERVER SCORE]",
        {
          slot1Score: scores.host,
          slot2Score: scores.guest,
          slot1Wickets: wicks.host,
          slot2Wickets: wicks.guest
        }
      );

      // Update both game instances' scoreboard variables and jumbotrons
      if (gameLeftRef.current) {
        const gl = gameLeftRef.current;
        gl.score = role === 'host' ? scores.host : scores.guest;
        gl.wicketsCount = role === 'host' ? wicks.host : wicks.guest;
        gl.ballsCount = role === 'host' ? bProgress.host : bProgress.guest;
        gl.updateJumbotron();
      }
      if (gameRightRef.current) {
        const gr = gameRightRef.current;
        gr.score = role === 'host' ? scores.guest : scores.host;
        gr.wicketsCount = role === 'host' ? wicks.guest : wicks.host;
        gr.ballsCount = role === 'host' ? bProgress.guest : bProgress.host;
        gr.updateJumbotron();
      }

      if (lastBallOutcomes) {
        // gameRightRef is always the opponent REPLICA.
        // Only apply cosmetic outcomes to the replica for the opponent's slot.
        // slot1 = host's ball: applies to replica if I'm the guest
        // slot2 = guest's ball: applies to replica if I'm the host
        const opponentSlot = (role === 'host') ? 'slot2' : 'slot1';

        if (lastBallOutcomes[opponentSlot] && gameRightRef.current) {
          const opponentOutcome = lastBallOutcomes[opponentSlot];
          if (opponentOutcome.outcomeType === 'WICKET' && opponentOutcome.dismissalType === 'caught') {
            gameRightRef.current.applyOpponentCatch(opponentOutcome.catchFielderId, opponentOutcome.catchPosition);
          } else {
            gameRightRef.current.triggerCosmeticOutcome(opponentOutcome);
          }
        }

        // Trigger sounds for opponent outcome when it lands
        ['slot1', 'slot2'].forEach(slotKey => {
          const outcome = lastBallOutcomes[slotKey];
          const scorer = (slotKey === 'slot1') ? 'host' : 'guest';
          if (outcome && outcome.ballIndex !== undefined && outcome.ballIndex > soundProcessedBallIndexRef.current[slotKey]) {
            soundProcessedBallIndexRef.current[slotKey] = outcome.ballIndex;
            // We only play sounds for the OPPONENT (local player already got local sounds).
            if (scorer !== role) {
              if (outcome.outcomeType === 'SIX' || outcome.outcomeType === 'FOUR') {
                soundManager.triggerCheer();
              }
              if (outcome.dismissalType === 'bowled') {
                soundManager.playWicket();
              } else if (outcome.dismissalType === 'caught') {
                soundManager.playBall();
                soundManager.playWicket();
              }
            }
          }
        });

        // Sync flashing: only flash when BOTH players have completed the shot for this ball
        const o1 = lastBallOutcomes.slot1;
        const o2 = lastBallOutcomes.slot2;
        if (o1 && o2 && o1.ballIndex === o2.ballIndex && o1.ballIndex > lastProcessedBallIndexRef.current.slot1) {
          lastProcessedBallIndexRef.current.slot1 = o1.ballIndex;
          lastProcessedBallIndexRef.current.slot2 = o2.ballIndex;

          const getOutcomeText = (outcome) => {
            if (outcome.outcomeType === 'SIX') return '6';
            if (outcome.outcomeType === 'FOUR') return '4';
            if (outcome.outcomeType === 'WICKET') return 'OUT';
            if (outcome.outcomeType === 'RUN') return `${outcome.runs}`;
            return 'DOT';
          };

          const hostOutcome = getOutcomeText(o1);
          const guestOutcome = getOutcomeText(o2);

          const leftOutcome = (role === 'host') ? hostOutcome : guestOutcome;
          const rightOutcome = (role === 'host') ? guestOutcome : hostOutcome;

          setDuelLeftFlash(leftOutcome);
          setDuelRightFlash(rightOutcome);

          if (leftOutcome === 'OUT') {
            setTimeout(() => {
              setDuelLeftFlash('-3');
            }, 850);
          }
          if (rightOutcome === 'OUT') {
            setTimeout(() => {
              setDuelRightFlash('-3');
            }, 850);
          }

          setTimeout(() => {
            setDuelLeftFlash(null);
            setDuelRightFlash(null);
          }, 1800);
        }
      }
    });

    socket.on('duel-next-ball', ({ nextBallIndex }) => {
      console.log(
        "[DUEL STATE]",
        {
          currentBallIndex: nextBallIndex,
          matchSeed: matchSeedRef.current,
          waitingForBowl: false,
          countdownActive: true
        }
      );
      const limit = parseInt(oversLimitRef.current) * 6;
      if (nextBallIndex < limit) {
        setTimeout(() => {
          setCurrentBallIndex(nextBallIndex);
          setWaitingForBowl(false);
          setDuelBowlReady({ host: false, guest: false });
          startCountdown();
        }, 2600);
      } else {
        setTimeout(() => {
          console.log("[DUEL MATCH] All balls completed. Waiting for server duel-match-finished broadcast...");
        }, 2600);
      }
    });

    const handleDuelReset = ({ matchSeed: newSeed }) => {
      hasTrackedGameStartRef.current = false;
      setMatchSeed(newSeed);
      setDuelScores({ host: 0, guest: 0 });
      setDuelWickets({ host: 0, guest: 0 });
      setDuelBallsProgress({ host: 0, guest: 0 });
      setCurrentBallIndex(0);
      setDuelState('lobby');
      setScore(0);
      setBalls(0);
      setRunsLog([]);
      setHitSpeed('');
      setForfeitWinner(null);
      setDuelWinner(null);
      setPlayAgainRequested(false);
      
      // Reset the flash outcomes message index tracking
      lastProcessedBallIndexRef.current = { slot1: -1, slot2: -1 };

      // Reset the local game instances if they exist
      if (gameLeftRef.current) {
        const gl = gameLeftRef.current;
        gl.score = 0;
        gl.balls = 0;
        gl.wicketsCount = 0;
        gl.ballsCount = 0;
        gl.currentBallIndex = 0;
        gl.runsLog = [];
        gl.updateJumbotron();
        gl.ballInFlight = false;
        gl.gameStatus = 'ready';
        gl.ballState = 'none';
        gl.wicketType = null;
        if (gl.batGroup) {
          gl.batGroup.visible = true;
          gl.batGroup.position.set(0.0, 1.12, 8.84);
          gl.batGroup.quaternion.set(0, 0, 0, 1);
        }
        gl.catchingFielder = null;
        gl.bowlerRunupActive = false;
        gl.bowlerRunupTime = 0.0;
        gl.bowlerRunupParams = null;
        gl.bowlerRunupPreloaded = false;
        if (gl.bowlerGroup) gl.bowlerGroup.position.set(0, 0, -11.8);
        if (gl.bowlerLeftLeg) gl.bowlerLeftLeg.rotation.x = 0;
        if (gl.bowlerRightLeg) gl.bowlerRightLeg.rotation.x = 0;
        if (gl.bowlerLeftArm) gl.bowlerLeftArm.rotation.x = 0;
        if (gl.bowlerShoulderPivot) gl.bowlerShoulderPivot.rotation.x = Math.PI * 0.8;
        if (gl.fakeBall) gl.fakeBall.visible = true;
        if (gl.pitchMarker) gl.pitchMarker.visible = false;
      }
      if (gameRightRef.current) {
        const gr = gameRightRef.current;
        gr.score = 0;
        gr.balls = 0;
        gr.wicketsCount = 0;
        gr.ballsCount = 0;
        gr.currentBallIndex = 0;
        gr.runsLog = [];
        gr.updateJumbotron();
        gr.ballInFlight = false;
        gr.gameStatus = 'ready';
        gr.ballState = 'none';
        gr.wicketType = null;
        if (gr.batGroup) {
          gr.batGroup.visible = true;
          gr.batGroup.position.set(0.0, 1.12, 8.84);
          gr.batGroup.quaternion.set(0, 0, 0, 1);
        }
        gr.replicaBuffer = []; // Clear the old replica packets to prevent immediate stickiness/teleports
        gr.catchingFielder = null;
        gr.bowlerRunupActive = false;
        gr.bowlerRunupTime = 0.0;
        gr.bowlerRunupParams = null;
        gr.bowlerRunupPreloaded = false;
        if (gr.bowlerGroup) gr.bowlerGroup.position.set(0, 0, -11.8);
        if (gr.bowlerLeftLeg) gr.bowlerLeftLeg.rotation.x = 0;
        if (gr.bowlerRightLeg) gr.bowlerRightLeg.rotation.x = 0;
        if (gr.bowlerLeftArm) gr.bowlerLeftArm.rotation.x = 0;
        if (gr.bowlerShoulderPivot) gr.bowlerShoulderPivot.rotation.x = Math.PI * 0.8;
        if (gr.fakeBall) gr.fakeBall.visible = true;
        if (gr.pitchMarker) gr.pitchMarker.visible = false;
      }
    };

    socket.on('duel-reset', handleDuelReset);
    socket.on('duel-return-lobby', handleDuelReset);

    socket.on('duel-match-finished', ({ slot1, slot2, winner }) => {
      console.log(`[DUEL MATCH] Match finished broadcast received. Winner=${winner}`);
      setDuelScores({ host: slot1.score, guest: slot2.score });
      setDuelWickets({ host: slot1.wickets, guest: slot2.wickets });
      setDuelWinner(winner);
      setDuelState('finished');
      if (gameLeftRef.current) gameLeftRef.current.gameStatus = 'finished';
      if (gameRightRef.current) gameRightRef.current.gameStatus = 'finished';
      const winnerRole = winner === 'draw' ? 'draw' : winner === 'slot1' ? 'host' : 'guest';
      const didIWin = winner === 'draw' ? false : winnerRole === role;
      trackEvent('duel_match_finished', {
        room_code: roomCode,
        your_role: role,
        winner: winnerRole,
        did_i_win: didIWin,
        host_score: slot1.score,
        guest_score: slot2.score,
        host_wickets: slot1.wickets,
        guest_wickets: slot2.wickets,
        overs: oversLimit,
      });
    });

    // Receive motion updates
    socket.on('bat-motion', (data) => {
      const localPlayerId = role === 'host' ? 'playerA' : 'playerB';

      packetCountRef.current++;
      // Muted phone packet count and data log
      
      // Process calibration immediately via socket.io even if transport mode is webrtc
      if (data.calibrate) {
        console.log("Desktop: Received calibrate signal via SocketIO. Executing calibration.");
        handleCalibrateSuccess(data);
      }

      if (data.qx !== undefined) {
        window.__debugReceivedCount = (window.__debugReceivedCount || 0) + 1;
        window.__debugLatestPhoneSensorHz = data.phoneSensorHz;
        window.__debugLatestPhoneSentHz = data.phoneSentHz;
        window.__debugLatestPhoneQuat = { x: data.qx, y: data.qy, z: data.qz, w: data.qw };
        window.__debugLatestPhoneTimestamp = data.timestamp;
        window.__debugLastReceivedPacketTime = Date.now();
        window.__debugTransportMode = 'socketio';
        updatePhoneTelemetry(data);
      }

      if (transportModeRef.current === 'socketio') {
        if (data.qx !== undefined) {
          if (packetCountRef.current % 100 === 0) {
            // Muted socketio Quat log
          }
          const phoneQ = new THREE.Quaternion(data.qx, data.qy, data.qz, data.qw);
          if (mode === 'duel') {
            const localPlayerId = role === 'host' ? 'playerA' : 'playerB';
            const targetGame = data.playerId === localPlayerId ? gameLeftRef.current : null;
            if (targetGame) {
              // Muted bat orientation update log
              targetGame.updateOrientationQ(phoneQ, data.timestamp);
            }
          } else {
            if (gameRef.current) {
              // Muted bat orientation update log
              gameRef.current.updateOrientationQ(phoneQ, data.timestamp);
            }
          }
        } else {
          if (mode === 'duel') {
            // Route to local (left) game only when the packet is from our own controller
            const localPlayerId = role === 'host' ? 'playerA' : 'playerB';
            const targetGame = data.playerId === localPlayerId ? gameLeftRef.current : null;
            if (targetGame) {
              // Muted bat orientation update log
              targetGame.updateOrientation(data.alpha, data.beta, data.gamma);
            }
          } else {
            updatePhoneTelemetry(data);
            if (gameRef.current) {
              // Muted bat orientation update log
              gameRef.current.updateOrientation(data.alpha, data.beta, data.gamma);
            }
          }
        }
      }
    });

    socket.on('bat-calibrate', (data) => {
      if (mode === 'duel') {
        // Only calibrate the local (left) game — ignore the opponent's calibrate signal
        const localPlayerId = role === 'host' ? 'playerA' : 'playerB';
        if (data && data.playerId && data.playerId !== localPlayerId) return;
      }
      handleCalibrateSuccess(data);
    });

    // Bowler run-up pre-start: triggered when mobile countdown begins (at "Pitching in 3")
    socket.on('desktop-startrunup', () => {
      const localGame = mode === 'duel' ? gameLeftRef.current : gameRef.current;
      if (localGame && typeof localGame.startRunup === 'function') {
        localGame.startRunup();
      }
    });

    socket.on('mobile-play-again', () => {
      if (mode === 'duel') {
        setPlayAgainRequested(true);
        socketRef.current?.emit('duel-play-again');
      } else {
        resetGame();
      }
    });

    socket.on('desktop-bowl', () => {
      if (mode === 'duel') {
        setWaitingForBowl(false);
        setDuelBowlReady({ host: false, guest: false });
        startCountdown();
      } else {
        if (mode === 'tutorial' && tutorialAdvanceReadyRef.current) {
          advanceTutorialScene();
        } else {
          triggerBowlSingle();
        }
      }
    });

    socket.on('show-calibration-qr', () => {
      console.log("Desktop: Received show-calibration-qr event from server. Resetting bat stance.");
      handleCalibrateSuccess({});
    });

    // Receive view adjustment command from phone controller
    socket.on('desktop-adjust-view', (direction) => {
      const localGame = mode === 'duel' ? gameLeftRef.current : gameRef.current;
      if (localGame) {
        localGame.adjustView(direction);
      }
    });

    socket.on('sensor-ping', (data) => {
      socket.emit('sensor-pong', data);
    });

    socket.on('latency-report', (val) => {
      setPing(val);
      setNetLatency(Math.round(val / 2));
      setServerLatency(Math.max(1, Math.round(val * 0.12)));
    });

    // Receive opponent bat replica state and shot results via SocketIO
    socket.on('bat-state-update', (data) => {
      if (mode !== 'duel') return;
      handleOpponentMessage({ type: 'bat-state-update', ...data });
    });

    socket.on('shot-result', (data) => {
      if (mode !== 'duel') return;
      handleOpponentMessage({ type: 'shot-result', ...data });
    });

    const statsInterval = setInterval(() => {
      const now = performance.now();
      const elapsed = (now - lastStatsTimeRef.current) / 1000;
      if (elapsed > 0.1) {
        const pHz = Math.round(packetCountRef.current / elapsed);
        setPacketHz(pHz);
        setSensorHz(pHz);
      }
      packetCountRef.current = 0;
      lastStatsTimeRef.current = now;

      if (gameRightRef.current) {
        setReplicaNetFps(gameRightRef.current.networkFps || 0);
        setReplicaBufferLength(gameRightRef.current.replicaBuffer?.length || 0);
      }
    }, 1000);

    const handleGlobalKeyDown = (e) => {
      if (e.key === 'c' || e.key === 'C') {
        console.log("Desktop: 'C' key pressed. Resetting bat stance.");
        handleCalibrateSuccess({});
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);

    return () => {
      clearInterval(statsInterval);
      if (peerConnectionRef.current) peerConnectionRef.current.close();
      if (webrtcPingIntervalRef.current) clearInterval(webrtcPingIntervalRef.current);
      window.removeEventListener('keydown', handleGlobalKeyDown);
      
      // Clean up socket event listeners to prevent memory leaks and duplicate handler bindings
      socket.off('controller-connected', onControllerConnected);
      socket.off('controller-disconnected', onControllerDisconnected);
      socket.off('bat-motion');
      socket.off('bat-calibrate');
      socket.off('desktop-startrunup');
      socket.off('desktop-bowl');
      socket.off('show-calibration-qr');
      socket.off('desktop-adjust-view');
      socket.off('sensor-ping');
      socket.off('latency-report');
      socket.off('bat-state-update');
      socket.off('shot-result');
      socket.off('duel-reset');
      socket.off('duel-initialized');
      socket.off('duel-return-lobby');
      socket.off('duel-match-finished');
      socket.off('mobile-play-again');
      socket.off('desktop-webrtc-signal');
      socket.off('desktop-relay');
      socket.off('opponent-disconnected');
      socket.off('guest-desktop-connected');
      socket.off('duel-next-ball');
      socket.off('webrtc-signal');
      socket.off('room-state');
      socket.off('duel-start');
      socket.off('duel-bowl-ready-status');
      socket.off('duel-score-update');
      
      setSocketForLogging(null);
    };
  }, [socket, roomCode, role, localSlot]);

  const updatePreviewRef = useRef(null);

  const updateTrajectoryPreview = () => {
    const localGame = mode === 'duel' ? gameLeftRef.current : gameRef.current;
    if (!localGame) return;

    const speed = sliderSpeed / 3.6;

    // Use pre-generated offsets if prepared, else fallback to 0.5 center values
    const rng = preparedBallRef.current || { rngX: 0.5, rngY: 0.5, rngSpin: 0.5, lineOffset: 0, lengthOffset: 0 };
    const { rngX, rngY, rngSpin, lineOffset, lengthOffset } = rng;

    let targetX = 0;
    if (deliveryLine === 'outside-off') targetX = 0.25 + rngX * 0.11;
    else if (deliveryLine === 'off') targetX = 0.11 + rngX * 0.11;
    else if (deliveryLine === 'middle') targetX = -0.05 + rngX * 0.1;
    else if (deliveryLine === 'leg') targetX = -0.15 - rngX * 0.15;
    else if (deliveryLine === 'outside-leg') targetX = -0.35 - rngX * 0.15;
    targetX += lineOffset;

    let targetY = 0.65;
    if (deliveryLength === 'yorker') targetY = 0.15 + rngY * 0.1;
    else if (deliveryLength === 'full') targetY = 0.4 + rngY * 0.15;
    else if (deliveryLength === 'good') targetY = 0.75 + rngY * 0.15;
    else if (deliveryLength === 'short') targetY = 1.25 + rngY * 0.15;
    else if (deliveryLength === 'bouncer') targetY = 1.65 + rngY * 0.25;
    targetY += lengthOffset;

    let spinType = 'none';
    let spinVal = 0;
    if (deliveryMovement === 'inswing') {
      spinType = 'swing';
      spinVal = -0.7 - rngSpin * 0.6;
    } else if (deliveryMovement === 'outswing') {
      spinType = 'swing';
      spinVal = 0.7 + rngSpin * 0.6;
    } else if (deliveryMovement === 'seam-off') {
      spinType = 'seam-off';
      spinVal = -0.35 - rngSpin * 0.25;
    } else if (deliveryMovement === 'seam-leg') {
      spinType = 'seam-leg';
      spinVal = 0.35 + rngSpin * 0.25;
    } else if (deliveryMovement === 'off-spin') {
      spinType = 'off-spin';
      spinVal = -0.65 - rngSpin * 0.45;
    } else if (deliveryMovement === 'leg-spin') {
      spinType = 'leg-spin';
      spinVal = 0.65 + rngSpin * 0.45;
    }
  };

  updatePreviewRef.current = updateTrajectoryPreview;

  const updateBowlerMemoryForRunsLog = (value) => {
    if (!value || value.length === 0) return;
    const lastRuns = value[value.length - 1];
    if (lastRuns === 4 || lastRuns === 6) {
      bowlerMemoryRef.current.boundaryHitStreak = true;
      bowlerMemoryRef.current.consecutiveDots = 0;
    } else if (lastRuns === 0 || lastRuns === 'W') {
      bowlerMemoryRef.current.consecutiveDots = (bowlerMemoryRef.current.consecutiveDots || 0) + 1;
      // Require 2 consecutive dot balls/wickets before clearing the boundary streak
      // (threshold of 1 was too aggressive — cleared after a single quiet delivery)
      if (bowlerMemoryRef.current.consecutiveDots >= 2) {
        bowlerMemoryRef.current.boundaryHitStreak = false;
      }
    }
  };

  useEffect(() => {
    if (mode !== 'duel') {
      updateTrajectoryPreview();
    }
  }, [sliderSpeed, deliveryLength, deliveryLine, deliveryMovement, status]);

  // Initialise Single Player Game
  useEffect(() => {
    if (mode === 'duel') return;

    if (gameContainerRef.current && !gameRef.current) {
      const game = new CricketGame(gameContainerRef.current, (event, value) => {
        if (event === 'score') setScore(value);
        if (event === 'balls') setBalls(value);
        if (event === 'status') {
          setStatusMsg(value);
          if (value === 'SIXER!' || value === 'FOUR!') {
            soundManager.triggerCheer();
          }
        }
        if (event === 'hit-speed') setHitSpeed(value);
        if (event === 'shot-timing') setShotTiming(value);
        if (event === 'runs-log') {
          setRunsLog([...value]);
          updateBowlerMemoryForRunsLog(value);
        }
        if (event === 'wicket-type') setWicketDetails(value);
        if (event === 'fps') setFps(value);
        if (event === 'haptic') {
          if (socketRef.current && socketRef.current.connected) {
            socketRef.current.emit('haptic-trigger', { type: value });
          }
        }
        if (event === 'tutorial-freeze') {
          setBallFrozenOnScreen(true);
        }
        if (event === 'tutorial-swing') {
          setBallFrozenOnScreen(false);
        }
        if (event === 'ball-stopped') {
          if (mode === 'tutorial') {
            const hitDetected = game.collisionDetected;
            if (tutorialSceneRef.current === 2) {
              setTutorialAdvanceReady(true);
            } else if (tutorialSceneRef.current === 3) {
              const currentBallNum = ballsRef.current;
              if (lastProcessedBallEventRef.current !== currentBallNum) {
                lastProcessedBallEventRef.current = currentBallNum;
                let currentHits = tutorialHits;
                if (hitDetected) {
                  setTutorialHits(prev => {
                    currentHits = prev + 1;
                    if (currentHits >= 3) {
                      setTutorialAdvanceReady(true);
                    }
                    return currentHits;
                  });
                }
                setTimeout(() => {
                  const hitsVal = hitDetected ? currentHits : tutorialHits;
                  if (hitsVal < 3) {
                    if (prepareNextBallRef.current) {
                      prepareNextBallRef.current(ballsRef.current);
                    }
                  }
                }, 1000);
              }
            } else if (tutorialSceneRef.current === 5) {
              const currentBalls = game.balls || 0;
              if (currentBalls >= 6) {
                setTutorialComplete(true);
              } else if (autoBowlEnabledRef.current) {
                setTimeout(() => {
                  if (autoBowlEnabledRef.current && tutorialSceneRef.current === 5) {
                    triggerBowlSingle();
                  }
                }, 1200);
              }
            }
          } else {
            const wicketsCount = game.runsLog ? game.runsLog.filter(x => x === 'W').length : 0;
            const currentWickets = game.wicketType ? wicketsCount + 1 : wicketsCount;
            const currentScoreVal = game.score || 0;
            const targetScoreVal = gameModeConfig?.target || 50;
            const gameIsOver = mode !== 'duel' && mode !== 'tutorial' && (
              (mode === 'chase' && currentScoreVal >= targetScoreVal) ||
              (mode === 'survival' && currentWickets >= 1)
            );

            if (gameIsOver) {
              if (mode === 'chase' && currentScoreVal >= targetScoreVal) {
                setWicketDetails(null);
              }
              setTimeout(() => {
                submitScore();
              }, 500);
            } else {
              const isCaughtOut = game.wicketType === 'caught';
              const lastOutcome = game.runsLog ? game.runsLog[game.runsLog.length - 1] : null;
              const isBoundary = lastOutcome === 6 || lastOutcome === 4;
              
              setTimeout(() => {
                if (prepareNextBallRef.current) {
                  prepareNextBallRef.current(ballsRef.current);
                }
              }, isBoundary ? 2800 : isCaughtOut ? 1200 : 400);
            }
          }
        }
      }, mode);
      if (mode === 'chase') game.isChaseMode = true;
      game.tutorialScene = tutorialSceneRef.current;
      // Read directly from config to avoid stale React state on re-launch
      const resolvedControlMode = (gameModeConfig && gameModeConfig.controlMode) ? gameModeConfig.controlMode : controlMode;
      controlModeRef.current = resolvedControlMode;
      game.setControlMode(resolvedControlMode);
      launchedRef.current = true; // mark that the game has started
      game.showHitPath = showHitPath;
      game.battingAssistEnabled = battingAssistEnabled;
      game.battingAssistStrength = battingAssistStrength;
      if (game.batFeelConfig) {
        game.batFeelConfig.assistEnabled = assistEnabled;
      }
      if (game.visualPipelineConfig) {
        Object.assign(game.visualPipelineConfig, pipelineConfig);
      }
      if (game.camera) {
        game.camera.fov = fov;
        game.camera.updateProjectionMatrix();
      }
      gameRef.current = game;
      window.__debugGame = game;

      // Prepare initial ball (index 0)
      setTimeout(() => {
        if (prepareNextBallRef.current) {
          prepareNextBallRef.current(0);
        }
      }, 100);
    }

    return () => {
      if (gameRef.current) {
        if (typeof gameRef.current.destroy === 'function') {
          gameRef.current.destroy();
        } else if (gameRef.current.renderer && gameRef.current.renderer.domElement) {
          gameRef.current.renderer.domElement.remove();
        }
        gameRef.current = null;
      }
    };
  }, [mode, gameSessionId]);

  // Sync controlMode changes to the active game instance
  useEffect(() => {
    const localGame = mode === 'duel' ? gameLeftRef.current : gameRef.current;
    if (localGame) {
      // controlModeRef.current is always set directly from gameModeConfig at game creation,
      // so it can never be stale. Use it instead of the React state 'controlMode'.
      localGame.setControlMode(controlModeRef.current);
    }
  }, [controlMode, mode, role]);

  // Initialise Multiplayer Duel Games
  useEffect(() => {
    if (mode !== 'duel') return;
    if (duelState !== 'playing') return;

    if (gameLeftContainerRef.current && !gameLeftRef.current) {
      const gameL = new CricketGame(gameLeftContainerRef.current, (event, value) => {
        // LEFT is always the LOCAL player — always authoritative regardless of host/guest
        if (event === 'score') setScore(value);
        if (event === 'balls') setBalls(value);
        if (event === 'status') {
          setStatusMsg(value);
          if (value === 'SIXER!' || value === 'FOUR!') {
            soundManager.triggerCheer();
          }
        }
        if (event === 'hit-speed') setHitSpeed(value);
        if (event === 'shot-timing') setShotTiming(value);
        if (event === 'runs-log') {
          setRunsLog([...value]);
          updateBowlerMemoryForRunsLog(value);
        }
        if (event === 'wicket-type') setWicketDetails(value);
        
        if (event === 'haptic' && socketRef.current?.connected) {
          socketRef.current.emit('haptic-trigger', { type: value });
        }

        if (event === 'shot-result') {
          sendToOpponent('shot-result', {
            ballIndex: currentBallIndexRef.current,
            launchVelocity: value.launchVelocity,
            launchPosition: value.launchPosition,
            spin: value.spin,
            loft: value.loft,
            power: value.power,
            playerId: role,
            timestamp: Date.now()
          });
        }

        if (event === 'ball-stopped') {
          const lastRuns = gameL.runsLog[gameL.runsLog.length - 1];
          const isWicket = lastRuns === 'W';
          const outcomeRuns = isWicket ? 0 : (typeof lastRuns === 'number' ? lastRuns : 0);

          let outcomeType = 'DOT';
          if (isWicket) {
            outcomeType = 'WICKET';
          } else if (lastRuns === 6) {
            outcomeType = 'SIX';
          } else if (lastRuns === 4) {
            outcomeType = 'FOUR';
          } else if (typeof lastRuns === 'number' && lastRuns > 0) {
            outcomeType = 'RUN';
          } else {
            outcomeType = 'DOT';
          }

          const dismissalType = isWicket ? (gameL.lastDismissalType || null) : null;
          const catchFielderId = (isWicket && dismissalType === 'caught' && gameL.catchingFielder) ? gameL.catchingFielder.name : null;
          const catchPosition = (isWicket && dismissalType === 'caught' && gameL.catchingFielder) ? {
            x: gameL.catchingFielder.position.x,
            y: gameL.catchingFielder.position.y,
            z: gameL.catchingFielder.position.z
          } : null;

          console.log(
            "[OUTCOME SOURCE]",
            {
              isReplica: gameL.isReplica,
              runs: outcomeRuns,
              wicket: isWicket,
              outcomeType,
              dismissalType,
              catchFielderId,
              catchPosition
            }
          );

          socketRef.current.emit('duel-ball-outcome', {
            roomCode,
            role: role,
            runs: outcomeRuns,
            wicket: isWicket,
            wicketsCount: isWicket ? 1 : 0,
            ballIndex: currentBallIndexRef.current,
            outcomeMsg: gameL.gameStatus,
            outcomeType,
            dismissalType,
            catchFielderId,
            catchPosition
          });
        }
      }, mode);
      // Left is always the local player's authoritative game
      gameL.setControlMode(controlMode);
      gameL.isReplica = false;
      gameL.showHitPath = showHitPath;
      gameL.battingAssistEnabled = battingAssistEnabled;
      gameL.battingAssistStrength = battingAssistStrength;
      if (gameL.batFeelConfig) {
        gameL.batFeelConfig.assistEnabled = assistEnabled;
      }
      if (gameL.visualPipelineConfig) {
        Object.assign(gameL.visualPipelineConfig, pipelineConfig);
      }
      gameL.jumbotronColor = '#0047ff';
      gameL.updateJumbotron();
      gameLeftRef.current = gameL;
    }

    // Always (re)start bat-state transmission when entering 'playing' — covers play-again
    if (batStateIntervalRef.current) clearInterval(batStateIntervalRef.current);
    batStateIntervalRef.current = setInterval(() => {
      const gameL = gameLeftRef.current;
      if (!gameL) return;
      const state = gameL.getBatState(currentBallIndexRef.current);
      if (state) {
        sendToOpponent('bat-state-update', state);
      }
    }, 33); // ~30 hz

    if (gameRightContainerRef.current && !gameRightRef.current) {
      const gameR = new CricketGame(gameRightContainerRef.current, () => {
        // RIGHT is always the OPPONENT replica — no physics events, no scoring
      }, mode);
      // Replica: receives opponent bat state via pushStateUpdate, never runs collision code
      gameR.isReplica = true;
      gameR.setControlMode('none');
      gameR.showHitPath = showHitPath;
      gameR.battingAssistEnabled = battingAssistEnabled;
      gameR.battingAssistStrength = battingAssistStrength;
      gameR.jumbotronColor = '#ff0000';
      gameR.updateJumbotron();
      gameRightRef.current = gameR;
    }

    return () => {
      // Stop bat-state transmission on state change, but do NOT destroy game instances
      if (batStateIntervalRef.current) {
        clearInterval(batStateIntervalRef.current);
        batStateIntervalRef.current = null;
      }
    };
  }, [mode, duelState]);

  // Clean up Three.js game instances on component unmount
  useEffect(() => {
    return () => {
      const cleanup = (ref) => {
        if (ref.current) {
          if (typeof ref.current.destroy === 'function') ref.current.destroy();
          else if (ref.current.renderer?.domElement) ref.current.renderer.domElement.remove();
          ref.current = null;
        }
      };
      cleanup(gameLeftRef);
      cleanup(gameRightRef);
      if (gameRef.current) {
        if (typeof gameRef.current.destroy === 'function') gameRef.current.destroy();
        else if (gameRef.current.renderer?.domElement) gameRef.current.renderer.domElement.remove();
        gameRef.current = null;
      }
    };
  }, []);

  // Bind Space key for manual trigger and A key for autobowl toggle
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA') {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        if (controlMode === 'mouse') {
          if (gameRef.current?.renderer?.domElement) {
            try { gameRef.current.renderer.domElement.requestPointerLock(); } catch (err) {}
          } else if (typeof document !== 'undefined' && document.body) {
            try { document.body.requestPointerLock?.(); } catch (err) {}
          }
        }
        if (mode === 'duel') {
          // Do nothing - automatic progression
        } else if (mode === 'tutorial') {
          if (tutorialSceneRef.current === 1 || tutorialAdvanceReadyRef.current) {
            advanceTutorialScene();
          } else {
            triggerBowlSingle();
          }
        } else {
          triggerBowlSingle();
        }
      }

      if (e.code === 'KeyA') {
        e.preventDefault();
        if (mode !== 'duel') {
          setAutoBowlEnabled(prev => {
            const next = !prev;
            if (socketRef.current) socketRef.current.emit('sync-autobowl', next);
            if (next) {
              if (mode === 'tutorial' && tutorialSceneRef.current === 5) {
                setHideTutorialDialog(true);
              }
              setTimeout(() => {
                triggerBowlSingle();
              }, 50);
            }
            return next;
          });
        }
      }

      // "P" Key toggles Settings modal
      if (e.code === 'KeyP' || e.key === 'p' || e.key === 'P') {
        e.preventDefault();
        setShowSettings(prev => !prev);
      }

      // "Tab" Key frees the mouse cursor from pointer lock
      if (e.code === 'Tab') {
        e.preventDefault();
        if (typeof document !== 'undefined' && document.exitPointerLock) {
          try { document.exitPointerLock(); } catch (err) {}
        }
      }

      // "Escape" Key closes Settings modal
      if (e.key === 'Escape') {
        setShowSettings(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [status, balls, duelState]);

  // Bind Mouse controls to local split screen bat
  useEffect(() => {
    const handleMouseMove = (e) => {
      if (controlMode !== 'mouse') return;
      if (mode === 'calibration') return;
      const localGame = mode === 'duel' ? gameLeftRef.current : gameRef.current;
      if (!localGame) return;

      const rect = localGame.renderer.domElement.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      localGame.prevTargetEuler.copy(localGame.targetEuler);
      localGame.targetEuler.set(
        localGame.baseRotation.x + y * 1.0,
        localGame.baseRotation.y + x * 1.0,
        localGame.baseRotation.z + x * 0.25,
        'YXZ'
      );
      localGame.targetQ.setFromEuler(localGame.targetEuler);
    };

    window.addEventListener('mousemove', handleMouseMove);
    return () => window.removeEventListener('mousemove', handleMouseMove);
  }, [controlMode, mode, role, duelState]);

  // Radar logic
  useEffect(() => {
    let animId;

    const drawRadar = () => {
      const canvas = radarCanvasRef.current;
      if (!canvas) {
        animId = requestAnimationFrame(drawRadar);
        return;
      }
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const cx = canvas.width / 2;
      const cy = canvas.height / 2;
      const scale = canvas.width / 100; // Total diameter shown is 100 meters (radius 50)

      ctx.strokeStyle = '#2d2440';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, 44 * scale, 0, Math.PI * 2); // Boundary line at 44m
      ctx.stroke();

      ctx.strokeStyle = 'rgba(45, 36, 64, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(cx, cy, 28 * scale, 0, Math.PI * 2); // Inner ring (2-run boundary at 28m)
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, 9 * scale, 0, Math.PI * 2); // Close-in ring (1-run boundary at 9m)
      ctx.stroke();
      ctx.setLineDash([]);

      // Pitch layout (from Z = -11 to Z = 11, center is Z=0, width is 3.0m)
      ctx.fillStyle = 'rgba(255, 201, 60, 0.35)';
      ctx.fillRect(cx - (1.5 * scale), cy - (15.0 * scale), 3.0 * scale, 22.0 * scale);

      // Stumps / Wickets (Gold/Orange dots)
      ctx.fillStyle = '#ff9f1c';
      ctx.fillRect(cx - 2, cy - (15.0 * scale) - 2, 4, 4); // Bowler's stumps
      ctx.fillRect(cx - 2, cy + (7.0 * scale) - 2, 4, 4);  // Striker's stumps

      const activeGame = mode === 'duel' ? gameLeftRef.current : gameRef.current;

      if (activeGame && activeGame.fielders) {
        ctx.fillStyle = '#7c5cf0'; // Fielder dots
        activeGame.fielders.forEach(f => {
          const screenX = cx + f.position.x * scale;
          const screenY = cy + (f.position.z - 4.0) * scale;
          ctx.beginPath();
          ctx.arc(screenX, screenY, 3, 0, Math.PI * 2);
          ctx.fill();
        });
      }

      if (activeGame && activeGame.ball && activeGame.ballInFlight) {
        const bPos = activeGame.ball.position;
        const screenX = cx + bPos.x * scale;
        const screenY = cy + (bPos.z - 4.0) * scale;
        ctx.fillStyle = '#ff5a5f'; // Ball position
        ctx.beginPath();
        ctx.arc(screenX, screenY, 4, 0, Math.PI * 2);
        ctx.fill();
      }

      // Striker batsman dot
      ctx.fillStyle = '#2d2440';
      ctx.beginPath();
      ctx.arc(cx, cy + (5.4 * scale), 4, 0, Math.PI * 2);
      ctx.fill();

      animId = requestAnimationFrame(drawRadar);
    };

    drawRadar();
    return () => cancelAnimationFrame(animId);
  }, [status, mode, duelState]);

  const startCountdown = () => {
    // Reset visual states immediately on both games when countdown begins
    if (gameLeftRef.current) {
      gameLeftRef.current.prepareForNewBall();
    }
    if (gameRightRef.current) {
      gameRightRef.current.prepareForNewBall();
    }

    // Clear feedback overlays and status text immediately
    setHostFeedback('');
    setGuestFeedback('');
    setWicketDetails(null);
    setStatusMsg('');
    setHitSpeed('');

    setCountdown(3);
    const interval = setInterval(() => {
      setCountdown(prev => {
        if (prev === 2) {
          if (gameLeftRef.current && typeof gameLeftRef.current.startRunup === 'function') {
            gameLeftRef.current.startRunup();
          }
          if (gameRightRef.current && typeof gameRightRef.current.startRunup === 'function') {
            gameRightRef.current.startRunup();
          }
        }
        if (prev <= 1) {
          clearInterval(interval);
          triggerBowl();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };

  const triggerBowlSingle = () => {
    if (status !== 'playing') return;
    if (mode === 'tutorial' && tutorialSceneRef.current === 1 && !tutorialAdvanceReadyRef.current) {
      return;
    }
    if (mode === 'tutorial' && tutorialAdvanceReadyRef.current) {
      advanceTutorialScene();
      return;
    }
    if (mode === 'tutorial' && tutorialSceneRef.current === 5) {
      setHideTutorialDialog(true);
    }
    if (gameRef.current) {
      const totalLimit = mode === 'tutorial'
        ? (tutorialSceneRef.current === 5 ? 6 : Infinity)
        : (oversLimitRef.current === 'unlimited' ? Infinity : parseInt(oversLimitRef.current) * 6);
      const currentScore = gameRef.current.score || 0;
      const currentWickets = (gameRef.current.runsLog || []).filter(x => x === 'W').length;
      
      const isOver = (mode === 'chase' && currentScore >= targetScore) ||
                     (mode === 'survival' && currentWickets >= 1) ||
                     (mode === 'tutorial' && tutorialSceneRef.current === 5 && ballsRef.current >= totalLimit);
        
      if (isOver) return;

      if (!hasTrackedGameStartRef.current) {
        trackEvent('game_started', { mode });
        hasTrackedGameStartRef.current = true;
      }

      setHitSpeed('');
      setShotTiming(null);
      
      let speedKmH = slidersRef.current.speed;
      let lengthParam = slidersRef.current.length;
      let lineParam = slidersRef.current.line;
      let movementParam = slidersRef.current.movement;

      if (mode === 'tutorial') {
        if (tutorialSceneRef.current === 2) {
          speedKmH = 75;
          lengthParam = 'full';
          lineParam = 'off';
          movementParam = 'none';
        } else if (tutorialSceneRef.current === 3) {
          speedKmH = 80;
          lengthParam = 'good';
          lineParam = 'middle';
          movementParam = 'none';
        }
      }

      // Use prepared parameters and offsets
      const rng = preparedBallRef.current || { rngX: 0.5, rngY: 0.5, rngSpin: 0.5, lineOffset: 0, lengthOffset: 0, speedOffset: 0 };
      const calculated = calculateDeliveryParams(speedKmH, lengthParam, lineParam, movementParam, rng);

      gameRef.current.bowl(
        calculated.speed,
        calculated.targetY,
        calculated.targetX,
        calculated.spinType,
        calculated.spinVal,
        calculated.lengthParam
      );
    }
  };

  const triggerBowl = () => {
    if (!hasTrackedGameStartRef.current) {
      trackEvent('game_started', { mode: 'duel' });
      hasTrackedGameStartRef.current = true;
    }
    setHitSpeed('');
    setShotTiming(null);

    // Use refs instead of state values to avoid stale closure bug.
    // startCountdown captures triggerBowl inside a setInterval — by the time it
    // fires, the React state (currentBallIndex, matchSeed) may not have updated
    // yet in the captured closure, causing every ball to use ballIndex=0 (ball 1 trajectory).
    const ballIdx = currentBallIndexRef.current;
    const seed = matchSeedRef.current;
    
    const delivery = getDeliveryForBall(seed, ballIdx, gameLeftRef.current || gameRightRef.current || gameRef.current, bowlerMemoryRef.current);

    console.log(
      "[DELIVERY GENERATED]",
      {
        ballIndex: ballIdx,
        seed: seed,
        speed: delivery.speedKmH.toFixed(2),
        bounce: delivery.lengthParam,
        spin: delivery.spinType + " (" + delivery.spinVal.toFixed(2) + ")"
      }
    );

    if (gameLeftRef.current) {
      gameLeftRef.current.currentBallIndex = ballIdx;
      gameLeftRef.current.bowl(
        delivery.speed,
        delivery.targetY,
        delivery.targetX,
        delivery.spinType,
        delivery.spinVal,
        delivery.lengthParam
      );
    }
    if (gameRightRef.current) {
      gameRightRef.current.currentBallIndex = ballIdx;
      gameRightRef.current.bowl(
        delivery.speed,
        delivery.targetY,
        delivery.targetX,
        delivery.spinType,
        delivery.spinVal,
        delivery.lengthParam
      );
    }
  };

  const resetGame = () => {
    requestCrazyGamesMidgameAd(() => {
      hasTrackedGameStartRef.current = false;
      if (mode === 'duel') {
        if (socketRef.current?.connected) {
          socketRef.current.emit('duel-rematch', { roomCode });
        }
        return;
      }

      if (gameRef.current) {
        gameRef.current.score = 0;
        gameRef.current.balls = 0;
        gameRef.current.runsLog = [];
        gameRef.current.updateJumbotron();
        gameRef.current.ballInFlight = false;
        gameRef.current.ballFlightTime = 0;
        gameRef.current.gameStatus = 'ready';
        gameRef.current.ballState = 'none';
        gameRef.current.wicketType = null;
        if (gameRef.current.batGroup) {
          gameRef.current.batGroup.visible = true;
        }
        gameRef.current.catchingFielder = null;

        // Reset bowler run-up states to prevent getting stuck
        gameRef.current.bowlerRunupActive = false;
        gameRef.current.bowlerRunupTime = 0.0;
        gameRef.current.bowlerRunupParams = null;
        gameRef.current.bowlerRunupPreloaded = false;

        if (gameRef.current.bowlerGroup) {
          gameRef.current.bowlerGroup.position.set(0, 0, -11.8);
        }
        if (gameRef.current.bowlerLeftLeg) gameRef.current.bowlerLeftLeg.rotation.x = 0;
        if (gameRef.current.bowlerRightLeg) gameRef.current.bowlerRightLeg.rotation.x = 0;
        if (gameRef.current.bowlerLeftArm) gameRef.current.bowlerLeftArm.rotation.x = 0;
        if (gameRef.current.bowlerShoulderPivot) gameRef.current.bowlerShoulderPivot.rotation.x = Math.PI * 0.8;
        if (gameRef.current.fakeBall) gameRef.current.fakeBall.visible = true;

        if (gameRef.current.pitchMarker) {
          gameRef.current.pitchMarker.visible = false;
        }
        // Reset fielders to initial positions immediately
        if (gameRef.current.fielders) {
          gameRef.current.fielders.forEach(f => {
            f.state = 'idle';
            f.position.copy(f.initialPosition);
            f.leftLeg.rotation.x = 0;
            f.rightLeg.rotation.x = 0;
            f.leftArm.rotation.x = 0;
            if (f.isBowler) {
              f.rightArm.rotation.x = Math.PI * 0.8;
              f.mesh.rotation.set(0, 0, 0);
            } else {
              f.rightArm.rotation.x = 0;
            }
          });
        }
        // Remove any active ball from scene
        if (gameRef.current.ball) {
          gameRef.current.scene.remove(gameRef.current.ball);
          gameRef.current.ball = null;
        }
        setScore(0);
        setBalls(0);
        setRunsLog([]);
        setHasSubmittedScore(false);
        setHitSpeed('');
        setStatusMsg('Game reset. Pitch a ball!');
        setLeaderboardStatus('idle');
        setWicketDetails(null);
        setCurrentScoreRank(null);
        setIsNewHighScore(false);
        setHideTutorialDialog(false);
        setMatchSeed(Math.random().toString(36).substr(2, 9).toUpperCase());
        
        triggerGameplayStart();
        // Prepare the first ball for the new match and emit next-ball-ready
        prepareNextBall(0);
      }
    });
  };

  const getActiveBowler = () => {
    const ballsCount = mode === 'duel'
      ? currentBallIndex
      : (gameRef.current?.ballInFlight ? Math.max(0, balls - 1) : balls);
    const overIndex = Math.floor(ballsCount / 6);
    return getBowlerForOver(overIndex, matchSeed);
  };
  const activeBowler = getActiveBowler();

  const prepareNextBall = (nextIndex) => {
    if (mode === 'duel') {
      if (gameLeftRef.current) gameLeftRef.current.prepareForNewBall();
      if (gameRightRef.current) gameRightRef.current.prepareForNewBall();
    } else {
      const localGame = gameRef.current;
      if (localGame) localGame.prepareForNewBall();
    }

    if (mode === 'tutorial') {
      if (tutorialSceneRef.current === 2) {
        setSliderSpeed(75);
        setDeliveryLength('full');
        setDeliveryLine('off');
        setDeliveryMovement('none');
        preparedBallRef.current = { rngX: 0.5, rngY: 0.5, rngSpin: 0.5, lineOffset: 0, lengthOffset: 0, speedOffset: 0 };
      } else if (tutorialSceneRef.current === 3) {
        setSliderSpeed(80);
        setDeliveryLength('good');
        setDeliveryLine('middle');
        setDeliveryMovement('none');
        preparedBallRef.current = { rngX: 0.5, rngY: 0.5, rngSpin: 0.5, lineOffset: 0, lengthOffset: 0, speedOffset: 0 };
      } else if (tutorialSceneRef.current === 5) {
        const bowler = getActiveBowler();
        if (bowler) {
          const classData = BOWLERS[bowler.classKey];
          if (classData && classData.deliveries) {
            const deliveryTypes = ['STOCK', 'VARIATION', 'SURPRISE'];
            const deliveryType = deliveryTypes[Math.floor(Math.random() * deliveryTypes.length)];
            const profile = classData.deliveries[deliveryType];

            const speedKmH = profile.speedMin + Math.random() * (profile.speedMax - profile.speedMin);
            const len = profile.lengths[Math.floor(Math.random() * profile.lengths.length)];
            const lineParam = profile.lines[Math.floor(Math.random() * profile.lines.length)];
            let movement = profile.movements[Math.floor(Math.random() * profile.movements.length)];

            if (movement === 'main' && bowler.classKey === 'SPINNER') {
              movement = bowler.mainSpinType || 'off-spin';
            }
            const movementParam = movement;
            const lengthParam = movementParam === 'none' ? (len === 'bouncer' ? 'good' : len) : len;

            const speedOffset = -2 + Math.random() * 4;

            preparedBallRef.current = {
              rngX: Math.random(),
              rngY: Math.random(),
              rngSpin: Math.random(),
              lineOffset: -0.15 + Math.random() * 0.3,
              lengthOffset: -0.15 + Math.random() * 0.3,
              speedOffset: speedOffset
            };

            setSliderSpeed(Math.round(speedKmH + speedOffset));
            setDeliveryLength(lengthParam);
            setDeliveryLine(lineParam);
            setDeliveryMovement(movementParam);
          }
        }
      }
      return;
    }

    if (mode === 'chase' || mode === 'survival' || mode === 'duel') {
      const delivery = getDeliveryForBall(matchSeed, nextIndex, gameLeftRef.current || gameRightRef.current || gameRef.current, bowlerMemoryRef.current);

      preparedBallRef.current = {
        rngX: delivery.rngX,
        rngY: delivery.rngY,
        rngSpin: delivery.rngSpin,
        lineOffset: delivery.lineOffset,
        lengthOffset: delivery.lengthOffset,
        speedOffset: delivery.speedOffset
      };

      setSliderSpeed(Math.round(delivery.speedKmH));
      setDeliveryLength(delivery.lengthParam);
      setDeliveryLine(delivery.lineParam);
      setDeliveryMovement(delivery.movementParam);
    } else if (isRandomized) {
      const bowler = getActiveBowler();
      if (bowler) {
        const classData = BOWLERS[bowler.classKey];
        if (classData && classData.deliveries) {
          const deliveryTypes = ['STOCK', 'VARIATION', 'SURPRISE'];
          const deliveryType = deliveryTypes[Math.floor(Math.random() * deliveryTypes.length)];
          const profile = classData.deliveries[deliveryType];

          const speedKmH = profile.speedMin + Math.random() * (profile.speedMax - profile.speedMin);
          const len = profile.lengths[Math.floor(Math.random() * profile.lengths.length)];
          const isFirstOver = nextIndex < 6 && mode !== 'tutorial';
          const lineParam = isFirstOver ? 'middle' : profile.lines[Math.floor(Math.random() * profile.lines.length)];
          let movement = profile.movements[Math.floor(Math.random() * profile.movements.length)];

          if (movement === 'main' && bowler.classKey === 'SPINNER') {
            movement = bowler.mainSpinType || 'off-spin';
          }
          const movementParam = movement;
          const lengthParam = movementParam === 'none' ? (len === 'bouncer' ? 'good' : len) : len;

          const speedOffset = -2 + Math.random() * 4;

          preparedBallRef.current = {
            rngX: Math.random(),
            rngY: Math.random(),
            rngSpin: Math.random(),
            lineOffset: -0.15 + Math.random() * 0.3,
            lengthOffset: -0.15 + Math.random() * 0.3,
            speedOffset: speedOffset
          };

          setSliderSpeed(Math.round(speedKmH + speedOffset));
          setDeliveryLength(lengthParam);
          setDeliveryLine(lineParam);
          setDeliveryMovement(movementParam);
        }
      }
    } else {
      preparedBallRef.current = {
        rngX: 0.5,
        rngY: 0.5,
        rngSpin: 0.5,
        lineOffset: 0,
        lengthOffset: 0,
        speedOffset: 0
      };
    }

    // Don't signal the controller if the game is already over
    const totalLimitForEmit = oversLimitRef.current === 'unlimited' ? Infinity : parseInt(oversLimitRef.current) * 6;
    const currentWicketsForEmit = gameRef.current ? (gameRef.current.runsLog || []).filter(x => x === 'W').length : 0;
    const currentScoreForEmit = gameRef.current ? (gameRef.current.score || 0) : 0;
    const targetScoreForEmit = gameModeConfig?.target || 50;
    const gameIsOver = mode !== 'duel' && mode !== 'tutorial' && (
      (mode === 'chase' && currentScoreForEmit >= targetScoreForEmit) ||
      (mode === 'survival' && currentWicketsForEmit >= 1)
    );

    if (!gameIsOver && socketRef.current && socketRef.current.connected) {
      socketRef.current.emit('next-ball-ready', { index: nextIndex });
    }

    if (!gameIsOver && autoBowlEnabledRef.current && mode !== 'duel') {
      setTimeout(() => {
        if (autoBowlEnabledRef.current) {
          triggerBowlSingle();
        }
      }, 1000);
    }
  };

  prepareNextBallRef.current = prepareNextBall;

  useEffect(() => {
    if (isRandomized) {
      prepareNextBall(ballsRef.current);
    }
  }, [isRandomized]);

  useEffect(() => {
    if (mode === 'duel') {
      prepareNextBall(currentBallIndex);
    }
  }, [currentBallIndex, mode]);



  const phonePairingUrl = roomCode ? (
    localIp && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1' || window.location.hostname.includes('192.168.'))
      ? `${window.location.protocol}//${localIp}:${window.location.port}/cricket.html?room=${roomCode}&role=${role}`
      : `${window.location.origin}/cricket.html?room=${roomCode}&role=${role}`
  ) : '';

  const pairingUrl = roomCode ? (
    sdkInviteUrl
      ? sdkInviteUrl
      : isCrazyGames()
        ? getCrazyGamesFallbackUrl(roomCode, role)
        : phonePairingUrl
  ) : '';
  
  const wickets = mode === 'duel' ? duelWickets[role] : runsLog.filter(x => x === 'W').length;
  const oversStr = mode === 'duel' ? `${Math.floor(currentBallIndex / 6)}.${currentBallIndex % 6}` : `${Math.floor(balls / 6)}.${balls % 6}`;
  const targetScore = gameModeConfig?.target || 50;
  
  // Chase mode: keeps playing continuously (no ball limit) until score >= targetScore
  const isGameOver = mode !== 'duel' && mode !== 'tutorial' && (
    (mode === 'chase' && score >= targetScore) ||
    (mode === 'survival' && wickets >= 1)
  );
  const didWinChase = mode === 'chase' && score >= targetScore;

  // Delay showing the scorecard modal by 3 seconds to let dismissal camera animations run
  useEffect(() => {
    if (isGameOver) {
      const timer = setTimeout(() => {
        setShowScorecard(true);
      }, 3000);
      return () => clearTimeout(timer);
    } else {
      setShowScorecard(false);
    }
  }, [isGameOver]);

  // Free the mouse cursor automatically if the player gets out (except in Chase mode) or the game ends or tutorial completes
  useEffect(() => {
    if (isGameOver || tutorialComplete || (wicketDetails && mode !== 'chase')) {
      if (typeof document !== 'undefined' && document.pointerLockElement) {
        document.exitPointerLock();
      }
    }
  }, [wicketDetails, isGameOver, tutorialComplete, mode]);

  // Track game completion in single player, fetch rank, and autosubmit
  useEffect(() => {
    if (isGameOver) {
      triggerGameplayStop();
      const finishedCount = parseInt(localStorage.getItem('cricket_games_finished') || '0', 10);
      localStorage.setItem('cricket_games_finished', (finishedCount + 1).toString());

      trackEvent('game_finished', {
        mode,
        score,
        balls: balls
      });

      // Notify mobile controller of game over
      if (socket) {
        socket.emit('game-over', {
          score,
          balls,
          fours: runsLog.filter(x => x === 4).length,
          sixes: runsLog.filter(x => x === 6).length,
          isCrazyGames: isCrazyGames()
        });
      }

      if (mode === 'survival' || mode === 'chase') {
        const checkHighScoreAndSubmit = async () => {
          const monthKey = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
          const localBestRuns = parseInt(localStorage.getItem(`cricket_best_survival_runs_${monthKey}`) || '0');
          const localBestBalls = parseInt(localStorage.getItem(`cricket_best_survival_balls_${monthKey}`) || '999999');
          
          let playerId = localStorage.getItem('cricket_leaderboard_player_id');
          if (!playerId) {
            playerId = 'pl_' + Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
            localStorage.setItem('cricket_leaderboard_player_id', playerId);
          }

          if (mode === 'survival') {
            const isNewHigh = score > 0 && (localBestRuns === 0 || score > localBestRuns || (score === localBestRuns && balls < localBestBalls));
            if (isNewHigh) {
              setIsNewHighScore(true);
            }
            if (score > 0) {
              await submitScore();
            }
          } else if (mode === 'chase') {
            // Chase mode speedrun submission: primary sorting by fewest balls faced, secondary by fewest wickets lost
            if (supabase) {
              try {
                const playerNameClean = (localStorage.getItem('cricket_leaderboard_player_name') || playerName || 'GUEST').toUpperCase();
                await supabase.from('chase_score_history').insert([
                  {
                    player_id: playerId,
                    player_name: playerNameClean,
                    target_runs: targetScore,
                    runs: score,
                    wickets: wickets,
                    balls_faced: balls,
                    max_overs: 1,
                    ones: runsLog.filter(x => x === 1).length,
                    twos: runsLog.filter(x => x === 2).length,
                    threes: runsLog.filter(x => x === 3).length,
                    fours: runsLog.filter(x => x === 4).length,
                    sixes: runsLog.filter(x => x === 6).length,
                    dots: runsLog.filter(x => x === 0).length,
                    is_won: score >= targetScore,
                    dismissal_type: wicketDetails ? wicketDetails.type : null,
                    control_mode: gameModeConfig?.controlMode || 'mouse',
                    created_at: new Date().toISOString()
                  }
                ]);

                // Calculate rank: count players with FEWER balls faced, OR SAME balls faced but FEWER wickets
                const { count, error: countErr } = await supabase
                  .from('chase_score_history')
                  .select('*', { count: 'exact', head: true })
                  .eq('target_runs', targetScore)
                  .eq('is_won', true)
                  .or(`balls_faced.lt.${balls},and(balls_faced.eq.${balls},wickets.lt.${wickets})`);

                if (!countErr && count !== null) {
                  setCurrentScoreRank(count + 1);
                }
              } catch (e) {
                console.error("[Chase Leaderboard] Error inserting or ranking score:", e);
              }
            }
          }

          // Fetch current score's rank within THIS MONTH for survival mode
          if (mode === 'survival' && supabase) {
            try {
              const now = new Date();
              const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

              const { count, error: countErr } = await supabase
                .from('monthly_leaderboard')
                .select('*', { count: 'exact', head: true })
                .eq('month_key', monthKey)
                .or(`runs.gt.${score},and(runs.eq.${score},balls_faced.lt.${balls})`);
              
              if (countErr) throw countErr;
              setCurrentScoreRank(count !== null ? count + 1 : null);
            } catch (e) {
              console.error("Error fetching monthly score rank:", e);
            }
          }
        };
        checkHighScoreAndSubmit();
      }
    }
  }, [isGameOver, score, balls]);

  // Track game completion in multiplayer duel
  useEffect(() => {
    if (mode === 'duel' && duelState === 'finished') {
      const finishedCount = parseInt(localStorage.getItem('cricket_games_finished') || '0', 10);
      localStorage.setItem('cricket_games_finished', (finishedCount + 1).toString());

      trackEvent('game_finished', {
        mode: 'duel',
        score: role === 'host' ? duelScores.host : duelScores.guest,
        balls: role === 'host' ? duelBallsProgress.host : duelBallsProgress.guest,
        hostScore: duelScores.host,
        guestScore: duelScores.guest
      });

      // Record multiplayer match to Supabase (Host authoritatively submits to prevent duplicates)
      if (supabase && role === 'host') {
        const p1Name = roomState?.slot1?.playerName || 'HOST';
        const p2Name = roomState?.slot2?.playerName || 'CHALLENGER';
        const hScore = duelScores.host;
        const gScore = duelScores.guest;
        
        let winnerName = 'TIE';
        if (hScore > gScore) winnerName = 'HOST';
        else if (gScore > hScore) winnerName = 'GUEST';

        supabase
          .from('multiplayer_match_history')
          .insert([
            {
              room_code: roomState?.duelCode || roomCode,
              host_name: p1Name,
              guest_name: p2Name,
              host_score: hScore,
              guest_score: gScore,
              host_balls: duelBallsProgress.host,
              guest_balls: duelBallsProgress.guest,
              host_wickets: duelWickets.host,
              guest_wickets: duelWickets.guest,
              overs_limit: parseInt(oversLimit) || 0,
              winner: winnerName,
              host_control_mode: roomState?.slot1?.controlMode || null,
              guest_control_mode: roomState?.slot2?.controlMode || null
            }
          ])
          .then(({ error }) => {
            if (error) console.error("[Supabase] Error inserting multiplayer match history:", error);
            else console.log("[Supabase] Multiplayer match history inserted successfully.");
          })
          .catch(err => {
            console.error("[Supabase] Error calling insert:", err);
          });
      }
    }
  }, [duelState, role, duelScores, duelBallsProgress, duelWickets, roomState, roomCode, oversLimit]);

  // Lead calculation helper for duel HUD
  const getLeadText = () => {
    const diff = duelScores.host - duelScores.guest;
    if (diff === 0) return 'Scores Tied';
    return diff > 0 ? `Player 1 +${diff}` : `Player 2 +${Math.abs(diff)}`;
  };

  // Momentum tensions logic
  const getTensionMessage = () => {
    const limit = parseInt(oversLimit) * 6;
    if (currentBallIndex !== limit - 1 || duelState !== 'playing') return '';
    
    // Last ball scenario
    const diff = duelScores.host - duelScores.guest;
    if (role === 'host') {
      if (diff === 0) return 'Need 1 run to win!';
      return diff > 0 ? `Defend the lead of ${diff}!` : `Need ${Math.abs(diff) + 1} to win!`;
    } else {
      if (diff === 0) return 'Need 1 run to win!';
      return diff < 0 ? `Defend the lead of ${Math.abs(diff)}!` : `Need ${diff + 1} to win!`;
    }
  };

  // Determine winner card details
  const getWinnerCard = () => {
    if (forfeitWinner) {
      if (forfeitWinner === 'host') {
        return { text: 'Player 1 Wins by Forfeit!', desc: 'Player 2 disconnected.' };
      } else {
        return { text: 'Player 2 Wins by Forfeit!', desc: 'Player 1 disconnected.' };
      }
    }
    const p1 = duelScores.host;
    const p2 = duelScores.guest;
    if (p1 > p2) return { text: 'Player 1 Wins!', desc: `Player 1 ${p1} - ${p2} Player 2` };
    if (p2 > p1) return { text: 'Player 2 Wins!', desc: `Player 2 ${p2} - ${p1} Player 1` };
    return { text: 'Match Drawn', desc: `Both scored ${p1} runs` };
  };

  const [playerProfile, setPlayerProfile] = useState(null);

  useEffect(() => {
    const fetchPlayerProfile = async () => {
      if (!supabase) return;
      let playerId = localStorage.getItem('cricket_leaderboard_player_id');
      if (!playerId) return;
      try {
        const { data, error } = await supabase
          .from('player_profiles')
          .select('*')
          .eq('player_id', playerId)
          .maybeSingle();
        if (!error && data) {
          setPlayerProfile(data);
        }
      } catch (e) {
        console.error("Error fetching player profile:", e);
      }
    };
    fetchPlayerProfile();
  }, [playerName, isGameOver]);

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden', backgroundColor: 'var(--ink)', color: '#f1f5f9', display: 'flex', flexDirection: 'column' }}>
      {showDuelIntro && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: '100vw',
          height: '100vh',
          zIndex: 9999,
          backgroundColor: 'rgba(15, 23, 42, 0.75)',
          backdropFilter: 'blur(8px)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          fontFamily: "'Bungee', sans-serif"
        }}>
          {duelIntroStage === 'names' ? (
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '32px',
              fontSize: '4.5rem',
              fontWeight: 900,
              textTransform: 'uppercase',
              animation: 'zoomIn 0.5s cubic-bezier(0.175, 0.885, 0.32, 1.275) both'
            }}>
              <span style={{ color: '#3b82f6', textShadow: '0 4px 12px rgba(59, 130, 246, 0.5)' }}>
                {localSlot === 2 
                  ? (roomStateRef.current?.slot2?.playerName || 'CHALLENGER') 
                  : (roomStateRef.current?.slot1?.playerName || 'HOST')}
              </span>
              <span style={{
                color: '#ffffff',
                backgroundColor: 'var(--purple)',
                padding: '8px 24px',
                borderRadius: '16px',
                fontSize: '2.5rem',
                border: '4px solid #ffffff',
                textShadow: '0 2px 4px rgba(0,0,0,0.5)',
                transform: 'rotate(-5deg)'
              }}>
                VS
              </span>
              <span style={{ color: '#ff4d5a', textShadow: '0 4px 12px rgba(255, 77, 90, 0.5)' }}>
                {localSlot === 2 
                  ? (roomStateRef.current?.slot1?.playerName || 'HOST') 
                  : (roomStateRef.current?.slot2?.playerName || 'CHALLENGER')}
              </span>
            </div>
          ) : (
            <div 
              key={duelIntroText}
              style={{
                fontSize: '10rem',
                fontWeight: 900,
                color: duelIntroText === 'PLAY!' ? '#4ecb71' : '#ffffff',
                textShadow: duelIntroText === 'PLAY!' 
                  ? '0 0 30px rgba(78, 203, 113, 0.6)' 
                  : '0 0 30px rgba(255, 255, 255, 0.4)',
                animation: 'pulseZoom 0.9s cubic-bezier(0.175, 0.885, 0.32, 1.275) both'
              }}
            >
              {duelIntroText}
            </div>
          )}
        </div>
      )}
      {/* 1. Duel Lobby View */}
      {mode === 'duel' && duelState === 'lobby' && (() => {
        const isHost = role === 'host';
        const allConnected = roomState.slot1.desktopConnected && roomState.slot2.desktopConnected &&
                             roomState.slot1.phoneConnected && roomState.slot2.phoneConnected;
        
        const theme = {
          cardBg: isDarkMode ? 'rgba(15, 23, 42, 0.8)' : 'var(--cream)',
          cardColor: isDarkMode ? '#ffffff' : '#0f172a',
          subBg: isDarkMode ? 'rgba(30, 41, 59, 0.6)' : '#EAE6DC',
          subBgMuted: isDarkMode ? 'rgba(30, 41, 59, 0.4)' : '#EAE6DC',
          modalOverlay: isDarkMode ? 'rgba(2, 6, 23, 0.4)' : 'rgba(230, 230, 230, 0.4)',
          modalBg: isDarkMode ? 'rgba(15, 23, 42, 0.8)' : 'var(--cream)',
          modalSubBg: isDarkMode ? 'rgba(30, 41, 59, 0.6)' : '#EAE6DC',
          textPrimary: isDarkMode ? '#ffffff' : '#0f172a',
          textSecondary: isDarkMode ? '#e2e8f0' : '#334155',
          textMuted: isDarkMode ? '#94a3b8' : '#64748b',
          textF8: isDarkMode ? '#f8fafc' : '#1e293b',
          textShadow: isDarkMode ? '0 2px 4px rgba(0, 0, 0, 0.5)' : 'none',
          cardShadow: isDarkMode 
            ? '0 10px 25px -5px rgba(0, 0, 0, 0.5), 0 8px 10px -6px rgba(0, 0, 0, 0.5)' 
            : '0 10px 25px -5px rgba(15, 23, 42, 0.12), 0 8px 10px -6px rgba(15, 23, 42, 0.12)'
        };

        const localSlotInfo = localSlot === 1 ? roomState.slot1 : roomState.slot2;
        const opponentSlotInfo = localSlot === 1 ? roomState.slot2 : roomState.slot1;

        let connectionStatusLabel = '';
        if (!localSlotInfo.phoneConnected) {
          connectionStatusLabel = 'Waiting for your phone...';
        } else if (!opponentConnected) {
          connectionStatusLabel = 'Waiting for opponent...';
        } else if (!opponentSlotInfo.phoneConnected) {
          connectionStatusLabel = "Waiting for opponent's phone...";
        } else if (!roomState.slot1.ready || !roomState.slot2.ready) {
          connectionStatusLabel = 'Waiting for players to ready up...';
        } else {
          connectionStatusLabel = 'All connected and ready!';
        }

        const bothReady = roomState.slot1.ready && roomState.slot2.ready;

        return (
          <div style={{ position: 'absolute', inset: 0, backgroundColor: isDarkMode ? '#020617' : 'var(--cream)', zIndex: 50, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <canvas
              ref={lobbyCanvasRef}
              style={{
                position: 'fixed',
                top: 0,
                left: 0,
                width: '100vw',
                height: '100vh',
                zIndex: 1,
                pointerEvents: 'none'
              }}
            />

            <div style={{ position: 'relative', zIndex: 5, width: '100%', height: '100%', display: 'flex', flexDirection: 'column', fontFamily: "'Space Grotesk', sans-serif", overflow: 'hidden' }}>
              <style>{`
                @keyframes zoomIn {
                  from { opacity: 0; transform: scale(0.7); }
                  to { opacity: 1; transform: scale(1); }
                }
                @keyframes pulseZoom {
                  0% { opacity: 0; transform: scale(2.0); filter: blur(4px); }
                  50% { opacity: 1; transform: scale(1.0); filter: blur(0); }
                  85% { opacity: 1; transform: scale(0.95); }
                  100% { opacity: 0; transform: scale(0.85); }
                }
                @keyframes pulse {
                  0% { opacity: 0.4; transform: scale(1); }
                  50% { opacity: 1; transform: scale(1.1); }
                  100% { opacity: 0.4; transform: scale(1); }
                }
                
                .main-layout-container {
                  display: flex;
                  justify-content: center;
                  align-items: center;
                  width: 100%;
                  padding: 10px 24px 30px 24px;
                  box-sizing: border-box;
                  gap: 32px;
                  flex: 1;
                  overflow-y: auto;
                  scrollbar-width: none;
                  z-index: 10;
                  position: relative;
                  max-width: 1400px;
                  margin: 0 auto;
                }
                .main-layout-container::-webkit-scrollbar { display: none; }
                
                .side-panel-card {
                  width: 320px;
                  height: 390px;
                  max-height: calc(100vh - 120px);
                  background-color: ${theme.cardBg};
                  backdrop-filter: blur(12px);
                  color: ${theme.cardColor};
                  border: none;
                  padding: 16px;
                  box-shadow: ${theme.cardShadow};
                  display: flex;
                  flex-direction: column;
                  gap: 12px;
                  box-sizing: border-box;
                  z-index: 10;
                  position: relative;
                  overflow-y: hidden;
                }
                
                .side-panel-card.left {
                  border-radius: 0px;
                  overflow-y: hidden;
                }
                
                .side-panel-card.right {
                  border-radius: 0px;
                  overflow-y: hidden;
                }
                
                .middle-column-container {
                  flex: 1;
                  max-width: 580px;
                  display: flex;
                  flex-direction: column;
                  gap: 20px;
                  align-items: center;
                  box-sizing: border-box;
                  z-index: 10;
                  position: relative;
                }
                
                /* WIDE DESKTOP LAYOUT (Width >= 1200px) */
                @media (min-width: 1200px) {
                  .side-panel-card {
                    width: 310px !important;
                    height: 390px;
                    max-height: calc(100vh - 120px);
                  }
                  .side-panel-card.left {
                    position: fixed !important;
                    left: 0 !important;
                    top: 50% !important;
                    transform: translateY(-50%) !important;
                    border: none;
                    border-radius: 0px !important;
                    max-height: calc(100vh - 80px) !important;
                    overflow-y: auto !important;
                    display: flex !important;
                    z-index: 10 !important;
                  }
                  .side-panel-card.right {
                    position: fixed !important;
                    right: 0 !important;
                    top: 50% !important;
                    transform: translateY(-50%) !important;
                    border: none;
                    border-radius: 0px !important;
                    max-height: calc(100vh - 80px) !important;
                    overflow-y: auto !important;
                    display: flex !important;
                    z-index: 10 !important;
                  }
                  .middle-column-container {
                    max-width: 580px !important;
                    margin: 0 auto !important;
                  }
                }

                /* COMPACT / WINDOWED LAYOUT (Width < 1200px OR Height <= 540px): No side panels, larger centered middle modal */
                @media (max-width: 1199px), (max-height: 540px) {
                  .side-panel-card,
                  .side-panel-card.left,
                  .side-panel-card.right {
                    display: none !important;
                  }
                  .main-layout-container {
                    display: flex !important;
                    flex-direction: column !important;
                    justify-content: center !important;
                    align-items: center !important;
                    padding: 12px 16px !important;
                    min-height: 0 !important;
                    gap: 0 !important;
                  }
                  .middle-column-container {
                    margin: auto !important;
                    max-height: calc(100vh - 60px) !important;
                    width: min(94vw, 640px) !important;
                    max-width: 640px !important;
                    display: flex !important;
                    flex-direction: column !important;
                    justify-content: center !important;
                  }
                }

                @media (max-height: 780px) {
                  .side-panel-card {
                    height: 360px !important;
                  }
                }

                @media (max-height: 620px) {
                  .side-panel-card {
                    height: 310px !important;
                  }
                }

                /* RESPONSIVE BOTTOM IN-GAME HUD BAR STYLES */
                @media (max-width: 640px) {
                  .hud-bowler-box {
                    display: none !important; /* Remove white bowler section on narrow screens < 640px */
                  }
                  .hud-bottom-bar {
                    height: 58px !important;
                  }
                  .hud-score-box {
                    width: 115px !important;
                    min-width: 115px !important;
                    padding: 0 12px !important;
                  }
                  .hud-score-box > div {
                    font-size: 1.7rem !important;
                  }
                  .hud-info-box {
                    padding: 4px 16px !important;
                  }
                  .hud-name-text {
                    font-size: 1.1rem !important;
                  }
                  .hud-stat-num {
                    font-size: 1.1rem !important;
                  }
                  .hud-stat-box {
                    min-width: 100px !important;
                    padding: 4px 12px !important;
                  }
                  .hud-bowl-btn {
                    width: 160px !important;
                    padding: 0 12px !important;
                    font-size: 0.9rem !important;
                  }
                }

                @media (max-width: 840px) {
                  .hud-bottom-bar {
                    height: 48px !important;
                  }
                  .hud-score-box {
                    width: 85px !important;
                    min-width: 85px !important;
                    padding: 0 6px !important;
                  }
                  .hud-score-box > div {
                    font-size: 1.35rem !important;
                  }
                  .hud-info-box {
                    padding: 2px 8px !important;
                  }
                  .hud-name-text {
                    font-size: 0.9rem !important;
                  }
                  .hud-stat-num {
                    font-size: 0.9rem !important;
                  }
                  .hud-stat-box {
                    min-width: 70px !important;
                    padding: 2px 6px !important;
                  }
                  .hud-bowl-btn {
                    width: 120px !important;
                    padding: 0 6px !important;
                    font-size: 0.76rem !important;
                  }
                }
              `}</style>

              {/* HEADER / NAVIGATION BAR */}
              <header style={{ 
                width: '100%', 
                padding: '12px 24px', 
                boxSizing: 'border-box', 
                display: 'flex', 
                flexDirection: 'row', 
                justifyContent: 'space-between', 
                alignItems: 'center', 
                zIndex: 20,
                position: 'relative',
                flexShrink: 0,
                backgroundColor: theme.cardBg,
                borderBottom: 'none',
                boxShadow: 'none'
              }}>
                <div style={{ display: 'flex', alignItems: 'center' }}>
                  <h1 
                    onClick={onBackToMenu}
                    style={{
                    fontSize: '2.4rem',
                    color: '#ffffff',
                    margin: 0,
                    fontWeight: '800',
                    lineHeight: '1',
                    textTransform: 'uppercase',
                    textShadow: theme.textShadow,
                    transform: 'skewX(-6deg)',
                    letterSpacing: '0.02em',
                    display: 'flex',
                    alignItems: 'baseline',
                    gap: '8px',
                    cursor: 'pointer'
                  }}>
                    <span style={{ fontFamily: "'Baloo 2', cursive, sans-serif", fontWeight: '800', color: theme.textPrimary }}>swing</span>
                    <span style={{ fontFamily: "'Bungee', sans-serif", fontWeight: '900', color: '#ff4d5a' }}>cricket</span>
                  </h1>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '24px' }}>
                  <a href="#leaderboard" onClick={(e) => { e.preventDefault(); setShowLeaderboard(true); }} style={{
                    color: theme.textPrimary,
                    fontFamily: "'Space Grotesk', sans-serif",
                    fontWeight: '955',
                    fontSize: '1.25rem',
                    textDecoration: 'none',
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em',
                    borderBottom: '2.5px solid transparent',
                    cursor: 'pointer',
                    textShadow: theme.textShadow
                  }}>
                    Leaderboard
                  </a>
                  <a href="#feedback" onClick={(e) => { e.preventDefault(); onOpenFeedback('feature', 'lobby_header'); }} style={{
                    color: theme.textPrimary,
                    fontFamily: "'Space Grotesk', sans-serif",
                    fontWeight: '955',
                    fontSize: '1.25rem',
                    textDecoration: 'none',
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em',
                    borderBottom: '2.5px solid transparent',
                    cursor: 'pointer',
                    textShadow: theme.textShadow
                  }}>
                    Feedback
                  </a>
                  <a href="#faq" onClick={(e) => { e.preventDefault(); setShowFaq(true); }} style={{
                    color: theme.textPrimary,
                    fontFamily: "'Space Grotesk', sans-serif",
                    fontWeight: '955',
                    fontSize: '1.25rem',
                    textDecoration: 'none',
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em',
                    borderBottom: '2.5px solid transparent',
                    cursor: 'pointer',
                    textShadow: theme.textShadow
                  }}>
                    FAQ
                  </a>
                  <button 
                    onClick={() => setIsDarkMode(!isDarkMode)}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      borderBottom: 'none',
                      textDecoration: 'none',
                      color: theme.textPrimary,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: '4px',
                      transition: 'transform 0.2s, color 0.2s',
                      outline: 'none',
                      boxShadow: 'none',
                      marginLeft: '4px'
                    }}
                    onMouseEnter={(e) => { e.currentTarget.style.color = '#ff4d5a'; e.currentTarget.style.transform = 'scale(1.15)'; }}
                    onMouseLeave={(e) => { e.currentTarget.style.color = theme.textPrimary; e.currentTarget.style.transform = 'scale(1)'; }}
                    title={isDarkMode ? "Switch to Light Mode" : "Switch to Dark Mode"}
                  >
                    {isDarkMode ? (
                      /* Moon Icon */
                      <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                      </svg>
                    ) : (
                      /* Sun Icon */
                      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="5" fill="currentColor" />
                        <line x1="12" y1="1" x2="12" y2="3" />
                        <line x1="12" y1="21" x2="12" y2="23" />
                        <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
                        <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
                        <line x1="1" y1="12" x2="3" y2="12" />
                        <line x1="21" y1="12" x2="23" y2="12" />
                        <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
                        <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
                      </svg>
                    )}
                  </button>
                </div>
              </header>

              {/* Settings button under the header aligned with layout margins */}
              <div style={{ padding: '16px 4% 0 24px', width: '100%', boxSizing: 'border-box', position: 'relative', zIndex: 15 }}>
                <button 
                  onClick={() => setShowSettings(true)} 
                  className="settings-trigger-btn"
                  style={{ display: 'inline-flex', padding: '8px 20px', fontSize: '0.9rem' }}
                >
                  SETTINGS
                </button>
              </div>

              {/* MAIN LAYOUT WRAPPER */}
              <div className="main-layout-container" style={{ paddingTop: '10px' }}>
                {/* LEFT COLUMN: Pairing & Controls Box (Exact copy paste of home screen side panel) */}
                <div className="side-panel-card left" style={{ paddingTop: '16px', paddingBottom: '16px' }}>
                  {/* YOUR PHONE IS THE BAT heading */}
                  <div style={{ textAlign: 'center', marginBottom: '8px', lineHeight: '1.1' }}>
                    <span style={{ fontFamily: "'Bungee', sans-serif", fontSize: '1.35rem', color: isDarkMode ? '#ffffff' : '#0f172a', letterSpacing: '0.02em' }}>
                      YOUR PHONE IS THE{' '}
                    </span>
                    <span style={{ fontFamily: "'Bungee', sans-serif", fontSize: '1.35rem', color: '#ff4d5a', letterSpacing: '0.02em' }}>
                      BAT
                    </span>
                  </div>

                  {/* Mouse/Phone tab selector */}
                  <div style={{ display: 'flex', backgroundColor: theme.subBg, borderRadius: '8px', padding: '4px', overflow: 'hidden' }}>
                    <button 
                      onClick={() => {
                        setControlMode('phone');
                        socketRef.current?.emit('change-control-mode', { roomCode, slot: localSlot, controlMode: 'phone' });
                      }}
                      style={{
                        flex: 1,
                        padding: '8px',
                        backgroundColor: controlMode === 'phone' ? '#ff4d5a' : 'transparent',
                        color: controlMode === 'phone' ? '#ffffff' : theme.textMuted,
                        fontWeight: '955',
                        fontFamily: "'Bungee', sans-serif",
                        fontSize: '1.1rem',
                        border: 'none',
                        borderRadius: '8px',
                        cursor: 'pointer',
                        outline: 'none'
                      }}
                    >
                      PHONE
                    </button>
                    <button 
                      onClick={() => {
                        setControlMode('mouse');
                        socketRef.current?.emit('change-control-mode', { roomCode, slot: localSlot, controlMode: 'mouse' });
                      }}
                      style={{
                        flex: 1,
                        padding: '8px',
                        backgroundColor: controlMode === 'mouse' ? '#ff4d5a' : 'transparent',
                        color: controlMode === 'mouse' ? '#ffffff' : theme.textMuted,
                        fontWeight: '955',
                        fontFamily: "'Bungee', sans-serif",
                        fontSize: '1.1rem',
                        border: 'none',
                        borderRadius: '8px',
                        cursor: 'pointer',
                        outline: 'none'
                      }}
                    >
                      MOUSE
                    </button>
                  </div>

                  {controlMode === 'phone' ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', flex: 1 }}>
                      <div style={{ 
                        display: 'flex', 
                        flexDirection: 'column', 
                        alignItems: 'center', 
                        gap: '4px', 
                        textAlign: 'center' 
                      }}>
                        <div style={{ fontSize: '0.8rem', color: theme.textSecondary, fontWeight: '900', textAlign: 'center', lineHeight: '1.2' }}>
                          Scan the QR code to pair your phone.
                        </div>
                      </div>
                      
                      {/* QR Code and Room Code Section */}
                      <div style={{ display: 'flex', width: '100%', gap: '12px', padding: '4px 0' }}>
                        {/* Left Side: QR Code */}
                        <div style={{
                          display: 'flex',
                          flexDirection: 'column',
                          backgroundColor: '#ffffff',
                          borderRadius: '8px',
                          overflow: 'hidden',
                          flex: 1,
                          boxShadow: '0 4px 10px rgba(0,0,0,0.15)',
                          boxSizing: 'border-box'
                        }}>
                          <div style={{
                            display: 'flex',
                            justifyContent: 'center',
                            alignItems: 'center',
                            padding: '10px 12px',
                            boxSizing: 'border-box',
                            height: '100%'
                          }}>
                            <QRCodeCanvas 
                              value={phonePairingUrl || 'https://swing.gg'} 
                              size={96} 
                              bgColor="#ffffff" 
                              fgColor="#000000" 
                              level="M"
                            />
                          </div>
                        </div>

                        {/* Right Side: Room Code & Regenerate Button */}
                        <div style={{
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'space-between',
                          flex: 1,
                          gap: '8px'
                        }}>
                          {roomCode && (
                            <div style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              backgroundColor: '#ffffff',
                              borderRadius: '8px',
                              padding: '10px 16px',
                              flex: 1,
                              boxShadow: '0 4px 10px rgba(0,0,0,0.15)',
                              userSelect: 'none'
                            }}>
                              <span style={{ color: '#ff4d5a', fontFamily: "'Bungee', sans-serif", fontSize: '2rem', letterSpacing: '0.05em' }}>
                                {roomCode}
                              </span>
                            </div>
                          )}
                          <button
                            onClick={() => {
                              if (socketRef.current) {
                                const name = (localStorage.getItem('cricket_leaderboard_player_name') || 'GUEST').toUpperCase();
                                socketRef.current.emit('create-room', { playerName: name });
                              }
                            }}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '6px',
                              backgroundColor: 'rgba(255, 255, 255, 0.1)',
                              border: '1px solid rgba(255, 255, 255, 0.2)',
                              borderRadius: '6px',
                              color: '#fff',
                              padding: '6px 12px',
                              fontSize: '0.8rem',
                              fontFamily: "'Space Grotesk', sans-serif",
                              cursor: 'pointer',
                              transition: 'all 0.2s',
                              outline: 'none'
                            }}
                            onMouseOver={(e) => {
                              e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.2)';
                            }}
                            onMouseOut={(e) => {
                              e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.1)';
                            }}
                          >
                            <span style={{ fontSize: '1.2rem', lineHeight: '1' }}>↻</span>
                            Regenerate
                          </button>
                        </div>
                      </div>
                      {!controllerConnected && (
                        <div style={{
                          display: 'flex',
                          alignItems: 'flex-start',
                          fontSize: '12.5px',
                          color: 'rgba(255, 255, 255, 0.65)',
                          textAlign: 'left',
                          fontFamily: "'Space Grotesk', sans-serif",
                          fontWeight: 'normal',
                          lineHeight: '1.3',
                          width: '100%',
                          boxSizing: 'border-box',
                          padding: '0',
                          margin: '6px 0 2px 0'
                        }}>
                          <span style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            width: '16px',
                            height: '16px',
                            borderRadius: '50%',
                            border: '1px solid rgba(255, 255, 255, 0.55)',
                            fontSize: '11px',
                            fontFamily: 'system-ui, -apple-system, sans-serif',
                            fontWeight: 'bold',
                            marginRight: '8px',
                            marginTop: '2px',
                            flexShrink: 0
                          }}>i</span>
                          <span style={{ flex: 1 }}>
                            Having trouble pairing? Refresh both devices or{' '}
                            <span 
                              onClick={() => {
                                if (socketRef.current) {
                                  const name = (localStorage.getItem('cricket_leaderboard_player_name') || 'GUEST').toUpperCase();
                                  socketRef.current.emit('create-room', { playerName: name });
                                }
                              }}
                              style={{ 
                                color: '#ff4d5a', 
                                textDecoration: 'underline', 
                                cursor: 'pointer',
                                fontWeight: 'bold'
                              }}
                            >
                              regenerate the room code
                            </span>.
                          </span>
                        </div>
                      )}

                      {/* Copy link widget */}
                      <div style={{ 
                        display: 'flex', 
                        alignItems: 'center', 
                        justifyContent: 'space-between', 
                        width: '100%', 
                        boxSizing: 'border-box',
                        padding: '2px 0',
                        borderTop: `1px solid ${theme.textMuted}25`,
                        marginTop: '2px'
                      }}>
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', overflow: 'hidden', flex: 1, marginRight: '8px' }}>
                          <span style={{ fontSize: '0.7rem', fontWeight: '955', color: theme.textMuted, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                            Pairing Link
                          </span>
                          <span 
                            style={{ 
                              fontSize: '0.9rem', 
                              fontWeight: '955', 
                              color: theme.textPrimary, 
                              fontFamily: "'Space Grotesk', sans-serif",
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              maxWidth: '170px',
                              display: 'inline-block'
                            }}
                            title={phonePairingUrl}
                          >
                            {phonePairingUrl ? phonePairingUrl.substring(phonePairingUrl.indexOf('//') + 2) : 'swing.gg'}
                          </span>
                        </div>
                        <button 
                          onClick={handleCopy}
                          style={{
                            backgroundColor: copied ? '#4ecb71' : '#ff4d5a',
                            color: '#ffffff',
                            border: 'none',
                            borderRadius: '8px',
                            padding: '6px 12px',
                            fontSize: '0.75rem',
                            fontWeight: '955',
                            fontFamily: "'Space Grotesk', sans-serif",
                            cursor: 'pointer',
                            whiteSpace: 'nowrap'
                          }}
                        >
                          {copied ? 'COPIED!' : 'COPY'}
                        </button>
                      </div>

                      {/* Status indicator at bottom of card */}
                      <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '10px',
                        padding: '8px',
                        borderRadius: '8px',
                        border: 'none',
                        backgroundColor: controllerConnected ? '#4ecb71' : '#ffc93c',
                        color: '#000000',
                        fontWeight: '955',
                        fontSize: '1rem',
                        textTransform: 'uppercase',
                        marginTop: '6px',
                        width: '100%',
                        boxSizing: 'border-box',
                        fontFamily: "'Space Grotesk', sans-serif"
                      }}>
                        <span style={{
                          width: '10px',
                          height: '10px',
                          borderRadius: '50%',
                          backgroundColor: controllerConnected ? '#00e676' : '#ffea00',
                          display: 'inline-block'
                        }} />
                        <span>
                          {controllerConnected ? 'Phone Connected' : 'Waiting for phone'}
                        </span>
                      </div>

                    </div>
                  ) : (
                    <div style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                      flex: 1,
                      justifyContent: 'center',
                      alignItems: 'center',
                      width: '100%',
                      height: '100%',
                      boxSizing: 'border-box'
                    }}>
                      {/* TITLE */}
                      <h3 style={{
                        fontFamily: "'Bungee', sans-serif",
                        fontWeight: '955',
                        fontSize: '1.2rem',
                        color: theme.textPrimary,
                        margin: '0 0 2px 0',
                        textTransform: 'uppercase',
                        letterSpacing: '0.05em',
                        textAlign: 'center'
                      }}>
                        CAREER STATS
                      </h3>

                      {/* 2x3 STATS GRID - MONOCHROME CARDS & WHITE TEXT */}
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', width: '100%' }}>
                        {/* BEST FIGURES */}
                        <div style={{ backgroundColor: 'rgba(255, 255, 255, 0.07)', padding: '8px 4px', borderRadius: '0px', border: 'none', textAlign: 'center' }}>
                          <div style={{ fontSize: '0.62rem', fontWeight: 955, textTransform: 'uppercase', color: '#ffffff', opacity: 0.7, fontFamily: "'Space Grotesk', sans-serif" }}>BEST FIGURES</div>
                          <div style={{ fontSize: '1.1rem', fontWeight: 955, fontFamily: "'Baloo 2', sans-serif", lineHeight: 1.1, color: '#ffffff', marginTop: '2px' }}>
                            {playerProfile?.high_score ?? (parseInt(localStorage.getItem('cricket_best_survival_runs') || '0', 10))} OFF {localStorage.getItem('cricket_best_survival_balls') || '15'}
                          </div>
                        </div>

                        {/* TOTAL RUNS */}
                        <div style={{ backgroundColor: 'rgba(255, 255, 255, 0.07)', padding: '8px 4px', borderRadius: '0px', border: 'none', textAlign: 'center' }}>
                          <div style={{ fontSize: '0.62rem', fontWeight: 955, textTransform: 'uppercase', color: '#ffffff', opacity: 0.7, fontFamily: "'Space Grotesk', sans-serif" }}>TOTAL RUNS</div>
                          <div style={{ fontSize: '1.1rem', fontWeight: 955, fontFamily: "'Baloo 2', sans-serif", lineHeight: 1.1, color: '#ffffff', marginTop: '2px' }}>
                            {playerProfile?.total_runs ?? 0} RUNS
                          </div>
                        </div>

                        {/* MATCHES (PLAIN DARK CARD) */}
                        <div style={{ backgroundColor: 'rgba(255, 255, 255, 0.07)', padding: '8px 4px', borderRadius: '0px', border: 'none', textAlign: 'center' }}>
                          <div style={{ fontSize: '0.62rem', fontWeight: 955, textTransform: 'uppercase', color: '#ffffff', opacity: 0.7, fontFamily: "'Space Grotesk', sans-serif" }}>MATCHES</div>
                          <div style={{ fontSize: '1.1rem', fontWeight: 955, fontFamily: "'Baloo 2', sans-serif", lineHeight: 1.1, color: '#ffffff', marginTop: '2px' }}>
                            {playerProfile?.total_matches ?? (parseInt(localStorage.getItem('cricket_games_finished') || '0', 10))} MATCHES
                          </div>
                        </div>

                        {/* BALLS FACED (PLAIN DARK CARD) */}
                        <div style={{ backgroundColor: 'rgba(255, 255, 255, 0.07)', padding: '8px 4px', borderRadius: '0px', border: 'none', textAlign: 'center' }}>
                          <div style={{ fontSize: '0.62rem', fontWeight: 955, textTransform: 'uppercase', color: '#ffffff', opacity: 0.7, fontFamily: "'Space Grotesk', sans-serif" }}>BALLS FACED</div>
                          <div style={{ fontSize: '1.1rem', fontWeight: 955, fontFamily: "'Baloo 2', sans-serif", lineHeight: 1.1, color: '#ffffff', marginTop: '2px' }}>
                            {playerProfile?.total_balls_faced ?? 0} BALLS
                          </div>
                        </div>

                        {/* BEST STRIKE RATE (PLAIN DARK CARD) */}
                        <div style={{ backgroundColor: 'rgba(255, 255, 255, 0.07)', padding: '8px 4px', borderRadius: '0px', border: 'none', textAlign: 'center' }}>
                          <div style={{ fontSize: '0.62rem', fontWeight: 955, textTransform: 'uppercase', color: '#ffffff', opacity: 0.7, fontFamily: "'Space Grotesk', sans-serif" }}>BEST S/R</div>
                          <div style={{ fontSize: '1.1rem', fontWeight: 955, fontFamily: "'Baloo 2', sans-serif", lineHeight: 1.1, color: '#ffffff', marginTop: '2px' }}>
                            {playerProfile?.highest_strike_rate ?? '0.00'} S/R
                          </div>
                        </div>

                        {/* OVERALL STRIKE RATE (PLAIN DARK CARD) */}
                        <div style={{ backgroundColor: 'rgba(255, 255, 255, 0.07)', padding: '8px 4px', borderRadius: '0px', border: 'none', textAlign: 'center' }}>
                          <div style={{ fontSize: '0.62rem', fontWeight: 955, textTransform: 'uppercase', color: '#ffffff', opacity: 0.7, fontFamily: "'Space Grotesk', sans-serif" }}>OVERALL S/R</div>
                          <div style={{ fontSize: '1.1rem', fontWeight: 955, fontFamily: "'Baloo 2', sans-serif", lineHeight: 1.1, color: '#ffffff', marginTop: '2px' }}>
                            {playerProfile?.total_balls_faced > 0 ? ((playerProfile.total_runs / playerProfile.total_balls_faced) * 100).toFixed(2) : '0.00'} S/R
                          </div>
                        </div>
                      </div>

                      {/* BOUNDARIES & DOTS ROW */}
                      <div style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        width: '100%',
                        backgroundColor: 'rgba(15, 23, 42, 0.7)',
                        border: '1px solid rgba(255, 255, 255, 0.1)',
                        padding: '8px 12px',
                        borderRadius: '0px',
                        fontSize: '0.82rem',
                        fontWeight: 955,
                        fontFamily: "'Space Grotesk', sans-serif",
                        color: '#ffffff',
                        boxSizing: 'border-box',
                        marginTop: '2px'
                      }}>
                        <span>4S: <strong style={{ color: '#34d399', fontFamily: "'Baloo 2', sans-serif", fontSize: '1.05rem', marginLeft: '2px' }}>{playerProfile?.total_fours ?? 0}</strong></span>
                        <span>6S: <strong style={{ color: '#ff4d5a', fontFamily: "'Baloo 2', sans-serif", fontSize: '1.05rem', marginLeft: '2px' }}>{playerProfile?.total_sixes ?? 0}</strong></span>
                        <span>DOTS: <strong style={{ color: '#fbbf24', fontFamily: "'Baloo 2', sans-serif", fontSize: '1.05rem', marginLeft: '2px' }}>{playerProfile?.total_dots ?? 0}</strong></span>
                      </div>
                    </div>
                  )}
                </div>

                {/* MIDDLE COLUMN: Connections & Action buttons */}
                <div className="middle-column-container">
                  {/* DUEL header in big text */}
                  <h2 style={{ fontFamily: "'Bungee', sans-serif", fontSize: '6.5rem', fontWeight: 900, textTransform: 'uppercase', margin: 0, color: '#ff4d5a', textShadow: theme.textShadow, lineHeight: 1 }}>
                    DUEL
                  </h2>

                  {/* Room code below DUEL */}
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                    <div style={{ fontSize: '2.2rem', fontWeight: '955', fontFamily: "'Space Grotesk', sans-serif", color: theme.textSecondary, textTransform: 'uppercase', letterSpacing: '0.05em', marginTop: '10px' }}>
                      ROOM CODE: <span style={{ color: '#000000', fontFamily: "'Bungee', sans-serif", fontSize: '2.8rem', marginLeft: '6px' }}>{roomState?.duelCode || roomCode}</span>
                    </div>
                    <div style={{ fontSize: '0.9rem', color: '#000000', marginTop: '2px', fontWeight: 'bold', fontFamily: "'Space Grotesk', sans-serif", textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                      Share this code with a friend
                    </div>
                  </div>

                  {/* VS box */}
                  <div style={{
                    width: '100%',
                    backgroundColor: theme.cardBg,
                    backdropFilter: 'blur(12px)',
                    color: theme.cardColor,
                    boxShadow: theme.cardShadow,
                    padding: '32px 24px',
                    boxSizing: 'border-box',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '24px',
                    marginTop: '10px'
                  }}>
                    {(() => {
                      const leftSlot = localSlot === 1 ? roomState.slot1 : roomState.slot2;
                      const rightSlot = localSlot === 1 ? roomState.slot2 : roomState.slot1;
                      const isOpponentPresent = localSlot === 1 ? opponentConnected : true;
                      
                      return (
                        <div style={{ display: 'flex', width: '100%', alignItems: 'center', justifyContent: 'space-between', gap: '16px' }}>
                          {/* LEFT SIDE (LOCAL PLAYER / YOU) */}
                          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
                            <span style={{ 
                              fontFamily: "'Bungee', sans-serif", 
                              fontSize: getPlayerNameFontSize((leftSlot.playerName || 'GUEST') + ' (YOU)'), 
                              color: '#3b82f6', // ALWAYS BLUE FOR YOU
                              textAlign: 'center', 
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              maxWidth: '100%',
                              display: 'block'
                            }}>
                              {leftSlot.playerName || 'GUEST'} (YOU)
                            </span>
                            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
                              <span style={{
                                fontSize: '1.2rem',
                                fontWeight: '955',
                                color: (leftSlot.controlMode === 'mouse' || leftSlot.phoneConnected) ? '#4ecb71' : '#ff4d5a',
                              }}>
                                {leftSlot.controlMode === 'mouse' ? 'Mouse Connected' : (leftSlot.phoneConnected ? 'Phone Connected' : 'Phone Disconnected')}
                              </span>
                              
                              <span style={{
                                fontSize: '1.2rem',
                                fontWeight: '955',
                                color: leftSlot.ready ? '#4ecb71' : '#ffc93c',
                                marginTop: '4px'
                              }}>
                                {leftSlot.ready ? 'Ready' : 'Not Ready'}
                              </span>
                            </div>
                          </div>

                          {/* VS */}
                          <div style={{
                            width: '46px',
                            height: '46px',
                            borderRadius: '50%',
                            backgroundColor: '#ffffff',
                            border: `3px solid ${theme.textPrimary}`,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontFamily: "'Bungee', sans-serif",
                            fontSize: '1.1rem',
                            color: '#0f172a',
                            fontWeight: '900',
                            boxShadow: '0 4px 6px rgba(0,0,0,0.1)',
                            flexShrink: 0
                          }}>
                            VS
                          </div>

                          {/* RIGHT SIDE (OPPONENT / CHALLENGER) */}
                          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
                            <span style={{ 
                              fontFamily: "'Bungee', sans-serif", 
                              fontSize: getPlayerNameFontSize(!isOpponentPresent ? 'WAITING...' : (rightSlot.playerName || 'GUEST')), 
                              color: '#ff4d5a', // ALWAYS RED FOR OPPONENT
                              textAlign: 'center', 
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              maxWidth: '100%',
                              display: 'block'
                            }}>
                              {!isOpponentPresent ? 'WAITING...' : (rightSlot.playerName || 'GUEST')}
                            </span>
                            {!isOpponentPresent ? (
                              <span style={{
                                fontSize: '1.2rem',
                                fontWeight: '955',
                                color: theme.textMuted,
                                animation: 'pulse 2s infinite',
                                textTransform: 'uppercase',
                                letterSpacing: '0.05em',
                                textAlign: 'center'
                              }}>
                                Invite a friend to join
                              </span>
                            ) : (
                              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
                                <span style={{
                                  fontSize: '1.2rem',
                                  fontWeight: '955',
                                  color: (rightSlot.controlMode === 'mouse' || rightSlot.phoneConnected) ? '#4ecb71' : '#ff4d5a',
                                }}>
                                  {rightSlot.controlMode === 'mouse' ? 'Mouse Connected' : (rightSlot.phoneConnected ? 'Phone Connected' : 'Phone Disconnected')}
                                </span>

                                <span style={{
                                  fontSize: '1.2rem',
                                  fontWeight: '955',
                                  color: rightSlot.ready ? '#4ecb71' : '#ffc93c',
                                  marginTop: '4px'
                                }}>
                                  {rightSlot.ready ? 'Ready' : 'Not Ready'}
                                </span>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                  {/* READY UP button under the VS modal */}
                  <div style={{ width: '100%', marginTop: '10px' }}>
                    <button
                      onClick={() => {
                        const newReady = !localSlotInfo.ready;
                        socketRef.current?.emit('duel-ready', { roomCode, role, ready: newReady });
                        trackEvent('duel_player_ready_toggled', {
                          room_code: roomCode,
                          role,
                          ready: newReady,
                        });
                      }}
                      style={{
                        width: '100%',
                        padding: '16px',
                        backgroundColor: localSlotInfo.ready ? '#4ecb71' : '#ffc93c',
                        color: '#000000',
                        fontWeight: '955',
                        fontFamily: "'Bungee', sans-serif",
                        fontSize: '1.2rem',
                        border: 'none',
                        cursor: 'pointer',
                        outline: 'none',
                        transition: 'transform 0.1s'
                      }}
                    >
                      {localSlotInfo.ready ? 'READY (CLICK TO UNREADY)' : 'READY UP'}
                    </button>
                  </div>

                  {/* Dynamic Action / Start bar */}
                  <div style={{ width: '100%', marginTop: '10px' }}>
                    {bothReady ? (
                      isHost ? (
                        <button
                          onClick={() => {
                            if (socketRef.current?.connected) {
                              socketRef.current.emit('duel-start-trigger', { roomCode });
                            }
                          }}
                          style={{
                            width: '100%', padding: '18px', color: '#ffffff', fontWeight: 900, fontSize: '1.2rem',
                            textTransform: 'uppercase', letterSpacing: '0.05em', border: 'none',
                            backgroundColor: 'var(--green)',
                            cursor: 'pointer',
                            fontFamily: "'Bungee', sans-serif", transition: 'transform 0.1s'
                          }}
                        >
                          START MATCH
                        </button>
                      ) : (
                        <div style={{
                          width: '100%', padding: '18px', color: theme.textPrimary, fontWeight: 900, fontSize: '1.1rem',
                          textTransform: 'uppercase', letterSpacing: '0.05em', border: `2.5px dashed ${theme.textMuted}50`,
                          backgroundColor: theme.subBg,
                          textAlign: 'center',
                          fontFamily: "'Space Grotesk', sans-serif"
                        }}>
                          Waiting for host to start...
                        </div>
                      )
                    ) : (
                      <div style={{
                        width: '100%', padding: '18px', color: theme.textMuted, fontWeight: 900, fontSize: '1.1rem',
                        textTransform: 'uppercase', letterSpacing: '0.05em', border: 'none',
                        backgroundColor: theme.subBgMuted,
                        textAlign: 'center',
                        fontFamily: "'Space Grotesk', sans-serif', monospace",
                        animation: 'pulse 1.8s infinite'
                      }}>
                        {connectionStatusLabel}
                      </div>
                    )}
                  </div>
                </div>

                {/* RIGHT COLUMN: Player Name settings, matchups, and formats */}
                <div className="side-panel-card right">
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', flex: 1, justifyContent: 'space-between' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                      {/* Name input - Exactly like home screen */}
                      <span style={{ fontSize: '0.75rem', fontWeight: '955', color: theme.textMuted, textTransform: 'uppercase', letterSpacing: '0.08em' }}>Player Name</span>
                      <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        backgroundColor: 'rgba(128, 128, 128, 0.08)',
                        borderRadius: '8px',
                        padding: '0 12px',
                        boxSizing: 'border-box',
                        border: `2px solid ${isDarkMode ? '#ffffff' : '#000000'}`,
                        marginBottom: '8px'
                      }}>
                        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ color: isDarkMode ? '#ffffff' : '#000000', opacity: 0.8, marginRight: '4px', flexShrink: 0 }}>
                          <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                          <circle cx="12" cy="7" r="4"></circle>
                        </svg>
                        <input 
                          type="text" 
                          value={localPlayerName} 
                          placeholder="GUEST"
                          onChange={handleNameChange}
                          disabled={isCrazyGames()}
                          readOnly={isCrazyGames()}
                          title={isCrazyGames() ? 'This username is linked to your CrazyGames account' : 'Edit Username'}
                          maxLength={15}
                          style={{
                            flex: 1,
                            minWidth: '0',
                            width: '100%',
                            backgroundColor: 'transparent',
                            color: isDarkMode ? '#ffffff' : '#000000',
                            border: 'none',
                            padding: '12px 6px',
                            fontSize: '1.2rem',
                            fontWeight: '955',
                            fontFamily: "'Space Grotesk', sans-serif",
                            textTransform: 'uppercase',
                            outline: 'none',
                            boxShadow: 'none',
                            cursor: isCrazyGames() ? 'not-allowed' : 'text',
                            opacity: isCrazyGames() ? 0.95 : 1
                          }}
                        />
                        <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ color: isDarkMode ? '#ffffff' : '#000000', marginLeft: '4px', flexShrink: 0, opacity: 0.9 }}>
                          <path d="M12 20h9"></path>
                          <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path>
                        </svg>
                      </div>

                      {/* Match players info */}
                      <div style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px',
                        padding: '10px 14px',
                        backgroundColor: theme.subBg,
                        border: 'none',
                        boxSizing: 'border-box'
                      }}>
                        <span style={{ fontSize: '0.75rem', fontWeight: '955', color: theme.textMuted, textTransform: 'uppercase', letterSpacing: '0.08em' }}>PLAYERS</span>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.85rem', fontWeight: '900' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', color: theme.textPrimary }}>
                            <span>Player 1:</span>
                            <span>{roomState.slot1.playerName || 'GUEST'}{localSlot === 1 ? ' (YOU)' : ''}</span>
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', color: theme.textPrimary }}>
                            <span>Player 2:</span>
                            <span>{!opponentConnected ? 'Waiting...' : `${roomState.slot2.playerName || 'GUEST'}${localSlot === 2 ? ' (YOU)' : ''}`}</span>
                          </div>
                        </div>
                      </div>

                      {/* Match settings details with Over Selector */}
                      <div style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                        padding: '10px 14px',
                        backgroundColor: theme.subBg,
                        border: 'none',
                        boxSizing: 'border-box'
                      }}>
                        <span style={{ fontSize: '0.75rem', fontWeight: '955', color: theme.textMuted, textTransform: 'uppercase', letterSpacing: '0.08em' }}>Match settings</span>
                        
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                          <span style={{ fontSize: '0.8rem', fontWeight: '900', color: theme.textSecondary }}>OVERS:</span>
                          <div style={{ display: 'flex', gap: '6px' }}>
                            {['1', '2', '3', '4', '5'].map((o) => {
                              const isSelected = oversLimit === o;
                              return (
                                <button
                                  key={o}
                                  onClick={() => handleOversChange(o)}
                                  disabled={role !== 'host'}
                                  style={{
                                    flex: 1,
                                    padding: '6px 0',
                                    border: 'none',
                                    fontFamily: "'Bungee', sans-serif",
                                    fontSize: '0.9rem',
                                    fontWeight: '900',
                                    backgroundColor: isSelected ? '#ff4d5a' : theme.subBgMuted,
                                    color: isSelected ? '#ffffff' : theme.textMuted,
                                    cursor: role === 'host' ? 'pointer' : 'not-allowed',
                                    opacity: role === 'host' ? 1 : 0.6
                                  }}
                                >
                                  {o}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    </div>

                    <button
                      onClick={() => {
                        const duelCode = roomState?.duelCode || roomCode;
                        const shareUrl = isCrazyGames()
                          ? (sdkInviteUrl || getCrazyGamesFallbackUrl(duelCode, 'guest'))
                          : `${window.location.origin}/?duel=${duelCode}`;
                        if (navigator.clipboard && window.isSecureContext) {
                          navigator.clipboard.writeText(shareUrl)
                            .then(() => {
                              setCopiedInvite(true);
                              setTimeout(() => setCopiedInvite(false), 2000);
                            })
                            .catch(() => {});
                        } else {
                          const textArea = document.createElement("textarea");
                          textArea.value = shareUrl;
                          document.body.appendChild(textArea);
                          textArea.select();
                          try {
                            document.execCommand('copy');
                            setCopiedInvite(true);
                            setTimeout(() => setCopiedInvite(false), 2000);
                          } catch (err) {}
                          document.body.removeChild(textArea);
                        }
                      }}
                      style={{
                        width: '100%',
                        padding: '14px',
                        backgroundColor: '#3b82f6',
                        color: '#ffffff',
                        fontWeight: '955',
                        fontFamily: "'Bungee', sans-serif",
                        fontSize: '1rem',
                        border: 'none',
                        borderRadius: '8px',
                        cursor: 'pointer',
                        outline: 'none',
                        transition: 'transform 0.1s',
                        marginTop: 'auto',
                        marginBottom: '10px'
                      }}
                    >
                      {copiedInvite ? 'COPIED!' : 'INVITE FRIEND'}
                    </button>

                    <button
                      onClick={onBackToMenu}
                      style={{
                        width: '100%',
                        padding: '14px',
                        backgroundColor: '#ff4d5a',
                        color: '#ffffff',
                        fontWeight: '955',
                        fontFamily: "'Bungee', sans-serif",
                        fontSize: '1rem',
                        border: 'none',
                        borderRadius: '8px',
                        cursor: 'pointer',
                        outline: 'none',
                        transition: 'transform 0.1s'
                      }}
                    >
                      LEAVE LOBBY
                    </button>
                  </div>
                </div>
              </div>

              {/* FOOTER */}
              <footer style={{
                width: '100%',
                padding: '10px 24px',
                backgroundColor: theme.cardBg,
                borderTop: 'none',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                fontFamily: "'Space Grotesk', sans-serif",
                color: theme.textPrimary,
                position: 'relative',
                zIndex: 5,
                boxSizing: 'border-box',
                flexWrap: 'wrap',
                flexShrink: 0,
                gap: '12px',
                marginTop: 'auto'
              }}>
                {/* Left: Discord & YouTube Links */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flex: 1, justifyContent: 'flex-start' }}>
                  {/* Discord */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <svg width="18" height="18" viewBox="0 0 127.14 96.36" fill="currentColor" style={{ color: '#5865F2' }}>
                      <path d="M107.7,8.07A105.15,105.15,0,0,0,77.26,0a77.19,77.19,0,0,0-3.3,6.83A96.67,96.67,0,0,0,53.22,6.83,77.19,77.19,0,0,0,49.88,0,105.15,105.15,0,0,0,19.44,8.07C3.66,31.58-1.86,54.65,1,77.53A105.73,105.73,0,0,0,32,96.36a77.7,77.7,0,0,0,6.63-10.85,68.43,68.43,0,0,1-10.4-5c.87-.64,1.71-1.32,2.51-2a75.46,75.46,0,0,0,72.71,0c.8.7,1.64,1.38,2.51,2a68.43,68.43,0,0,1-10.4,5,77.7,77.7,0,0,0,6.63,10.85,105.73,105.73,0,0,0,31.6-18.83C129.24,49.25,123.07,26.47,107.7,8.07ZM42.45,65.69C36.18,65.69,31,60,31,53S36.18,40.36,42.45,40.36,53.83,46,53.83,53,48.72,65.69,42.45,65.69Zm42.24,0C78.41,65.69,73.24,60,73.24,53S78.41,40.36,84.69,40.36,96.07,46,96.07,53,91,65.69,84.69,65.69Z"/>
                    </svg>
                    <a href="https://discord.com/invite/T7D5eVZjyM" target="_blank" rel="noreferrer" style={{ 
                      color: '#5865F2', 
                      textDecoration: 'none', 
                      fontWeight: '955',
                      fontSize: '1rem',
                      textTransform: 'uppercase',
                      borderBottom: '2px solid #5865F2' 
                    }}>
                      discord
                    </a>
                  </div>

                  {/* YouTube */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" style={{ color: '#ef4444' }}>
                      <path d="M23.498 6.163c-.05-1.963-.586-3.417-1.425-4.526C20.84.383 19.38 0 17.5 0 12 0 6 0 6 0S.77 0 .502 6.163C0 8.083 0 12 0 12s0 3.917.502 5.837C1.002 19.797 1.6 20.89 3.028 21.026c2.482.238 6.234.238 8.973.238s6.491 0 8.973-.238c1.428-.136 2.026-1.23 2.506-2.82.478-1.92.478-5.837.478-5.837s0-3.917-.478-5.837zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/>
                    </svg>
                    <a href="https://youtube.com/shorts/utl7XBQZCWg?feature=share" target="_blank" rel="noreferrer" style={{ 
                      color: '#ef4444', 
                      textDecoration: 'none', 
                      fontWeight: '955',
                      fontSize: '1rem',
                      textTransform: 'uppercase',
                      borderBottom: '2px solid #ef4444' 
                    }}>
                      youtube
                    </a>
                  </div>
                </div>

                {/* Center: by swing sports */}
                <div style={{
                  fontFamily: "'Baloo 2', cursive, sans-serif",
                  fontWeight: '955',
                  fontSize: '1.25rem',
                  color: theme.textPrimary,
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                  textAlign: 'center',
                  flex: 1
                }}>
                  by swing sports
                </div>

                {/* Right: privacy, support, contact */}
                <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', flex: 1, justifyContent: 'flex-end' }}>
                  <a 
                    href="#privacy" 
                    onClick={(e) => { e.preventDefault(); setShowPrivacy(true); }} 
                    style={{ color: theme.textPrimary, textDecoration: 'none', fontWeight: '955', fontSize: '1rem', textTransform: 'uppercase', cursor: 'pointer', borderBottom: '2px solid #ff4d5a' }}
                  >
                    privacy
                  </a>
                  <a 
                    href="#feedback" 
                    onClick={(e) => { e.preventDefault(); onOpenFeedback('bug', 'landing_footer'); }} 
                    style={{ color: theme.textPrimary, textDecoration: 'none', fontWeight: '955', fontSize: '1rem', textTransform: 'uppercase', cursor: 'pointer', borderBottom: '2px solid #ff4d5a' }}
                  >
                    support
                  </a>
                  <a href="mailto:swingsportsofficial@gmail.com" style={{ color: theme.textPrimary, textDecoration: 'none', fontWeight: '955', fontSize: '1rem', textTransform: 'uppercase', borderBottom: '2px solid #ff4d5a' }}>
                    contact
                  </a>
                </div>
              </footer>



              {/* GLOBAL LEADERBOARD FULL-PAGE EVENT */}
              {showLeaderboard && (
                <MonthlyLeaderboard onClose={() => setShowLeaderboard(false)} isDarkMode={isDarkMode} />
              )}

              {/* FAQ MODAL */}
              {showFaq && (
                <div style={{
                  position: 'fixed',
                  top: 0,
                  left: 0,
                  width: '100vw',
                  height: '100vh',
                  backgroundColor: theme.modalOverlay,
                  backdropFilter: 'blur(8px)',
                  WebkitBackdropFilter: 'blur(8px)',
                  zIndex: 9999,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '24px',
                  boxSizing: 'border-box',
                  overflowY: 'auto'
                }}>
                  <div className="pairing-card-left" style={{
                    maxWidth: '700px',
                    width: '100%',
                    backgroundColor: theme.modalBg,
                    border: 'none',
                    borderRadius: '0px',
                    padding: '32px',
                    boxShadow: theme.cardShadow,
                    maxHeight: '90vh',
                    overflowY: 'auto',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '20px',
                    position: 'relative'
                  }}>
                    <button 
                      onClick={() => setShowFaq(false)}
                      style={{
                        alignSelf: 'flex-start',
                        backgroundColor: '#ff4d5a',
                        color: '#ffffff',
                        border: 'none',
                        borderRadius: '0px',
                        padding: '8px 20px',
                        fontFamily: "'Space Grotesk', sans-serif",
                        fontWeight: '955',
                        fontSize: '1rem',
                        textTransform: 'uppercase',
                        cursor: 'pointer',
                        boxShadow: 'none',
                        transition: 'transform 0.1s'
                      }}
                    >
                      ← BACK
                    </button>

                    <h1 style={{ fontFamily: "'Space Grotesk', sans-serif", fontWeight: '955', fontSize: '2.5rem', margin: '0 0 10px 0', textTransform: 'uppercase', color: theme.textPrimary }}>
                      Frequently Asked Questions
                    </h1>

                    <div style={{
                      fontSize: '1.05rem',
                      fontWeight: '900',
                      lineHeight: '1.6',
                      color: theme.textSecondary,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '20px'
                    }}>
                      <div>
                        <h3 style={{ color: '#ff4d5a', margin: '0 0 8px 0', fontSize: '1.3rem', fontWeight: '955', fontFamily: "'Space Grotesk', sans-serif" }}>
                          My phone controller isn't pairing or connecting. What should I do?
                        </h3>
                        <p style={{ margin: 0, color: theme.textMuted }}>
                          First, check that both your phone and computer are connected to the exact same Wi-Fi network. If they are on the same network and it still won't connect, try switching off cellular/mobile data on your phone. This forces your phone to route all traffic exclusively through Wi-Fi, bypassing mobile carrier firewalls that block the direct peer-to-peer connection.
                        </p>
                      </div>

                      <div>
                        <h3 style={{ color: '#ff4d5a', margin: '0 0 8px 0', fontSize: '1.3rem', fontWeight: '955', fontFamily: "'Space Grotesk', sans-serif" }}>
                          Do I need VR or a special controller?
                        </h3>
                        <p style={{ margin: 0, color: theme.textMuted }}>
                          No. Just the phone in your hand and the computer screen in front of you.
                        </p>
                      </div>

                      <div>
                        <h3 style={{ color: '#ff4d5a', margin: '0 0 8px 0', fontSize: '1.3rem', fontWeight: '955', fontFamily: "'Space Grotesk', sans-serif" }}>
                          Do I need to install an app or make an account?
                        </h3>
                        <p style={{ margin: 0, color: theme.textMuted }}>
                          No. You don't have to download anything or sign up. It runs completely inside your phone and laptop web browsers.
                        </p>
                      </div>

                      <div>
                        <h3 style={{ color: '#ff4d5a', margin: '0 0 8px 0', fontSize: '1.3rem', fontWeight: '955', fontFamily: "'Space Grotesk', sans-serif" }}>
                          How does it know I'm swinging?
                        </h3>
                        <p style={{ margin: 0, color: theme.textMuted }}>
                          Your phone has built-in motion sensors (gyroscope and accelerometer). When you scan the QR code, the laptop reads those orientation angles in real-time.
                        </p>
                      </div>

                      <div>
                        <h3 style={{ color: '#ff4d5a', margin: '0 0 8px 0', fontSize: '1.3rem', fontWeight: '955', fontFamily: "'Space Grotesk', sans-serif" }}>
                          Do I need to allow sensor access on my phone?
                        </h3>
                        <p style={{ margin: 0, color: theme.textMuted }}>
                          Yes. Your mobile browser will ask for permission to access your phone's motion and orientation sensors. This is completely safe and is strictly required to transmit your physical swings to the game screen in real-time.
                        </p>
                      </div>

                      <div>
                        <h3 style={{ color: '#ff4d5a', margin: '0 0 8px 0', fontSize: '1.3rem', fontWeight: '955', fontFamily: "'Space Grotesk', sans-serif" }}>
                          What data is being collected?
                        </h3>
                        <p style={{ margin: 0, color: theme.textMuted }}>
                          We do not collect any personal information or account data. The game only processes your real-time motion data to handle the gameplay, alongside anonymous web analytics via Microsoft Clarity and PostHog to help us track performance and find bugs. For a full breakdown, please refer to our Privacy Policy.
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {showPrivacy && (
                <div style={{
                  position: 'fixed',
                  top: 0,
                  left: 0,
                  width: '100vw',
                  height: '100vh',
                  backgroundColor: theme.modalOverlay,
                  backdropFilter: 'blur(8px)',
                  WebkitBackdropFilter: 'blur(8px)',
                  zIndex: 9999,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '24px',
                  boxSizing: 'border-box',
                  overflowY: 'auto'
                }}>
                  <div className="pairing-card-left" style={{
                    maxWidth: '700px',
                    width: '100%',
                    backgroundColor: theme.modalBg,
                    border: 'none',
                    borderRadius: '0px',
                    padding: '32px',
                    boxShadow: theme.cardShadow,
                    maxHeight: '90vh',
                    overflowY: 'auto',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '20px',
                    position: 'relative'
                  }}>
                    <button 
                      onClick={() => setShowPrivacy(false)}
                      style={{
                        alignSelf: 'flex-start',
                        backgroundColor: '#ff4d5a',
                        color: '#ffffff',
                        border: 'none',
                        borderRadius: '0px',
                        padding: '8px 20px',
                        fontFamily: "'Space Grotesk', sans-serif",
                        fontWeight: '950',
                        fontSize: '1rem',
                        textTransform: 'uppercase',
                        cursor: 'pointer',
                        boxShadow: 'none',
                        transition: 'transform 0.1s'
                      }}
                    >
                      ← BACK
                    </button>

                    <h1 style={{ fontFamily: "'Space Grotesk', sans-serif", fontWeight: '955', fontSize: '2.5rem', margin: '0 0 10px 0', textTransform: 'uppercase', color: theme.textPrimary }}>
                      PRIVACY POLICY
                    </h1>

                    <p style={{ fontSize: '1rem', color: theme.textMuted, fontWeight: '900', margin: 0 }}>
                      Last updated: 15-06-2026
                    </p>

                    <div style={{
                      backgroundColor: theme.modalSubBg,
                      border: 'none',
                      borderRadius: '0px',
                      padding: '16px',
                      fontSize: '1.05rem',
                      fontWeight: '900',
                      lineHeight: '1.5',
                      color: theme.textPrimary
                    }}>
                      <strong>PostHog Analytics Notice:</strong> This website uses PostHog to analyze user interactions, capture gameplay telemetry (like room creation and game outcomes), and help us improve the game. By using this site, you agree to the collection and processing of aggregate data as described here and in the PostHog Privacy Policy.
                    </div>

                    <div style={{
                      fontSize: '1.05rem',
                      fontWeight: '900',
                      lineHeight: '1.6',
                      color: theme.textSecondary,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '16px'
                    }}>
                      <p>Welcome to <strong>Swing Sports Cricket Simulator</strong>. Here is a quick and simple breakdown of how we treat your privacy.</p>

                      <div>
                        <h3 style={{ color: '#ff4d5a', margin: '0 0 8px 0', fontSize: '1.3rem', fontWeight: '950' }}>1) We Do Not Sell Your Info</h3>
                        <p style={{ margin: 0 }}>First things first: we absolutely do <strong>not</strong> sell your data to anyone. Any data processing is done purely by our infrastructure partners, Supabase and PostHog, solely to keep the game running smoothly.</p>
                      </div>

                      <div>
                        <h3 style={{ color: '#ff4d5a', margin: '0 0 8px 0', fontSize: '1.3rem', fontWeight: '950' }}>2) What We Keep Tabs On</h3>
                        <p style={{ margin: 0 }}>While you're playing cricket in your bedroom, the game processes:</p>
                        <ul style={{ margin: '8px 0 0 20px', padding: 0 }}>
                          <li><strong>Your Player Name:</strong> Completely optional! Enter whatever nickname or pseudonym you want for the leaderboard.</li>
                          <li><strong>Gameplay Statistics:</strong> Runs scored, wickets taken, balls faced, boundaries hit, and your selected game settings.</li>
                          <li><strong>Under-the-Hood Telemetry:</strong> Temporary signals to link your phone controller to your computer.</li>
                        </ul>
                      </div>

                      <div>
                        <h3 style={{ color: '#ff4d5a', margin: '0 0 8px 0', fontSize: '1.3rem', fontWeight: '950' }}>3) Where Does Everything Go?</h3>
                        <ul style={{ margin: '8px 0 0 20px', padding: 0 }}>
                          <li><strong>Real-time Motion Streams:</strong> Your phone's gyroscope angles and tap inputs are processed live in-memory and relayed directly between your phone and computer. This sensor stream is <strong>never</strong> saved to a database.</li>
                          <li><strong>The Leaderboard:</strong> When you submit a high score, your player name, runs, wickets, balls faced, and the timestamp are saved to our database.</li>
                          <li><strong>Game Analytics:</strong> Anonymous event logs are sent to PostHog to help us spot bugs and balance the physics.</li>
                        </ul>
                      </div>

                      <div>
                        <h3 style={{ color: '#ff4d5a', margin: '0 0 8px 0', fontSize: '1.3rem', fontWeight: '950' }}>4) Cookies & Web Tech Stuff</h3>
                        <p style={{ margin: 0 }}>We don't use tracking cookies of our own. Our analytics and database services might use standard local storage or cookies in your browser to remember pairing states and active sessions.</p>
                      </div>

                      <div>
                        <h3 style={{ color: '#ff4d5a', margin: '0 0 8px 0', fontSize: '1.3rem', fontWeight: '950' }}>5) How We Detect Devices</h3>
                        <p style={{ margin: 0 }}>We check your browser's user agent locally on your device to figure out if you're loading the site on a phone (so we can show the bat controller screen) or a laptop (so we can show the main stadium game). We don't store this check on our servers.</p>
                      </div>

                      <div>
                        <h3 style={{ color: '#ff4d5a', margin: '0 0 8px 0', fontSize: '1.3rem', fontWeight: '950' }}>6) Why We Need This Data</h3>
                        <ul style={{ margin: '8px 0 0 20px', padding: 0 }}>
                          <li>To host and display the public high-score leaderboard.</li>
                          <li>To calibrate and relay your physical phone swings to the virtual cricket bat in real-time.</li>
                          <li>To analyze general game performance, track down bugs, and improve the physics.</li>
                        </ul>
                      </div>

                      <div>
                        <h3 style={{ color: '#ff4d5a', margin: '0 0 8px 0', fontSize: '1.3rem', fontWeight: '950' }}>7) Your Control & Rights</h3>
                        <ul style={{ margin: '8px 0 0 20px', padding: 0 }}>
                          <li>You can use any fake name or pseudonym when entering the leaderboard.</li>
                          <li>If you ever want your leaderboard scores deleted, just let us know and we'll wipe them.</li>
                        </ul>
                      </div>

                      <div>
                        <h3 style={{ color: '#ff4d5a', margin: '0 0 8px 0', fontSize: '1.3rem', fontWeight: '950' }}>8) Data Lifespan</h3>
                        <p style={{ margin: 0 }}>Leaderboard scores remain active until we run routine database cleanups or when you request deletion.</p>
                      </div>

                      <div>
                        <h3 style={{ color: '#ff4d5a', margin: '0 0 8px 0', fontSize: '1.3rem', fontWeight: '955' }}>9) Hit Us Up</h3>
                        <p style={{ margin: 0 }}>Have any questions or need a score deleted? Drop us a line on our <a href="https://discord.com/invite/T7D5eVZjyM" target="_blank" rel="noreferrer" className="underline font-bold" style={{ color: '#ff4d5a' }}>Discord Server</a>.</p>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* Disconnection Warning Overlay */}
      {status === 'controller-disconnected' && mode !== 'duel' && (
        <div style={{
          position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: 'rgba(15, 23, 42, 0.55)',
          backdropFilter: 'blur(6px)',
          zIndex: 9999,
          display: 'flex', justifyContent: 'center', alignItems: 'center',
          padding: '24px', boxSizing: 'border-box'
        }}>
          <div style={{
            backgroundColor: 'var(--cream)',
            color: 'var(--ink)',
            maxWidth: '380px', width: '90%',
            padding: '32px 28px 28px 28px',
            display: 'flex', flexDirection: 'column', alignItems: 'center',
            gap: '16px', textAlign: 'center',
          }}>
            <h2 style={{ fontFamily: "'Bungee', sans-serif", fontSize: '1.8rem', color: 'var(--coral)', margin: 0, lineHeight: 1 }}>
              CONNECTION LOST
            </h2>
            <p style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: '0.85rem', fontWeight: '600', color: 'var(--ink)', margin: 0, lineHeight: 1.5, opacity: 0.8 }}>
              The phone controller was disconnected. Check the app is still open or scan the QR code to pair again.
            </p>

            {/* QR Code — white bg, black code */}
            <div style={{ backgroundColor: '#ffffff', padding: '12px', display: 'inline-flex' }}>
              <QRCodeCanvas value={phonePairingUrl} size={150} bgColor="#ffffff" fgColor="#000000" />
            </div>

            {roomCode && (
              <div style={{ fontFamily: "'Bungee', sans-serif", fontSize: '0.9rem', color: 'var(--ink)', letterSpacing: '0.04em' }}>
                ROOM CODE: <span style={{ color: 'var(--purple)', fontSize: '1.2rem' }}>{roomCode}</span>
              </div>
            )}

            <button
              onClick={() => {
                setControlMode('mouse');
                const localGame = mode === 'duel' ? gameLeftRef.current : gameRef.current;
                if (localGame) localGame.setControlMode('mouse');
                setStatus('playing');
                setStatusMsg('Desktop Mouse control active!');
              }}
              className="neo-btn neo-btn-green"
              style={{ width: '100%', padding: '14px 20px', fontFamily: "'Bungee', sans-serif", fontSize: '0.85rem', letterSpacing: '0.04em' }}
            >
              SWITCH TO MOUSE CONTROL INSTEAD
            </button>
          </div>
        </div>
      )}

      {/* 2. Main Arena View */}
      {(status === 'playing' || status === 'controller-disconnected') && (mode === 'duel' || (duelState === 'playing' || duelState === 'finished')) && (
        <div className="w-full h-full absolute inset-0 z-0 flex flex-col">
          
          {/* Top-middle Overs Display for Duel Mode */}
          {mode === 'duel' && (
            <div className="absolute top-0 left-1/2 -translate-x-1/2 z-40 px-6 py-2 border-b-4 border-x-4 border-black shadow-[4px_4px_0px_var(--ink)] flex flex-col items-center pointer-events-none" style={{ backgroundColor: 'var(--purple)', color: 'white', borderBottomLeftRadius: '16px', borderBottomRightRadius: '16px' }}>
              <span className="text-[10px] font-black tracking-widest text-slate-300 uppercase">BALL</span>
              <div className="text-2xl font-black leading-none" style={{ fontFamily: "'Baloo 2', sans-serif" }}>
                {currentBallIndex + 1} <span className="opacity-60 mx-1">/</span> {parseInt(oversLimit) * 6}
              </div>
            </div>
          )}

          {/* Dual Split Screen canvases for duel mode */}
          {mode === 'duel' ? (
            <div className="w-full h-full flex flex-row items-stretch overflow-hidden relative">
              {/* LEFT = Local player (always YOU) */}
              <div className="relative border-r-4 border-black h-full bg-slate-900" style={{ width: 'calc(50% + 60px)', flex: '0 0 calc(50% + 60px)' }}>
                <div ref={gameLeftContainerRef} className="w-full h-full absolute inset-0 z-0" />

                {duelLeftFlash && (
                  <div style={{
                    position: 'absolute',
                    top: '25%',
                    left: '50%',
                    transform: 'translate(-50%, -50%)',
                    zIndex: 50,
                    pointerEvents: 'none',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    animation: 'pulse 1.2s infinite'
                  }}>
                    <div style={{
                      fontFamily: "'Bungee', sans-serif",
                      fontSize: (duelLeftFlash === 'OUT' || duelLeftFlash === '-3') ? '6rem' : '7.5rem',
                      fontWeight: 900,
                      color: (duelLeftFlash === 'OUT' || duelLeftFlash === '-3') ? '#ff4d5a' : (duelLeftFlash === '6' || duelLeftFlash === '4' ? '#4ecb71' : '#ffffff'),
                      textShadow: '4px 4px 0px rgba(0,0,0,0.5)',
                      textAlign: 'center'
                    }}>
                      {duelLeftFlash}
                    </div>
                  </div>
                )}

                                                {/* DUEL LEFT SCOREBOARD (BLUE) */}
                {(() => {
                  const myScore = localSlot === 1 ? duelScores.host : duelScores.guest;
                  const myWickets = localSlot === 1 ? duelWickets.host : duelWickets.guest;
                  const myBalls = localSlot === 1 ? duelBallsProgress.host : duelBallsProgress.guest;
                  const myRR = myBalls > 0 ? ((myScore / myBalls) * 6).toFixed(2) : '0.00';
                  const myRunsLog = gameLeftRef.current ? gameLeftRef.current.runsLog : [];
                  const myFours = myRunsLog.filter(x => x === 4).length;
                  const mySixes = myRunsLog.filter(x => x === 6).length;

                  console.log("[DUEL HUD LOG] Left Scoreboard state:", { myScore, myWickets, myBalls, myRR, fours: myFours, sixes: mySixes });

                  return (
                    <div style={{
                      display: 'flex',
                      alignItems: 'center',
                      backgroundColor: 'rgba(37, 99, 235, 0.82)', // Saturated blue transparent
                      backdropFilter: 'blur(8px)',
                      WebkitBackdropFilter: 'blur(8px)',
                      color: '#ffffff',
                      fontFamily: "'Space Grotesk', sans-serif",
                      position: 'absolute',
                      bottom: 0,
                      left: 0,
                      right: 0,
                      height: '64px',
                      zIndex: 40,
                      borderTop: 'none',
                      overflow: 'hidden',
                      boxSizing: 'border-box'
                    }}>
                      {/* Leftmost Box */}
                      <div style={{
                        width: '110px',
                        height: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: 'rgba(30, 64, 175, 0.85)', // Darker Blue transparent
                      }}>
                        <span style={{ fontFamily: "'Bungee', sans-serif", fontSize: '1.8rem', fontWeight: 900 }}>
                          {myScore}/{myWickets}
                        </span>
                      </div>

                      {/* Player Name, Stats, and Ball History Grouped */}
                      <div style={{
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'center',
                        flex: 1,
                        marginLeft: '20px',
                        marginRight: '20px',
                        height: '100%',
                        gap: '2px'
                      }}>
                        {/* Top Line: Name and Score */}
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                          <span style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: '1.1rem', fontWeight: 900, textTransform: 'uppercase' }}>
                            {playerName} (YOU)
                          </span>
                          <span style={{ fontFamily: "'Bungee', sans-serif", fontSize: '1.3rem', fontWeight: 900 }}>
                            {myScore} <span style={{ fontSize: '0.9rem', fontFamily: "'Space Grotesk', sans-serif", fontWeight: 900, opacity: 0.85 }}>({myBalls})</span>
                          </span>
                        </div>

                        {/* Bottom Line: Ball History (6) and 4's & 6's */}
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                          <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                            {myRunsLog.length === 0 ? (
                              <span style={{ fontSize: '0.7rem', fontWeight: 900, color: '#93c5fd' }}>WAITING BALL</span>
                            ) : (
                              myRunsLog.slice(-6).map((run, idx) => (
                                <span key={idx} style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  width: '18px',
                                  height: '18px',
                                  borderRadius: '4px',
                                  backgroundColor: run === 6 ? '#7c3aed' : run === 4 ? '#0ea5e9' : run === 'W' ? '#f43f5e' : '#ffffff',
                                  color: run === 'W' || run === 6 ? '#ffffff' : '#000000',
                                  fontFamily: "'Baloo 2', sans-serif",
                                  fontSize: '10px',
                                  fontWeight: '800',
                                  lineHeight: 1
                                }}>
                                  {run}
                                </span>
                              ))
                            )}
                          </div>
                          <span style={{ fontSize: '0.9rem', fontWeight: 900, color: '#93c5fd', textTransform: 'uppercase' }}>
                            4's: {myFours} &nbsp;&nbsp;&nbsp; 6's: {mySixes}
                          </span>
                        </div>
                      </div>

                      {/* Run Rate (Matches 0/0 background style) */}
                      <div style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: 'rgba(30, 64, 175, 0.85)', // Darker Blue matching 0/0 transparent
                        width: '110px',
                        height: '100%',
                        marginRight: '120px' // Shift left by 120px to clear the full centered overs bar
                      }}>
                        <span style={{ fontFamily: "'Bungee', sans-serif", fontSize: '1.4rem', fontWeight: 900, lineHeight: 1 }}>
                          {myRR}
                        </span>
                        <span style={{ fontSize: '0.75rem', fontWeight: 900, color: '#fbbf24', textTransform: 'uppercase', marginTop: '2px' }}>
                          RUN RATE
                        </span>
                      </div>
                    </div>
                  );
                })()}
              </div>
 
              {/* RIGHT = Opponent replica (visual only) */}
              <div className="relative h-full bg-slate-900" style={{ width: 'calc(50% - 60px)', flex: '0 0 calc(50% - 60px)' }}>
                <div ref={gameRightContainerRef} className="w-full h-full absolute inset-0 z-0" />

                {duelRightFlash && (
                  <div style={{
                    position: 'absolute',
                    top: '25%',
                    left: '50%',
                    transform: 'translate(-50%, -50%)',
                    zIndex: 50,
                    pointerEvents: 'none',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    animation: 'pulse 1.2s infinite'
                  }}>
                    <div style={{
                      fontFamily: "'Bungee', sans-serif",
                      fontSize: (duelRightFlash === 'OUT' || duelRightFlash === '-3') ? '6rem' : '7.5rem',
                      fontWeight: 900,
                      color: (duelRightFlash === 'OUT' || duelRightFlash === '-3') ? '#ff4d5a' : (duelRightFlash === '6' || duelRightFlash === '4' ? '#4ecb71' : '#ffffff'),
                      textShadow: '4px 4px 0px rgba(0,0,0,0.5)',
                      textAlign: 'center'
                    }}>
                      {duelRightFlash}
                    </div>
                  </div>
                )}

                                                {/* DUEL RIGHT SCOREBOARD (RED) */}
                {(() => {
                  const oppScore = localSlot === 1 ? duelScores.guest : duelScores.host;
                  const oppWickets = localSlot === 1 ? duelWickets.guest : duelWickets.host;
                  const oppBalls = localSlot === 1 ? duelBallsProgress.guest : duelBallsProgress.host;
                  const oppRR = oppBalls > 0 ? ((oppScore / oppBalls) * 6).toFixed(2) : '0.00';
                  const oppRunsLog = gameRightRef.current ? gameRightRef.current.runsLog : [];
                  const oppFours = oppRunsLog.filter(x => x === 4).length;
                  const oppSixes = oppRunsLog.filter(x => x === 6).length;
                  const oppName = localSlot === 1 ? (roomState?.slot2?.playerName || 'CHALLENGER') : (roomState?.slot1?.playerName || 'HOST');
                  
                  const isOppReady = localSlot === 1 ? duelBowlReady.guest : duelBowlReady.host;
                  const oppStatus = isOppReady ? 'READY' : 'WAITING BALL';
                  
                  console.log("[DUEL HUD LOG] Right Scoreboard state:", { oppScore, oppWickets, oppBalls, oppRR, fours: oppFours, sixes: oppSixes, oppName, oppStatus });

                  return (
                    <div style={{
                      display: 'flex',
                      alignItems: 'center',
                      backgroundColor: 'rgba(220, 38, 38, 0.82)', // Saturated red transparent
                      backdropFilter: 'blur(8px)',
                      WebkitBackdropFilter: 'blur(8px)',
                      color: '#ffffff',
                      fontFamily: "'Space Grotesk', sans-serif",
                      position: 'absolute',
                      bottom: 0,
                      left: 0,
                      right: 0,
                      height: '64px',
                      zIndex: 40,
                      borderTop: 'none',
                      overflow: 'hidden',
                      boxSizing: 'border-box'
                    }}>
                      {/* Run Rate (No margin needed since container starts past the overs bar) */}
                      <div style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: 'rgba(153, 27, 27, 0.85)', // Darker Red matching 0/0 transparent
                        width: '110px',
                        height: '100%',
                        marginLeft: '0px'
                      }}>
                        <span style={{ fontFamily: "'Bungee', sans-serif", fontSize: '1.4rem', fontWeight: 900, lineHeight: 1 }}>
                          {oppRR}
                        </span>
                        <span style={{ fontSize: '0.75rem', fontWeight: 900, color: '#fbbf24', textTransform: 'uppercase', marginTop: '2px' }}>
                          RUN RATE
                        </span>
                      </div>

                      {/* Player Name, Stats, and Ball History Grouped */}
                      <div style={{
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'center',
                        flex: 1,
                        marginLeft: '20px',
                        marginRight: '20px',
                        height: '100%',
                        gap: '2px'
                      }}>
                        {/* Top Line: Name and Score */}
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                          <span style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: '1.1rem', fontWeight: 900, textTransform: 'uppercase' }}>
                            {oppName}
                          </span>
                          <span style={{ fontFamily: "'Bungee', sans-serif", fontSize: '1.3rem', fontWeight: 900 }}>
                            {oppScore} <span style={{ fontSize: '0.9rem', fontFamily: "'Space Grotesk', sans-serif", fontWeight: 900, opacity: 0.85 }}>({oppBalls})</span>
                          </span>
                        </div>

                        {/* Bottom Line: Ball History (6) and 4's & 6's */}
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                          <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                            {oppRunsLog.length === 0 ? (
                              <span style={{ fontSize: '0.7rem', fontWeight: 900, color: '#fca5a5' }}>{oppStatus}</span>
                            ) : (
                              oppRunsLog.slice(-6).map((run, idx) => (
                                <span key={idx} style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  width: '18px',
                                  height: '18px',
                                  borderRadius: '4px',
                                  backgroundColor: run === 6 ? '#7c3aed' : run === 4 ? '#0ea5e9' : run === 'W' ? '#f43f5e' : '#ffffff',
                                  color: run === 'W' || run === 6 ? '#ffffff' : '#000000',
                                  fontFamily: "'Baloo 2', sans-serif",
                                  fontSize: '10px',
                                  fontWeight: '800',
                                  lineHeight: 1
                                }}>
                                  {run}
                                </span>
                              ))
                            )}
                          </div>
                          <span style={{ fontSize: '0.9rem', fontWeight: 900, color: '#fca5a5', textTransform: 'uppercase' }}>
                            4's: {oppFours} &nbsp;&nbsp;&nbsp; 6's: {oppSixes}
                          </span>
                        </div>
                      </div>

                      {/* Rightmost Box */}
                      <div style={{
                        width: '110px',
                        height: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: 'rgba(153, 27, 27, 0.85)', // Darker Red transparent
                      }}>
                        <span style={{ fontFamily: "'Bungee', sans-serif", fontSize: '1.8rem', fontWeight: 900 }}>
                          {oppScore}/{oppWickets}
                        </span>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Tension overlay message */}
              {getTensionMessage() && (
                <div className="absolute top-2/3 left-1/2 -translate-x-1/2 -translate-y-1/2 z-30 bg-rose-600/90 text-white border-4 border-black font-black uppercase text-xl px-6 py-3 shadow-[6px_6px_0px_var(--ink)] animate-pulse">
                  {getTensionMessage()}
                </div>
              )}

              {/* Sync Countdown indicator */}
              {countdown > 0 && (
                <div className="absolute inset-0 z-40 bg-black/40 backdrop-blur-xs flex items-center justify-center text-white flex-col gap-4 font-black">
                  <span className="text-lg tracking-widest text-slate-300 uppercase">NEXT BALL IN</span>
                  <span className="text-8xl animate-ping" style={{ fontFamily: "'Baloo 2', sans-serif" }}>{countdown}</span>
                </div>
              )}
              {/* Waiting for bowl overlay — appears between balls */}
              {waitingForBowl && countdown === 0 && (
                <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/50 backdrop-blur-sm">
                  <div className="flex flex-col items-center gap-4 p-8 border-4 border-black bg-white text-black shadow-[8px_8px_0px_black] max-w-xs w-full" style={{ fontFamily: "'Space Grotesk', sans-serif" }}>
                    <div className="text-xl font-black uppercase tracking-tight">READY TO BOWL?</div>
                    <p className="text-xs font-bold text-center text-slate-600">Both players must press the <strong>BOWL</strong> button on their phone controller</p>
                    <div className="w-full flex flex-col gap-2 text-xs font-black uppercase">
                      <div className="flex justify-between items-center border-2 border-black px-4 py-2">
                        <span>HOST</span>
                        <span className={duelBowlReady.host ? 'text-emerald-600' : 'text-slate-400'}>
                          {duelBowlReady.host ? 'READY' : 'WAITING'}
                        </span>
                      </div>
                      <div className="flex justify-between items-center border-2 border-black px-4 py-2">
                        <span>GUEST</span>
                        <span className={duelBowlReady.guest ? 'text-emerald-600' : 'text-slate-400'}>
                          {duelBowlReady.guest ? 'READY' : 'WAITING'}
                        </span>
                      </div>
                    </div>
                    <div className="text-[10px] text-slate-500 font-bold text-center">Ball will pitch automatically when both players are ready</div>
                  </div>
                </div>
              )}

              {/* VIGNETTE SEPARATOR OVER THE MIDDLE DIVIDING BORDER */}
              <div style={{
                position: 'absolute',
                top: 0,
                bottom: '64px', // Exclude the bottom scoreboards
                left: 'calc(50% + 60px)', // Centered exactly on the dividing line
                transform: 'translateX(-50%)',
                width: '100px', // Even wider for a super smooth blend
                zIndex: 35, // Above 3D canvas but below jumbotrons/scoreboards
                pointerEvents: 'none', // Allow clicking/dragging through
                background: 'linear-gradient(to right, rgba(0, 0, 0, 0) 0%, rgba(0, 0, 0, 0.12) 50%, rgba(0, 0, 0, 0) 100%)' // Ultra-soft opacity
              }} />

              {/* SHARED OVERS BAR ON THE DIVIDER */}
              <div style={{
                position: 'absolute',
                bottom: 0,
                left: '50%', // Centered exactly in the middle of the screen
                transform: 'translateX(-50%)',
                zIndex: 100,
                backgroundColor: '#ffffff',
                color: '#000000',
                border: 'none',
                borderRadius: '0px', // Flat vertical bar (no rounding)
                fontFamily: "'Bungee', sans-serif",
                fontSize: '1rem',
                fontWeight: 900,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '120px',
                height: '64px', // Full height matching scoreboards
                boxSizing: 'border-box'
              }}>
                OVERS: {Math.floor(currentBallIndex / 6)}.{currentBallIndex % 6}
              </div>
            </div>
          ) : (
             <>
               <div ref={gameContainerRef} className="w-full h-full absolute inset-0 z-0" />
             </>
          )}

          {mode === 'calibration' && (
            <div style={{
              position: 'absolute',
              top: 0,
              left: 0,
              width: '100%',
              height: '100%',
              zIndex: 20,
              pointerEvents: 'auto',
              boxSizing: 'border-box',
              fontFamily: "'Space Grotesk', sans-serif",
              backgroundColor: '#f1f5f9',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'center',
              alignItems: 'center',
              padding: '2vh 2vw',
              gap: 'clamp(16px, 4vh, 40px)',
              overflow: 'hidden'
            }}>
              {/* Header Box */}
              <div style={{
                position: 'relative',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '100%',
                maxWidth: '1080px'
              }}>
                {/* Video Tutorial Button */}
                <a
                  href="https://youtube.com/shorts/utl7XBQZCWg?feature=share"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    position: 'absolute',
                    left: 0,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '6px 16px',
                    backgroundColor: '#ef4444',
                    color: '#ffffff',
                    border: '3px solid #1e1b4b',
                    boxShadow: '0 4px 0 #1e1b4b',
                    borderRadius: '12px',
                    fontWeight: 900,
                    fontSize: 'clamp(0.75rem, 1.8vh, 0.9rem)',
                    textDecoration: 'none',
                    fontFamily: "'Space Grotesk', sans-serif",
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em',
                    cursor: 'pointer',
                    zIndex: 100,
                    transition: 'all 0.15s ease'
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.transform = 'translateY(-2px)';
                    e.currentTarget.style.boxShadow = '0 6px 0 #1e1b4b';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.transform = 'none';
                    e.currentTarget.style.boxShadow = '0 4px 0 #1e1b4b';
                  }}
                  onMouseDown={(e) => {
                    e.currentTarget.style.transform = 'translateY(2px)';
                    e.currentTarget.style.boxShadow = '0 2px 0 #1e1b4b';
                  }}
                  onMouseUp={(e) => {
                    e.currentTarget.style.transform = 'translateY(-2px)';
                    e.currentTarget.style.boxShadow = '0 6px 0 #1e1b4b';
                  }}
                >
                  <span style={{ fontSize: '1.1em' }}>▶</span> Video Tutorial
                </a>

                <div style={{ border: '3.5px solid #1e1b4b', boxShadow: '0 4px 0 #1e1b4b', backgroundColor: '#1e1b4b', borderRadius: '10px', margin: '0 auto', padding: '6px 24px', display: 'inline-block' }}>
                  <h1 style={{ color: '#ffffff', fontSize: 'clamp(1.1rem, 3.2vh, 1.4rem)', fontWeight: 900, margin: 0, fontFamily: "'Space Grotesk', sans-serif", letterSpacing: '0.05em', textAlign: 'center' }}>CALIBRATION GUIDE</h1>
                </div>
              </div>

              {/* Steps Container */}
              <div style={{
                display: 'flex',
                flexDirection: 'row',
                justifyContent: 'center',
                alignItems: 'stretch',
                gap: 'clamp(16px, 3vw, 36px)',
                width: '100%',
                maxWidth: '1080px',
                padding: '0'
              }}>
                {/* Step 1 Card */}
                <div style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  width: 'clamp(220px, 25vw, 300px)',
                  textAlign: 'center'
                }}>
                  <div style={{
                    backgroundColor: '#ffffff',
                    border: '4px solid #1e1b4b',
                    boxShadow: '0 8px 0px #1e1b4b',
                    borderRadius: '24px',
                    padding: '16px 20px',
                    width: '100%',
                    height: 'clamp(250px, 42vh, 350px)',
                    boxSizing: 'border-box',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    position: 'relative'
                  }}>
                    <span style={{ fontSize: 'clamp(0.7rem, 1.8vh, 0.78rem)', fontWeight: '900', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.1em', marginTop: '2px' }}>
                      Pair Controller
                    </span>

                    {!controllerConnected ? (
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px' }}>
                        <div style={{
                          border: '3px solid #1e1b4b',
                          borderRadius: '12px',
                          backgroundColor: '#ffffff',
                          padding: '6px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          boxShadow: '0 3px 0px #cbd5e1'
                        }}>
                          <QRCodeCanvas value={phonePairingUrl} size={80} bgColor="#ffffff" fgColor="#000000" />
                        </div>
                        <p style={{ fontSize: 'clamp(0.7rem, 1.6vh, 0.8rem)', fontWeight: '700', color: '#475569', margin: 0, lineHeight: '1.2' }}>
                          Scan to connect phone
                        </p>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', padding: '8px 0' }}>
                        <div style={{
                          width: '44px',
                          height: '44px',
                          backgroundColor: '#22c55e',
                          borderRadius: '50%',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          border: '3px solid #1e1b4b',
                          boxShadow: '0 3px 0px #166534',
                          color: '#ffffff',
                          fontWeight: 'bold',
                          fontSize: '1.4rem'
                        }}>✓</div>
                        <span style={{ fontSize: '0.85rem', fontWeight: '900', color: '#22c55e', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                          Phone Paired
                        </span>
                      </div>
                    )}

                    {roomCode && (
                      <div style={{ borderTop: '2px dotted #cbd5e1', paddingTop: '8px', width: '100%', boxSizing: 'border-box', marginBottom: '2px' }}>
                        <span style={{ fontSize: 'clamp(0.6rem, 1.4vh, 0.65rem)', fontWeight: '800', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                          Room Code
                        </span>
                        <div style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: 'clamp(1.1rem, 2.8vh, 1.4rem)', fontWeight: '900', color: '#ef4444', marginTop: '1px', letterSpacing: '1.5px' }}>
                          {roomCode}
                        </div>
                      </div>
                    )}
                  </div>

                  <h2 style={{ fontSize: 'clamp(1.3rem, 4vh, 1.8rem)', fontWeight: 900, color: '#1e1b4b', margin: '12px 0 4px 0', fontFamily: "'Space Grotesk', sans-serif" }}>Step 1</h2>
                  <p style={{ fontSize: 'clamp(0.85rem, 2.2vh, 0.98rem)', color: '#475569', fontWeight: '700', margin: 0, lineHeight: '1.4', maxWidth: '280px' }}>
                    Scan the QR code (or type the room code) to link your phone.
                  </p>
                </div>

                {/* Step 2 Card */}
                <div style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  width: 'clamp(220px, 25vw, 300px)',
                  textAlign: 'center'
                }}>
                  <div style={{
                    backgroundColor: '#ffffff',
                    border: '4px solid #1e1b4b',
                    boxShadow: '0 8px 0px #1e1b4b',
                    borderRadius: '24px',
                    padding: '8px',
                    width: '100%',
                    height: 'clamp(250px, 42vh, 350px)',
                    boxSizing: 'border-box',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    overflow: 'hidden'
                  }}>
                    <img src="/calibration_step2.png" alt="Step 2 Position" style={{ height: '95%', width: 'auto', display: 'block', objectFit: 'contain' }} />
                  </div>

                  <h2 style={{ fontSize: 'clamp(1.3rem, 4vh, 1.8rem)', fontWeight: 900, color: '#1e1b4b', margin: '12px 0 4px 0', fontFamily: "'Space Grotesk', sans-serif" }}>Step 2</h2>
                  <p style={{ fontSize: 'clamp(0.85rem, 2.2vh, 0.98rem)', color: '#475569', fontWeight: '700', margin: 0, lineHeight: '1.4', maxWidth: '280px' }}>
                    Hold your phone like the picture and tap calibrate. <span style={{ color: '#94a3b8', fontSize: 'clamp(0.78rem, 1.9vh, 0.88rem)', fontWeight: '600', display: 'block', marginTop: '4px' }}>(You have to calibrate in this position only)</span><span style={{ color: '#ef4444', fontSize: 'clamp(0.95rem, 2.4vh, 1.15rem)', fontWeight: '800', display: 'block', marginTop: '6px' }}>(Do this again in-game if the tracking ever feels weird).</span>
                  </p>
                </div>

                {/* Step 3 Card */}
                <div style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  width: 'clamp(220px, 25vw, 300px)',
                  textAlign: 'center'
                }}>
                  <div style={{
                    backgroundColor: '#ffffff',
                    border: '4px solid #1e1b4b',
                    boxShadow: '0 8px 0px #1e1b4b',
                    borderRadius: '24px',
                    padding: '8px',
                    width: '100%',
                    height: 'clamp(250px, 42vh, 350px)',
                    boxSizing: 'border-box',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    overflow: 'hidden'
                  }}>
                    <img src="/calibration_step3.png" alt="Step 3 Grip" style={{ height: '95%', width: 'auto', display: 'block', objectFit: 'contain', filter: 'brightness(1.25)' }} />
                  </div>

                  <h2 style={{ fontSize: 'clamp(1.3rem, 4vh, 1.8rem)', fontWeight: 900, color: '#1e1b4b', margin: '12px 0 4px 0', fontFamily: "'Space Grotesk', sans-serif" }}>Step 3</h2>
                  <p style={{ fontSize: 'clamp(0.85rem, 2.2vh, 0.98rem)', color: '#475569', fontWeight: '700', margin: 0, lineHeight: '1.4', maxWidth: '280px' }}>
                    Grip it like a cricket bat and swing away.
                    <span style={{ display: 'block', fontSize: 'clamp(0.68rem, 1.7vh, 0.76rem)', color: '#64748b', fontWeight: '600', marginTop: '4px', lineHeight: '1.3' }}>
                      <strong style={{ color: '#e11d48' }}>WARNING:</strong> nicking a ball straight to slips might cause unwanted frustration. please do not launch your phone through the screen. i cannot afford to buy you a new monitor ;)
                    </span>
                  </p>
                </div>
              </div>

              {/* Bottom Actions */}
              <div style={{
                display: 'flex',
                justifyContent: 'center',
                width: '100%',
                zIndex: 100
              }}>
                <button
                  onClick={onBackToMenu}
                  className="hover-btn-pulse"
                  style={{
                    padding: 'clamp(8px, 2vh, 14px) clamp(24px, 5vw, 44px)',
                    fontWeight: 900,
                    textTransform: 'uppercase',
                    border: '4px solid #1e1b4b',
                    boxShadow: '0 6px 0px #1e1b4b',
                    backgroundColor: '#fbbf24',
                    color: '#1a2235',
                    fontSize: 'clamp(0.85rem, 2.2vh, 1.05rem)',
                    fontFamily: "'Space Grotesk', sans-serif",
                    borderRadius: '16px',
                    letterSpacing: '0.05em',
                    cursor: 'pointer',
                    outline: 'none',
                    transition: 'all 0.15s ease'
                  }}
                >
                  BACK TO MENU
                </button>
              </div>

              {/* Calibration Success Banner overlay */}
              {calibratedSuccess && (
                <div style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  height: '100%',
                  backgroundColor: 'rgba(0, 0, 0, 0.6)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  pointerEvents: 'auto',
                  zIndex: 200
                }}>
                  <div style={{
                    backgroundColor: '#ffffff',
                    border: '4px solid #1e1b4b',
                    padding: '24px',
                    textAlign: 'center',
                    boxShadow: '0 8px 0px #1e1b4b',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '12px',
                    borderRadius: '20px',
                    color: '#1e293b',
                    width: '300px'
                  }}>
                    <div style={{
                      width: '48px',
                      height: '48px',
                      backgroundColor: '#22c55e',
                      color: '#ffffff',
                      borderRadius: '50%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontWeight: 'bold',
                      fontSize: '1.25rem',
                      border: '3px solid #1e1b4b',
                      boxShadow: '0 4px 0px #166534'
                    }}>✓</div>
                    <h2 style={{ fontSize: '1.5rem', fontWeight: 900, textTransform: 'uppercase', margin: 0, fontFamily: "'Space Grotesk', sans-serif", color: '#1e1b4b' }}>Calibrated!</h2>
                    <p style={{ fontSize: '0.8rem', fontWeight: 'bold', opacity: 0.8, margin: 0, color: '#475569' }}>Phone aligned and synced with the digital bat stance.</p>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Right panel for practice Nets */}
          {mode === 'practice' && (
            <div className="absolute right-6 z-10 pointer-events-auto flex flex-col gap-4" style={{ width: '280px', top: '24px', bottom: '24px', height: 'calc(100% - 48px)' }}>
              
              {/* Options Card */}
              <div 
                className="flex-1 flex flex-col gap-4 overflow-y-auto no-scrollbar" 
                style={{ 
                  padding: '24px 20px', 
                  minHeight: 0,
                  backgroundColor: isDarkMode ? 'rgba(15, 23, 42, 0.8)' : 'var(--cream)',
                  color: isDarkMode ? '#ffffff' : 'var(--ink)',
                  fontFamily: "'Space Grotesk', sans-serif",
                  borderRadius: '8px',
                  border: 'none',
                  boxShadow: 'none'
                }}
              >
                <div 
                  className="settings-modal-header" 
                  style={{ 
                    display: 'flex', 
                    justifyContent: 'space-between', 
                    alignItems: 'center',
                    backgroundColor: 'transparent',
                    borderBottom: 'none',
                    color: isDarkMode ? '#ffffff' : 'var(--ink)',
                    fontFamily: "'Bungee', cursive",
                    fontWeight: 900,
                    textTransform: 'uppercase',
                    padding: 0,
                    marginBottom: 'calc(var(--settings-gap) * 0.4)'
                  }}
                >
                  <span style={{ fontSize: 'var(--settings-title-size)', letterSpacing: '0.05em' }}>Nets Options</span>
                  <button
                    onClick={() => setShowSettings(false)}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: isDarkMode ? '#ffffff' : 'var(--ink)',
                      fontSize: '1.4rem',
                      fontWeight: '900',
                      cursor: 'pointer',
                      lineHeight: 1,
                      padding: '2px 8px'
                    }}
                  >
                    ✕
                  </button>
                </div>

                <button 
                  onClick={() => { if (onBackToMenu) onBackToMenu(); else window.location.reload(); }} 
                  className="settings-btn-action settings-btn-danger w-full text-center"
                  style={{ 
                    padding: '12px 16px',
                    fontSize: 'var(--settings-exit-size)',
                    fontFamily: "'Bungee', cursive",
                    backgroundColor: 'var(--coral)',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '8px',
                    boxShadow: 'none',
                    cursor: 'pointer',
                    textTransform: 'uppercase',
                    width: '100%',
                    display: 'block',
                    marginBottom: '10px',
                    transition: 'transform 0.1s'
                  }}
                >
                  Exit
                </button>

                <div className="settings-row-card" style={{
                  backgroundColor: 'transparent',
                  border: 'none',
                  borderRadius: '8px',
                  padding: 0,
                  marginBottom: 0
                }}>
                  <label className="flex items-center justify-between cursor-pointer select-none" style={{ margin: 0, width: '100%' }}>
                    <span className="font-black text-xs uppercase tracking-wide block" style={{ color: isDarkMode ? '#ffffff' : 'var(--ink)', fontFamily: "'Bungee', cursive", fontSize: 'var(--settings-label-size)' }}>Random Delivery</span>
                    <input 
                      type="checkbox" 
                      checked={isRandomized} 
                      onChange={(e) => setIsRandomized(e.target.checked)} 
                      className="accent-[var(--purple)] cursor-pointer" 
                      style={{ width: 'var(--settings-checkbox-size)', height: 'var(--settings-checkbox-size)', cursor: 'pointer' }}
                    />
                  </label>
                </div>

                <div className="settings-row-card" style={{
                  backgroundColor: 'transparent',
                  border: 'none',
                  borderRadius: '8px',
                  padding: 0,
                  marginBottom: 0,
                  opacity: isRandomized ? 0.5 : 1,
                  transition: 'opacity 0.2s'
                }}>
                  <div className="flex justify-between items-center" style={{ marginBottom: '4px' }}>
                    <span className="font-black text-xs uppercase tracking-wide block" style={{ color: isDarkMode ? '#ffffff' : 'var(--ink)', fontFamily: "'Bungee', cursive", fontSize: 'var(--settings-label-size)' }}>Speed</span>
                    <span className="font-black text-xs font-mono" style={{ color: 'var(--purple)', fontFamily: "'Bungee', cursive", fontSize: 'var(--settings-value-size)' }}>{sliderSpeed} KM/H</span>
                  </div>
                  <input 
                    type="range" 
                    min="70" 
                    max="155" 
                    step="1" 
                    value={sliderSpeed} 
                    disabled={isRandomized} 
                    onChange={(e) => setSliderSpeed(parseInt(e.target.value))} 
                    className="gamey-slider mt-2" 
                  />
                </div>
                
                <div className="settings-row-card" style={{
                  backgroundColor: 'transparent',
                  border: 'none',
                  borderRadius: '8px',
                  padding: 0,
                  marginBottom: 0,
                  opacity: isRandomized ? 0.5 : 1,
                  transition: 'opacity 0.2s'
                }}>
                  <span className="font-black text-xs uppercase tracking-wide block text-left" style={{ color: isDarkMode ? '#ffffff' : 'var(--ink)', marginBottom: 'var(--settings-row-gap)', fontFamily: "'Bungee', cursive", fontSize: 'var(--settings-label-size)' }}>Length</span>
                  <select 
                    value={deliveryLength} 
                    disabled={isRandomized} 
                    onChange={(e) => setDeliveryLength(e.target.value)} 
                    style={{ 
                      width: '100%', 
                      fontSize: 'var(--settings-btn-size)', 
                      fontFamily: "'Space Grotesk', sans-serif", 
                      fontWeight: 900, 
                      padding: '10px 16px', 
                      backgroundColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.08)', 
                      color: isDarkMode ? 'rgba(255, 255, 255, 0.9)' : 'var(--ink)', 
                      border: 'none', 
                      borderRadius: '8px', 
                      outline: 'none', 
                      cursor: isRandomized ? 'not-allowed' : 'pointer',
                      textTransform: 'uppercase'
                    }}
                  >
                    <option value="yorker" style={{ backgroundColor: isDarkMode ? '#1e293b' : '#ffffff', color: isDarkMode ? '#ffffff' : 'var(--ink)' }}>Yorker</option>
                    <option value="full" style={{ backgroundColor: isDarkMode ? '#1e293b' : '#ffffff', color: isDarkMode ? '#ffffff' : 'var(--ink)' }}>Full Length</option>
                    <option value="good" style={{ backgroundColor: isDarkMode ? '#1e293b' : '#ffffff', color: isDarkMode ? '#ffffff' : 'var(--ink)' }}>Good Length</option>
                    <option value="short" style={{ backgroundColor: isDarkMode ? '#1e293b' : '#ffffff', color: isDarkMode ? '#ffffff' : 'var(--ink)' }}>Short Ball</option>
                    <option value="bouncer" style={{ backgroundColor: isDarkMode ? '#1e293b' : '#ffffff', color: isDarkMode ? '#ffffff' : 'var(--ink)' }}>Bouncer</option>
                  </select>
                </div>

                <div className="settings-row-card" style={{
                  backgroundColor: 'transparent',
                  border: 'none',
                  borderRadius: '8px',
                  padding: 0,
                  marginBottom: 0,
                  opacity: isRandomized ? 0.5 : 1,
                  transition: 'opacity 0.2s'
                }}>
                  <span className="font-black text-xs uppercase tracking-wide block text-left" style={{ color: isDarkMode ? '#ffffff' : 'var(--ink)', marginBottom: 'var(--settings-row-gap)', fontFamily: "'Bungee', cursive", fontSize: 'var(--settings-label-size)' }}>Line</span>
                  <select 
                    value={deliveryLine} 
                    disabled={isRandomized} 
                    onChange={(e) => setDeliveryLine(e.target.value)} 
                    style={{ 
                      width: '100%', 
                      fontSize: 'var(--settings-btn-size)', 
                      fontFamily: "'Space Grotesk', sans-serif", 
                      fontWeight: 900, 
                      padding: '10px 16px', 
                      backgroundColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.08)', 
                      color: isDarkMode ? 'rgba(255, 255, 255, 0.9)' : 'var(--ink)', 
                      border: 'none', 
                      borderRadius: '8px', 
                      outline: 'none', 
                      cursor: isRandomized ? 'not-allowed' : 'pointer',
                      textTransform: 'uppercase'
                    }}
                  >
                    <option value="outside-off" style={{ backgroundColor: isDarkMode ? '#1e293b' : '#ffffff', color: isDarkMode ? '#ffffff' : 'var(--ink)' }}>Outside Off</option>
                    <option value="off" style={{ backgroundColor: isDarkMode ? '#1e293b' : '#ffffff', color: isDarkMode ? '#ffffff' : 'var(--ink)' }}>Off Stump</option>
                    <option value="middle" style={{ backgroundColor: isDarkMode ? '#1e293b' : '#ffffff', color: isDarkMode ? '#ffffff' : 'var(--ink)' }}>Middle Stump</option>
                    <option value="leg" style={{ backgroundColor: isDarkMode ? '#1e293b' : '#ffffff', color: isDarkMode ? '#ffffff' : 'var(--ink)' }}>Leg Stump</option>
                    <option value="outside-leg" style={{ backgroundColor: isDarkMode ? '#1e293b' : '#ffffff', color: isDarkMode ? '#ffffff' : 'var(--ink)' }}>Outside Leg</option>
                  </select>
                </div>

                <div className="settings-row-card" style={{
                  backgroundColor: 'transparent',
                  border: 'none',
                  borderRadius: '8px',
                  padding: 0,
                  marginBottom: 0,
                  opacity: isRandomized ? 0.5 : 1,
                  transition: 'opacity 0.2s'
                }}>
                  <span className="font-black text-xs uppercase tracking-wide block text-left" style={{ color: isDarkMode ? '#ffffff' : 'var(--ink)', marginBottom: 'var(--settings-row-gap)', fontFamily: "'Bungee', cursive", fontSize: 'var(--settings-label-size)' }}>Spin/Cut</span>
                  <select 
                    value={deliveryMovement} 
                    disabled={isRandomized} 
                    onChange={(e) => setDeliveryMovement(e.target.value)} 
                    style={{ 
                      width: '100%', 
                      fontSize: 'var(--settings-btn-size)', 
                      fontFamily: "'Space Grotesk', sans-serif", 
                      fontWeight: 900, 
                      padding: '10px 16px', 
                      backgroundColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.08)', 
                      color: isDarkMode ? 'rgba(255, 255, 255, 0.9)' : 'var(--ink)', 
                      border: 'none', 
                      borderRadius: '8px', 
                      outline: 'none', 
                      cursor: isRandomized ? 'not-allowed' : 'pointer',
                      textTransform: 'uppercase'
                    }}
                  >
                    <option value="none" style={{ backgroundColor: isDarkMode ? '#1e293b' : '#ffffff', color: isDarkMode ? '#ffffff' : 'var(--ink)' }}>Straight</option>
                    <option value="inswing" style={{ backgroundColor: isDarkMode ? '#1e293b' : '#ffffff', color: isDarkMode ? '#ffffff' : 'var(--ink)' }}>Inswing</option>
                    <option value="outswing" style={{ backgroundColor: isDarkMode ? '#1e293b' : '#ffffff', color: isDarkMode ? '#ffffff' : 'var(--ink)' }}>Outswing</option>
                    <option value="seam-off" style={{ backgroundColor: isDarkMode ? '#1e293b' : '#ffffff', color: isDarkMode ? '#ffffff' : 'var(--ink)' }}>Off-Cutter</option>
                    <option value="seam-leg" style={{ backgroundColor: isDarkMode ? '#1e293b' : '#ffffff', color: isDarkMode ? '#ffffff' : 'var(--ink)' }}>Leg-Cutter</option>
                    <option value="off-spin" style={{ backgroundColor: isDarkMode ? '#1e293b' : '#ffffff', color: isDarkMode ? '#ffffff' : 'var(--ink)' }}>Off-Spin</option>
                    <option value="leg-spin" style={{ backgroundColor: isDarkMode ? '#1e293b' : '#ffffff', color: isDarkMode ? '#ffffff' : 'var(--ink)' }}>Leg-Spin</option>
                  </select>
                </div>
              </div>

              {/* Pitch Ball Button at bottom of Sidebar */}
              <button
                onClick={triggerBowlSingle}
                className="transition hover:opacity-90 active:translate-y-[1px] flex items-center justify-center gap-1"
                style={{ 
                  backgroundColor: autoBowlEnabled ? '#ef4444' : 'var(--green)', 
                  color: '#ffffff', 
                  padding: '14px 16px', 
                  fontSize: '1.1rem', 
                  fontFamily: "'Space Grotesk', sans-serif", 
                  fontWeight: 900,
                  letterSpacing: '0.04em', 
                  width: '100%', 
                  border: 'none', 
                  borderRadius: '8px', 
                  boxShadow: 'none', 
                  cursor: 'pointer', 
                  flexShrink: 0,
                  textTransform: 'uppercase'
                }}
              >
                <div className="flex flex-col items-center leading-tight">
                  <div>BOWL (SPACE)</div>
                  <div className="text-[0.75rem] font-bold opacity-90 tracking-widest mt-1">AUTOBOWL (A)</div>
                </div>
              </button>
            </div>
          )}

          {/* TV Broadcaster HUD Scoreboard */}
          {mode !== 'practice' && mode !== 'calibration' && mode !== 'duel' && (!isGameOver || mode === 'tutorial') && !(mode === 'duel' && duelState === 'finished') && (mode !== 'tutorial' || tutorialScene === 3 || tutorialScene === 5) && (
            <div className="absolute inset-x-0 bottom-0 z-20 pointer-events-auto w-full">
              {mode === 'chase' && (
                <div style={{
                  position: 'absolute',
                  bottom: '76px',
                  left: '16px',
                  fontFamily: "'Bungee', sans-serif",
                  color: '#ffffff',
                  fontSize: '2.2rem',
                  fontWeight: 900,
                  whiteSpace: 'nowrap',
                  pointerEvents: 'none',
                  textShadow: '0 3px 8px rgba(0, 0, 0, 0.95), 0 0 12px rgba(0, 0, 0, 0.8)'
                }}>
                  {Math.max(0, targetScore - score)} RUNS REQUIRED
                </div>
              )}

              <div className="hud-bottom-bar flex items-stretch border-t-3 border-black w-full" style={{ height: '64px', fontFamily: "'Nunito', sans-serif", backgroundColor: '#1e293b', overflow: 'hidden' }}>
                
                {/* SINGLE PLAYER HUD - FULL WIDTH BOTTOM PANEL */}
                <div className="hud-score-box flex items-center justify-center px-4 text-white" style={{ backgroundColor: 'rgba(29, 27, 36, 0.95)', width: '130px', minWidth: '130px', flexShrink: 0 }}>
                  <div style={{ fontFamily: "'Baloo 2', sans-serif", fontSize: '2rem', fontWeight: 900, lineHeight: 1 }}>
                    {score}<span className="opacity-60 mx-1">/</span>{wickets}
                  </div>
                </div>
              
              <div className="hud-info-box flex-1 flex flex-col justify-between py-2 px-4 text-white text-left border-l-2 border-black" style={{ backgroundColor: 'rgba(51, 65, 85, 0.95)', minWidth: 0 }}>
                <div className="flex items-baseline justify-between h-[28px]">
                  <div className="hud-name-text text-lg font-black uppercase truncate pr-2" style={{ fontFamily: "'Baloo 2', sans-serif", lineHeight: 1 }}>
                    {playerName || 'GUEST'}
                  </div>
                  <div className="hud-stat-num text-lg font-black font-mono leading-none flex-shrink-0" style={{ fontFamily: "'Baloo 2', sans-serif" }}>
                    {score} <span className="text-xs text-slate-400 font-normal" style={{ fontFamily: "'Space Grotesk', sans-serif" }}>({balls})</span>
                  </div>
                </div>
                <div className="hud-subtext flex items-center justify-between h-[20px]">
                  <div className="text-[9px] font-black tracking-wider flex items-center gap-1" style={{ color: 'var(--cream)' }}>
                    {runsLog.length === 0 ? (
                      <span>WAITING BALL</span>
                    ) : (
                      <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                        {runsLog.slice(-6).map((run, idx) => (
                          <span key={idx} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '20px', height: '20px', minWidth: '20px', minHeight: '20px', borderRadius: '4px', border: '2px solid var(--ink)', backgroundColor: run === 6 ? 'rgba(124, 58, 237, 0.85)' : run === 4 ? 'rgba(14, 165, 233, 0.85)' : run === 'W' ? 'rgba(244, 63, 94, 0.85)' : 'rgba(255, 255, 255, 0.95)', color: run === 'W' || run === 6 ? '#ffffff' : 'var(--ink)', fontFamily: "'Baloo 2', sans-serif", fontSize: '12px', fontWeight: '800', lineHeight: 1, boxSizing: 'border-box' }}>
                            {run}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="text-[8px] font-bold text-slate-400 font-mono whitespace-nowrap">
                    4s: {runsLog.filter(x => x === 4).length} | 6s: {runsLog.filter(x => x === 6).length}
                  </div>
                </div>
              </div>

              <div className="hud-info-box hud-bowler-box flex-1 flex flex-col justify-between py-2 px-4 text-left border-l-2 border-black" style={{ backgroundColor: 'rgba(253, 246, 226, 0.95)', color: 'var(--ink)', minWidth: 0 }}>
                <div className="flex items-baseline justify-between h-[28px]">
                  <div className="hud-name-text text-lg font-black uppercase truncate pr-2" style={{ fontFamily: "'Baloo 2', sans-serif", lineHeight: 1 }}>
                    {activeBowler.name}
                  </div>
                  <div className="hud-stat-num text-lg font-black font-mono leading-none flex-shrink-0" style={{ fontFamily: "'Baloo 2', sans-serif" }}>
                    0-{score}
                  </div>
                </div>
                <div className="hud-subtext flex items-center justify-between h-[20px]">
                  <div className="text-[8px] font-black uppercase tracking-wider text-slate-500 truncate pr-1">
                    {activeBowler.type}
                  </div>
                  <div className="text-[8px] font-bold text-slate-500 font-mono flex-shrink-0 whitespace-nowrap">
                    Overs: {oversStr}
                  </div>
                </div>
              </div>

              <div className="hud-stat-box flex flex-col justify-between py-2 px-6 text-white text-center border-l-2 border-black" style={{ backgroundColor: 'rgba(79, 70, 229, 0.95)', minWidth: '110px' }}>
                <div className="flex items-baseline justify-center h-[28px]">
                  <div className="text-lg font-black leading-none" style={{ fontFamily: "'Baloo 2', sans-serif" }}>
                    {balls > 0 ? ((score / balls) * 6).toFixed(2) : '0.00'}
                  </div>
                </div>
                <div className="flex items-center justify-center h-[20px]">
                  <div className="text-[8px] font-black uppercase tracking-wider" style={{ color: 'var(--sun)' }}>RUN RATE</div>
                </div>
              </div>

              <div className="hud-stat-box flex flex-col justify-between py-2 px-6 text-white text-center border-l-2 border-black" style={{ backgroundColor: 'rgba(79, 70, 229, 0.95)', minWidth: '100px' }}>
                <div className="flex items-baseline justify-center h-[28px]">
                  <div className="text-lg font-black leading-none" style={{ fontFamily: "'Baloo 2', sans-serif" }}>{oversStr}</div>
                </div>
                <div className="flex items-center justify-center h-[20px]">
                  <div className="text-[8px] font-black uppercase tracking-wider" style={{ color: 'var(--sun)' }}>OVERS</div>
                </div>
              </div>

              {mode === 'chase' && (() => {
                const totalLost = gameRef.current ? (gameRef.current.totalRunsLostToWickets || 0) : (wickets * 5);
                return (
                  <div className="hud-stat-box flex flex-col justify-between py-2 px-6 text-white text-center border-l-2 border-black" style={{ backgroundColor: 'rgba(219, 39, 119, 0.95)', minWidth: '160px' }}>
                    <div className="flex items-baseline justify-center h-[28px]">
                      <div className="text-lg font-black leading-none" style={{ fontFamily: "'Baloo 2', sans-serif" }}>
                        {targetScore} RUNS CHASE
                      </div>
                    </div>
                    <div className="flex items-center justify-center h-[20px]">
                      <div className="text-[10px] font-black uppercase tracking-wider" style={{ color: '#fbcfe8', fontFamily: "'Space Grotesk', sans-serif" }}>
                        {wickets} {wickets === 1 ? 'Wicket' : 'Wickets'} &nbsp; {totalLost} {totalLost === 1 ? 'Run' : 'Runs'} lost
                      </div>
                    </div>
                  </div>
                );
              })()}

              {mode !== 'duel' && (
                <button
                  onClick={triggerBowlSingle}
                  className="hud-bowl-btn px-6 flex items-center justify-center gap-1 font-black uppercase transition border-l-2 border-black hover:opacity-90 active:opacity-95"
                  style={{
                    backgroundColor: autoBowlEnabled ? '#ef4444' : 'var(--green)',
                    color: '#ffffff',
                    fontSize: '0.95rem',
                    fontFamily: "'Space Grotesk', sans-serif",
                    fontWeight: 900,
                    cursor: 'pointer',
                    flexShrink: 0,
                    border: 'none',
                    width: '180px',
                    height: '100%'
                  }}
                >
                  <div className="flex flex-col items-center leading-tight">
                    <div>BOWL (SPACE)</div>
                    <div className="text-[0.65rem] font-bold opacity-90 tracking-wider mt-0.5">AUTOBOWL (A)</div>
                  </div>
                </button>
              )}
              </div>
            </div>
          )}



                                                  {/* DUEL RESULTS SCREEN OVERLAY */}
          {mode === 'duel' && duelState === 'finished' && (() => {
            const isHost = role === 'host';
            const myScore = isHost ? duelScores.host : duelScores.guest;
            const myWickets = isHost ? duelWickets.host : duelWickets.guest;
            const myBalls = isHost ? duelBallsProgress.host : duelBallsProgress.guest;
            
            const oppScore = isHost ? duelScores.guest : duelScores.host;
            const oppWickets = isHost ? duelWickets.guest : duelWickets.host;
            const oppBalls = isHost ? duelBallsProgress.guest : duelBallsProgress.host;

            const myRunsLog = gameLeftRef.current ? gameLeftRef.current.runsLog : [];
            const oppRunsLog = gameRightRef.current ? gameRightRef.current.runsLog : [];

            let winnerBanner = 'DRAW';
            if (forfeitWinner) {
              if (forfeitWinner === role) {
                winnerBanner = 'YOU WIN';
              } else {
                winnerBanner = 'YOU LOST';
              }
            } else if (duelWinner) {
              if (duelWinner === 'draw') {
                winnerBanner = 'DRAW';
              } else {
                const winnerRole = (duelWinner === 'slot1') ? 'host' : 'guest';
                winnerBanner = (winnerRole === role) ? 'YOU WIN' : 'YOU LOST';
              }
            } else {
              if (myScore > oppScore) {
                winnerBanner = 'YOU WIN';
              } else if (oppScore > myScore) {
                winnerBanner = 'YOU LOST';
              } else {
                if (myWickets < oppWickets) {
                  winnerBanner = 'YOU WIN';
                } else if (oppWickets < myWickets) {
                  winnerBanner = 'YOU LOST';
                } else {
                  winnerBanner = 'DRAW';
                }
              }
            }

            let myCumulative = 0;
            const myPoints = [0];
            myRunsLog.forEach(r => {
              if (typeof r === 'number') {
                myCumulative += r;
              } else if (r === 'W') {
                myCumulative = Math.max(0, myCumulative - 3);
              }
              myPoints.push(myCumulative);
            });

            let oppCumulative = 0;
            const oppPoints = [0];
            oppRunsLog.forEach(r => {
              if (typeof r === 'number') {
                oppCumulative += r;
              } else if (r === 'W') {
                oppCumulative = Math.max(0, oppCumulative - 3);
              }
              oppPoints.push(oppCumulative);
            });

            const width = 340;
            const height = 180;
            const paddingLeft = 40;
            const paddingRight = 15;
            const paddingTop = 10;
            const paddingBottom = 35;

            const chartWidth = width - paddingLeft - paddingRight;
            const chartHeight = height - paddingTop - paddingBottom;

            const xMax = Math.max(1, myPoints.length - 1, oppPoints.length - 1);
            const maxVal = Math.max(...myPoints, ...oppPoints, 1);
            let yStep = 2;
            if (maxVal <= 4) yStep = 1;
            else if (maxVal <= 8) yStep = 2;
            else if (maxVal <= 20) yStep = 5;
            else if (maxVal <= 40) yStep = 10;
            else yStep = Math.ceil(maxVal / 40) * 10;
            
            const yMax = yStep * 4;
            
            const yTicks = [];
            for (let val = 0; val <= yMax; val += yStep) {
              yTicks.push(val);
            }

            const xTicks = [];
            const tickStep = Math.max(1, Math.round(xMax / 5));
            for (let val = 0; val <= xMax; val += tickStep) {
              xTicks.push(val);
            }
            if (!xTicks.includes(xMax)) {
              xTicks.push(xMax);
            }

            const myCoords = myPoints.map((val, idx) => {
              const x = paddingLeft + (idx / xMax) * chartWidth;
              const y = paddingTop + chartHeight - (val / yMax) * chartHeight;
              return { x, y };
            });
            let myPathD = '';
            if (myCoords.length > 0) {
              myPathD = `M ${myCoords[0].x} ${myCoords[0].y} ` + myCoords.slice(1).map(c => `L ${c.x} ${c.y}`).join(' ');
            }

            const oppCoords = oppPoints.map((val, idx) => {
              const x = paddingLeft + (idx / xMax) * chartWidth;
              const y = paddingTop + chartHeight - (val / yMax) * chartHeight;
              return { x, y };
            });
            let oppPathD = '';
            if (oppCoords.length > 0) {
              oppPathD = `M ${oppCoords[0].x} ${oppCoords[0].y} ` + oppCoords.slice(1).map(c => `L ${c.x} ${c.y}`).join(' ');
            }

            const playAgainCount = Math.max(
              (roomState?.slot1PlayAgain ? 1 : 0) + (roomState?.slot2PlayAgain ? 1 : 0),
              playAgainRequested ? 1 : 0
            );

            return ReactDOM.createPortal(
              <div style={{
                position: 'fixed',
                inset: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                zIndex: 10050,
                pointerEvents: 'auto',
                padding: '16px',
                boxSizing: 'border-box',
                background: 'none',
                overflow: 'hidden',
              }}>
                <div style={{
                  position: 'relative',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  transform: 'scale(clamp(0.35, min(1, (100vh - 24px) / 540px, (100vw - 24px) / 990px), 1.1))',
                  transformOrigin: 'center center',
                  transition: 'transform 0.15s ease-out'
                }}>
                  <div id="multiplayer-scorecard" style={{
                    display: 'flex',
                    flexDirection: 'row',
                    backgroundColor: '#f7f5f0',
                    backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120' viewBox='0 0 120 120'%3E%3Cpath d='M0 0 L60 30 L0 60 Z' fill='%23e5e1d8' opacity='0.3'/%3E%3Cpath d='M60 30 L120 0 L120 60 Z' fill='%23ffffff' opacity='0.25'/%3E%3Cpath d='M0 60 L60 90 L0 120 Z' fill='%23ffffff' opacity='0.25'/%3E%3Cpath d='M60 90 L120 60 L120 120 Z' fill='%23e5e1d8' opacity='0.3'/%3E%3Cpath d='M60 30 L60 90 L120 60 Z' fill='%23dad5c9' opacity='0.2'/%3E%3Cpath d='M0 60 L60 30 L60 90 Z' fill='%23fbf9f4' opacity='0.3'/%3E%3C/svg%3E")`,
                    border: '14px solid #f7f5f0',
                    borderBottom: '20px solid #f7f5f0',
                    boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.75), 0 8px 32px rgba(0, 0, 0, 0.45)',
                    boxSizing: 'border-box',
                    position: 'relative',
                    flexShrink: 0,
                    borderRadius: '8px',
                    width: '960px',
                  }}>

                  {/* 1. LEFT COLUMN: PLAYER'S STATS */}
                  <div style={{
                    backgroundColor: 'transparent',
                    color: 'var(--ink)',
                    padding: '38px 24px 24px 24px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'flex-start',
                    alignItems: 'center',
                    width: '290px',
                    flexShrink: 0,
                    overflowY: 'hidden',
                    gap: '24px',
                    boxSizing: 'border-box',
                  }}>
                    {/* Header Wrapper to align player name with YOU WIN */}
                    <div style={{ height: '90px', display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%' }}>
                      <h2 style={{
                        fontFamily: "'Bungee', sans-serif",
                        fontSize: '1.9rem',
                        color: '#3b82f6',
                        margin: '0',
                        textAlign: 'center',
                        textTransform: 'uppercase',
                        letterSpacing: '0.02em',
                        lineHeight: 1.1,
                        width: '100%',
                        boxSizing: 'border-box',
                        wordBreak: 'break-word',
                      }}>
                        {isHost ? (roomState.slot1.playerName || 'HOST') : (roomState.slot2.playerName || 'CHALLENGER')}
                        <span style={{ fontSize: '0.75rem', color: '#64748b', marginLeft: '6px', fontFamily: "'Space Grotesk', sans-serif", fontWeight: 900 }}>(YOU)</span>
                      </h2>
                    </div>

                    <div style={{
                      fontFamily: "'Bungee', sans-serif",
                      fontSize: '3.8rem',
                      color: 'var(--ink)',
                      textAlign: 'center',
                      lineHeight: 1
                    }}>
                      {myScore}/{myWickets}
                      <span style={{ fontSize: '1.5rem', color: '#64748b', marginLeft: '8px', fontFamily: "'Space Grotesk', sans-serif" }}>({myBalls})</span>
                    </div>

                    <div style={{
                      display: 'flex',
                      flexDirection: 'column',
                      width: '100%',
                      gap: '18px',
                      marginTop: '16px',
                      borderTop: '2px solid rgba(0,0,0,0.1)',
                      paddingTop: '16px'
                    }}>
                      {[
                        { label: "4's", value: myRunsLog.filter(x => x === 4).length },
                        { label: "6's", value: myRunsLog.filter(x => x === 6).length },
                        { label: 'RUN RATE', value: myBalls > 0 ? ((myScore / myBalls) * 6).toFixed(2) : '0.00' },
                        { label: 'STRIKE RATE', value: myBalls > 0 ? ((myScore / myBalls) * 100).toFixed(1) : '0.0' }
                      ].map(row => (
                        <div key={row.label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', fontFamily: "'Space Grotesk', sans-serif", fontSize: '1.2rem', fontWeight: 950 }}>
                          <span style={{ color: 'var(--ink)', opacity: 0.85 }}>{row.label}</span>
                          <span style={{ fontFamily: "'Bungee', sans-serif", fontSize: '1.2rem', color: 'var(--ink)', fontWeight: 900 }}>{row.value}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* 2. CENTER COLUMN: OUTCOME & MERGED CHART & ACTIONS */}
                  <div style={{
                    backgroundColor: 'transparent',
                    color: 'var(--ink)',
                    padding: '32px 24px 32px 24px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'flex-start',
                    alignItems: 'center',
                    width: '380px',
                    flexShrink: 0,
                    overflowY: 'hidden',
                    gap: '20px',
                    boxSizing: 'border-box',
                  }}>
                    {/* Outcome Header aligned with player names */}
                    <div style={{ height: '90px', display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', textAlign: 'center' }}>
                      <div style={{ fontFamily: "'Bungee', sans-serif", fontSize: '0.85rem', color: '#b91c1c', letterSpacing: '0.1em', marginBottom: '2px' }}>
                        MATCH COMPLETE
                      </div>
                      <div style={{
                        fontFamily: "'Bungee', sans-serif",
                        fontSize: '3rem',
                        color: winnerBanner === 'YOU WIN' ? '#16a34a' : (winnerBanner === 'YOU LOST' ? '#b91c1c' : 'var(--ink)'),
                        lineHeight: 1,
                      }}>
                        {winnerBanner}
                      </div>
                    </div>

                    {/* Merged Chart */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', width: '100%', alignItems: 'center' }}>
                      <span style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: '0.78rem', fontWeight: '900', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.08em', alignSelf: 'flex-start' }}>
                        Runs Progression
                      </span>
                      <div style={{ width: `${width}px`, height: `${height}px`, backgroundColor: '#f4f4f4', border: '1.5px solid #d1d5db', position: 'relative', borderRadius: '4px', overflow: 'hidden' }}>
                        <svg width={width} height={height}>
                          {/* Horizontal Gridlines & Y Labels */}
                          {yTicks.map(val => {
                            const y = paddingTop + chartHeight - (val / yMax) * chartHeight;
                            return (
                              <g key={`y-${val}`}>
                                <line x1={paddingLeft} y1={y} x2={paddingLeft + chartWidth} y2={y} stroke="#e5e7eb" strokeWidth="1" />
                                <text x={paddingLeft - 8} y={y + 3.5} fontFamily="'Space Grotesk', sans-serif" fontSize="9" fontWeight="700" textAnchor="end" fill="#6b7280">{val}</text>
                              </g>
                            );
                          })}

                          {/* Vertical Gridlines & X Labels */}
                          {xTicks.map(val => {
                            const x = paddingLeft + (val / xMax) * chartWidth;
                            return (
                              <g key={`x-${val}`}>
                                <line x1={x} y1={paddingTop} x2={x} y2={paddingTop + chartHeight} stroke="#e5e7eb" strokeWidth="1" />
                                <text x={x} y={paddingTop + chartHeight + 14} fontFamily="'Space Grotesk', sans-serif" fontSize="9" fontWeight="700" textAnchor="middle" fill="#6b7280">{val}</text>
                              </g>
                            );
                          })}

                          {/* Y Axis Label ("Runs" rotated vertically) */}
                          <text transform={`rotate(-90, 12, ${paddingTop + chartHeight / 2})`} x="12" y={paddingTop + chartHeight / 2} fontFamily="'Space Grotesk', sans-serif" fontSize="10" fontWeight="900" textAnchor="middle" fill="#374151">Runs</text>

                          {/* X Axis Label ("Balls Faced" horizontally centered at bottom) */}
                          <text x={paddingLeft + chartWidth / 2} y={height - 6} fontFamily="'Space Grotesk', sans-serif" fontSize="10" fontWeight="900" textAnchor="middle" fill="#374151">Balls Faced</text>

                          {/* Your path (Blue) */}
                          {myPathD && <path d={myPathD} fill="none" stroke="#3b82f6" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />}
                          {/* Opponent path (Red) */}
                          {oppPathD && <path d={oppPathD} fill="none" stroke="#ff4d5a" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />}

                          {/* Your markers (4, 6, W) */}
                          {myCoords.map((coord, idx) => {
                            if (idx === 0) return null;
                            const outcome = myRunsLog[idx - 1];
                            if (outcome === 4 || outcome === 6 || outcome === 'W') {
                              const isW = outcome === 'W';
                              const bgColor = isW ? '#ef4444' : (outcome === 6 ? '#8b5cf6' : '#0ea5e9');
                              return (
                                <g key={`my-marker-${idx}`}>
                                  <circle cx={coord.x} cy={coord.y} r="7" fill={bgColor} />
                                  <text x={coord.x} y={coord.y + 2.5} fontFamily="'Space Grotesk', sans-serif" fontSize="7.5" fontWeight="900" textAnchor="middle" fill="#ffffff">{outcome}</text>
                                </g>
                              );
                            }
                            return null;
                          })}

                          {/* Opponent markers (4, 6, W) */}
                          {oppCoords.map((coord, idx) => {
                            if (idx === 0) return null;
                            const outcome = oppRunsLog[idx - 1];
                            if (outcome === 4 || outcome === 6 || outcome === 'W') {
                              const isW = outcome === 'W';
                              const bgColor = isW ? '#ef4444' : (outcome === 6 ? '#8b5cf6' : '#0ea5e9');
                              return (
                                <g key={`opp-marker-${idx}`}>
                                  <circle cx={coord.x} cy={coord.y} r="7" fill={bgColor} />
                                  <text x={coord.x} y={coord.y + 2.5} fontFamily="'Space Grotesk', sans-serif" fontSize="7.5" fontWeight="900" textAnchor="middle" fill="#ffffff">{outcome}</text>
                                </g>
                              );
                            }
                            return null;
                          })}
                        </svg>
                      </div>
                    </div>

                    {/* Actions */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', width: '100%', marginTop: 'auto' }}>
                      <button
                        onClick={() => {
                          setPlayAgainRequested(true);
                          socketRef.current?.emit('duel-play-again');
                          trackEvent('duel_play_again_requested', {
                            room_code: roomCode,
                            role,
                          });
                        }}
                        disabled={playAgainRequested}
                        className="neo-btn neo-btn-green play-btn-3d"
                        style={{
                          padding: '14px 16px',
                          fontSize: '1.3rem',
                          fontFamily: "'Bungee', sans-serif",
                          letterSpacing: '0.04em',
                          width: '100%',
                          border: '3px solid var(--ink)',
                          boxShadow: '4px 4px 0px 0px var(--ink)',
                          cursor: playAgainRequested ? 'not-allowed' : 'pointer'
                        }}
                      >
                        {playAgainRequested ? `WAITING (${playAgainCount}/2)...` : 'PLAY AGAIN'}
                      </button>
                      <button
                        onClick={() => downloadScorecard('multiplayer-scorecard', `scorecard_duel_${roomCode}.png`)}
                        className="neo-btn play-btn-3d"
                        style={{
                          padding: '12px 16px',
                          fontSize: '1.1rem',
                          fontFamily: "'Bungee', sans-serif",
                          letterSpacing: '0.04em',
                          backgroundColor: 'var(--sun)',
                          color: '#ffffff',
                          width: '100%',
                          border: '3px solid var(--ink)',
                          boxShadow: '4px 4px 0px 0px var(--ink)',
                          cursor: 'pointer',
                          marginTop: '12px'
                        }}
                      >
                        DOWNLOAD SCORECARD
                      </button></div>
                  </div>

                  {/* 3. RIGHT COLUMN: OPPONENT'S STATS */}
                  <div style={{
                    backgroundColor: 'transparent',
                    color: 'var(--ink)',
                    padding: '38px 24px 24px 24px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'flex-start',
                    alignItems: 'center',
                    width: '290px',
                    flexShrink: 0,
                    overflowY: 'hidden',
                    gap: '24px',
                    boxSizing: 'border-box'
                  }}>
                    {/* Header Wrapper to align player name with YOU WIN */}
                    <div style={{ height: '90px', display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%' }}>
                      <h2 style={{
                        fontFamily: "'Bungee', sans-serif",
                        fontSize: '1.9rem',
                        color: '#ff4d5a',
                        margin: '0',
                        textAlign: 'center',
                        textTransform: 'uppercase',
                        letterSpacing: '0.02em',
                        lineHeight: 1.1,
                        width: '100%',
                        boxSizing: 'border-box',
                        wordBreak: 'break-word',
                      }}>
                        {isHost ? (roomState.slot2.playerName || 'CHALLENGER') : (roomState.slot1.playerName || 'HOST')}
                      </h2>
                    </div>

                    <div style={{
                      fontFamily: "'Bungee', sans-serif",
                      fontSize: '3.8rem',
                      color: 'var(--ink)',
                      textAlign: 'center',
                      lineHeight: 1
                    }}>
                      {oppScore}/{oppWickets}
                      <span style={{ fontSize: '1.5rem', color: '#64748b', marginLeft: '8px', fontFamily: "'Space Grotesk', sans-serif" }}>({oppBalls})</span>
                    </div>

                    <div style={{
                      display: 'flex',
                      flexDirection: 'column',
                      width: '100%',
                      gap: '18px',
                      marginTop: '16px',
                      borderTop: '2px solid rgba(0,0,0,0.1)',
                      paddingTop: '16px'
                    }}>
                      {[
                        { label: "4's", value: oppRunsLog.filter(x => x === 4).length },
                        { label: "6's", value: oppRunsLog.filter(x => x === 6).length },
                        { label: 'RUN RATE', value: oppBalls > 0 ? ((oppScore / oppBalls) * 6).toFixed(2) : '0.00' },
                        { label: 'STRIKE RATE', value: oppBalls > 0 ? ((oppScore / oppBalls) * 100).toFixed(1) : '0.0' }
                      ].map(row => (
                        <div key={row.label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', fontFamily: "'Space Grotesk', sans-serif", fontSize: '1.2rem', fontWeight: 950 }}>
                          <span style={{ color: 'var(--ink)', opacity: 0.85 }}>{row.label}</span>
                          <span style={{ fontFamily: "'Bungee', sans-serif", fontSize: '1.2rem', color: 'var(--ink)', fontWeight: 900 }}>{row.value}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
                {/* EXIT button — absolute bottom-right of card */}
                <button
                  onClick={() => {
                    socketRef.current?.emit('duel-exit');
                    onBackToMenu();
                  }}
                  className="neo-btn"
                  style={{
                    position: 'absolute',
                    bottom: '20px',
                    right: '16px',
                    padding: '10px 24px',
                    fontSize: '0.85rem',
                    fontFamily: "'Bungee', sans-serif",
                    letterSpacing: '0.04em',
                    backgroundColor: '#ffffff',
                    color: 'var(--ink)',
                    border: '3px solid var(--ink)',
                    boxShadow: '3px 3px 0px 0px var(--ink)',
                    cursor: 'pointer',
                    zIndex: 2,
                  }}
                >
                  EXIT
                </button>
                {/* Watermark — centered at very bottom of whole card */}
                <span style={{
                  position: 'absolute',
                  bottom: '10px',
                  left: '50%',
                  transform: 'translateX(-50%)',
                  fontFamily: "'Baloo 2', sans-serif",
                  fontWeight: '900',
                  color: '#94a3b8',
                  fontSize: '0.8rem',
                  textTransform: 'uppercase',
                  letterSpacing: '0.1em',
                  pointerEvents: 'none',
                  whiteSpace: 'nowrap',
                  zIndex: 1,
                }}>
                  SWING SPORTS
                </span>
              </div>
            </div>,
            document.body
            );
          })()}

          {/* CUSTOM TUTORIAL HUD OVERLAYS */}
          {mode === 'tutorial' && (
            <div style={{
              position: 'absolute',
              inset: 0,
              pointerEvents: 'none',
              zIndex: 100,
              fontFamily: "'Space Grotesk', sans-serif"
            }}>
              
              {/* Main Tutorial HUD Card */}
              {!tutorialComplete && !hideTutorialDialog && (
                <div style={{
                  position: 'absolute',
                  top: '50%',
                  left: tutorialScene === 1 ? '50%' : '40px',
                  transform: tutorialScene === 1 ? 'translate(-50%, -50%)' : 'translateY(-50%)',
                  width: '90%',
                  maxWidth: '450px',
                  backgroundColor: 'rgba(30, 27, 75, 0.95)',
                  border: 'none',
                  borderRadius: '0px',
                  padding: '24px',
                  boxShadow: 'none',
                  color: '#ffffff',
                  textAlign: 'center',
                  pointerEvents: 'auto',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '16px',
                  boxSizing: 'border-box'
                }}>
                  {/* Scene Header */}
                  <div style={{
                    fontSize: '0.9rem',
                    fontWeight: '900',
                    color: '#fbbf24',
                    textTransform: 'uppercase',
                    letterSpacing: '0.15em',
                    margin: 0,
                    fontFamily: "'Bungee', sans-serif"
                  }}>
                    {tutorialScene === 1 && (isCrazyGames() ? "MOUSE CONTROLS" : "HOLD YOUR BAT")}
                    {tutorialScene === 2 && "FIRST HIT"}
                    {tutorialScene === 3 && "MOVING BALL"}
                    {tutorialScene === 5 && "REAL GAME CHALLENGE"}
                  </div>

                  {/* Main Instruction */}
                  <h2 style={{
                    fontSize: '1.4rem',
                    fontWeight: '900',
                    margin: 0,
                    lineHeight: '1.3',
                    fontFamily: "'Bungee', sans-serif"
                  }}>
                    {tutorialScene === 1 && (isCrazyGames() ? "HOW TO PLAY" : "Hold your phone like a cricket bat")}
                    {tutorialScene === 2 && "Prepare to swing"}
                    {tutorialScene === 3 && "Hit 3 moving deliveries"}
                    {tutorialScene === 5 && "PRESS 'A' TO ENABLE AUTO-BOWL"}
                  </h2>

                  {/* Body Text */}
                  <div style={{
                    fontSize: '0.9rem',
                    fontWeight: '600',
                    color: '#cbd5e1',
                    margin: 0,
                    lineHeight: '1.4'
                  }}>
                    {tutorialScene === 1 ? (
                      isCrazyGames() ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', textAlign: 'center' }}>
                          <div>Move mouse left / right to position the bat</div>
                          <div>Swipe / flick forward to swing</div>
                          <div style={{ color: '#fbbf24', marginTop: '4px', fontWeight: '800' }}>Press TAB to free locked cursor</div>
                        </div>
                      ) : (
                        tutorialAdvanceReady ? "Stance calibrated successfully!" : "Click calibrate to center your stance. (Follow calibration guide)"
                      )
                    ) : null}
                    {tutorialScene === 2 && (tutorialAdvanceReady ? "Great shot! You successfully hit the ball." : "Press SPACE to pitch the delivery. Hit it hard!")}
                    {tutorialScene === 3 && (tutorialAdvanceReady ? "Nice job! You hit all 3 deliveries successfully." : "Practice your timing against moving deliveries.")}
                    {tutorialScene === 5 && "Once enabled, the 1 over challenge will commence!"}
                  </div>

                  {/* Progress / Actions */}
                  <div style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '12px',
                    width: '100%',
                    boxSizing: 'border-box'
                  }}>
                    {tutorialScene === 1 && !tutorialAdvanceReady && (
                      <button
                        onClick={() => {
                          if (controlMode === 'mouse') {
                            if (gameRef.current?.renderer?.domElement) {
                              try { gameRef.current.renderer.domElement.requestPointerLock(); } catch (err) {}
                            } else if (typeof document !== 'undefined' && document.body) {
                              try { document.body.requestPointerLock?.(); } catch (err) {}
                            }
                          }
                          if (isCrazyGames()) advanceTutorialScene();
                          else handleTutorialCalibrate();
                        }}
                        style={{
                          backgroundColor: '#22c55e',
                          color: '#ffffff',
                          border: 'none',
                          borderRadius: '0px',
                          padding: '12px 24px',
                          fontWeight: '900',
                          fontSize: '1rem',
                          fontFamily: "'Bungee', sans-serif",
                          textTransform: 'uppercase',
                          cursor: 'pointer',
                          boxShadow: 'none',
                          width: '100%'
                        }}
                      >
                        {isCrazyGames() ? "PRESS SPACE TO CONTINUE" : "CALIBRATE"}
                      </button>
                    )}

                    {tutorialScene === 5 && !autoBowlEnabled && (
                      <button
                        onClick={() => {
                          setAutoBowlEnabled(true);
                          setHideTutorialDialog(true);
                          if (socketRef.current) socketRef.current.emit('sync-autobowl', true);
                          setTimeout(() => triggerBowlSingle(), 100);
                        }}
                        style={{
                          backgroundColor: '#22c55e',
                          color: '#ffffff',
                          border: 'none',
                          borderRadius: '0px',
                          padding: '12px 24px',
                          fontWeight: '900',
                          fontSize: '1rem',
                          fontFamily: "'Bungee', sans-serif",
                          textTransform: 'uppercase',
                          cursor: 'pointer',
                          boxShadow: 'none',
                          width: '100%'
                        }}
                      >
                        PRESS 'A' TO ENABLE AUTO-BOWL
                      </button>
                    )}

                    {tutorialScene === 2 && ballFrozenOnScreen && (
                      <div className="animate-pulse" style={{
                        fontSize: '1.8rem',
                        fontWeight: '900',
                        color: '#ef4444',
                        textTransform: 'uppercase',
                        letterSpacing: '0.05em'
                      }}>
                        SWING NOW!
                      </div>
                    )}

                    {tutorialScene === 3 && (
                      <div style={{
                        display: 'flex',
                        justifyContent: 'center',
                        gap: '16px',
                        margin: '8px 0 16px 0'
                      }}>
                        {[1, 2, 3].map((num) => {
                          const isHit = tutorialHits >= num;
                          return (
                            <div
                              key={num}
                              style={{
                                width: '32px',
                                height: '32px',
                                borderRadius: '50%',
                                backgroundColor: isHit ? '#dc2626' : '#64748b',
                                border: '2px solid #000000',
                                boxShadow: isHit ? '0 4px 0px rgba(0, 0, 0, 0.4)' : 'none',
                                position: 'relative',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                transition: 'background-color 0.3s, transform 0.3s',
                                transform: isHit ? 'scale(1.1)' : 'scale(1.0)',
                              }}
                            >
                              <div style={{
                                position: 'absolute',
                                width: '100%',
                                height: '2px',
                                backgroundColor: isHit ? '#ffffff' : 'rgba(255, 255, 255, 0.4)',
                                transform: 'rotate(45deg)'
                              }} />
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {tutorialAdvanceReady ? (
                      <button
                        onClick={advanceTutorialScene}
                        style={{
                          backgroundColor: '#22c55e',
                          color: '#ffffff',
                          border: 'none',
                          borderRadius: '0px',
                          padding: '12px 24px',
                          fontWeight: '900',
                          fontSize: '1rem',
                          fontFamily: "'Bungee', sans-serif",
                          textTransform: 'uppercase',
                          cursor: 'pointer',
                          boxShadow: 'none',
                          width: '100%'
                        }}
                      >
                        {isCrazyGames() ? "PRESS SPACE TO CONTINUE" : "PRESS PITCH BALL TO CONTINUE"}
                      </button>
                    ) : (
                      tutorialScene !== 1 && tutorialScene !== 5 && (!gameRef.current || !gameRef.current.ballInFlight) && (
                        <div style={{ width: '100%' }}>
                          <div style={{
                            backgroundColor: 'rgba(255, 255, 255, 0.1)',
                            borderRadius: '0px',
                            padding: '8px 12px',
                            fontSize: '0.8rem',
                            fontWeight: '700',
                            color: '#f8fafc',
                            lineHeight: '1.3'
                          }}>
                            {isCrazyGames() ? "Press SPACE to pitch the ball" : "Press Pitch Ball on phone to play"}
                          </div>
                          
                          {!controllerConnected && (
                            <button
                              onClick={triggerBowlSingle}
                              style={{
                                marginTop: '12px',
                                backgroundColor: 'var(--green)',
                                color: '#ffffff',
                                border: 'none',
                                borderRadius: '0px',
                                padding: '8px 16px',
                                fontWeight: '900',
                                fontSize: '0.85rem',
                                fontFamily: "'Bungee', sans-serif",
                                textTransform: 'uppercase',
                                cursor: 'pointer',
                                boxShadow: 'none',
                                width: '100%'
                              }}
                            >
                              Pitch Ball
                            </button>
                          )}
                        </div>
                      )
                    )}
                  </div>
                </div>
              )}

              {/* Tutorial Complete Success Modal */}
              {tutorialComplete && (
                <div style={{
                  position: 'absolute',
                  inset: 0,
                  backgroundColor: 'rgba(15, 23, 42, 0.85)',
                  backdropFilter: 'blur(8px)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  pointerEvents: 'auto',
                  zIndex: 200
                }}>
                  <div style={{
                    backgroundColor: '#ffffff',
                    border: 'none',
                    padding: '32px 24px',
                    textAlign: 'center',
                    boxShadow: 'none',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '16px',
                    borderRadius: '0px',
                    color: '#1e293b',
                    width: '90%',
                    maxWidth: '400px'
                  }}>
                    <div style={{
                      width: '64px',
                      height: '64px',
                      backgroundColor: '#22c55e',
                      color: '#ffffff',
                      borderRadius: '50%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontWeight: 'bold',
                      fontSize: '2rem',
                      border: 'none',
                      boxShadow: 'none'
                    }}>✓</div>
                    
                    <h2 style={{
                      fontSize: '2rem',
                      fontWeight: 900,
                      textTransform: 'uppercase',
                      margin: 0,
                      fontFamily: "'Bungee', sans-serif",
                      color: 'var(--ink)'
                    }}>
                      Tutorial Complete!
                    </h2>
                    
                    <p style={{
                      fontSize: '0.9rem',
                      fontWeight: '700',
                      color: '#475569',
                      margin: 0,
                      lineHeight: '1.4'
                    }}>
                      Fantastic job! You've learned how to stand, time your swing, and score runs. Have fun in the real game!
                    </p>

                    {/* Stats Card */}
                    <div style={{
                      width: '100%',
                      backgroundColor: 'var(--cream)',
                      border: 'none',
                      borderRadius: '0px',
                      padding: '16px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                      textAlign: 'left',
                      fontSize: '0.85rem',
                      fontWeight: '800',
                      boxSizing: 'border-box'
                    }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>Challenge Score:</span>
                        <span style={{ color: 'var(--coral)', fontSize: '1.1rem' }}>{score} Runs</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>Balls Faced:</span>
                        <span>{balls} / 6</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>Wickets:</span>
                        <span>
                          {(runsLog || []).filter(x => x === 'W').length}
                        </span>
                      </div>
                    </div>

                    <button
                      onClick={onBackToMenu}
                      style={{
                        width: '100%',
                        padding: '14px',
                        backgroundColor: '#22c55e',
                        color: '#ffffff',
                        border: 'none',
                        borderRadius: '0px',
                        boxShadow: 'none',
                        fontWeight: '900',
                        fontSize: '1rem',
                        fontFamily: "'Bungee', sans-serif",
                        textTransform: 'uppercase',
                        cursor: 'pointer'
                      }}
                    >
                      Return to Menu
                    </button>
                  </div>
                </div>
              )}

            </div>
          )}
        </div>
      )}

      {/* TOP CONTROLS: SETTINGS (LEFT) & FIELD MAP (RIGHT) */}
      {ReactDOM.createPortal(
        <>
          {(status === 'playing' || status === 'controller-disconnected') && duelState === 'playing' && mode !== 'calibration' && (
            <>
              {/* Settings and Calibration Guide Trigger Buttons (Top Left) */}
              <div style={{ position: 'fixed', top: '24px', left: '24px', zIndex: isGameOver ? 40 : 10000, display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button onClick={() => setShowSettings(true)} className="settings-trigger-btn">SETTINGS</button>
                  {controlMode === 'phone' && (
                    <button onClick={() => setShowGuide(true)} className="settings-trigger-btn">CALIBRATION GUIDE</button>
                  )}
                  {mode === 'tutorial' && (
                    <>
                      <button
                        onClick={() => {
                          if (tutorialScene === 1) setTutorialScene(2);
                          else if (tutorialScene === 2) setTutorialScene(3);
                          else if (tutorialScene === 3) setTutorialScene(5);
                          else if (tutorialScene === 5) setTutorialComplete(true);
                        }}
                        className="settings-trigger-btn"
                      >
                        SKIP
                      </button>
                      <button
                        onClick={onBackToMenu}
                        className="settings-trigger-btn"
                        style={{ backgroundColor: '#f43f5e', color: '#ffffff' }}
                      >
                        EXIT TUTORIAL
                      </button>
                    </>
                  )}
                </div>
                {controlMode === 'mouse' && (
                  <div style={{ 
                    color: '#ffffff', 
                    opacity: 0.8, 
                    fontSize: '0.7rem', 
                    fontFamily: "'Space Grotesk', sans-serif", 
                    fontWeight: 700, 
                    letterSpacing: '0.05em', 
                    textTransform: 'uppercase', 
                    textShadow: '0 2px 4px rgba(0,0,0,0.5)',
                    marginTop: '4px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '2px'
                  }}>
                    <div>Press TAB to free cursor</div>
                    <div>Click to lock cursor</div>
                  </div>
                )}
              </div>

              {/* Field Map Radar (Top Right) */}
              {mode !== 'duel' && mode !== 'practice' && status === 'playing' && (
                <div style={{ position: 'fixed', top: '24px', right: '24px', zIndex: isGameOver ? 40 : 10000 }}>
                  <div className="field-map-container">
                    <canvas ref={radarCanvasRef} width="120" height="120" className="rounded-full" />
                  </div>
                </div>
              )}

              {/* Timing HUD Overlay (under field map) */}
              {status === 'playing' && shotTiming && (
                <div style={{ 
                  position: 'fixed', 
                  top: (mode !== 'duel' && mode !== 'practice') ? '180px' : '24px', 
                  right: '24px', 
                  zIndex: isGameOver ? 40 : 10000,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                  background: 'transparent',
                  padding: '8px'
                }}>
                  {/* Vertical bar */}
                  <div style={{ position: 'relative', width: '8px', height: '120px', background: 'rgba(255,255,255,0.2)', borderRadius: '0' }}>
                    {/* Perfect zone (Green) in the middle */}
                    <div style={{ position: 'absolute', bottom: '38%', top: '38%', width: '100%', background: 'rgba(16, 185, 129, 0.65)', borderRadius: '0' }} />
                    {/* Needle representing timingOffset */}
                    {/* Early (negative offset) is at the bottom, Late (positive offset) is at the top */}
                    <div style={{ 
                      position: 'absolute', 
                      bottom: `${Math.max(5, Math.min(95, 50 + (shotTiming.timingOffset / 0.15) * 50))}%`, 
                      left: '-4px', 
                      width: '16px', 
                      height: '4px', 
                      background: '#ffffff', 
                      borderRadius: '0'
                    }} />
                  </div>
                  
                  {/* Labels stacked vertically next to the bar */}
                  <div style={{ 
                    display: 'flex', 
                    flexDirection: 'column', 
                    justifyContent: 'space-between', 
                    height: '120px', 
                    fontSize: '0.62rem', 
                    color: '#e2e8f0', 
                    fontFamily: "'Bungee', sans-serif",
                    fontWeight: 'normal',
                    opacity: 0.9,
                    lineHeight: '1'
                  }}>
                    <span>LATE</span>
                    <span>PERFECT</span>
                    <span>EARLY</span>
                  </div>
                </div>
              )}
            </>
          )}
          {showGuide && (
            <div style={{ 
              position: 'fixed', 
              inset: 0, 
              zIndex: 10100, 
              display: 'flex', 
              alignItems: 'center', 
              justifyContent: 'center', 
              padding: '16px', 
              background: isDarkMode ? 'rgba(2, 6, 23, 0.4)' : 'rgba(230, 230, 230, 0.4)', 
              backdropFilter: 'blur(8px)',
              WebkitBackdropFilter: 'blur(8px)'
            }}
            onClick={() => setShowGuide(false)}
            >
              <div 
                style={{ 
                  maxWidth: '1100px', 
                  maxHeight: '92vh',
                  width: '95vw',
                  height: 'fit-content',
                  borderRadius: '8px', 
                  border: '3px solid var(--ink)', 
                  boxShadow: '8px 8px 0px rgba(0,0,0,0.15)',
                  backgroundColor: '#202534',
                  color: '#ffffff',
                  position: 'relative',
                  padding: '24px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxSizing: 'border-box'
                }}
                onClick={(e) => e.stopPropagation()}
              >
                {/* Modal Header */}
                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  width: '100%',
                  marginBottom: '20px',
                  boxSizing: 'border-box'
                }}>
                  <h2 style={{ fontFamily: "'Bungee', cursive", color: '#ffffff', margin: 0, fontSize: '1.4rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    Calibration Guide
                  </h2>
                  <button 
                    onClick={() => setShowGuide(false)} 
                    style={{
                      width: '32px',
                      height: '32px',
                      backgroundColor: 'var(--coral)',
                      color: '#ffffff',
                      border: 'none',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontFamily: "'Space Grotesk', sans-serif",
                      fontSize: '14px',
                      fontWeight: '900',
                      cursor: 'pointer',
                      padding: 0,
                      boxSizing: 'border-box',
                      transition: 'opacity 0.15s, transform 0.1s'
                    }}
                    onMouseEnter={(e) => { e.currentTarget.style.opacity = '0.8'; }}
                    onMouseLeave={(e) => { e.currentTarget.style.opacity = '1'; }}
                    onMouseDown={(e) => { e.currentTarget.style.transform = 'scale(0.95)'; }}
                    onMouseUp={(e) => { e.currentTarget.style.transform = 'scale(1)'; }}
                  >
                    ✕
                  </button>
                </div>
                
                <img 
                  src="/calibration.png" 
                  alt="Calibration Guide" 
                  style={{ 
                    maxWidth: '100%', 
                    maxHeight: '80vh', 
                    width: 'auto',
                    height: 'auto',
                    objectFit: 'contain',
                    display: 'block'
                  }} 
                  onError={(e) => {
                    e.target.style.display = 'none';
                    const fallback = e.target.nextSibling;
                    if (fallback) fallback.style.display = 'flex';
                  }}
                />
                <div style={{
                  display: 'none',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '40px 20px',
                  textAlign: 'center',
                  color: isDarkMode ? '#94a3b8' : '#64748b',
                  fontFamily: "'Space Grotesk', sans-serif",
                  border: '3px solid var(--ink)',
                  backgroundColor: isDarkMode ? '#0d1527' : '#f1f5f9',
                  boxSizing: 'border-box',
                  width: '320px'
                }}>
                  <p style={{ fontWeight: 'bold', margin: '0 0 8px 0' }}>calibration.png not found!</p>
                  <p style={{ fontSize: '0.85rem' }}>Please place the calibration image in the public folder as: <code style={{ backgroundColor: 'rgba(0,0,0,0.2)', padding: '2px 4px' }}>client/public/calibration.png</code></p>
                </div>
              </div>
            </div>
          )}
          {showSettings && (
            <div style={{ 
              position: 'fixed', 
              inset: 0, 
              zIndex: 10100, 
              display: 'flex', 
              alignItems: 'center', 
              justifyContent: 'center', 
              padding: '16px', 
              background: isDarkMode ? 'rgba(2, 6, 23, 0.4)' : 'rgba(230, 230, 230, 0.4)', 
              backdropFilter: 'blur(8px)',
              WebkitBackdropFilter: 'blur(8px)'
            }}>
              <div 
                className="settings-modal-card w-full" 
                style={{ 
                  maxWidth: isCrazyGames() ? '560px' : '760px', 
                  borderRadius: '8px', 
                  border: 'none', 
                  boxShadow: 'none',
                  backgroundColor: isDarkMode ? 'rgba(15, 23, 42, 0.8)' : 'var(--cream)',
                  color: isDarkMode ? '#ffffff' : 'var(--ink)',
                  display: 'flex',
                  flexDirection: 'column',
                  maxHeight: '95vh',
                  overflow: 'hidden'
                }}
              >
                 <div 
                  className="settings-modal-header" 
                  style={{ 
                    display: 'flex', 
                    justifyContent: 'space-between', 
                    alignItems: 'center',
                    backgroundColor: 'transparent',
                    borderBottom: 'none',
                    color: isDarkMode ? '#ffffff' : 'var(--ink)',
                    fontFamily: "'Bungee', cursive",
                    fontWeight: 900,
                    textTransform: 'uppercase'
                  }}
                >
                  <span style={{ fontSize: 'var(--settings-title-size)', letterSpacing: '0.05em' }}>GAME SETTINGS</span>
                  <button 
                    onClick={() => setShowSettings(false)} 
                    className="settings-modal-close"
                  >
                    <svg style={{ width: '55%', height: '55%' }} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="18" y1="6" x2="6" y2="18"></line>
                      <line x1="6" y1="6" x2="18" y2="18"></line>
                    </svg>
                  </button>
                </div>
                
                <div className="flex flex-col" style={{ padding: 'var(--settings-body-pad)', gap: 'var(--settings-gap)', minHeight: 0, overflow: 'visible' }}>
                  
                  {/* Two Columns Grid Container */}
                  <div style={{
                    display: 'flex',
                    flexDirection: 'row',
                    flexWrap: 'wrap',
                    gap: '24px',
                    width: '100%',
                    boxSizing: 'border-box'
                  }}>
                    
                    {/* Left Column (Controls & Inputs) */}
                    <div style={{
                      flex: '1 1 240px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 'var(--settings-gap)',
                      minWidth: '240px'
                    }}>
                      {/* Row 1: Control Mode Selector (Hidden on CrazyGames) */}
                      {!isCrazyGames() && (
                        <div className="settings-row-card" style={{
                          backgroundColor: 'transparent',
                          border: 'none',
                          borderRadius: '8px',
                          padding: 0,
                          marginBottom: 0
                        }}>
                          <span className="font-black text-xs uppercase tracking-wide block" style={{ color: isDarkMode ? '#ffffff' : 'var(--ink)', marginBottom: 'var(--settings-row-gap)', fontFamily: "'Bungee', cursive", fontSize: 'var(--settings-label-size)' }}>Batter Input</span>
                          <div className="settings-input-group" style={{
                            display: 'flex',
                            gap: '8px',
                            backgroundColor: 'transparent',
                            border: 'none',
                            borderRadius: '8px',
                            padding: 0
                          }}>
                            {['phone', 'mouse'].map((m) => (
                              <button
                                key={m}
                                onClick={() => {
                                  setControlMode(m);
                                  const localGame = mode === 'duel' ? gameLeftRef.current : gameRef.current;
                                  if (localGame) localGame.setControlMode(m);
                                  setStatusMsg(`Input: ${m.toUpperCase()}`);
                                }}
                                className={`settings-input-btn ${controlMode === m ? 'settings-input-btn-active' : ''}`}
                                style={{
                                  flex: 1,
                                  padding: '10px 16px',
                                  fontFamily: "'Space Grotesk', sans-serif",
                                  fontWeight: 900,
                                  fontSize: 'var(--settings-btn-size)',
                                  textTransform: 'uppercase',
                                  border: 'none',
                                  background: controlMode === m ? 'var(--purple)' : (isDarkMode ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.08)'),
                                  color: controlMode === m ? '#ffffff' : (isDarkMode ? 'rgba(255, 255, 255, 0.7)' : 'var(--ink)'),
                                  cursor: 'pointer',
                                  borderRadius: '8px',
                                  boxShadow: 'none'
                                }}
                              >
                                {m}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Row 2: Sliders FOV & Volume */}
                      <div style={{ display: 'flex', gap: 'var(--settings-gap)' }}>
                        <div className="settings-row-card" style={{
                          flex: 1,
                          backgroundColor: 'transparent',
                          border: 'none',
                          borderRadius: '8px',
                          padding: 0,
                          marginBottom: 0
                        }}>
                          <div className="flex justify-between items-center" style={{ marginBottom: '4px' }}>
                            <span className="font-black text-xs uppercase tracking-wide block" style={{ color: isDarkMode ? '#ffffff' : 'var(--ink)', fontFamily: "'Bungee', cursive", fontSize: 'var(--settings-label-size)' }}>FOV</span>
                            <span className="font-black text-xs font-mono" style={{ color: 'var(--purple)', fontFamily: "'Bungee', cursive", fontSize: 'var(--settings-value-size)' }}>{fov}°</span>
                          </div>
                          <input
                            type="range"
                            min="40"
                            max="110"
                            step="1"
                            value={fov}
                            onChange={(e) => setFov(parseInt(e.target.value))}
                            className="gamey-slider mt-2"
                          />
                        </div>

                        <div className="settings-row-card" style={{
                          flex: 1,
                          backgroundColor: 'transparent',
                          border: 'none',
                          borderRadius: '8px',
                          padding: 0,
                          marginBottom: 0
                        }}>
                          <div className="flex justify-between items-center" style={{ marginBottom: '4px' }}>
                            <span className="font-black text-xs uppercase tracking-wide block" style={{ color: isDarkMode ? '#ffffff' : 'var(--ink)', fontFamily: "'Bungee', cursive", fontSize: 'var(--settings-label-size)' }}>Volume</span>
                          </div>
                          <input
                            type="range"
                            min="0"
                            max="1"
                            step="0.01"
                            value={volume}
                            onChange={(e) => setVolume(parseFloat(e.target.value))}
                            className="gamey-slider mt-2"
                          />
                        </div>
                      </div>

                      {/* Row 3: Show Pitching Line Checkbox */}
                      <div className="settings-row-card" style={{
                        backgroundColor: 'transparent',
                        border: 'none',
                        borderRadius: '8px',
                        padding: 0,
                        marginBottom: 0
                      }}>
                        <label className="flex items-center justify-between cursor-pointer select-none" style={{ margin: 0, width: '100%' }}>
                          <span className="font-black text-xs uppercase tracking-wide" style={{ color: isDarkMode ? '#ffffff' : 'var(--ink)', fontFamily: "'Bungee', cursive", fontSize: 'var(--settings-label-size)' }}>Show Pitching Line</span>
                          <input
                            type="checkbox"
                            checked={showPreviewPath}
                            onChange={(e) => setShowPreviewPath(e.target.checked)}
                            className="accent-[var(--purple)] cursor-pointer"
                            style={{ width: 'var(--settings-checkbox-size)', height: 'var(--settings-checkbox-size)', cursor: 'pointer' }}
                          />
                        </label>
                      </div>

                      {/* Row 4: Graphics Quality Selector (Only shown on Left Column when NOT CrazyGames) */}
                      {!isCrazyGames() && (
                        <div className="settings-row-card" style={{
                          backgroundColor: 'transparent',
                          border: 'none',
                          borderRadius: '8px',
                          padding: 0,
                          marginBottom: 0
                        }}>
                          <span className="font-black text-xs uppercase tracking-wide block text-left" style={{ color: isDarkMode ? '#ffffff' : 'var(--ink)', marginBottom: 'var(--settings-row-gap)', fontFamily: "'Bungee', cursive", fontSize: 'var(--settings-label-size)' }}>Graphics</span>
                          <div className="settings-input-group" style={{
                            display: 'flex',
                            gap: '8px',
                            backgroundColor: 'transparent',
                            border: 'none',
                            borderRadius: '8px',
                            padding: 0
                          }}>
                            {['low', 'high'].map((q) => (
                              <button
                                key={q}
                                onClick={() => setGraphicsQuality(q)}
                                className={`settings-input-btn ${graphicsQuality === q ? 'settings-input-btn-active' : ''}`}
                                style={{
                                  flex: 1,
                                  padding: '10px 16px',
                                  fontFamily: "'Space Grotesk', sans-serif",
                                  fontWeight: 900,
                                  fontSize: 'var(--settings-btn-size)',
                                  textTransform: 'uppercase',
                                  border: 'none',
                                  background: graphicsQuality === q ? 'var(--purple)' : (isDarkMode ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.08)'),
                                  color: graphicsQuality === q ? '#ffffff' : (isDarkMode ? 'rgba(255, 255, 255, 0.7)' : 'var(--ink)'),
                                  cursor: 'pointer',
                                  borderRadius: '8px',
                                  boxShadow: 'none'
                                }}
                              >
                                {q}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      </div>

                    {/* Right Column (Pairing & Feedback & CrazyGames Graphics) */}
                    <div style={{
                      flex: '1 1 240px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 'var(--settings-gap)',
                      minWidth: '240px'
                    }}>
                      {/* Graphics Selector (Positioned on Right Column for CrazyGames) */}
                      {isCrazyGames() && (
                        <div className="settings-row-card" style={{
                          backgroundColor: 'transparent',
                          border: 'none',
                          borderRadius: '8px',
                          padding: 0,
                          marginBottom: 0
                        }}>
                          <span className="font-black text-xs uppercase tracking-wide block text-left" style={{ color: isDarkMode ? '#ffffff' : 'var(--ink)', marginBottom: 'var(--settings-row-gap)', fontFamily: "'Bungee', cursive", fontSize: 'var(--settings-label-size)' }}>Graphics</span>
                          <div className="settings-input-group" style={{
                            display: 'flex',
                            gap: '8px',
                            backgroundColor: 'transparent',
                            border: 'none',
                            borderRadius: '8px',
                            padding: 0
                          }}>
                            {['low', 'high'].map((q) => (
                              <button
                                key={q}
                                onClick={() => setGraphicsQuality(q)}
                                className={`settings-input-btn ${graphicsQuality === q ? 'settings-input-btn-active' : ''}`}
                                style={{
                                  flex: 1,
                                  padding: '10px 16px',
                                  fontFamily: "'Space Grotesk', sans-serif",
                                  fontWeight: 900,
                                  fontSize: 'var(--settings-btn-size)',
                                  textTransform: 'uppercase',
                                  border: 'none',
                                  background: graphicsQuality === q ? 'var(--purple)' : (isDarkMode ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.08)'),
                                  color: graphicsQuality === q ? '#ffffff' : (isDarkMode ? 'rgba(255, 255, 255, 0.7)' : 'var(--ink)'),
                                  cursor: 'pointer',
                                  borderRadius: '8px',
                                  boxShadow: 'none'
                                }}
                              >
                                {q}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Row 4: Phone Controller Pairing (Hidden on CrazyGames) */}
                      {!isCrazyGames() && roomCode && (
                        <div className="settings-row-card" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--settings-row-gap)', border: 'none', backgroundColor: 'transparent', boxShadow: 'none', borderRadius: '8px' }}>
                          <span className="font-black text-xs uppercase tracking-wide block text-left" style={{ color: isDarkMode ? '#ffffff' : 'var(--ink)', margin: 0, fontFamily: "'Bungee', cursive", fontSize: 'var(--settings-label-size)', whiteSpace: 'nowrap' }}>Phone Pairing</span>
                          <div style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '16px',
                            boxSizing: 'border-box'
                          }}>
                            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                              <div style={{ 
                                fontFamily: "'Space Grotesk', sans-serif", 
                                fontSize: 'var(--settings-code-size)', 
                                fontWeight: 900, 
                                color: 'var(--coral)', 
                                backgroundColor: isDarkMode ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.05)', 
                                border: 'none', 
                                borderRadius: '8px', 
                                padding: '10px 14px', 
                                textAlign: 'center', 
                                width: '100%', 
                                boxSizing: 'border-box',
                                boxShadow: 'none'
                              }}>
                                CODE: {roomCode}
                              </div>
                              <span 
                                className="text-[9px] font-mono break-all select-all text-left" 
                                style={{ wordBreak: 'break-all', display: 'block', maxWidth: '320px', color: isDarkMode ? '#94a3b8' : '#475569', fontSize: 'var(--settings-url-size)' }}
                              >
                                {phonePairingUrl.replace(/^https?:\/\//i, '').substring(0, 36) + (phonePairingUrl.length > 36 ? '...' : '')}
                              </span>
                            </div>
                            
                            <div 
                              className="swing-qr-glow-frame flex items-center justify-center p-1 flex-shrink-0" 
                              style={{ 
                                border: 'none', 
                                borderRadius: '8px', 
                                backgroundColor: '#ffffff', 
                                margin: 0,
                                width: 'var(--settings-qr-size)',
                                height: 'var(--settings-qr-size)'
                              }}
                            >
                              <QRCodeCanvas value={phonePairingUrl} size={120} style={{ width: '100%', height: '100%' }} bgColor="#ffffff" fgColor="#000000" />
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Single Send Feedback Button (No Heading) */}
                      <div className="settings-row-card" style={{
                        backgroundColor: 'transparent',
                        border: 'none',
                        borderRadius: '0px',
                        padding: 0,
                        marginBottom: 0
                      }}>
                        <button 
                          onClick={() => {
                            setShowSettings(false);
                            if (onOpenFeedback) onOpenFeedback('feature', 'pause_menu');
                          }} 
                          style={{
                            width: '100%',
                            padding: '8px 16px',
                            fontFamily: "'Bungee', sans-serif",
                            fontWeight: 900,
                            fontSize: 'var(--settings-btn-size)',
                            textTransform: 'uppercase',
                            border: `2px solid ${isDarkMode ? '#ffffff' : 'var(--ink)'}`,
                            background: 'transparent',
                            color: isDarkMode ? '#ffffff' : 'var(--ink)',
                            cursor: 'pointer',
                            borderRadius: '0px',
                            letterSpacing: '0.05em',
                            boxSizing: 'border-box',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            height: '38px',
                            transition: 'background-color 0.15s, color 0.15s'
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.backgroundColor = isDarkMode ? '#ffffff' : '#000000';
                            e.currentTarget.style.color = isDarkMode ? '#000000' : '#ffffff';
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.backgroundColor = 'transparent';
                            e.currentTarget.style.color = isDarkMode ? '#ffffff' : 'var(--ink)';
                          }}
                        >
                          SEND FEEDBACK
                        </button>
                      </div>

                      {/* Row 6: Tutorial Trigger Button (Hidden on CrazyGames) */}
                      {!isCrazyGames() && (
                        <div className="settings-row-card" style={{
                          backgroundColor: 'transparent',
                          border: 'none',
                          borderRadius: '0px',
                          padding: 0,
                          marginBottom: 0,
                          marginTop: 'auto'
                        }}>
                          <button
                            onClick={() => {
                              setTutorialScene(1);
                              setTutorialComplete(false);
                              setHideTutorialDialog(false);
                              setShowSettings(false);
                            }}
                            style={{
                              width: '100%',
                              padding: '8px 16px',
                              fontFamily: "'Bungee', sans-serif",
                              fontWeight: 900,
                              fontSize: 'var(--settings-btn-size)',
                              textTransform: 'uppercase',
                              border: `2px solid ${isDarkMode ? '#ffffff' : 'var(--ink)'}`,
                              background: 'transparent',
                              color: isDarkMode ? '#ffffff' : 'var(--ink)',
                              cursor: 'pointer',
                              borderRadius: '0px',
                              letterSpacing: '0.05em',
                              boxSizing: 'border-box',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              height: '38px',
                              transition: 'background-color 0.15s, color 0.15s'
                            }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.backgroundColor = isDarkMode ? '#ffffff' : '#000000';
                              e.currentTarget.style.color = isDarkMode ? '#000000' : '#ffffff';
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.backgroundColor = 'transparent';
                              e.currentTarget.style.color = isDarkMode ? '#ffffff' : 'var(--ink)';
                            }}
                          >
                            SHOW TUTORIAL
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Exit to Main Lobby Button */}
                  <button
                    onClick={() => {
                      if (onBackToMenu) onBackToMenu();
                      else window.location.reload();
                    }}
                    className="settings-btn-action settings-btn-danger w-full text-center"
                    style={{ 
                      marginTop: 'calc(var(--settings-gap) * 0.4)', 
                      width: '100%', 
                      borderRadius: '8px',
                      border: 'none',
                      boxShadow: 'none',
                      backgroundColor: 'var(--coral)',
                      color: '#ffffff',
                      fontFamily: "'Bungee', cursive",
                      fontWeight: 900,
                      padding: '14px 20px',
                      cursor: 'pointer',
                      fontSize: 'var(--settings-exit-size)'
                    }}
                  >
                    EXIT TO MAIN LOBBY
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Dismissal Flash Overlay (rendered for 3 seconds before scorecard appears) */}
          {isGameOver && !showScorecard && mode !== 'tutorial' && (
            <div style={{
              position: 'fixed',
              inset: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'flex-start',
              paddingTop: '14vh',
              zIndex: 10050,
              pointerEvents: 'none',
              backgroundColor: 'transparent'
            }}>
              <style>{`
                @keyframes flashWicketZoom {
                  0% { transform: scale(0.5); opacity: 0; }
                  15% { transform: scale(1.15); opacity: 1; }
                  30% { transform: scale(1.0); opacity: 1; }
                  100% { transform: scale(1.0); opacity: 1; }
                }
              `}</style>
              <div style={{
                fontFamily: "'Bungee', sans-serif",
                fontSize: '4.5rem',
                color: mode === 'chase' ? '#22c55e' : '#ef4444', // Green text for chase victory, Red text for wicket
                textShadow: '0 6px 0 #000000, 0 12px 24px rgba(0,0,0,0.6)',
                letterSpacing: '0.05em',
                textAlign: 'center',
                whiteSpace: 'pre-line',
                lineHeight: '1.25',
                animation: 'flashWicketZoom 0.5s cubic-bezier(0.175, 0.885, 0.32, 1.275) forwards'
              }}>
                {(() => {
                  if (mode === 'chase') {
                    return 'CHASE COMPLETE!';
                  }
                  const activeGame = gameRef.current;
                  const isEdged = activeGame && (activeGame.hitZone === 'edge' || (activeGame.timingMsg && (activeGame.timingMsg.includes('Edge') || activeGame.timingMsg.includes('Snick'))));
                  
                  if (wicketDetails) {
                    if (wicketDetails.type === 'caught') {
                      return isEdged ? `EDGED & CAUGHT!\n(${wicketDetails.fielder || 'FIELD'})` : `CAUGHT!\n(${wicketDetails.fielder || 'FIELD'})`;
                    }
                    if (wicketDetails.type === 'bowled') {
                      return isEdged ? 'EDGED & BOWLED!' : 'BOWLED!';
                    }
                  }
                  return isEdged ? 'EDGED & OUT!' : 'OUT!';
                })()}
              </div>
            </div>
          )}

          {showScorecard && mode !== 'tutorial' && (
            <div style={{
              position: 'fixed',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 10050,
              pointerEvents: 'auto',
              padding: '16px',
            }}>
              <div style={{
                position: 'relative',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                transform: 'scale(clamp(0.35, min(1, (100vh - 24px) / 470px, (100vw - 24px) / 670px), 1.2))',
                transformOrigin: 'center center',
                transition: 'transform 0.15s ease-out'
              }}>
                <div id="singleplayer-scorecard" style={{
                  display: 'flex',
                  flexDirection: 'row',
                  backgroundColor: '#f7f5f0',
                  backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120' viewBox='0 0 120 120'%3E%3Cpath d='M0 0 L60 30 L0 60 Z' fill='%23e5e1d8' opacity='0.3'/%3E%3Cpath d='M60 30 L120 0 L120 60 Z' fill='%23ffffff' opacity='0.25'/%3E%3Cpath d='M0 60 L60 90 L0 120 Z' fill='%23ffffff' opacity='0.25'/%3E%3Cpath d='M60 90 L120 60 L120 120 Z' fill='%23e5e1d8' opacity='0.3'/%3E%3Cpath d='M60 30 L60 90 L120 60 Z' fill='%23dad5c9' opacity='0.2'/%3E%3Cpath d='M0 60 L60 30 L60 90 Z' fill='%23fbf9f4' opacity='0.3'/%3E%3C/svg%3E")`,
                  border: '12px solid #f7f5f0',
                  boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.82), 0 8px 32px rgba(0, 0, 0, 0.45)',
                  boxSizing: 'border-box',
                  position: 'relative',
                  flexShrink: 0,
                  borderRadius: '0px'
                }}>
                {/* Watermark — placed higher in top border area */}
                <span style={{
                  position: 'absolute',
                  top: '4px',
                  left: '50%',
                  transform: 'translateX(-50%)',
                  fontFamily: "'Baloo 2', sans-serif",
                  fontWeight: '900',
                  color: '#94a3b8',
                  fontSize: '0.72rem',
                  textTransform: 'uppercase',
                  letterSpacing: '0.14em',
                  pointerEvents: 'none',
                  whiteSpace: 'nowrap',
                  zIndex: 10,
                  lineHeight: 1
                }}>
                  SWING SPORTS
                </span>

                {/* Scorecard - LEFT half */}
                <div style={{
                  backgroundColor: 'transparent',
                  color: 'var(--ink)',
                  padding: '20px 20px 16px 20px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  width: '320px',
                  flexShrink: 0,
                  overflow: 'hidden',
                  gap: '8px',
                  boxSizing: 'border-box',
                }}>
                  <h2 style={{
                    fontFamily: "'Bungee', sans-serif",
                    fontSize: '1.4rem',
                    color: '#b91c1c',
                    margin: '6px 0 0 0',
                    textAlign: 'center',
                    lineHeight: 1.1,
                    letterSpacing: '0.02em'
                  }}>
                    {getScoreIdentity(score)}
                  </h2>
 
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', textAlign: 'center' }}>
                    <div style={{ fontFamily: "'Bungee', sans-serif", fontSize: '4.5rem', color: 'var(--ink)', lineHeight: 1 }}>
                      {mode === 'chase' ? (
                        <>
                          {score}<span style={{ fontSize: '3.8rem', color: '#64748b', fontFamily: "'Bungee', sans-serif" }}>/{wickets}</span>
                          <span style={{ fontSize: '1.5rem', color: '#64748b', marginLeft: '6px', fontFamily: "'Space Grotesk', sans-serif" }}>({balls})</span>
                        </>
                      ) : (
                        <>
                          {score}
                          <span style={{ fontSize: '1.5rem', color: '#64748b', marginLeft: '6px', fontFamily: "'Space Grotesk', sans-serif" }}>({balls})</span>
                        </>
                      )}
                    </div>
                    {mode === 'survival' && currentScoreRank !== null && (
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px', margin: '4px 0', position: 'relative' }}>
                        {isNewHighScore && (
                          <div style={{ backgroundColor: 'var(--sun)', color: 'var(--ink)', fontFamily: "'Bungee', sans-serif", fontSize: '0.6rem', padding: '2px 8px', letterSpacing: '0.06em', whiteSpace: 'nowrap', borderRadius: '0px', marginBottom: '2px' }}>
                            NEW HIGH SCORE! 🔥
                          </div>
                        )}
                        <div style={{ fontFamily: "'Bungee', sans-serif", fontSize: '1.5rem', color: 'var(--ink)', letterSpacing: '0.04em', textAlign: 'center', lineHeight: 1.2 }}>
                          RANK: <span style={{ color: 'var(--purple)', fontSize: '1.9rem' }}>#{currentScoreRank}</span>
                        </div>
                      </div>
                    )}
                  </div>
 
                  {/* Action Buttons Group with uniform 8px gap */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', textAlign: 'center', width: '100%' }}>
                    <p style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: '0.75rem', fontWeight: '900', color: '#64748b', margin: '0 auto 2px auto', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                      CAN YOUR FRIENDS BEAT IT?
                    </p>
                    <button onClick={handleShareScore} style={{
                      padding: '10px 12px',
                      fontSize: '0.9rem',
                      fontFamily: "'Bungee', sans-serif",
                      letterSpacing: '0.04em',
                      width: '100%',
                      backgroundColor: '#38bdf8',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: '0px',
                      boxShadow: 'none',
                      cursor: 'pointer',
                      margin: 0
                    }}>
                      {shareSuccess ? 'COPIED!' : 'CHALLENGE A FRIEND'}
                    </button>
                    {(mode === 'survival' || mode === 'chase') && (
                      <>
                        {leaderboardStatus === 'submitting' && <div style={{ textAlign: 'center', fontSize: '0.75rem', fontWeight: '700', color: '#64748b', fontFamily: "'Space Grotesk', sans-serif" }}>Saving highscore...</div>}
                        {leaderboardStatus === 'error' && <div style={{ fontSize: '0.75rem', fontWeight: '700', color: '#e11d48', textAlign: 'center', padding: '4px', backgroundColor: '#fff1f2', fontFamily: "'Space Grotesk', sans-serif" }}>{leaderboardError}</div>}
                      </>
                    )}
                    <button onClick={resetGame} style={{
                      padding: '10px 12px',
                      fontSize: '0.9rem',
                      fontFamily: "'Bungee', sans-serif",
                      letterSpacing: '0.04em',
                      width: '100%',
                      backgroundColor: '#22c55e',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: '0px',
                      boxShadow: 'none',
                      cursor: 'pointer',
                      margin: 0
                    }}>
                      PLAY AGAIN
                    </button>
                    <button 
                      onClick={() => downloadScorecard('singleplayer-scorecard', `scorecard_single_${score}_runs.png`)} 
                      style={{
                        padding: '10px 12px',
                        fontSize: '0.9rem',
                        fontFamily: "'Bungee', sans-serif",
                        letterSpacing: '0.04em',
                        backgroundColor: '#eab308',
                        color: '#ffffff',
                        width: '100%',
                        border: 'none',
                        borderRadius: '0px',
                        boxShadow: 'none',
                        cursor: 'pointer',
                        margin: 0
                      }}
                    >
                      DOWNLOAD SCORECARD
                    </button>
                  </div>
                </div>
 
                {/* RIGHT Column */}
                <div style={{
                  backgroundColor: 'transparent',
                  color: 'var(--ink)',
                  padding: '20px 20px 16px 20px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  width: '320px',
                  flexShrink: 0,
                  overflow: 'hidden',
                  boxSizing: 'border-box',
                  gap: '6px',
                }}>
                  <h2 style={{
                    fontFamily: "'Bungee', sans-serif",
                    fontSize: '1.1rem',
                    color: mode === 'chase' ? '#22c55e' : '#475569',
                    margin: '6px 0 0 0',
                    textAlign: 'center',
                    textTransform: 'uppercase',
                    letterSpacing: '0.02em',
                    lineHeight: 1.1,
                    width: '100%',
                    boxSizing: 'border-box'
                  }}>
                    {mode === 'chase' ? 'CHASE COMPLETE!' : (wicketDetails ? (wicketDetails.type === 'caught' ? `CAUGHT (${wicketDetails.fielder || 'FIELD'})` : 'BOWLED!') : 'OUT')}
                  </h2>
 
                  {/* SVG Run Progression Chart */}
                  {(() => {
                    let cumulative = 0;
                    const points = [0];
                    runsLog.forEach(r => {
                      if (typeof r === 'number') cumulative += r;
                      points.push(cumulative);
                    });
 
                    const width = 280;
                    const height = 120;
                    const paddingLeft = 32;
                    const paddingRight = 8;
                    const paddingTop = 8;
                    const paddingBottom = 24;
 
                    const chartWidth = width - paddingLeft - paddingRight;
                    const chartHeight = height - paddingTop - paddingBottom;
 
                    const maxVal = Math.max(...points, 1);
                    let yStep = 2;
                    if (maxVal <= 4) yStep = 1;
                    else if (maxVal <= 8) yStep = 2;
                    else if (maxVal <= 20) yStep = 5;
                    else if (maxVal <= 40) yStep = 10;
                    else yStep = Math.ceil(maxVal / 40) * 10;
                    
                    const yMax = yStep * 4;
                    
                    const yTicks = [];
                    for (let val = 0; val <= yMax; val += yStep) {
                      yTicks.push(val);
                    }
 
                    const totalBalls = points.length - 1;
                    const xMax = Math.max(1, totalBalls);
                    const xTicks = [];
                    const tickStep = Math.max(1, Math.round(xMax / 5));
                    for (let val = 0; val <= xMax; val += tickStep) {
                      xTicks.push(val);
                    }
                    if (!xTicks.includes(xMax)) {
                      xTicks.push(xMax);
                    }
 
                    const coords = points.map((val, idx) => {
                      const x = paddingLeft + (idx / xMax) * chartWidth;
                      const y = paddingTop + chartHeight - (val / yMax) * chartHeight;
                      return { x, y };
                    });
 
                    let pathD = '';
                    if (coords.length > 0) {
                      pathD = `M ${coords[0].x} ${coords[0].y} ` + coords.slice(1).map(c => `L ${c.x} ${c.y}`).join(' ');
                    }
 
                    return (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', width: '100%', alignItems: 'center' }}>
                        <span style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: '0.72rem', fontWeight: '900', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.08em', alignSelf: 'flex-start' }}>
                          Runs Progression
                        </span>
                        <div style={{ width: `${width}px`, height: `${height}px`, backgroundColor: '#f4f4f4', border: '1px solid #d1d5db', position: 'relative', borderRadius: '0px', overflow: 'hidden' }}>
                          <svg width={width} height={height}>
                            {/* Horizontal Gridlines & Y Labels */}
                            {yTicks.map(val => {
                              const y = paddingTop + chartHeight - (val / yMax) * chartHeight;
                              return (
                                <g key={`y-${val}`}>
                                  <line x1={paddingLeft} y1={y} x2={paddingLeft + chartWidth} y2={y} stroke="#e5e7eb" strokeWidth="1" />
                                  <text x={paddingLeft - 5} y={y + 3} fontFamily="'Space Grotesk', sans-serif" fontSize="8" fontWeight="700" textAnchor="end" fill="#6b7280">{val}</text>
                                </g>
                              );
                            })}
 
                            {/* Vertical Gridlines & X Labels */}
                            {xTicks.map(val => {
                              const x = paddingLeft + (val / xMax) * chartWidth;
                              return (
                                <g key={`x-${val}`}>
                                  <line x1={x} y1={paddingTop} x2={x} y2={paddingTop + chartHeight} stroke="#e5e7eb" strokeWidth="1" />
                                  <text x={x} y={paddingTop + chartHeight + 10} fontFamily="'Space Grotesk', sans-serif" fontSize="8" fontWeight="700" textAnchor="middle" fill="#6b7280">{val}</text>
                                </g>
                              );
                            })}
 
                            {/* Y Axis Label */}
                            <text transform={`rotate(-90, 9, ${paddingTop + chartHeight / 2})`} x="9" y={paddingTop + chartHeight / 2} fontFamily="'Space Grotesk', sans-serif" fontSize="8.5" fontWeight="900" textAnchor="middle" fill="#374151">Runs</text>
 
                            {/* X Axis Label */}
                            <text x={paddingLeft + chartWidth / 2} y={height - 3} fontFamily="'Space Grotesk', sans-serif" fontSize="8.5" fontWeight="900" textAnchor="middle" fill="#374151">Balls Faced</text>
 
                            {/* The Progression Path Line */}
                            {pathD && <path d={pathD} fill="none" stroke="#dc2626" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />}
 
                            {/* Markers (4, 6, W) */}
                            {coords.map((coord, idx) => {
                              if (idx === 0) return null;
                              const outcome = runsLog[idx - 1];
                              if (outcome === 4 || outcome === 6 || outcome === 'W') {
                                const isW = outcome === 'W';
                                const bgColor = isW ? '#ef4444' : (outcome === 6 ? '#8b5cf6' : '#0ea5e9');
                                return (
                                  <g key={`opp-marker-${idx}`}>
                                    <circle cx={coord.x} cy={coord.y} r="5.5" fill={bgColor} />
                                    <text x={coord.x} y={coord.y + 2} fontFamily="'Space Grotesk', sans-serif" fontSize="6" fontWeight="900" textAnchor="middle" fill="#ffffff">{outcome}</text>
                                  </g>
                                );
                              }
                              return null;
                            })}
                          </svg>
                        </div>
                      </div>
                    );
                  })()}
 
                  {/* Runs Statistics Rows */}
                  <div style={{
                    display: 'flex',
                    flexDirection: 'column',
                    width: '280px',
                    margin: '2px 0 0 0',
                    boxSizing: 'border-box',
                    gap: '4px'
                  }}>
                    {[
                      { label: "4's", value: runsLog.filter(x => x === 4).length },
                      { label: "6's", value: runsLog.filter(x => x === 6).length },
                      { label: "Run Rate", value: balls > 0 ? ((score / balls) * 6).toFixed(2) : '0.00' },
                      { label: "Strike Rate", value: balls > 0 ? ((score / balls) * 100).toFixed(1) : '0.0' },
                      ...(mode !== 'survival' ? [{ label: "Wickets", value: wickets }] : []),
                    ].map((row) => (
                      <div key={row.label} style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        fontFamily: "'Space Grotesk', sans-serif",
                      }}>
                        <span style={{
                          fontWeight: '700',
                          fontSize: '0.85rem',
                          color: '#64748b',
                          textTransform: 'uppercase',
                          letterSpacing: '0.04em'
                        }}>
                          {row.label}
                        </span>
                        <span style={{
                          fontFamily: "'Bungee', sans-serif",
                          fontSize: '1.15rem',
                          color: 'var(--ink)'
                        }}>
                          {row.value}
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* EXIT Button */}
                  <button
                    onClick={onBackToMenu}
                    style={{
                      width: '100%',
                      padding: '10px 12px',
                      fontSize: '0.9rem',
                      fontFamily: "'Bungee', sans-serif",
                      letterSpacing: '0.04em',
                      backgroundColor: '#f43f5e',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: '0px',
                      boxShadow: 'none',
                      cursor: 'pointer',
                      margin: 0
                    }}
                  >
                    EXIT TO MENU
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
        </>,
        document.body
      )}

    </div>
  );
}

export default GameScreen;

