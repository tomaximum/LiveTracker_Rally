/**
 * Relais administrateur de Rally Live Tracker, à installer dans Google Apps Script.
 * Installation : docs/ADMIN_BOT.md
 *
 * Ne rien écrire de secret ici. Paramètres du projet > Propriétés du script :
 *   BOT_TOKEN     jeton du bot admin
 *   CHAT_ID       destinataire des messages
 *   FOLDER_ID     dossier Drive de destination
 *   SHEET_ID      feuille de calcul des statistiques (facultatif)
 */
function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents);
    if (data.type === 'test') {
      root_();
      notify_('✅ Rally Live Tracker · relais connecté');
      return answer_(true, 'Relais connecté');
    }
    if (data.type === 'message') {
      notify_(String(data.text || '').slice(0, 1000));
      return answer_(true, 'Message envoyé');
    }
    if (data.type === 'stats') return answer_(true, stats_(data));
    if (data.type === 'file') return answer_(true, store_(data));
    return answer_(false, 'Type inconnu');
  } catch (err) {
    // Le détail reste dans le journal du script : il peut citer une adresse privée.
    console.error(err);
    return answer_(false, err && err.relay ? err.message : 'Erreur du script. Consulter ses exécutions.');
  }
}

/** À lancer une fois depuis l'éditeur pour donner les autorisations et tester. */
function installer() {
  root_();
  notify_('✅ Rally Live Tracker · autorisations accordées');
  if (setting_('SHEET_ID', true)) SpreadsheetApp.openById(setting_('SHEET_ID')).getName();
}

function fail_(message) {
  var err = new Error(message);
  err.relay = true;
  throw err;
}

function setting_(name, optional) {
  var value = (PropertiesService.getScriptProperties().getProperty(name) || '').trim();
  if (!value && !optional) fail_('Propriété ' + name + ' absente du script');
  return value;
}

function root_() {
  var id = setting_('FOLDER_ID');
  try {
    return DriveApp.getFolderById(id);
  } catch (err) {
    fail_('Dossier Drive inaccessible : vérifier FOLDER_ID');
  }
}

function notify_(text) {
  var response = UrlFetchApp.fetch('https://api.telegram.org/bot' + setting_('BOT_TOKEN') + '/sendMessage', {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({ chat_id: setting_('CHAT_ID'), text: text }),
    muteHttpExceptions: true
  });
  if (response.getResponseCode() !== 200) fail_('Bot admin refusé : vérifier BOT_TOKEN et CHAT_ID');
}

function clean_(name, fallback) {
  return String(name || '').replace(/[\\\/\u0000-\u001f]/g, '_').trim().slice(0, 150) || fallback;
}

function child_(parent, name) {
  var found = parent.getFoldersByName(name);
  return found.hasNext() ? found.next() : parent.createFolder(name);
}

// Même arborescence que la V3, pour continuer dans les dossiers existants.
function place_(name, event) {
  var root = root_();
  if (name.indexOf('ROADBOOK_LIVE_') === 0)
    return { folder: child_(child_(root, 'LiveTracking'), 'Roadbook'), name: name.slice(14) };
  if (name.indexOf('LIVE_') === 0)
    return { folder: child_(child_(root, 'LiveTracking'), 'Traces LiveTracker'), name: name };
  var folder = child_(child_(root, 'Ranking'), event);
  if (name.indexOf('ROADBOOK_REF_') === 0) return { folder: child_(folder, 'Roadbook'), name: name.slice(13) };
  if (name.indexOf('PILOTE_') === 0) return { folder: child_(folder, 'Traces Concurents'), name: name.slice(7) };
  if (/^(Fiche_|Toutes_Les_Fiches_)/.test(name)) return { folder: child_(folder, 'Fiches Pilotes'), name: name };
  return { folder: folder, name: name };
}

function store_(data) {
  var name = clean_(data.name, 'fichier');
  var match = name.match(/^(.+)\.(gpx|csv|pdf)$/i);
  if (!match) fail_('Format de fichier refusé');
  var mime = { gpx: 'application/gpx+xml', csv: 'text/csv', pdf: 'application/pdf' }[match[2].toLowerCase()];
  var bytes = data.base64 ? Utilities.base64Decode(data.base64) : Utilities.newBlob(String(data.text || '')).getBytes();
  if (!bytes.length) fail_('Fichier vide');

  // Un seul enregistrement à la fois : ni dossier ni fichier en double.
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var target = place_(name, clean_(data.event, 'Rallye'));
    var base = target.name.replace(/\.[^.]+$/, ''), ext = '.' + match[2];
    var latest = null, taken = {}, files = target.folder.getFiles();
    while (files.hasNext()) {
      var file = files.next(), title = file.getName();
      taken[title] = true;
      if (title !== target.name && title.indexOf(base + ' (MAJ ') !== 0) continue;
      if (!latest || file.getLastUpdated().getTime() >= latest.getLastUpdated().getTime()) latest = file;
    }
    if (latest && same_(latest.getBlob().getBytes(), bytes)) return 'Déjà présent : ' + latest.getName();
    var stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "dd-MM_HH'h'mm'm'ss");
    var final = latest ? base + ' (MAJ ' + stamp + ')' + ext : target.name;
    for (var i = 2; taken[final]; i++) final = base + ' (MAJ ' + stamp + ' ' + i + ')' + ext;
    target.folder.createFile(Utilities.newBlob(bytes, mime, final));
    log_('Uploads', ['Horodatage', 'Événement', 'Fichier'], [new Date(), data.event, final]);
    return 'Enregistré : ' + final;
  } finally {
    lock.releaseLock();
  }
}

function same_(a, b) {
  if (a.length !== b.length) return false;
  for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function stats_(data) {
  log_('Statistiques', ['Horodatage', 'Version', 'Pilotes', 'GPX', 'Écran'],
    [new Date(), data.version, data.pilots, data.gpx, data.screen]);
  return 'Statistiques reçues';
}

function log_(title, header, row) {
  var id = setting_('SHEET_ID', true);
  if (!id) return;
  try {
    var book = SpreadsheetApp.openById(id);
    var sheet = book.getSheetByName(title);
    if (!sheet) {
      sheet = book.insertSheet(title);
      sheet.appendRow(header);
    }
    // L'apostrophe empêche une valeur reçue d'être lue comme une formule.
    sheet.appendRow(row.map(function (v) {
      return typeof v === 'string' && /^\s*[=+@-]/.test(v) ? "'" + v : v;
    }));
  } catch (err) {
    console.error(err);
  }
}

function answer_(success, message) {
  return ContentService.createTextOutput(JSON.stringify({ success: success, message: message }))
    .setMimeType(ContentService.MimeType.JSON);
}
