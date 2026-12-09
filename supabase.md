# Supabase Configuration
# Copy this file to .env and fill in your actual Supabase credentials

SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SECRET_KEY=your-supabase-service-role-key-here

# Encryption Key (32-byte base64 for encrypting credentials)
# Generate with: node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
ENCRYPTION_KEY=your-encryption-key-here
ENCRYPTION_KEY_VERSION=v1

# Deployment Mode
PUBLIC_DEMO_MODE=false

# App URL
APP_URL=http://localhost:3000

# Optional: Gemini AI
GEMINI_API_KEY=

# Optional: Email (for password reset functionality)
RESEND_API_KEY=
EMAIL_FROM=
