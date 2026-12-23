# 🐒 Tampermonkey Userscripts

A collection of custom Tampermonkey scripts to enhance and automate your browsing experience. 

---

## 📋 Table of Contents
1. [How to Install Tampermonkey](#1-how-to-install-tampermonkey)
2. [Required Permissions Setup (Crucial!)](#2-required-permissions-setup-crucial)
3. [How to Define a File as a Tampermonkey Script](#3-how-to-define-a-file-as-a-tampermonkey-script)
4. [How to Create & Use a New Script](#4-how-to-create--use-a-new-script)
5. [Troubleshooting](#5-troubleshooting)

---

## 1. How to Install Tampermonkey

1. Open your browser's extension store:
   - **Chrome / Brave / Edge:** [Chrome Web Store](https://chrome.google.com/webstore/detail/tampermonkey/dhdgffkkebhmkfjojejmpbldmpobfkfo)
   - **Firefox:** [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/tampermonkey/)
   - **Safari:** [App Store](https://www.tampermonkey.net/?browser=safari)
2. Click **Add to Chrome** (or **Install** for your respective browser).
3. Pin the Tampermonkey icon to your browser's toolbar for easy access.

---

## 2. Required Permissions Setup (Crucial!)

Because modern browsers (especially Chromium-based ones like Chrome, Edge, and Brave) have strict security policies, **Tampermonkey cannot execute scripts unless you explicitly grant permission.**

### For Chrome / Edge / Brave (Manifest V3)
1. Navigate to your extensions page:
   - Chrome: `chrome://extensions/`
   - Edge: `edge://extensions/`
   - Brave: `brave://extensions/`
2. Find **Tampermonkey** and click **Details**.
3. Toggle **ON** the following setting:
   - **Allow User Scripts** *(if you see this toggle)*
4. *(If you don't see "Allow User Scripts")* Go back to the main Extensions page and toggle **ON** **Developer mode** (usually in the top-right corner).

### For Firefox
Firefox generally allows execution by default, but ensure that **"Access your data for all websites"** is granted under the extension's **Permissions** tab in `about:addons`.

---

## 3. How to Define a File as a Tampermonkey Script

Yes! There are two things that define a file as a Tampermonkey (userscript) file:

1. **The File Extension:** Save your file ending in **`.user.js`** (for example: `my-awesome-script.user.js`). 
   - *Why?* When a file ends in `.user.js`, Tampermonkey automatically recognizes it. If you host it on GitHub or open the raw file link in your browser, Tampermonkey will automatically pop up an **Install** screen!
2. **The Metadata Block (`==UserScript==`):** Inside the file, the very top must contain a comment block that tells Tampermonkey the script's name, which websites to run it on (`@match`), and what permissions it needs (`@grant`).

**Example Template:**
```javascript
// ==UserScript==
// @name         My Custom Script
// @namespace    http://tampermonkey.net/
// @version      1.0
// @description  Briefly describe what this script does
// @author       Your Name
// @match        https://example.com/*
// @grant        none
// ==/UserScript==

(function() {
    'use strict';
    // Your JavaScript code goes here!
    console.log("Tampermonkey script is running!");
})();
```

---

## 4. How to Create & Use a New Script

### Option A: Create directly in Tampermonkey
1. Click the **Tampermonkey icon** in your browser toolbar.
2. Click **Create a new script...**
3. Delete the placeholder code and paste your script (make sure it includes the `// ==UserScript==` header!).
4. Save the script by pressing **`Ctrl + S`** (Windows/Linux) or **`Cmd + S`** (Mac), or click **File > Save**.

### Option B: Install from a `.user.js` file in this repository
1. Click on any `.user.js` file in this repo.
2. Click the **Raw** button.
3. Tampermonkey will intercept the page and ask if you want to **Install** it. Click **Install**.

### How to Use & Manage It
1. Navigate to the website specified in the script's `@match` rule.
2. Click the **Tampermonkey icon**—you should see a small red number badge indicating how many scripts are currently active on that page.
3. Toggle the switch next to the script name to turn it **On** or **Off**.
4. Refresh the webpage after making any changes to see them take effect.

---

## 5. Troubleshooting
- **Script isn't running?** 
  - Double-check that **Developer Mode** / **Allow User Scripts** is enabled in your browser's extension settings.
  - Verify that the URL you are visiting matches the `@match` line at the top of your script.
  - Open the browser console (`F12` > **Console**) to check for any JavaScript errors.