/**
 * WINNERS | CENTRAL CV FOLDER-TO-SHEETS ENGINE
 * Version: 2.0.0 — registry-driven (08_PROJECTS), no hardcoded companies or IDs.
 *
 * Bound to: Winners Recruitment Operations Control Center (Extensions > Apps Script).
 * Files in this project: Registry.gs (shared) + Engine.gs (this file).
 * Extraction logic (OCR, name, phone) is UNCHANGED from v1.0.3.
 *
 * Changes vs 1.0.3:
 *  - Projects come from 08_PROJECTS (Active = TRUE). Archived projects are skipped.
 *  - Direct-folder titles come from 09_TITLE_RULES (exactly-one-match, same as before).
 *  - B1: a file that errors is retried max 3 times, then marked FAILED (no more stalls).
 *  - B2: round-robin across projects (a big project no longer starves the others).
 *  - B3: candidate sheets are opened only when a NEW file needs a duplicate check;
 *        a 4.5-minute time budget protects the 6-minute Apps Script limit.
 *  - B4: tab header/format is applied only when the tab is created or broken.
 *  - B7: temporary OCR documents are deleted permanently (not left in Trash).
 *  - Hourly refreshProjectStats() writes per-project counts to 08_PROJECTS.
 */

const WRC = Object.freeze({
  version: '2.0.0',
  logTab: '07_CV_SYNC_LOG',
  sourceLinksTab: '06_SOURCE_LINKS',
  maxFilesPerRun: 8,
  maxFileMb: 14,
  maxAttempts: 3,
  runBudgetMs: 270000,
  candidateHeader: ['ID','Name','Number','Title','Status','Comment',
    'CV File URL','Drive File ID','Extraction','Imported At'],
  statuses: ['Pending','Interviewed - Pending Feedback','Approved','Rejected','Needs Review'],
  supported: ['application/pdf', 'application/vnd.google-apps.document',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/msword', 'image/jpeg', 'image/png', 'image/tiff',
    'image/gif', 'text/plain']
});

/* =========================== ONE-TIME SETUP =========================== */

/** Step 1 of migration: create 08/09/10 tabs and register the current user as ADMIN. */
function setupRegistry() {
  const ss = regMaster_();
  const tabs = regEnsureTabs_(ss);
  const me = String(Session.getEffectiveUser().getEmail() || '').toLowerCase();
  if (me && !regReadUsers_(ss)[me]) {
    const row = Math.max(tabs.users.getLastRow() + 1, 2);
    tabs.users.getRange(row, 1, 1, 4).setValues([[me, 'ADMIN', true, 'Owner (auto)']]);
    tabs.users.getRange(row, 3).insertCheckboxes().setValue(true);
  }
  console.log('Registry tabs ready: ' + [REG.projectsTab, REG.rulesTab, REG.usersTab].join(', '));
}

/**
 * Step 2 of migration (run ONCE): copies the old hardcoded companies + title rules
 * into the registry. Needs a TEMPORARY file Legacy.gs that defines:
 *   const LEGACY_COMPANIES = [ {folder, company, sheet, direct}, ... ];   // verbatim from v1.0.3
 *   const LEGACY_TITLE_RULES = [ {company, title, pattern}, ... ];
 * Delete Legacy.gs after this succeeds. Safe to re-run: existing companies are skipped.
 */
function seedRegistryFromLegacy() {
  if (typeof LEGACY_COMPANIES === 'undefined') throw new Error('Legacy.gs with LEGACY_COMPANIES not found');
  const ss = regMaster_();
  const tabs = regEnsureTabs_(ss);
  let projects = regReadProjects_(ss);
  const byName = {};
  projects.forEach(p => { byName[p.company] = p; });
  let added = 0;
  LEGACY_COMPANIES.forEach(c => {
    if (byName[c.company]) return;
    DriveApp.getFolderById(c.folder).getName();     // access check
    SpreadsheetApp.openById(c.sheet).getName();     // access check
    const p = {id: regNextProjectId_(projects), company: c.company, folder: c.folder,
      sheet: c.sheet, direct: c.direct || '', createdBy: 'migration v1.0.3'};
    regAppendProject_(ss, p);
    projects = regReadProjects_(ss);
    byName[c.company] = projects.find(x => x.id === p.id);
    added++;
  });
  let rules = 0;
  const legacyRules = (typeof LEGACY_TITLE_RULES === 'undefined') ? [] : LEGACY_TITLE_RULES;
  const existing = regReadTitleRules_(ss);
  legacyRules.forEach(r => {
    const p = byName[r.company];
    if (!p) throw new Error('Rule refers to unknown company: ' + r.company);
    new RegExp(r.pattern, 'i');                     // validate
    if ((existing[p.id] || []).some(x => x.title === r.title)) return;
    const row = Math.max(tabs.rules.getLastRow() + 1, 2);
    tabs.rules.getRange(row, 1, 1, 3).setValues([[p.id, r.title, r.pattern]]);
    tabs.rules.getRange(row, 4).insertCheckboxes().setValue(true);
    rules++;
  });
  console.log('SEED DONE | projects added=' + added + ' | rules added=' + rules +
    ' | total projects=' + regReadProjects_(ss).length);
}

/** RUN ONCE after seeding. Safe to re-run: never clears rows. */
function installRecruitmentEngine() {
  const cfg = regProps_();
  DriveApp.getFolderById(cfg.root).getName();
  const master = regMaster_();
  regEnsureTabs_(master);
  const log = getOrCreateLog_(master);
  const projects = regReadProjects_(master).filter(p => p.active);
  if (!projects.length) throw new Error('No active projects in ' + REG.projectsTab + '. Run seedRegistryFromLegacy() first.');
  projects.forEach(c => {
    const ss = SpreadsheetApp.openById(c.sheet);
    if (c.direct) ensureCandidateTab_(ss, c.direct);
    else {
      const it = DriveApp.getFolderById(c.folder).getFolders();
      while (it.hasNext()) ensureCandidateTab_(ss, it.next().getName());
    }
  });
  prepareInterviewStage_(master);
  fixInterviewAccounting_(master);
  ensureCandidateCountsById_(master);

  ScriptApp.getProjectTriggers().forEach(t => {
    const h = t.getHandlerFunction();
    if (h === 'scanRecruitmentFolders' || h === 'refreshProjectStats') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('scanRecruitmentFolders').timeBased().everyMinutes(5).create();
  ScriptApp.newTrigger('refreshProjectStats').timeBased().everyHours(1).create();
  PropertiesService.getScriptProperties().setProperties({
    WRC_INSTALLED: 'YES', WRC_VERSION: WRC.version,
    WRC_INSTALLED_AT: new Date().toISOString()
  });
  console.log('WINNERS ENGINE ' + WRC.version + ' INSTALLED | active projects: ' +
    projects.length + ' | scan: every 5 min | stats: hourly');
  console.log('SYNC LOG TAB: ' + log.getName());
  scanRecruitmentFolders();
  repairNeedsReviewCandidates();
  refreshProjectStats();
}

/* =============================== SCAN =============================== */

/** Auto scheduled every 5 minutes; may also be run manually. */
function scanRecruitmentFolders() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) {
    console.log('Another run is active. Safely skipped.');
    return;
  }
  const started = Date.now();
  const overBudget = () => Date.now() - started > WRC.runBudgetMs;
  try {
    const master = regMaster_();
    const log = getOrCreateLog_(master);
    const history = readHistory_(log);
    const projects = regReadProjects_(master).filter(p => p.active);
    if (!projects.length) { console.log('No active projects. Nothing to scan.'); return; }
    const rules = regReadTitleRules_(master);
    const props = PropertiesService.getScriptProperties();
    const startIdx = Number(props.getProperty('WRC_RR_CURSOR') || 0) % projects.length;
    let registry = null;
    const getRegistry = () => registry || (registry = readExistingFileIds_(projects));
    let processed = 0, imported = 0, review = 0, duplicates = 0, errors = 0;
    let unsuitable = 0, failed = 0, lastIdx = startIdx;
    const full = () => processed >= WRC.maxFilesPerRun || overBudget();

    for (let k = 0; k < projects.length && !full(); k++) {
      const idx = (startIdx + k) % projects.length;
      lastIdx = idx;
      const company = projects[idx];
      const companyRules = rules[company.id] || [];
      let companyFolder;
      try { companyFolder = DriveApp.getFolderById(company.folder); }
      catch (e) { console.warn('Project ' + company.id + ' folder not accessible: ' + e.message); continue; }
      const jobs = [];
      const folders = companyFolder.getFolders();
      while (folders.hasNext()) {
        const folder = folders.next();
        jobs.push({folder: folder, tab: folder.getName(), recursive: true});
      }
      // Company-level files may also contain CVs.
      jobs.push({folder: companyFolder, tab: company.direct || 'UNSORTED', recursive: false});
      let ss = null;
      const getSS = () => ss || (ss = SpreadsheetApp.openById(company.sheet));
      for (const job of jobs) {
        if (full()) break;
        const foldersToRead = [job.folder];
        while (foldersToRead.length && !full()) {
          const currentFolder = foldersToRead.shift();
          if (job.recursive) {
            const subdirs = currentFolder.getFolders();
            while (subdirs.hasNext()) foldersToRead.push(subdirs.next());
          }
          const files = currentFolder.getFiles();
          while (files.hasNext() && !full()) {
            const f = files.next();
            const id = f.getId();
            const previous = history[id];
            if (!isCandidateFile_(f)) {
              // A non-CV like a tracking Sheet must never create a row.
              if (looksLikeCandidateFile_(f) && !previous) {
                const detail = f.getSize() > WRC.maxFileMb * 1048576
                  ? 'File too large (' + Math.ceil(f.getSize() / 1048576) + ' MB). Max: ' + WRC.maxFileMb + ' MB.'
                  : 'Unsupported file type: ' + f.getMimeType();
                upsertLog_(log, history, {id: id, file: f.getName(), company: company.company,
                  tab: job.tab, spreadsheet: company.sheet, status: 'SKIPPED', row: '', error: detail});
                unsuitable++;
              }
              continue;
            }
            if (previous && ['IMPORTED','NEEDS_REVIEW','DUPLICATE_PHONE','FAILED'].indexOf(previous.status) >= 0) {
              duplicates++;
              continue;
            }
            // B1: stop retrying a file that already failed maxAttempts times.
            if (previous && previous.status === 'ERROR' && previous.attempts >= WRC.maxAttempts) {
              upsertLog_(log, history, {id: id, file: f.getName(), company: company.company,
                tab: job.tab, status: 'FAILED', row: '', spreadsheet: company.sheet,
                error: 'Gave up after ' + previous.attempts + ' attempts. Last error: ' + previous.lastError});
              failed++;
              continue;
            }
            const reg = getRegistry();
            if (reg[id]) {
              upsertLog_(log, history, {
                id: id, file: f.getName(), company: company.company, tab: reg[id].tab,
                status: 'IMPORTED', row: reg[id].row, spreadsheet: reg[id].sheet,
                error: 'Recovered existing row. No duplicate created.'
              });
              duplicates++;
              continue;
            }
            processed++;
            try {
              const result = importOneCV_(f, getSS(), company, job.tab, reg, companyRules);
              upsertLog_(log, history, {
                id: id, file: f.getName(), company: company.company,
                tab: result.tab, status: result.status, row: result.row,
                spreadsheet: company.sheet, error: result.note || ''
              });
              if (result.status === 'IMPORTED') imported++;
              else review++;
            } catch (e) {
              errors++;
              const attempts = (previous && previous.status === 'ERROR' ? previous.attempts : 0) + 1;
              upsertLog_(log, history, {
                id: id, file: f.getName(), company: company.company,
                tab: job.tab, status: 'ERROR', row: '', spreadsheet: company.sheet,
                error: '[attempt ' + attempts + '/' + WRC.maxAttempts + '] ' + String(e.message || e).slice(0, 480)
              });
            }
          }
        }
      }
    }
    // B2: next run starts with the project after the last one touched.
    props.setProperty('WRC_RR_CURSOR', String((lastIdx + 1) % projects.length));
    SpreadsheetApp.flush();
    console.log('SYNC COMPLETE | projects=' + projects.length + ' | processed=' + processed +
      ' | imported=' + imported + ' | needs review=' + review + ' | skipped duplicate=' + duplicates +
      ' | skipped unsupported/large=' + unsuitable + ' | errors=' + errors + ' | failed(final)=' + failed +
      ' | seconds=' + Math.round((Date.now() - started) / 1000));
  } finally { lock.releaseLock(); }
}

/** Optional: inspect run state anytime. */
function recruitmentEngineStatus() {
  const master = regMaster_();
  const values = getOrCreateLog_(master).getDataRange().getValues();
  const counts = {};
  values.slice(1).forEach(r => { if (r[0]) counts[r[6]] = (counts[r[6]] || 0) + 1; });
  const projects = regReadProjects_(master);
  console.log(JSON.stringify({version: WRC.version,
    scheduled: ScriptApp.getProjectTriggers().map(t => t.getHandlerFunction()),
    projects: {active: projects.filter(p => p.active).length, archived: projects.filter(p => !p.active).length},
    processedUniqueFiles: values.length - 1, counts: counts}, null, 2));
}

/* ============================ PROJECT STATS ============================ */

/** Hourly: count candidates per status for every active project into 08_PROJECTS (J:P). */
function refreshProjectStats() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) { console.log('Busy. Stats refresh skipped.'); return; }
  try {
    const master = regMaster_();
    const sh = master.getSheetByName(REG.projectsTab);
    const projects = regReadProjects_(master).filter(p => p.active);
    projects.forEach(p => {
      const c = {total: 0, pending: 0, review: 0, interviewed: 0, approved: 0, rejected: 0};
      try {
        SpreadsheetApp.openById(p.sheet).getSheets().forEach(t => {
          const last = t.getLastRow();
          if (last < 2 || String(t.getRange(1, 1).getValue()) !== 'ID') return;
          t.getRange(2, 1, last - 1, 5).getValues().forEach(r => {
            if (!String(r[0]).trim()) return;
            c.total++;
            const s = String(r[4]).trim();
            if (s === 'Pending') c.pending++;
            else if (s === 'Needs Review') c.review++;
            else if (s === 'Interviewed - Pending Feedback') c.interviewed++;
            else if (s === 'Approved') c.approved++;
            else if (s === 'Rejected') c.rejected++;
          });
        });
        sh.getRange(p.row, 10, 1, 7).setValues([[c.total, c.pending, c.review,
          c.interviewed, c.approved, c.rejected, new Date()]]);
      } catch (e) {
        console.warn('Stats failed for ' + p.id + ': ' + e.message);
      }
    });
    console.log('STATS REFRESHED | projects=' + projects.length);
  } finally { lock.releaseLock(); }
}

/* ============================== IMPORT ============================== */

function looksLikeCandidateFile_(file) {
  const name = String(file.getName() || '').toLowerCase();
  return /\.(pdf|doc|docx|txt|png|jpe?g|tiff?|gif|webp|rtf)$/.test(name);
}

function isCandidateFile_(file) {
  try {
    const type = file.getMimeType();
    const supported = WRC.supported.indexOf(type) >= 0;
    const inferred = type === 'application/octet-stream' && looksLikeCandidateFile_(file) &&
      guessMimeByName_(file.getName()) !== 'application/octet-stream';
    return (supported || inferred) && file.getSize() <= WRC.maxFileMb * 1048576;
  } catch (e) { return false; }
}

function importOneCV_(file, companySS, company, desiredTab, registry, companyRules) {
  let tab = desiredTab;
  const content = extractGoogleText_(file);
  const name = getCandidateName_(content, file.getName());
  const phone = getCandidatePhone_(content);
  let title = (tab === 'UNSORTED') ? '' : tab;
  if (company.direct) {
    tab = company.direct;
    title = regDetectTitle_(companyRules, content, file.getName());
  }
  const needsReview = !name || !phone || !title || !content;
  const sheet = ensureCandidateTab_(companySS, tab);
  const last = sheet.getLastRow();
  const dupePhone = findPhoneDuplicate_(sheet, phone);
  // Duplicate PHONE is a review flag, not a reason to drop a different CV.
  const status = (needsReview || !!dupePhone) ? 'Needs Review' : 'Pending';
  // Independent, collision-safe row ID based on file ID (not row position).
  const code = 'CV-' + file.getId().slice(-12);
  const row = Math.max(last + 1, 2);
  if (row > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), 200);
  const extractionNote = (!content ? 'Text/OCR unreadable. ' : '') +
    (!name ? 'Name missing. ' : '') + (!phone ? 'Phone missing. ' : '') +
    (!title ? 'Job Title must be assigned. ' : '') +
    (dupePhone ? 'Possible duplicate phone at row ' + dupePhone + '. ' : '');
  const comment = extractionNote.trim();
  // A:F are the approved template; G:J hold source/audit data.
  sheet.getRange(row, 1, 1, 10).setValues([[
    code, name, phone, title, status, comment, file.getUrl(),
    file.getId(), content ? 'EXTRACTED' : 'OCR / REVIEW', new Date()
  ]]);
  sheet.getRange(row, 3).setNumberFormat('@');
  sheet.getRange(row, 5).setDataValidation(statusRule_());
  registry[file.getId()] = {tab: tab, row: row, sheet: company.sheet};
  return {status: status === 'Needs Review' ? 'NEEDS_REVIEW' : 'IMPORTED', tab: tab, row: row, note: comment};
}

function statusRule_() {
  return SpreadsheetApp.newDataValidation()
    .requireValueInList(WRC.statuses, true).setAllowInvalid(false).build();
}

/** B4: format only when the tab is new or its header is broken. Never clears rows. */
function ensureCandidateTab_(ss, name) {
  let sh = ss.getSheetByName(name);
  const created = !sh;
  if (!sh) sh = ss.insertSheet(name);
  const headerOk = !created && sh.getMaxColumns() >= 10 &&
    sh.getRange(1, 1, 1, 10).getValues()[0].join('|') === WRC.candidateHeader.join('|');
  if (headerOk) return sh;
  if (sh.getMaxColumns() < 10) sh.insertColumnsAfter(sh.getMaxColumns(), 10 - sh.getMaxColumns());
  sh.getRange(1, 1, 1, 10).setValues([WRC.candidateHeader]);
  sh.setFrozenRows(1);
  sh.getRange(1, 1, 1, 10).setFontWeight('bold').setFontColor('#FFFFFF').setBackground('#0B1F3A');
  sh.getRange('C2:C').setNumberFormat('@');
  sh.getRange(2, 5, Math.max(sh.getMaxRows() - 1, 1), 1).setDataValidation(statusRule_());
  sh.setColumnWidth(1, 160); sh.setColumnWidth(2, 200);
  sh.setColumnWidth(3, 170); sh.setColumnWidth(4, 180);
  sh.setColumnWidth(5, 130); sh.setColumnWidth(6, 330);
  sh.setColumnWidth(7, 270); sh.setColumnWidth(9, 140);
  sh.getRange('F2:F').setWrap(true);
  // File ID remains hidden but available for no-duplicate validation.
  sh.hideColumns(8);
  return sh;
}

function getOrCreateLog_(master) {
  let sh = master.getSheetByName(WRC.logTab);
  if (!sh) sh = master.insertSheet(WRC.logTab);
  const head = ['Drive File ID','File Name','Company','Job Tab',
    'Source Spreadsheet ID','Candidate Row','Sync Status','Error / Notes',
    'Created/First Seen','Last Updated'];
  if (sh.getRange(1, 1, 1, 10).getValues()[0].join('|') !== head.join('|')) {
    sh.getRange(1, 1, 1, 10).setValues([head]);
    sh.setFrozenRows(1);
    sh.getRange('A1:J1').setBackground('#0B1F3A').setFontColor('#FFFFFF').setFontWeight('bold');
    sh.setColumnWidth(2, 240); sh.setColumnWidth(8, 420);
  }
  return sh;
}

/** Reads A:J only (columns K+ may hold manual side tables and are never touched). */
function readHistory_(log) {
  const last = log.getLastRow();
  const map = {};
  if (last < 2) return map;
  const v = log.getRange(2, 1, last - 1, 10).getValues();
  for (let i = 0; i < v.length; i++) if (v[i][0]) {
    const note = String(v[i][7] || '');
    const m = note.match(/^\[attempt (\d+)\//);
    map[String(v[i][0])] = {row: i + 2, status: String(v[i][6]),
      attempts: m ? Number(m[1]) : (String(v[i][6]) === 'ERROR' ? 1 : 0),
      lastError: note.replace(/^\[attempt \d+\/\d+\]\s*/, '').slice(0, 200)};
  }
  return map;
}

function readExistingFileIds_(projects) {
  const map = {};
  for (const c of projects) {
    let ss;
    try { ss = SpreadsheetApp.openById(c.sheet); }
    catch (e) { console.warn('Sheet not accessible for ' + c.id + ': ' + e.message); continue; }
    for (const sh of ss.getSheets()) {
      const last = sh.getLastRow();
      if (last < 2 || sh.getMaxColumns() < 8) continue;
      const rows = sh.getRange(2, 8, last - 1, 1).getValues();
      for (let i = 0; i < rows.length; i++) {
        const id = String(rows[i][0] || '').trim();
        if (id) map[id] = {sheet: c.sheet, tab: sh.getName(), row: i + 2};
      }
    }
  }
  return map;
}

function upsertLog_(log, history, item) {
  const now = new Date();
  const old = history[item.id];
  const created = old ? log.getRange(old.row, 9).getValue() || now : now;
  const vals = [[item.id, item.file, item.company, item.tab, item.spreadsheet,
    item.row, item.status, item.error || '', created, now]];
  const row = old ? old.row : Math.max(2, log.getLastRow() + 1);
  log.getRange(row, 1, 1, 10).setValues(vals);
  const m = String(item.error || '').match(/^\[attempt (\d+)\//);
  history[item.id] = {row: row, status: item.status, attempts: m ? Number(m[1]) : 0,
    lastError: String(item.error || '').slice(0, 200)};
}

function findPhoneDuplicate_(sh, phone) {
  if (!phone || sh.getLastRow() <= 1) return 0;
  const v = sh.getRange(2, 3, sh.getLastRow() - 1, 1).getDisplayValues();
  const p = String(phone).replace(/\D/g, '');
  for (let i = 0; i < v.length; i++) {
    if (String(v[i][0]).replace(/\D/g, '') === p) return i + 2;
  }
  return 0;
}

/* ======================= EXTRACTION (unchanged 1.0.3) ======================= */

function extractGoogleText_(file) {
  const mime = file.getMimeType();
  if (mime === 'application/vnd.google-apps.document') {
    return DocumentApp.openById(file.getId()).getBody().getText().slice(0, 28000);
  }
  if (mime === 'text/plain') return file.getBlob().getDataAsString().slice(0, 28000);
  const arabicName = /[؀-ۿ]/.test(file.getName());
  const firstLanguage = arabicName ? 'ar' : 'en';
  const primary = ocrFileToText_(file, firstLanguage);
  const goodPhone = !!getCandidatePhone_(primary);
  const goodName = !!getCandidateName_(primary, file.getName());
  if (goodPhone && goodName) return primary;
  const secondLanguage = firstLanguage === 'ar' ? 'en' : 'ar';
  const alternate = ocrFileToText_(file, secondLanguage);
  if (!alternate) return primary;
  return (primary + '\n' + alternate).slice(0, 28000);
}

function ocrFileToText_(file, language) {
  let tempId = '';
  const token = ScriptApp.getOAuthToken();
  try {
    const blob = file.getBlob();
    if (blob.getBytes().length > WRC.maxFileMb * 1048576) return '';
    const mime = file.getMimeType() === 'application/octet-stream'
      ? guessMimeByName_(file.getName()) : file.getMimeType();
    const boundary = 'wrc_' + Utilities.getUuid().replace(/-/g, '');
    const meta = JSON.stringify({name: '_WRC_OCR_TEMP_' + file.getId(),
      mimeType: 'application/vnd.google-apps.document'});
    const p1 = Utilities.newBlob('--' + boundary + '\r\n' +
      'Content-Type: application/json; charset=UTF-8\r\n\r\n' + meta + '\r\n' +
      '--' + boundary + '\r\nContent-Type: ' + mime + '\r\n\r\n').getBytes();
    const p2 = blob.getBytes();
    const p3 = Utilities.newBlob('\r\n--' + boundary + '--\r\n').getBytes();
    const payload = p1.concat(p2, p3);
    const url = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart' +
      '&fields=id,name,mimeType&ocrLanguage=' + encodeURIComponent(language);
    const res = UrlFetchApp.fetch(url, {
      method: 'post', contentType: 'multipart/related; boundary=' + boundary,
      headers: {Authorization: 'Bearer ' + token}, payload: payload,
      muteHttpExceptions: true
    });
    if (res.getResponseCode() >= 300) throw new Error('Drive OCR ' + language + ' error ' +
      res.getResponseCode() + ': ' + res.getContentText().slice(0, 250));
    const doc = JSON.parse(res.getContentText());
    tempId = doc.id;
    if (!tempId) throw new Error('Drive conversion did not return a document ID');
    let txt = '';
    for (let i = 0; i < 3; i++) {
      try { txt = DocumentApp.openById(tempId).getBody().getText(); break; }
      catch (e) { if (i === 2) throw e; Utilities.sleep(750); }
    }
    return String(txt || '').slice(0, 28000);
  } catch (e) {
    console.warn('OCR ' + language + ' not extracted: ' + file.getName() + ' :: ' + e.message);
    return '';
  } finally {
    if (tempId) deleteTempDoc_(tempId, token);
  }
}

/** B7: permanent delete of the temporary OCR copy; falls back to Trash. */
function deleteTempDoc_(id, token) {
  try {
    const r = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id),
      {method: 'delete', headers: {Authorization: 'Bearer ' + token}, muteHttpExceptions: true});
    if (r.getResponseCode() < 300) return;
    throw new Error('HTTP ' + r.getResponseCode());
  } catch (e) {
    try { DriveApp.getFileById(id).setTrashed(true); }
    catch (e2) { console.warn('Temporary OCR cleanup failed: ' + id); }
  }
}

function guessMimeByName_(name) {
  const f = String(name).toLowerCase();
  if (/\.pdf$/.test(f)) return 'application/pdf';
  if (/\.docx$/.test(f)) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (/\.doc$/.test(f)) return 'application/msword';
  if (/\.png$/.test(f)) return 'image/png';
  if (/\.jpe?g$/.test(f)) return 'image/jpeg';
  if (/\.tiff?$/.test(f)) return 'image/tiff';
  return 'application/octet-stream';
}

function normalizeCvText_(text) {
  return String(text || '')
    .replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 0x06f0))
    .replace(/[‌-‏‪-‮⁦-⁩﻿]/g, '')
    .replace(/ـ/g, '')
    .normalize('NFC');
}

function getCandidatePhone_(text) {
  text = normalizeCvText_(text);
  const egypt = /(?:\+?20|0020|0)?[\s().-]*1[0125](?:[\s().-]*\d){8}(?!\d)/g;
  const found = text.match(egypt) || [];
  for (const candidate of found) {
    const n = candidate.replace(/\D/g, '');
    const local = n.startsWith('0020') ? '0' + n.slice(4) :
      n.startsWith('20') ? '0' + n.slice(2) : n.startsWith('1') ? '0' + n : n;
    if (/^01[0125]\d{8}$/.test(local)) return local;
  }
  const ints = text.match(/\+[1-9](?:[\s().-]*\d){7,14}/g) || [];
  for (const candidate of ints) {
    const d = candidate.replace(/\D/g, '');
    if (d.length >= 9 && d.length <= 15) return '+' + d;
  }
  return '';
}

function getCandidateName_(text, fileName) {
  const lines = normalizeCvText_(text).split(/[\n\r]+/)
    .map(s => s.replace(/^[•◦*\-]+/, '').trim())
    .filter(Boolean).slice(0, 65);
  for (const line of lines) {
    const m = line.match(/^(?:full\s*name|candidate\s*name|name|الاسم(?:\s*الثلاثي|\s*رباعي|\s*بالكامل)?|الإسم|اسم\s*(?:المتقدم|المرشح|الطالب))\s*[:：\-–]?\s*(.+)$/i);
    if (m) {
      const val = cleanCandidateName_(m[1]);
      if (isLikelyHumanName_(val) && !isClearlyNotHumanName_(val)) return val;
    }
  }
  const stem = normalizeCvText_(fileName).replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b(?:resume|curriculum vitae|cv|final|updated|profile|copy|scan|new|en|ar|eng|arabic|english|flowcv)\b/gi, ' ')
    .replace(/سير[هة]\s*ذاتي[هة]|السير[هة]\s*الذاتي[هة]|سيفي|نسخة\s*نهائية/gi, ' ')
    .replace(/\([^)]*\)/g, ' ').replace(/\b\d{1,4}\b/g, ' ').trim();
  const fromFile = cleanCandidateName_(stem);
  if (isLikelyHumanName_(fromFile) && !isClearlyNotHumanName_(fromFile)) return fromFile;
  const linkedin = /linkedin\.com\/in\/|^top skills\s*$/im.test(normalizeCvText_(text).slice(0, 3600));
  let best = '', bestScore = 0;
  for (let i = 0; i < Math.min(55, lines.length); i++) {
    const val = cleanCandidateName_(lines[i]);
    if (!isLikelyHumanName_(val) || isClearlyNotHumanName_(val)) continue;
    const next = String(lines[i + 1] || '').trim();
    const previous = String(lines[i - 1] || '').trim();
    const nextRole = /^(?:chairman|chief\s+\w+|ceo|cfo|coo|founder|owner|director|manager|senior\b.*|junior\b.*|accountant|engineer|architect|consultant|analyst|sales\b.*|marketing\b.*|waiter|captain|supervisor|technician|hr\b.*|recruiter|مدير|رئيس|محاسب|مهندس|مهندسة|مندوب|مسؤول|مسئول|فني|كابتن|ويتر)(?:\s|$)/i.test(next);
    const top = i < 2;
    let score = 0;
    if (top) score += 85;
    else if (i < 5) score += 55;
    if (nextRole) score += 95;
    if (linkedin && nextRole) score += 20;
    if (/^name\s*:?$|^الاسم\s*:?$/i.test(previous)) score += 50;
    if (/[؀-ۿ]/.test(val)) score += 10;
    if (i > 8 && !nextRole) score -= 35;
    if (score >= 85 && score > bestScore) { best = val; bestScore = score; }
  }
  return best;
}

function isClearlyNotHumanName_(candidate) {
  const s = normalizeCvText_(candidate).trim();
  if (/[,:;@\d]|https?:|www\./i.test(s)) return true;
  return /\b(?:curriculum|vitae|skills?|banking|payroll|invoice|artificial|intelligence|international|driving|license|certifications?|languages?|education|experience|summary|contact|profile|resume|career|professional|personal|information|location|alexandria|cairo|beach|street|address|objective|training|degree|graduation|marital|status|telephone|mobile|linkedin|employment|company|management|human resources|responsibilities|customer|satisfaction)\b|\b(?:مدير|مهندس|محاسب|مبيعات|هاتف|موبايل|عناوين|العنوان|التعليم|المؤهل|شهادات|خبرات|الخبرة|المهارات|وظيفية|شخصية|تواصل|معلومات|بيانات|الاسم|السيرة|الذاتية|المهني|الجوال|الوظيفة|المتقدم|المرشح|العمل|الهندسة|المحاسبة)\b/i.test(s);
}

function cleanCandidateName_(value) {
  return normalizeCvText_(value)
    .replace(/[|•,;\/\\].*$/, '')
    .replace(/[\[\]{}()<>]/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

function isLikelyHumanName_(value) {
  const v = String(value || '').trim();
  if (v.length < 6 || v.length > 80 || /\d/.test(v) || /@|https?:|www\./i.test(v)) return false;
  const words = v.split(/\s+/).filter(Boolean);
  if (words.length < 2 || words.length > 6) return false;
  const blacklist = /^(?:curriculum|vitae|professional|personal|information|contact|education|experience|work|profile|resume|السيرة|الذاتية|بيانات|معلومات|مهارات|الخبرات|الوظيفية|التعليم|الهاتف|العنوان|البريد|الجوال|رقم|الاسم)$/i;
  if (words.some(w => blacklist.test(w))) return false;
  return true;
}

/* ============================== REPAIR ============================== */

/**
 * Re-OCR older NEEDS_REVIEW rows (max 12 per run), fill only blank fields.
 * NEVER delete candidates; NEVER overwrite a reviewed Status or a human Comment.
 */
function repairNeedsReviewCandidates() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    console.log('Existing scan active; repair safely skipped. Retry later.');
    return;
  }
  try {
    const master = regMaster_();
    const log = getOrCreateLog_(master);
    const last = log.getLastRow();
    if (last < 2) return;
    const values = log.getRange(1, 1, last, 10).getValues();
    const projects = regReadProjects_(master);
    const rules = regReadTitleRules_(master);
    let checked = 0, updated = 0, unresolved = 0, errors = 0;
    for (let i = 1; i < values.length; i++) {
      const rec = values[i];
      if (String(rec[6]) !== 'NEEDS_REVIEW') continue;
      if (checked >= 12) break;
      checked++;
      try {
        const file = DriveApp.getFileById(String(rec[0]));
        const ss = SpreadsheetApp.openById(String(rec[4]));
        const sh = ss.getSheetByName(String(rec[3]));
        const row = Number(rec[5]);
        if (!sh || !row || row < 2) { unresolved++; continue; }
        const prior = sh.getRange(row, 1, 1, 10).getValues()[0];
        if (String(prior[7]) !== file.getId()) { unresolved++; continue; }
        const currentStatus = String(prior[4] || '');
        if (currentStatus === 'Approved' || currentStatus === 'Rejected' ||
          currentStatus === 'Interviewed - Pending Feedback') continue;
        const project = projects.find(p => p.sheet === String(rec[4])) ||
          projects.find(p => p.company === String(rec[2]));
        const projectRules = project && project.direct ? (rules[project.id] || []) : [];
        const text = extractGoogleText_(file);
        const name = prior[1] || getCandidateName_(text, file.getName());
        const number = prior[2] || getCandidatePhone_(text);
        const title = prior[3] || regDetectTitle_(projectRules, text, file.getName());
        if (!prior[1] && name) sh.getRange(row, 2).setValue(name);
        if (!prior[2] && number) sh.getRange(row, 3).setNumberFormat('@').setValue(number);
        if (!prior[3] && title) sh.getRange(row, 4).setValue(title);
        const oldNote = String(prior[5] || '').trim();
        if ((!prior[1] && name) || (!prior[2] && number) || (!prior[3] && title)) {
          const machineOnly = /^(?:(?:Text\/OCR unreadable\.|Name missing\.|Phone missing\.|Job Title must be assigned\.)\s*)+$/;
          if (machineOnly.test(oldNote)) {
            const note = (!name ? 'Name missing. ' : '') +
              (!number ? 'Phone missing. ' : '') +
              (!title ? 'Job Title must be assigned.' : '');
            sh.getRange(row, 6).setValue(note.trim());
          }
        }
        const complete = !!name && !!number && !!title;
        if (complete && currentStatus === 'Needs Review') sh.getRange(row, 5).setValue('Pending');
        if (!complete) unresolved++;
        if ((!prior[1] && name) || (!prior[2] && number) || (!prior[3] && title) ||
          (complete && currentStatus === 'Needs Review')) updated++;
        log.getRange(i + 1, 7).setValue(complete ? 'IMPORTED' : 'NEEDS_REVIEW');
        log.getRange(i + 1, 10).setValue(new Date());
      } catch (e) {
        errors++;
        console.warn('REPAIR ERROR ' + String(rec[1]) + ' :: ' + String(e.message || e));
      }
    }
    SpreadsheetApp.flush();
    console.log('CV REPAIR | checked=' + checked + ' | updated=' + updated +
      ' | still needs review=' + unresolved + ' | errors=' + errors);
  } finally { lock.releaseLock(); }
}

/* ===================== CONTROL CENTER FORMULAS (unchanged) ===================== */

function prepareInterviewStage_(master) {
  const sh = master.getSheetByName(WRC.sourceLinksTab);
  if (!sh) return;
  if (sh.getMaxColumns() < 13) sh.insertColumnsAfter(sh.getMaxColumns(), 13 - sh.getMaxColumns());
  sh.getRange('M3').setValue('Client Interview Count');
  sh.getRange('M3').setBackground('#16385F').setFontColor('#FFFFFF').setFontWeight('bold');
  sh.setColumnWidth(13, 170);
  const last = Math.min(sh.getLastRow(), 100);
  for (let r = 4; r <= last; r++) {
    const url = sh.getRange(r, 5).getValue();
    if (!url || !/^https:\/\/docs\.google\.com\/spreadsheets/.test(String(url))) continue;
    const f = sh.getRange(r, 7).getValue();
    const pendingInterview = f
      ? `COUNTIFS(IMPORTRANGE(E${r},"'"&F${r}&"'!D2:D"),G${r},IMPORTRANGE(E${r},"'"&F${r}&"'!E2:E"),"Interviewed - Pending Feedback")`
      : `COUNTIF(IMPORTRANGE(E${r},"'"&F${r}&"'!E2:E"),"Interviewed - Pending Feedback")`;
    sh.getRange(r, 13).setFormula(`=I${r}+J${r}+IFERROR(${pendingInterview},0)`);
  }
}

function fixInterviewAccounting_(master) {
  const sh = master.getSheetByName('02_RECRUITMENT_TRACKING');
  if (!sh) return;
  const last = Math.min(sh.getMaxRows(), 300);
  if (last < 4) return;
  const rng = sh.getRange(4, 12, last - 3, 1);
  const formulas = rng.getFormulas();
  const patches = [];
  for (let i = 0; i < formulas.length; i++) {
    const r = i + 4;
    const formula = formulas[i][0] || '';
    if (formula.indexOf('06_SOURCE_LINKS') >= 0 && /\$H\$4|!\$H\$4/.test(formula)) {
      patches.push({row: r, formula: `=IF(A${r}="","",SUMIF('06_SOURCE_LINKS'!$B$4:$B$100,A${r},'06_SOURCE_LINKS'!$M$4:$M$100))`});
    }
  }
  patches.forEach(p => sh.getRange(p.row, 12).setFormula(p.formula));
  if (patches.length) console.log('Corrected ' + patches.length + ' interview formulas.');
}

function ensureCandidateCountsById_(master) {
  const sh = master.getSheetByName(WRC.sourceLinksTab);
  if (!sh) return;
  const last = Math.min(100, sh.getLastRow());
  for (let r = 4; r <= last; r++) {
    const url = String(sh.getRange(r, 5).getDisplayValue() || '');
    if (!url.startsWith('https://docs.google.com/spreadsheets/')) continue;
    const filter = String(sh.getRange(r, 7).getValue() || '').trim();
    if (!filter) {
      sh.getRange(r, 8).setFormula(`=IFERROR(COUNTA(IMPORTRANGE(E${r},"'"&F${r}&"'!A2:A")),0)`);
    }
  }
}

/* ============================== PARITY TEST ============================== */

/**
 * Read-only check after migration: re-extracts up to 5 IMPORTED CVs and compares
 * Name / Number / Title with what is already in the sheet. Writes NOTHING.
 * A mismatch on a field a recruiter edited by hand is expected; report it anyway.
 */
function parityCheck() {
  const master = regMaster_();
  const log = getOrCreateLog_(master);
  const projects = regReadProjects_(master);
  const rules = regReadTitleRules_(master);
  const v = log.getRange(2, 1, Math.max(log.getLastRow() - 1, 1), 10).getValues()
    .filter(r => String(r[6]) === 'IMPORTED' && Number(r[5]) >= 2);
  const sample = [];
  const step = Math.max(1, Math.floor(v.length / 5));
  for (let i = 0; i < v.length && sample.length < 5; i += step) sample.push(v[i]);
  let same = 0;
  sample.forEach(rec => {
    try {
      const file = DriveApp.getFileById(String(rec[0]));
      const sh = SpreadsheetApp.openById(String(rec[4])).getSheetByName(String(rec[3]));
      const row = sh.getRange(Number(rec[5]), 1, 1, 4).getDisplayValues()[0];
      const p = projects.find(x => x.sheet === String(rec[4]));
      const text = extractGoogleText_(file);
      const name = getCandidateName_(text, file.getName());
      const phone = getCandidatePhone_(text);
      const tab = String(rec[3]);
      const title = p && p.direct ? regDetectTitle_(rules[p.id] || [], text, file.getName())
        : (tab === 'UNSORTED' ? '' : tab);
      const ok = name === row[1] && phone === row[2] && title === row[3];
      if (ok) same++;
      console.log((ok ? 'MATCH    ' : 'MISMATCH ') + String(rec[1]) + ' | name ' + (name === row[1]) +
        ' | phone ' + (phone === row[2]) + ' | title ' + (title === row[3]) +
        (ok ? '' : ' | sheet title="' + row[3] + '" new title="' + title + '"'));
    } catch (e) {
      console.log('SKIP     ' + String(rec[1]) + ' :: ' + e.message);
    }
  });
  console.log('PARITY | sampled=' + sample.length + ' | identical=' + same);
}
