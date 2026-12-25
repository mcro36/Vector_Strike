import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
    console.error("Supabase credentials missing. Check your .env file.");
}

// The fallback lets screens that do not use the database, such as the battle, run without credentials.
export const supabase = createClient(supabaseUrl || 'http://localhost:54321', supabaseAnonKey || 'missing');
