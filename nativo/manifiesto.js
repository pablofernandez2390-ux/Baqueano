// Lo ejecuta Capacitor solo, al sincronizar. Prepara el proyecto Android para ser un navegador.
const fs = require('fs'), path = require('path');
const app = path.join(__dirname, '..', 'android', 'app');
const p = path.join(app, 'src', 'main', 'AndroidManifest.xml'), g = path.join(app, 'build.gradle');
const cambiar = (s, a, b) => { if (!s.includes(a)) throw new Error('No encontré: ' + a); return s.replace(a, b); };
if (fs.existsSync(p)) {
  let s = fs.readFileSync(p, 'utf8');
  if (!s.includes('android:scheme="https"')) {
    // Aparece como navegador en "Abrir con" y se puede elegir como predeterminado
    s = cambiar(s, '</activity>', `    <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="http" />
                <data android:scheme="https" />
            </intent-filter>
        </activity>`);
    // Permite los sitios viejos sin cifrar (se marcan como "No seguro") y deja el historial fuera de las copias de Google
    s = s.replace(/\s*android:usesCleartextTraffic="[^"]*"/, '');
    s = cambiar(s, 'android:allowBackup="true"', 'android:allowBackup="false"\n        android:usesCleartextTraffic="true"');
    fs.writeFileSync(p, s);
    console.log('Manifiesto: listo para abrir enlaces web');
  }
  let b = fs.readFileSync(g, 'utf8');
  if (!b.includes('androidx.webkit:webkit')) {
    b = cambiar(b, 'dependencies {', 'dependencies {\n    implementation "androidx.webkit:webkit:$androidxWebkitVersion"');
    fs.writeFileSync(g, b);
    console.log('Gradle: funciones extra de las páginas web');
  }
}
