# Deploying Sky Vault to Vercel

This guide covers deploying Sky Vault to Vercel with both:
1. **Public Read-Only Demo** (no database required)
2. **Persistent Production** (with Supabase database)

## Option 1: Public Read-Only Demo (No Database)

This is the easiest way to get started and requires no additional configuration.

### Deployment Steps:

1. **Push your code to GitHub**
   ```bash
   git add .
   git commit -m "Remove demo account message"
   git push origin main
   ```

2. **Import to Vercel**
   - Go to [vercel.com](https://vercel.com) and sign in
   - Click "Add New Project"
   - Import your GitHub repository
   - Vercel will auto-detect the project as a Vite application

3. **Deploy**
   - Click "Deploy"
   - Your app will be live at `https://your-app.vercel.app`

4. **What Works in Demo Mode**
   - Read-only access to demo data
   - Browser-based navigation
   - View existing cloud accounts and files
   - No account creation or modifications
   - All POST/PUT/PATCH/DELETE endpoints are disabled

5. **Demo Login Credentials**
   - Email: `adaeze.okonkwo@example.com`
   - Password: `skyvault-demo`

## Option 2: Persistent Production (With Supabase)

This provides full functionality with persistent data storage.

### Prerequisites

- A [Supabase account](https://supabase.com)
- A GitHub repository with your code

### Step 1: Set Up Supabase Database

1. **Create a Supabase Project**
   - Go to https://supabase.com
   - Create a new project (free tier is sufficient)
   - Wait for the project to be ready (~2-3 minutes)

2. **Get Your Credentials**
   - Go to Project Settings (gear icon)
   - Navigate to "API" section
   - Copy:
     - **Project URL** (e.g., `https://your-project.supabase.co`)
     - **service_role** key (server-side only, keep secret!)

3. **Create the Database Schema**
   - Go to your project's SQL Editor
   - Copy the contents of `supabase/app-managed-schema.sql`
   - Run the SQL commands to create tables and functions

4. **Verify the Setup**
   - Check that tables are created:
     - `skyvault_app_users`
     - `skyvault_app_sessions`
     - `skyvault_app_state`

### Step 2: Configure Environment Variables in Vercel

1. **Go to Vercel Dashboard**
   - Navigate to your project
   - Go to "Settings" → "Environment Variables"

2. **Add Required Variables**

| Variable Name | Value | Environment |
|--------------|-------|-------------|
| `SUPABASE_URL` | `https://your-project.supabase.co` | Production, Preview, Development |
| `SUPABASE_SECRET_KEY` | Your service_role key from Supabase | Production, Preview, Development |
| `ENCRYPTION_KEY` | 32-byte hex or base64 key (see below) | Production, Preview, Development |
| `PUBLIC_DEMO_MODE` | `false` | Production, Preview, Development |
| `APP_URL` | `https://your-app.vercel.app` | Production, Preview, Development |
| `NODE_ENV` | `production` | Production, Preview, Development |

3. **Generate an Encryption Key**

Run this command to generate a secure encryption key:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Or use a 64-character hex string:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### Step 3: Deploy

1. **Commit and Push Changes**
   ```bash
   git add .
   git commit -m "Configure for Supabase persistence"
   git push origin main
   ```

2. **Deploy in Vercel**
   - Vercel will auto-deploy your latest commit
   - Check the deployment logs for any errors

3. **Verify Deployment**
   - Visit your app URL
   - Try creating a new account
   - Verify data persists after page refresh

## Environment Variable Details

### Required Variables

- **SUPABASE_URL**: Your Supabase project URL (from API settings)
- **SUPABASE_SECRET_KEY**: Your Supabase service_role key (NOT the anon key!)
- **ENCRYPTION_KEY**: 32-byte key for encrypting cloud storage credentials (generate with `crypto.randomBytes(32).toString('base64')`)
- **PUBLIC_DEMO_MODE**: Set to `false` for production with Supabase

### Optional Variables

- **APP_URL**: Your deployed app URL (Vercel auto-detects, but set explicitly for production)
- **GEMINI_API_KEY**: For AI chat features (optional)
- **RESEND_API_KEY**: For email functionality (optional, for password resets)
- **EMAIL_FROM**: Email address for system emails

## Testing Your Deployment

### 1. Test Account Registration
1. Go to your deployed app
2. Click "Create Account"
3. Fill in your details
4. Verify you can sign in

### 2. Test Data Persistence
1. Create an account
2. Add a simulated cloud storage account
3. Refresh the page
4. Verify your data is still there

### 3. Test Admin Setup (First-Time Only)
1. If this is a fresh deployment, the first account created will be the admin
2. After creating your account, you'll have admin access
3. Visit the admin panel to configure system settings

## Troubleshooting

### "SUPABASE_URL and SUPABASE_SECRET_KEY are required in production"
- Ensure both environment variables are set in Vercel
- Check that the service_role key is being used (not the anon key)
- Restart your deployment after adding variables

### "Failed to persist Supabase state"
- Verify the `skyvault_app_state` table exists in Supabase
- Check that service_role has INSERT/UPDATE permissions on the table
- Run the SQL from `app-managed-schema.sql` again if needed

### "ENCRYPTION_KEY is required in production"
- Generate a new key: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`
- Add it as the `ENCRYPTION_KEY` environment variable
- Never use the same key for multiple deployments

### Deployment Fails with Build Errors
- Ensure all dependencies are in `package.json`
- Check that the build command is correct (`npm run build`)
- Verify TypeScript is properly configured

## Maintaining Your Deployment

### Backing Up Supabase Data
- Use Supabase's built-in backup features
- Or export data via the SQL Editor: `SELECT * FROM skyvault_app_state`

### Updating Your App
1. Make changes locally
2. Commit and push to GitHub
3. Vercel auto-deploys the latest commit
4. Monitor deployment logs for errors

### Rotating Encryption Keys
1. Generate a new key
2. Update `ENCRYPTION_KEY` environment variable
3. Note the change in your deployment notes
4. All existing encrypted credentials will need to be re-entered

## Support

For issues or questions:
- Check the Supabase documentation: https://supabase.com/docs
- Review the main docs: `docs/SETUP_AND_INTEGRATIONS.md`
- Check your Vercel deployment logs
- Verify all environment variables are set correctly
