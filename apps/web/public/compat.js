/**
 * Système trop ancien pour lancer Kinetic : dire quoi mettre à jour, au lieu de laisser
 * « la connexion semble lente ». Écrit pour être lu par un vieux navigateur : ni module, ni
 * syntaxe récente (l'app elle-même demande Chrome/WebView 92 ou Safari 15.4, repérés par
 * Array.prototype.at). Servi tel quel ; vérifié par tests/e2e/old-system.spec.ts et, sur un vrai
 * vieil Android, par tests/android/drive.py.
 *
 * Seul à l'écran, et tout son style est ici : ces moteurs ignorent une partie de la feuille de
 * style. Le message y était noir sur presque noir (WebView 83), et la barre du bas en cachait
 * la fin en grand texte.
 */
(function () {
  if (typeof Array.prototype.at === 'function') return;
  var box = document.querySelector('.k-boot-slow');
  if (!box) return;
  var ua = navigator.userAgent;
  var text = 'Ton navigateur est trop ancien pour Kinetic. Mets-le à jour, puis reviens ici.';
  var link = '';
  if (/; wv\)/.test(ua)) {
    text =
      'Un composant d’Android est trop ancien pour lancer Kinetic. Mets à jour « Android System WebView » et Chrome dans le Play Store, puis rouvre Kinetic. Tes données sont intactes.';
    link = 'https://play.google.com/store/apps/details?id=com.google.android.webview';
  } else if (/iPhone|iPad/.test(ua)) {
    text =
      'Ton iPhone est trop ancien pour lancer Kinetic. Mets-le à jour dans Réglages › Général › Mise à jour logicielle. Tes données sont intactes.';
  }
  // App Android : aussi gros que le texte du téléphone, comme l'app (KineticTextSizePlugin.java).
  var size = 16;
  if (window.KineticTextSize)
    size = Math.min(size * window.KineticTextSize.scale(), Math.max(20, innerWidth / 16));
  var others = document.body.children;
  for (var i = 0; i < others.length; i++) others[i].style.display = 'none';
  box.style.cssText =
    'position:fixed;top:0;right:0;bottom:0;left:0;display:flex;overflow:auto;max-width:none;' +
    'margin:0;padding:48px 24px;visibility:visible;animation:none;background:#0b0e1a;color:#fff;' +
    'line-height:1.5;text-align:center;font-size:' +
    size +
    'px';
  box.setAttribute('role', 'alert');
  box.textContent = '';
  var message = document.createElement('span');
  message.style.cssText = 'display:block;max-width:22em;margin:auto';
  message.textContent = text;
  if (link) {
    var a = document.createElement('a');
    a.href = link;
    a.textContent = 'Ouvrir le Play Store';
    a.style.cssText =
      'display:block;margin:1.5em auto 0;padding:14px 16px;border-radius:14px;background:#ff7a66;' +
      'color:#0b0e1a;font-weight:600;text-decoration:none';
    message.appendChild(a);
  }
  box.appendChild(message);
  document.body.appendChild(box);
})();
