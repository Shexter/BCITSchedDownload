# Google OAuth Setup Guide

This extension requires a Google OAuth 2.0 Client ID to enable the "Add to Google Calendar" feature.

## Prerequisites

- A Google Cloud Platform (GCP) account
- Access to the Google Cloud Console

## Setup Steps

### 1. Create a Google Cloud Project

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a new project or select an existing one
3. Note your project ID

### 2. Enable Google Calendar API

1. In the Google Cloud Console, navigate to **APIs & Services** > **Library**
2. Search for "Google Calendar API"
3. Click on it and press **Enable**

### 3. Configure OAuth Consent Screen

1. Navigate to **APIs & Services** > **OAuth consent screen**
2. Choose **External** user type (unless you have a Google Workspace)
3. Fill in the required information:
   - App name: "myBCIT Schedule Exporter"
   - User support email: Your email
   - Developer contact information: Your email
4. Add scopes:
   - `https://www.googleapis.com/auth/calendar.events`
   - *(Note: If you don't see it in the table, paste this full URL into the "Manually add scopes" box)*
5. Save and continue through the remaining steps

### 4. Create OAuth 2.0 Credentials

1. Navigate to **APIs & Services** > **Credentials**
2. Click **Create Credentials** > **OAuth client ID**
3. Choose **Chrome App** as the application type
4. Enter a name (e.g., "BCIT Schedule Exporter")
5. Click **Create**
6. **Copy the Client ID** (you'll need this)

### 5. Configure the Extension

1. Open `google-calendar.js`
2. Find the line: `const GOOGLE_CLIENT_ID = 'YOUR_CLIENT_ID_HERE';`
3. Replace `YOUR_CLIENT_ID_HERE` with your actual Client ID from step 4
4. Save the file

### 6. Get Your Extension ID

1. Load the extension in Chrome (Developer mode)
2. Go to `chrome://extensions/`
3. Find your extension and copy the **Extension ID**

### 7. Configure Redirect URI

1. Go back to Google Cloud Console > **Credentials**
2. Click on your OAuth 2.0 Client ID
3. Under **Authorized redirect URIs**, add:
   ```
   https://<YOUR_EXTENSION_ID>.chromiumapp.org/
   ```
   Replace `<YOUR_EXTENSION_ID>` with your actual extension ID from step 6
4. Save

## Testing

1. Reload the extension in Chrome
2. Navigate to a BCIT schedule page
3. Click "Add to Google Calendar"
4. You should be prompted to sign in with Google
5. After authorization, events should be added to your calendar

## Troubleshooting

### "Invalid client" error
- Verify the Client ID is correct in `google-calendar.js`
- Ensure the redirect URI matches your extension ID exactly

### "Access blocked" error
- Check that the OAuth consent screen is published (if required)
- Verify the scope `calendar.events` is added to the consent screen

### Events not appearing
- Check the browser console for errors
- Verify the Google Calendar API is enabled in your GCP project
- Ensure you granted calendar permissions during OAuth

## Security Notes

- **Never commit your Client ID to public repositories** if it's sensitive
- The extension only requests the minimum scope: `calendar.events`
- Tokens are stored locally in `chrome.storage.local`
- Users can disconnect at any time (token is revoked)

## Production Checklist

Before submitting to Chrome Web Store:

- [ ] OAuth consent screen is configured
- [ ] Client ID is set in `google-calendar.js`
- [ ] Redirect URI matches extension ID
- [ ] Google Calendar API is enabled
- [ ] Privacy policy URL is set (if required by Google)
- [ ] Test OAuth flow end-to-end
- [ ] Verify `.ics` export still works


