package com.lamajoker.kinetic;

import android.content.Intent;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(KineticWidgetPlugin.class);
        registerPlugin(KineticIconPlugin.class);
        registerPlugin(KineticTextSizePlugin.class);
        if (savedInstanceState != null || openedFromRecents()) forgetFirstLaunch();
        super.onCreate(savedInstanceState);
    }

    private boolean openedFromRecents() {
        return (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
    }

    /**
     * App arrêtée par le téléphone (mémoire) puis rouverte : Android lui redonne l'intention de son
     * tout premier lancement. Son lien a déjà été suivi : le rejouer montrerait encore la séance
     * reçue la veille, et le raccourci « +1 verre » compterait un verre jamais bu.
     */
    private void forgetFirstLaunch() {
        setIntent(new Intent(Intent.ACTION_MAIN, null, this, MainActivity.class));
    }
}
