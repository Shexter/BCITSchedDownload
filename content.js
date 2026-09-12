/**
 * Main content script for myBCIT Schedule Exporter
 * Injects export button and handles schedule export
 */

/**
 * Check if current page is the specific schedule page
 * @param {string} [url] - URL to check (defaults to window.location.href)
 * @returns {boolean} - True if this is the schedule page
 */
function isSchedulePage(url = typeof window !== 'undefined' ? window.location?.href : '') {
  if (!url || !url.includes('bss.bcit.ca')) {
    return false;
  }
  // Matches both the initial schedule landing page (P_ValGoToCrseSchd)
  // and schedule navigation pages (P_CrseSchd, e.g. Next/Previous week)
  return url.includes('P_ValGoToCrseSchd') || 
         (url.includes('P_CrseSchd') && !url.includes('P_CrseSchdDetl'));
}

/**
 * Create and inject the export buttons (dual path: OAuth + .ics)
 */
function injectExportButton() {
  // Check if buttons already exist
  if (document.getElementById('bcit-schedule-export-container')) {
    return;
  }
  
  // Check if we're on a schedule page
  if (!isSchedulePage()) {
    return;
  }
  
  // Find injection point - try common Banner locations
  let injectionPoint = null;
  
  // Try .pagebodydiv first
  injectionPoint = document.querySelector('.pagebodydiv');
  
  // Try above datadisplaytable
  if (!injectionPoint) {
    const table = document.querySelector('.datadisplaytable, table.datadisplaytable');
    if (table && table.parentElement) {
      injectionPoint = table.parentElement;
    }
  }
  
  // Fallback to body or main content area
  if (!injectionPoint) {
    injectionPoint = document.querySelector('main, .content, #content, body');
  }
  
  if (!injectionPoint) {
    console.warn('myBCIT Schedule Exporter: Could not find injection point for buttons');
    return;
  }
  
  // Create button container
  const buttonContainer = document.createElement('div');
  buttonContainer.id = 'bcit-schedule-export-container';
  buttonContainer.className = 'bcit-schedule-export-container';
  
  // Create description text
  const description = document.createElement('p');
  description.className = 'bcit-schedule-export-description';
  description.textContent = 'Export your schedule:';
  buttonContainer.appendChild(description);
  
  // Create mode selection (term-long vs week-only)
  const modeContainer = document.createElement('div');
  modeContainer.className = 'bcit-schedule-export-mode';
  
  const modeLabel = document.createElement('label');
  modeLabel.className = 'bcit-schedule-export-mode-label';
  modeLabel.textContent = 'Export mode:';
  
  const modeSelect = document.createElement('select');
  modeSelect.id = 'bcit-schedule-export-mode-select';
  modeSelect.className = 'bcit-schedule-export-mode-select';
  
  const termLongOption = document.createElement('option');
  termLongOption.value = 'term-long';
  termLongOption.textContent = 'Term-long (recurring events)';
  termLongOption.title = 'Creates recurring events for the entire term. Use for programs with fixed schedules.';
  
  const weekOnlyOption = document.createElement('option');
  weekOnlyOption.value = 'week-only';
  weekOnlyOption.textContent = 'This week only';
  weekOnlyOption.title = 'Creates events only for the current week. Use for programs with weekly schedule changes.';
  
  modeSelect.appendChild(termLongOption);
  modeSelect.appendChild(weekOnlyOption);
  
  modeLabel.appendChild(modeSelect);
  modeContainer.appendChild(modeLabel);
  buttonContainer.appendChild(modeContainer);
  
  // Create button group
  const buttonGroup = document.createElement('div');
  buttonGroup.className = 'bcit-schedule-export-buttons';
  
  // Create OAuth button (primary/recommended)
  const oauthButton = document.createElement('button');
  oauthButton.id = 'bcit-schedule-oauth-btn';
  oauthButton.className = 'bcit-schedule-export-btn bcit-schedule-export-btn-primary';
  oauthButton.textContent = 'Add to Google Calendar';
  oauthButton.type = 'button';
  oauthButton.title = 'Automatically adds your BCIT classes to Google Calendar. Requires Google sign-in.';
  oauthButton.addEventListener('click', handleGoogleCalendarClick);
  buttonGroup.appendChild(oauthButton);
  
  // Create .ics button (secondary/manual)
  const icsButton = document.createElement('button');
  icsButton.id = 'bcit-schedule-ics-btn';
  icsButton.className = 'bcit-schedule-export-btn bcit-schedule-export-btn-secondary';
  icsButton.textContent = 'Download .ics (Apple / iOS / Outlook)';
  icsButton.type = 'button';
  icsButton.title = 'Download a calendar file to import manually. No sign-in required.';
  icsButton.addEventListener('click', handleICSExport);
  buttonGroup.appendChild(icsButton);
  
  buttonContainer.appendChild(buttonGroup);
  
  // Insert button container (try to insert before table, or at start of container)
  const table = findScheduleTable();
  if (table && table.parentElement === injectionPoint) {
    injectionPoint.insertBefore(buttonContainer, table);
  } else {
    injectionPoint.insertBefore(buttonContainer, injectionPoint.firstChild);
  }
}

/**
 * Update progress indicator during course detail fetching
 * @param {number} current - Current number of completed fetches
 * @param {number} total - Total number of courses to fetch
 * @param {HTMLElement} [targetButton] - Optional specific button to update
 */
function updateProgress(current, total, targetButton) {
  const progressText = `Fetching course details (${current}/${total})...`;
  if (targetButton) {
    targetButton.textContent = progressText;
    return;
  }
  const oauthButton = document.getElementById('bcit-schedule-oauth-btn');
  const icsButton = document.getElementById('bcit-schedule-ics-btn');
  
  if (oauthButton) {
    oauthButton.textContent = progressText;
  }
  if (icsButton) {
    icsButton.textContent = progressText;
  }
}

/**
 * Warn the user when a term-long export was built from a single-week grid
 * snapshot (course detail pages were unreachable, so we fell back to reading
 * the currently displayed week). A holiday that clears a day's column that
 * week looks identical to that day never meeting at all, so the resulting
 * recurring calendar may be missing days for the whole term.
 * @param {boolean} usedFallbackGrid
 * @param {string} mode
 * @param {string} [fallbackReason] - e.g. 'auth-redirect' when parseScheduleTable()
 *   determined every detail-page fetch failed for that specific, diagnosable reason
 * @returns {boolean} - True if the export should proceed
 */
function confirmUnreliableGridExport(usedFallbackGrid, mode, fallbackReason) {
  if (!usedFallbackGrid || mode !== 'term-long') {
    return true;
  }
  const reasonHint = fallbackReason === 'auth-redirect'
    ? "\n\nThis usually means your BCIT session expired. Try reloading the page and logging in again before exporting.\n"
    : '';
  return confirm(
    "We couldn't load your course detail pages, so this export is based only on the week currently shown on screen.\n\n" +
    "If this week has a holiday or schedule change, any class that doesn't meet this particular week (e.g., a Monday during a long weekend) will be missing from every week of the exported calendar, even though it normally meets that day." +
    reasonHint + "\n\n" +
    "Try reloading the page and exporting again, or use \"This week only\" mode instead.\n\n" +
    "Export anyway?"
  );
}

/**
 * Stop a term-long export when the adjacent-week cross-check could not be completed.
 * The course detail pages we did reach are authoritative, but they can only be reached
 * for courses we found a link to - and a course that meets solely on a day the displayed
 * week skips (a Monday during a long weekend) never appears in that week's grid at all.
 * Looking ahead to the next week is what normally catches it.
 *
 * This blocks rather than offering "export anyway": the failure is trivially recoverable
 * by clicking "Next Week" first, and the alternative is handing over a calendar that
 * looks complete while silently missing a class for the entire term.
 * @param {string|null} lookaheadFailure - Reason code from parseScheduleTable()
 * @param {string} mode
 * @returns {boolean} - True if the export should proceed
 */
function requireCompleteLookahead(lookaheadFailure, mode) {
  if (!lookaheadFailure || mode !== 'term-long') {
    return true;
  }

  alert(
    "Please switch to a different week before exporting.\n\n" +
    "We couldn't check the next week's schedule, so we can't tell whether a class is " +
    "hidden this week - a Monday class during a long weekend, for example, doesn't " +
    "appear on this week's schedule at all, and would be missing from your whole term.\n\n" +
    'Click "Next Week" on this page, then export from there.'
  );
  return false;
}

/**
 * Handle Google Calendar OAuth export
 */
async function handleGoogleCalendarClick() {
  const button = document.getElementById('bcit-schedule-oauth-btn');
  const otherButton = document.getElementById('bcit-schedule-ics-btn');
  const originalText = button ? button.textContent : 'Add to Google Calendar';
  const otherOriginalText = otherButton ? otherButton.textContent : 'Download .ics (Apple / iOS / Outlook)';
  
  try {
    // Get selected mode
    const modeSelect = document.getElementById('bcit-schedule-export-mode-select');
    const mode = modeSelect ? modeSelect.value : 'term-long';
    
    // Disable both buttons during processing to prevent concurrent triggers
    if (otherButton) {
      otherButton.disabled = true;
    }
    if (button) {
      button.disabled = true;
      button.textContent = 'Processing...';
    }
    
    // Parse schedule table (now async, may fetch course detail pages)
    // Pass progress callback for user feedback targeted only to the active button
    const { courses, usedFallbackGrid, fallbackReason, lookaheadFailure } = await parseScheduleTable((current, total) => {
      updateProgress(current, total, button);
    });

    if (courses.length === 0) {
      alert('No schedule data found. Please make sure you are on the Student Detail Schedule page.');
      if (button) {
        button.disabled = false;
        button.textContent = originalText;
      }
      return;
    }

    if (!confirmUnreliableGridExport(usedFallbackGrid, mode, fallbackReason) ||
        !requireCompleteLookahead(lookaheadFailure, mode)) {
      if (button) {
        button.disabled = false;
        button.textContent = originalText;
      }
      return;
    }

    // Authenticate and insert events with selected mode
    const results = await insertEvents(courses, mode);
    
    // Show success/error message
    if (results.failed === 0) {
      if (button) {
        button.textContent = `✓ Added ${results.success} events!`;
        setTimeout(() => {
          button.textContent = originalText;
          button.disabled = false;
        }, 3000);
      } else {
        alert(`Successfully added ${results.success} events to Google Calendar!`);
      }
    } else if (results.success > 0) {
      const message = `Added ${results.success} events. ${results.failed} failed:\n${results.errors.slice(0, 3).join('\n')}`;
      alert(message);
      if (button) {
        button.disabled = false;
        button.textContent = originalText;
      }
    } else {
      throw new Error(`Failed to add events:\n${results.errors.join('\n')}`);
    }
  } catch (error) {
    console.error('myBCIT Schedule Exporter OAuth error:', error);
    
    // Check if it's an authentication error
    const errorMsg = error.message || String(error);
    
    // Check for extension context invalidation first
    if (errorMsg.includes('Extension context invalidated')) {
      alert('The extension was reloaded. Please refresh this page and try again.\n\n(If you just updated the extension, you need to refresh the BCIT schedule page.)');
      if (button) {
        button.disabled = false;
        button.textContent = originalText;
      }
      return;
    }
    
    if (errorMsg.includes('Not authenticated') || 
        errorMsg.includes('authentication') ||
        errorMsg.includes('did not approve') ||
        (errorMsg.includes('invalid') && errorMsg.includes('credential'))) {
      
      // Clear any stored invalid token
      try {
        if (typeof ext !== 'undefined' && ext.storage && ext.storage.local) {
          ext.storage.local.remove('google_calendar_token');
        }
      } catch (e) {
        // Ignore storage errors (may be context invalidated)
      }
      
      if (errorMsg.includes('did not approve')) {
        alert('You need to grant calendar permissions to add events. Please click "Add to Google Calendar" again and approve the access request.');
      } else {
        alert('Authentication failed. Please try again and make sure to grant calendar permissions when prompted.');
      }
    } else {
      alert(`Error: ${errorMsg}\n\nPlease try downloading the .ics file instead.`);
    }
    
    if (button) {
      button.disabled = false;
      button.textContent = originalText;
    }
  } finally {
    // Re-enable and restore the other button's label
    if (otherButton) {
      otherButton.disabled = false;
      otherButton.textContent = otherOriginalText;
    }
  }
}

/**
 * Handle .ics file export (manual path)
 */
async function handleICSExport() {
  const button = document.getElementById('bcit-schedule-ics-btn');
  const otherButton = document.getElementById('bcit-schedule-oauth-btn');
  const originalText = button ? button.textContent : 'Download .ics (Apple / iOS / Outlook)';
  const otherOriginalText = otherButton ? otherButton.textContent : 'Add to Google Calendar';
  
  try {
    // Get selected mode
    const modeSelect = document.getElementById('bcit-schedule-export-mode-select');
    const mode = modeSelect ? modeSelect.value : 'term-long';
    
    // Disable both buttons during processing to prevent concurrent triggers
    if (otherButton) {
      otherButton.disabled = true;
    }
    if (button) {
      button.disabled = true;
      button.textContent = 'Processing...';
    }
    
    // Parse schedule table (now async, may fetch course detail pages)
    // Pass progress callback for user feedback targeted only to the active button
    const { courses, usedFallbackGrid, fallbackReason, lookaheadFailure } = await parseScheduleTable((current, total) => {
      updateProgress(current, total, button);
    });

    if (courses.length === 0) {
      alert('No schedule data found. Please make sure you are on the Student Detail Schedule page.');
      if (button) {
        button.disabled = false;
        button.textContent = originalText;
      }
      return;
    }

    if (!confirmUnreliableGridExport(usedFallbackGrid, mode, fallbackReason) ||
        !requireCompleteLookahead(lookaheadFailure, mode)) {
      if (button) {
        button.disabled = false;
        button.textContent = originalText;
      }
      return;
    }

    // Generate ICS content based on mode
    let icsContent;
    if (mode === 'week-only') {
      const weekStart = parseWeekDate();
      icsContent = generateWeekICS(courses, weekStart);
    } else {
      icsContent = generateICS(courses);
    }
    
    if (!icsContent) {
      alert('Failed to generate calendar file. Please try again.');
      if (button) {
        button.disabled = false;
        button.textContent = originalText;
      }
      return;
    }
    
    // Download file (modal will show automatically after download)
    await downloadICS(icsContent);
    
    // Show success message
    if (button) {
      button.textContent = '✓ Downloaded!';
      button.disabled = true;
      
      setTimeout(() => {
        button.textContent = originalText;
        button.disabled = false;
      }, 2000);
    }
  } catch (error) {
    console.error('myBCIT Schedule Exporter error:', error);
    alert('An error occurred while exporting your schedule. Please check the console for details.');
    
    if (button) {
      button.disabled = false;
      button.textContent = originalText;
    }
  } finally {
    // Re-enable and restore the other button's label
    if (otherButton) {
      otherButton.disabled = false;
      otherButton.textContent = otherOriginalText;
    }
  }
}

/**
 * Detect user's platform (Mac or Windows)
 * @returns {string} - 'mac' or 'windows'
 */
function detectPlatform() {
  const userAgent = navigator.userAgent.toLowerCase();
  if (userAgent.includes('mac')) {
    return 'mac';
  } else if (userAgent.includes('win')) {
    return 'windows';
  }
  // Default to Windows for unknown platforms
  return 'windows';
}

/**
 * Check if user has opted to not show import help modal
 * @returns {Promise<boolean>} - True if modal should not be shown
 */
async function shouldSkipImportHelp() {
  try {
    if (typeof ext === 'undefined' || !ext.storage || !ext.storage.local) {
      return false;
    }
    const result = await ext.storage.local.get('bcit_dont_show_import_help');
    return result.bcit_dont_show_import_help === true;
  } catch (error) {
    console.error('Error checking import help preference:', error);
    return false;
  }
}

/**
 * Save "don't show again" preference
 * @param {boolean} dontShow - Whether to skip showing modal in future
 */
async function saveImportHelpPreference(dontShow) {
  try {
    if (typeof ext !== 'undefined' && ext.storage && ext.storage.local) {
      await ext.storage.local.set({ bcit_dont_show_import_help: dontShow });
    }
  } catch (error) {
    console.error('Error saving import help preference:', error);
  }
}

/**
 * Show import help modal
 * @param {string} icsContent - ICS file content (not used, kept for compatibility)
 */
async function showImportHelpModal(icsContent) {
  // Check if user has opted out
  if (await shouldSkipImportHelp()) {
    return;
  }

  const platform = detectPlatform();
  const modal = createImportHelpModal(platform);
  document.body.appendChild(modal);

  // Prevent body scroll
  document.body.style.overflow = 'hidden';

  // Setup event listeners
  setupModalEventListeners(modal);
}

/**
 * Create import help modal HTML structure
 * @param {string} platform - 'mac' or 'windows'
 * @returns {HTMLElement} - Modal element
 */
function createImportHelpModal(platform) {
  const overlay = document.createElement('div');
  overlay.className = 'bcit-import-help-overlay';
  
  const modal = document.createElement('div');
  modal.className = 'bcit-import-help-modal';
  
  const header = document.createElement('div');
  header.className = 'bcit-import-help-header';
  
  const title = document.createElement('h2');
  title.textContent = 'Need help importing?';
  title.className = 'bcit-import-help-title';
  
  const closeBtn = document.createElement('button');
  closeBtn.className = 'bcit-import-help-close';
  closeBtn.innerHTML = '×';
  closeBtn.setAttribute('aria-label', 'Close');
  
  header.appendChild(title);
  header.appendChild(closeBtn);
  
  const content = document.createElement('div');
  content.className = 'bcit-import-help-content';
  
  // Platform-specific instructions
  const platformSection = document.createElement('div');
  platformSection.className = 'bcit-import-help-platform-section';
  
  const platformTitle = document.createElement('h3');
  platformTitle.textContent = platform === 'mac' ? 'On your Mac:' : 'On your Windows PC:';
  platformTitle.className = 'bcit-import-help-section-title';
  
  const platformSteps = document.createElement('ol');
  platformSteps.className = 'bcit-import-help-steps';
  
  if (platform === 'mac') {
    platformSteps.innerHTML = `
      <li>Find the downloaded file in your Downloads folder</li>
      <li>Double-click the <code>.ics</code> file</li>
      <li>It will open in the Calendar app</li>
      <li>Your events will be added automatically!</li>
    `;
  } else {
    platformSteps.innerHTML = `
      <li>Find the downloaded file in your Downloads folder</li>
      <li>Double-click the <code>.ics</code> file</li>
      <li>Choose your calendar app (Outlook, Google Calendar, etc.)</li>
      <li>Your events will be imported!</li>
    `;
  }
  
  platformSection.appendChild(platformTitle);
  platformSection.appendChild(platformSteps);
  
  // Tutorial video links (platform-specific)
  const videoSection = document.createElement('div');
  videoSection.className = 'bcit-import-help-video-section';
  
  if (platform === 'mac') {
    const macVideoLink = document.createElement('a');
    macVideoLink.href = 'https://www.youtube.com/watch?v=czFSONwC_k4'; // Mac Calendar import guide
    macVideoLink.target = '_blank';
    macVideoLink.rel = 'noopener noreferrer';
    macVideoLink.className = 'bcit-import-help-video-link';
    macVideoLink.textContent = '📹 Watch tutorial video (Mac)';
    videoSection.appendChild(macVideoLink);
  } else {
    const windowsVideoLink = document.createElement('a');
    windowsVideoLink.href = 'https://www.youtube.com/watch?v=i4Ta8vrH1Ds'; // Windows/Outlook import guide
    windowsVideoLink.target = '_blank';
    windowsVideoLink.rel = 'noopener noreferrer';
    windowsVideoLink.className = 'bcit-import-help-video-link';
    windowsVideoLink.textContent = '📹 Watch tutorial video (Windows)';
    videoSection.appendChild(windowsVideoLink);
  }
  
  // Phone section (collapsible)
  const phoneSection = document.createElement('div');
  phoneSection.className = 'bcit-import-help-phone-section';
  
  const phoneToggle = document.createElement('button');
  phoneToggle.className = 'bcit-import-help-phone-toggle';
  phoneToggle.innerHTML = '📱 Want to do it from your phone instead? <span class="bcit-import-help-toggle-icon">▼</span>';
  
  const phoneContent = document.createElement('div');
  phoneContent.className = 'bcit-import-help-phone-content';
  phoneContent.style.display = 'none';
  
  const phoneSteps = document.createElement('ol');
  phoneSteps.className = 'bcit-import-help-steps';
  phoneSteps.innerHTML = `
    <li>Email the downloaded <code>.ics</code> file to yourself</li>
    <li>Open the email on your phone</li>
    <li>Tap the <code>.ics</code> file attachment</li>
    <li>Choose to open it with your Calendar app</li>
    <li>Your events will be added to your calendar!</li>
  `;
  
  // iPhone tutorial video link
  const phoneVideoSection = document.createElement('div');
  phoneVideoSection.className = 'bcit-import-help-video-section';
  const iPhoneVideoLink = document.createElement('a');
  iPhoneVideoLink.href = 'https://www.youtube.com/shorts/yY9HtqPWlS0';  
  iPhoneVideoLink.target = '_blank';
  iPhoneVideoLink.rel = 'noopener noreferrer';
  iPhoneVideoLink.className = 'bcit-import-help-video-link';
  iPhoneVideoLink.textContent = '📹 Watch tutorial video (iPhone)';
  phoneVideoSection.appendChild(iPhoneVideoLink);
  
  phoneContent.appendChild(phoneSteps);
  phoneContent.appendChild(phoneVideoSection);
  
  phoneToggle.addEventListener('click', () => {
    const isExpanded = phoneContent.style.display !== 'none';
    phoneContent.style.display = isExpanded ? 'none' : 'block';
    const icon = phoneToggle.querySelector('.bcit-import-help-toggle-icon');
    icon.textContent = isExpanded ? '▼' : '▲';
  });
  
  phoneSection.appendChild(phoneToggle);
  phoneSection.appendChild(phoneContent);
  
  // Footer with checkbox and button
  const footer = document.createElement('div');
  footer.className = 'bcit-import-help-footer';
  
  const checkboxLabel = document.createElement('label');
  checkboxLabel.className = 'bcit-import-help-checkbox-label';
  
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.className = 'bcit-import-help-checkbox';
  
  const checkboxText = document.createTextNode("Don't show this again");
  checkboxLabel.appendChild(checkbox);
  checkboxLabel.appendChild(checkboxText);
  
  const gotItBtn = document.createElement('button');
  gotItBtn.className = 'bcit-import-help-button';
  gotItBtn.textContent = 'Got it!';
  
  footer.appendChild(checkboxLabel);
  footer.appendChild(gotItBtn);
  
  // Assemble modal
  content.appendChild(platformSection);
  content.appendChild(videoSection);
  content.appendChild(phoneSection);
  
  modal.appendChild(header);
  modal.appendChild(content);
  modal.appendChild(footer);
  
  overlay.appendChild(modal);
  
  return overlay;
}

/**
 * Setup event listeners for modal
 * @param {HTMLElement} modal - Modal overlay element
 */
function setupModalEventListeners(modal) {
  const closeBtn = modal.querySelector('.bcit-import-help-close');
  const gotItBtn = modal.querySelector('.bcit-import-help-button');
  const checkbox = modal.querySelector('.bcit-import-help-checkbox');
  const overlay = modal;
  
  // Closing via the button or an overlay click never removed this listener, so every
  // export that showed the modal left one more stale 'keydown' handler on `document`
  // forever (each still holding a reference to its own already-removed modal).
  const escapeHandler = (e) => {
    if (e.key === 'Escape') {
      closeModal();
    }
  };

  const closeModal = async () => {
    const dontShow = checkbox?.checked || false;
    if (dontShow) {
      await saveImportHelpPreference(true);
    }
    document.body.style.overflow = '';
    document.removeEventListener('keydown', escapeHandler);
    modal.remove();
  };

  closeBtn?.addEventListener('click', closeModal);
  gotItBtn?.addEventListener('click', closeModal);

  // Close on overlay click (but not on modal content click)
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) {
      closeModal();
    }
  });

  document.addEventListener('keydown', escapeHandler);
}

/**
 * Download ICS file
 * @param {string} icsContent - ICS file content
 */
async function downloadICS(icsContent) {
  // Create blob
  const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
  
  // Create download link
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `bcit-schedule-${new Date().toISOString().split('T')[0]}.ics`;
  
  // Trigger download
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  
  // Clean up
  setTimeout(() => URL.revokeObjectURL(url), 100);
  
  // Show import help modal after download
  await showImportHelpModal(icsContent);
}

/**
 * Initialize the extension when page loads
 */
function init() {
  // Wait for DOM to be ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      // Small delay to ensure page is fully rendered
      setTimeout(injectExportButton, 500);
    });
  } else {
    // DOM already ready
    setTimeout(injectExportButton, 500);
  }
  
  // Also listen for dynamic content changes (Banner sometimes loads content via AJAX)
  const observer = new MutationObserver(() => {
    if (!document.getElementById('bcit-schedule-export-container')) {
      injectExportButton();
    }
  });
  
  observer.observe(document.body, {
    childList: true,
    subtree: true
  });
}

// Initialize
init();



