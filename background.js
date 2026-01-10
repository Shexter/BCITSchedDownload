/**
 * Background service worker for handling OAuth
 * chrome.identity API is only available in background/service worker context
 */

// Listen for messages from content scripts
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'getRedirectURI') {
    try {
      let redirectURI = chrome.identity.getRedirectURL();
      const extensionId = chrome.runtime.id;
      
      // Normalize redirect URI - ensure it's just the base URL with trailing slash
      // Remove any query parameters or path components that might cause mismatch
      try {
        const url = new URL(redirectURI);
        redirectURI = `${url.origin}/`;
      } catch (e) {
        // If URL parsing fails, try regex extraction
        const match = redirectURI.match(/^(https:\/\/[^\/]+\.chromiumapp\.org)\/?/);
        if (match) {
          redirectURI = `${match[1]}/`;
        }
      }
      
      // Log redirect URI and extension ID for OAuth setup debugging
      console.log('='.repeat(50));
      console.log('[BCIT Exporter] Extension ID:', extensionId);
      console.log('[BCIT Exporter] Redirect URI (normalized):', redirectURI);
      console.log('[BCIT Exporter] Add this EXACT URI to Google Cloud Console');
      console.log('[BCIT Exporter] Go to: APIs & Services > Credentials > OAuth 2.0 Client ID');
      console.log('[BCIT Exporter] Under "Authorized redirect URIs", add:', redirectURI);
      console.log('[BCIT Exporter] IMPORTANT: The URI must match exactly (including trailing slash)');
      console.log('='.repeat(50));
      
      sendResponse({ success: true, redirectURI: redirectURI });
    } catch (error) {
      sendResponse({ success: false, error: error.message });
    }
    return true; // Indicates we will send a response asynchronously
  }
  
  if (request.action === 'launchAuthFlow') {
    chrome.identity.launchWebAuthFlow(
      {
        url: request.authURL,
        interactive: true
      },
      (responseUrl) => {
        if (chrome.runtime.lastError) {
          const error = chrome.runtime.lastError.message;
          // Check for user cancellation - Chrome returns specific error codes
          if (error.includes('OAuth2') || 
              error.includes('canceled') || 
              error.includes('denied') ||
              error.includes('user_cancelled') ||
              error.includes('access_denied')) {
            sendResponse({ 
              success: false, 
              error: 'The user did not approve access' 
            });
          } else {
            sendResponse({ 
              success: false, 
              error: error 
            });
          }
          return;
        }

        if (!responseUrl) {
          sendResponse({ 
            success: false, 
            error: 'No response URL received. The user may have cancelled the authentication.' 
          });
          return;
        }

        // Check if the response contains an error
        if (responseUrl.includes('error=')) {
          const urlParams = new URLSearchParams(responseUrl.split('#')[1] || responseUrl.split('?')[1]);
          const error = urlParams.get('error');
          const errorDescription = urlParams.get('error_description') || error;
          
          if (error === 'access_denied' || error === 'user_cancelled') {
            sendResponse({ 
              success: false, 
              error: 'The user did not approve access' 
            });
          } else {
            sendResponse({ 
              success: false, 
              error: errorDescription || 'Authentication failed' 
            });
          }
          return;
        }

        // Extract token from response URL
        // Format: redirect_uri#access_token=TOKEN&token_type=Bearer&expires_in=3600
        const fragment = responseUrl.split('#')[1];
        if (!fragment) {
          sendResponse({ 
            success: false, 
            error: 'No access token in response URL' 
          });
          return;
        }

        const urlParams = new URLSearchParams(fragment);
        const token = urlParams.get('access_token');

        if (!token) {
          sendResponse({ 
            success: false, 
            error: 'No access token in response' 
          });
          return;
        }

        sendResponse({ success: true, token: token });
      }
    );
    return true; // Indicates we will send a response asynchronously
  }
  
  return false;
});

