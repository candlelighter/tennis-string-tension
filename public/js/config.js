/**
 * Public configuration for StringPulse Google Drive Cloud Sync.
 *
 * To enable one-click "Sign in with Google" for all visitors on your GitHub Pages site:
 * 1. Create a Web OAuth 2.0 Client ID in Google Cloud Console (APIs & Services -> Credentials).
 * 2. Enable the "Google Drive API" in that Google Cloud project.
 * 3. Add your GitHub Pages origin (e.g. https://candlelighter.github.io) and
 *    http://127.0.0.1:3000 to Authorized JavaScript origins.
 * 4. Paste your Client ID below (it is a public identifier, never a secret).
 *
 * Users can also configure or override a Client ID directly in the app's Cloud Sync dialog.
 */
export const DEFAULT_GOOGLE_CLIENT_ID = '1096279685424-add9k0dfsficbod8qqbhnlka9741d8e6.apps.googleusercontent.com';
export const DEFAULT_DRIVE_FOLDER_NAME = 'tennis_string_tension';
export const DRIVE_FILES = {
  rackets: 'rackets.json',
  strings: 'strings.json',
  measurements: 'measurements.json',
};
