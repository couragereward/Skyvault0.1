export function isPublicDemoMode(): boolean {
  const configured = process.env.PUBLIC_DEMO_MODE?.trim().toLowerCase();
  if (configured === 'true') return true;
  if (configured === 'false') return false;
  // Both SUPABASE_URL and SUPABASE_SECRET_KEY must be set for Supabase persistence
  const hasSupabaseConfig = Boolean(
    process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_SECRET_KEY?.trim()
  );
  return (
    process.env.NODE_ENV === 'production' &&
    (process.env.VERCEL === '1' || !hasSupabaseConfig)
  );
}
