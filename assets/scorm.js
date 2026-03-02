// assets/scorm.js — SCORM 1.2 adapter for multi-page ADT
// Silently exits when no LMS is present (offline / plain server mode).

(function () {
  'use strict';

  // --- 1. Find the SCORM 1.2 API by traversing parent frames ---
  function findAPI(win) {
    var depth = 0;
    while (depth < 7) {
      if (win.API) return win.API;
      if (!win.parent || win.parent === win) break;
      win = win.parent;
      depth++;
    }
    return null;
  }

  var API = findAPI(window);
  if (!API) return; // Not in a SCORM LMS — exit silently

  // --- 2. Initialize the session ---
  API.LMSInitialize('');

  // --- 3. Identify the current page ---
  var metaTitleId = document.querySelector('meta[name="title-id"]');
  var pageId = metaTitleId ? metaTitleId.getAttribute('content') : '';
  var QUIZ_ACTIVITY_ID = 'qz001';
  var isQuizPage = (pageId === QUIZ_ACTIVITY_ID);

  // --- 4. Record where the learner is in the course ---
  API.LMSSetValue('cmi.core.lesson_location', pageId);

  // --- 5. Set lesson status ---
  if (isQuizPage) {
    applyQuizStatus();
    watchForQuizCompletion();
  } else {
    // On content pages: advance from "not attempted" → "incomplete".
    // Never downgrade a status that was already set to passed/failed.
    var existingStatus = API.LMSGetValue('cmi.core.lesson_status') || '';
    if (existingStatus !== 'passed' && existingStatus !== 'failed') {
      API.LMSSetValue('cmi.core.lesson_status', 'incomplete');
    }
  }

  API.LMSCommit('');

  // --- 6. Commit and end the session when the learner navigates away ---
  window.addEventListener('beforeunload', function () {
    if (isQuizPage) applyQuizStatus(); // re-check in case quiz was submitted just before close
    API.LMSCommit('');
    API.LMSFinish('');
  });

  // -------------------------------------------------------
  // Helpers
  // -------------------------------------------------------

  /**
   * Reads localStorage and determines whether the quiz has been
   * passed (correct answer submitted) or only attempted (wrong answers).
   *
   * quiz.js writes to 'completedActivities' only on a CORRECT answer.
   * Entry format: "${activityId}-${namePage}-${attemptCount}-${timeDone}"
   * Attempts are tracked separately in "${activityId}-intentos".
   */
  function getQuizState() {
    var completed = [];
    try {
      completed = JSON.parse(localStorage.getItem('completedActivities') || '[]');
    } catch (e) { /* ignore parse errors */ }

    var passed = completed.some(function (entry) {
      return typeof entry === 'string' && entry.indexOf(QUIZ_ACTIVITY_ID + '-') === 0;
    });

    var attempts = parseInt(localStorage.getItem(QUIZ_ACTIVITY_ID + '-intentos') || '0', 10);
    return { passed: passed, attempts: attempts };
  }

  /** Pushes the current quiz state to the LMS data model. */
  function applyQuizStatus() {
    var state = getQuizState();
    if (state.passed) {
      API.LMSSetValue('cmi.core.lesson_status', 'passed');
      API.LMSSetValue('cmi.core.score.raw', '100');
      API.LMSSetValue('cmi.core.score.min', '0');
      API.LMSSetValue('cmi.core.score.max', '100');
    } else if (state.attempts > 0) {
      API.LMSSetValue('cmi.core.lesson_status', 'failed');
      API.LMSSetValue('cmi.core.score.raw', '0');
      API.LMSSetValue('cmi.core.score.min', '0');
      API.LMSSetValue('cmi.core.score.max', '100');
    } else {
      API.LMSSetValue('cmi.core.lesson_status', 'incomplete');
    }
  }

  /**
   * Watches for quiz submissions and reports them to the LMS immediately.
   *
   * The storage event only fires for changes made by OTHER windows/tabs,
   * so we also patch localStorage.setItem to catch same-page writes from quiz.js.
   */
  function watchForQuizCompletion() {
    // Same-page writes (quiz.js runs on the same page)
    var _origSetItem = localStorage.setItem.bind(localStorage);
    localStorage.setItem = function (key, value) {
      _origSetItem(key, value);
      if (key === 'completedActivities') {
        applyQuizStatus();
        API.LMSCommit('');
      }
    };

    // Cross-tab writes (unlikely but handles edge cases)
    window.addEventListener('storage', function (e) {
      if (e.key === 'completedActivities') {
        applyQuizStatus();
        API.LMSCommit('');
      }
    });
  }

})();
