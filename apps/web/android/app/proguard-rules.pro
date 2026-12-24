# Version publiée : R8 retire le code des bibliothèques que l'application n'appelle jamais.
# Rien n'est renommé ni réécrit : un rapport d'erreur reste lisible, et le code gardé est
# exactement celui des bibliothèques.
-dontobfuscate
-dontoptimize

# Ce qui parle au téléphone est gardé entier : Capacitor et ses extensions appellent une
# partie de leur code par son nom. Google et AndroidX fournissent leurs propres règles.
# Une extension de plus : ajouter son paquet ici (tests/unit/android-shrink.test.ts).
-keep class com.lamajoker.kinetic.** { *; }
-keep class com.getcapacitor.** { *; }
-keep class com.capacitorjs.** { *; }
-keep class io.capawesome.** { *; }
-keep class app.capgo.** { *; }
-keep class io.ionic.** { *; }
-keep class org.apache.cordova.** { *; }
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod,Exceptions
