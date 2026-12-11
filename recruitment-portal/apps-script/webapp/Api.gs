/**
 * WINNERS | RECRUITMENT WEB APP + JSON API   v2.0.0
 * Standalone Apps Script project. Files: Registry.gs (shared) + Api.gs (this) + index.html (current UI).
 * Replaces the old Code.gs of the web app project.
 *
 * Script Properties:
 *   MASTER_SPREADSHEET_ID, ROOT_FOLDER_ID   (same values as the Engine project)
 *   LOGO_FILE_ID                            (Drive file ID of the logo)
 *   API_KEY                                 (existing — legacy ?key= access, READ-ONLY)
 *   OAUTH_CLIENT_ID                         (Phase 3 — Google Sign-In for the GitHub Pages portal)
 *
 * Deploy: Execute as ME, access ANYONE. Update the SAME deployment (Manage deployments
 * > Edit > Version: New version) so the URL does not change.
 *
 * Roles: ADMIN (add / archive / restore projects) and VIEWER (read) from 10_USERS.
 * The legacy ?key= gives VIEWER only. Writes need a Google ID token of an ADMIN.
 */

/* ============================ HTML (legacy UI) ============================ */

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.action) return json_(handle_(String(p.action), {key: p.key}, {}));
  const key = String(p.key || '').trim();
  if (!legacyKeyOk_(key)) {
    // Never reveal anything about the stored key.
    return HtmlService.createHtmlOutput('<meta charset="utf-8"><body style="font-family:sans-serif;padding:2rem;direction:rtl">الوصول مرفوض.</body>')
      .setTitle('Winners');
  }
  const t = HtmlService.createTemplateFromFile('index');
  t.key = key;
  return t.evaluate()
    .setTitle('متابعة التوظيف | Koliverastein')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/** Called by the current index.html through google.script.run. Same output shape as v1. */
function getDashboardData(key, withLogo) {
  if (!legacyKeyOk_(key)) throw new Error('unauthorized');
  return dashboard_(!!withLogo);
}

/* ================================ JSON API ================================ */

/**
 * POST body (Content-Type: text/plain to avoid CORS preflight):
 *   {"action":"...", "idToken":"<Google ID token>", "payload":{...}}
 * Actions: whoami, dashboard, listProjects (VIEWER) | addProject, archiveProject, restoreProject (ADMIN)
 */
function doPost(e) {
  let body = {};
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); }
  catch (err) { return json_({ok: false, error: 'bad_json'}); }
  return json_(handle_(String(body.action || ''), {idToken: body.idToken, key: body.key}, body.payload || {}));
}

function handle_(action, cred, payload) {
  try {
    const user = authenticate_(cred);
    if (!user) return {ok: false, error: 'unauthorized'};
    const need = {whoami: 'VIEWER', dashboard: 'VIEWER', listProjects: 'VIEWER',
      addProject: 'ADMIN', archiveProject: 'ADMIN', restoreProject: 'ADMIN'}[action];
    if (!need) return {ok: false, error: 'unknown_action'};
    if (need === 'ADMIN' && user.role !== 'ADMIN') return {ok: false, error: 'forbidden'};
    switch (action) {
      case 'whoami': return {ok: true, data: {email: user.email, role: user.role}};
      case 'dashboard': return {ok: true, data: dashboard_(false)};
      case 'listProjects': return {ok: true, data: listProjects_()};
      case 'addProject': return {ok: true, data: addProject_(payload, user.email)};
      case 'archiveProject': return {ok: true, data: setActive_(payload.projectId, false, user.email)};
      case 'restoreProject': return {ok: true, data: setActive_(payload.projectId, true, user.email)};
    }
  } catch (err) {
    console.error(action + ' failed: ' + (err && err.stack || err));
    return {ok: false, error: String(err && err.message || err).slice(0, 300)};
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* ================================== AUTH ================================== */

function legacyKeyOk_(k) {
  const p = String(PropertiesService.getScriptProperties().getProperty('API_KEY') || '').trim();
  const s = String(k || '').trim();
  if (!p || !s || p.length !== s.length) return false;
  let diff = 0;
  for (let i = 0; i < p.length; i++) diff |= p.charCodeAt(i) ^ s.charCodeAt(i);
  return diff === 0;
}

/** Returns {email, role} or null. ID token -> role from 10_USERS. Legacy key -> VIEWER. */
function authenticate_(cred) {
  cred = cred || {};
  if (cred.idToken) {
    const email = verifyIdToken_(String(cred.idToken));
    if (!email) return null;
    const role = regReadUsers_(regMaster_())[email];
    return role ? {email: email, role: role} : null;
  }
  if (cred.key && legacyKeyOk_(cred.key)) return {email: 'legacy-key', role: 'VIEWER'};
  return null;
}

/** Verifies a Google ID token with Google's tokeninfo endpoint. Cached 5 min. */
function verifyIdToken_(token) {
  const clientId = String(PropertiesService.getScriptProperties().getProperty('OAUTH_CLIENT_ID') || '').trim();
  if (!clientId || token.length < 100) return '';
  const cache = CacheService.getScriptCache();
  const ck = 'tok_' + Utilities.base64EncodeWebSafe(
    Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token)).slice(0, 40);
  const hit = cache.get(ck);
  if (hit) return hit;
  const r = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(token),
    {muteHttpExceptions: true});
  if (r.getResponseCode() !== 200) return '';
  const t = JSON.parse(r.getContentText());
  const okIss = t.iss === 'accounts.google.com' || t.iss === 'https://accounts.google.com';
  const okExp = Number(t.exp) * 1000 > Date.now();
  if (t.aud !== clientId || !okIss || !okExp || String(t.email_verified) !== 'true' || !t.email) return '';
  const email = String(t.email).toLowerCase();
  cache.put(ck, email, Math.max(60, Math.min(300, Number(t.exp) - Math.floor(Date.now() / 1000))));
  return email;
}

/* ================================== DATA ================================== */

function dashboard_(withLogo) {
  const ss = regMaster_();
  // W3: dynamic ranges (old version stopped silently at row 60).
  const read = (tab, cols) => {
    const sh = ss.getSheetByName(tab);
    const last = Math.max(sh.getLastRow(), 3);
    return {values: sh.getRange('A3:' + cols + last).getDisplayValues()};
  };
  const sourcesSh = ss.getSheetByName('06_SOURCE_LINKS');
  const out = {
    requests: read('04_PROCESS_CONTROL', 'P'),
    sources: {values: sourcesSh.getRange('B3:E' + Math.max(sourcesSh.getLastRow(), 3)).getDisplayValues()},
    projects: listProjects_(),
    at: new Date().toISOString()
  };
  if (withLogo) {
    const logoId = PropertiesService.getScriptProperties().getProperty('LOGO_FILE_ID');
    if (logoId) {
      const b = DriveApp.getFileById(logoId).getBlob();
      out.logo = 'data:' + b.getContentType() + ';base64,' + Utilities.base64Encode(b.getBytes());
    }
  }
  return out;
}

function listProjects_() {
  return regReadProjects_(regMaster_()).map(p => ({
    id: p.id, company: p.company, active: p.active, direct: p.direct,
    folderUrl: 'https://drive.google.com/drive/folders/' + p.folder,
    sheetUrl: 'https://docs.google.com/spreadsheets/d/' + p.sheet + '/edit',
    createdAt: p.createdAt ? new Date(p.createdAt).toISOString() : '',
    archivedAt: p.archivedAt ? new Date(p.archivedAt).toISOString() : '',
    stats: {
      total: Number(p.stats.total || 0), pending: Number(p.stats.pending || 0),
      review: Number(p.stats.review || 0), interviewed: Number(p.stats.interviewed || 0),
      approved: Number(p.stats.approved || 0), rejected: Number(p.stats.rejected || 0),
      updatedAt: p.stats.updatedAt ? new Date(p.stats.updatedAt).toISOString() : ''
    }
  }));
}

/* ============================ PROJECT ACTIONS ============================ */

/**
 * payload: {company: "Name", directTab: "" | "TabName"}
 * Creates: Drive folder under ROOT_FOLDER_ID + candidates spreadsheet inside it
 * + registry row (Active) + company in 00_SETTINGS. The Engine picks it up on its next run.
 */
function addProject_(payload, by) {
  const company = String(payload && payload.company || '').replace(/\s+/g, ' ').trim();
  const directTab = String(payload && payload.directTab || '').replace(/\s+/g, ' ').trim();
  if (company.length < 2 || company.length > 60) throw new Error('اسم الشركة لازم يكون بين 2 و60 حرف');
  if (/[\\\/:*?"<>|\[\]]/.test(company + directTab)) throw new Error('الاسم فيه رموز مش مسموحة');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('فيه عملية تانية شغالة، جرّب تاني بعد دقيقة');
  let folder = null, sheetFile = null;
  try {
    const ss = regMaster_();
    regEnsureTabs_(ss);
    const projects = regReadProjects_(ss);
    const dupe = projects.find(p => p.company.toLowerCase() === company.toLowerCase());
    if (dupe) throw new Error(dupe.active ? 'الشركة دي موجودة بالفعل (' + dupe.id + ')'
      : 'الشركة دي متأرشفة (' + dupe.id + ') — استخدم الاسترجاع');
    const root = DriveApp.getFolderById(regProps_().root);
    folder = root.createFolder(company);
    const sheet = SpreadsheetApp.create('Candidates | ' + company);
    sheetFile = DriveApp.getFileById(sheet.getId());
    sheetFile.moveTo(folder);
    const p = {id: regNextProjectId_(projects), company: company, folder: folder.getId(),
      sheet: sheet.getId(), direct: directTab, createdBy: by};
    regAppendProject_(ss, p);
    addCompanyToSettings_(ss, company);
    SpreadsheetApp.flush();
    console.log('PROJECT ADDED ' + p.id + ' by ' + by);
    return {id: p.id, company: company,
      folderUrl: folder.getUrl(), sheetUrl: sheet.getUrl()};
  } catch (err) {
    // Roll back half-created files so a failed add leaves nothing behind.
    try { if (sheetFile) sheetFile.setTrashed(true); } catch (e) {}
    try { if (folder) folder.setTrashed(true); } catch (e) {}
    throw err;
  } finally { lock.releaseLock(); }
}

function setActive_(projectId, active, by) {
  const id = String(projectId || '').trim();
  if (!/^P-\d{3,}$/.test(id)) throw new Error('Project ID غير صحيح');
  const p = regSetActive_(regMaster_(), id, active);
  console.log((active ? 'PROJECT RESTORED ' : 'PROJECT ARCHIVED ') + id + ' by ' + by);
  return {id: p.id, company: p.company, active: !!active};
}

/** Appends the company to 00_SETTINGS column A (header "Companies" in row 3) if missing. */
function addCompanyToSettings_(ss, company) {
  const sh = ss.getSheetByName('00_SETTINGS');
  if (!sh) return;
  const last = Math.max(sh.getLastRow(), 4);
  const col = sh.getRange(4, 1, last - 3, 1).getValues().map(r => String(r[0]).trim());
  if (col.indexOf(company) >= 0) return;
  let row = 4;
  while (row - 4 < col.length && col[row - 4]) row++;
  sh.getRange(row, 1).setValue(company);
}

/* ======================== EDITOR TESTS (no frontend) ======================== */

/** Adds "ZZ Test Project", archives it, restores it, archives again. Prints each step. */
function testProjectLifecycle() {
  const me = Session.getEffectiveUser().getEmail();
  const a = addProject_({company: 'ZZ Test Project'}, me);
  console.log('ADD     ' + JSON.stringify(a));
  console.log('ARCHIVE ' + JSON.stringify(setActive_(a.id, false, me)));
  console.log('RESTORE ' + JSON.stringify(setActive_(a.id, true, me)));
  console.log('ARCHIVE ' + JSON.stringify(setActive_(a.id, false, me)));
  console.log('LIST    ' + JSON.stringify(listProjects_().filter(p => p.id === a.id)));
}

/** Removes ONLY the "ZZ Test Project" created by the test: trashes its folder/sheet, deletes its registry row. */
function cleanupTestProject() {
  const ss = regMaster_();
  const sh = ss.getSheetByName(REG.projectsTab);
  regReadProjects_(ss).filter(p => p.company === 'ZZ Test Project').reverse().forEach(p => {
    try { DriveApp.getFileById(p.sheet).setTrashed(true); } catch (e) {}
    try { DriveApp.getFolderById(p.folder).setTrashed(true); } catch (e) {}
    sh.deleteRow(p.row);
    console.log('CLEANED ' + p.id);
  });
  const st = ss.getSheetByName('00_SETTINGS');
  if (st) {
    const v = st.getRange(1, 1, st.getLastRow(), 1).getValues();
    for (let i = v.length - 1; i >= 0; i--) if (String(v[i][0]) === 'ZZ Test Project') st.getRange(i + 1, 1).clearContent();
  }
}

/** Quick self-check of the JSON API with the legacy key (read-only). */
function testApiReadOnly() {
  const key = PropertiesService.getScriptProperties().getProperty('API_KEY');
  const r = handle_('listProjects', {key: key}, {});
  console.log('listProjects ok=' + r.ok + ' count=' + (r.data ? r.data.length : 0));
  const w = handle_('addProject', {key: key}, {company: 'should fail'});
  console.log('write with key -> ' + JSON.stringify(w) + ' (expected: forbidden)');
  const d = handle_('dashboard', {key: key}, {});
  console.log('dashboard ok=' + d.ok + ' requests rows=' + (d.data ? d.data.requests.values.length - 1 : 0));
}
