import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://rcyfgermjpamicfsntvp.supabase.co';
const supabaseAnonKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJjeWZnZXJtanBhbWljZnNudHZwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODExODQzNTAsImV4cCI6MjA5Njc2MDM1MH0.eeDEKE2ZSXWwJcUr9F0p7SrIBnnR3x5MZWxSRAbIco4';

const supabase = createClient(supabaseUrl, supabaseAnonKey);

async function check() {
  console.log("Checking RPC get_monthly_leaderboard...");
  try {
    const { data, error } = await supabase.rpc('get_monthly_leaderboard', {
      month_date: new Date(2026, 5, 1).toISOString()
    });
    console.log("get_monthly_leaderboard data:", data, "error:", error);
  } catch(e) {
    console.error(e);
  }

  console.log("\nChecking from('scores')...");
  try {
    const { data, error } = await supabase.from('scores').select('*').limit(2);
    console.log("scores table query:", data, "error:", error);
  } catch(e) {
    console.error(e);
  }

  console.log("\nChecking from('leaderboard')...");
  try {
    const { data, error } = await supabase.from('leaderboard').select('*').limit(2);
    console.log("leaderboard table query:", data, "error:", error);
  } catch(e) {
    console.error(e);
  }
}

check();
