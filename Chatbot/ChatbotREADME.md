# Floating AI Chatbot Assistant (v2.1)

A floating, browser-wide AI assistant powered by Google Gemini (or any OpenAI-compatible API). It gives you instant access to chat, drag-to-select screenshot analysis, clipboard image pasting, automatic model fallback, and a clean settings interface on any standard webpage.

---

## Quick Start

1. **Open the Chatbot:** Click the floating blue **💬** button in the bottom-right corner of any webpage.
2. **Add Your API Key:** Click the **⚙️** (Settings) icon in the chat header, paste your Google AI Studio API key into the **API Key** field, and click **Save**.
3. **Start Chatting:** Type a message and press **Enter** (or click **Send**).

---

## Core Features

### 1. Drag-to-Select Region Snipping (`✂️`)
Analyze any specific math problem, diagram, code block, or image on a webpage without sending the entire screen.
* Click the **✂️** icon next to the message input box.
* The screen dims slightly—click and drag a rectangle over the area you want to capture, then release the mouse button.
* Press **`ESC`** at any time to cancel a snip.
* The chat window returns immediately with a live loading spinner while the cropped image processes in the background.
* If you press **Enter** before the crop finishes, your message automatically queues and sends the moment the image attaches.

<img src="blob:chrome-untrusted://media-app/adc92678-54ed-481c-bb45-6e03c30ad42a" alt="Screenshot 2026-12-23 8.09.45 PM.png"/><img width="1916" height="1179" alt="image" src="https://github.com/user-attachments/assets/7ca70f43-b93a-425d-a4b1-1f0b58179ac1" />

### 2. Automatic `lab()` / `oklch()` CSS Color Sanitization
Modern websites styled with `lab()`, `lch()`, `oklab()`, `oklch()`, or `color-mix()` CSS color functions normally break browser screenshot libraries. Before capturing a DOM snapshot, v2.1 automatically converts those color functions into standard `rgba()` values inside a temporary hidden clone—keeping the live webpage completely untouched.

### 3. Clipboard Image Support (`Ctrl + V`)
* **Paste Into Chat:** While the chat window is open, press **`Ctrl + V`** to attach any image currently in your device's clipboard.
* **Copy Snips to Device Clipboard:** When enabled in Settings (ON by default), every region you snip with **✂️** is also saved directly to your device clipboard as a PNG, so you can paste it into other apps.

### 4. Automatic Model Fallback Chain
If your primary model hits a rate limit (`429`), server overload (`503`), temporary server error (`500`), missing/unavailable model (`404`), or times out after **60 seconds**, the assistant automatically retries your exact prompt (including any attached screenshot) with the next model in your priority list.
* Each bot reply displays a small badge (e.g., `⚡ gemini-4-hydrogen`) showing which model answered.
* If a model fails, the full raw error response from the server is shown in a scrollable log box so you always know exactly what happened.
* Open-weight `gemma-*` models automatically omit the `system` role to prevent API role compatibility errors.

---

## Settings Guide (`⚙️`)

The **Settings** panel uses a pinned header (**Reset Defaults**) and pinned footer (**Cancel** / **Save**), with frequently used options at the top and advanced options pushed below.

<img src="blob:chrome-untrusted://media-app/9495f73b-d415-4560-a210-3826a8586196" alt="chatbot settings 1.png"/><img width="537" height="773" alt="image" src="https://github.com/user-attachments/assets/cfc397be-664e-4f49-9826-d4fbb691fcc4" />
<img src="blob:chrome-untrusted://media-app/3d5d275c-9a40-4bb3-a7c9-141982b2c158" alt="chatbot settings 2.png"/><img width="537" height="773" alt="image" src="https://github.com/user-attachments/assets/f83708d9-4615-4b54-a6b4-f818ba67b1ad" />

### Model Fallback Priority
* **Reorder Models:** Drag any row using the **`⋮⋮`** handle, or click **`↑`** / **`↓`** to change priority order. The **`#1 Primary`** model always runs first.
* **Add a Model:** Select a model from the **Quick pick** dropdown or type any custom Model ID into the text box, then click **`+ Add`**.
* **Remove a Model:** Click **`✕`** on any row (at least one model must remain in the list).
* **Reset Defaults:** Click **Reset Defaults** in the top-right corner of Settings to restore the built-in priority list:
  1. `gemini-4-hydrogen`
  2. `gemini-3-flash-preview`
  3. `gemini-3.1-flash-lite-preview`
  4. `gemini-2.5-flash`
  5. `gemini-2.5-flash-lite`
  6. `gemini-3.1-pro-preview`
  7. `gemma-3-27b-it`

### Screenshot Capture Method
Switch how the **✂️** button captures images depending on the website you are visiting:
* **DOM Render (Default):** One-click capture using `html2canvas-pro` with automatic `lab()`/`oklch()` color conversion and CORS-safe image pre-fetching.
* **Native Tab/Screen Capture:** Uses Chrome's built-in screen picker (`getDisplayMedia`) to grab the live GPU-rendered pixels of your tab. Useful on heavily restricted sites, videos, or complex canvases.
* **Clipboard Only:** Disables in-page capture so you can take a screenshot with your OS shortcut (e.g., `Win + Shift + S`) and paste it into the chat with **`Ctrl + V`**.

### Snipping Toggles
* **Copy snipped image to device clipboard (`Ctrl+V` anywhere):** Automatically copies every snipped PNG to your system clipboard.
* **Auto-send screenshot immediately after snipping:** Skips the preview step and sends your snipped region to the AI the moment you release the mouse button.

### Advanced Settings (Scroll Down)
* **API Endpoint:** Defaults to Google's OpenAI-compatible endpoint (`https://generativelanguage.googleapis.com/v1beta/openai/chat/completions`), but can be pointed at other OpenAI-compatible providers.
* **System Prompt:** Customizes the assistant's default instructions and behavior across all conversations.

---

## Header Actions
| Icon | Action |
| :--- | :--- |
| **`🗑️`** | Clears the current conversation history and removes any pending image attachment. |
| **`⚙️`** | Opens the Settings panel. |
| **`✖`** | Minimizes the chat window back to the floating **💬** button. |

---

## Troubleshooting & Notes
* **Cross-Origin Image Popups:** When using **DOM Render** on sites that load images from external domains, Tampermonkey may ask for permission to connect to those domains so the script can bypass CORS and avoid blank/checkerboard thumbnails. You can allow this per script in Tampermonkey's **Settings → XHR Security → User domain whitelist** by adding `*`, or switch to **Native Tab/Screen Capture**.
* **Browser-Restricted Pages:** Chrome blocks all userscripts on internal browser URLs (such as `chrome://` pages, the New Tab page, and the Chrome Web Store).
* **60-Second Timeout:** Reasoning models (such as Gemini 3 / 3.1 / 4) may take extra time to think before responding; v2.1 waits up to 60 seconds per model before falling back to the next one.
