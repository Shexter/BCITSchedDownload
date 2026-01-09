/**
 * Main content script for myBCIT Schedule Exporter
 * Injects export button and handles schedule export
 */

/**
 * Check if current page is a schedule page
 * @returns {boolean} - True if this appears to be a schedule page
 */
function isSchedulePage() {
  // Check URL for schedule-related keywords
  const url = window.location.href.toLowerCase();
  if (url.includes('schedule') || url.includes('timetable')) {
    return true;
  }
  
  // Check page content for schedule indicators
  const pageText = document.body.textContent.toLowerCase();
  if (pageText.includes('your schedule') ||
      pageText.includes('student detail schedule') || 
      pageText.includes('class schedule') ||
      pageText.includes('course schedule')) {
    return true;
  }
  
  // Check for schedule table
  const table = findScheduleTable();
  if (table) {
    return true;
  }
  
  return false;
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
 */
function updateProgress(current, total) {
  const oauthButton = document.getElementById('bcit-schedule-oauth-btn');
  const icsButton = document.getElementById('bcit-schedule-ics-btn');
  
  const progressText = `Fetching course details (${current}/${total})...`;
  
  if (oauthButton) {
    oauthButton.textContent = progressText;
  }
  if (icsButton) {
    icsButton.textContent = progressText;
  }
}

/**
 * Handle Google Calendar OAuth export
 */
async function handleGoogleCalendarClick() {
  const button = document.getElementById('bcit-schedule-oauth-btn');
  const originalText = button ? button.textContent : 'Add to Google Calendar';
  
  try {
    // Get selected mode
    const modeSelect = document.getElementById('bcit-schedule-export-mode-select');
    const mode = modeSelect ? modeSelect.value : 'term-long';
    
    // Disable button during processing
    if (button) {
      button.disabled = true;
      button.textContent = 'Processing...';
    }
    
    // Parse schedule table (now async, may fetch course detail pages)
    // Pass progress callback for user feedback
    const courses = await parseScheduleTable(updateProgress);
    
    if (courses.length === 0) {
      alert('No schedule data found. Please make sure you are on the Student Detail Schedule page.');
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
    if (error.message.includes('Not authenticated') || error.message.includes('authentication')) {
      alert('Authentication failed. Please try again.');
    } else {
      alert(`Error: ${error.message}\n\nPlease try downloading the .ics file instead.`);
    }
    
    if (button) {
      button.disabled = false;
      button.textContent = originalText;
    }
  }
}

/**
 * Handle .ics file export (manual path)
 */
async function handleICSExport() {
  const button = document.getElementById('bcit-schedule-ics-btn');
  const originalText = button ? button.textContent : 'Download .ics file';
  
  try {
    // Get selected mode
    const modeSelect = document.getElementById('bcit-schedule-export-mode-select');
    const mode = modeSelect ? modeSelect.value : 'term-long';
    
    // Disable button during processing
    if (button) {
      button.disabled = true;
      button.textContent = 'Processing...';
    }
    
    // Parse schedule table (now async, may fetch course detail pages)
    // Pass progress callback for user feedback
    const courses = await parseScheduleTable(updateProgress);
    
    if (courses.length === 0) {
      alert('No schedule data found. Please make sure you are on the Student Detail Schedule page.');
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
      return;
    }
    
    // Download file
    downloadICS(icsContent);
    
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
  }
}

/**
 * Download ICS file
 * @param {string} icsContent - ICS file content
 */
function downloadICS(icsContent) {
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



