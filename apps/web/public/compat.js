/**
 * Système trop ancien pour lancer Kinetic : dire quoi mettre à jour, au lieu de laisser
 * « la connexion semble lente ». Écrit pour être lu par un vieux navigateur : ni module, ni
 * syntaxe récente (l'app elle-même demande Chrome/WebView 92 ou Safari 15.4, repérés par
 * Array.prototype.at). Servi tel quel ; vérifié par tests/e2e/old-system.spec.ts.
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
  box.textContent = text;
  box.setAttribute('role', 'alert');
  // App Android : le texte suit celui du téléphone (KineticTextSizePlugin.java), ici aussi.
  if (window.KineticTextSize) box.style.fontSize = 14 * window.KineticTextSize.scale() + 'px';
  box.style.animation = 'none';
  box.style.visibility = 'visible';
  if (link) {
    var a = document.createElement('a');
    a.href = link;
    a.textContent = 'Ouvrir le Play Store';
    box.appendChild(document.createElement('br'));
    box.appendChild(a);
  }
})();
