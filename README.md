## Resource Translator

Send selected editor text to your API as a resource with Norwegian and English translations.

### Features
- Context menu command: **Send Selection to Resource API** (only shows when text is selected).
- Prompts for Norwegian (`no`) and English (`en`) translations.
- Payload includes optional file/selection metadata.
- Configurable endpoint and bearer token.

### Usage
- Highlight text in an editor.
- Right-click → **Send Selection to Resource API**.
- Provide translations when prompted.
- Success or errors are shown in notifications and the **Resource Translator** output channel.

### Settings
- `resourceTranslator.apiEndpoint` (string, required): HTTP endpoint to POST to.
- `resourceTranslator.apiToken` (string, optional): Adds `Authorization: Bearer <token>` when set.
- `resourceTranslator.includeMetadata` (boolean): Include file path and selection range metadata.
- `resourceTranslator.allowInsecureCertificates` (boolean): Disable TLS verification (self-signed/dev only).

### Command
- `jht-resource-generator.createResource`: Sends the current selection to the configured API.

### Development
- Build: `npm run compile`
- Watch: `npm run watch`
- Test: `npm test`
