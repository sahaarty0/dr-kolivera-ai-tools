/**
 * WINNERS | SHARED PROJECT REGISTRY  v2.0.0
 * Paste this SAME file into BOTH Apps Script projects (Engine + Web App).
 * No IDs in code: everything comes from Script Properties + the master sheet.
 *
 * Required Script Properties (both projects):
 *   MASTER_SPREADSHEET_ID  -> Winners Recruitment Operations Control Center
 *   ROOT_FOLDER_ID         -> parent Drive folder that holds every project folder
 */
const REG = Object.freeze({
  version: '2.0.0',
  projectsTab: '08_PROJECTS',
  rulesTab: '09_TITLE_RULES',
  usersTab: '10_USERS',
  PROJECT_HEADER: ['Project ID','Company','Folder ID','Sheet ID','Direct Tab','Active',
    'Created At','Created By','Archived At','Total CVs','Pending','Needs Review',
    'Interviewed','Approved','Rejected','Last Stats Update','Notes'],
  RULES_HEADER: ['Project ID','Title','Pattern (regex, case-insensitive)','Active'],
  USERS_HEADER: ['Email','Role (ADMIN/VIEWER)','Active','Notes']
});

function regProps_() {
  const p = PropertiesService.getScriptProperties();
  const master = String(p.getProperty('MASTER_SPREADSHEET_ID') || '').trim();
  const root = String(p.getProperty('ROOT_FOLDER_ID') || '').trim();
  if (!master || !root) {
    throw new Error('Missing Script Properties: MASTER_SPREADSHEET_ID and/or ROOT_FOLDER_ID');
  }
  return {master: master, root: root};
}

function regMaster_() {
  return SpreadsheetApp.openById(regProps_().master);
}

function regIsTrue_(v) {
  return v === true || String(v).trim().toUpperCase() === 'TRUE';
}

/** Create a tab with a styled header if missing. Never clears data. */
function regEnsureTab_(ss, name, header) {
  let sh = ss.getSheetByName(name);
  const created = !sh;
  if (!sh) sh = ss.insertSheet(name);
  if (created || String(sh.getRange(1, 1).getValue()) !== header[0]) {
    sh.getRange(1, 1, 1, header.length).setValues([header])
      .setFontWeight('bold').setFontColor('#FFFFFF').setBackground('#0B1F3A');
    sh.setFrozenRows(1);
  }
  return sh;
}

function regEnsureTabs_(ss) {
  const projects = regEnsureTab_(ss, REG.projectsTab, REG.PROJECT_HEADER);
  const rules = regEnsureTab_(ss, REG.rulesTab, REG.RULES_HEADER);
  const users = regEnsureTab_(ss, REG.usersTab, REG.USERS_HEADER);
  const check = SpreadsheetApp.newDataValidation().requireCheckbox().build();
  projects.getRange(2, 6, Math.max(projects.getMaxRows() - 1, 1), 1).setDataValidation(check);
  rules.getRange(2, 4, Math.max(rules.getMaxRows() - 1, 1), 1).setDataValidation(check);
  users.getRange(2, 3, Math.max(users.getMaxRows() - 1, 1), 1).setDataValidation(check);
  return {projects: projects, rules: rules, users: users};
}

/** All projects (active + archived) that have ID, folder and sheet. */
function regReadProjects_(ss) {
  const sh = ss.getSheetByName(REG.projectsTab);
  if (!sh || sh.getLastRow() < 2) return [];
  const v = sh.getRange(2, 1, sh.getLastRow() - 1, REG.PROJECT_HEADER.length).getValues();
  return v.map((r, i) => ({
    row: i + 2,
    id: String(r[0]).trim(), company: String(r[1]).trim(),
    folder: String(r[2]).trim(), sheet: String(r[3]).trim(),
    direct: String(r[4]).trim(), active: regIsTrue_(r[5]),
    createdAt: r[6], createdBy: String(r[7] || ''), archivedAt: r[8],
    stats: {total: r[9], pending: r[10], review: r[11], interviewed: r[12],
      approved: r[13], rejected: r[14], updatedAt: r[15]},
    notes: String(r[16] || '')
  })).filter(p => p.id && p.company && p.folder && p.sheet);
}

/** { projectId: [{title, re}] } for active rules. Invalid regex is skipped and logged. */
function regReadTitleRules_(ss) {
  const sh = ss.getSheetByName(REG.rulesTab);
  const out = {};
  if (!sh || sh.getLastRow() < 2) return out;
  const v = sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues();
  v.forEach((r, i) => {
    const pid = String(r[0]).trim(), title = String(r[1]).trim(), pattern = String(r[2]).trim();
    if (!pid || !title || !pattern || !regIsTrue_(r[3])) return;
    try {
      (out[pid] = out[pid] || []).push({title: title, re: new RegExp(pattern, 'i')});
    } catch (e) {
      console.warn('Invalid title rule at ' + REG.rulesTab + ' row ' + (i + 2) + ': ' + e.message);
    }
  });
  return out;
}

/** Exactly ONE matching rule -> that title. Zero or several -> '' (Needs Review). */
function regDetectTitle_(rules, content, filename) {
  if (!rules || !rules.length) return '';
  const v = (String(filename || '') + '\n' + String(content || '').slice(0, 2800)).toLowerCase();
  const hits = rules.filter(r => r.re.test(v));
  return hits.length === 1 ? hits[0].title : '';
}

/** { email(lowercase): 'ADMIN'|'VIEWER' } for active users. */
function regReadUsers_(ss) {
  const sh = ss.getSheetByName(REG.usersTab);
  const out = {};
  if (!sh || sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues().forEach(r => {
    const email = String(r[0]).trim().toLowerCase();
    const role = String(r[1]).trim().toUpperCase() === 'ADMIN' ? 'ADMIN' : 'VIEWER';
    if (email && regIsTrue_(r[2])) out[email] = role;
  });
  return out;
}

function regNextProjectId_(projects) {
  const max = projects.reduce((m, p) => {
    const n = Number(String(p.id).replace(/^P-/, ''));
    return isFinite(n) && n > m ? n : m;
  }, 0);
  return 'P-' + String(max + 1).padStart(3, '0');
}

function regAppendProject_(ss, p) {
  const sh = regEnsureTab_(ss, REG.projectsTab, REG.PROJECT_HEADER);
  const row = Math.max(sh.getLastRow() + 1, 2);
  sh.getRange(row, 1, 1, 9).setValues([[p.id, p.company, p.folder, p.sheet, p.direct || '',
    true, new Date(), p.createdBy || '', '']]);
  sh.getRange(row, 6).insertCheckboxes().setValue(true);
  return row;
}

function regSetActive_(ss, projectId, active) {
  const p = regReadProjects_(ss).find(x => x.id === projectId);
  if (!p) throw new Error('Project not found: ' + projectId);
  const sh = ss.getSheetByName(REG.projectsTab);
  sh.getRange(p.row, 6).setValue(!!active);
  sh.getRange(p.row, 9).setValue(active ? '' : new Date());
  return p;
}
