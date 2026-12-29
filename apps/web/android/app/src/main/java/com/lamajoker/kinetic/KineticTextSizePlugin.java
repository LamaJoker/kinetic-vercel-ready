package com.lamajoker.kinetic;

import android.content.res.Configuration;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Taille du texte réglée sur le téléphone (Réglages > Affichage), lue par src/lib/text-size.ts.
 *
 * La vue web l'applique d'elle-même à tout le texte, même à celui qui n'a pas la place de grandir
 * (barre du bas, grands chiffres). Ce zoom est coupé : la page lit la taille voulue et agrandit
 * elle-même, avec les mêmes règles que sur iPhone.
 */
@CapacitorPlugin(name = "KineticTextSize")
public class KineticTextSizePlugin extends Plugin {

    /** Seule méthode ouverte à la page. */
    private final class Reader {
        @JavascriptInterface
        public float scale() {
            return getContext().getResources().getConfiguration().fontScale;
        }
    }

    /** Appelé avant le chargement de la page : dès sa première image, le texte est à sa taille. */
    @Override
    public void load() {
        WebView page = getBridge().getWebView();
        page.getSettings().setTextZoom(100);
        page.addJavascriptInterface(new Reader(), "KineticTextSize");
    }

    /**
     * Réglage changé sans quitter l'app (réglages rapides d'Android) : la page suit, sans être
     * rechargée (AndroidManifest.xml : configChanges), et le widget aussi.
     */
    @Override
    protected void handleOnConfigurationChanged(Configuration newConfig) {
        getBridge().triggerWindowJSEvent("kinetic:phone-text-size");
        KineticWidgetProvider.refreshAll(getContext());
    }
}
